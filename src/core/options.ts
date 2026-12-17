import type { WaveRunnerMode } from '../@types';

/** Maximum 32-bit signed integer delay accepted by `setTimeout` without overflow. */
export const MAX_TIMEOUT_MS = 2_147_483_647;

// cross-realm(node:vm, iframe)의 리터럴 {}는 허용하면서 AbortSignal·Array·Date 등 비-plain 객체는 차단
export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === null || Object.getPrototypeOf(proto) === null;
}

// vm 컨텍스트나 iframe처럼 다른 realm의 AbortSignal도 허용하려면 instanceof 대신 구조로 판별해야 함
export function isAbortSignalLike(value: unknown): value is AbortSignal {
  return (
    value !== null &&
    typeof value === 'object' &&
    'aborted' in value &&
    typeof (value as AbortSignal).aborted === 'boolean' &&
    typeof (value as AbortSignal).addEventListener === 'function' &&
    typeof (value as AbortSignal).removeEventListener === 'function'
  );
}

// timeout이 없으면 제한 없이 실행. 값이 있으면 32-bit setTimeout 상한 이하의 양의 유한수(ms)만 허용
export function validateTimeout(
  rawTimeout: unknown,
  callerName = 'asyncWave',
): number | undefined {
  if (rawTimeout === undefined) {
    return undefined;
  }
  if (
    typeof rawTimeout !== 'number' ||
    !Number.isFinite(rawTimeout) ||
    rawTimeout <= 0 ||
    rawTimeout > MAX_TIMEOUT_MS
  ) {
    throw new RangeError(
      `${callerName} expects "timeout" to be a positive finite number <= ${MAX_TIMEOUT_MS}.`,
    );
  }
  return rawTimeout;
}

export function validateMode(
  mode: unknown,
  callerName = 'createWaveRunner',
): WaveRunnerMode {
  if (mode !== 'latest' && mode !== 'drop') {
    throw new TypeError(
      `${callerName} expects "mode" to be "latest" or "drop".`,
    );
  }
  return mode;
}

export interface ValidatedWaveInputs {
  signal: AbortSignal | undefined;
  timeout: number | undefined;
}

export function validateWaveInputs(
  fn: unknown,
  options: unknown,
  defaultTimeout?: number,
  callerName = 'asyncWave',
): ValidatedWaveInputs {
  if (typeof fn !== 'function') {
    throw new TypeError(`${callerName} expects a callback function.`);
  }

  if (options === undefined) {
    return { signal: undefined, timeout: defaultTimeout };
  }

  if (!isPlainObject(options)) {
    throw new TypeError(
      `${callerName} expects "options" to be a plain object when provided.`,
    );
  }

  const rawSignal = options.signal;
  if (rawSignal !== undefined && !isAbortSignalLike(rawSignal)) {
    throw new TypeError(`${callerName} expects "signal" to be an AbortSignal.`);
  }

  const rawTimeout = options.timeout;
  const timeout =
    rawTimeout !== undefined
      ? validateTimeout(rawTimeout, callerName)
      : defaultTimeout;

  return {
    signal: rawSignal,
    timeout,
  };
}

export interface NormalizedRunnerOptions<
  M extends WaveRunnerMode = WaveRunnerMode,
> {
  mode: M;
  timeout: number | undefined;
}

export function normalizeRunnerOptions<M extends WaveRunnerMode>(
  options: unknown,
): NormalizedRunnerOptions<M> {
  if (!isPlainObject(options)) {
    throw new TypeError('createWaveRunner expects an options object.');
  }

  const mode = validateMode(options.mode, 'createWaveRunner') as M;
  const timeout = validateTimeout(options.timeout, 'createWaveRunner');

  return { mode, timeout };
}
