<div align="center">
  <img src="assets/async-wave.png" alt="async-wave logo" width="160" height="160" style="border-radius: 32px;" />
  <h1>async-wave</h1>
  <p>합성 <code>AbortSignal</code>·타임아웃, <code>latest</code>/<code>drop</code> 동시성 제어, 난독화에 안전한 단계 진단을 갖춘 무의존성 비동기 러너입니다. 선택적 React 훅도 지원합니다.</p>

  <p>
    <a href="https://www.npmjs.com/package/async-wave"><img src="https://img.shields.io/npm/v/async-wave.svg" alt="npm version" /></a>
    <img src="https://img.shields.io/badge/gzip-~3.3_kB-blue.svg" alt="코어 ESM gzip ~3.3 kB" />
    <img src="https://img.shields.io/badge/dependencies-0-brightgreen.svg" alt="의존성 0" />
    <img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg" alt="Node.js >= 22" />
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-lightgrey.svg" alt="MIT 라이선스" /></a>
  </p>

  <p>
    <a href="./README.md">🇺🇸 English</a> ·
    <a href="./docs/v2/README-KR.md">📜 v2 문서</a> ·
    <a href="./docs/v1/README.md">📜 v1 문서</a>
  </p>
</div>

## 설치 및 30초 빠른 시작

`Node.js >= 22` 환경이 필요합니다. ESM과 CJS 듀얼 엔트리(`async-wave`, 선택적 `async-wave/react`)로 배포합니다.

```bash
pnpm add async-wave
# 또는 npm install async-wave
# 또는 yarn add async-wave
```

<details>
<summary>브라우저 ESM CDN (&lt;script type="module"&gt;)</summary>

```html
<script type="module">
  import { asyncWave } from 'https://esm.sh/async-wave@3';

  const outcome = await asyncWave(
    async (scope) => {
      const res = await fetch('/api/health', { signal: scope.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    { timeout: 3000 },
  );

  console.log(outcome);
</script>
```

</details>

### 1. 다단계 스코프 실행 (`asyncWave`)

```ts
import { asyncWave } from 'async-wave';

const outcome = await asyncWave(
  async (scope) => {
    const res = await scope.step('fetchUser', async () => {
      const r = await fetch(`/api/users/${userId}`, { signal: scope.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r;
    });
    return scope.step('parseJson', () => res.json() as Promise<User>);
  },
  { signal: externalController.signal, timeout: 5000 },
);

switch (outcome.status) {
  case 'ok':
    renderUser(outcome.data);
    break;
  case 'aborted':
    break;
  case 'timeout':
    reportTimeout(outcome.context.stepId, outcome.error);
    break;
  case 'error':
    reportError(outcome.context.stepId, outcome.error);
    break;
}
```

### 2. 동시성 제어 (`createWaveRunner`)

```ts
import { createWaveRunner } from 'async-wave';

const searchRunner = createWaveRunner({ mode: 'latest', timeout: 5000 });
const unsubscribe = searchRunner.subscribe((isRunning) => {
  spinner.hidden = !isRunning;
});

const outcome = await searchRunner.run(async (scope) => {
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
    signal: scope.signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<SearchItem[]>;
});
```

### 3. React 훅 (`async-wave/react`)

```tsx
'use client';

import { useWaveRunner } from 'async-wave/react';

export function PayButton() {
  const { run, isRunning } = useWaveRunner({ mode: 'drop' });

  const handlePay = async () => {
    const outcome = await run(
      async (scope) => {
        const res = await fetch('/api/pay', {
          method: 'POST',
          signal: scope.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Receipt>;
      },
      { timeout: 10_000 },
    );

    if (outcome.status === 'dropped') return;
    if (outcome.status === 'ok') navigate('/receipt');
  };

  return (
    <button disabled={isRunning} onClick={handlePay}>
      {isRunning ? '결제 처리 중...' : '결제하기'}
    </button>
  );
}
```

## v3 설계 방향과 사용 기준 (네이티브 비교)

Node 22와 최신 브라우저는 `AbortSignal.any()`와 `AbortSignal.timeout()`을 기본 제공합니다. 단순한 요청은 네이티브 API로 충분합니다. `async-wave`는 취소 원인 분리, 동시성 제어, 실패 단계 진단이 함께 필요할 때 쓰는 도구입니다.

