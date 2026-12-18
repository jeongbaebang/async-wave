// @vitest-environment happy-dom

import {
  act,
  StrictMode,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { asyncWave, createWaveRunner } from '../index';
import {
  type UseWaveRunnerResult,
  useWaveRunner,
  type WaveRunner,
  type WaveRunnerMode,
} from '../react';

// React 19 act() 환경 플래그 설정
(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function RunnerProbe<M extends WaveRunnerMode>({
  mode,
  labelRunning = 'busy',
  labelIdle = 'idle',
  onRender,
}: {
  mode: M;
  labelRunning?: string;
  labelIdle?: string;
  onRender?: (handle: UseWaveRunnerResult<M>) => void;
}) {
  const handle = useWaveRunner({ mode });
  onRender?.(handle);
  return <span>{handle.isRunning ? labelRunning : labelIdle}</span>;
}

function ServerProbe() {
  const { isRunning } = useWaveRunner({ mode: 'latest' });
  return <output>{isRunning ? 'running' : 'idle'}</output>;
}

function EffectRunner({
  onMountDeferred,
  onOutcome,
}: {
  onMountDeferred: (d: ReturnType<typeof createDeferred<string>>) => void;
  onOutcome: (entry: string) => void;
}) {
  const { run, isRunning } = useWaveRunner({ mode: 'latest' });

  useEffect(() => {
    const d = createDeferred<string>();
    onMountDeferred(d);
    void run((scope) => {
      scope.signal.addEventListener('abort', () => {
        d.reject(scope.signal.reason);
      });
      return d.promise;
    }).then((res) => {
      onOutcome(res.status === 'ok' ? `ok:${res.data}` : res.status);
    });
  }, [run, onMountDeferred, onOutcome]);

  return <span>{isRunning ? 'busy' : 'idle'}</span>;
}

function DynamicModeProbe({
  mode,
  tick,
  onHandle,
}: {
  mode: WaveRunnerMode;
  tick: number;
  onHandle: (handle: UseWaveRunnerResult<WaveRunnerMode>) => void;
}) {
  const handle = useWaveRunner({ mode });
  onHandle(handle);
  return <span>{`${tick}:${handle.isRunning}`}</span>;
}

function InvalidOptionsProbe({ opts }: { opts: unknown }) {
  useWaveRunner(opts as { mode: 'latest' });
  return null;
}

function SharedStoreProbe({ runner }: { runner: WaveRunner<'drop'> }) {
  const isSyncing = useSyncExternalStore(
    runner.subscribe,
    () => runner.isRunning,
    () => false,
  );
  return <span>{isSyncing ? 'syncing' : 'idle'}</span>;
}

function ChildEffectLoader({
  onLoad,
  onDeferred,
  onOutcome,
}: {
  onLoad: UseWaveRunnerResult<'latest'>['run'];
  onDeferred: (d: ReturnType<typeof createDeferred<string>>) => void;
  onOutcome: (entry: string) => void;
}) {
  useEffect(() => {
    const d = createDeferred<string>();
    onDeferred(d);
    void onLoad((scope) => {
      scope.signal.addEventListener('abort', () => {
        d.reject(scope.signal.reason);
      });
      return d.promise;
    }).then((res) => {
      onOutcome(res.status === 'ok' ? `ok:${res.data}` : res.status);
    });
  }, [onLoad, onDeferred, onOutcome]);
  return null;
}

function ParentWithChildLoader({
  onDeferred,
  onOutcome,
}: {
  onDeferred: (d: ReturnType<typeof createDeferred<string>>) => void;
  onOutcome: (entry: string) => void;
}) {
  const { run, isRunning } = useWaveRunner({ mode: 'latest' });
  return (
    <div>
      <span>{isRunning ? 'busy' : 'idle'}</span>
      <ChildEffectLoader
        onLoad={run}
        onDeferred={onDeferred}
        onOutcome={onOutcome}
      />
    </div>
  );
}

function LayoutEffectRunner({
  onDeferred,
  onOutcome,
}: {
  onDeferred: (d: ReturnType<typeof createDeferred<string>>) => void;
  onOutcome: (entry: string) => void;
}) {
  const { run, isRunning } = useWaveRunner({ mode: 'latest' });
  useLayoutEffect(() => {
    const d = createDeferred<string>();
    onDeferred(d);
    void run((scope) => {
      scope.signal.addEventListener('abort', () => {
        d.reject(scope.signal.reason);
      });
      return d.promise;
    }).then((res) => {
      onOutcome(res.status === 'ok' ? `ok:${res.data}` : res.status);
    });
  }, [run, onDeferred, onOutcome]);
  return <span>{isRunning ? 'busy' : 'idle'}</span>;
}

interface TearingFrame {
  isRunning: boolean;
  count: number;
  hasSearched: boolean;
}

function TearingProbe({
  twoHop = false,
  onFrame,
  onReady,
}: {
  twoHop?: boolean;
  onFrame: (frame: TearingFrame) => void;
  onReady: (api: {
    search: (
      deferred: ReturnType<typeof createDeferred<string[]>>,
    ) => Promise<void>;
    reset: () => void;
  }) => void;
}) {
  const [items, setItems] = useState<string[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const { run, abort, isRunning } = useWaveRunner({ mode: 'latest' });

  onFrame({ isRunning, count: items.length, hasSearched });

  const innerRun = async (
    deferred: ReturnType<typeof createDeferred<string[]>>,
  ) => run(() => deferred.promise);

  onReady({
    search: async (deferred) => {
      const outcome = twoHop
        ? await innerRun(deferred)
        : await run(() => deferred.promise);
      if (outcome.status === 'aborted') return;
      setItems(outcome.status === 'ok' ? outcome.data : []);
      setHasSearched(true);
    },
    reset: () => {
      abort();
      setItems([]);
      setHasSearched(false);
    },
  });

  return <span>{`${isRunning}:${items.length}:${hasSearched}`}</span>;
}

function DebounceHandoffProbe({
  onFrame,
  onReady,
}: {
  onFrame: (frame: {
    isSearching: boolean;
    isDebouncing: boolean;
    isRunning: boolean;
  }) => void;
  onReady: (api: {
    startDebounce: () => void;
    handoffToRun: (
      deferred: ReturnType<typeof createDeferred<string>>,
    ) => Promise<void>;
  }) => void;
}) {
  const [isDebouncing, setIsDebouncing] = useState(false);
  const { run, isRunning } = useWaveRunner({ mode: 'latest' });

  onFrame({
    isSearching: isDebouncing || isRunning,
    isDebouncing,
    isRunning,
  });

  onReady({
    startDebounce: () => {
      setIsDebouncing(true);
    },
    handoffToRun: async (deferred) => {
      // 동기 notify(true) 덕분에 setIsDebouncing(false)와 한 렌더로 묶여 깜빡임이 없음
      setIsDebouncing(false);
      await run(() => deferred.promise);
    },
  });

  return <span>{isDebouncing || isRunning ? 'searching' : 'idle'}</span>;
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('async-wave/react useWaveRunner', () => {
  test('isRunning 전이, latest 모드 flicker 차단, run/abort 참조 안정성을 보장한다', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const renderedRunningStates: boolean[] = [];
    const runRefs: Array<UseWaveRunnerResult<'latest'>['run']> = [];
    const abortRefs: Array<UseWaveRunnerResult<'latest'>['abort']> = [];
    let latestHandle!: UseWaveRunnerResult<'latest'>;

    await act(async () => {
      root.render(
        <RunnerProbe
          mode="latest"
          labelRunning="loading"
          labelIdle="idle"
          onRender={(handle) => {
            latestHandle = handle;
            renderedRunningStates.push(handle.isRunning);
            runRefs.push(handle.run);
            abortRefs.push(handle.abort);
          }}
        />,
      );
    });

    expect(container.textContent).toBe('idle');
    expect(renderedRunningStates).toEqual([false]);

    const d1 = createDeferred<string>();
    const d2 = createDeferred<string>();
    let firstAborted = false;

    let p1!: ReturnType<UseWaveRunnerResult<'latest'>['run']>;
    let p2!: ReturnType<UseWaveRunnerResult<'latest'>['run']>;

    await act(async () => {
      p1 = latestHandle.run(async (scope) => {
        scope.signal.addEventListener('abort', () => {
          firstAborted = true;
        });
        return d1.promise;
      });
    });

    expect(container.textContent).toBe('loading');
    expect(renderedRunningStates).toEqual([false, true]);

    await act(async () => {
      p2 = latestHandle.run(() => d2.promise);
    });

    expect(firstAborted).toBe(true);
    expect((await p1).status).toBe('aborted');
    // latest 교체 중 false flicker가 발생하지 않음
    expect(container.textContent).toBe('loading');
    expect(renderedRunningStates).toEqual([false, true]);

    await act(async () => {
      d2.resolve('done');
      await p2;
    });

    expect(container.textContent).toBe('idle');
    expect(renderedRunningStates).toEqual([false, true, false]);

    // 모든 렌더 사이클에서 run/abort 함수 참조 동일 (구조분해 후 this 없이 단독 호출해도 안전)
    expect(runRefs[0]).toBe(runRefs[1]);
    expect(runRefs[1]).toBe(runRefs[2]);
    expect(abortRefs[0]).toBe(abortRefs[1]);
    expect(abortRefs[1]).toBe(abortRefs[2]);
    expect(new Set(runRefs).size).toBe(1);
    expect(new Set(abortRefs).size).toBe(1);

    const { run: detachedRun, abort: detachedAbort } = latestHandle;
    let detachedPending!: ReturnType<UseWaveRunnerResult<'latest'>['run']>;
    await act(async () => {
      detachedPending = detachedRun(() => new Promise<string>(() => {}));
    });
    expect(container.textContent).toBe('loading');
    await act(async () => {
      detachedAbort('detached-cancel');
    });
    expect(await detachedPending).toEqual({
      status: 'aborted',
      reason: 'detached-cancel',
      context: {},
    });
    expect(container.textContent).toBe('idle');

    await act(async () => {
      root.unmount();
    });
  });

  test('drop 모드에서 중복 실행은 dropped를 반환하고 per-call timeout이 동작한다', async () => {
    vi.useFakeTimers();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    let handle!: UseWaveRunnerResult<'drop'>;

    await act(async () => {
      root.render(
        <RunnerProbe
          mode="drop"
          labelRunning="true"
          labelIdle="false"
          onRender={(h) => {
            handle = h;
          }}
        />,
      );
    });

    const fn2 = vi.fn(() => 'second');
    let p1!: ReturnType<UseWaveRunnerResult<'drop'>['run']>;
    let p2!: ReturnType<UseWaveRunnerResult<'drop'>['run']>;

    await act(async () => {
      p1 = handle.run(() => new Promise<void>(() => {}), { timeout: 50 });
      p2 = handle.run(fn2);
    });

    expect(await p2).toEqual({ status: 'dropped' });
    expect(fn2).not.toHaveBeenCalled();
    expect(container.textContent).toBe('true');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect((await p1).status).toBe('timeout');
    expect(container.textContent).toBe('false');

    await act(async () => {
      root.unmount();
    });
  });

  test('컴포넌트 언마운트 시 진행 중인 작업을 자동으로 abort한다', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    let handle!: UseWaveRunnerResult<'latest'>;
    let signalAborted = false;

    await act(async () => {
      root.render(
        <RunnerProbe
          mode="latest"
          onRender={(h) => {
            handle = h;
          }}
        />,
      );
    });

    let pending!: ReturnType<UseWaveRunnerResult<'latest'>['run']>;
    await act(async () => {
      pending = handle.run(async (scope) => {
        scope.signal.addEventListener('abort', () => {
          signalAborted = true;
        });
        await scope.step('fetch', () => new Promise<void>(() => {}));
      });
    });

    expect(container.textContent).toBe('busy');

    await act(async () => {
      root.unmount();
    });

    expect(signalAborted).toBe(true);
    const outcome = await pending;
    expect(outcome.status).toBe('aborted');
    if (outcome.status === 'aborted') {
      expect(outcome.context).toEqual({ stepId: 'fetch' });
    }
  });

  test('React StrictMode 이중 마운트(mount → unmount → remount) 후에도 동일 러너를 안전하게 재사용한다', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    let handle!: UseWaveRunnerResult<'latest'>;

    await act(async () => {
      root.render(
        <StrictMode>
          <RunnerProbe
            mode="latest"
            onRender={(h) => {
              handle = h;
            }}
          />
        </StrictMode>,
      );
    });

    expect(container.textContent).toBe('idle');

    const deferred = createDeferred<string>();
    let pending!: ReturnType<UseWaveRunnerResult<'latest'>['run']>;

    await act(async () => {
      pending = handle.run(() => deferred.promise);
    });
    expect(container.textContent).toBe('busy');

    await act(async () => {
      deferred.resolve('strict-ok');
      await pending;
    });

    expect(await pending).toEqual({ status: 'ok', data: 'strict-ok' });
    expect(container.textContent).toBe('idle');

    await act(async () => {
      root.unmount();
    });
  });

  test('SSR renderToString에서 getServerSnapshot이 false를 반환하고 오류 없이 렌더링한다', () => {
    const html = renderToString(<ServerProbe />);
    expect(html).toBe('<output>idle</output>');
  });

  test('StrictMode에서 useEffect로 run()을 시작하면 첫 마운트 작업은 취소되고 리마운트 작업이 정상 완료된다', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const outcomes: string[] = [];
    const deferreds: Array<ReturnType<typeof createDeferred<string>>> = [];
    const handleMountDeferred = (
      d: ReturnType<typeof createDeferred<string>>,
    ) => {
      deferreds.push(d);
    };
    const handleOutcome = (entry: string) => {
      outcomes.push(entry);
    };

    await act(async () => {
      root.render(
        <StrictMode>
          <EffectRunner
            onMountDeferred={handleMountDeferred}
            onOutcome={handleOutcome}
          />
        </StrictMode>,
      );
    });

    expect(deferreds).toHaveLength(2);
    expect(container.textContent).toBe('busy');

    await act(async () => {
      deferreds[1].resolve('remounted');
      await Promise.resolve();
    });

    expect(outcomes).toEqual(['aborted', 'ok:remounted']);
    expect(container.textContent).toBe('idle');

    await act(async () => {
      root.unmount();
    });
  });

  test('부모 리렌더 시 핸들 참조가 유지되고 mode는 마운트 시 고정되며, happy-dom AbortSignal도 cross-realm으로 동작한다', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const handles: Array<UseWaveRunnerResult<WaveRunnerMode>> = [];
    const recordHandle = (h: UseWaveRunnerResult<WaveRunnerMode>) => {
      handles.push(h);
    };

    await act(async () => {
      root.render(
        <DynamicModeProbe mode="drop" tick={1} onHandle={recordHandle} />,
      );
    });
    await act(async () => {
      root.render(
        <DynamicModeProbe mode="latest" tick={2} onHandle={recordHandle} />,
      );
    });

    // isRunning이 바뀌지 않은 부모 리렌더에서 반환 객체 참조가 그대로 유지됨
    expect(handles).toHaveLength(2);
    expect(handles[0]).toBe(handles[1]);

    // mode는 마운트 시 'drop'으로 고정됨
    const d1 = createDeferred<string>();
    let p1!: ReturnType<UseWaveRunnerResult<WaveRunnerMode>['run']>;
    let p2!: ReturnType<UseWaveRunnerResult<WaveRunnerMode>['run']>;
    await act(async () => {
      p1 = handles[1].run(() => d1.promise);
      p2 = handles[1].run(() => 'second');
    });
    expect(await p2).toEqual({ status: 'dropped' });
    await act(async () => {
      d1.resolve('first');
      await p1;
    });

    await act(async () => {
      root.unmount();
    });

    // happy-dom의 window.AbortController(별도 realm 구현)와 asyncWave 호환 확인
    const domController = new window.AbortController();
    const pending = asyncWave(
      async () => {
        await new Promise<void>(() => {});
      },
      { signal: domController.signal },
    );
    domController.abort('dom-cancel');
    expect(await pending).toEqual({
      status: 'aborted',
      reason: 'dom-cancel',
      context: {},
    });
  });

  test('useWaveRunner는 잘못된 옵션/mode/timeout을 useWaveRunner 명칭의 TypeError로 즉시 거부한다', () => {
    expect(() =>
      renderToString(<RunnerProbe mode={'invalid' as unknown as 'latest'} />),
    ).toThrow(/useWaveRunner expects "mode"/);

    expect(() => renderToString(<InvalidOptionsProbe opts={null} />)).toThrow(
      /useWaveRunner expects an options object/,
    );
    expect(() =>
      renderToString(
        <InvalidOptionsProbe opts={{ mode: 'latest', timeout: 5000 }} />,
      ),
    ).toThrow(/useWaveRunner does not accept "timeout"/);
  });

  test('StrictMode에서 부모→자식 useEffect와 useLayoutEffect의 리마운트 run()이 오차단 없이 정상 완료된다', async () => {
    // 1) 부모 useWaveRunner → 자식 useEffect
    const container1 = document.createElement('div');
    document.body.appendChild(container1);
    const root1 = createRoot(container1);

    const childDeferreds: Array<ReturnType<typeof createDeferred<string>>> = [];
    const childOutcomes: string[] = [];
    const pushChildDeferred = (
      d: ReturnType<typeof createDeferred<string>>,
    ) => {
      childDeferreds.push(d);
    };
    const pushChildOutcome = (entry: string) => {
      childOutcomes.push(entry);
    };

    await act(async () => {
      root1.render(
        <StrictMode>
          <ParentWithChildLoader
            onDeferred={pushChildDeferred}
            onOutcome={pushChildOutcome}
          />
        </StrictMode>,
      );
    });

    expect(childDeferreds).toHaveLength(2);
    expect(container1.textContent).toBe('busy');

    await act(async () => {
      childDeferreds[1].resolve('child-remount');
      await Promise.resolve();
    });

    expect(childOutcomes).toEqual(['aborted', 'ok:child-remount']);
    expect(container1.textContent).toBe('idle');

    await act(async () => {
      root1.unmount();
    });

    // 2) 동일 컴포넌트 useLayoutEffect
    const container2 = document.createElement('div');
    document.body.appendChild(container2);
    const root2 = createRoot(container2);

    const layoutDeferreds: Array<ReturnType<typeof createDeferred<string>>> =
      [];
    const layoutOutcomes: string[] = [];
    const pushLayoutDeferred = (
      d: ReturnType<typeof createDeferred<string>>,
    ) => {
      layoutDeferreds.push(d);
    };
    const pushLayoutOutcome = (entry: string) => {
      layoutOutcomes.push(entry);
    };

    await act(async () => {
      root2.render(
        <StrictMode>
          <LayoutEffectRunner
            onDeferred={pushLayoutDeferred}
            onOutcome={pushLayoutOutcome}
          />
        </StrictMode>,
      );
    });

    expect(layoutDeferreds).toHaveLength(2);
    expect(container2.textContent).toBe('busy');

    await act(async () => {
      layoutDeferreds[1].resolve('layout-remount');
      await Promise.resolve();
    });

    expect(layoutOutcomes).toEqual(['aborted', 'ok:layout-remount']);
    expect(container2.textContent).toBe('idle');

    await act(async () => {
      root2.unmount();
    });
  });

  test('모듈 공유 WaveRunner를 네이티브 useSyncExternalStore 1줄로 SSR 및 클라이언트에서 안전하게 구독한다', async () => {
    const sharedRunner = createWaveRunner({ mode: 'drop' });

    // SSR 스냅샷 검증
    expect(renderToString(<SharedStoreProbe runner={sharedRunner} />)).toBe(
      '<span>idle</span>',
    );

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<SharedStoreProbe runner={sharedRunner} />);
    });
    expect(container.textContent).toBe('idle');

    const deferred = createDeferred<string>();
    let pending!: ReturnType<typeof sharedRunner.run<string>>;
    await act(async () => {
      pending = sharedRunner.run(() => deferred.promise);
    });
    expect(container.textContent).toBe('syncing');

    await act(async () => {
      deferred.resolve('done');
      await pending;
    });
    expect(container.textContent).toBe('idle');

    await act(async () => {
      root.unmount();
    });
  });

  test('await run() 이후 useState 갱신(1-hop 및 2-hop async 래퍼)에서 isRunning: false 선행 tearing이 발생하지 않는다', async () => {
    const actGlobal = globalThis as typeof globalThis & {
      IS_REACT_ACT_ENVIRONMENT?: boolean;
    };
    const prevActEnv = actGlobal.IS_REACT_ACT_ENVIRONMENT;
    // 실제 브라우저 React 19 스케줄러 배칭(act 강제 플러시 배제) 검증
    actGlobal.IS_REACT_ACT_ENVIRONMENT = false;

    try {
      for (const twoHop of [false, true]) {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);

        const frames: TearingFrame[] = [];
        let api!: {
          search: (
            deferred: ReturnType<typeof createDeferred<string[]>>,
          ) => Promise<void>;
          reset: () => void;
        };

        root.render(
          <TearingProbe
            twoHop={twoHop}
            onFrame={(f) => {
              frames.push(f);
            }}
            onReady={(a) => {
              api = a;
            }}
          />,
        );
        await new Promise((r) => setTimeout(r, 20));

        const deferred = createDeferred<string[]>();
        const pending = api.search(deferred);
        await new Promise((r) => setTimeout(r, 20));

        deferred.resolve(['item-1', 'item-2']);
        await pending;
        await new Promise((r) => setTimeout(r, 20));

        expect(frames).toEqual([
          { isRunning: false, count: 0, hasSearched: false },
          { isRunning: true, count: 0, hasSearched: false },
          { isRunning: false, count: 2, hasSearched: true },
        ]);

        root.unmount();
        await new Promise((r) => setTimeout(r, 10));
      }
    } finally {
      actGlobal.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    }
  });

  test('디바운스 핸드오프(setIsDebouncing(false); run())에서 isSearching 깜빡임이 발생하지 않는다', async () => {
    const actGlobal = globalThis as typeof globalThis & {
      IS_REACT_ACT_ENVIRONMENT?: boolean;
    };
    const prevActEnv = actGlobal.IS_REACT_ACT_ENVIRONMENT;
    actGlobal.IS_REACT_ACT_ENVIRONMENT = false;

    try {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);

      const frames: Array<{
        isSearching: boolean;
        isDebouncing: boolean;
        isRunning: boolean;
      }> = [];
      let api!: {
        startDebounce: () => void;
        handoffToRun: (
          deferred: ReturnType<typeof createDeferred<string>>,
        ) => Promise<void>;
      };

      root.render(
        <DebounceHandoffProbe
          onFrame={(f) => {
            frames.push(f);
          }}
          onReady={(a) => {
            api = a;
          }}
        />,
      );
      await new Promise((r) => setTimeout(r, 20));

      api.startDebounce();
      await new Promise((r) => setTimeout(r, 20));

      const deferred = createDeferred<string>();
      const pending = api.handoffToRun(deferred);
      await new Promise((r) => setTimeout(r, 20));

      deferred.resolve('ok');
      await pending;
      await new Promise((r) => setTimeout(r, 20));

      expect(frames).toEqual([
        { isSearching: false, isDebouncing: false, isRunning: false },
        { isSearching: true, isDebouncing: true, isRunning: false },
        { isSearching: true, isDebouncing: false, isRunning: true },
        { isSearching: false, isDebouncing: false, isRunning: false },
      ]);

      root.unmount();
      await new Promise((r) => setTimeout(r, 10));
    } finally {
      actGlobal.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    }
  });
});
