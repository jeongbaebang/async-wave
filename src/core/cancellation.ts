function createNamedError(
  message: string,
  name: 'AbortError' | 'TimeoutError',
): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

export function getAbortReason(signal: AbortSignal): unknown {
  return signal.reason !== undefined
    ? signal.reason
    : createNamedError('The operation was aborted.', 'AbortError');
}

export interface CancellationController {
  race<T>(value: T | PromiseLike<T>): Promise<T>;
  cleanup(): void;
}

export function createCancellation(
  signal?: AbortSignal,
  timeout?: number,
): CancellationController {
  let aborted = false;
  let abortReason: unknown;
  let cancelReject: ((reason?: unknown) => void) | undefined;
  let cancelPromise: Promise<never> | undefined;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let onAbortListener: (() => void) | undefined;

  const triggerCancel = (reason: unknown) => {
    if (aborted) {
      return;
    }
    aborted = true;
    abortReason = reason;
    cancelReject?.(reason);
  };

  if (signal || timeout !== undefined) {
    cancelPromise = new Promise<never>((_resolve, reject) => {
      cancelReject = reject;
    });
    // 경합에 쓰이기 전에 취소가 일어나도 미처리 거부 이벤트가 발생하지 않게 미리 방어한다.
    cancelPromise.catch(() => {});

    if (signal) {
      onAbortListener = () => {
        triggerCancel(getAbortReason(signal));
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
        );
      }, timeout);
    }
  }

  return {
    async race<T>(value: T | PromiseLike<T>): Promise<T> {
      if (aborted) {
        throw abortReason;
      }
      const promise = Promise.resolve(value);
      if (!cancelPromise) {
        return promise;
      }
      // 취소나 타임아웃이 먼저 끝난 뒤 느린 작업이 거부되더라도 미처리 거부가 남지 않게 방어한다.
      promise.catch(() => {});
      const resolved = await Promise.race([promise, cancelPromise]);
      if (aborted) {
        throw abortReason;
      }
      return resolved;
    },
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
