/** Diagnostic context attached to non-ok outcomes from {@link asyncWave} or {@link WaveRunner.run}. */
export interface WaveErrorContext {
  /** Explicit step identifier provided via `scope.step(id, fn)` when uniquely attributable. */
  stepId?: string;
}

/** Non-throwing discriminated union returned by {@link asyncWave} and `latest`-mode {@link WaveRunner.run}. */
export type WaveOutcome<T> =
  | { status: 'ok'; data: T }
  | { status: 'aborted'; reason: unknown; context: WaveErrorContext }
  | { status: 'timeout'; error: Error; context: WaveErrorContext }
  | { status: 'error'; error: unknown; context: WaveErrorContext };

/** Non-throwing discriminated union returned by `drop`-mode {@link WaveRunner.run}. */
export type DropWaveOutcome<T> = WaveOutcome<T> | { status: 'dropped' };

/** Scoped execution handle passed to the callback of {@link asyncWave} and {@link WaveRunner.run}. */
export interface WaveScope {
  /** Composite AbortSignal combining external signals, runner cancellation, timeout, and uncaught scope failure. */
  readonly signal: AbortSignal;
  /** Minifier-safe diagnostic checkpoint wrapping a 0-argument callback. */
  step<T>(id: string, fn: () => T | PromiseLike<T>): Promise<T>;
}

/** Per-execution options for {@link asyncWave} and {@link WaveRunner.run}. */
export interface WaveOptions {
  /** External AbortSignal that cancels the run when aborted. */
  signal?: AbortSignal | undefined;
  /** Maximum duration in milliseconds (positive finite number <= 2,147,483,647). */
  timeout?: number | undefined;
}

/** Concurrency policy for {@link createWaveRunner}. */
export type WaveRunnerMode = 'latest' | 'drop';

/** Configuration options for {@link createWaveRunner}. */
export interface WaveRunnerOptions<M extends WaveRunnerMode = WaveRunnerMode> {
  /** Concurrency policy: `'latest'` aborts the previous run; `'drop'` ignores concurrent runs while busy. */
  mode: M;
  /** Default timeout in milliseconds for each `run()` call (<= 2,147,483,647). Overridden by `run()` options.timeout. */
  timeout?: number | undefined;
}

/** Listener notified when a {@link WaveRunner}'s `isRunning` state transitions between idle and busy. */
export type WaveRunningListener = (isRunning: boolean) => void;

/** Reusable concurrency controller returned by {@link createWaveRunner}. */
export interface WaveRunner<M extends WaveRunnerMode = WaveRunnerMode> {
  /** `true` while an active run is in progress, `false` when idle. */
  readonly isRunning: boolean;
  /** Executes `fn` under the runner's concurrency policy and resolves to a non-throwing outcome union. */
  run<T>(
    fn: (scope: WaveScope) => T | PromiseLike<T>,
    options?: WaveOptions,
  ): Promise<M extends 'drop' ? DropWaveOutcome<T> : WaveOutcome<T>>;
  /** Immediately aborts the currently active run, if any. The runner remains reusable. */
  abort(reason?: unknown): void;
  /** Subscribes to `isRunning` state transitions (idle ↔ busy edges only). Returns an unsubscribe function. */
  subscribe(listener: WaveRunningListener): () => void;
}
