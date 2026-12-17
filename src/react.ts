import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import type {
  DropWaveOutcome,
  WaveErrorContext,
  WaveOptions,
  WaveOutcome,
  WaveRunner,
  WaveRunnerMode,
  WaveScope,
} from './@types';
import { isPlainObject, validateMode } from './core/options';
import { createWaveRunner } from './core/runner';

export type {
  DropWaveOutcome,
  WaveErrorContext,
  WaveOptions,
  WaveOutcome,
  WaveRunner,
  WaveRunnerMode,
  WaveScope,
};

/** Options for {@link useWaveRunner}. */
export interface UseWaveRunnerOptions<
  M extends WaveRunnerMode = WaveRunnerMode,
> {
  /** Concurrency policy fixed on mount (`'latest'` or `'drop'`). */
  mode: M;
}

/** Handle returned by {@link useWaveRunner}. */
export interface UseWaveRunnerResult<
  M extends WaveRunnerMode = WaveRunnerMode,
> {
  /** Executes a scoped async function under the runner's concurrency policy. */
  readonly run: WaveRunner<M>['run'];
  /** Immediately aborts the currently active run, if any. */
  readonly abort: WaveRunner<M>['abort'];
  /** `true` while an active run is in progress, `false` when idle. */
  readonly isRunning: boolean;
}

const getServerSnapshot = () => false;

function validateHookOptions<M extends WaveRunnerMode>(
  options: unknown,
): { mode: M } {
  if (!isPlainObject(options)) {
    throw new TypeError('useWaveRunner expects an options object.');
  }

  if (options.timeout !== undefined) {
    throw new TypeError(
      'useWaveRunner does not accept "timeout". Pass "timeout" to run(fn, { timeout }) instead.',
    );
  }

  return { mode: validateMode(options.mode, 'useWaveRunner') as M };
}

/**
 * React hook that binds a {@link WaveRunner} to component lifecycle:
 * subscribes to `isRunning` via `useSyncExternalStore` (SSR-safe) and aborts in-flight work on unmount.
 */
export function useWaveRunner<M extends WaveRunnerMode>(
  options: UseWaveRunnerOptions<M>,
): UseWaveRunnerResult<M> {
  const [runner] = useState(() =>
    createWaveRunner(validateHookOptions<M>(options)),
  );

  const subscribe = useCallback(
    (onStoreChange: () => void) => runner.subscribe(() => onStoreChange()),
    [runner],
  );
  const getSnapshot = useCallback(() => runner.isRunning, [runner]);

  const isRunning = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  useEffect(() => {
    return () => {
      runner.abort();
    };
  }, [runner]);

  return useMemo(
    () => ({
      run: runner.run,
      abort: runner.abort,
      isRunning,
    }),
    [runner, isRunning],
  );
}
