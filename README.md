<div align="center">
  <img src="assets/async-wave.png" alt="async-wave logo" width="160" height="160" style="border-radius: 32px;" />
  <h1>async-wave</h1>
  <p>Run an initial value and sequential callbacks as a single <code>Promise</code> pipeline with lifecycle hooks (<code>onBefore</code>, <code>onSuccess</code>, <code>onError</code>, <code>onSettled</code>), cancellation, and timeouts.</p>

  <p>
    <a href="https://www.npmjs.com/package/async-wave"><img src="https://img.shields.io/npm/v/async-wave.svg" alt="npm version" /></a>
    <img src="https://img.shields.io/badge/gzip-~1.3_kB-blue.svg" alt="gzip size ~1.3 kB" />
    <img src="https://img.shields.io/badge/dependencies-0-brightgreen.svg" alt="zero dependencies" />
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-lightgrey.svg" alt="MIT license" /></a>
  </p>

  <p>
    <a href="./README-KR.md">🇰🇷 한국어</a> ·
    <a href="./docs/v1/README-US.md">📜 Legacy v1.x Docs</a>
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
    throw error; // re-throw to keep the Promise rejected (returning a value recovers with it)
  },
  onSettled: () => setLoading(false),
});
```

## Why `async-wave`?

- **Zero-dependency**: No runtime dependencies, keeping the UMD gzip footprint around `~1.3 kB`.
- **Universal packaging**: Ships ESM, CJS, UMD, and `.d.mts`/`.d.cts` types targeting `ES2020`.
- **Step-by-step type inference**: Passes each callback's return type directly into the next step.
- **Production controls built in**: Supports `AbortSignal`, `timeout`, and failure diagnostics (`phase`, `stepIndex`, `stepName`).

## When to Use / When Not to Use

- **Use `async-wave` when**:
  - You have a linear multi-step async flow (`A → B → C`) that shares loading, error, fallback, or cleanup hooks.
  - You want built-in `AbortSignal` cancellation, an overall `timeout`, and `stepIndex`/`stepName` error context in one zero-dependency helper.
- **Do not use `async-wave` when**:
  - Steps need complex `if`/`for` branching or later steps reference multiple earlier intermediate values — plain `async/await` with `try/catch/finally` is clearer.
  - You need caching, request deduplication, or retries — use **TanStack Query**, **ky**, or **p-retry** (or wrap `asyncWave` inside `mutationFn`).

## Install

Requires `Node.js >= 18`.

```bash
# pnpm
pnpm add async-wave

# npm
npm install async-wave

# yarn
yarn add async-wave
```

For browser `<script>` usage via CDN:

```html
<script src="https://unpkg.com/async-wave@2/dist/index.umd.js"></script>
<script>
  asyncWave([10, (n) => n + 20]).then(console.log);
  //=> 30
</script>
```

## AI Coding Agents

`async-wave` ships dedicated references so coding agents (Claude Code, Cursor, Codex, etc.) follow the v2 API instead of legacy v1 patterns:

- **Agent Skill** ([`skills/async-wave/SKILL.md`](./skills/async-wave/SKILL.md)): Installs v2 usage guardrails, pitfall checks, and v1-to-v2 migration rules.
  ```bash
  npx skills add jeongbaebang/async-wave
  ```
- **`llms.txt`**: Concise v2 summary and doc index available locally at `node_modules/async-wave/llms.txt` or via [GitHub Raw](https://raw.githubusercontent.com/jeongbaebang/async-wave/main/llms.txt).
- **Context7**: Configured via [`context7.json`](./context7.json) to index v2 documentation only (excluding `docs/v1/`).

## Practical Guides

### 1. Profile Image Upload: Step Diagnostics & Hook Separation (Before / After)

To report which step failed inside a `try/catch` block, you typically maintain a `let step` variable and update it before every `await`. `asyncWave` provides `stepIndex` and `stepName` automatically, removing manual tracking while separating pipeline steps from UI and logging hooks.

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
// After: pipeline array separated from lifecycle hooks without manual tracking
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

### 2. React: Cancel Stale Requests on Unmount or Re-fetch (`signal` · `timeout`)

When search inputs change quickly or a component unmounts, slower responses from earlier requests can overwrite fresh state. Connecting `useEffect` cleanup (`controller.abort()`) to `signal` and `timeout` stops downstream steps and state updates immediately.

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

### 3. TanStack Query: Clear Separation with `useMutation`

`useMutation` already manages pending state, cache invalidation, and UI callbacks, so there is no need to duplicate `onSuccess` or `onSettled` inside `asyncWave`. Use `asyncWave` inside `mutationFn` for step sequencing, `timeout`, and step-level telemetry, then re-throw so `useMutation` handles the rest.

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
      toast.error(
        error instanceof Error ? error.message : 'Upload failed.',
      );
    },
  });
}
```

### 4. Remote Config & Feature Flags: Safe Fallback Recovery

When non-critical endpoints fail or stall, combine `timeout` with an `onError` recovery value so rendering proceeds with defaults. TypeScript includes the fallback type in the return union automatically.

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