| 요구사항 | 네이티브 (`AbortSignal.any` + `async/await`) | `async-wave` v3 |
| --- | --- | --- |
| 타임아웃이 하나 붙은 단발 `fetch()` | **네이티브 권장** — 코드 3줄, 의존성 없음 | 과한 선택 |
| 캐싱·중복 제거·백그라운드 재조회·재시도 | **TanStack Query / `ky` / `p-retry` 권장** | 범위 밖 (단계 진단이 필요할 때만 브릿지로 조합) |
| 문자열 비교 없이 사용자 취소·타임아웃·런타임 오류 구분 | `AbortController` 수동 관리 + `try/catch` 분기 | `WaveOutcome<T>` (`ok` \| `aborted` \| `timeout` \| `error`) |
| 로딩 깜빡임 없는 `latest` 검색 또는 동일 틱 `drop` 연타 차단 | `AbortController` ref, 경합 가드, 로딩 플래그 직접 작성 | `createWaveRunner({ mode })` + `subscribe()` |
| 프로덕션 난독화 뒤에도 유지되는 실패 단계(`stepId`) 기록 | `let step` 변수 수동 갱신, `Promise.all`에서 오귀속 위험 | `scope.step(id, () => ...)` (`WeakMap` + 활성 단계 스냅샷) |
| `Promise.all` 실패 시 형제 요청 정리 | `AbortController` 생성 + `catch` 수동 중단 | 미포착 스코프 에러 시 `scope.signal` 자동 중단 |
| `node:vm`·iframe 간 cross-realm `AbortSignal` 합성 | `AbortSignal.any`가 realm 경계에서 `TypeError`를 던질 수 있음 | 구조 기반 덕타이핑 + 내부 `AbortController` 합성 |
| React 18/19 SSR 및 StrictMode 생명주기 연동 | `useRef` + `useEffect` 정리 + `useState` 직접 조합 | `useWaveRunner({ mode })` (`useSyncExternalStore`) |

## 핵심 개념

### 합성 `scope.signal`과 원인 분리

실행마다 내부 `AbortController`를 새로 만들어 `scope.signal`로 전달합니다. 아래 상황 중 하나라도 발생하면 `scope.signal`이 즉시 중단됩니다.

- 외부 `options.signal` 취소
- `runner.abort(reason)` 호출 또는 `latest` 모드의 후속 실행 진입
- `timeout` 만료
- 미포착 런타임 에러로 스코프가 종료된 경우 (`Promise.all` 형제 요청 정리용, `status: 'error'`는 그대로 유지하며 정상 `status: 'ok'` 종료에서는 스트리밍 `Response` 보호를 위해 중단하지 않음)

취소 원인은 먼저 발생한 쪽 하나만 기록합니다(first-writer-wins). `error.name === 'AbortError'` 같은 문자열 검사 없이 `outcome.status`로 바로 분기합니다.

- 외부·러너 취소 → `{ status: 'aborted', reason, context }` (커스텀 `reason` 보존)
- `options.timeout` 또는 러너 기본 `timeout` 만료 → `{ status: 'timeout', error: TimeoutError, context }`
- 일반 예외·거부 → `{ status: 'error', error, context }`

> **참고**: `AbortSignal.timeout(ms)`를 `options.signal`로 넘기면 외부 `signal` 경로로 들어가 `status`가 `'aborted'`로 잡힙니다. 타임아웃을 `'timeout'`으로 분리하려면 `options.timeout`이나 `createWaveRunner({ mode, timeout })`을 사용합니다.

### 난독화에 안전한 `scope.step(id, () => ...)` 진단

`scope.step(id, fn)`은 인자가 없는 0-인자 콜백을 받습니다. `scope.signal`은 바깥 스코프에서 그대로 참조하며 문자열 `id`를 직접 적으므로 번들러 난독화 뒤에도 사라지지 않습니다. HTTP 4xx·5xx 오류에도 `stepId`가 붙도록 `if (!res.ok) throw ...`는 반드시 `step()` 콜백 안에 둡니다.

