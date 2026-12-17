import type { WaveOptions, WaveOutcome, WaveScope } from '../@types';
import { executeWave, preflightWaveRun } from './scope';

/**
 * Executes a scoped async function with a composite `AbortSignal`, optional `timeout`,
 * and minifier-safe `scope.step(id, fn)` error diagnostics.
 *
 * Never rejects — always resolves to a discriminated {@link WaveOutcome} union.
 */
export async function asyncWave<T>(
  fn: (scope: WaveScope) => T | PromiseLike<T>,
  options?: WaveOptions,
): Promise<WaveOutcome<T>> {
  const pre = preflightWaveRun(fn, options);
  if (!pre.ok) {
    return pre.outcome;
  }

  return executeWave(fn, [pre.signal], pre.timeout);
}

export { createWaveRunner } from './runner';
