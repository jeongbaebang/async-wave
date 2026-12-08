import type {
  AsyncWaveOptions,
  DynamicTaskList,
  OnAbort,
  PipelineStep,
  ResolveInitial,
} from '../@types';
import {
  type CancellationController,
  createCancellation,
  getAbortReason,
} from './cancellation';
import { normalizeOptions } from './options';
import {
  type ExecutionOutcome,
  type ExecutionTracker,
  guardInitialPromise,
  isPromiseLike,
  notifySettled,
  resolveAbortOutcome,
  resolveErrorOutcome,
  runPipeline,
  validateExecutionInputs,
} from './pipeline';

/**
 * Executes an initial value or task followed by sequential callbacks as a `Promise` pipeline,
 * with synchronous `onBefore` entry, `onSuccess`, `onError`, `onAbort`, `onSettled`, `AbortSignal`, and `timeout` support.
 *
 * @param tasks Array starting with a value, Promise, thenable, or function, followed by step callbacks. Never mutated.
 * @param options Optional lifecycle hooks, `AbortSignal`, and `timeout` (ms).
 * @returns Native `Promise` resolving to the final pipeline value, the recovery value returned by `onError`, or `undefined` when absorbed by `onAbort`.
 *
 * @example
 * ```ts
 * const user = await asyncWave(
 *   ['usr_101', fetchUser, normalizeUser],
 *   {
 *     signal: controller.signal,
 *     timeout: 5000,
 *     onBefore: () => setLoading(true),
 *     onError: (err, { phase, stepIndex, stepName }) => {
 *       reportError({ phase, stepIndex, stepName, err });
 *       return DEFAULT_USER;
 *     },
 *     onAbort: () => {},
 *     onSettled: (_data, error) => {
 *       if (error) controller.abort();
 *       setLoading(false);
 *     },
 *   },
 * );
 * ```
 */
export function asyncWave<E = never, A extends void | Promise<void> = never>(
  tasks: readonly [],
  options?: AsyncWaveOptions<undefined, E, A>,
): Promise<undefined | Awaited<E> | ([A] extends [never] ? never : undefined)>;
export function asyncWave<
  T0,
  E = never,
  A extends void | Promise<void> = never,
>(
  tasks: readonly [T0],
  options?: AsyncWaveOptions<NoInfer<ResolveInitial<T0>>, E, A>,
): Promise<
  ResolveInitial<T0> | Awaited<E> | ([A] extends [never] ? never : undefined)
>;
export function asyncWave<
  T0,
  T1,
  E = never,
  A extends void | Promise<void> = never,
>(
  tasks: readonly [T0, PipelineStep<ResolveInitial<T0>, T1>],
  options?: AsyncWaveOptions<NoInfer<Awaited<T1>>, E, A>,
): Promise<
  Awaited<T1> | Awaited<E> | ([A] extends [never] ? never : undefined)
>;
export function asyncWave<
  T0,
  T1,
  T2,
  E = never,
  A extends void | Promise<void> = never,
>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T2>>, E, A>,
): Promise<
  Awaited<T2> | Awaited<E> | ([A] extends [never] ? never : undefined)
>;
export function asyncWave<
  T0,
  T1,
  T2,
  T3,
  E = never,
  A extends void | Promise<void> = never,
>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
    PipelineStep<Awaited<T2>, T3>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T3>>, E, A>,
): Promise<
  Awaited<T3> | Awaited<E> | ([A] extends [never] ? never : undefined)
>;
export function asyncWave<
  T0,
  T1,
  T2,
  T3,
  T4,
  E = never,
  A extends void | Promise<void> = never,
>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
    PipelineStep<Awaited<T2>, T3>,
    PipelineStep<Awaited<T3>, T4>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T4>>, E, A>,
): Promise<
  Awaited<T4> | Awaited<E> | ([A] extends [never] ? never : undefined)
>;
export function asyncWave<
  T0,
  T1,
  T2,
  T3,
  T4,
  T5,
  E = never,
  A extends void | Promise<void> = never,
>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
    PipelineStep<Awaited<T2>, T3>,
    PipelineStep<Awaited<T3>, T4>,
    PipelineStep<Awaited<T4>, T5>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T5>>, E, A>,
): Promise<
  Awaited<T5> | Awaited<E> | ([A] extends [never] ? never : undefined)
>;
export function asyncWave<
  T0,
  T1,
  T2,
  T3,
  T4,
  T5,
  T6,
  E = never,
  A extends void | Promise<void> = never,
>(
  tasks: readonly [
    T0,
    PipelineStep<ResolveInitial<T0>, T1>,
    PipelineStep<Awaited<T1>, T2>,
    PipelineStep<Awaited<T2>, T3>,
    PipelineStep<Awaited<T3>, T4>,
    PipelineStep<Awaited<T4>, T5>,
    PipelineStep<Awaited<T5>, T6>,
  ],
  options?: AsyncWaveOptions<NoInfer<Awaited<T6>>, E, A>,
): Promise<
  Awaited<T6> | Awaited<E> | ([A] extends [never] ? never : undefined)
>;
export function asyncWave<
  T0,
  T1,
  T2,
  T3,
  T4,
  T5,
  T6,
  T7,
  E = never,
  A extends void | Promise<void> = never,
>(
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
  options?: AsyncWaveOptions<NoInfer<Awaited<T7>>, E, A>,
): Promise<
  Awaited<T7> | Awaited<E> | ([A] extends [never] ? never : undefined)
>;
export function asyncWave<
  T0,
  T1,
  T2,
  T3,
  T4,
  T5,
  T6,
  T7,
  T8,
  E = never,
  A extends void | Promise<void> = never,
