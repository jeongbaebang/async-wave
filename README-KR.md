<div align="center">
  <img src="assets/async-wave.png" alt="async-wave logo" width="160" height="160" style="border-radius: 32px;" />
  <h1>async-wave</h1>
  <p>합성 <code>AbortSignal</code>과 타임아웃, <code>latest</code>/<code>drop</code> 동시성 제어, 난독화에 안전한 단계 진단을 하나의 무의존성 패키지로 묶은 비동기 러너입니다. 필요하면 선택적 React 훅도 함께 붙일 수 있습니다.</p>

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

  <p>
    <a href="#설치-및-30초-빠른-시작">빠른 시작</a> ·
    <a href="#언제-쓰고-언제-네이티브에-맡길지">사용 기준</a> ·
    <a href="#핵심-동작-원리">핵심 동작</a> ·
    <a href="#실전-레시피">실전 레시피</a> ·
    <a href="#api-레퍼런스">API 레퍼런스</a> ·
    <a href="#마이그레이션-가이드-v2--v3">v2 → v3 마이그레이션</a>
  </p>
</div>

## 설치 및 30초 빠른 시작

`Node.js >= 22` 환경에서 동작하며 ESM과 CJS 듀얼 엔트리(`async-wave`, 선택적 `async-wave/react`)로 배포됩니다. 코어 패키지는 런타임 의존성이 전혀 없어 브라우저, Node.js, 서버 컴포넌트 어디서나 부담 없이 가져다 쓸 수 있습니다.

```bash
pnpm add async-wave
# 또는 npm install async-wave
# 또는 yarn add async-wave
```

<details>
<summary>번들러 없이 브라우저에서 바로 쓰기 (ESM CDN)</summary>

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

요청이 실패하거나 시간 초과로 끊겼을 때 어느 단계에서 문제가 생겼는지 파악해야 하는 흐름에 적합합니다. 예외를 던지지 않고 `outcome.status` 유니온으로 돌려주므로 호출부 분기가 위에서 아래로 자연스럽게 이어집니다.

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

검색창 자동완성처럼 이전 요청을 버려야 하거나(`latest`), 결제 버튼처럼 진행 중 연타를 막아야 하는(`drop`) 경우 러너 하나로 제어할 수 있습니다.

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

### 3. React 컴포넌트 연동 (`async-wave/react`)

컴포넌트 생명주기에 맞춰 언마운트 취소와 `isRunning` 구독까지 묶어야 한다면 `async-wave/react`의 `useWaveRunner`를 바로 붙이면 됩니다.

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

## 언제 쓰고 언제 네이티브에 맡길지

Node 22와 최신 브라우저는 `AbortSignal.any()`와 `AbortSignal.timeout()`을 기본으로 갖추고 있어 단순한 요청에 별도 라이브러리를 얹을 이유는 적습니다. 취소 원인 분리, 시간 축 동시성 제어, 프로덕션 난독화 뒤에도 남는 단계 진단이 함께 요구되는 지점에서 도입하는 편이 실익이 큽니다.