- **`WeakMap` 태깅**: 객체와 함수 형태의 에러만 `WeakMap`에 기록합니다. 에러 객체에 속성을 덧붙이지 않으므로 원본 참조와 `instanceof`, `err.code`, `Object.freeze(err)`가 그대로 유지됩니다. 중첩 `step()`에서는 가장 안쪽 실패 단계가 남습니다.
- **원시값 예외는 `{}` 반환**: 문자열이나 숫자를 `throw`하면 오귀속을 막기 위해 `context: {}`로 돌려줍니다.
- **병렬·중첩 취소 오진단 차단**: 취소나 타임아웃 시점에 실행 중인 단계가 정확히 하나일 때만 `stepId`를 스냅샷합니다. 병렬 `Promise.all`이나 중첩 `step()` 도중 전역 취소가 일어나면 임의 단계를 찍지 않고 `context: {}`가 나옵니다.
- **Stale `'ok'` 억제**: 콜백 안의 `try/catch`가 취소 에러를 삼키고 대체값을 반환해도 종료 직전에 취소 상태를 다시 확인해 `'aborted'`나 `'timeout'`으로 확정합니다.
- **단일 단계에서는 생략 권장**: `stepId`를 쓰지 않는 단일 요청이라면 `scope.step()` 없이 `fetch(..., { signal: scope.signal })`를 바로 호출하는 편이 깔끔합니다.

### 동시성 러너 상태 머신 (`latest` & `drop`)

```text
         Pre-flight 통과 → 새 실행 커밋 → notify(true)
  [Idle] ──────────────────────────────────────────────► [Busy]
    ▲                                                      │  ▲
    │  현재 실행 완료 → 잠금 해제 → notify(false)           │  │ latest: 다음 실행 선커밋 → 이전 실행 중단 (notify 없음)
    │  또는 abort / 외부 signal / timeout → 해제 → false    │  │ drop:   동일 틱 { status: 'dropped' }
    └──────────────────────────────────────────────────────┘  └──────────────────────────┘
```

- **`latest`**: 다음 실행을 먼저 커밋한 뒤 이전 컨트롤러를 중단합니다. 요청이 겹쳐도 `isRunning`이 `false`로 깜빡이지 않으며, 뒤늦게 끝난 구요청도 새 실행의 잠금을 풀지 못합니다.
- **`drop`**: 실행 중 들어온 중복 호출은 콜백을 부르지 않고 같은 틱에 `{ status: 'dropped' }`로 끝납니다. `runner.abort()`, 외부 `signal` 취소, `timeout` 만료 시 잠금을 동기로 풀어 직후 재진입 호출이 거짓 드롭되지 않게 막습니다.
- **`subscribe(listener)`**: `idle ↔ busy` 경계에서만 `(isRunning: boolean) => void`를 호출합니다. 호출 시점의 리스너 목록을 복사해 순회하고 중도 해제 여부와 개별 `try/catch`를 확인하므로, 한 리스너의 오류나 변경이 다른 리스너나 잠금 해제에 영향을 주지 않습니다.
- **`abort(reason?)`**: 진행 중인 작업 잠금을 동기로 풀고 컨트롤러를 중단합니다. 중단 리스너 안에서 새 `run()`이 재진입하지 않았다면 `false`를 통지하며, 중단 뒤에도 같은 러너 인스턴스를 재사용할 수 있습니다.

### 4단계 Pre-flight 계약 (부작용 0 보장)

`runner.run(fn, options)`는 러너 상태를 건드리기 전에 아래 4단계를 순서대로 검사합니다.

1. **인자 검증**: 잘못된 `fn`·plain 객체가 아닌 `options`(`AbortSignal`을 두 번째 인자로 직접 넘긴 실수 포함)·잘못된 `signal`(`AbortController` 자체를 넘긴 실수 포함)·`(0, 2_147_483_647]` 범위를 벗어난 `timeout`이면 진행 중 실행을 건드리지 않고 `{ status: 'error', error: TypeError | RangeError, context: {} }`로 바로 끝냅니다.
2. **이미 취소된 외부 `signal` 확인**: `options.signal.aborted === true`이면 실행 중인 `'latest'` 작업을 취소하거나 `'dropped'`로 돌리지 않고 `{ status: 'aborted', reason, context: {} }`를 돌려줍니다.
3. **`drop` 잠금 확인**: `mode === 'drop'`이고 이미 실행 중이면 `{ status: 'dropped' }`를 즉시 반환합니다.
4. **상태 전이 후 실행**: 상태를 커밋하고 `fn(scope)`를 시작합니다.

`createWaveRunner(options)`(잘못된 `mode`·`timeout`)와 `useWaveRunner(options)`(비객체 옵션·잘못된 `mode`·`timeout` 전달)의 정적 설정 오류는 호출 시점에 동기 `TypeError`나 `RangeError`를 던집니다.

### Non-Goals (다루지 않는 범위)

