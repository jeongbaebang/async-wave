import { afterEach, describe, expect, test, vi } from 'vitest';
import { createWaveRunner } from '../index';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createWaveRunner 정적 설정 검증', () => {
  test('잘못된 options/mode/timeout은 동기 TypeError 또는 RangeError를 던진다', () => {
    expect(() =>
      createWaveRunner(null as unknown as { mode: 'latest' }),
    ).toThrow(TypeError);
    expect(() => createWaveRunner([] as unknown as { mode: 'latest' })).toThrow(
      TypeError,
    );
    expect(() =>
      createWaveRunner({ mode: 'queue' as unknown as 'latest' }),
    ).toThrow(TypeError);
    expect(() => createWaveRunner({ mode: 'latest', timeout: 0 })).toThrow(
      RangeError,
    );
    expect(() => createWaveRunner({ mode: 'drop', timeout: -50 })).toThrow(
      RangeError,
    );
    expect(() =>
      createWaveRunner({ mode: 'latest', timeout: Number.NaN }),
    ).toThrow(RangeError);
    expect(() =>
      createWaveRunner({
        mode: 'latest',
        timeout: Number.POSITIVE_INFINITY,
      }),
    ).toThrow(RangeError);
    expect(() =>
      createWaveRunner({
        mode: 'latest',
        timeout: 2_147_483_648,
      }),
    ).toThrow(RangeError);
  });

  test('러너 기본 timeout이 적용되고 run() 옵션 timeout이 우선하며 잘못된 run() timeout은 폴백 없이 RangeError를 반환한다', async () => {
    vi.useFakeTimers();
    const runner = createWaveRunner({ mode: 'latest', timeout: 100 });

    const pDefault = runner.run(async () => {
      await new Promise<void>(() => {});
    });
    await vi.advanceTimersByTimeAsync(100);
    const defaultRes = await pDefault;
    expect(defaultRes.status).toBe('timeout');
    if (defaultRes.status === 'timeout') {
      expect(defaultRes.error.message).toContain('WaveRunner.run');
    }

    const pOverride = runner.run(
      async () => {
        await new Promise<void>(() => {});
      },
      { timeout: 30 },
    );
    await vi.advanceTimersByTimeAsync(30);
    expect((await pOverride).status).toBe('timeout');

    const invalidOverride = await runner.run(() => 1, { timeout: 0 });
    expect(invalidOverride.status).toBe('error');
    if (invalidOverride.status === 'error') {
      expect(invalidOverride.error).toBeInstanceOf(RangeError);
    }
  });
});

describe('latest 모드 동시성 및 flicker 방지', () => {
  test('새 실행이 들어오면 이전 실행을 취소하고 isRunning은 flicker 없이 [true, false]만 통지한다', async () => {
    const runner = createWaveRunner({ mode: 'latest' });
    const transitions: boolean[] = [];
    runner.subscribe((running) => transitions.push(running));

    const d1 = createDeferred<string>();
    const d2 = createDeferred<string>();
    let signal1Aborted = false;

    const p1 = runner.run(async (scope) => {
      scope.signal.addEventListener('abort', () => {
        signal1Aborted = true;
      });
      return scope.step('first', () => d1.promise);
    });

    expect(runner.isRunning).toBe(true);
    expect(transitions).toEqual([true]);

    const p2 = runner.run(async (scope) => {
      return scope.step('second', () => d2.promise);
    });

    expect(signal1Aborted).toBe(true);
    expect(runner.isRunning).toBe(true);
    expect(transitions).toEqual([true]);

    // 구요청이 완료돼도 진행 중인 p2의 isRunning 상태를 건드리지 않음
    const r1 = await p1;
    expect(r1.status).toBe('aborted');
    expect(runner.isRunning).toBe(true);
    expect(transitions).toEqual([true]);

    d2.resolve('latest-data');
    const r2 = await p2;
    expect(r2).toEqual({ status: 'ok', data: 'latest-data' });
    expect(runner.isRunning).toBe(false);
    expect(transitions).toEqual([true, false]);
  });

  test('동일 틱에 연속 호출된 latest 요청 중 마지막 요청만 ok를 반환한다', async () => {
    const runner = createWaveRunner({ mode: 'latest' });

    const p1 = runner.run(() => 'first');
    const p2 = runner.run(() => 'second');
    const p3 = runner.run(() => 'third');

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1.status).toBe('aborted');
    expect(r2.status).toBe('aborted');
    expect(r3).toEqual({ status: 'ok', data: 'third' });
    expect(runner.isRunning).toBe(false);
  });
});

