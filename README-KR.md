<div align="center">
  <img src="assets/async-wave.png" alt="async-wave logo" width="160" height="160" style="border-radius: 32px;" />
  <h1>async-wave</h1>
  <p>레이스 컨디션과 취소·타임아웃 경합을 제어하는 무의존성 비동기 러너입니다.<br /><code>latest</code>/<code>drop</code> 동시성 제어, 합성 <code>AbortSignal</code>, 실패 단계 진단을 제공하며 선택적 React 훅도 지원합니다.</p>

  <p>
    <a href="https://www.npmjs.com/package/async-wave"><img src="https://img.shields.io/npm/v/async-wave.svg" alt="npm version" /></a>
    <img src="https://img.shields.io/badge/gzip-~3.6_kB-blue.svg" alt="코어 ESM gzip ~3.6 kB (비압축 개별 파일 합산)" />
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
    <a href="#설치-및-빠른-시작">빠른 시작</a> ·
    <a href="#api-한눈에-보기">API</a> ·
    <a href="#실전-레시피">레시피</a> ·
    <a href="#언제-쓰고-언제-네이티브에-맡길지">사용 기준</a> ·
    <a href="#핵심-동작-원리">동작 원리</a> ·
    <a href="#v2--v3-마이그레이션">마이그레이션</a>
  </p>
</div>

### 어떤 API를 쓰면 될까요?

| 상황 | API | 핵심 동작 |
| --- | --- | --- |
| 검색·필터(`latest`), 중복 제출 차단(`drop`), `isRunning` 구독 | `createWaveRunner` | 이전 요청 자동 취소 또는 실행 중 중복 호출 즉시 차단 |
| React 컴포넌트에서 위 동시성 제어 + 언마운트 자동 취소 | `useWaveRunner` (`async-wave/react`) | `useState` 배칭으로 tearing 없는 `isRunning` + StrictMode 안전 |
| 단발 실행에서 외부 `signal` + `timeout` 경합 분리·단계 진단 | `asyncWave` | 예외 대신 `WaveOutcome<T>` 반환, `scope.step`으로 실패 단계 추적 |

---

## 설치 및 빠른 시작

`Node.js >= 22`에서 동작하며 ESM·CJS(`async-wave`, 선택적 `async-wave/react`)를 제공합니다.

```bash
pnpm add async-wave
# npm install async-wave / yarn add async-wave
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
  // { status: 'ok', data: ... } | { status: 'timeout', error: Error, context: {} }
</script>
```

</details>

### 대표 예시: 검색 레이스 컨디션 제어 (`latest` + `timeout`)

새 검색어가 들어오면 이전 `fetch` 소켓을 즉시 중단하고, 요청이 겹쳐도 로딩 상태(`isRunning`)가 깜빡이지 않습니다.

```ts
import { createWaveRunner } from 'async-wave';

const searchRunner = createWaveRunner({ mode: 'latest', timeout: 5000 });
searchRunner.subscribe((isRunning) => setSpinner(isRunning));

export async function onSearch(query: string) {
  const trimmed = query.trim();
  if (!trimmed) {
    searchRunner.abort();
    renderResults([]);
    return;
  }

  const outcome = await searchRunner.run(async (scope) => {
    const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
      signal: scope.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<Item[]>;
  });
  // 반환(WaveOutcome<Item[]>):
  //   { status: 'ok', data: Item[] }
  // | { status: 'aborted', reason: unknown, context: { stepId?: string } }
  // | { status: 'timeout', error: Error, context: { stepId?: string } }
  // | { status: 'error', error: unknown, context: { stepId?: string } }

  if (outcome.status === 'ok') renderResults(outcome.data);
  else if (outcome.status === 'timeout') showNotice('응답 시간이 초과되었습니다.');
  else if (outcome.status === 'error') showError(outcome.error);
}
```

---

## API 한눈에 보기

- **`createWaveRunner({ mode, timeout? })`**: 재사용 가능한 동시성 러너를 생성합니다. `{ isRunning, run, abort, subscribe }`를 반환하며, 실행 중 `run()`은 절대 reject하지 않습니다.
- **`useWaveRunner({ mode })`** (`async-wave/react`): 컴포넌트 생애주기에 러너를 묶습니다. `{ run, abort, isRunning }`을 반환하며 코어 타입(`WaveRunner`, `WaveOutcome`, `DropWaveOutcome`, `WaveScope` 등)도 함께 export합니다.
- **`asyncWave(fn, options?)`**: 단발 스코프 실행을 수행해 `Promise<WaveOutcome<T>>`를 반환합니다.