- **비협조적 JS 본문 강제 종료**: `async-wave`는 최상위 `fn(scope)` 프로미스에도 취소 경합을 걸어 `step()` 바깥의 `await`가 호출자를 무한 대기시키거나 `drop` 데드락을 일으키지 않게 막습니다. 다만 JavaScript 런타임에서는 이미 시작된 `async` 본문의 잔여 부수효과를 강제로 끊을 수 없습니다. 소켓과 타이머를 실제로 닫으려면 `scope.signal`을 직접 넘겨야 합니다.
- **캐싱·중복 제거·자동 재시도**: TanStack Query, `ky`, `p-retry` 영역입니다. 다단계 `stepId` 진단이나 러너 동시성이 필요할 때만 아래 브릿지로 조합합니다.

## 실전 레시피

### 1. 검색창 `latest` (깜빡임 없는 로딩)

```ts
import { createWaveRunner } from 'async-wave';

const searchRunner = createWaveRunner({ mode: 'latest', timeout: 4000 });
searchRunner.subscribe((isRunning) => {
  searchSpinner.hidden = !isRunning;
});

async function onSearchInput(query: string) {
  if (!query.trim()) {
    searchRunner.abort();
    renderResults([]);
    return;
  }

  const outcome = await searchRunner.run(async (scope) => {
    const res = await scope.step('searchApi', async () => {
      const r = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
        signal: scope.signal,
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r;
    });
    return scope.step('parse', () => res.json() as Promise<SearchHit[]>);
  });

  if (outcome.status === 'ok') {
    renderResults(outcome.data);
  } else if (outcome.status === 'timeout' || outcome.status === 'error') {
    showBanner(`검색 실패 (${outcome.context.stepId ?? 'request'})`);
  }
}
```

### 2. 결제·저장 버튼 `drop` (연타 차단)

```ts
import { createWaveRunner } from 'async-wave';

const checkoutRunner = createWaveRunner({ mode: 'drop', timeout: 10_000 });

async function submitPayment(payload: PaymentInput) {
  const outcome = await checkoutRunner.run(async (scope) => {
    const res = await scope.step('authorize', async () => {
      const r = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: scope.signal,
      });
      if (!r.ok) throw new Error(`결제 실패 (${r.status})`);
      return r;
    });
    return scope.step('parseReceipt', () => res.json() as Promise<Receipt>);
  });

  if (outcome.status === 'dropped') return; // 동일 틱 중복 클릭 무시
  if (outcome.status === 'ok') return openReceipt(outcome.data);
  if (outcome.status === 'timeout') return showRetryDialog('결제 요청 시간 초과');
  if (outcome.status === 'error') reportPaymentError(outcome.error, outcome.context);
}
```

### 3. TanStack Query와 토스트 알림 연동

코어에는 `unwrapWave` 헬퍼를 넣지 않았습니다. 연동 대상의 특성에 맞게 경계를 나눕니다.

```ts
import { asyncWave, type WaveOutcome } from 'async-wave';

// (a) 단발 타임아웃 + 취소 합성 → 네이티브 1줄 권장
useQuery({
  queryKey: ['user', id],
  queryFn: ({ signal }) =>
    fetchUser(id, AbortSignal.any([signal, AbortSignal.timeout(5000)])),
});

// (b) 다단계 stepId 원격 로깅이 필요한 TanStack Query → 4줄 브릿지
function unwrapWithLog<T>(outcome: WaveOutcome<T>): T {
  if (outcome.status === 'ok') return outcome.data;
  if (outcome.status !== 'aborted') reportStepFailure(outcome.context.stepId, outcome.error);
  throw outcome.status === 'aborted' ? outcome.reason : outcome.error;
}

useMutation({
  mutationFn: (input: ProfileInput) =>
    asyncWave((scope) => multiStepProfileUpdate(input, scope), { timeout: 8000 }).then(
      unwrapWithLog,
    ),
});

// (c) 토스트 알림 → 연타 시 유령 토스트가 뜨지 않게 선가드 후 outcome.status로 분기
async function handleSave(formData: FormData) {
  if (saveRunner.isRunning) return;
  const toastId = toast.loading('저장 중...');
  const outcome = await saveRunner.run((scope) => saveProfile(formData, scope), {
    timeout: 5000,
  });

  if (outcome.status === 'ok') {
    toast.success('저장 완료', { id: toastId });
  } else if (outcome.status === 'aborted' || outcome.status === 'dropped') {
    toast.dismiss(toastId);
  } else {
    toast.error(`저장 실패 (${outcome.context.stepId ?? outcome.status})`, {
      id: toastId,
    });
  }
}
```

