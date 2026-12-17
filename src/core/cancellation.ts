// DOMException 전역 유무에 좌우되지 않게 Error에 직접 name을 붙임
export function createNamedError(
  message: string,
  name: 'AbortError' | 'TimeoutError',
): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

// signal.reason이 비어 있거나 getter가 throw하는 커스텀 구현체는 기본 AbortError로 대체
export function getAbortReason(signal: AbortSignal): unknown {
  try {
    if (signal.reason !== undefined) {
      return signal.reason;
    }
  } catch {
    // 커스텀/프록시 signal의 reason getter 예외로 취소가 데드락되지 않도록 기본 AbortError로 폴백
  }
  return createNamedError('The operation was aborted.', 'AbortError');
}

export type CancellationSource = 'abort' | 'timeout';

export interface CancelState {
  source: CancellationSource;
  reason: unknown;
}

export interface CancellationHooks {
  onBeforeAbort?: () => void;
  onAfterAbort?: () => void;
}

export interface CancellationController {
  readonly signal: AbortSignal;
  race<T>(value: T | PromiseLike<T>): Promise<T>;
  getCancelState(): CancelState | undefined;
  /** 미포착 런타임 에러 종료 시 cancelState를 바꾸지 않고 내부 controller만 중단해 형제 I/O를 정리 */
  abortScope(reason: unknown): void;
  /** 외부 리스너·타이머·잔여 race 대기자를 모두 정리 (executeWave finally 전용) */
  dispose(): void;
}

// 외부 AbortSignal들과 timeout을 단일 내부 AbortController로 수동 합성
export function createCancellation(
  signals: readonly (AbortSignal | undefined)[],
  timeout?: number,
  hooks?: CancellationHooks,
  callerName = 'asyncWave',
): CancellationController {
  const controller = new AbortController();
  const activeSignals: AbortSignal[] = [];

  for (const sig of signals) {
    if (sig !== undefined) {
      activeSignals.push(sig);
    }
  }

  // 취소 조건이 없으면 타이머나 이벤트 리스너를 만들지 않고 바로 통과
  if (activeSignals.length === 0 && timeout === undefined) {
    return {
      signal: controller.signal,
      race: <T>(value: T | PromiseLike<T>) => Promise.resolve(value),
      getCancelState: () => undefined,
      abortScope(reason: unknown) {
        if (!controller.signal.aborted) {
          controller.abort(reason);
        }
      },
      dispose: () => {},
    };
  }

  let cancelState: CancelState | undefined;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const waiters = new Set<(reason: unknown) => void>();
  const registeredListeners: Array<{
    signal: AbortSignal;
    listener: () => void;
  }> = [];

  // 외부 리스너와 타이머만 해제(waiters는 알림 전 비우면 데드락이므로 여기서 건드리지 않음)
  const cleanup = () => {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
      timeoutId = undefined;
    }
    const entries = registeredListeners.splice(0);
    for (const { signal, listener } of entries) {
      try {
        signal.removeEventListener('abort', listener);
      } catch {
        // 커스텀/프록시 signal의 removeEventListener 예외가 finally 정산이나 triggerCancel을 끊지 않도록 격리
      }
    }
  };

  // abort와 timeout이 겹쳐도 먼저 발생한 원인 1회만 확정(first-writer-wins)
  const triggerCancel = (reason: unknown, source: CancellationSource) => {
    if (cancelState !== undefined) {
      return;
    }
    cancelState = { source, reason };
    cleanup();
    hooks?.onBeforeAbort?.();
    try {
      controller.abort(reason);
    } finally {
      hooks?.onAfterAbort?.();
      for (const notify of [...waiters]) {
        notify(reason);
      }
      waiters.clear();
    }
  };

  for (const sig of activeSignals) {
    if (sig.aborted) {
      triggerCancel(getAbortReason(sig), 'abort');
      break;
    }
  }

  if (cancelState === undefined) {
    try {
      for (const sig of activeSignals) {
        const listener = () => {
          triggerCancel(getAbortReason(sig), 'abort');
        };
        sig.addEventListener('abort', listener, { once: true });
        registeredListeners.push({ signal: sig, listener });
      }
    } catch (error) {
      cleanup();
      throw error;
    }

    if (timeout !== undefined) {
      timeoutId = setTimeout(() => {
        triggerCancel(
          createNamedError(
            `${callerName} timed out after ${timeout}ms.`,
            'TimeoutError',
          ),
          'timeout',
        );
      }, timeout);
    }
  }

  const getCancelState = (): CancelState | undefined => cancelState;

  return {
    signal: controller.signal,
    race<T>(value: T | PromiseLike<T>): Promise<T> {
      const preCancel = getCancelState();
      if (preCancel !== undefined) {
        Promise.resolve(value).catch(() => {});
        return Promise.reject(preCancel.reason);
      }

      return new Promise<T>((resolve, reject) => {
        let settled = false;
        const onAbort = (reason: unknown) => {
          if (settled) {
            return;
          }
          settled = true;
          reject(reason);
        };

        waiters.add(onAbort);

        Promise.resolve(value).then(
          (resolved) => {
            waiters.delete(onAbort);
            if (settled) {
              return;
            }
            settled = true;
            // 같은 틱에서 완료와 취소가 겹치면 완료값 대신 취소 사유를 던짐
            const postCancel = getCancelState();
            if (postCancel !== undefined) {
              reject(postCancel.reason);
              return;
            }
            resolve(resolved);
          },
          (error) => {
            waiters.delete(onAbort);
            if (settled) {
              return;
            }
            settled = true;
            reject(error);
          },
        );
      });
    },
    getCancelState,
    abortScope(reason: unknown) {
      // 먼저 외부 리스너·타이머를 제거해 scope.signal 리스너의 재진입 abort가 cancelState를 오염시키지 않게 함
      cleanup();
      if (!controller.signal.aborted) {
        controller.abort(reason);
      }
    },
    dispose() {
      cleanup();
      waiters.clear();
    },
  };
}
