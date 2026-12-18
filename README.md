<div align="center">
  <img src="assets/async-wave.png" alt="async-wave logo" width="160" height="160" style="border-radius: 32px;" />
  <h1>async-wave</h1>
  <p>Zero-dependency async runner built for race conditions, cancellation, and timeout control.<br />Ships <code>latest</code>/<code>drop</code> concurrency policies, a composite <code>AbortSignal</code>, minifier-safe step diagnostics, and an optional React hook.</p>

  <p>
    <a href="https://www.npmjs.com/package/async-wave"><img src="https://img.shields.io/npm/v/async-wave.svg" alt="npm version" /></a>
    <img src="https://img.shields.io/badge/gzip-~3.6_kB-blue.svg" alt="core ESM gzip size ~3.6 kB (unminified files sum)" />
    <img src="https://img.shields.io/badge/dependencies-0-brightgreen.svg" alt="zero dependencies" />
    <img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg" alt="Node.js >= 22" />
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-lightgrey.svg" alt="MIT license" /></a>
  </p>

  <p>
    <a href="./README-KR.md">🇰🇷 한국어</a> ·
    <a href="./docs/v2/README.md">📜 v2 Docs</a> ·
    <a href="./docs/v1/README-US.md">📜 v1 Docs</a>
  </p>

  <p>
    <a href="#install--quick-start">Quick Start</a> ·
    <a href="#api-at-a-glance">API</a> ·
    <a href="#recipes">Recipes</a> ·
    <a href="#when-to-use-vs-native">When to Use</a> ·
    <a href="#core-guarantees">Core Guarantees</a> ·
    <a href="#migration-v2--v3">Migration</a>
  </p>
</div>

### Pick the Right API

| Use Case | API | Behavior |
| --- | --- | --- |
| Search/filter (`latest`), duplicate submit lock (`drop`), `isRunning` subscription | `createWaveRunner` | Auto-aborts superseded runs or drops concurrent calls in the same tick |
| Component-scoped concurrency + auto-abort on unmount in React | `useWaveRunner` (`async-wave/react`) | `useState`-batched `isRunning` (zero tearing) + StrictMode-safe |
| One-off run separating external abort vs. timeout with step diagnostics | `asyncWave` | Resolves to non-throwing `WaveOutcome<T>` with `scope.step` attribution |

---

## Install & Quick Start

Requires `Node.js >= 22`. Ships ESM and CJS (`async-wave` + optional `async-wave/react`).

```bash
pnpm add async-wave
# npm install async-wave / yarn add async-wave
```

<details>
<summary>Browser ESM CDN (&lt;script type="module"&gt;)</summary>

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

### Flagship Example: Race-Free Search (`latest` + `timeout`)

Each new query immediately aborts the previous `fetch` socket without flickering `isRunning`.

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
  // Returns WaveOutcome<Item[]>:
  //   { status: 'ok', data: Item[] }
  // | { status: 'aborted', reason: unknown, context: { stepId?: string } }
  // | { status: 'timeout', error: Error, context: { stepId?: string } }
  // | { status: 'error', error: unknown, context: { stepId?: string } }

  if (outcome.status === 'ok') renderResults(outcome.data);
  else if (outcome.status === 'timeout') showNotice('Request timed out.');
  else if (outcome.status === 'error') showError(outcome.error);
}
```

---

## API at a Glance

- **`createWaveRunner({ mode, timeout? })`**: Creates a reusable concurrency runner returning `{ isRunning, run, abort, subscribe }`. `run()` never rejects.
- **`useWaveRunner({ mode })`** (`async-wave/react`): Binds a runner to React component lifecycle, returning `{ run, abort, isRunning }`. Re-exports core types (`WaveRunner`, `WaveOutcome`, `DropWaveOutcome`, `WaveScope`, etc.).
- **`asyncWave(fn, options?)`**: Runs a single scoped execution and resolves to `Promise<WaveOutcome<T>>`.

### 3 Rules to Keep in Mind

1. **Use `options.timeout` for timeouts.** Passing `AbortSignal.timeout()` as `options.signal` is treated as external cancellation (`'aborted'`). Valid range: `(0, 2_147_483_647]` ms.
2. **Pass only `{ mode }` to `useWaveRunner`.** Passing `timeout` throws a synchronous `TypeError`; pass `timeout` per call via `run(fn, { timeout: 5000 })`.
3. **Preserve literal `mode` in `createWaveRunner`.** Widening via `const opts: WaveRunnerOptions = { mode: 'latest' }` widens `run()` to `DropWaveOutcome<T>`. Pass an inline literal `{ mode: 'latest' }` or `satisfies WaveRunnerOptions`.

### Core Types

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

## Recipes

### 1. Prevent Duplicate Submits (`drop`)

Locks synchronously on the first call and returns `{ status: 'dropped' }` for concurrent calls, even in the same tick.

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
  // Concurrent calls resolve immediately to { status: 'dropped' }

  if (outcome.status === 'dropped' || outcome.status === 'aborted') return;
  if (outcome.status === 'ok') navigateToReceipt(outcome.data);
  else showError(outcome.error);
}
```

