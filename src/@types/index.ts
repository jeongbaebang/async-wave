/** Execution phase where an error occurred in {@link asyncWave}. */
export type AsyncWaveErrorPhase = 'before' | 'pipeline' | 'success';

/** Diagnostic context passed as the second argument to `onError`. */
export interface AsyncWaveErrorContext {
  /** Lifecycle phase in which the error occurred. */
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

export type OnSettled<T> = (
  data: T | undefined,
  error: unknown,
) => void | Promise<void>;

/** Lifecycle, cancellation, and timeout options for {@link asyncWave}. */
export interface AsyncWaveOptions<T, E = never> {
  /** Runs before `tasks[0]`. Supports sync and async functions; failure skips the pipeline and `onSuccess`. */
  onBefore?: OnBefore;
  /** Runs after the pipeline succeeds. Side-effect hook; its return value does not overwrite the pipeline result. */
  onSuccess?(result: T): void | Promise<void>;
  /** Receives the original error and location context. Returning any value (including `void`/`undefined`) recovers the Promise; re-throw `error` to keep it rejected. */
  onError?: OnError<E>;
  /** Runs once at the end regardless of outcome: receives `(result, undefined)` on success, or `(undefined, error)` on failure and after `onError` recovery. Awaited before settling; return value is ignored. */
  onSettled?(data: T | undefined, error: unknown): void | Promise<void>;
  /** Cancels execution immediately if already aborted or when `abort()` fires mid-flight. Check `error.name === 'AbortError'` rather than `instanceof DOMException`. */
  signal?: AbortSignal;
  /** Maximum duration in milliseconds for the entire run (`RangeError` if not positive finite; rejects with an `Error` named `'TimeoutError'` on timeout — check `error.name === 'TimeoutError'`). */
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
