<div align="center">
  <img src="assets/async-wave.png" alt="async-wave logo" width="160" height="160" style="border-radius: 32px;" />
  <h1>async-wave</h1>
  <p>초기값과 후속 콜백 배열을 하나의 비동기 파이프라인으로 순차 실행하고, 시작·성공·실패·종료 훅과 취소·타임아웃을 옵션으로 제어하는 TypeScript 유틸리티입니다.</p>

  <p>
    <a href="https://www.npmjs.com/package/async-wave"><img src="https://img.shields.io/npm/v/async-wave.svg" alt="npm version" /></a>
    <img src="https://img.shields.io/badge/gzip-~1.3_kB-blue.svg" alt="gzip size ~1.3 kB" />
    <img src="https://img.shields.io/badge/dependencies-0-brightgreen.svg" alt="zero dependencies" />
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-lightgrey.svg" alt="MIT license" /></a>
  </p>

  <p>
    <a href="./README.md">🇺🇸 English</a> ·
    <a href="./docs/v1/README.md">📜 v1.x 레거시 문서</a>
  </p>
</div>

## Quick Start

```ts
import { asyncWave } from 'async-wave';

const profile = await asyncWave([userId, fetchUser, formatProfile], {
  onBefore: () => setLoading(true),
  onSuccess: (data) => console.log('Loaded:', data),
  onError: (error) => {
    showErrorToast(error);
    throw error; // 실패를 유지하려면 다시 던짐 (값을 반환하면 그 값으로 복구)
  },
  onSettled: () => setLoading(false),
});
```

## Why `async-wave`?

- **Zero-dependency**: 외부 런타임 의존성이 없고 압축 시 `~1.3 kB`(UMD gzip) 수준으로 가볍습니다.
- **범용 모듈 출력**: ESM, CJS, UMD 번들과 타입 선언(`.d.mts`, `.d.cts`)을 `ES2020` 타겟으로 함께 배포합니다.
- **자동 타입 추론**: 앞 단계의 반환 타입이 다음 콜백 매개변수로 이어집니다.
- **실무 안전장치 내장**: `AbortSignal` 취소, `timeout` 시간 제한, 실패 지점(`phase`, `stepIndex`, `stepName`)을 기본 제공합니다.

## 언제 쓰면 좋고, 언제 쓰지 않는 게 좋은가

- **쓰기 좋은 경우**:
  - 선형 다단계 비동기 흐름(`A → B → C`)에 로딩·에러·복구·종료 훅을 공통으로 붙이고 싶을 때
  - 의존성 없는 작은 헬퍼 하나로 `AbortSignal` 취소, 전체 `timeout`, `stepIndex`/`stepName` 오류 위치 추적까지 묶어 쓰고 싶을 때
- **쓰지 않는 편이 나은 경우**:
  - 단계 중간에 복잡한 `if`/`for` 분기가 들어가거나 앞 단계에서 만든 여러 변수를 뒤에서 교차 참조할 때 → 기본 `async/await` + `try/catch/finally`가 더 읽기 쉽습니다.
  - 응답 캐싱, 요청 중복 제거, 재시도 정책이 핵심일 때 → **TanStack Query**, **ky**, **p-retry**를 쓰거나 `mutationFn` 내부에서만 `asyncWave`를 조합하는 편이 낫습니다.

## Install

`Node.js >= 18` 이상에서 사용합니다.

```bash
# pnpm
pnpm add async-wave

# npm
npm install async-wave

# yarn
yarn add async-wave
```

브라우저 `<script>` 태그로 바로 불러올 때는 UMD 번들을 사용합니다.

```html
<script src="https://unpkg.com/async-wave@2/dist/index.umd.js"></script>
<script>
  asyncWave([10, (n) => n + 20]).then(console.log);
  //=> 30
</script>
```

## AI 코딩 에이전트 지원

Claude Code, Cursor, Codex 같은 코딩 에이전트가 v2 API와 주의사항을 바로 참조하도록 전용 문서를 함께 제공합니다.