| 상황 | 네이티브 (`AbortSignal.any` + `async/await`) | `async-wave` v3 |
| --- | --- | --- |
| 타임아웃이 하나 붙은 단발 `fetch()` | 코드 3줄로 충분하므로 네이티브 API를 바로 쓰는 편이 낫습니다. | 별도 래퍼를 둘 실익이 작습니다. |
| 캐싱·중복 제거·백그라운드 재조회·자동 재시도 | TanStack Query, `ky`, `p-retry` 같은 전용 도구 영역입니다. | 범위 밖이므로 필요할 때만 브릿지로 조합합니다. |
| 문자열 검사 없이 사용자 취소·타임아웃·오류 분리 | `AbortController`와 `try/catch` 분기를 호출부마다 직접 맞춰야 합니다. | `WaveOutcome<T>` (`ok` \| `aborted` \| `timeout` \| `error`)로 바로 분기합니다. |
| 로딩 깜빡임 없는 `latest` 검색 또는 동일 틱 `drop` 잠금 | `AbortController` ref, 요청 순번 가드, 로딩 토글을 직접 관리해야 합니다. | `createWaveRunner({ mode })`와 `subscribe()`로 한곳에 묶습니다. |
| 난독화 뒤에도 유지되는 실패 단계(`stepId`) 기록 | `let step` 변수를 수동 갱신해야 하고 `Promise.all`에서 쉽게 꼬입니다. | `scope.step(id, () => ...)`가 `WeakMap`과 활성 단계 스냅샷으로 추적합니다. |
| `Promise.all` 실패 시 형제 요청 정리 | 별도 `AbortController`를 두고 `catch`에서 수동 중단해야 합니다. | 미포착 스코프 에러가 나면 `scope.signal`을 자동 중단해 누수를 막습니다. |
| `node:vm`·iframe 간 cross-realm `AbortSignal` 합성 | 환경에 따라 `AbortSignal.any`가 realm 경계에서 `TypeError`를 낼 수 있습니다. | 구조 기반 덕타이핑과 내부 `AbortController` 합성을 사용합니다. |
| React 18/19 SSR 및 StrictMode 생명주기 연동 | `useRef`, `useEffect` 정리, `useState` 조합을 컴포넌트마다 반복하게 됩니다. | `useWaveRunner({ mode })`가 `useSyncExternalStore` 기반으로 묶어 줍니다. |

## 핵심 동작 원리

### 합성 `scope.signal`과 원인 분리

실행이 시작될 때마다 내부 `AbortController`가 하나 새로 만들어져 `scope.signal`로 전달됩니다. 아래 네 가지 상황 중 하나라도 발생하면 `scope.signal`이 즉시 중단되어 연결된 `fetch` 소켓까지 함께 정리됩니다.

- 외부에서 넘긴 `options.signal`이 취소된 경우
- `runner.abort(reason)`을 호출했거나 `latest` 모드에서 후속 실행이 들어온 경우
- 설정한 `timeout`이 만료된 경우
- 미포착 런타임 에러로 스코프가 종료된 경우 (`Promise.all` 형제 요청을 정리하며 `status: 'error'`는 유지됩니다. 정상 `status: 'ok'` 종료에서는 스트리밍 `Response` 소비가 끊기지 않도록 중단하지 않습니다.)

취소 원인은 가장 먼저 발생한 쪽 하나만 확정합니다(first-writer-wins). `error.name === 'AbortError'` 같은 문자열 비교에 기대지 않고 `outcome.status`로 곧바로 분기할 수 있습니다.

- 외부·러너 취소 → `{ status: 'aborted', reason, context }` (커스텀 `reason` 그대로 보존)
- `options.timeout` 또는 러너 기본 `timeout` 만료 → `{ status: 'timeout', error: TimeoutError, context }`
- 일반 예외·거부 → `{ status: 'error', error, context }`

> [!NOTE]
> `AbortSignal.timeout(ms)`를 `options.signal`로 넘기면 외부 `signal` 경로로 해석되어 `status`가 `'aborted'`로 잡힙니다. 시간 초과를 `'timeout'` 상태로 구분하려면 `options.timeout`이나 `createWaveRunner({ mode, timeout })`을 사용해야 합니다.

### 난독화에 안전한 `scope.step(id, () => ...)` 진단

`scope.step(id, fn)`은 인자를 받지 않는 0-인자 콜백 구조입니다. `scope.signal`은 바깥 스코프의 단일 참조를 그대로 쓰면 되며, 문자열 `id`를 명시하므로 프로덕션 번들 난독화 이후에도 단계 이름이 사라지지 않습니다.

