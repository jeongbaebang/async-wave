import type {
  AsyncWaveErrorContext,
  AsyncWaveErrorPhase,
  AsyncWaveOptions,
  DynamicTaskList,
  PipelineStep,
  ResolveInitial,
} from '../@types';
import {
  type CancellationController,
  createCancellation,
  getAbortReason,
} from './cancellation';
import { normalizeOptions, validateTimeout } from './options';

/**
 * Executes an initial value or task followed by sequential callbacks as a `Promise` pipeline,
 * with lifecycle hooks (`onBefore`, `onSuccess`, `onError`, `onSettled`), cancellation, and timeout support.
 *
 * @param tasks Array starting with a value, Promise, thenable, or function, followed by step callbacks. Never mutated.
 * @param options Optional lifecycle hooks, `AbortSignal`, and `timeout` (ms).
 * @returns Native `Promise` resolving to the final pipeline value or the recovery value returned by `onError`.
 *
 * @example
 * ```ts
 * const user = await asyncWave(
 *   ['usr_101', fetchUser, normalizeUser],
 *   {
 *     timeout: 5000,
 *     onBefore: () => setLoading(true),
 *     onError: (err, { phase, stepIndex, stepName }) => {
 *       reportError({ phase, stepIndex, stepName, err });
 *       return DEFAULT_USER;
 *     },
 *     onSettled: () => setLoading(false),
 *   },
 * );
 * ```
 */
export function asyncWave<E = never>(
  tasks: readonly [],
  options?: AsyncWaveOptions<undefined, E>,
): Promise<undefined | Awaited<E>>;
export function asyncWave<T0, E = never>(
  tasks: readonly [T0],
  options?: AsyncWaveOptions<NoInfer<ResolveInitial<T0>>, E>,
): Promise<ResolveInitial<T0> | Awaited<E>>;
export function asyncWave<T0, T1, E = never>(
  tasks: readonly [T0, PipelineStep<ResolveInitial<T0>, T1>],
  options?: AsyncWaveOptions<NoInfer<Awaited<T1>>, E>,
): Promise<Awaited<T1> | Awaited<E>>;
export function asyncWave<T0, T1, T2, E = never>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T2>>, E>,
): Promise<Awaited<T2> | Awaited<E>>;
export function asyncWave<T0, T1, T2, T3, E = never>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
    PipelineStep<Awaited<T2>, T3>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T3>>, E>,
): Promise<Awaited<T3> | Awaited<E>>;
export function asyncWave<T0, T1, T2, T3, T4, E = never>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
    PipelineStep<Awaited<T2>, T3>,
    PipelineStep<Awaited<T3>, T4>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T4>>, E>,
): Promise<Awaited<T4> | Awaited<E>>;
export function asyncWave<T0, T1, T2, T3, T4, T5, E = never>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
    PipelineStep<Awaited<T2>, T3>,
    PipelineStep<Awaited<T3>, T4>,
    PipelineStep<Awaited<T4>, T5>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T5>>, E>,
): Promise<Awaited<T5> | Awaited<E>>;
export function asyncWave<T0, T1, T2, T3, T4, T5, T6, E = never>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
    PipelineStep<Awaited<T2>, T3>,
    PipelineStep<Awaited<T3>, T4>,
    PipelineStep<Awaited<T4>, T5>,
    PipelineStep<Awaited<T5>, T6>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T6>>, E>,
): Promise<Awaited<T6> | Awaited<E>>;
export function asyncWave<T0, T1, T2, T3, T4, T5, T6, T7, E = never>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
    PipelineStep<Awaited<T2>, T3>,
    PipelineStep<Awaited<T3>, T4>,
    PipelineStep<Awaited<T4>, T5>,
    PipelineStep<Awaited<T5>, T6>,
    PipelineStep<Awaited<T6>, T7>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T7>>, E>,
): Promise<Awaited<T7> | Awaited<E>>;
export function asyncWave<T0, T1, T2, T3, T4, T5, T6, T7, T8, E = never>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
    PipelineStep<Awaited<T2>, T3>,
    PipelineStep<Awaited<T3>, T4>,
    PipelineStep<Awaited<T4>, T5>,
    PipelineStep<Awaited<T5>, T6>,
    PipelineStep<Awaited<T6>, T7>,
    PipelineStep<Awaited<T7>, T8>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T8>>, E>,
): Promise<Awaited<T8> | Awaited<E>>;
export function asyncWave<T0, T1, T2, T3, T4, T5, T6, T7, T8, T9, E = never>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
    PipelineStep<Awaited<T2>, T3>,
    PipelineStep<Awaited<T3>, T4>,
    PipelineStep<Awaited<T4>, T5>,
    PipelineStep<Awaited<T5>, T6>,
    PipelineStep<Awaited<T6>, T7>,
    PipelineStep<Awaited<T7>, T8>,
    PipelineStep<Awaited<T8>, T9>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T9>>, E>,
): Promise<Awaited<T9> | Awaited<E>>;
export function asyncWave<
  R = unknown,
  const T extends readonly unknown[] = readonly unknown[],
