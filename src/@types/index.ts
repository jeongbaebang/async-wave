/** Execution phase where an error occurred in {@link asyncWave}. */
export type AsyncWaveErrorPhase = 'before' | 'pipeline' | 'success';

/** Diagnostic context passed as the second argument to `onError` and `onAbort`. */
export interface AsyncWaveErrorContext {
  /** Lifecycle phase in which the error or abort occurred. */
  phase: AsyncWaveErrorPhase;
  /** Zero-based index in `tasks` when `phase` is `'pipeline'` (`0` is the initial element). */
  stepIndex?: number;
  /** Function name when the failing step is a named function (may be shortened by production minifiers). */
  stepName?: string;
}

export type OnBefore = () => void | Promise<void>;

export type OnSuccess<T> = (result: T) => void | Promise<void>;

export type OnError<E = unknown> = (
  error: unknown,
  context: AsyncWaveErrorContext,
) => E | Promise<E>;

/** Hook invoked instead of `onError` when execution is cancelled via `options.signal`. */
export type OnAbort<A = void | Promise<void>> = (
  reason: unknown,
  context: AsyncWaveErrorContext,
) => A;

export type OnSettled<T> = (
  data: T | undefined,
  error: unknown,
) => void | Promise<void>;

/** Lifecycle, cancellation, and timeout options for {@link asyncWave}. */
export interface AsyncWaveOptions<
  T,
  E = never,
  A extends void | Promise<void> = never,
> {
  /**
   * Runs synchronously when `asyncWave` is called, before `tasks[0]`.
   * Supports sync and async functions (if a Promise/thenable is returned, `tasks[0]` waits for it).
   * Note: Do not reference the uninitialized return variable (`const p = asyncWave(...)`) inside `onBefore` (TDZ).
   */
  onBefore?: OnBefore;
  /** Runs after the pipeline succeeds. Side-effect hook; its return value does not overwrite the pipeline result. */
  onSuccess?(result: T): void | Promise<void>;
  /**
   * Receives runtime/timeout errors and `{ phase, stepIndex, stepName }`.
   * Returning any value (including `void`/`undefined`) recovers the Promise; `throw error` to keep it rejected.
   */
  onError?: OnError<E>;
  /**
   * Runs instead of `onError` when `options.signal` aborts (never on `timeout`).
   * Normal return absorbs cancellation and resolves the Promise to `undefined`; `throw reason` to keep it rejected.
   * When omitted, `signal` aborts fall back to `onError` (v2.0 compatible).
   */
  onAbort?: OnAbort<A>;
  /**
   * Runs once at the end regardless of outcome (including pre-aborted signals or input validation errors where `onBefore` was skipped).
   * Receives `(result, undefined)` on success, or `(undefined, originalReasonOrError)` on failure, abort, or recovery.
   */
  onSettled?(data: T | undefined, error: unknown): void | Promise<void>;
  /** Cancels pipeline flow immediately if already aborted or when `abort()` fires mid-flight. Pass the signal directly to `fetch()` as well to close underlying sockets. */
  signal?: AbortSignal;
  /** Maximum duration in milliseconds for the entire run (`RangeError` if not positive finite; routes an `Error` with `name === 'TimeoutError'` to `onError`). */
  timeout?: number;
}

export type ResolveInitial<T> = T extends (...args: never[]) => infer R
  ? Awaited<R>
  : Awaited<T>;

export type PipelineStep<In, Out> = (input: In) => Out;

export type DynamicTaskList<T extends readonly unknown[]> =
  number extends T['length']
    ? T
    : T extends readonly [
          unknown,
          unknown,
          unknown,
          unknown,
          unknown,
          unknown,
          unknown,
          unknown,
          unknown,
          unknown,
          unknown,
          ...unknown[],
        ]
      ? T
      : never;