- **`WeakMap` 태깅**: 객체와 함수 형태의 에러만 `WeakMap`에 기록합니다. 에러 객체에 속성을 덧붙이거나 감싸지 않으므로 원본 참조, `instanceof`, `err.code`, `Object.freeze(err)`가 손상되지 않습니다. 중첩 `step()`에서는 가장 안쪽 실패 단계가 남습니다.
- **원시값 예외는 `{}` 반환**: 문자열이나 숫자를 `throw`한 경우 오귀속 위험을 피하기 위해 `context: {}`로 정직하게 돌려줍니다.
- **병렬·중첩 취소 오진단 차단**: 취소나 타임아웃이 일어난 시점에 실행 중인 단계가 정확히 하나일 때만 `stepId`를 스냅샷합니다. 병렬 `Promise.all`이나 중첩 `step()` 도중 전역 취소가 일어나면 임의 단계를 찍지 않고 `context: {}`를 반환합니다.
- **Stale `'ok'` 억제**: 콜백 안의 `try/catch`가 취소 에러를 삼키고 대체값을 반환하더라도, 종료 직전에 취소 상태를 다시 확인해 `'aborted'`나 `'timeout'`으로 확정합니다.

> [!TIP]
> HTTP 4xx·5xx 응답에도 `stepId`가 붙도록 `if (!res.ok) throw ...` 검사는 `step()` 콜백 안에 두어야 합니다. 다단계 요청에서 들여쓰기가 반복된다면 프로젝트 공통 유틸로 아래 4줄 헬퍼를 두면 호출부가 훨씬 읽기 쉬워집니다.
>
> ```ts
> async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
>   const res = await fetch(url, init);
>   if (!res.ok) throw new Error(`HTTP ${res.status}`);
>   return res;
> }
> // 사용 예: const res = await scope.step('searchApi', () => fetchOk(url, { signal: scope.signal }));
> ```
>
> `stepId` 로깅이 필요 없는 단일 요청이라면 `scope.step()` 없이 `fetch(..., { signal: scope.signal })`를 바로 호출하는 편이 더 간결합니다.

### 동시성 러너 상태 머신 (`latest` & `drop`)

```text
         Pre-flight 통과 → 새 실행 커밋 → notify(true)
  [Idle] ──────────────────────────────────────────────► [Busy]
    ▲                                                      │  ▲
    │  현재 실행 완료 → 잠금 해제 → notify(false)           │  │ latest: 다음 실행 선커밋 → 이전 실행 중단 (notify 없음)
    │  또는 abort / 외부 signal / timeout → 해제 → false    │  │ drop:   동일 틱 { status: 'dropped' }
    └──────────────────────────────────────────────────────┘  └──────────────────────────┘
```

- **`latest`**: 새 실행을 먼저 커밋한 뒤 이전 컨트롤러를 중단합니다. 요청이 겹쳐도 `isRunning`이 `false`로 떨어졌다 다시 켜지는 깜빡임이 생기지 않으며, 뒤늦게 정산된 구요청이 새 실행의 잠금을 해제하지 못합니다.
- **`drop`**: 실행 중에 들어온 중복 호출은 콜백을 실행하지 않고 같은 틱에 `{ status: 'dropped' }`로 돌려보냅니다. `runner.abort()`, 외부 `signal` 취소, `timeout` 만료 시에는 잠금을 동기로 풀기 때문에 취소 직후 같은 틱에서 재호출해도 거짓 드롭이 발생하지 않습니다.
- **`subscribe(listener)`**: `idle ↔ busy` 경계에서만 `(isRunning: boolean) => void`를 호출합니다. 호출 시점의 구독자 스냅샷을 순회하면서 중도 해제 여부와 개별 `try/catch`를 점검하므로, 특정 구독자에서 예외가 나도 다른 구독자나 잠금 해제 흐름이 끊어지지 않습니다.
- **`abort(reason?)`**: 진행 중인 실행 잠금을 동기로 풀고 컨트롤러를 중단합니다. 중단 리스너 안에서 새 `run()`이 재진입하지 않았다면 `false`를 통지하며, 중단 이후에도 같은 러너 인스턴스를 그대로 재사용할 수 있습니다.

### 4단계 Pre-flight 계약 (부작용 0 보장)

`runner.run(fn, options)`는 진행 중인 실행 상태를 건드리기 전에 아래 네 단계를 순서대로 확인합니다.

