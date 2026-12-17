> **Legacy Documentation (v2.1.1)**
> This document describes `async-wave` v2.x (`tasks[]` tuple pipeline API). For the latest version, see the [v3.0 README](../../README.md).

<div align="center">
  <img src="../../assets/async-wave.png" alt="async-wave logo" width="160" height="160" style="border-radius: 32px;" />
  <h1>async-wave (v2.1)</h1>
  <p>Run an initial value and sequential callbacks as a single native <code>Promise</code> pipeline with synchronous <code>onBefore</code> entry, <code>onSuccess</code>, <code>onError</code>, <code>onAbort</code>, <code>onSettled</code>, <code>AbortSignal</code>, and timeouts.</p>

  <p>
    <a href="https://www.npmjs.com/package/async-wave"><img src="https://img.shields.io/npm/v/async-wave.svg" alt="npm version" /></a>
    <img src="https://img.shields.io/badge/gzip-~1.6_kB-blue.svg" alt="gzip size ~1.6 kB" />
    <img src="https://img.shields.io/badge/dependencies-0-brightgreen.svg" alt="zero dependencies" />
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-lightgrey.svg" alt="MIT license" /></a>
  </p>

  <p>
    <a href="./README-KR.md">🇰🇷 한국어</a> ·
    <a href="../../README.md">📘 Latest v3 Docs</a> ·
    <a href="../v1/README-US.md">📜 Legacy v1.x Docs</a>
  </p>
</div>

## Install

Requires `Node.js >= 18`.

```bash
pnpm add async-wave
# or npm install async-wave
# or yarn add async-wave
```

<details>
<summary>Browser CDN (&lt;script&gt; UMD bundle)</summary>

```html
<script src="https://unpkg.com/async-wave@2/dist/index.umd.js"></script>
<script>
  asyncWave([10, (n) => n + 20]).then(console.log);
  //=> 30
</script>
```

</details>

## Quick Start

Start with a minimal linear pipeline:

```ts
import { asyncWave } from 'async-wave';

const profile = await asyncWave([userId, fetchUser, formatProfile]);
```

With lifecycle hooks, cancellation, and timeout:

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
    throw error; // re-throw to keep rejected; returning a value recovers with it
  },
  onAbort: () => {}, // absorbs signal cancellation as undefined without hitting onError
  onSettled: (_data, error) => {
    if (error) controller.abort();
    setLoading(false);
  },
});
```

## Why `async-wave`?

- **Zero-dependency**: No runtime dependencies; `~1.6 kB` UMD gzipped.
- **Universal packaging**: Ships ESM, CJS, UMD, and `.d.mts`/`.d.cts` declarations targeting `ES2020`.
- **Automatic step inference**: Infers return-to-parameter types across up to 10 tuple steps (with explicit generic fallback for dynamic arrays).
- **Predictable lifecycle & cancellation**: Synchronous `onBefore` entry preserves UI event batching, `onAbort` separates intentional cancellation from errors, and `onError` provides `{ phase, stepIndex, stepName }`.

## When to Use & Non-Goals

- **Good fit**:
  - Linear multi-step async flows (`A → B → C`) that share loading, telemetry, fallback recovery, or cleanup hooks.
  - Projects that want `AbortSignal` cancellation (`onAbort`), an overall `timeout`, and `{ phase, stepIndex, stepName }` step diagnostics in one zero-dependency helper.
- **Non-Goals** (intentionally out of scope):
  - **Complex branching or multi-variable cross-references**: If steps need `if`/`for` branches or later steps read several earlier values, plain `async/await` with `try/catch/finally` is clearer.
  - **Caching, deduplication, or automatic retries**: Use **TanStack Query**, **ky**, or **p-retry** (or compose `asyncWave` inside `mutationFn` / `queryFn`).
  - **Cross-hook UI batching across async boundaries**: `onBefore` enters synchronously, while `onSuccess`/`onError`/`onAbort` and `onSettled` cross microtask boundaries—commit coupled state fields atomically when intermediate states matter.
  - **Direct socket or transport management**: `signal` and `timeout` stop pipeline flow only; pass an `AbortSignal` directly to `fetch()` to close underlying network sockets.

## Execution Model & Routing

`asyncWave` runs in two stages so UI triggers stay synchronous while downstream execution never resolves synchronously (no Zalgo):

```text
asyncWave(tasks, options)
  ├─ Sync (caller turn): validate tasks/timeout → check signal.aborted → register timeout/signal → onBefore()
  └─ Async (microtask+): await onBefore → tasks[0] → tasks[1..n] → onSuccess  ─┐
                                              └─ throw / timeout / abort ──────┼→ onSettled → settle Promise
