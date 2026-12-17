import type {
  DropWaveOutcome,
  WaveOptions,
  WaveOutcome,
  WaveRunner,
  WaveRunnerMode,
  WaveRunnerOptions,
  WaveRunningListener,
  WaveScope,
} from '../@types';
import { getAbortReason } from './cancellation';
import { normalizeRunnerOptions } from './options';
import { executeWave, preflightWaveRun } from './scope';

// idle ↔ busy 엣지 중복 제거, 재진입 역전 차단, 구독자별 예외 격리를 캡슐화한 내부 헬퍼
function createRunningNotifier() {
  let notifiedBusy = false;
  let emitVersion = 0;
  const listeners = new Set<WaveRunningListener>();

  return {
    notify(nextRunning: boolean) {
      if (notifiedBusy === nextRunning) {
        return;
      }
      notifiedBusy = nextRunning;
      const version = ++emitVersion;

      for (const listener of [...listeners]) {
        if (emitVersion !== version) {
          break;
        }
        if (!listeners.has(listener)) {
          continue;
        }
        try {
          listener(nextRunning);
        } catch {
          // 개별 구독자 오류가 다른 구독자나 러너 락 해제를 막지 않도록 격리
        }
      }
    },
    subscribe(listener: WaveRunningListener): () => void {
      if (typeof listener !== 'function') {
        throw new TypeError(
          'WaveRunner.subscribe expects a listener function.',
        );
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Creates a reusable concurrency controller (`latest` or `drop`) for scoped async workflows.
 *
 * Throws synchronously (`TypeError` / `RangeError`) on invalid static configuration.
 * Individual `run()` calls never reject and always resolve to a discriminated outcome union.
 */
export function createWaveRunner<M extends WaveRunnerMode>(
  options: WaveRunnerOptions<M>,
): WaveRunner<M> {
  const { mode, timeout: defaultTimeout } = normalizeRunnerOptions<M>(options);

  let seq = 0;
  let active: { id: number; controller: AbortController } | undefined;
  const notifier = createRunningNotifier();

  type RunOutcome<T> = M extends 'drop' ? DropWaveOutcome<T> : WaveOutcome<T>;

  async function run<T>(
    fn: (scope: WaveScope) => T | PromiseLike<T>,
    runOptions?: WaveOptions,
  ): Promise<RunOutcome<T>> {
    // 1~2단계: 입력/옵션 검증 및 이미 취소된 외부 signal 확인 (러너 상태 무변경)
    const pre = preflightWaveRun(
      fn,
      runOptions,
      defaultTimeout,
      'WaveRunner.run',
    );
    if (!pre.ok) {
      return pre.outcome as RunOutcome<T>;
    }

    // 3단계: drop 모드이고 실행 중이면 동일 틱에 즉시 dropped 반환
    if (mode === 'drop' && active !== undefined) {
      return { status: 'dropped' } as RunOutcome<T>;
    }

    // 4단계: 상태 선커밋 후 이전 실행 취소(latest) 및 실행 시작
    const prevController = active?.controller;
    const controller = new AbortController();
    const runId = ++seq;
    active = { id: runId, controller };

    let releasedOnCancel = false;

    try {
      notifier.notify(true);

      if (mode === 'latest' && prevController) {
        prevController.abort();
      }

      // notify(true) 구독자 또는 이전 실행의 동기 abort 리스너가 runner.abort()/run()을 재진입 호출한 경우 보호
      if (active?.id !== runId && controller.signal.aborted) {
        return {
          status: 'aborted',
          reason: getAbortReason(controller.signal),
          context: {},
        } as RunOutcome<T>;
      }

      return (await executeWave(
        fn,
        [controller.signal, pre.signal],
        pre.timeout,
        {
          // 외부 signal 취소·timeout 시에도 runner.abort()와 동일하게 동기 락 해제 및 재진입 허용
          onBeforeAbort() {
            if (active?.id === runId) {
              active = undefined;
              releasedOnCancel = true;
            }
          },
          onAfterAbort() {
            if (releasedOnCancel && active === undefined) {
              notifier.notify(false);
            }
          },
        },
        'WaveRunner.run',
      )) as RunOutcome<T>;
    } finally {
      if (active?.id === runId) {
        active = undefined;
        notifier.notify(false);
      }
    }
  }

  function abort(reason?: unknown): void {
    const current = active;
    if (!current) {
      return;
    }

    active = undefined;

    try {
      current.controller.abort(reason);
    } finally {
      if (active === undefined) {
        notifier.notify(false);
      }
    }
  }

  return {
    get isRunning() {
      return active !== undefined;
    },
    run,
    abort,
    subscribe: notifier.subscribe,
  };
}