### 4. 모듈 공유 러너 + `subscribe()` (Vanilla / React)

`runner.subscribe`는 참조가 고정된 바인딩 클로저이므로, React에서 공유 러너를 구독할 때도 별도 훅 없이 네이티브 `useSyncExternalStore` 1줄로 붙일 수 있습니다.

```tsx
import { useSyncExternalStore } from 'react';
import { createWaveRunner } from 'async-wave';

export const syncRunner = createWaveRunner({ mode: 'drop', timeout: 15_000 });

// Vanilla / 외부 스토어 구독
const unsubscribe = syncRunner.subscribe((isRunning) => {
  appStore.setState({ isSyncing: isRunning });
});

// React 컴포넌트 구독 (SSR 안전)
export function SyncIndicator() {
  const isSyncing = useSyncExternalStore(
    syncRunner.subscribe,
    () => syncRunner.isRunning,
    () => false,
  );
  return isSyncing ? <span>동기화 중...</span> : null;
}
```

### 5. Next.js App Router + React 19 (`async-wave/react`)

`async-wave/react` 번들 최상단에는 `'use client';` 디렉티브가 들어갑니다. 코어 타입(`WaveRunner`, `WaveOutcome`, `DropWaveOutcome`, `WaveScope` 등)도 함께 재노출하며 `useSyncExternalStore`(SSR 스냅샷 `false`)로 `isRunning`을 동기화합니다. 언마운트 시 진행 중인 작업을 자동 중단하며 React StrictMode 이중 마운트와 부모→자식 이펙트 뒤에도 같은 러너가 정상 동작합니다.

```tsx
'use client';

import { useState } from 'react';
import { useWaveRunner } from 'async-wave/react';

export function LiveSearch() {
  const [items, setItems] = useState<string[]>([]);
  const { run, abort, isRunning } = useWaveRunner({ mode: 'latest' });

  const handleChange = async (value: string) => {
    if (!value) {
      abort();
      setItems([]);
      return;
    }

    const outcome = await run(
      async (scope) => {
        const res = await fetch(`/api/suggest?q=${encodeURIComponent(value)}`, {
          signal: scope.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<string[]>;
      },
      { timeout: 3000 },
    );

    if (outcome.status === 'ok') {
      setItems(outcome.data);
    }
  };

  return (
    <div>
      <input onChange={(e) => void handleChange(e.target.value)} />
      {isRunning && <span>검색 중...</span>}
      <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
    </div>
  );
}
```

## API 레퍼런스

### `asyncWave<T>(fn, options?)`

- `fn: (scope: WaveScope) => T | PromiseLike<T>`
- `options?: WaveOptions` (`{ signal?: AbortSignal | undefined; timeout?: number | undefined }`, `timeout` 범위 `(0, 2_147_483_647]`)
- **반환**: `Promise<WaveOutcome<T>>` (예외로 reject하지 않음)

### `createWaveRunner<M>(options)`

- `options: WaveRunnerOptions<M>` (`{ mode: 'latest' | 'drop'; timeout?: number | undefined }`)
- 잘못된 정적 옵션이면 동기 `TypeError` 또는 `RangeError`를 던집니다.
- **반환**: `WaveRunner<M>`
  - `readonly isRunning: boolean`
  - `run<T>(fn, options?): Promise<M extends 'drop' ? DropWaveOutcome<T> : WaveOutcome<T>>`
  - `abort(reason?: unknown): void`
  - `subscribe(listener: (isRunning: boolean) => void): () => void`

> **TypeScript 팁**: `createWaveRunner({ mode: 'latest' })`처럼 리터럴 객체를 바로 넘기거나 `satisfies WaveRunnerOptions`를 써야 `run()` 반환 타입이 4상태 `WaveOutcome<T>`로 좁혀집니다. 변수 타입을 `const opts: WaveRunnerOptions = { mode: 'latest' }`로 넓히면 `M`이 `'latest' | 'drop'`이 되어 `DropWaveOutcome<T>`로 분배됩니다.

### `useWaveRunner<M>(options)` (`async-wave/react`)