```

Errors and cancellations are routed by **cause**, not by checking `error.name === 'AbortError'` strings:

| Cause | `onAbort` provided | `onAbort` omitted (v2.0 compatible) | Passed to `onSettled` |
| --- | --- | --- | --- |
| `options.signal` aborted (any `reason`) | `onAbort(reason, ctx)` → resolves `undefined` *(or rejects if re-thrown)* | Falls back to `onError(reason, ctx)` *(or rejects if omitted)* | `(undefined, reason)` |
| `timeout` expired (`TimeoutError`) | `onError(err, ctx)` *(never `onAbort`)* | `onError(err, ctx)` *(or rejects if omitted)* | `(undefined, timeoutError)` |
| Thrown / rejected error in hook or step | `onError(err, ctx)` | `onError(err, ctx)` *(or rejects if omitted)* | `(undefined, originalError)` |

> **Note**: Passing `AbortSignal.timeout(ms)` via `options.signal` routes to `onAbort` (because it arrives through `options.signal`, even though `signal.reason.name === 'TimeoutError'`), whereas `options.timeout` routes `TimeoutError` to `onError`.

## Recipes

### 1. Multi-Step Upload: Step Diagnostics Without Manual Tracking (Before / After)

To log which step failed inside `try/catch`, you usually mutate a `let step` variable before every `await`. `asyncWave` captures `stepIndex` and `stepName` automatically and separates business steps from UI and telemetry hooks.

```ts
// Before: manual step tracking mixed with loading cleanup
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
  toast.success('Profile photo updated.');
  return profile;
} catch (error) {
  toast.error(
    error instanceof Error ? error.message : 'Request could not be completed.',
  );
  reportError({ step, error });
  throw error;
} finally {
  setUploading(false);
}
```

```ts
// After: pure step array separated from lifecycle hooks
import { asyncWave } from 'async-wave';

const profile = await asyncWave(
  [file, validateImage, compressImage, uploadToS3, updateProfileAvatar],
  {
    onBefore: () => setUploading(true),
    onSuccess: () => toast.success('Profile photo updated.'),
    onError: (error, { phase, stepIndex, stepName }) => {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Request could not be completed.',
      );
      reportError({ phase, stepIndex, stepName, error });
      throw error;
    },
    onSettled: () => setUploading(false),
  },
);
```

### 2. React Search & Tab Switching: Supersede Stale Requests (`signal` · `onAbort` · `timeout`)

When typing quickly or switching tabs, abort the previous `AbortController` before starting the next run. Because `onBefore` runs synchronously, `onAbort` absorbs superseded runs, and `onSuccess` re-checks cancellation right before firing, stale runs cannot overwrite results or emit unhandled rejections.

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

> **Notes on batching & early abort**:
> - React 19 `useState` (`DefaultLane`) coalesces synchronous `onSuccess`/`onError` and `onSettled` updates into one macrotask render, whereas synchronous external stores (e.g., Zustand `useSyncExternalStore`), microtask watchers (e.g., Vue `watch`), `flushSync`, or `async` `onSuccess` hooks observe each update—commit coupled state fields (`items`, `loading`) together in one transition in those environments.
> - Wrapping the request as `() => fetch(...)` prevents opening a socket at all if `controller.abort()` fires in the same synchronous tick.

### 3. TanStack Query: Compose Inside `useMutation` & `useQuery`

`useMutation` already handles pending state, cache invalidation, and UI notifications. Keep `asyncWave` focused on step sequencing, `timeout`, and `{ phase, stepIndex, stepName }` telemetry inside `mutationFn`, then re-throw so `useMutation` handles the rest.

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
            throw error; // forward original error to useMutation.onError
          },
        },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      toast.success('Profile photo updated.');
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Upload failed.');
    },
  });
}
```

When calling `asyncWave` inside `useQuery`'s `queryFn`, forward TanStack Query's `signal` and **omit `onAbort` (or `throw reason` inside it)**:

```ts
useQuery({
  queryKey: ['users', query],
  queryFn: ({ signal }) =>
    asyncWave(
      [() => fetch(`/api/users?q=${encodeURIComponent(query)}`, { signal }), parseJson],
      { signal }, // omit onAbort so external aborts reject instead of resolving undefined
    ),
});
```