1. **인자 검증**: 함수가 아닌 `fn`, plain 객체가 아닌 `options`(`AbortSignal`을 두 번째 인자로 직접 넘긴 실수 포함), 유효하지 않은 `signal`(`AbortController` 자체를 넘긴 경우 포함), `(0, 2_147_483_647]` 범위를 벗어난 `timeout`이면 기존 실행을 건드리지 않고 `{ status: 'error', error: TypeError | RangeError, context: {} }`로 끝냅니다.
2. **사전 취소 외부 `signal` 확인**: `options.signal.aborted === true`이면 실행 중인 `'latest'` 작업을 취소하거나 `'dropped'`로 넘기지 않고 `{ status: 'aborted', reason, context: {} }`를 즉시 반환합니다.
3. **`drop` 잠금 확인**: `mode === 'drop'`이면서 이미 실행 중이면 `{ status: 'dropped' }`를 바로 반환합니다.
4. **상태 커밋 후 실행**: 러너 상태를 전환하고 `fn(scope)`를 시작합니다.

반면 `createWaveRunner(options)`(잘못된 `mode`·`timeout`)와 `useWaveRunner(options)`(비객체 옵션·잘못된 `mode`·`timeout` 전달)는 정적 설정 오류이므로 호출 시점에 동기 `TypeError`나 `RangeError`를 던져 문제를 바로 드러냅니다.

### 다루지 않는 범위 (Non-Goals)

- **비협조적 JS 본문 강제 중단**: `async-wave`는 최상위 `fn(scope)` 프로미스에도 취소 경합을 걸어 `step()` 바깥의 `await`가 호출자를 무한 대기시키거나 `drop` 데드락을 일으키지 않게 막습니다. 다만 JavaScript 런타임 구조상 이미 시작된 `async` 본문의 잔여 부수효과를 외부에서 강제로 끊을 수는 없으므로, 실제 소켓과 타이머를 닫으려면 `scope.signal`을 하위 호출로 넘겨야 합니다.
- **캐싱·중복 제거·자동 재시도**: 서버 상태 동기화나 재시도 정책은 TanStack Query, `ky`, `p-retry`가 훨씬 잘 다루는 영역입니다. 다단계 `stepId` 진단이나 러너 동시성이 필요한 구간에서만 아래 레시피처럼 조합해 쓰는 방향을 권장합니다.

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

  if (outcome.status === 'dropped') return;
  if (outcome.status === 'ok') return openReceipt(outcome.data);
  if (outcome.status === 'timeout') return showRetryDialog('결제 요청 시간 초과');
  if (outcome.status === 'error') reportPaymentError(outcome.error, outcome.context);
}
```

### 3. TanStack Query 및 토스트 알림 연동

코어에는 `unwrapWave` 같은 예외 변환 헬퍼를 일부러 넣지 않았습니다. 호출 대상이 기대하는 계약이 제각각이라 호출부 경계에서 의도를 드러내는 편이 안전합니다.

```ts
import { asyncWave, type WaveOutcome } from 'async-wave';

// (a) 단발 타임아웃 + 취소 합성만 필요하다면 네이티브 1줄이 가장 간결합니다.
useQuery({
  queryKey: ['user', id],
  queryFn: ({ signal }) =>
    fetchUser(id, AbortSignal.any([signal, AbortSignal.timeout(5000)])),
});

// (b) 다단계 stepId 원격 로깅이 필요한 TanStack Query mutation은 4줄 브릿지로 연결합니다.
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

// (c) 토스트 알림은 연타 시 유령 토스트를 막도록 선가드 후 outcome.status로 직접 분기합니다.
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

`runner.subscribe`는 참조가 고정된 바인딩 클로저여서 여러 컴포넌트가 도메인 모듈의 러너를 공유할 때도 별도 훅 없이 네이티브 `useSyncExternalStore` 1줄로 바로 붙일 수 있습니다.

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

