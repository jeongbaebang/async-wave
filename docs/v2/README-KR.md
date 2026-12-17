> **레거시 문서 안내 (v2.1.1)**
> `async-wave` v2.x(`tasks[]` 튜플 파이프라인 API) 기준 아카이브 문서입니다. 최신 버전은 [v3.0 README](../../README-KR.md)를 참고하세요.

<div align="center">
  <img src="../../assets/async-wave.png" alt="async-wave logo" width="160" height="160" style="border-radius: 32px;" />
  <h1>async-wave (v2.1)</h1>
  <p>초기값과 콜백 배열을 하나의 네이티브 <code>Promise</code> 파이프라인으로 순서대로 실행하고, 동기 진입 <code>onBefore</code>와 <code>onSuccess</code>, <code>onError</code>, <code>onAbort</code>, <code>onSettled</code> 훅, <code>AbortSignal</code> 취소, 타임아웃을 함께 다루는 유틸리티입니다.</p>

  <p>
    <a href="https://www.npmjs.com/package/async-wave"><img src="https://img.shields.io/npm/v/async-wave.svg" alt="npm version" /></a>
    <img src="https://img.shields.io/badge/gzip-~1.6_kB-blue.svg" alt="gzip size ~1.6 kB" />
    <img src="https://img.shields.io/badge/dependencies-0-brightgreen.svg" alt="zero dependencies" />
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-lightgrey.svg" alt="MIT license" /></a>
  </p>

  <p>
    <a href="./README.md">🇺🇸 English</a> ·
    <a href="../../README-KR.md">📘 최신 v3 문서</a> ·
    <a href="../v1/README.md">📜 v1.x 레거시 문서</a>
  </p>
</div>

## Install

`Node.js >= 18` 환경에서 동작합니다.

```bash
pnpm add async-wave
# 또는 npm install async-wave
# 또는 yarn add async-wave
```

<details>
<summary>브라우저 CDN (&lt;script&gt; UMD 번들)</summary>

```html
<script src="https://unpkg.com/async-wave@2/dist/index.umd.js"></script>
<script>
  asyncWave([10, (n) => n + 20]).then(console.log);
  //=> 30
</script>
```

</details>

## Quick Start

가장 단순한 선형 파이프라인부터 시작할 수 있습니다.

```ts
import { asyncWave } from 'async-wave';

const profile = await asyncWave([userId, fetchUser, formatProfile]);
```

생명주기 훅과 취소, 타임아웃까지 붙이면 다음 형태가 됩니다.

```ts
import { asyncWave } from 'async-wave';

const controller = new AbortController();

const profile = await asyncWave([userId, fetchUser, formatProfile], {
  signal: controller.signal,
  timeout: 5000,
  onBefore: () => setLoading(true),
  onSuccess: (data) => console.log('Loaded:', data),
  onError: (error, { phase, stepIndex, stepName }) => {
    reportError({ phase, stepIndex, stepName, error });
    throw error; // 실패를 유지하려면 다시 던짐 (값을 반환하면 그 값으로 복구)
  },
  onAbort: () => {}, // signal 취소를 undefined로 흡수해 onError로 넘기지 않음
  onSettled: (_data, error) => {
    if (error) controller.abort();
    setLoading(false);
  },
});
```

## Why `async-wave`?

- **Zero-dependency**: 외부 런타임 의존성이 없으며 UMD gzip 크기가 `~1.6 kB` 수준입니다.
- **범용 모듈 출력**: ESM, CJS, UMD 번들과 `.d.mts`/`.d.cts` 타입 선언을 `ES2020` 타겟으로 배포합니다.
- **단계별 자동 타입 추론**: 앞 콜백의 반환 타입을 다음 콜백 매개변수로 10단계까지 자동 연결합니다. 동적 배열은 제네릭으로 타입을 지정합니다.
- **예측 가능한 생명주기와 취소 분기**: `onBefore` 동기 진입이 UI 이벤트 배칭과 중복 클릭 방어를 살려두고, `onAbort`가 의도적 취소를 분리하며, `onError`에 `{ phase, stepIndex, stepName }` 컨텍스트를 넘깁니다.

## 사용 범위와 Non-Goals