>(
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
  options?: AsyncWaveOptions<NoInfer<Awaited<T8>>, E, A>,
): Promise<
  Awaited<T8> | Awaited<E> | ([A] extends [never] ? never : undefined)
>;
export function asyncWave<
  T0,
  T1,
  T2,
  T3,
  T4,
  T5,
  T6,
  T7,
  T8,
  T9,
  E = never,
  A extends void | Promise<void> = never,
>(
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
  options?: AsyncWaveOptions<NoInfer<Awaited<T9>>, E, A>,
): Promise<
  Awaited<T9> | Awaited<E> | ([A] extends [never] ? never : undefined)
>;
export function asyncWave<
  R = unknown,
  const T extends readonly unknown[] = readonly unknown[],
>(
  tasks: DynamicTaskList<T>,
  options?: Omit<AsyncWaveOptions<R, never, never>, 'onError'> & {
    onError?: undefined;
  },
): Promise<R>;
export function asyncWave<
  R = unknown,
  const T extends readonly unknown[] = readonly unknown[],
>(
  tasks: DynamicTaskList<T>,
  options: Omit<
    AsyncWaveOptions<R, never, void | Promise<void>>,
    'onError' | 'onAbort'
  > & {
    onError?: undefined;
    onAbort: OnAbort;
  },
): Promise<R | undefined>;
export function asyncWave<
  R = unknown,
  E = unknown,
  const T extends readonly unknown[] = readonly unknown[],
>(
  tasks: DynamicTaskList<T>,
  options?: AsyncWaveOptions<R, E, never>,
): Promise<R | Awaited<E>>;
export function asyncWave<
  R = unknown,
  E = unknown,
  const T extends readonly unknown[] = readonly unknown[],
>(
  tasks: DynamicTaskList<T>,
  options: Omit<AsyncWaveOptions<R, E, void | Promise<void>>, 'onAbort'> & {
    onAbort: OnAbort;
  },
): Promise<R | Awaited<E> | undefined>;
export async function asyncWave<R = unknown, E = never>(
  tasks: readonly unknown[],
  options?: AsyncWaveOptions<R, E, void | Promise<void>>,
): Promise<R | Awaited<E> | undefined> {
  const {
    onBefore,
    onSuccess,
    onError,
    onAbort,
    onSettled,
    signal,
    rawTimeout,
  } = normalizeOptions(options);

  // 호출 직후 동기 코드에서 원본 배열이 바뀌어도 전달 시점의 단계를 유지하도록 먼저 복사
  const taskSnapshot = Array.isArray(tasks) ? tasks.slice() : tasks;

  guardInitialPromise(taskSnapshot);

  const tracker: ExecutionTracker = { phase: 'pipeline' };
  let cancellation: CancellationController | undefined;
  let inputValidated = false;
  let hasSyncError = false;
  let syncError: unknown;
  let beforePromise: Promise<unknown> | undefined;

  try {
    const validTimeout = validateExecutionInputs(taskSnapshot, rawTimeout);
    inputValidated = true;

    if (signal?.aborted) {
      tracker.phase = 'before';
      throw getAbortReason(signal);
    }

    cancellation = createCancellation(signal, validTimeout);

    if (onBefore) {
      tracker.phase = 'before';
      const beforeResult = onBefore();
      if (isPromiseLike(beforeResult)) {
        beforePromise = Promise.resolve(beforeResult);
        // 1단계와 2단계 사이의 즉시 거부로 인한 unhandledRejection 방지
        beforePromise.catch(() => {});
      }
    }
  } catch (error) {
    cancellation?.cleanup();
    hasSyncError = true;
    syncError = error;
  }

  // onBefore 동기 진입 후 나머지 단계와 오류·종료 훅은 마이크로태스크 이후 비동기 실행 보장
  await Promise.resolve();

  let outcome: ExecutionOutcome<R, Awaited<E> | undefined>;

  try {
    if (hasSyncError) {
      throw syncError;
    }

    if (beforePromise) {
      await cancellation?.race(beforePromise);
    } else {
      tracker.phase = 'before';
      cancellation?.throwIfAborted();
    }

    tracker.phase = 'pipeline';
    const pipelineResult = await runPipeline(
      taskSnapshot,
      cancellation as CancellationController,
      tracker,
    );

    cancellation?.throwIfAborted();

    if (onSuccess) {
      tracker.phase = 'success';
      tracker.stepIndex = undefined;
      tracker.stepName = undefined;
      await cancellation?.race(onSuccess(pipelineResult as R));
    }

    // onSettled 대기 중 기존 타이머나 signal이 뒤늦게 터지지 않게 여기서 정리
    cancellation?.cleanup();
    outcome = { kind: 'fulfilled', value: pipelineResult as R };
  } catch (error) {
    const signalAbort =
      cancellation?.getSignalAbort() ??
      (inputValidated && signal?.aborted
        ? { reason: getAbortReason(signal) }
        : undefined);
    const resolvedError = signalAbort ? signalAbort.reason : error;

    // onError / onAbort 실행 전에 타이머·리스너 정리
    cancellation?.cleanup();

    if (signalAbort && onAbort) {
      outcome = await resolveAbortOutcome(resolvedError, tracker, onAbort);
    } else {
      outcome = await resolveErrorOutcome(resolvedError, tracker, onError);
    }
  }

  await notifySettled(outcome, onSettled);

  if (outcome.kind === 'rejected') {
    throw outcome.error;
  }

  return outcome.value;
}
