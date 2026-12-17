import vm from 'node:vm';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { asyncWave } from '../index';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class CustomAppError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'CustomAppError';
    this.code = code;
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('asyncWave v3 기본 동작', () => {
  test('동기 및 비동기 콜백의 반환값을 ok 판별 유니온으로 반환한다', async () => {
    const syncOutcome = await asyncWave(() => 42);
    expect(syncOutcome).toEqual({ status: 'ok', data: 42 });

    const asyncOutcome = await asyncWave(async (scope) => {
      const a = await scope.step('load', async () => 'hello');
      const b = await scope.step('format', () => `${a} wave`);
      return b;
    });
    expect(asyncOutcome).toEqual({ status: 'ok', data: 'hello wave' });
  });

  test('falsy 반환값(0, "", false, null, undefined)을 손실 없이 보존한다', async () => {
    expect(await asyncWave(() => 0)).toEqual({ status: 'ok', data: 0 });
    expect(await asyncWave(() => '')).toEqual({ status: 'ok', data: '' });
    expect(await asyncWave(() => false)).toEqual({ status: 'ok', data: false });
    expect(await asyncWave(() => null)).toEqual({ status: 'ok', data: null });
    expect(await asyncWave(() => undefined)).toEqual({
      status: 'ok',
      data: undefined,
    });
  });

  test('옵션 없이 실행해도 유효한 scope.signal을 제공한다', async () => {
    let observedSignal: AbortSignal | undefined;

    const outcome = await asyncWave(async (scope) => {
      observedSignal = scope.signal;
      return scope.signal.aborted;
    });

    expect(outcome).toEqual({ status: 'ok', data: false });
    expect(observedSignal).toBeInstanceOf(AbortSignal);
    expect(observedSignal?.aborted).toBe(false);
  });
});