Passing `onAbort: () => {}` inside `queryFn` resolves to `undefined` when an external signal aborts, triggering TanStack Query v5's `data is undefined` error.

### 4. Remote Config & Feature Flags: Timeout Fallback Recovery

Combine `timeout` with an `onError` return value when non-critical config fetches must degrade safely instead of failing page initialization. TypeScript adds the fallback type to the returned union automatically.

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
      console.warn(`Config fetch failed (${stepName ?? 'unknown'}), using defaults`, error);
      return DEFAULT_CONFIG;
    },
  },
);
// Inferred type: { theme: string; featureFlag: boolean } | typeof DEFAULT_CONFIG
```

## API Reference

```ts
asyncWave(tasks, options?)
```

### `tasks`

An array of an initial value/task followed by step callbacks. The input array is never mutated.

- **`tasks[0]`**: Any value, `Promise`, thenable, sync function, or `async` function. Functions are invoked and awaited.
- **`tasks[1..]`**: Must be functions. Non-function steps reject with `TypeError`.
- **Empty array (`[]`)**: Resolves to `undefined` while running `onBefore`, `onSuccess(undefined)`, and `onSettled(undefined, undefined)`.
- **Dynamic arrays / >10 steps**: Tuple overloads infer up to 10 steps automatically; pass an explicit generic (`asyncWave<ResultType>(tasks)`) for dynamic or longer arrays.

### `options` (optional)

| Option | Signature | Behavior |
| --- | --- | --- |
| `onBefore` | `() => void \| Promise<void>` | Runs synchronously on call, before `tasks[0]` (and before the microtask yield). If it returns a Promise/thenable, `tasks[0]` waits for it. Failure skips the pipeline and `onSuccess`. |
| `onSuccess` | `(result: T) => void \| Promise<void>` | Runs after the pipeline succeeds (skipped if aborted before invocation). Side-effect hook; its return value does not overwrite the pipeline result. |
| `onError` | `(error: unknown, context: AsyncWaveErrorContext) => E \| Promise<E>` | Receives non-abort errors (including `TimeoutError`) and location context. Returning any value (including `void`/`undefined`) recovers the Promise and widens the return type to `Promise<T \| E>`; `throw error` to keep rejected. |
| `onAbort` | `(reason: unknown, context: AsyncWaveErrorContext) => void \| Promise<void>` | Runs instead of `onError` when `signal` aborts (never on `timeout`). Normal completion absorbs cancellation with `undefined` and widens the return type with `\| undefined`; `throw reason` to keep rejected. When omitted, aborts fall back to `onError`. |
| `onSettled` | `(data: T \| undefined, error: unknown) => void \| Promise<void>` | Runs once after all hooks finish: receives `(data, undefined)` on success, or `(undefined, originalReasonOrError)` on failure, abort, or recovery. Awaited before settling; return value is ignored, and throwing rejects the Promise. |
| `signal` | `AbortSignal` | Immediately stops execution if already aborted or when `abort()` fires mid-flight, using `signal.reason` or an `Error` named `'AbortError'`. |
| `timeout` | `number` | Millisecond time limit for the entire run (including `onBefore`). Rejects with `RangeError` if not a positive finite number, or routes an `Error` with `name === 'TimeoutError'` to `onError`. |

### Cancellation & Socket Cleanup Scope

`asyncWave`'s `signal` and `timeout` cancel **pipeline control flow**. To close an in-flight `fetch` socket as well, pass a `signal` directly to `fetch` (step callbacks only receive the previous step's return value so 1-argument functions like `Number.parseInt` stay safe).

| Goal | What to pass |
| --- | --- |
| Stop the pipeline only | Pass `signal` or `timeout` to `asyncWave` options |
| Abort `fetch` on timeout too | Pass `AbortSignal.timeout(ms)` to `fetch` and `timeout` to `asyncWave` |
| Abort both on manual `abort()` or `timeout` | Share one `AbortController` `signal` with both and call `if (error) controller.abort()` in `onSettled` |

> **Tip (Node 20+ · modern browsers)**: Pass `AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])` to `fetch()`, while passing `signal: controller.signal` and `timeout: 5000` separately to `asyncWave`. Manual `controller.abort()` routes to `onAbort`, timeouts route to `onError`, and `fetch` closes automatically in both cases without calling `controller.abort()` in `onSettled`.

### `AsyncWaveErrorContext`

```ts
type AsyncWaveErrorPhase = 'before' | 'pipeline' | 'success';

