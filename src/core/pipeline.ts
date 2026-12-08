import type {
  AsyncWaveErrorContext,
  AsyncWaveErrorPhase,
  OnAbort,
  OnError,
  OnSettled,
} from '../@types';
import type { CancellationController } from './cancellation';
import { validateTimeout } from './options';

export interface ExecutionTracker {
  phase: AsyncWaveErrorPhase;
  stepIndex?: number;
  stepName?: string;
}

export type ExecutionOutcome<R, E> =
  | { kind: 'fulfilled'; value: R }
  | { kind: 'recovered'; value: E; error: unknown }
  | { kind: 'rejected'; error: unknown };

function getStepName(step: unknown): string | undefined {
  if (typeof step !== 'function' || !step.name) {
    return undefined;
  }
  return step.name;
}

function describeValueType(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  return typeof value;
}

function resolveInitialTask(first: unknown): unknown {
  if (typeof first === 'function') {
    return (first as () => unknown)();
  }
  return first;
}

// stepIndex·stepName이 없으면 프로퍼티 자체를 빼서 v2 컨텍스트 형식 유지
function buildErrorContext(tracker: ExecutionTracker): AsyncWaveErrorContext {
  if (tracker.phase !== 'pipeline' || tracker.stepIndex === undefined) {
    return { phase: tracker.phase };
  }
  if (tracker.stepName === undefined) {
    return { phase: tracker.phase, stepIndex: tracker.stepIndex };
  }
  return {
    phase: tracker.phase,
    stepIndex: tracker.stepIndex,
    stepName: tracker.stepName,
  };
}

export function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as PromiseLike<unknown>).then === 'function'
  );
}

// 시작 직후 양보나 onBefore 실패 시 이미 reject된 tasks[0]의 unhandledRejection 방지
export function guardInitialPromise(tasks: readonly unknown[]): void {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    return;
  }

  const initial = tasks[0];
  if (initial instanceof Promise) {
    initial.catch(() => {});
  }
}

export function validateExecutionInputs(
  tasks: readonly unknown[],
  rawTimeout: unknown,
): number | undefined {
  if (!Array.isArray(tasks)) {
    throw new TypeError('asyncWave expects an array as its first argument.');
  }

  return validateTimeout(rawTimeout);
}

export async function runPipeline(
  tasks: readonly unknown[],
  cancellation: CancellationController,
  tracker: ExecutionTracker,
): Promise<unknown> {
  cancellation.throwIfAborted();

  if (tasks.length === 0) {
    return undefined;
  }

  tracker.stepIndex = 0;
  const first = tasks[0];
  tracker.stepName = getStepName(first);

  let result = await cancellation.race(resolveInitialTask(first));

  for (let i = 1; i < tasks.length; i += 1) {
    cancellation.throwIfAborted();

    tracker.stepIndex = i;
    // 비함수 단계 TypeError에 직전 단계 함수 이름이 섞이지 않게 초기화
    tracker.stepName = undefined;

    const step = tasks[i];
    if (typeof step !== 'function') {
      throw new TypeError(
        `asyncWave expected a function at index ${i}, but received ${describeValueType(step)}.`,
      );
    }

    tracker.stepName = getStepName(step);
    result = await cancellation.race(
      (step as (input: unknown) => unknown)(result),
    );
  }

  return result;
}

export async function resolveErrorOutcome<E>(
  error: unknown,
  tracker: ExecutionTracker,
  onError: OnError<E> | undefined,
): Promise<ExecutionOutcome<never, Awaited<E>>> {
  if (!onError) {
    return { kind: 'rejected', error };
  }

  const context = buildErrorContext(tracker);

  try {
    const recoveredValue = await onError(error, context);
    return { kind: 'recovered', value: recoveredValue, error };
  } catch (rethrowError) {
    return { kind: 'rejected', error: rethrowError };
  }
}

export async function resolveAbortOutcome(
  reason: unknown,
  tracker: ExecutionTracker,
  onAbort: OnAbort,
): Promise<ExecutionOutcome<never, undefined>> {
  const context = buildErrorContext(tracker);

  try {
    await onAbort(reason, context);
    return { kind: 'recovered', value: undefined, error: reason };
  } catch (rethrowError) {
    return { kind: 'rejected', error: rethrowError };
  }
}

export async function notifySettled<R, E>(
  outcome: ExecutionOutcome<R, E>,
  onSettled: OnSettled<R> | undefined,
): Promise<void> {
  if (!onSettled) {
    return;
  }

  if (outcome.kind === 'fulfilled') {
    await onSettled(outcome.value, undefined);
    return;
  }

  // v2 규약상 onError·onAbort로 복구해도 onSettled에는 (undefined, 원본 에러/사유)를 전달
  await onSettled(undefined, outcome.error);
}