describe('drop 모드 연타 차단 및 락 해제', () => {
  test('실행 중 동일 틱에 들어온 중복 호출은 콜백을 실행하지 않고 즉시 dropped를 반환한다', async () => {
    const runner = createWaveRunner({ mode: 'drop' });
    const transitions: boolean[] = [];
    runner.subscribe((running) => transitions.push(running));

    const d1 = createDeferred<string>();
    const fn2 = vi.fn(() => 'second');
    const fn3 = vi.fn(() => 'third');

    const p1 = runner.run(() => d1.promise);
    const p2 = runner.run(fn2);
    const p3 = runner.run(fn3);

    expect(await p2).toEqual({ status: 'dropped' });
    expect(await p3).toEqual({ status: 'dropped' });
    expect(fn2).not.toHaveBeenCalled();
    expect(fn3).not.toHaveBeenCalled();
    expect(runner.isRunning).toBe(true);
    expect(transitions).toEqual([true]);

    d1.resolve('paid');
    expect(await p1).toEqual({ status: 'ok', data: 'paid' });
    expect(runner.isRunning).toBe(false);
    expect(transitions).toEqual([true, false]);

    // 락 해제 이후에는 다시 실행 가능
    const r4 = await runner.run(() => 'next-payment');
    expect(r4).toEqual({ status: 'ok', data: 'next-payment' });
    expect(transitions).toEqual([true, false, true, false]);
  });

  test('drop 모드에서 non-abortable await가 timeout돼도 데드락 없이 락이 풀린다', async () => {
    vi.useFakeTimers();
    const runner = createWaveRunner({ mode: 'drop', timeout: 50 });

    const p1 = runner.run(async () => {
      await new Promise<void>(() => {});
    });
    expect(await runner.run(() => 'blocked')).toEqual({ status: 'dropped' });

    await vi.advanceTimersByTimeAsync(50);
    expect((await p1).status).toBe('timeout');
    expect(runner.isRunning).toBe(false);

    expect(await runner.run(() => 'recovered')).toEqual({
      status: 'ok',
      data: 'recovered',
    });
  });
});