interface AsyncWaveErrorContext {
  phase: AsyncWaveErrorPhase;
  /** Index in `tasks` when `phase` is `'pipeline'` (`0` is the first element). */
  stepIndex?: number;
  /** Function name when the failing pipeline step is a named function. */
  stepName?: string;
}
```

### Common Pitfalls

1. **`onError` and `onAbort` absorb rejections by default**: Returning normally (even `undefined`) from `onError` or `onAbort` resolves the Promise instead of rejecting. Re-throw inside the hook when you only want logging or side effects.
2. **Do not reference `const p = asyncWave(...)` inside `onBefore`**: Because `onBefore` enters synchronously, the returned binding `p` is still in the temporal dead zone (TDZ). Referencing `p` inside `onSuccess`, `onError`, `onAbort`, and `onSettled` works normally because those run asynchronously.
3. **Keep `onSettled` cleanup idempotent**: `onSettled` runs once per call even when `onBefore` is skipped (such as a pre-aborted `signal` or invalid `timeout`). Write `setLoading(false)` rather than decrementing a counter assuming `onBefore` always ran.
4. **Separate `AbortSignal.timeout` from `options.signal` when using `onAbort`**: Passing `AbortSignal.timeout(ms)` directly as `options.signal` routes timeouts to `onAbort` instead of `onError`. Keep `AbortSignal.timeout(ms)` on `fetch()` and use `options.timeout` on `asyncWave`.
5. **Use block bodies `{ ... }` for side-effect helpers returning non-`void` values**: Because `onBefore`, `onSuccess`, `onAbort`, and `onSettled` return `void | Promise<void>`, concise arrow functions like `() => log.push('x')` (which return `number` or `boolean`) fail TypeScript overload matching with a `never` error on `tasks`. Wrap them in braces (`() => { log.push('x'); }`).

## AI Coding Agents

`async-wave` ships dedicated references so coding agents (Claude Code, Cursor, Codex, etc.) use the current `v2.1` API instead of legacy v1 patterns:

- **Agent Skill** ([`skills/async-wave/SKILL.md`](../../skills/async-wave/SKILL.md)):
  ```bash
  npx skills add jeongbaebang/async-wave
  ```
- **`llms.txt`**: Concise v2.1 summary and doc index at `node_modules/async-wave/llms.txt` or [GitHub Raw](https://raw.githubusercontent.com/jeongbaebang/async-wave/main/llms.txt).
- **Context7**: Configured via [`context7.json`](../../context7.json) to exclude `docs/v1/`.

## What's New in v2.1 & Migrating from v1

- **New in `v2.1.0`**:
  - **`onBefore` synchronous entry**: Runs in the caller's synchronous turn so React event batching and same-tick re-entrancy guards work directly inside `onBefore`, while `tasks[0]` and error/abort/settled hooks still execute asynchronously.
  - **`onAbort` hook**: Separates `signal` cancellations (with any custom `abort(reason)`) from `timeout` and runtime errors (`onError`), absorbing normal returns as `undefined`. Omitting `onAbort` preserves v2.0 `onError` fallback behavior.
  - **`onSuccess` cancellation guard**: Re-checks cancellation right before invoking `onSuccess` so late aborts between the final step and `onSuccess` never trigger `onSuccess`.

<details>
<summary>v1.x → v2.x Migration Table (Legacy v1 Docs)</summary>

See [Legacy v1.x Docs](../v1/README-US.md) for v1 documentation.

| Area | v1.x | v2.x |
| --- | --- | --- |
| **Error propagation** | Wrapped in `PromiseCircularityError` | Original error preserved (`PromiseCircularityError` removed); `onError(error, context)` added |
| **`onSuccess` return** | Overwrote final result (`void` resolved to `undefined`) | Side-effect hook; preserves final pipeline value |
| **`onBefore`** | Required `async` function | Accepts sync and async functions; enters synchronously in `v2.1` |
| **`onSettled`** | No args; did not await async completion | Receives `(data, error)`; awaited before settling |
| **Cancel & timeout** | Not supported | Added `signal`, `timeout`, and `onAbort` (`v2.1`) |
| **Non-function steps** | Silently ignored | Rejects with `TypeError` |
| **Deep cloning** | Ran `lodash.clonedeep` on inputs/results | Removed (preserves class instances, `Map`/`Set`, circular references) |
| **Dependencies** | `lodash.*` (5 packages) + `is-promise` | **Zero-dependency** |
| **CDN path** | `dist/bundle.js` | `dist/index.umd.js` (global `asyncWave`) |

</details>

## License

[MIT](../../LICENSE)