### 꼭 기억할 3가지 규칙

1. **타임아웃은 `options.timeout`으로 전달하세요.** `AbortSignal.timeout()`을 `options.signal`로 넘기면 외부 취소로 인식해 `'aborted'`가 됩니다. 유효 범위는 `(0, 2_147_483_647]` ms입니다.
2. **`useWaveRunner`에는 `mode`만 전달하세요.** 생성 옵션에 `timeout`을 넣으면 동기 `TypeError`가 발생합니다. 타임아웃은 호출 시점에 `run(fn, { timeout: 5000 })`으로 지정합니다.
3. **`createWaveRunner`에는 리터럴 `mode`를 유지하세요.** `const opts: WaveRunnerOptions = { mode: 'latest' }`처럼 넓히면 `run()` 반환 타입이 `DropWaveOutcome<T>`로 넓어집니다. 인라인 리터럴 `{ mode: 'latest' }` 또는 `satisfies WaveRunnerOptions`를 사용하세요.

### 핵심 타입 정의

```ts
export interface WaveErrorContext {
  stepId?: string;
}

export type WaveOutcome<T> =
  | { status: 'ok'; data: T }
  | { status: 'aborted'; reason: unknown; context: WaveErrorContext }
  | { status: 'timeout'; error: Error; context: WaveErrorContext }
  | { status: 'error'; error: unknown; context: WaveErrorContext };

export type DropWaveOutcome<T> = WaveOutcome<T> | { status: 'dropped' };

export interface WaveScope {
  readonly signal: AbortSignal;
  step<T>(id: string, fn: () => T | PromiseLike<T>): Promise<T>;
}

export interface WaveOptions {
  signal?: AbortSignal | undefined;
  timeout?: number | undefined;
}

export interface WaveRunner<M extends 'latest' | 'drop' = 'latest' | 'drop'> {
  readonly isRunning: boolean;
  run<T>(
    fn: (scope: WaveScope) => T | PromiseLike<T>,
    options?: WaveOptions,
  ): Promise<M extends 'drop' ? DropWaveOutcome<T> : WaveOutcome<T>>;
  abort(reason?: unknown): void;
  subscribe(listener: (isRunning: boolean) => void): () => void;
}
```

---

## 실전 레시피

### 1. 중복 제출·결제 연타 차단 (`drop`)

첫 호출이 끝나기 전 같은 틱에 들어온 후속 호출까지 즉시 `{ status: 'dropped' }`로 차단합니다.

```ts
import { createWaveRunner } from 'async-wave';

const payRunner = createWaveRunner({ mode: 'drop', timeout: 10_000 });

export async function submitPayment(orderId: string) {
  const outcome = await payRunner.run(async (scope) => {
    const res = await fetch('/api/pay', {
      method: 'POST',
      body: JSON.stringify({ orderId }),
      signal: scope.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<Receipt>;
  });
  // 중복 호출 시 같은 틱에 즉시 { status: 'dropped' } 반환

  if (outcome.status === 'dropped' || outcome.status === 'aborted') return;
  if (outcome.status === 'ok') navigateToReceipt(outcome.data);
  else showError(outcome.error);
}
```

### 2. React 19 / Next.js App Router (`useWaveRunner`)

`async-wave/react`는 App Router와 React 19 환경에 맞춰 아래 동작을 기본 제공합니다.

- **바로 import**: 번들 최상단에 `'use client';`를 포함하며 코어 타입도 함께 export합니다.
- **배칭 일관성**: `isRunning`을 내부 `useState`로 관리해 호출부의 `setItems` 등과 같은 React Lane에서 함께 갱신합니다(tearing 없음, SSR 기본값 `false`, `startTransition` 호환).
- **안전한 언마운트**: 언마운트 시 진행 중인 작업을 자동 중단합니다. StrictMode 이중 마운트와 부모→자식 이펙트에서도 안정적으로 동작하며 `run`/`abort` 참조는 불변입니다.

