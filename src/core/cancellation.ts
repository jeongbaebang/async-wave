// DOMException 전역 유무에 좌우되지 않게 Error에 직접 name을 붙임
function createNamedError(
  message: string,
  name: 'AbortError' | 'TimeoutError',
): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

// signal.reason이 비어 있는 레거시·커스텀 구현체는 기본 AbortError로 대체
export function getAbortReason(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) {
    return signal.reason;
  }
  return createNamedError('The operation was aborted.', 'AbortError');
}

type CancellationSource = 'abort' | 'timeout';

export interface CancellationController {
  race<T>(value: T | PromiseLike<T>): Promise<T>;
  throwIfAborted(): void;
  getSignalAbort(): { reason: unknown } | undefined;
  cleanup(): void;
}

// AbortSignal과 timeout을 한 곳에서 묶어 각 단계 실행을 중단
export function createCancellation(
  signal?: AbortSignal,
  timeout?: number,
): CancellationController {
  // 취소 조건이 없으면 프로미스나 리스너를 만들지 않고 바로 통과
  if (!signal && timeout === undefined) {
    return {
      race: <T>(value: T | PromiseLike<T>) => Promise.resolve(value),
      throwIfAborted: () => {},
      getSignalAbort: () => undefined,
      cleanup: () => {},
    };
  }

  let aborted = false;
  let cancelSource: CancellationSource | undefined;
  let abortReason: unknown;
  let cancelReject: ((reason?: unknown) => void) | undefined;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let onAbortListener: (() => void) | undefined;

  const cancelPromise = new Promise<never>((_resolve, reject) => {
    cancelReject = reject;
  });
  // 경합 전에 취소될 때 unhandledRejection 방지
  cancelPromise.catch(() => {});

  // abort와 timeout이 겹쳐도 먼저 들어온 취소 사유 하나만 유지
  const triggerCancel = (reason: unknown, source: CancellationSource) => {
    if (aborted) {
      return;
    }
    aborted = true;
    cancelSource = source;
    abortReason = reason;
    cancelReject?.(reason);
  };

  if (signal) {
    onAbortListener = () => {
      triggerCancel(getAbortReason(signal), 'abort');
    };
    signal.addEventListener('abort', onAbortListener, { once: true });
  }

  if (timeout !== undefined) {
    timeoutId = setTimeout(() => {
      triggerCancel(
        createNamedError(
          `asyncWave timed out after ${timeout}ms.`,
          'TimeoutError',
        ),
        'timeout',
      );
    }, timeout);
  }

  return {
    async race<T>(value: T | PromiseLike<T>): Promise<T> {
      if (aborted) {
        throw abortReason;
      }

      const promise = Promise.resolve(value);
      // 취소 후 느린 단계가 뒤늦게 reject돼도 unhandledRejection 방지
      promise.catch(() => {});

      const resolved = await Promise.race([promise, cancelPromise]);
      // 같은 틱에서 완료와 취소가 겹치면 완료값 대신 취소 사유를 던짐
      if (aborted) {
        throw abortReason;
      }
      return resolved;
    },
    throwIfAborted() {
      if (aborted) {
        throw abortReason;
      }
    },
    getSignalAbort: () =>
      cancelSource === 'abort' ? { reason: abortReason } : undefined,
    cleanup() {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
        timeoutId = undefined;
      }
      if (signal && onAbortListener) {
        signal.removeEventListener('abort', onAbortListener);
        onAbortListener = undefined;
      }
    },
  };
}
