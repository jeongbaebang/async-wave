import type { WaveErrorContext, WaveOutcome, WaveScope } from '../@types';
import {
  type CancellationController,
  type CancellationHooks,
  type CancelState,
  createCancellation,
  getAbortReason,
} from './cancellation';
import { validateWaveInputs } from './options';

function isWeakMapKey(value: unknown): value is object {
  return (
    (typeof value === 'object' && value !== null) || typeof value === 'function'
  );
}

function buildContext(stepId: string | undefined): WaveErrorContext {
  return stepId !== undefined ? { stepId } : {};
}

export type PreflightResult =
  | {
      ok: true;
      signal: AbortSignal | undefined;
      timeout: number | undefined;
    }
  | { ok: false; outcome: WaveOutcome<never> };

// 1~2단계 비예외 Pre-flight 검증을 단일 함수로 응집 (options.ts의 순수성 유지)
export function preflightWaveRun(
  fn: unknown,
  options: unknown,
  defaultTimeout?: number,
  callerName = 'asyncWave',
): PreflightResult {
  try {
    const { signal, timeout } = validateWaveInputs(
      fn,
      options,
      defaultTimeout,
      callerName,
    );
    if (signal?.aborted) {
      return {
        ok: false,
        outcome: {
          status: 'aborted',
          reason: getAbortReason(signal),
          context: {},
        },
      };
    }
    return { ok: true, signal, timeout };
  } catch (error) {
    return {
      ok: false,
      outcome: {
        status: 'error',
        error,
        context: {},
      },
    };
  }
}

export async function executeWave<T>(
  fn: (scope: WaveScope) => T | PromiseLike<T>,
  signals: readonly (AbortSignal | undefined)[],
  timeout?: number,
  hooks?: CancellationHooks,
  callerName = 'asyncWave',
): Promise<WaveOutcome<T>> {
  const errorMetaMap = new WeakMap<object, string>();
  const activeSteps = new Map<symbol, string | undefined>();
  let cancelStepMeta: string | undefined;
  let cancellation: CancellationController | undefined;

  const buildCancelOutcome = (cancelState: CancelState): WaveOutcome<T> => {
    const context = buildContext(cancelStepMeta);
    if (cancelState.source === 'timeout') {
      return {
        status: 'timeout',
        error: cancelState.reason as Error,
        context,
      };
    }
    return {
      status: 'aborted',
      reason: cancelState.reason,
      context,
    };
  };

  try {
    cancellation = createCancellation(
      signals,
      timeout,
      {
        onBeforeAbort() {
          // 단일 단계 실행 중 전역 취소/타임아웃일 때만 stepId를 스냅샷해 병렬·중첩 오진단을 차단
          if (activeSteps.size === 1) {
            cancelStepMeta = activeSteps.values().next().value;
          }
          hooks?.onBeforeAbort?.();
        },
        onAfterAbort() {
          hooks?.onAfterAbort?.();
        },
      },
      callerName,
    );

    const activeCancellation = cancellation;

    const scope: WaveScope = {
      signal: activeCancellation.signal,
      async step<R>(id: string, stepFn: () => R | PromiseLike<R>): Promise<R> {
        const preCancel = activeCancellation.getCancelState();
        if (preCancel) {
          throw preCancel.reason;
        }

        if (typeof stepFn !== 'function') {
          throw new TypeError('scope.step expects a callback function.');
        }

        const stepId = typeof id === 'string' && id.length > 0 ? id : undefined;
        const token = Symbol();
        activeSteps.set(token, stepId);

        try {
          return await activeCancellation.race(stepFn());
        } catch (err) {
          if (
            stepId !== undefined &&
            !activeCancellation.getCancelState() &&
            isWeakMapKey(err) &&
            !errorMetaMap.has(err)
          ) {
            errorMetaMap.set(err, stepId);
          }
          throw err;
        } finally {
          activeSteps.delete(token);
        }
      },
    };

    const preCancel = activeCancellation.getCancelState();
    if (preCancel) {
      return buildCancelOutcome(preCancel);
    }

    // 최상위 fn(scope)에도 race를 적용해 step() 바깥 non-abortable await의 hang과 drop 데드락을 방지
    const data = await activeCancellation.race(fn(scope));

    // 내부 try/catch가 취소를 삼키고 정상 반환하더라도 stale 'ok'를 억제
    const postCancel = activeCancellation.getCancelState();
    if (postCancel) {
      return buildCancelOutcome(postCancel);
    }

    return { status: 'ok', data };
  } catch (err) {
    const cancelState = cancellation?.getCancelState();
    if (cancelState) {
      return buildCancelOutcome(cancelState);
    }

    const stepId = isWeakMapKey(err) ? errorMetaMap.get(err) : undefined;
    // 미포착 런타임 에러 종료 시 형제 I/O(Promise.all 등) 고아화를 막기 위해 scope.signal 중단 (cancelState 무변경)
    cancellation?.abortScope(err);
    return {
      status: 'error',
      error: err,
      context: buildContext(stepId),
    };
  } finally {
    cancellation?.dispose();
  }
}