- **Agent Skill** ([`skills/async-wave/SKILL.md`](./skills/async-wave/SKILL.md)): 에이전트에 스킬을 설치하면 v2 사용 기준과 자주 틀리는 동작, v1→v2 변경 사항을 작업 지침으로 불러옵니다.
  ```bash
  npx skills add jeongbaebang/async-wave
  ```
- **`llms.txt`**: 설치된 패키지의 `node_modules/async-wave/llms.txt`나 [GitHub `llms.txt`](https://raw.githubusercontent.com/jeongbaebang/async-wave/main/llms.txt)에서 v2 요약과 핵심 링크를 한 번에 읽습니다.
- **Context7**: 루트의 [`context7.json`](./context7.json)에서 `docs/v1/`을 제외해 두어 Context7 조회 시 v2 문서만 반환합니다.

## 실무 가이드

### 1. 프로필 이미지 업로드: 실패 지점 추적과 로딩 상태 분리 (Before / After)

여러 비동기 단계 중 어디에서 실패했는지 로그로 남기려면 `try/catch` 방식에서는 `let step` 변수를 만들어 매 `await` 직전에 값을 바꿔야 합니다. `asyncWave`는 실패한 단계의 `stepIndex`와 `stepName`을 자동으로 넘기므로 추적 변수가 필요 없고 비즈니스 단계 배열과 UI·로깅 훅을 분리할 수 있습니다.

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
// After: 추적 변수 없이 단계 배열과 생명주기 훅 분리
import { asyncWave } from 'async-wave';

const profile = await asyncWave(
  [file, validateImage, compressImage, uploadToS3, updateProfileAvatar],
  {
    onBefore: () => setUploading(true),
    onSuccess: () => toast.success('프로필 사진을 변경했습니다.'),
    onError: (error, { phase, stepIndex, stepName }) => {
      toast.error(
        error instanceof Error ? error.message : '요청을 처리하지 못했습니다.',
      );
      reportError({ phase, stepIndex, stepName, error });
      throw error;
    },
    onSettled: () => setUploading(false),
  },
);
```

### 2. React: 언마운트·재요청 시 이전 작업 취소 (`signal` · `timeout`)

검색어를 빠르게 입력하거나 컴포넌트가 언마운트될 때 늦게 도착한 이전 응답이 화면을 덮어쓰는 경쟁 상태가 자주 발생합니다. `useEffect` 정리 함수에서 `controller.abort()`를 호출하고 `signal`과 `timeout`을 연결하면 뒤늦은 후속 단계와 상태 갱신을 바로 차단합니다.

```tsx
import { useEffect, useState } from 'react';
import { asyncWave } from 'async-wave';

function UserSearchResult({ query }: { query: string }) {
  const [items, setItems] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();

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
          if (error instanceof Error && error.name === 'AbortError') return;
          reportError({ phase, stepIndex, stepName, error });
        },
        onSettled: () => {
          if (!controller.signal.aborted) setLoading(false);
        },
      },
    );

    return () => controller.abort();
  }, [query]);

  return loading ? <Spinner /> : <UserList items={items} />;
}
```

### 3. TanStack Query: `useMutation`과 역할 분담

`useMutation` 자체가 로딩 상태·캐시 무효화·UI 훅을 이미 갖고 있으므로 그 안에 `asyncWave`의 `onSuccess`나 `onSettled`까지 중복으로 둘 필요는 없습니다. 다단계 파이프라인 구성, `timeout`, 실패 단계(`stepName`) 모니터링만 `asyncWave`에 맡기고 에러를 다시 던지면 `useMutation`의 캐시 무효화와 UI 처리가 그대로 이어집니다.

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
            throw error; // useMutation의 onError로 원본 에러를 그대로 전달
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

### 4. 원격 설정·피처 플래그 조회: 장애 시 기본값 복구 (Fallback)

보조 API가 느리거나 장애를 내도 화면 렌더링이 멈추면 안 될 때 `timeout`과 `onError` 복구 반환을 함께 씁니다. `onError`에서 기본값을 돌려주면 체인이 거부되지 않고 안전하게 이어지며 반환 타입도 유니온으로 자동 추론됩니다.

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

// config 추론 타입: { theme: string; featureFlag: boolean } | typeof DEFAULT_CONFIG
```