- `options: UseWaveRunnerOptions<M>` (`{ mode: M }`, 마운트 시 고정. `timeout` 전달 시 동기 `TypeError` 발생 — `run(fn, { timeout })`으로 전달)
- **반환**: `UseWaveRunnerResult<M>` (`{ readonly run, readonly abort, readonly isRunning }`)
- 코어 타입(`WaveRunner`, `WaveOutcome`, `DropWaveOutcome`, `WaveErrorContext`, `WaveOptions`, `WaveRunnerMode`, `WaveScope`)도 런타임 비용 없이 재노출합니다.

### 주요 타입

| 타입 | 정의 |
| --- | --- |
| `WaveErrorContext` | `{ stepId?: string }` |
| `WaveOutcome<T>` | `{ status: 'ok'; data: T } \| { status: 'aborted'; reason: unknown; context: WaveErrorContext } \| { status: 'timeout'; error: Error; context: WaveErrorContext } \| { status: 'error'; error: unknown; context: WaveErrorContext }` |
| `DropWaveOutcome<T>` | `WaveOutcome<T> \| { status: 'dropped' }` |
| `WaveScope` | `{ readonly signal: AbortSignal; step<T>(id: string, fn: () => T | PromiseLike<T>): Promise<T> }` |
| `WaveOptions` | `{ signal?: AbortSignal \| undefined; timeout?: number \| undefined }` |
| `WaveRunnerMode` | `'latest' \| 'drop'` |
| `WaveRunnerOptions<M>` | `{ mode: M; timeout?: number \| undefined }` |
| `WaveRunningListener` | `(isRunning: boolean) => void` |
| `WaveRunner<M>` | `{ readonly isRunning: boolean; run<T>(fn, options?): Promise<...>; abort(reason?): void; subscribe(listener): () => void }` |
| `UseWaveRunnerOptions<M>` | `{ mode: M }` (`async-wave/react`) |
| `UseWaveRunnerResult<M>` | `{ readonly run: WaveRunner<M>['run']; readonly abort: WaveRunner<M>['abort']; readonly isRunning: boolean }` (`async-wave/react`) |

## 마이그레이션 가이드 (v2 → v3)

### Breaking Changes 체크리스트

- [ ] 최소 지원 런타임을 **`Node.js >= 22`**로 올립니다(기존 `>= 18`).
- [ ] **`tasks[]` 튜플 API 제거**: `[초기값, fn1, fn2]` 대신 `async (scope) => { ... }` 스코프 콜백으로 바꿉니다.
- [ ] **생명주기 훅 제거**: `onBefore`, `onSuccess`, `onError`, `onAbort`, `onSettled` 대신 `WaveOutcome<T>` 분기와 `createWaveRunner().subscribe()`를 사용합니다.
- [ ] **비예외 반환 계약**: 실패·취소·타임아웃이 발생해도 reject하지 않고 `outcome.status`에 담아 반환합니다. TanStack Query 다단계 연동에는 4줄 브릿지를, 토스트 알림에는 `outcome.status` 분기를 붙입니다.
- [ ] **단계 진단 교체**: `{ phase, stepIndex, stepName }` 대신 명시적 `scope.step('id', () => ...)`와 `outcome.context.stepId`를 사용합니다.
- [ ] **UMD 번들 제거**: `dist/index.umd.js`와 `unpkg`/`jsdelivr` 필드를 제거했습니다. 번들러 없는 브라우저 환경에서는 `<script type="module">`과 ESM CDN(`https://esm.sh/async-wave@3`)을 씁니다.

### Before (v2) → After (v3)

```ts
// v2
const controller = new AbortController();
const user = await asyncWave(
  [() => fetch(`/api/users/${id}`, { signal: controller.signal }), (r) => r.json()],
  {
    signal: controller.signal,
    timeout: 5000,
    onBefore: () => setLoading(true),
    onError: (err, { stepName }) => {
      reportError(stepName, err);
      throw err;
    },
    onAbort: () => {},
    onSettled: () => setLoading(false),
  },
);
```

```ts
// v3
const runner = createWaveRunner({ mode: 'latest', timeout: 5000 });
runner.subscribe((isRunning) => setLoading(isRunning));

const outcome = await runner.run(async (scope) => {
  const res = await scope.step('fetchUser', async () => {
    const r = await fetch(`/api/users/${id}`, { signal: scope.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r;
  });
  return scope.step('parseJson', () => res.json() as Promise<User>);
});

if (outcome.status === 'ok') {
  renderUser(outcome.data);
} else if (outcome.status === 'timeout' || outcome.status === 'error') {
  reportError(outcome.context.stepId, outcome.error);
}
```

## 라이선스

[MIT](./LICENSE)