```tsx
'use client';

import { useState } from 'react';
import { useWaveRunner } from 'async-wave/react';

export function PayButton({ orderId }: { orderId: string }) {
  const { run, isRunning } = useWaveRunner({ mode: 'drop' });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handlePay = async () => {
    setErrorMsg(null);
    const outcome = await run(
      async (scope) => {
        const res = await fetch('/api/pay', {
          method: 'POST',
          body: JSON.stringify({ orderId }),
          signal: scope.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Receipt>;
      },
      { timeout: 10_000 },
    );

    if (outcome.status === 'dropped' || outcome.status === 'aborted') return;
    if (outcome.status === 'ok') navigateToReceipt(outcome.data);
    else setErrorMsg(`결제 실패 (${outcome.status})`);
  };

  return (
    <>
      <button disabled={isRunning} onClick={handlePay}>
        {isRunning ? '결제 중...' : '결제하기'}
      </button>
      {errorMsg && <p role="alert">{errorMsg}</p>}
    </>
  );
}
```

### 3. 다단계 실행과 실패 단계 진단 (`asyncWave` + `scope.step`)

HTTP 상태 검사를 `scope.step()` 내부(또는 3줄 헬퍼)에 두면 프로덕션 난독화 뒤에도 `outcome.context.stepId`로 실패 지점을 정확히 특정합니다.

```ts
import { asyncWave } from 'async-wave';

async function fetchOk<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export async function loadUserOrders(userId: string, signal?: AbortSignal) {
  const outcome = await asyncWave(
    async (scope) => {
      const user = await scope.step('fetchUser', () =>
        fetchOk<User>(`/api/users/${userId}`, scope.signal),
      );
      return scope.step('fetchOrders', () =>
        fetchOk<Order[]>(`/api/users/${user.id}/orders`, scope.signal),
      );
    },
    { signal, timeout: 5000 },
  );
  // 실패 시 예: { status: 'error', error: Error('HTTP 500'), context: { stepId: 'fetchOrders' } }

  if (outcome.status === 'ok') return outcome.data;
  if (outcome.status !== 'aborted') {
    reportFailure(outcome.context.stepId, outcome.error);
  }
  return null;
}
```

<details>
<summary>고급 연동 및 심화 노트 (TanStack Query · Toast · 전역 스토어 · 마이크로태스크 경계)</summary>

#### TanStack Query 다단계 브릿지

단발 `queryFn`은 네이티브 `AbortSignal.any([signal, AbortSignal.timeout(5000)])`가 더 간결합니다. 다단계 `stepId` 로깅이 필요할 때만 4줄 브릿지로 reject 예외를 복원하세요.

```ts
import type { WaveOutcome } from 'async-wave';

function unwrapWithLog<T>(outcome: WaveOutcome<T>): T {
  if (outcome.status === 'ok') return outcome.data;
  if (outcome.status !== 'aborted') {
    reportStepFailure(outcome.context.stepId, outcome.error);
  }
  throw outcome.status === 'aborted' ? outcome.reason : outcome.error;
}
```

#### Toast 알림 연동 (`drop` 선가드 포함)

`async-wave`는 reject하지 않으므로 `toast.promise()` 대신 `toast.loading()` + `outcome.status` 분기를 사용합니다. 연타 시 유령 토스트를 막으려면 `saveRunner.isRunning`을 먼저 확인하세요.

```ts
import { createWaveRunner } from 'async-wave';

const saveRunner = createWaveRunner({ mode: 'drop', timeout: 5000 });

export async function handleSave(formData: FormData) {
  if (saveRunner.isRunning) return;
  const toastId = toast.loading('저장 중...');

  const outcome = await saveRunner.run((scope) => saveProfile(formData, scope));
  // DropWaveOutcome<void>: 'ok' | 'aborted' | 'timeout' | 'error' | 'dropped'

  if (outcome.status === 'ok') toast.success('저장 완료', { id: toastId });
  else if (outcome.status === 'aborted' || outcome.status === 'dropped') {
    toast.dismiss(toastId);
  } else {
    toast.error(`저장 실패 (${outcome.context.stepId ?? outcome.status})`, { id: toastId });
  }
}
```

#### 여러 컴포넌트가 공유하는 모듈 러너 (전역 스토어 권장)

컴포넌트 경계를 넘는 공유 러너는 `useSyncExternalStore`와 호출부 로컬 `useState`를 섞기보다, `runner.subscribe`를 Zustand·Jotai·Redux 같은 전역 스토어에 연결해 결과와 로딩 상태를 한곳에서 관리하세요.

```ts
import { createWaveRunner } from 'async-wave';

export const searchRunner = createWaveRunner({ mode: 'latest', timeout: 5000 });

const unsubscribe = searchRunner.subscribe((isRunning) => {
  searchStore.setState({ isSearching: isRunning });
});
```

