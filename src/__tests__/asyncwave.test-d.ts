import { describe, expectTypeOf, test } from 'vitest';
import {
  asyncWave,
  createWaveRunner,
  type DropWaveOutcome,
  type WaveErrorContext,
  type WaveOutcome,
  type WaveRunner,
  type WaveRunnerOptions,
} from '../index';
import {
  type DropWaveOutcome as ReactDropWaveOutcome,
  type WaveOutcome as ReactWaveOutcome,
  type WaveRunner as ReactWaveRunner,
  type WaveScope as ReactWaveScope,
  type UseWaveRunnerOptions,
  useWaveRunner,
} from '../react';

function useCheckWaveRunnerHooks() {
  const latest = useWaveRunner({ mode: 'latest' });
  expectTypeOf(latest.run(() => 1)).toEqualTypeOf<
    Promise<WaveOutcome<number>>
  >();
  expectTypeOf(latest.isRunning).toEqualTypeOf<boolean>();

  const drop = useWaveRunner({ mode: 'drop' });
  expectTypeOf(drop.run(() => 1)).toEqualTypeOf<
    Promise<DropWaveOutcome<number>>
  >();
}

describe('asyncWave v3 타입 추론 및 판별 유니온 내로잉', () => {
  test('asyncWave는 4-state WaveOutcome<T>를 반환하고 status 분기로 안전하게 내로잉된다', async () => {
    const promise = asyncWave(async (scope) => {
      const id = await scope.step('id', () => 123);
      return { id, name: 'wave' };
    });

    expectTypeOf(promise).toEqualTypeOf<
      Promise<WaveOutcome<{ id: number; name: string }>>
    >();

    const outcome = await promise;
    if (outcome.status === 'ok') {
      expectTypeOf(outcome.data).toEqualTypeOf<{ id: number; name: string }>();
    } else if (outcome.status === 'aborted') {
      expectTypeOf(outcome.reason).toEqualTypeOf<unknown>();
      expectTypeOf(outcome.context).toEqualTypeOf<WaveErrorContext>();
    } else if (outcome.status === 'timeout') {
      expectTypeOf(outcome.error).toEqualTypeOf<Error>();
      expectTypeOf(outcome.context).toEqualTypeOf<WaveErrorContext>();
    } else {
      expectTypeOf(outcome.status).toEqualTypeOf<'error'>();
      expectTypeOf(outcome.error).toEqualTypeOf<unknown>();
      expectTypeOf(outcome.context).toEqualTypeOf<WaveErrorContext>();
    }
  });

  test('createWaveRunner는 latest에서 WaveOutcome<T>, drop에서 DropWaveOutcome<T>를 추론한다', async () => {
    const latestRunner = createWaveRunner({ mode: 'latest' });
    const latestRes = latestRunner.run(async () => 'search-results');
    expectTypeOf(latestRes).toEqualTypeOf<Promise<WaveOutcome<string>>>();

    const dropRunner = createWaveRunner({ mode: 'drop' });
    const dropRes = dropRunner.run(async () => ({ orderId: 'ord_1' }));
    expectTypeOf(dropRes).toEqualTypeOf<
      Promise<DropWaveOutcome<{ orderId: string }>>
    >();

    const dropOutcome = await dropRes;
    if (dropOutcome.status === 'dropped') {
      expectTypeOf(dropOutcome).toEqualTypeOf<{ status: 'dropped' }>();
    }
  });

  test('satisfies WaveRunnerOptions는 리터럴 모드를 보존하지만 넓어진 WaveRunnerOptions는 DropWaveOutcome으로 분배된다', () => {
    const narrowOpts = { mode: 'latest' } satisfies WaveRunnerOptions;
    const narrowRunner = createWaveRunner(narrowOpts);
    expectTypeOf(narrowRunner.run(() => 1)).toEqualTypeOf<
      Promise<WaveOutcome<number>>
    >();

    const widenedOpts: WaveRunnerOptions = { mode: 'latest' };
    const widenedRunner = createWaveRunner(widenedOpts);
    expectTypeOf(widenedRunner.run(() => 1)).toEqualTypeOf<
      Promise<DropWaveOutcome<number>>
    >();
  });

  test('useWaveRunner는 모드별 run 반환 타입을 추론하고 옵션에 timeout을 허용하지 않는다', () => {
    void useCheckWaveRunnerHooks;

    expectTypeOf<UseWaveRunnerOptions<'latest'>>().toEqualTypeOf<{
      mode: 'latest';
    }>();

    const _invalidHookOpts: UseWaveRunnerOptions<'latest'> = {
      mode: 'latest',
      // @ts-expect-error timeout belongs exclusively to run(fn, { timeout })
      timeout: 5000,
    };
    void _invalidHookOpts;

    // async-wave/react에서 코어 타입을 이중 import 없이 재노출
    expectTypeOf<ReactWaveOutcome<string>>().toEqualTypeOf<
      WaveOutcome<string>
    >();
    expectTypeOf<ReactDropWaveOutcome<number>>().toEqualTypeOf<
      DropWaveOutcome<number>
    >();
    expectTypeOf<ReactWaveRunner<'latest'>>().toEqualTypeOf<
      WaveRunner<'latest'>
    >();
    expectTypeOf<ReactWaveScope['signal']>().toEqualTypeOf<AbortSignal>();
  });

  test('PromiseLike thenable 반환과 exactOptionalPropertyTypes 호환 옵션을 정확히 추론한다', () => {
    const thenable = {} as PromiseLike<{ id: string }>;
    const res = asyncWave((scope) => scope.step('db', () => thenable));
    expectTypeOf(res).toEqualTypeOf<Promise<WaveOutcome<{ id: string }>>>();

    const maybeSignal: AbortSignal | undefined = undefined;
    const maybeTimeout: number | undefined = undefined;
    const optRes = asyncWave(() => 1, {
      signal: maybeSignal,
      timeout: maybeTimeout,
    });
    expectTypeOf(optRes).toEqualTypeOf<Promise<WaveOutcome<number>>>();

    const runnerWithMaybeTimeout = createWaveRunner({
      mode: 'latest',
      timeout: maybeTimeout,
    });
    expectTypeOf(runnerWithMaybeTimeout.run(() => thenable)).toEqualTypeOf<
      Promise<WaveOutcome<{ id: string }>>
    >();
  });
});