`async-wave/react` 번들 최상단에는 `'use client';` 디렉티브가 포함되어 있어 App Router 클라이언트 컴포넌트에서 별도 설정 없이 바로 임포트됩니다. `WaveRunner`, `WaveOutcome`, `DropWaveOutcome`, `WaveScope` 같은 코어 타입도 함께 재노출하므로 이중 임포트가 필요 없습니다. `useSyncExternalStore`(SSR 스냅샷 `false`)로 `isRunning`을 동기화하고 언마운트 시 진행 중인 작업을 자동 중단하며, React StrictMode 이중 마운트와 부모→자식 이펙트 뒤에도 같은 러너가 안정적으로 동작합니다.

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
- **반환**: `Promise<WaveOutcome<T>>` (어떤 입력이나 런타임 오류에서도 reject하지 않습니다.)

### `createWaveRunner<M>(options)`

- `options: WaveRunnerOptions<M>` (`{ mode: 'latest' | 'drop'; timeout?: number | undefined }`)
- 잘못된 정적 옵션이 들어오면 생성 시점에 동기 `TypeError`나 `RangeError`를 던집니다.
- **반환**: `WaveRunner<M>`
  - `readonly isRunning: boolean`
  - `run<T>(fn, options?): Promise<M extends 'drop' ? DropWaveOutcome<T> : WaveOutcome<T>>`
  - `abort(reason?: unknown): void`
  - `subscribe(listener: (isRunning: boolean) => void): () => void`

> [!IMPORTANT]
> `createWaveRunner({ mode: 'latest' })`처럼 리터럴 객체를 바로 넘기거나 `satisfies WaveRunnerOptions`를 써야 `run()` 반환 타입이 4상태 `WaveOutcome<T>`로 좁혀집니다. 변수 타입을 `const opts: WaveRunnerOptions = { mode: 'latest' }`처럼 넓히면 `M`이 `'latest' | 'drop'`이 되어 `DropWaveOutcome<T>`로 분배되므로 주의할 필요가 있습니다.

### `useWaveRunner<M>(options)` (`async-wave/react`)

- `options: UseWaveRunnerOptions<M>` (`{ mode: M }`, 마운트 시 고정되며 `timeout`을 넘기면 동기 `TypeError`가 발생합니다. 타임아웃은 호출 시점에 `run(fn, { timeout })`으로 전달하는 구조입니다.)
- **반환**: `UseWaveRunnerResult<M>` (`{ readonly run, readonly abort, readonly isRunning }`)
- 코어 타입(`WaveRunner`, `WaveOutcome`, `DropWaveOutcome`, `WaveErrorContext`, `WaveOptions`, `WaveRunnerMode`, `WaveScope`)을 런타임 비용 없이 함께 재노출합니다.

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

- [ ] 최소 지원 런타임이 **`Node.js >= 22`**로 올라갔습니다(기존 `>= 18`).
- [ ] **`tasks[]` 튜플 API가 제거되었습니다**: `[초기값, fn1, fn2]` 대신 `async (scope) => { ... }` 스코프 콜백으로 전환해야 합니다.
- [ ] **생명주기 훅이 제거되었습니다**: `onBefore`, `onSuccess`, `onError`, `onAbort`, `onSettled` 대신 `WaveOutcome<T>` 분기와 `createWaveRunner().subscribe()`를 사용합니다.
- [ ] **비예외 반환 계약으로 통일되었습니다**: 실패·취소·타임아웃이 발생해도 reject하지 않고 `outcome.status`에 담아 돌려줍니다. TanStack Query 다단계 연동에는 4줄 브릿지를, 토스트 알림에는 `outcome.status` 분기를 적용하는 편이 안전합니다.
- [ ] **단계 진단 방식이 바뀌었습니다**: `{ phase, stepIndex, stepName }` 대신 명시적 `scope.step('id', () => ...)`와 `outcome.context.stepId`를 사용합니다.
- [ ] **UMD 번들이 제거되었습니다**: `dist/index.umd.js`와 `unpkg`/`jsdelivr` 필드를 정리했습니다. 번들러 없는 브라우저 환경에서는 `<script type="module">`과 ESM CDN(`https://esm.sh/async-wave@3`)을 쓰면 됩니다.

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