#### `await run()` 직전 마이크로태스크 경계

브라우저 클릭·입력 같은 일반 매크로태스크 이벤트는 `finally`와 `await run()` 재개 사이에 끼어들지 못합니다. `Promise.resolve().then(() => reset())`처럼 같은 마이크로태스크 턴에서 리셋하거나 `subscribe(false)` 리스너 내부에서 즉시 재진입하는 특수 흐름만 로컬 세대 카운터(`generationRef`)로 가드하세요.

</details>

---

## 언제 쓰고 언제 네이티브에 맡길지

| 상황 | 권장 선택 | 이유 |
| --- | --- | --- |
| 단발 `fetch` + 타임아웃 1개 | **네이티브 `AbortSignal.any` + `AbortSignal.timeout`** | 3줄로 충분하며 래퍼 실익이 없습니다. |
| 검색 `latest` · 결제 `drop` 연타 차단 | **`createWaveRunner` / `useWaveRunner`** | 이전 요청 중단, 동기 잠금, 깜빡임 없는 `isRunning`을 통합 제어합니다. |
| 취소·타임아웃·오류 원인 분리 | **`asyncWave` / `createWaveRunner`** | `AbortError` 문자열 분기 없이 판별 유니온으로 처리합니다. |
| 프로덕션 다단계 실패 지점 진단 | **`scope.step(id, () => ...)`** | 난독화 뒤에도 `stepId`가 유지되고 원본 에러 `instanceof`가 보존됩니다. |
| 캐싱 · 재시도 · 백그라운드 재조회 | **TanStack Query · `ky` · `p-retry`** | `async-wave`의 범위 밖입니다(비목표). |

---

## 핵심 동작 원리

### 1. 합성 `scope.signal`과 원인 분리

실행마다 내부 `AbortController`를 새로 생성해 `scope.signal`로 전달합니다. 아래 4가지 상황 중 하나가 발생하면 `scope.signal`을 즉시 중단해 연결된 `fetch` 소켓까지 정리합니다.

- 외부 `options.signal` 취소 → `status: 'aborted'`
- `runner.abort()` 호출 또는 `latest` 모드 새 실행 교체 → `status: 'aborted'`
- `options.timeout` 만료 → `status: 'timeout'`
- 콜백 내부 미처리 예외 → `Promise.all` 형제 I/O 정리를 위해 `scope.signal`을 중단하되 결과는 `status: 'error'` 유지

반면 **정상 완료(`status: 'ok'`)에서는 `scope.signal`을 중단하지 않으므로** 반환된 `Response` 스트림을 호출부에서 안전하게 소비할 수 있습니다. cross-realm `AbortSignal`(`node:vm`, `iframe`)과 커스텀 `PromiseLike`도 지원합니다.

### 2. 난독화에 안전한 `scope.step(id, () => ...)`

- **0인자 콜백**: `scope.step('id', () => ...)`는 인자를 받지 않으므로 바깥 클로저의 `scope.signal`을 직접 읽습니다.
- **원본 에러 보존**: 객체·함수 에러는 `WeakMap`에 `stepId`만 태깅한 뒤 수정·래핑 없이 그대로 던집니다. `instanceof`, `err.code`, `Object.freeze()` 객체가 깨지지 않습니다.
- **오진단 차단**: 문자열·숫자 같은 원시값 `throw`, `step()` 바깥의 예외, 병렬 `Promise.all`이나 중첩 `step()` 도중 전역 취소는 임의 단계를 추정하지 않고 빈 `context: {}`를 반환합니다.

### 3. 러너 상태 전환과 4단계 Pre-flight 계약

```text
  idle ── run() ──▶ busy ── (latest) 새 run() 커밋 ──▶ busy (이전 run 취소, 깜빡임 없음)
   ▲                 │
   └── abort/timeout/완료 (마지막 활성 실행 종료) ──┘
```