describe('합성 AbortSignal과 abort vs timeout 분리', () => {
  test('외부 signal 취소 시 scope.signal이 동기적으로 중단되고 aborted를 반환한다', async () => {
    const controller = new AbortController();
    let socketClosed = false;
    let observedReason: unknown;

    const pending = asyncWave(
      async (scope) => {
        return scope.step(
          'fetchUser',
          () =>
            new Promise<string>((_resolve, reject) => {
              scope.signal.addEventListener(
                'abort',
                () => {
                  socketClosed = true;
                  observedReason = scope.signal.reason;
                  reject(scope.signal.reason);
                },
                { once: true },
              );
            }),
        );
      },
      { signal: controller.signal },
    );

    const customReason = new Error('user navigated away');
    controller.abort(customReason);

    expect(socketClosed).toBe(true);
    expect(observedReason).toBe(customReason);

    const outcome = await pending;
    expect(outcome).toEqual({
      status: 'aborted',
      reason: customReason,
      context: { stepId: 'fetchUser' },
    });
  });

  test('timeout 만료 시 scope.signal도 함께 중단되고 TimeoutError와 함께 timeout 상태를 반환한다', async () => {
    vi.useFakeTimers();
    let socketClosed = false;

    const pending = asyncWave(
      async (scope) => {
        return scope.step(
          'slowQuery',
          () =>
            new Promise<string>((_resolve, reject) => {
              scope.signal.addEventListener(
                'abort',
                () => {
                  socketClosed = true;
                  reject(scope.signal.reason);
                },
                { once: true },
              );
            }),
        );
      },
      { timeout: 100 },
    );

    await vi.advanceTimersByTimeAsync(100);

    expect(socketClosed).toBe(true);
    const outcome = await pending;
    expect(outcome.status).toBe('timeout');
    if (outcome.status === 'timeout') {
      expect(outcome.error).toBeInstanceOf(Error);
      expect(outcome.error.name).toBe('TimeoutError');
      expect(outcome.context).toEqual({ stepId: 'slowQuery' });
    }
  });

  test('step() 바깥의 non-abortable await도 timeout/abort 시 hang 없이 즉시 종료한다', async () => {
    vi.useFakeTimers();

    const timeoutPending = asyncWave(
      async () => {
        await new Promise<void>(() => {});
        return 'never';
      },
      { timeout: 50 },
    );

    await vi.advanceTimersByTimeAsync(50);
    const timeoutOutcome = await timeoutPending;
    expect(timeoutOutcome.status).toBe('timeout');
    if (timeoutOutcome.status === 'timeout') {
      expect(timeoutOutcome.error.name).toBe('TimeoutError');
      expect(timeoutOutcome.context).toEqual({});
    }

    const controller = new AbortController();
    const abortPending = asyncWave(
      async () => {
        await new Promise<void>(() => {});
        return 'never';
      },
      { signal: controller.signal },
    );

    controller.abort('manual-stop');
    const abortOutcome = await abortPending;
    expect(abortOutcome).toEqual({
      status: 'aborted',
      reason: 'manual-stop',
      context: {},
    });
  });

  test('signal과 timeout이 모두 있을 때 먼저 발생한 원인 1회만 확정된다(first-writer-wins)', async () => {
    vi.useFakeTimers();

    const ac1 = new AbortController();
    const p1 = asyncWave(
      async () => {
        await new Promise<void>(() => {});
      },
      { signal: ac1.signal, timeout: 100 },
    );

    await vi.advanceTimersByTimeAsync(40);
    ac1.abort('early-abort');
    await vi.advanceTimersByTimeAsync(100);

    expect(await p1).toEqual({
      status: 'aborted',
      reason: 'early-abort',
      context: {},
    });

    const ac2 = new AbortController();
    const p2 = asyncWave(
      async () => {
        await new Promise<void>(() => {});
      },
      { signal: ac2.signal, timeout: 50 },
    );

    await vi.advanceTimersByTimeAsync(50);
    ac2.abort('late-abort');

    const outcome2 = await p2;
    expect(outcome2.status).toBe('timeout');
  });

  test('이미 취소된 signal이면 콜백을 호출하지 않고 즉시 aborted를 반환한다', async () => {
    const controller = new AbortController();
    controller.abort('already-aborted');

    const fn = vi.fn(() => 'should-not-run');
    const outcome = await asyncWave(fn, { signal: controller.signal });

    expect(fn).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      status: 'aborted',
      reason: 'already-aborted',
      context: {},
    });
  });

  test('커스텀 signal의 reason이 undefined이면 기본 AbortError로 대체하고 falsy reason(null, 0, false, "")은 그대로 보존한다', async () => {
    const legacySignal = {
      aborted: true,
      reason: undefined,
      addEventListener() {},
      removeEventListener() {},
    } as unknown as AbortSignal;

    const legacyOutcome = await asyncWave(() => 1, { signal: legacySignal });
    expect(legacyOutcome.status).toBe('aborted');
    if (legacyOutcome.status === 'aborted') {
      expect(legacyOutcome.reason).toBeInstanceOf(Error);
      expect((legacyOutcome.reason as Error).name).toBe('AbortError');
    }

    for (const reason of [null, 0, false, '']) {
      const controller = new AbortController();
      controller.abort(reason);
      const outcome = await asyncWave(() => 1, { signal: controller.signal });
      expect(outcome).toEqual({
        status: 'aborted',
        reason,
        context: {},
      });
    }
  });

  test('외부 signal로 AbortSignal.timeout()을 넘기면 외부 signal 경로이므로 aborted로 분류된다', async () => {
    const externalTimeoutSignal = AbortSignal.timeout(10);
    const outcome = await asyncWave(
      async () => {
        await new Promise<void>(() => {});
      },
      { signal: externalTimeoutSignal },
    );

    expect(outcome.status).toBe('aborted');
  });

  test('node:vm cross-realm AbortSignal도 TypeError 없이 합성·취소된다', async () => {
    const crossRealmController = vm.runInNewContext(`
      (() => {
        const listeners = new Set();
        const signal = {
          aborted: false,
          reason: undefined,
          addEventListener(type, fn) {
            if (type === 'abort') listeners.add(fn);
          },
          removeEventListener(type, fn) {
            if (type === 'abort') listeners.delete(fn);
          },
        };
        return {
          signal,
          abort(reason) {
            if (signal.aborted) return;
            signal.aborted = true;
            signal.reason = reason;
            for (const fn of [...listeners]) fn();
            listeners.clear();
          },
        };
      })()
    `) as { signal: AbortSignal; abort: (reason?: unknown) => void };

    expect(crossRealmController.signal instanceof AbortSignal).toBe(false);
    expect(() => AbortSignal.any([crossRealmController.signal])).toThrow(
      TypeError,
    );

    let innerAborted = false;

    const pending = asyncWave(
      async (scope) => {
        scope.signal.addEventListener('abort', () => {
          innerAborted = true;
        });
        await new Promise<void>(() => {});
      },
      { signal: crossRealmController.signal },
    );

    crossRealmController.abort('vm-cancel');
    const outcome = await pending;

    expect(innerAborted).toBe(true);
    expect(outcome).toEqual({
      status: 'aborted',
      reason: 'vm-cancel',
      context: {},
    });
  });

  test('실행 완료 후 외부 signal의 abort 리스너와 timeout 타이머를 정리한다', async () => {
    const removeSpy = vi.fn();
    const fakeSignal = {
      aborted: false,
      reason: undefined,
      addEventListener: vi.fn(),
      removeEventListener: removeSpy,
    } as unknown as AbortSignal;

    const outcome = await asyncWave(async () => 'done', {
      signal: fakeSignal,
      timeout: 5000,
    });

    expect(outcome).toEqual({ status: 'ok', data: 'done' });
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });

  test('외부 signal이 취소되면 마이크로태스크 정산 전에도 timeout 타이머와 잔여 리스너를 즉시 정리한다', async () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const ac = new AbortController();

    const pending = asyncWave(
      async () => {
        await new Promise<void>(() => {});
      },
      { signal: ac.signal, timeout: 60_000 },
    );

    expect(vi.getTimerCount()).toBe(1);
    ac.abort('immediate-cleanup');
    // await 이전 동기 시점에 이미 타이머가 해제되어야 함
    expect(vi.getTimerCount()).toBe(0);
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);

    expect(await pending).toEqual({
      status: 'aborted',
      reason: 'immediate-cleanup',
      context: {},
    });
    clearTimeoutSpy.mockRestore();
  });
});