// Inferred type of config: { theme: string; featureFlag: boolean } | typeof DEFAULT_CONFIG
```

## API Reference

```ts
asyncWave(tasks, options?)
```

### `tasks`

An array of an initial value/task and subsequent step callbacks. The input array is never mutated.

- **`tasks[0]`**: Any value, `Promise`, thenable, sync function, or `async` function. Functions are invoked and awaited.
- **`tasks[1..]`**: Must be functions. Non-function steps reject with a `TypeError`.
- **Empty array (`[]`)**: Resolves to `undefined` while running `onBefore`, `onSuccess(undefined)`, and `onSettled(undefined, undefined)`.
- **Dynamic arrays / >10 steps**: Tuple overloads infer up to 10 steps automatically; pass an explicit generic (`asyncWave<ResultType>(tasks)`) for dynamic or longer arrays.

### `options` (optional)

| Option | Signature | Behavior |
| --- | --- | --- |
| `onBefore` | `() => void \| Promise<void>` | Runs before `tasks[0]`. Supports sync and async functions. Failure skips the pipeline and `onSuccess`. |
| `onSuccess` | `(result: T) => void \| Promise<void>` | Runs after the pipeline succeeds. Side-effect hook; its return value does not overwrite the pipeline result. |
| `onError` | `(error: unknown, context: AsyncWaveErrorContext) => E \| Promise<E>` | Receives the original error and location context. Like `Promise.prototype.catch`, returning any value (including `void`/`undefined`) recovers the Promise and widens the return type to `Promise<T \| E>`; `throw error` to keep it rejected. |
| `onSettled` | `(data: T \| undefined, error: unknown) => void \| Promise<void>` | Runs once after all hooks finish: receives `(data, undefined)` on success, or `(undefined, originalError)` on failure—including when `onError` recovers with a value. Awaited before settling; return value is ignored, and throwing rejects the Promise. |
| `signal` | `AbortSignal` | Immediately stops the pipeline if already aborted or when `abort()` fires mid-flight, rejecting with `signal.reason` or an `Error` named `'AbortError'`. Check `error instanceof Error && error.name === 'AbortError'` rather than `instanceof DOMException`. |
| `timeout` | `number` | Millisecond time limit for the entire run. Rejects with `RangeError` if not a positive finite number, or an `Error` with `name === 'TimeoutError'` on expiration (check `error.name === 'TimeoutError'` rather than `instanceof DOMException`). |

### Cancellation & Timeout Scope

`asyncWave`'s `signal` and `timeout` only stop the **pipeline flow**. To cancel an in-flight `fetch` socket as well, pass a `signal` directly to `fetch` (callbacks only receive the previous step's result so 1-arg functions like `parseInt` stay safe).

| Goal | What to pass |
| --- | --- |
| Stop the pipeline only | Pass `signal` or `timeout` to `asyncWave` options |
| Abort `fetch` on timeout too | Pass `AbortSignal.timeout(ms)` to `fetch` and `timeout` to `asyncWave` |
| Abort both on manual `abort()` | Share one `AbortController` `signal` with both *(call `controller.abort()` on error in `onSettled` if combined with `timeout`)* |

```ts
// 1) Abort the fetch socket on timeout as well
await asyncWave(
  [() => fetch('/api/report', { signal: AbortSignal.timeout(5000) }), parseJson],
  { timeout: 5000 },
);

// 2) Abort both the fetch socket and pipeline on manual cancel or timeout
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

> **Tip (Node 20+ · modern browsers)**: Combine manual cancellation and timeout with `const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])` and pass that `signal` to both `fetch` and `asyncWave` to skip the `onSettled` `controller.abort()` boilerplate.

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

> **Note**: Production minifiers can shorten function names. Pair `stepName` with `stepIndex` or source maps when identifying failed steps in production telemetry.

### Return Value

Always returns a native `Promise` that settles asynchronously even when all inputs and hooks are synchronous.

- **Success**: Resolves with the final pipeline value (`onSuccess` and `onSettled` do not overwrite it).
- **Recovered via `onError`**: Resolves with the value returned by `onError`.
- **Unhandled, re-thrown, or `onSettled` error**: Rejects with that error.

## Migrating from v1 to v2.0

See [Legacy v1.x Docs](./docs/v1/README-US.md) for v1 documentation.

| Area | v1.x | v2.0.0 |
| --- | --- | --- |
| **Error propagation** | Wrapped in `PromiseCircularityError` | Original error preserved (`PromiseCircularityError` removed); `onError(error, context)` added |
| **`onSuccess` return** | Overwrote final result (`void` resolved to `undefined`) | Side-effect hook; preserves final pipeline value |
| **`onBefore`** | Required `async` function | Accepts both sync and async functions |
| **`onSettled`** | No args; did not await async completion | Receives `(data, error)`; awaited before settling |
| **Cancel & timeout** | Not supported | Added `signal?: AbortSignal` and `timeout?: number` |
| **Non-function steps** | Silently ignored | Rejects with `TypeError` |
| **Deep cloning** | Ran `lodash.clonedeep` on inputs/results | Removed (preserves class instances, `Map`/`Set`, circular references) |
| **Dependencies** | `lodash.*` (5 packages) + `is-promise` | **Zero-dependency** |
| **CDN path** | `dist/bundle.js` | `dist/index.umd.js` (global `asyncWave`) |

## License

[MIT](./LICENSE)