- **`latest`**: 새 실행을 먼저 커밋한 뒤 이전 컨트롤러를 중단합니다. 요청이 겹쳐도 `isRunning`이 깜빡이지 않으며, 뒤늦게 완료된 이전 요청이 새 실행의 잠금을 풀지 못합니다.
- **`drop`**: 첫 실행 시 같은 틱에 동기 잠금을 걸고, 진행 중 들어온 호출은 즉시 `{ status: 'dropped' }`를 반환합니다.
- **동기 전환과 구독 격리**: `subscribe()`는 첫 `await` 전에 `true`를 동기 통지하므로 디바운스 종료 직후 `run()`을 이어 붙여도 로딩이 깜빡이지 않습니다. `runner.abort()`, 외부 `signal` 취소, `timeout` 시 잠금이 동기 해제되며 구독자 예외는 다른 구독자에게 전파되지 않습니다.
- **4단계 Pre-flight 무부작용 계약**: `runner.run(fn, options)`는 실행 상태를 바꾸기 전 아래 순서로 검사해 실패 시 기존 실행을 건드리지 않습니다.
  1. **인자 검증**: `fn`이 함수가 아니거나, `options`가 plain 객체가 아니거나(`AbortSignal`을 두 번째 인자로 직접 넘긴 실수 포함), `signal`이 유효하지 않거나(`AbortController` 자체를 넘긴 실수 포함), `timeout`이 `(0, 2_147_483_647]` 범위를 벗어나면 `{ status: 'error', error: TypeError | RangeError, context: {} }`를 반환합니다.
  2. **사전 중단 `signal` 확인**: `options.signal.aborted === true`이면 `{ status: 'aborted', reason, context: {} }`를 반환합니다.
  3. **`drop` 잠금 검사**: 이미 실행 중이면 `{ status: 'dropped' }`를 반환합니다.
  4. **활성 실행 커밋**: `latest` 모드라면 새 실행을 커밋한 뒤 이전 컨트롤러를 중단합니다. (`createWaveRunner`·`useWaveRunner` 생성 시점의 잘못된 옵션은 동기 예외를 던집니다.)

---

## v2 → v3 마이그레이션

- **필수 런타임**: `Node.js >= 22`, UMD 번들 제거(ESM·CJS만 배포).
- **실행 시그니처**: `asyncWave([a, fn1, fn2], opts)` → `asyncWave(async (scope) => { ... }, opts)`.
- **동시성·로딩 훅**: `onBefore`/`onSettled` + 수동 `controllerRef` → `createWaveRunner({ mode })` + `subscribe()` 또는 `useWaveRunner({ mode })`.
- **예외·결과 처리**: `onSuccess`/`onError`/`onAbort` → 비예외 `outcome.status` 분기.
- **단계 진단**: `Function.name` 기반 `stepName`/`stepIndex` → 명시적 `scope.step('id', () => ...)` + `outcome.context.stepId`.

<details>
<summary>v2 → v3 Before / After 코드 비교</summary>

```ts
// v2 (제거됨)
import { asyncWave } from 'async-wave';

await asyncWave([id, fetchUser, parseProfile], {
  signal: controller.signal,
  timeout: 5000,
  onBefore: () => setLoading(true),
  onSuccess: (profile) => renderUser(profile),
  onError: (err, { stepName }) => reportError(stepName, err),
  onSettled: () => setLoading(false),
});
```

```ts
// v3
import { createWaveRunner } from 'async-wave';

const runner = createWaveRunner({ mode: 'latest', timeout: 5000 });
runner.subscribe((isRunning) => setLoading(isRunning));

const outcome = await runner.run(async (scope) => {
  const user = await scope.step('fetchUser', () => fetchUser(id, scope.signal));
  return scope.step('parseProfile', () => parseProfile(user));
});
// { status: 'ok', data: Profile } | { status: 'timeout' | 'error', error, context: { stepId } }

if (outcome.status === 'ok') renderUser(outcome.data);
else if (outcome.status !== 'aborted') reportError(outcome.context.stepId, outcome.error);
```

</details>

<details>
<summary>AI 코딩 에이전트 연동 (Agent Skill · llms.txt · Context7)</summary>

- **Agent Skill**: npm 패키지에 `node_modules/async-wave/skills/async-wave/SKILL.md`가 함께 배포됩니다. 사용 중인 에이전트 규칙에 따라 `.agents/skills/async-wave/` 또는 `.claude/skills/async-wave/`로 연결해 활성화할 수 있습니다.
- **llms.txt**: `https://raw.githubusercontent.com/jeongbaebang/async-wave/main/llms.txt`
- **Context7**: `jeongbaebang/async-wave` 라이브러리로 v3 문서와 가드레일 규칙을 조회할 수 있습니다.

</details>

## 라이선스

[MIT](./LICENSE)