- **잘 맞는 경우**:
  - 로딩, 오류 보고, 대체값 복구, 정리 훅을 공통으로 붙이는 선형 다단계 흐름(`A → B → C`)
  - 의존성 없는 작은 헬퍼 하나로 `AbortSignal` 취소(`onAbort`), 전체 `timeout`, 실패 지점(`stepIndex`/`stepName`) 추적을 함께 쓰고 싶을 때
- **Non-Goals (의도적으로 다루지 않는 영역)**:
  - **복잡한 분기와 교차 참조**: 중간에 `if`/`for` 분기가 많이 들어가거나 앞 단계에서 만든 변수를 뒤에서 여럿 참조한다면 일반 `async/await` + `try/catch/finally`가 더 읽기 쉽습니다.
  - **캐싱, 요청 중복 제거, 자동 재시도**: **TanStack Query**, **ky**, **p-retry** 역할입니다. `mutationFn`이나 `queryFn` 내부에서 단계 연결용으로만 `asyncWave`를 호출하세요.
  - **비동기 경계를 넘는 훅 간 UI 배칭 보장**: `onBefore`만 호출 턴에서 동기로 돌고 `onSuccess`/`onError`/`onAbort`와 `onSettled` 사이에는 마이크로태스크 경계가 있습니다. 중간 상태 노출을 막아야 한다면 앱 코드에서 관련 상태를 한 번에 커밋하세요.
  - **소켓·전송 계층 직접 제어**: `signal`과 `timeout`은 파이프라인 흐름만 멈춥니다. 열린 HTTP 요청까지 끊으려면 `fetch()`에도 `signal`을 넘겨야 합니다.

## 실행 모델과 분기 규칙

`asyncWave`는 두 구간으로 나뉩니다. UI 트리거와 맞물려야 하는 준비 작업과 `onBefore()` 본문은 호출 턴에서 동기로 돌리고, 파이프라인 본문과 후속 훅은 마이크로태스크 이후 비동기로 넘깁니다(동기·비동기 혼용으로 호출 순서를 어지럽히지 않음).

```text
asyncWave(tasks, options)
  ├─ 동기 구간 (호출 턴): 인자·timeout 검증 → signal.aborted 확인 → 타이머/리스너 등록 → onBefore() 실행
  └─ 비동기 구간 (microtask+): await onBefore → tasks[0] → tasks[1..n] → onSuccess ─┐
                                              └─ 예외 / timeout / abort ───────────┼→ onSettled → Promise 확정
```

예외와 취소는 `error.name === 'AbortError'` 문자열 비교가 아니라 **중단 원인**으로 갈립니다.

| 발생 원인 | `onAbort` 지정 시 | `onAbort` 생략 시 (v2.0 호환) | `onSettled` 전달 인자 |
| --- | --- | --- | --- |
| `options.signal` 취소 (커스텀 `reason` 포함) | `onAbort(reason, ctx)` 실행 후 `undefined` 반환 *(재던짐 시 거부)* | `onError(reason, ctx)` 폴백 *(없으면 거부)* | `(undefined, reason)` |
| `timeout` 만료 (`TimeoutError`) | `onError(err, ctx)` 실행 *(`onAbort` 미호출)* | `onError(err, ctx)` *(없으면 거부)* | `(undefined, timeoutError)` |
| 단계 또는 훅 내부 예외 | `onError(err, ctx)` 실행 | `onError(err, ctx)` *(없으면 거부)* | `(undefined, originalError)` |

> **참고**: `AbortSignal.timeout(ms)`를 `options.signal`로 넘기면 `signal.reason.name`이 `'TimeoutError'`라도 `options.signal` 경로를 타므로 `onAbort`가 호출됩니다. 타임아웃을 `onError`로 보내려면 `options.timeout`을 쓰세요.

## 실전 레시피

### 1. 다단계 파일 업로드: 추적 변수 없이 실패 지점 기록 (Before / After)

`try/catch` 블록에서 어느 단계가 실패했는지 남기려면 매 `await` 직전에 `let step` 변수를 바꿔야 합니다. `asyncWave`는 실패한 단계의 `stepIndex`와 `stepName`을 자동으로 모아 `onError`에 넘깁니다.

