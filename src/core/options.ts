import type {
  AsyncWaveOptions,
  OnAbort,
  OnBefore,
  OnError,
  OnSettled,
  OnSuccess,
} from '../@types';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// vm 컨텍스트나 iframe처럼 다른 realm의 AbortSignal도 허용하려면 instanceof 대신 구조로 판별해야 함
function isAbortSignalLike(value: unknown): value is AbortSignal {
  return (
    value !== null &&
    typeof value === 'object' &&
    'aborted' in value &&
    typeof (value as AbortSignal).addEventListener === 'function' &&
    typeof (value as AbortSignal).removeEventListener === 'function'
  );
}

function pickFunction<T>(value: unknown): T | undefined {
  if (typeof value !== 'function') {
    return undefined;
  }
  return value as T;
}

function pickSignal(value: unknown): AbortSignal | undefined {
  if (!isAbortSignalLike(value)) {
    return undefined;
  }
  return value;
}

export interface NormalizedOptions<R, E> {
  onBefore?: OnBefore;
  onSuccess?: OnSuccess<R>;
  onError?: OnError<E>;
  onAbort?: OnAbort;
  onSettled?: OnSettled<R>;
  signal?: AbortSignal;
  rawTimeout?: unknown;
}

// 잘못된 옵션 객체(null, 배열, 원시값)나 함수가 아닌 훅은 무시하고 유효한 값만 추림
export function normalizeOptions<R, E>(
  options?: AsyncWaveOptions<R, E, void | Promise<void>>,
): NormalizedOptions<R, E> {
  if (!isPlainObject(options)) {
    return {};
  }

  return {
    onBefore: pickFunction<OnBefore>(options.onBefore),
    onSuccess: pickFunction<OnSuccess<R>>(options.onSuccess),
    onError: pickFunction<OnError<E>>(options.onError),
    onAbort: pickFunction<OnAbort>(options.onAbort),
    onSettled: pickFunction<OnSettled<R>>(options.onSettled),
    signal: pickSignal(options.signal),
    rawTimeout: options.timeout,
  };
}

// timeout이 없으면 제한 없이 실행. 값이 있으면 양의 유한수(ms)만 허용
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