describe('step(id, () => ...) WeakMap 진단과 병렬/중첩 불변식', () => {
  test('WeakMap 태깅은 instanceof, err.code, Object.freeze된 에러를 원본 그대로 보존한다', async () => {
    const frozenError = Object.freeze(
      new CustomAppError('frozen failure', 'E_FROZEN'),
    );

    const outcome = await asyncWave(async (scope) => {
      await scope.step('validate', () => {
        throw frozenError;
      });
    });

    expect(outcome.status).toBe('error');
    if (outcome.status === 'error') {
      expect(outcome.error).toBe(frozenError);
      expect(outcome.error).toBeInstanceOf(CustomAppError);
      expect((outcome.error as CustomAppError).code).toBe('E_FROZEN');
      expect(outcome.context).toEqual({ stepId: 'validate' });
    }
  });

  test('함수를 throw한 경우에도 WeakMap 키로 stepId를 보존한다', async () => {
    const thrownFn = () => 'marker';

    const outcome = await asyncWave(async (scope) => {
      await scope.step('fnThrow', () => {
        throw thrownFn;
      });
    });

    expect(outcome).toEqual({
      status: 'error',
      error: thrownFn,
      context: { stepId: 'fnThrow' },
    });
  });

  test('원시값 throw(string, number, null, undefined, symbol)는 오귀속 없이 context: {}를 반환한다', async () => {
    for (const primitive of ['boom', 404, null, undefined, Symbol('err')]) {
      const outcome = await asyncWave(async (scope) => {
        await scope.step('parse', () => {
          throw primitive;
        });
      });

      expect(outcome).toEqual({
        status: 'error',
        error: primitive,
        context: {},
      });
    }
  });

  test('step 바깥 에러와 빈 문자열 stepId는 context: {}를 반환한다', async () => {
    const outsideErr = new Error('outside');
    const outsideOutcome = await asyncWave(async () => {
      throw outsideErr;
    });
    expect(outsideOutcome).toEqual({
      status: 'error',
      error: outsideErr,
      context: {},
    });

    const emptyIdErr = new Error('empty-id');
    const emptyIdOutcome = await asyncWave(async (scope) => {
      await scope.step('', () => {
        throw emptyIdErr;
      });
    });
    expect(emptyIdOutcome).toEqual({
      status: 'error',
      error: emptyIdErr,
      context: {},
    });
  });

  test('중첩 step에서 안쪽 단계 에러는 안쪽 stepId를 유지하고, 중첩 실행 중 전역 취소는 context: {}를 반환한다', async () => {
    const innerErr = new Error('inner failed');
    const errOutcome = await asyncWave(async (scope) => {
      await scope.step('outer', async () => {
        await scope.step('inner', () => {
          throw innerErr;
        });
      });
    });

    expect(errOutcome).toEqual({
      status: 'error',
      error: innerErr,
      context: { stepId: 'inner' },
    });

    const ac = new AbortController();
    const abortPending = asyncWave(
      async (scope) => {
        await scope.step('outer', async () => {
          await scope.step('inner', () => new Promise<void>(() => {}));
        });
      },
      { signal: ac.signal },
    );

    ac.abort('nested-abort');
    expect(await abortPending).toEqual({
      status: 'aborted',
      reason: 'nested-abort',
      context: {},
    });
  });

  test('Promise.all 병렬 단계 중 하나가 예외를 던지면 해당 stepId를 정확히 귀속한다', async () => {
    const errA = new Error('A failed');
    const deferredB = createDeferred<string>();

    const outcome = await asyncWave(async (scope) => {
      return Promise.all([
        scope.step('stepA', async () => {
          await Promise.resolve();
          throw errA;
        }),
        scope.step('stepB', () => deferredB.promise),
      ]);
    });

    expect(outcome).toEqual({
      status: 'error',
      error: errA,
      context: { stepId: 'stepA' },
    });
  });

  test('Promise.all 병렬 단계 실행 중 전역 취소나 타임아웃이 발생하면 context: {}를 반환한다', async () => {
    const ac = new AbortController();
    const pendingDiff = asyncWave(
      async (scope) => {
        await Promise.all([
          scope.step('a', () => new Promise<void>(() => {})),
          scope.step('b', () => new Promise<void>(() => {})),
        ]);
      },
      { signal: ac.signal },
    );

    ac.abort('parallel-abort');
    expect(await pendingDiff).toEqual({
      status: 'aborted',
      reason: 'parallel-abort',
      context: {},
    });

    // 동일한 stepId가 병렬로 2개 실행 중일 때도 activeSteps.size === 2이므로 context: {}여야 함
    const acSame = new AbortController();
    const pendingSame = asyncWave(
      async (scope) => {
        await Promise.all([
          scope.step('dup', () => new Promise<void>(() => {})),
          scope.step('dup', () => new Promise<void>(() => {})),
        ]);
      },
      { signal: acSame.signal },
    );

    acSame.abort('same-id-parallel-abort');
    expect(await pendingSame).toEqual({
      status: 'aborted',
      reason: 'same-id-parallel-abort',
      context: {},
    });

    // 동일 stepId 2개 병렬 실행 중 1번이 먼저 종료된 뒤 취소되면 남아 있는 2번의 stepId가 유지되어야 함
    const acPartial = new AbortController();
    const firstDone = createDeferred<string>();
    const firstStepSettled = createDeferred<void>();
    const pendingPartial = asyncWave(
      async (scope) => {
        const s1 = scope
          .step('fetch-item', () => firstDone.promise)
          .finally(() => {
            firstStepSettled.resolve();
          });
        const s2 = scope.step(
          'fetch-item',
          () => new Promise<string>(() => {}),
        );
        await Promise.all([s1, s2]);
      },
      { signal: acPartial.signal },
    );

    firstDone.resolve('first-ok');
    await firstStepSettled.promise;

    acPartial.abort('second-still-running');
    expect(await pendingPartial).toEqual({
      status: 'aborted',
      reason: 'second-still-running',
      context: { stepId: 'fetch-item' },
    });
  });

  test('step에 함수가 아닌 값을 넘기면 TypeError error 상태로 반환한다', async () => {
    const outcome = await asyncWave(async (scope) => {
      await scope.step('bad', null as unknown as () => void);
    });

    expect(outcome.status).toBe('error');
    if (outcome.status === 'error') {
      expect(outcome.error).toBeInstanceOf(TypeError);
      expect(outcome.context).toEqual({});
    }
  });
});