```ts
// Before: 단계 추적 변수와 로딩 해제가 한 블록에 섞임
let step = 'validate';
setUploading(true);
try {
  const valid = validateImage(file);
  step = 'compress';
  const compressed = await compressImage(valid);
  step = 'upload';
  const url = await uploadToS3(compressed);
  step = 'save';
  const profile = await updateProfileAvatar(url);
  toast.success('프로필 사진을 변경했습니다.');
  return profile;
} catch (error) {
  toast.error(
    error instanceof Error ? error.message : '요청을 처리하지 못했습니다.',
  );
  reportError({ step, error });
  throw error;
} finally {
  setUploading(false);
}
```

```ts
// After: 단계 배열과 UI·로깅 훅 분리
import { asyncWave } from 'async-wave';

const profile = await asyncWave(
  [file, validateImage, compressImage, uploadToS3, updateProfileAvatar],
  {
    onBefore: () => setUploading(true),
    onSuccess: () => toast.success('프로필 사진을 변경했습니다.'),
    onError: (error, { phase, stepIndex, stepName }) => {
      toast.error(
        error instanceof Error
          ? error.message
          : '요청을 처리하지 못했습니다.',
      );
      reportError({ phase, stepIndex, stepName, error });
      throw error;
    },
    onSettled: () => setUploading(false),
  },
);
```

### 2. React 검색 · 탭 전환: 이전 요청 덮어쓰기 차단 (`signal` · `onAbort` · `timeout`)

검색어를 빠르게 입력하거나 탭을 바꿀 때는 새 요청을 시작하기 전에 직전 `AbortController`를 중단합니다. `onBefore`가 동기로 진입해 React 이벤트 배칭과 맞물리고, 밀려난 이전 실행은 `onAbort`가 흡수하므로 `AbortError` 문자열 분기나 `onSuccess`/`onError` 중복 가드를 쓸 필요가 없습니다.

```tsx
import { useEffect, useRef, useState } from 'react';
import { asyncWave } from 'async-wave';

function UserSearch() {
  const [items, setItems] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  function handleSearch(query: string) {
    controllerRef.current?.abort();
    if (!query) {
      controllerRef.current = null;
      setItems([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    controllerRef.current = controller;

    void asyncWave(
      [
        () => fetch(`/api/users?q=${encodeURIComponent(query)}`, { signal: controller.signal }),
        (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json() as Promise<User[]>;
        },
        (users) => users.filter((user) => user.active),
      ],
      {
        signal: controller.signal,
        timeout: 5000,
        onBefore: () => setLoading(true),
        onSuccess: (activeUsers) => setItems(activeUsers),
        onError: (error, { phase, stepIndex, stepName }) => {
          reportError({ phase, stepIndex, stepName, error });
          setItems([]);
        },
        onAbort: () => {},
        onSettled: (_data, error) => {
          if (error) controller.abort();
          if (controllerRef.current !== controller) return;
          controllerRef.current = null;
          setLoading(false);
        },
      },
    );
  }

  return <SearchUI loading={loading} items={items} onChange={handleSearch} />;
}
```

> **배칭과 조기 차단 참고**:
> - React 19 일반 `useState`(`DefaultLane`)는 동기 `onSuccess`/`onError`와 `onSettled`를 한 매크로태스크 렌더로 합칩니다. 반대로 Zustand(`useSyncExternalStore`) 같은 동기 외부 스토어나 Vue `watch`, `flushSync`, `async` `onSuccess`를 쓸 때는 각 갱신이 따로 잡히므로 `items`와 `loading` 같은 연관 상태를 한 번에 커밋하세요.
> - 첫 요청을 `() => fetch(...)`처럼 함수로 감싸두면 같은 동기 틱에서 바로 `abort()`가 불렸을 때 네트워크 요청 자체를 열지 않습니다.

### 3. TanStack Query: `useMutation` · `useQuery`와 역할 나누기

`useMutation` 자체가 대기 상태와 캐시 무효화, 토스트 알림을 관리합니다. `mutationFn` 안에서는 단계 연결, `timeout`, 실패 단계 추적만 `asyncWave`에 맡기고 에러를 다시 던져 `useMutation` 후처리가 이어지게 합니다.

```ts
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { asyncWave } from 'async-wave';

function useUpdateAvatarMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (file: File) =>
      asyncWave(
        [file, validateImage, compressImage, uploadToS3, updateProfileAvatar],
        {
          timeout: 15_000,
          onError: (error, { phase, stepIndex, stepName }) => {
            reportError({ phase, stepIndex, stepName, error });
            throw error; // useMutation.onError로 원본 에러 전달
          },
        },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      toast.success('프로필 사진을 변경했습니다.');
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : '업로드에 실패했습니다.',
      );
    },
  });
}
```