## API Reference

```ts
asyncWave(tasks, options?)
```

### `tasks`

실행할 작업 배열입니다. 전달한 원본 배열은 변경하지 않습니다.

- **`tasks[0]` (초기값/시작 함수)**: 일반 값, `Promise`, thenable, 동기 함수, `async` 함수 중 하나를 넘깁니다. 함수면 호출해 결과를 기다립니다.
- **`tasks[1..]` (후속 단계)**: 함수만 허용합니다. 함수가 아닌 값을 넣으면 `TypeError`로 거부합니다.
- **빈 배열 (`[]`)**: `undefined`로 이행하며 `onBefore`, `onSuccess(undefined)`, `onSettled(undefined, undefined)`를 차례로 실행합니다.
- **동적 배열 / 11단계 이상**: 튜플 오버로드는 10단계까지 자동 추론하며, 그 이상이나 동적 배열(`unknown[]`)은 `asyncWave<ResultType>(tasks)`처럼 반환 타입을 직접 지정합니다.

### `options` (선택)

| 옵션 | 타입 | 설명 |
| --- | --- | --- |
| `onBefore` | `() => void \| Promise<void>` | `tasks[0]` 실행 전에 호출합니다. 동기·비동기 모두 가능하며 실패하면 본 체인과 `onSuccess`를 건너뜁니다. |
| `onSuccess` | `(result: T) => void \| Promise<void>` | 체인이 성공하면 최종 결과를 받아 실행합니다. 부수 효과 훅이므로 반환값은 최종 결과에 영향을 주지 않습니다. |
| `onError` | `(error: unknown, context: AsyncWaveErrorContext) => E \| Promise<E>` | 발생한 원본 에러와 실패 위치 컨텍스트를 받습니다. `Promise.prototype.catch`처럼 값(`void`·`undefined` 포함)을 반환하면 그 값으로 복구하며 반환 타입이 `Promise<T \| E>`로 넓어집니다. 로깅만 하고 실패를 유지하려면 `throw error`로 다시 던져야 합니다. |
| `onSettled` | `(data: T \| undefined, error: unknown) => void \| Promise<void>` | 성공·복구·실패와 무관하게 마지막에 1회 실행합니다. 성공하면 `(data, undefined)`를, 실패하거나 `onError`로 복구되면 `(undefined, 원본 에러)`를 받습니다. 비동기 완료까지 기다리고 반환값은 무시하며, 내부에서 예외를 던지면 최종 Promise가 그 에러로 거부됩니다. |
| `signal` | `AbortSignal` | 이미 취소됐거나 실행 도중 `abort()`를 호출하면 파이프라인을 즉시 중단합니다. `signal.reason`이 있으면 그대로, 없으면 `name`이 `'AbortError'`인 `Error`로 거부합니다. 런타임별 `DOMException` 차이를 피하려면 `error instanceof Error && error.name === 'AbortError'`로 분기하세요. |
| `timeout` | `number` | 밀리초 단위 제한 시간입니다. 양의 유한수가 아니면 `RangeError`로 거부합니다. 시간 초과 시 `name`이 `'TimeoutError'`인 `Error`를 던지므로 `instanceof DOMException` 대신 `error.name === 'TimeoutError'`로 분기하세요. |

### 취소와 타임아웃 동작 범위

`asyncWave`의 `signal`과 `timeout`은 **파이프라인 흐름**만 멈춥니다. 이미 보낸 `fetch` 네트워크 연결까지 끊으려면 `fetch`에도 `signal`을 직접 넘겨야 합니다. (`parseInt` 같은 기존 1인자 함수를 보호하기 위해 콜백 두 번째 인자로 자동 주입하지 않습니다.)

