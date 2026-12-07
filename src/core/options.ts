import type {
  AsyncWaveOptions,
  OnBefore,
  OnError,
  OnSettled,
  OnSuccess,
} from '../@types';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isAbortSignalLike(value: unknown): value is AbortSignal {
  return (
    value !== null &&
    typeof value === 'object' &&
    'aborted' in value &&
    typeof (value as AbortSignal).addEventListener === 'function' &&
    typeof (value as AbortSignal).removeEventListener === 'function'
  );
}

export interface NormalizedOptions<R, E> {
  onBefore?: OnBefore;
  onSuccess?: OnSuccess<R>;
  onError?: OnError<E>;
  onSettled?: OnSettled<R>;
  signal?: AbortSignal;
  rawTimeout?: unknown;
}

export function normalizeOptions<R, E>(
  options?: AsyncWaveOptions<R, E>,
): NormalizedOptions<R, E> {
  const safeOptions = isPlainObject(options)
    ? (options as AsyncWaveOptions<R, E>)
    : undefined;

  return {
    onBefore:
      typeof safeOptions?.onBefore === 'function'
        ? safeOptions.onBefore
        : undefined,
    onSuccess:
      typeof safeOptions?.onSuccess === 'function'
        ? safeOptions.onSuccess
        : undefined,
    onError:
      typeof safeOptions?.onError === 'function'
        ? safeOptions.onError
        : undefined,
    onSettled:
      typeof safeOptions?.onSettled === 'function'
        ? safeOptions.onSettled
        : undefined,
    signal: isAbortSignalLike(safeOptions?.signal)
      ? safeOptions.signal
      : undefined,
    rawTimeout: safeOptions?.timeout,
  };
}

export function validateTimeout(rawTimeout: unknown): number | undefined {
  if (rawTimeout === undefined) {
    return undefined;
  }
  if (
    typeof rawTimeout !== 'number' ||
    !Number.isFinite(rawTimeout) ||
    rawTimeout <= 0
  ) {
    throw new RangeError(
      'asyncWave expects "timeout" to be a positive finite number.',
    );
  }
  return rawTimeout;
}