`useQuery`의 `queryFn` 안에서 쓸 때는 TanStack Query가 넘겨주는 `signal`을 그대로 연결하고 **`onAbort`는 생략하거나 내부에서 `throw reason`을 호출**하세요.

```ts
useQuery({
  queryKey: ['users', query],
  queryFn: ({ signal }) =>
    asyncWave(
      [() => fetch(`/api/users?q=${encodeURIComponent(query)}`, { signal }), parseJson],
      { signal }, // 외부 signal 취소 시 undefined로 흡수하지 않도록 onAbort 생략
    ),
});
```

`queryFn` 안에서 `onAbort: () => {}`를 쓰면 외부 `signal`로 중단됐을 때 `undefined`로 이행해 TanStack Query v5의 `data is undefined` 오류를 유발합니다.

### 4. 원격 설정 · 피처 플래그: 타임아웃 기본값 복구

보조 API 응답이 늦거나 실패해도 화면 렌더링을 멈추면 안 될 때는 `timeout`과 `onError` 기본값 반환을 함께 씁니다. `onError`에서 대체값을 반환하면 TypeScript 반환 타입도 유니온으로 자동 추론됩니다.

```ts
import { asyncWave } from 'async-wave';

const DEFAULT_CONFIG = { theme: 'light', featureFlag: false } as const;

const parseConfig = (res: Response) => {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<{ theme: string; featureFlag: boolean }>;
};

const config = await asyncWave(
  [() => fetch('/api/remote-config'), parseConfig],
  {
    timeout: 3000,
    onError: (error, { stepName }) => {
      console.warn(`설정 조회 실패(${stepName ?? 'unknown'}), 기본값 적용`, error);
      return DEFAULT_CONFIG;
    },
  },
);
// 추론 타입: { theme: string; featureFlag: boolean } | typeof DEFAULT_CONFIG
```

## API Reference

```ts
asyncWave(tasks, options?)
```

### `tasks`

초기값(또는 시작 함수)과 후속 콜백 배열입니다. 전달한 원본 배열은 건드리지 않습니다.

- **`tasks[0]`**: 일반 값, `Promise`, thenable, 동기 함수, `async` 함수 중 하나를 넘깁니다. 함수면 호출해 결과를 기다립니다.
- **`tasks[1..]`**: 함수만 허용합니다. 함수가 아닌 값을 넣으면 `TypeError`로 거부합니다.
- **빈 배열 (`[]`)**: `undefined`로 이행하며 `onBefore`, `onSuccess(undefined)`, `onSettled(undefined, undefined)`를 순서대로 실행합니다.
- **동적 배열 / 11단계 이상**: 튜플 오버로드는 10단계까지 자동 추론합니다. 그 이상이나 동적 배열(`unknown[]`)은 `asyncWave<ResultType>(tasks)`처럼 반환 타입을 직접 지정합니다.

### `options` (선택)

| 옵션 | 시그니처 | 동작 |
| --- | --- | --- |
| `onBefore` | `() => void \| Promise<void>` | 호출 즉시 동기로 실행합니다. Promise나 thenable을 반환하면 `tasks[0]`이 완료까지 대기합니다. 실패 시 본 체인과 `onSuccess`를 건너뜁니다. |
| `onSuccess` | `(result: T) => void \| Promise<void>` | 파이프라인이 성공하면 실행합니다(호출 직전 취소 상태면 건너뜁니다). 부수 효과 훅이므로 반환값은 최종 결과에 영향을 주지 않습니다. |
| `onError` | `(error: unknown, context: AsyncWaveErrorContext) => E \| Promise<E>` | `signal` 취소 외의 에러(`TimeoutError` 포함)와 실패 위치를 받습니다. 값(`void`·`undefined` 포함)을 반환하면 그 값으로 복구하고, 실패를 유지하려면 `throw error`로 다시 던져야 합니다. |
| `onAbort` | `(reason: unknown, context: AsyncWaveErrorContext) => void \| Promise<void>` | `signal`로 취소되었을 때만 `onError` 대신 실행합니다(`timeout`에는 미호출). 정상 종료하면 `undefined`로 흡수해 반환 타입에 `\| undefined`를 더합니다. 실패로 남기려면 `throw reason`을 던집니다. 생략 시 `onError`로 폴백합니다. |
| `onSettled` | `(data: T \| undefined, error: unknown) => void \| Promise<void>` | 성공·복구·취소·실패와 무관하게 마지막에 1회 실행합니다. 성공이면 `(data, undefined)`를, 그 외에는 `(undefined, 원본 에러/사유)`를 받습니다. 비동기 완료까지 기다리고 반환값은 무시하며, 내부에서 예외를 던지면 최종 Promise가 그 에러로 거부됩니다. |
| `signal` | `AbortSignal` | 이미 취소됐거나 실행 도중 `abort()`가 호출되면 파이프라인을 즉시 중단합니다. `signal.reason`을 우선 쓰며 비어 있으면 `name`이 `'AbortError'`인 `Error`로 처리합니다. |
| `timeout` | `number` | `onBefore` 대기를 포함한 전체 실행 제한 시간(ms)입니다. 양의 유한수가 아니면 `RangeError`로 거부하고, 시간 초과 시 `name`이 `'TimeoutError'`인 `Error`를 `onError`로 넘깁니다. |