describe('abort(), 재진입 안전성, subscribe 격리', () => {
  test('runner.abort()는 동기적으로 isRunning을 false로 전이하고 인스턴스를 재사용 가능하게 둔다', async () => {
    const runner = createWaveRunner({ mode: 'latest' });
    const transitions: boolean[] = [];
    runner.subscribe((running) => transitions.push(running));

    // idle 상태 abort는 무동작
    runner.abort('ignored');
    expect(transitions).toEqual([]);

    const p1 = runner.run(async (scope) => {
      await scope.step('work', () => new Promise<void>(() => {}));
    });
    expect(runner.isRunning).toBe(true);

    runner.abort('user-cancel');
    expect(runner.isRunning).toBe(false);
    expect(transitions).toEqual([true, false]);

    expect(await p1).toEqual({
      status: 'aborted',
      reason: 'user-cancel',
      context: { stepId: 'work' },
    });

    // 재사용 확인
    expect(await runner.run(() => 'reused')).toEqual({
      status: 'ok',
      data: 'reused',
    });
    expect(transitions).toEqual([true, false, true, false]);
  });

  test('동기 abort 리스너 내부에서 새 runner.run()을 재진입 호출해도 isRunning 불변식이 유지된다', async () => {
    const runner = createWaveRunner({ mode: 'drop' });
    const transitions: boolean[] = [];
    runner.subscribe((running) => transitions.push(running));

    const d2 = createDeferred<string>();
    let p2: ReturnType<typeof runner.run<string>> | undefined;

    const p1 = runner.run(async (scope) => {
      scope.signal.addEventListener('abort', () => {
        // abort() 시점에 activeId가 이미 0이므로 drop 모드에서도 재진입 run()이 허용됨
        p2 = runner.run(() => d2.promise);
      });
      await new Promise<void>(() => {});
    });

    runner.abort('restart');

    // 재진입 run()이 즉시 시작됐으므로 false로 flicker하지 않고 true 유지
    expect(runner.isRunning).toBe(true);
    expect(transitions).toEqual([true]);
    expect(await p1).toEqual({
      status: 'aborted',
      reason: 'restart',
      context: {},
    });

    d2.resolve('reentered');
    expect(await p2).toEqual({ status: 'ok', data: 'reentered' });
    expect(runner.isRunning).toBe(false);
    expect(transitions).toEqual([true, false]);
  });

  test('latest 교체 시 이전 실행의 동기 abort 리스너가 runner.abort() 또는 runner.run()을 호출해도 안전하다', async () => {
    const runner = createWaveRunner({ mode: 'latest' });

    const fn2 = vi.fn(() => 'second');
    const p1 = runner.run(async (scope) => {
      scope.signal.addEventListener('abort', () => {
        runner.abort('kill-all');
      });
      await new Promise<void>(() => {});
    });

    const p2 = runner.run(fn2);
    expect((await p1).status).toBe('aborted');
    expect(await p2).toEqual({
      status: 'aborted',
      reason: 'kill-all',
      context: {},
    });
    expect(fn2).not.toHaveBeenCalled();
    expect(runner.isRunning).toBe(false);

    // 이번에는 이전 abort 리스너가 fn3를 재진입 시작하는 경우
    const fnSecond = vi.fn(() => 'second');
    let p3: ReturnType<typeof runner.run<string>> | undefined;
    const pFirst = runner.run(async (scope) => {
      scope.signal.addEventListener('abort', () => {
        p3 = runner.run(() => 'third');
      });
      await new Promise<void>(() => {});
    });

    const pSecond = runner.run(fnSecond);
    expect((await pFirst).status).toBe('aborted');
    expect((await pSecond).status).toBe('aborted');
    expect(fnSecond).not.toHaveBeenCalled();
    expect(await p3).toEqual({ status: 'ok', data: 'third' });
    expect(runner.isRunning).toBe(false);
  });

  test('subscribe는 다중 구독·해제·리스너 예외 격리·재진입 abort 전이를 안전하게 처리한다', async () => {
    const runner = createWaveRunner({ mode: 'latest' });
    expect(() =>
      runner.subscribe('bad' as unknown as (running: boolean) => void),
    ).toThrow(TypeError);

    const logA: boolean[] = [];
    const logB: boolean[] = [];

    const unsubBad = runner.subscribe(() => {
      throw new Error('broken listener');
    });
    const unsubA = runner.subscribe((running) => logA.push(running));
    const unsubB = runner.subscribe((running) => logB.push(running));

    expect(await runner.run(() => 'ok')).toEqual({ status: 'ok', data: 'ok' });
    expect(logA).toEqual([true, false]);
    expect(logB).toEqual([true, false]);
    expect(runner.isRunning).toBe(false);

    // 해제 및 중복 해제(멱등성)
    unsubBad();
    unsubBad();
    unsubA();

    expect(await runner.run(() => 'ok2')).toEqual({
      status: 'ok',
      data: 'ok2',
    });
    expect(logA).toEqual([true, false]);
    expect(logB).toEqual([true, false, true, false]);
    unsubB();

    // 첫 번째 리스너가 true 통지 중 동기적으로 runner.abort()를 호출해도 두 번째 리스너에 stale true가 역전 전달되지 않음
    const logAfterReentry: boolean[] = [];
    const unsub1 = runner.subscribe((running) => {
      if (running) {
        runner.abort('abort-in-listener');
      }
    });
    const unsub2 = runner.subscribe((running) => {
      logAfterReentry.push(running);
    });

    const abortedInListener = await runner.run(
      () => new Promise<void>(() => {}),
    );
    expect(abortedInListener.status).toBe('aborted');
    expect(runner.isRunning).toBe(false);
    expect(logAfterReentry).toEqual([false]);
    unsub1();
    unsub2();

    // 한 리스너가 통지 중 다른 리스너를 동기 해제하면 해제된 리스너는 호출되지 않음
    const removedLog: boolean[] = [];
    let unsubVictim!: () => void;
    const unsubRemover = runner.subscribe(() => {
      unsubVictim();
    });
    unsubVictim = runner.subscribe((running) => {
      removedLog.push(running);
    });

    expect(await runner.run(() => 'ok3')).toEqual({
      status: 'ok',
      data: 'ok3',
    });
    expect(removedLog).toEqual([]);
    unsubRemover();
  });

  test('subscribe 통지 중 외부 signal이 동기 취소되면 fn을 실행하지 않고 aborted로 종료하며 잠금을 해제한다', async () => {
    const runner = createWaveRunner({ mode: 'drop' });
    const ext = new AbortController();
    const fn = vi.fn(() => 'should-not-run');

    const unsub = runner.subscribe((running) => {
      if (running) {
        ext.abort('aborted-during-subscribe');
      }
    });

    const outcome = await runner.run(fn, { signal: ext.signal });
    expect(fn).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      status: 'aborted',
      reason: 'aborted-during-subscribe',
      context: {},
    });
    expect(runner.isRunning).toBe(false);
    unsub();
  });
});