>(
  tasks: DynamicTaskList<T>,
  options?: Omit<AsyncWaveOptions<R, never>, 'onError'> & {
    onError?: undefined;
  },
): Promise<R>;
export function asyncWave<
  R = unknown,
  E = unknown,
  const T extends readonly unknown[] = readonly unknown[],
>(
  tasks: DynamicTaskList<T>,
  options?: AsyncWaveOptions<R, E>,
): Promise<R | Awaited<E>>;
export async function asyncWave<R = unknown, E = never>(
  tasks: readonly unknown[],
  options?: AsyncWaveOptions<R, E>,
): Promise<R | Awaited<E>> {
  const { onBefore, onSuccess, onError, onSettled, signal, rawTimeout } =
    normalizeOptions(options);

  // `onBefore`가 실패할 때 이미 거부된 `tasks[0]` 프로미스가 미처리 거부(unhandledRejection)를 일으키지 않게 방어한다.
  if (Array.isArray(tasks) && tasks.length > 0 && tasks[0] instanceof Promise) {
    tasks[0].catch(() => {});
  }

  // 모든 입력과 훅이 동기 함수여도 항상 비동기로 실행한다.
  await Promise.resolve();

  let phase: AsyncWaveErrorPhase = 'pipeline';
  let stepIndex: number | undefined;
  let stepName: string | undefined;
  let pipelineResult: unknown;
  let finalValue: unknown;
  let succeeded = false;
  let hasError = false;
  let settledError: unknown;
  let shouldRethrow = false;
  let cancellation: CancellationController | undefined;

  try {
    if (!Array.isArray(tasks)) {
      throw new TypeError('asyncWave expects an array as its first argument.');
    }

    const validTimeout = validateTimeout(rawTimeout);

    if (signal?.aborted) {
      phase = 'before';
      throw getAbortReason(signal);
    }

    cancellation = createCancellation(signal, validTimeout);
    const copiedTasks = [...tasks];

    if (onBefore) {
      phase = 'before';
      await cancellation.race(onBefore());
    }

    phase = 'pipeline';
    if (copiedTasks.length === 0) {
      pipelineResult = undefined;
    } else {
      stepIndex = 0;
      const first = copiedTasks[0];
      stepName =
        typeof first === 'function' && first.name ? first.name : undefined;
      pipelineResult = await cancellation.race(
        typeof first === 'function' ? (first as () => unknown)() : first,
      );

      for (let i = 1; i < copiedTasks.length; i += 1) {
        stepIndex = i;
        stepName = undefined;
        const step = copiedTasks[i];
        if (typeof step !== 'function') {
          throw new TypeError(
            `asyncWave expected a function at index ${i}, but received ${step === null ? 'null' : typeof step}.`,
          );
        }
        stepName = step.name || undefined;
        pipelineResult = await cancellation.race(
          (step as (input: unknown) => unknown)(pipelineResult),
        );
      }
    }

    if (onSuccess) {
      phase = 'success';
      stepIndex = undefined;
      stepName = undefined;
      await cancellation.race(onSuccess(pipelineResult as R));
    }

    cancellation.cleanup();
    succeeded = true;
    finalValue = pipelineResult;
  } catch (error) {
    cancellation?.cleanup();
    hasError = true;
    settledError = error;

    if (onError) {
      const context: AsyncWaveErrorContext =
        phase === 'pipeline' && stepIndex !== undefined
          ? stepName !== undefined
            ? { phase, stepIndex, stepName }
            : { phase, stepIndex }
          : { phase };

      try {
        finalValue = await onError(error, context);
      } catch (rethrowError) {
        settledError = rethrowError;
        shouldRethrow = true;
      }
    } else {
      shouldRethrow = true;
    }
  } finally {
    cancellation?.cleanup();
    if (onSettled) {
      await onSettled(
        succeeded ? (pipelineResult as R) : undefined,
        hasError ? settledError : undefined,
      );
    }
  }

  if (shouldRethrow) {
    throw settledError;
  }

  return finalValue as R | Awaited<E>;
}