### 취소와 소켓 정리 범위

`asyncWave`의 `signal`과 `timeout`은 **파이프라인 흐름**만 멈춥니다. 이미 보낸 `fetch` 네트워크 연결까지 끊으려면 `fetch`에도 `signal`을 넘겨야 합니다. (`Number.parseInt` 같은 기존 1인자 함수를 보호하려고 콜백 두 번째 인자에 `signal`을 끼워 넣지 않습니다.)

| 목적 | 전달 방식 |
| --- | --- |
| 파이프라인 흐름만 중단 | `asyncWave` 옵션에만 `signal` 또는 `timeout` 전달 |
| 타임아웃 시 `fetch` 연결까지 중단 | `fetch`에 `AbortSignal.timeout(ms)` + `asyncWave`에 `timeout` 전달 |
| 수동 취소와 타임아웃 모두 소켓까지 중단 | `AbortController` `signal`을 양쪽에 공유하고 `onSettled`에서 `if (error) controller.abort()` 호출 |

> **팁 (Node 20+ · 최신 브라우저)**: `fetch()`에는 `AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])`를 넘기고, `asyncWave`에는 `signal: controller.signal`과 `timeout: 5000`을 따로 넘기세요. 수동 취소는 `onAbort`로, 타임아웃은 `onError`로 깔끔하게 갈리면서도 두 경우 모두 `onSettled`의 `controller.abort()` 없이 `fetch`가 스스로 종료합니다.

### `AsyncWaveErrorContext`

```ts
type AsyncWaveErrorPhase = 'before' | 'pipeline' | 'success';

interface AsyncWaveErrorContext {
  phase: AsyncWaveErrorPhase;
  /** `phase`가 `'pipeline'`일 때 실패한 `tasks` 배열 위치 (`0`은 첫 번째 요소) */
  stepIndex?: number;
  /** 실패한 단계가 기명 함수일 때 함수 이름 */
  stepName?: string;
}
```

### 자주 놓치는 5가지

1. **`onError`와 `onAbort`는 기본적으로 거부 상태를 흡수합니다**: 예외를 다시 던지지 않고 그냥 반환하면(`undefined` 포함) 반환 Promise가 이행 상태로 바뀝니다. 로깅만 하고 실패를 전파하려면 `throw`를 남겨야 합니다.
2. **`onBefore` 안에서는 반환 변수 `p`를 직접 참조하지 마세요**: `const p = asyncWave(..., { onBefore: () => ... })`에서 `onBefore`는 대입 전에 동기로 실행되므로 TDZ `ReferenceError`가 납니다. 비동기로 도는 `onSuccess`, `onError`, `onAbort`, `onSettled` 안에서는 `p` 참조가 안전합니다.
3. **`onSettled` 정리는 멱등하게 작성하세요**: 이미 `aborted`된 `signal`이나 잘못된 `timeout` 입력에서는 `onBefore`를 건너뛰지만 `onSettled`는 한 번 실행합니다. 카운터 차감 대신 `setLoading(false)` 같은 멱등한 정리가 안전합니다.
4. **`onAbort`를 쓸 때는 `options.signal`에 `AbortSignal.timeout()`을 넣지 마세요**: `AbortSignal.timeout(ms)`를 `options.signal`로 넘기면 타임아웃이 `onError` 대신 `onAbort`로 들어갑니다. `AbortSignal.timeout(ms)`는 `fetch()`에만 넘기고 `asyncWave`에는 `options.timeout`을 쓰세요.
5. **TypeScript 훅에서 `void` 외 값을 반환하는 표현식 화살표 함수는 중괄호로 감싸세요**: `onBefore`, `onSuccess`, `onAbort`, `onSettled` 반환 타입이 `void | Promise<void>`이므로 `() => log.push('x')`처럼 `number`나 `boolean`을 돌려주는 한 줄 화살표 함수를 쓰면 `tasks` 인자에 `never` 타입 오류가 납니다. `() => { log.push('x'); }`처럼 블록으로 감싸면 해결됩니다.