### 2. React 19 / Next.js App Router (`useWaveRunner`)

`async-wave/react` ships ready for App Router and React 19:

- **Direct import**: Includes `'use client';` at the top of the bundle and re-exports core types.
- **Tearing-free batching**: Tracks `isRunning` via internal `useState`, so `isRunning: false` commits in the same React lane as caller `setState` (SSR default `false`, `startTransition`-friendly).
- **Safe unmount**: Automatically aborts in-flight work on unmount, survives React `<StrictMode>` double mounts and parent→child effects, and keeps stable `run`/`abort` references.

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
    else setErrorMsg(`Payment failed (${outcome.status})`);
  };

  return (
    <>
      <button disabled={isRunning} onClick={handlePay}>
        {isRunning ? 'Processing...' : 'Pay now'}
      </button>
      {errorMsg && <p role="alert">{errorMsg}</p>}
    </>
  );
}
```

### 3. Multi-Step Run with Step Diagnostics (`asyncWave` + `scope.step`)

Place HTTP status checks inside `scope.step()` (or a 3-line helper) so `outcome.context.stepId` identifies the failing step even after production minification.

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
  // On failure: { status: 'error', error: Error('HTTP 500'), context: { stepId: 'fetchOrders' } }

  if (outcome.status === 'ok') return outcome.data;
  if (outcome.status !== 'aborted') {
    reportFailure(outcome.context.stepId, outcome.error);
  }
  return null;
}
```

<details>
<summary>Advanced Integrations & Notes (TanStack Query · Toast · Global Store · Microtask Boundary)</summary>

#### TanStack Query Multi-Step Bridge

For single-fetch `queryFn`, native `AbortSignal.any([signal, AbortSignal.timeout(5000)])` is simpler. When you need multi-step `stepId` logging with a rejecting Promise, add a 4-line bridge:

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

#### Toast Notifications (with `drop` Guard)

Because `async-wave` never rejects, use `toast.loading()` with `outcome.status` branching instead of `toast.promise()`. Guard rapid clicks with `saveRunner.isRunning` to prevent ghost loading toasts:

```ts
import { createWaveRunner } from 'async-wave';

const saveRunner = createWaveRunner({ mode: 'drop', timeout: 5000 });

export async function handleSave(formData: FormData) {
  if (saveRunner.isRunning) return;
  const toastId = toast.loading('Saving...');

  const outcome = await saveRunner.run((scope) => saveProfile(formData, scope));
  // DropWaveOutcome<void>: 'ok' | 'aborted' | 'timeout' | 'error' | 'dropped'

  if (outcome.status === 'ok') toast.success('Saved', { id: toastId });
  else if (outcome.status === 'aborted' || outcome.status === 'dropped') {
    toast.dismiss(toastId);
  } else {
    toast.error(`Save failed (${outcome.context.stepId ?? outcome.status})`, { id: toastId });
  }
}
```

#### Shared Module Runners Across Components (Global Store)

For runners shared across multiple components, sync `runner.subscribe` into a global store (Zustand, Jotai, Redux) instead of combining `useSyncExternalStore` with local post-`await` `useState`:

```ts
import { createWaveRunner } from 'async-wave';

export const searchRunner = createWaveRunner({ mode: 'latest', timeout: 5000 });

const unsubscribe = searchRunner.subscribe((isRunning) => {
  searchStore.setState({ isSearching: isRunning });
});
```

#### Post-`await` Microtask Boundary

Standard browser macrotasks (clicks, keystrokes) cannot slip between `finally` and `await run()` resumption. Only microtask-scheduled resets (`Promise.resolve().then(() => reset())`) or synchronous re-entry inside a `subscribe(false)` listener require a local generation counter (`generationRef`).

</details>

---

## When to Use vs. Native

| Scenario | Recommended Tool | Why |
| --- | --- | --- |
| Single `fetch` + one timeout | **Native `AbortSignal.any` + `AbortSignal.timeout`** | 3 lines of native JS; no wrapper needed. |
| Search `latest` · submit `drop` concurrency | **`createWaveRunner` / `useWaveRunner`** | Auto-aborts superseded work, locks synchronously, avoids loading flicker. |
| Separating abort vs. timeout vs. error | **`asyncWave` / `createWaveRunner`** | Discriminated union without inspecting `AbortError` strings. |
| Production multi-step failure attribution | **`scope.step(id, () => ...)`** | Survives minification while preserving original error `instanceof`. |
| Caching, retries, background refetch | **TanStack Query · `ky` · `p-retry`** | Explicitly out of scope (non-goals). |