| 상황 | 사용 방식 |
| --- | --- |
| 흐름만 멈추면 될 때 | `asyncWave` 옵션에만 `signal` 또는 `timeout` 전달 |
| 타임아웃 시 `fetch` 연결까지 끊을 때 | `fetch`에 `AbortSignal.timeout(ms)` + `asyncWave`에 `timeout` 전달 |
| 수동 취소(`abort()`)로 둘 다 끊을 때 | `AbortController` 1개를 만들어 양쪽에 같은 `signal` 공유 *(타임아웃 병행 시 `onSettled`에서 에러일 때 `controller.abort()` 호출)* |

```ts
// 1) 타임아웃 시 fetch 소켓까지 함께 중단
await asyncWave(
  [() => fetch('/api/report', { signal: AbortSignal.timeout(5000) }), parseJson],
  { timeout: 5000 },
);

// 2) 수동 취소와 타임아웃 모두 fetch 소켓까지 중단
const controller = new AbortController();
await asyncWave(
  [() => fetch('/api/report', { signal: controller.signal }), parseJson],
  {
    signal: controller.signal,
    timeout: 5000,
    onSettled: (_data, error) => {
      if (error) controller.abort();
    },
  },
);
```

> **팁 (Node 20+ · 최신 브라우저)**: `const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])`로 수동 취소와 타임아웃을 하나로 묶어 `fetch`와 `asyncWave`에 같이 넘기면 `onSettled`에서 `controller.abort()`를 따로 호출하지 않아도 됩니다.

### `AsyncWaveErrorContext`

```ts
type AsyncWaveErrorPhase = 'before' | 'pipeline' | 'success';

interface AsyncWaveErrorContext {
  phase: AsyncWaveErrorPhase;
  /** `phase`가 `'pipeline'`일 때 실패한 `tasks` 배열의 위치 (`0`은 첫 번째 요소) */
  stepIndex?: number;
  /** 실패한 단계가 기명 함수일 때 함수 이름 */
  stepName?: string;
}
```

> **참고**: 프로덕션 번들을 minify하면 함수 이름이 짧게 바뀔 수 있습니다. 로그나 모니터링에서 단계를 안정적으로 구분하려면 `stepName`과 함께 `stepIndex`나 소스맵을 활용하세요.

### 반환값과 실행 보장

항상 네이티브 `Promise`를 반환합니다. 모든 단계와 훅이 동기 함수여도 현재 콜스택이 끝난 뒤 비동기로 실행합니다.

- **정상 종료**: 마지막 콜백의 결과 (`onSuccess`와 `onSettled`는 결과를 덮어쓰지 않음)
- **실패 후 `onError`가 값 반환**: `onError`가 반환한 복구 값
- **실패 후 `onError` 생략·재던짐 또는 `onSettled` 예외**: 해당 에러로 거부

## v1 → v2.0 마이그레이션 가이드

이전 버전 문서는 [v1.x 레거시 문서](./docs/v1/README.md)에 남아 있습니다.

| 항목 | v1.x | v2.0.0 |
| --- | --- | --- |
| **에러 전파** | `PromiseCircularityError`로 강제 래핑 | 원본 에러 보존 (`PromiseCircularityError` 제거), `onError(error, context)` 추가 |
| **`onSuccess` 반환** | `onSuccess` 반환값이 결과를 덮어씀 (`void`면 `undefined`) | 부수 효과 훅으로 동작하며 파이프라인 최종 결과 유지 |
| **`onBefore`** | `async` 함수(`() => Promise<void>`)만 허용 | 동기·비동기 함수 모두 허용 |
| **`onSettled`** | 인자 없음, 비동기 완료 대기 안 함 | `(data, error)` 전달, 비동기 완료까지 대기 |
| **취소 · 타임아웃** | 미지원 | `signal?: AbortSignal`, `timeout?: number` 추가 |
| **중간 비함수 요소** | 조용히 무시 | `TypeError`로 거부 |
| **값 복제** | `lodash.clonedeep`으로 매 단계·결과 복제 | 복제 제거 (클래스 인스턴스, `Map`/`Set`, 순환 참조 유지) |
| **런타임 의존성** | `lodash.*` 5개 + `is-promise` | **Zero-dependency** |
| **CDN 경로** | `dist/bundle.js` | `dist/index.umd.js` (전역 함수 `asyncWave`) |

## License

[MIT](./LICENSE)