describe('Pre-flight 4단계 평가 순서(부작용 0 보장)', () => {
  test('1단계(잘못된 인자)와 2단계(pre-aborted signal)는 진행 중 실행을 건드리지 않고 drop에서도 dropped보다 우선한다', async () => {
    for (const mode of ['latest', 'drop'] as const) {
      const runner = createWaveRunner({ mode });
      const activeDeferred = createDeferred<string>();
      let activeAborted = false;

      const activeRun = runner.run(async (scope) => {
        scope.signal.addEventListener('abort', () => {
          activeAborted = true;
        });
        return activeDeferred.promise;
      });

      // 1단계: 잘못된 fn / timeout / signal
      const badFn = await runner.run(null as unknown as () => void);
      expect(badFn.status).toBe('error');

      const badTimeout = await runner.run(() => 1, { timeout: -1 });
      expect(badTimeout.status).toBe('error');

      const badSignal = await runner.run(() => 1, {
        signal: new AbortController() as unknown as AbortSignal,
      });
      expect(badSignal.status).toBe('error');

      // 2단계: 이미 취소된 외부 signal
      const preAborted = new AbortController();
      preAborted.abort('stale-click');
      const abortedRes = await runner.run(() => 1, {
        signal: preAborted.signal,
      });
      expect(abortedRes).toEqual({
        status: 'aborted',
        reason: 'stale-click',
        context: {},
      });

      // 진행 중인 실행은 전혀 취소되지 않고 유지됨
      expect(activeAborted).toBe(false);
      expect(runner.isRunning).toBe(true);

      activeDeferred.resolve('still-alive');
      expect(await activeRun).toEqual({ status: 'ok', data: 'still-alive' });
      expect(runner.isRunning).toBe(false);
    }
  });

  test('runner.run()의 외부 options.signal 취소와 runner.abort()가 합성되고 먼저 발생한 원인만 확정된다', async () => {
    const runner = createWaveRunner({ mode: 'latest' });
    const ext = new AbortController();

    const p1 = runner.run(
      async (scope) => {
        await scope.step('extWait', () => new Promise<void>(() => {}));
      },
      { signal: ext.signal },
    );

    ext.abort('external-cancel');
    // 이미 외부 signal로 취소된 뒤 runner.abort()가 뒤따라도 최초 사유 유지
    runner.abort('runner-cancel');

    expect(await p1).toEqual({
      status: 'aborted',
      reason: 'external-cancel',
      context: { stepId: 'extWait' },
    });
    expect(runner.isRunning).toBe(false);
  });

  test('외부 signal 취소와 timeout 만료 시에도 drop 락이 동기 해제되어 동일 틱 재진입 run()이 거짓 dropped 없이 동작한다', async () => {
    // 1) 외부 signal 취소 직후 동일 틱 재진입 (abort 리스너 내부 + 외부 직후 모두 검증)
    const runnerExt = createWaveRunner({ mode: 'drop' });
    const transitionsExt: boolean[] = [];
    runnerExt.subscribe((running) => transitionsExt.push(running));

    const ext = new AbortController();
    const d2 = createDeferred<string>();
    let p2: ReturnType<typeof runnerExt.run<string>> | undefined;

    const p1 = runnerExt.run(
      async (scope) => {
        scope.signal.addEventListener('abort', () => {
          p2 = runnerExt.run(() => d2.promise);
        });
        await new Promise<void>(() => {});
      },
      { signal: ext.signal },
    );

    ext.abort('ext-restart');
    expect(runnerExt.isRunning).toBe(true);
    expect(transitionsExt).toEqual([true]);
    expect((await p1).status).toBe('aborted');

    d2.resolve('reentered-via-ext');
    expect(await p2).toEqual({ status: 'ok', data: 'reentered-via-ext' });
    expect(runnerExt.isRunning).toBe(false);
    expect(transitionsExt).toEqual([true, false]);

    // 2) timeout 만료 시점 동기 락 해제 및 동일 틱 후속 run() 허용
    vi.useFakeTimers();
    const runnerTimeout = createWaveRunner({ mode: 'drop', timeout: 40 });
    const transitionsTimeout: boolean[] = [];
    runnerTimeout.subscribe((running) => transitionsTimeout.push(running));

    const dAfterTimeout = createDeferred<string>();
    let pAfterTimeout: ReturnType<typeof runnerTimeout.run<string>> | undefined;

    const pTimedOut = runnerTimeout.run(async (scope) => {
      scope.signal.addEventListener('abort', () => {
        pAfterTimeout = runnerTimeout.run(() => dAfterTimeout.promise);
      });
      await new Promise<void>(() => {});
    });

    await vi.advanceTimersByTimeAsync(40);
    expect(runnerTimeout.isRunning).toBe(true);
    expect(transitionsTimeout).toEqual([true]);
    expect((await pTimedOut).status).toBe('timeout');

    dAfterTimeout.resolve('reentered-via-timeout');
    expect(await pAfterTimeout).toEqual({
      status: 'ok',
      data: 'reentered-via-timeout',
    });
    expect(runnerTimeout.isRunning).toBe(false);
    expect(transitionsTimeout).toEqual([true, false]);
  });

  test('runner.run() 중 커스텀 외부 signal의 addEventListener가 throw하면 선행 controller 리스너를 정리하고 error를 반환한다', async () => {
    const runner = createWaveRunner({ mode: 'drop' });
    const brokenSignal = {
      aborted: false,
      reason: undefined,
      addEventListener() {
        throw new Error('add-listener-fail');
      },
      removeEventListener() {},
    } as unknown as AbortSignal;

    const res = await runner.run(() => 'never', { signal: brokenSignal });
    expect(res.status).toBe('error');
    if (res.status === 'error') {
      expect(res.error).toBeInstanceOf(Error);
      expect((res.error as Error).message).toBe('add-listener-fail');
    }
    expect(runner.isRunning).toBe(false);
  });

  test('run()은 첫 await 전에 동기로 isRunning=true와 subscribe(true)를 통지한다(디바운스 핸드오프 계약)', async () => {
    const syncOrder: string[] = [];
    const syncRunner = createWaveRunner({ mode: 'latest' });
    syncRunner.subscribe((running) => {
      syncOrder.push(`notify:${running}`);
    });

    const syncPending = syncRunner.run(async () => {
      syncOrder.push('callback-start');
      await Promise.resolve();
      return 'sync-entry';
    });
    syncOrder.push(`after-call:${syncRunner.isRunning}`);

    expect(syncOrder).toEqual([
      'notify:true',
      'callback-start',
      'after-call:true',
    ]);
    expect(await syncPending).toEqual({ status: 'ok', data: 'sync-entry' });
    expect(syncOrder).toEqual([
      'notify:true',
      'callback-start',
      'after-call:true',
      'notify:false',
    ]);
  });
});