---

## Core Guarantees

### 1. Composite `scope.signal` & Cause Separation

Each execution creates a fresh internal `AbortController` exposed as `scope.signal`. Any of these 4 triggers aborts `scope.signal` immediately to close underlying sockets:

- External `options.signal` abort → `status: 'aborted'`
- `runner.abort()` or `latest`-mode superseding → `status: 'aborted'`
- `options.timeout` expiration → `status: 'timeout'`
- Uncaught callback error → aborts `scope.signal` to clean up sibling `Promise.all` I/O while keeping `status: 'error'`

**Successful completions (`status: 'ok'`) never abort `scope.signal`**, so returned `Response` streams remain readable. Cross-realm `AbortSignal`s (`node:vm`, `iframe`) and custom `PromiseLike` thenables are supported.

### 2. Minifier-Safe `scope.step(id, () => ...)`

- **0-argument callback**: `scope.step('id', () => ...)` takes no arguments; read `scope.signal` from the outer closure.
- **Original errors preserved**: Object and function errors are tagged via `WeakMap` without wrapping or mutating them, preserving `instanceof`, `err.code`, and `Object.freeze()`.
- **No false attribution**: Primitive throws, errors outside `step()`, and cancellations during parallel `Promise.all` or nested `step()` runs return an empty `context: {}`.

### 3. Runner State Machine & 4-Step Pre-flight Contract

```text
  idle ── run() ──▶ busy ── (latest) commit new run() ──▶ busy (aborts previous, zero flicker)
   ▲                 │
   └── abort/timeout/finish (last active run ends) ──┘
```

- **`latest`**: Commits the new run before aborting the previous controller, preventing `isRunning` flicker and blocking stale runs from unlocking the new run.
- **`drop`**: Locks synchronously in the same tick and resolves concurrent calls immediately to `{ status: 'dropped' }`.
- **Sync transitions & listener isolation**: `subscribe()` fires `true` synchronously before the first `await` (flicker-free debounce handoff), unlocks synchronously on `runner.abort()`, external `signal` abort, and `timeout`, and isolates listener exceptions.
- **4-step zero-side-effect Pre-flight**: `runner.run(fn, options)` validates in this exact order before touching active state:
  1. **Argument validation**: Non-function `fn`, non-plain `options` (e.g., passing an `AbortSignal` directly), invalid `signal` (e.g., passing an `AbortController`), or out-of-range `timeout` (`<= 0` or `> 2_147_483_647`) returns `{ status: 'error', error: TypeError | RangeError, context: {} }`.
  2. **Pre-aborted `signal`**: If `options.signal.aborted === true`, returns `{ status: 'aborted', reason, context: {} }`.
  3. **`drop` lock check**: If busy in `drop` mode, returns `{ status: 'dropped' }`.
  4. **Commit active run**: In `latest` mode, commits the new run and aborts the previous controller. (Invalid static options to `createWaveRunner`/`useWaveRunner` throw synchronously.)

---

## Migration (v2 → v3)

- **Runtime**: Requires `Node.js >= 22`; UMD bundle removed (ESM and CJS only).
- **Signature**: `asyncWave([a, fn1, fn2], opts)` → `asyncWave(async (scope) => { ... }, opts)`.
- **Concurrency & loading**: `onBefore`/`onSettled` + manual `controllerRef` → `createWaveRunner({ mode })` + `subscribe()` or `useWaveRunner({ mode })`.
- **Outcome handling**: `onSuccess`/`onError`/`onAbort` → non-throwing `outcome.status` branching.
- **Diagnostics**: `Function.name`-based `stepName`/`stepIndex` → explicit `scope.step('id', () => ...)` + `outcome.context.stepId`.

<details>
<summary>v2 → v3 Before / After Code Diff</summary>

```ts
// v2 (removed)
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
<summary>Using with AI Coding Agents (Agent Skill · llms.txt · Context7)</summary>

- **Agent Skill**: The npm package includes `node_modules/async-wave/skills/async-wave/SKILL.md`. Link or copy it into `.agents/skills/async-wave/` or `.claude/skills/async-wave/` depending on your agent tool.
- **llms.txt**: `https://raw.githubusercontent.com/jeongbaebang/async-wave/main/llms.txt`
- **Context7**: Query `jeongbaebang/async-wave` for indexed v3 docs and rules.

</details>

## License

[MIT](./LICENSE)
