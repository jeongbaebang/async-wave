import type {
  AsyncWaveOptions,
  DynamicTaskList,
  PipelineStep,
  ResolveInitial,
} from '../@types';
import {
  type CancellationController,
  createCancellation,
} from './cancellation';
import { normalizeOptions } from './options';
import {
  type ExecutionOutcome,
  type ExecutionTracker,
  guardInitialPromise,
  notifySettled,
  resolveErrorOutcome,
  runPipeline,
  validateExecutionInputs,
} from './pipeline';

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

  // 호출 직후 동기 코드에서 원본 배열이 바뀌어도 전달 시점의 단계를 유지하도록 먼저 복사
  const taskSnapshot = Array.isArray(tasks) ? tasks.slice() : tasks;

  guardInitialPromise(taskSnapshot);

  // 모든 단계와 훅이 동기 함수여도 호출 직후 마이크로태스크를 한 번 양보해 비동기 실행 보장
  await Promise.resolve();

  const tracker: ExecutionTracker = { phase: 'pipeline' };
  let cancellation: CancellationController | undefined;
  let outcome: ExecutionOutcome<R, Awaited<E>>;

  try {
    const validTimeout = validateExecutionInputs(
      taskSnapshot,
      rawTimeout,
      signal,
      tracker,
    );
    cancellation = createCancellation(signal, validTimeout);

    if (onBefore) {
      tracker.phase = 'before';
      await cancellation.race(onBefore());
    }

    tracker.phase = 'pipeline';
    const pipelineResult = await runPipeline(
      taskSnapshot,
      cancellation,
      tracker,
    );

    if (onSuccess) {
      tracker.phase = 'success';
      tracker.stepIndex = undefined;
      tracker.stepName = undefined;
      await cancellation.race(onSuccess(pipelineResult as R));
    }

    // onSettled 대기 중 기존 타이머나 signal이 뒤늦게 터지지 않게 여기서 정리
    cancellation.cleanup();
    outcome = { kind: 'fulfilled', value: pipelineResult as R };
  } catch (error) {
    // onError 실행 전에 타이머·리스너 정리
    cancellation?.cleanup();
    outcome = await resolveErrorOutcome(error, tracker, onError);
  }

  await notifySettled(outcome, onSettled);

  if (outcome.kind === 'rejected') {
    throw outcome.error;
  }

  return outcome.value;
}