## AI 코딩 에이전트 지원

Claude Code, Cursor, Codex 같은 코딩 에이전트가 v2.1 API와 주의사항을 따르도록 전용 문서를 함께 제공합니다.

- **Agent Skill** ([`skills/async-wave/SKILL.md`](../../skills/async-wave/SKILL.md)):
  ```bash
  npx skills add jeongbaebang/async-wave
  ```
- **`llms.txt`**: 설치된 `node_modules/async-wave/llms.txt`나 [GitHub Raw `llms.txt`](https://raw.githubusercontent.com/jeongbaebang/async-wave/main/llms.txt)에서 요약과 핵심 링크를 읽습니다.
- **Context7**: 루트의 [`context7.json`](../../context7.json)에서 `docs/v1/`을 제외해 최신 문서만 색인합니다.

## v2.1 변경 사항과 v1 → v2 마이그레이션

- **`v2.1.0` 주요 변경**:
  - **`onBefore` 동기 진입**: 호출 턴에서 `onBefore`가 동기로 시작해 React 이벤트 배칭과 같은 틱 중복 실행 방어가 `onBefore` 안에서 바로 동작합니다. `tasks[0]`과 후속 훅은 기존처럼 비동기로 이어집니다.
  - **`onAbort` 훅 추가**: `signal` 취소만 `onAbort`로 분리하고 정상 종료 시 `undefined`로 흡수합니다(`timeout`은 계속 `onError`로 갑니다). `onAbort`를 생략하면 기존 v2.0처럼 `onError`로 폴백합니다.
  - **`onSuccess` 취소 재검사**: 마지막 단계와 `onSuccess` 사이 마이크로태스크에서 `abort()`가 불려도 `onSuccess`가 실행되지 않도록 막았습니다.

<details>
<summary>v1.x → v2.x 마이그레이션 표 (v1.x 레거시 문서)</summary>

이전 버전 문서는 [v1.x 레거시 문서](../v1/README.md)에 남아 있습니다.

| 항목 | v1.x | v2.x |
| --- | --- | --- |
| **에러 전파** | `PromiseCircularityError`로 강제 래핑 | 원본 에러 보존 (`PromiseCircularityError` 제거), `onError(error, context)` 추가 |
| **`onSuccess` 반환** | `onSuccess` 반환값이 결과를 덮어씀 (`void`면 `undefined`) | 부수 효과 훅으로 동작하며 파이프라인 최종 결과 유지 |
| **`onBefore`** | `async` 함수(`() => Promise<void>`)만 허용 | 동기·비동기 함수 모두 허용 (`v2.1`부터 동기 진입) |
| **`onSettled`** | 인자 없음, 비동기 완료 대기 안 함 | `(data, error)` 전달, 비동기 완료까지 대기 |
| **취소 · 타임아웃** | 미지원 | `signal`, `timeout`, `onAbort` (`v2.1`) 추가 |
| **중간 비함수 요소** | 조용히 무시 | `TypeError`로 거부 |
| **값 복제** | `lodash.clonedeep`으로 매 단계·결과 복제 | 복제 제거 (클래스 인스턴스, `Map`/`Set`, 순환 참조 유지) |
| **런타임 의존성** | `lodash.*` 5개 + `is-promise` | **Zero-dependency** |
| **CDN 경로** | `dist/bundle.js` | `dist/index.umd.js` (전역 함수 `asyncWave`) |

</details>

## License

[MIT](../../LICENSE)