describe('Stale ok 억제와 Pre-flight 검증', () => {
  test('내부 try/catch가 취소를 삼키고 정상 반환해도 stale ok 대신 aborted/timeout으로 확정한다', async () => {
    const ac = new AbortController();

    const abortPending = asyncWave(
      async (scope) => {
        try {
          await scope.step('load', () => new Promise<string>(() => {}));
        } catch {
          return 'swallowed-fallback';
        }
        return 'unreachable';
      },
      { signal: ac.signal },
    );

    ac.abort('cancelled');
    expect(await abortPending).toEqual({
      status: 'aborted',
      reason: 'cancelled',
      context: { stepId: 'load' },
    });

    vi.useFakeTimers();
    const timeoutPending = asyncWave(
      async (scope) => {
        try {
          await scope.step('slow', () => new Promise<string>(() => {}));
        } catch {
          return 'swallowed-timeout';
        }
        return 'unreachable';
      },
      { timeout: 30 },
    );

    await vi.advanceTimersByTimeAsync(30);
    const timeoutOutcome = await timeoutPending;
    expect(timeoutOutcome.status).toBe('timeout');
    if (timeoutOutcome.status === 'timeout') {
      expect(timeoutOutcome.context).toEqual({ stepId: 'slow' });
    }
  });

  test('콜백이 동기적으로 외부 controller를 취소하고 값을 반환해도 aborted를 반환한다', async () => {
    const ac = new AbortController();

    const outcome = await asyncWave(
      () => {
        ac.abort('sync-self-abort');
        return 'stale-data';
      },
      { signal: ac.signal },
    );

    expect(outcome).toEqual({
      status: 'aborted',
      reason: 'sync-self-abort',
      context: {},
    });
  });

  test('취소 이후 try/catch 뒤에서 새 scope.step()을 호출해도 콜백을 실행하지 않고 즉시 취소 사유를 던진다', async () => {
    const ac = new AbortController();
    const secondStepFn = vi.fn(() => 'never-called');

    const pending = asyncWave(
      async (scope) => {
        try {
          await scope.step('first', () => new Promise<void>(() => {}));
        } catch {
          await scope.step('second', secondStepFn);
        }
      },
      { signal: ac.signal },
    );

    ac.abort('stop-now');
    const outcome = await pending;
    expect(secondStepFn).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      status: 'aborted',
      reason: 'stop-now',
      context: { stepId: 'first' },
    });
  });

  test('잘못된 인자는 절대 reject하지 않고 TypeError/RangeError error 유니온으로 반환한다', async () => {
    const badFn = await asyncWave(
      'not-a-fn' as unknown as () => Promise<number>,
    );
    expect(badFn.status).toBe('error');
    if (badFn.status === 'error') {
      expect(badFn.error).toBeInstanceOf(TypeError);
      expect(badFn.context).toEqual({});
    }

    const badOptions = await asyncWave(
      () => 1,
      null as unknown as { timeout?: number },
    );
    expect(badOptions.status).toBe('error');
    if (badOptions.status === 'error') {
      expect(badOptions.error).toBeInstanceOf(TypeError);
    }

    // AbortController 자체를 signal로 잘못 전달한 경우
    const controller = new AbortController();
    const badSignal = await asyncWave(() => 1, {
      signal: controller as unknown as AbortSignal,
    });
    expect(badSignal.status).toBe('error');
    if (badSignal.status === 'error') {
      expect(badSignal.error).toBeInstanceOf(TypeError);
    }

    for (const invalidTimeout of [
      0,
      -10,
      2_147_483_648,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '100' as unknown as number,
      null as unknown as number,
    ]) {
      const res = await asyncWave(() => 1, { timeout: invalidTimeout });
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.error).toBeInstanceOf(RangeError);
        expect(res.context).toEqual({});
      }
    }

    // AbortSignal·Date·Map 등 비-plain 객체를 options로 직접 전달하면 TypeError error로 차단
    const abortedController = new AbortController();
    abortedController.abort('ignored-if-buggy');
    for (const badOpts of [
      abortedController.signal,
      abortedController,
      new Date(),
      new Map(),
      [],
    ]) {
      const res = await asyncWave(
        () => 'should-not-run',
        badOpts as unknown as { timeout?: number },
      );
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.error).toBeInstanceOf(TypeError);
        expect(res.context).toEqual({});
      }
    }

    // 반면 cross-realm(node:vm)의 리터럴 옵션 객체 {}와 Object.create(null)은 정상 허용
    const vmOpts = vm.runInNewContext('({ timeout: 500 })') as {
      timeout: number;
    };
    expect(await asyncWave(() => 'vm-ok', vmOpts)).toEqual({
      status: 'ok',
      data: 'vm-ok',
    });
    const nullProtoOpts = Object.assign(Object.create(null), { timeout: 500 });
    expect(await asyncWave(() => 'null-proto-ok', nullProtoOpts)).toEqual({
      status: 'ok',
      data: 'null-proto-ok',
    });
  });

  test('커스텀 AbortSignal의 addEventListener가 throw해도 reject하지 않고 error 유니온을 반환하며 선행 리스너를 정리한다', async () => {
    const throwingSignal = {
      aborted: false,
      reason: undefined,
      addEventListener() {
        throw new Error('broken-signal');
      },
      removeEventListener() {},
    } as unknown as AbortSignal;

    const outcome = await asyncWave(() => 'never', { signal: throwingSignal });
    expect(outcome.status).toBe('error');
    if (outcome.status === 'error') {
      expect(outcome.error).toBeInstanceOf(Error);
      expect((outcome.error as Error).message).toBe('broken-signal');
      expect(outcome.context).toEqual({});
    }

    // removeEventListener가 throw해도 정상 완료(ok)와 timeout 정산이 절대 reject되거나 데드락되지 않음
    vi.useFakeTimers();
    const brokenRemove = {
      aborted: false,
      reason: undefined,
      addEventListener() {},
      removeEventListener() {
        throw new Error('remove-boom');
      },
    } as unknown as AbortSignal;

    expect(await asyncWave(() => 'still-ok', { signal: brokenRemove })).toEqual(
      {
        status: 'ok',
        data: 'still-ok',
      },
    );

    const pendingTimeout = asyncWave(
      async () => {
        await new Promise<void>(() => {});
      },
      { signal: brokenRemove, timeout: 25 },
    );
    await vi.advanceTimersByTimeAsync(25);
    expect((await pendingTimeout).status).toBe('timeout');

    // abort 이벤트 시 reason getter가 throw해도 기본 AbortError로 폴백하며 데드락 없이 종료
    const listeners = new Set<() => void>();
    const brokenReason = {
      aborted: false,
      get reason() {
        throw new Error('reason-getter-boom');
      },
      addEventListener(type: string, fn: () => void) {
        if (type === 'abort') listeners.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        if (type === 'abort') listeners.delete(fn);
      },
    } as unknown as AbortSignal;

    const pendingBrokenReason = asyncWave(
      async () => {
        await new Promise<void>(() => {});
      },
      { signal: brokenReason },
    );
    (brokenReason as { aborted: boolean }).aborted = true;
    for (const fn of [...listeners]) fn();

    const brokenReasonOut = await pendingBrokenReason;
    expect(brokenReasonOut.status).toBe('aborted');
    if (brokenReasonOut.status === 'aborted') {
      expect(brokenReasonOut.reason).toBeInstanceOf(Error);
      expect((brokenReasonOut.reason as Error).name).toBe('AbortError');
    }
  });

  test('PromiseLike thenable 반환값을 언래핑하고 대량 반복 step() 뒤 취소도 정상 정산된다', async () => {
    const thenable: PromiseLike<number> = {
      // biome-ignore lint/suspicious/noThenProperty: PromiseLike thenable 호환성 검증
      then(onfulfilled) {
        return Promise.resolve(onfulfilled ? onfulfilled(77) : (77 as never));
      },
    };
    const res = await asyncWave((scope) => scope.step('query', () => thenable));
    expect(res).toEqual({ status: 'ok', data: 77 });

    const ac = new AbortController();
    const looped = await asyncWave(
      async (scope) => {
        let total = 0;
        for (let i = 0; i < 2000; i += 1) {
          total += await scope.step('tick', () => 1);
        }
        return total;
      },
      { signal: ac.signal, timeout: 5000 },
    );
    expect(looped).toEqual({ status: 'ok', data: 2000 });
  });

  test('미포착 런타임 에러 종료 시 형제 I/O의 scope.signal을 자동 중단하되 status는 error로 유지하고, ok 종료 시에는 중단하지 않는다', async () => {
    // 1) 무옵션 fast-path에서도 Promise.all 에러 시 형제 scope.signal이 중단됨
    let fastSiblingAborted = false;
    const errFast = new Error('fast-boom');
    const fastRes = await asyncWave(async (scope) => {
      await Promise.all([
        scope.step('fail', async () => {
          throw errFast;
        }),
        scope.step(
          'sibling',
          () =>
            new Promise<void>(() => {
              scope.signal.addEventListener('abort', () => {
                fastSiblingAborted = true;
              });
            }),
        ),
      ]);
    });
    expect(fastSiblingAborted).toBe(true);
    expect(fastRes).toEqual({
      status: 'error',
      error: errFast,
      context: { stepId: 'fail' },
    });

    // 2) 외부 signal + timeout 경로에서도 에러 종료 시 형제 중단 & 재진입 ext.abort()가 cancelState를 오염시키지 않음
    const ext = new AbortController();
    let fullSiblingAborted = false;
    const errFull = new Error('full-boom');
    const fullRes = await asyncWave(
      async (scope) => {
        await Promise.all([
          scope.step('fail', async () => {
            throw errFull;
          }),
          scope.step(
            'sibling',
            () =>
              new Promise<void>(() => {
                scope.signal.addEventListener('abort', () => {
                  fullSiblingAborted = true;
                  ext.abort('reentrant-ext-abort');
                });
              }),
          ),
        ]);
      },
      { signal: ext.signal, timeout: 5000 },
    );
    expect(fullSiblingAborted).toBe(true);
    expect(fullRes).toEqual({
      status: 'error',
      error: errFull,
      context: { stepId: 'fail' },
    });

    // 3) ok 정상 반환 시에는 스트리밍 Response 등을 보호하기 위해 scope.signal을 중단하지 않음
    let okSignal!: AbortSignal;
    const okRes = await asyncWave(async (scope) => {
      okSignal = scope.signal;
      return 'stream-handle';
    });
    expect(okRes).toEqual({ status: 'ok', data: 'stream-handle' });
    expect(okSignal.aborted).toBe(false);
  });
});
