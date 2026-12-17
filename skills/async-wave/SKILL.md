---
name: async-wave
description: >-
  Use when writing, reviewing, or refactoring scoped async workflows with
  async-wave v3, concurrency runners (latest/drop), async-wave/react
  useWaveRunner, or migrating from async-wave v2 to v3. Trigger whenever a
  project imports async-wave or async-wave/react, calls asyncWave(),
  createWaveRunner(), or useWaveRunner(), or needs composite AbortSignal
  cancellation, timeouts, latest/drop concurrency control, or minifier-safe
  step diagnostics. Do not use for simple one-off fetch calls where native
  AbortSignal.any suffices, or caching/retry setups better served by TanStack
  Query, ky, or p-retry.
license: MIT
metadata:
  author: jeongbaebang
  version: "3.0"
---

# async-wave (v3.0) Agent Playbook

## Native-Wins Decision Criteria

Prefer **native JS (`async/await` + `AbortSignal.any` + `AbortSignal.timeout`)** when:
- You only run a single `fetch()` with one timeout (including TanStack Query `queryFn: ({ signal }) => fetchUser(id, AbortSignal.any([signal, AbortSignal.timeout(5000)]))`).
- You want standard thrown exceptions with zero helper wrappers.
- You need caching, request deduplication, background refetching, or retries (use **TanStack Query**, **ky**, or **p-retry** instead).

Use **`async-wave` v3** when:
- You need **`latest`** (search/filter, flicker-free loading) or **`drop`** (payment/submit rapid-click lock) concurrency control with `isRunning` subscription (`createWaveRunner` / `useWaveRunner`).
- You want a **single composite `scope.signal`** combining external abort, runner abort, timeout, and uncaught scope failure while keeping outcome causes strictly separated (`ok` | `aborted` | `timeout` | `error` [| `dropped`]).
- You need **minifier-safe `stepId` diagnostics** (`scope.step('id', () => ...)`) across multiple steps or `Promise.all` without mutating thrown errors or breaking `instanceof` / `Object.freeze`.

## Canonical v3 Patterns

### 1. Multi-step scoped run (`asyncWave`)

```ts
import { asyncWave } from 'async-wave';

const outcome = await asyncWave(
  async (scope) => {
    const res = await scope.step('fetchUser', async () => {
      const r = await fetch(`/api/users/${id}`, { signal: scope.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r;
    });
    return scope.step('parseJson', () => res.json() as Promise<User>);
  },
  { signal: externalSignal, timeout: 5000 },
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

### 2. Framework-agnostic concurrency runner (`createWaveRunner`) & React binding

```ts
import { useSyncExternalStore } from 'react';
import { createWaveRunner } from 'async-wave';

export const searchRunner = createWaveRunner({ mode: 'latest', timeout: 5000 });

// Vanilla listener
const unsubscribe = searchRunner.subscribe((isRunning) => {
  spinner.hidden = !isRunning;
});

// React binding to a module-shared runner (1 line, SSR-safe)
const isSearching = useSyncExternalStore(
  searchRunner.subscribe,
  () => searchRunner.isRunning,
  () => false,
);
```

### 3. Component-scoped React hook (`async-wave/react`)

```tsx
'use client';
import { useWaveRunner } from 'async-wave/react';

export function CheckoutButton() {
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
      {isRunning ? 'Processing...' : 'Pay now'}
    </button>
  );
}
```

### 4. Multi-step TanStack Query bridge & Toast notifications

`unwrapWave` is intentionally not part of core:

```ts
import type { WaveOutcome } from 'async-wave';

// Multi-step TanStack Query mutation where stepId logging matters
function unwrapWithLog<T>(outcome: WaveOutcome<T>): T {
  if (outcome.status === 'ok') return outcome.data;
  if (outcome.status !== 'aborted') {
    reportStepFailure(outcome.context.stepId, outcome.error);
  }
  throw outcome.status === 'aborted' ? outcome.reason : outcome.error;
}

// Toast notifications: guard rapid clicks before toast.loading and branch on status
if (saveRunner.isRunning) return;
const toastId = toast.loading('Saving...');
const outcome = await saveRunner.run((scope) => saveProfile(formData, scope), {
  timeout: 5000,
});
if (outcome.status === 'ok') toast.success('Saved', { id: toastId });
else if (outcome.status === 'aborted' || outcome.status === 'dropped') toast.dismiss(toastId);
else toast.error(`Save failed (${outcome.context.stepId ?? outcome.status})`, { id: toastId });
```

## Pitfalls & Review Checklist

1. **Put `if (!res.ok) throw` inside `scope.step()`**: Throwing outside `scope.step()` loses `stepId`. Omit `scope.step()` entirely for single-step calls that do not inspect `stepId`.
2. **Pass `scope.signal` to `fetch()` / cancellable I/O**: `asyncWave` races the top-level callback against cancellation to prevent hangs and `drop` deadlocks, and aborts `scope.signal` on uncaught runtime errors to clean up sibling `Promise.all` I/O (`status: 'ok'` never aborts `scope.signal`). JavaScript still cannot forcibly kill uncooperative side effects without `scope.signal`.
3. **0-argument `scope.step(id, () => ...)`**: `step()` takes `() => T | PromiseLike<T>` (no argument) — read `scope.signal` from the outer closure.
4. **`WeakMap` diagnostics & `{}` cases**: `stepId` is tagged via `WeakMap` only on object/function errors. Throwing primitives (`'err'`, `404`), errors outside `step()`, or cancelling while multiple parallel/nested steps are active honestly returns `context: {}`.
5. **Preserve literal mode in `createWaveRunner`**: Passing a widened `const opts: WaveRunnerOptions = { mode: 'latest' }` widens `run()` to `DropWaveOutcome<T>`. Pass an inline literal `{ mode: 'latest' }` or `satisfies WaveRunnerOptions`.
6. **React hook options & unmount contract**: `useWaveRunner({ mode })` fixes `mode` on mount and throws `TypeError` if `timeout` is passed — pass `timeout` (`0 < ms <= 2_147_483_647`) to `run(fn, { timeout })`. Unmount aborts in-flight work safely under React StrictMode double mount (including parent→child `useEffect` and `useLayoutEffect`), and `async-wave/react` re-exports core types including `WaveRunner`.
7. **Pre-flight zero side effects**: Invalid `fn`/non-plain `options`/invalid `timeout`/`signal` (such as passing an `AbortController` directly) or a pre-aborted `options.signal` returns `'error'`/`'aborted'` without cancelling an active `'latest'` run or triggering `'dropped'`. Static errors in `createWaveRunner`/`useWaveRunner` throw synchronously.
8. **Subscription isolation & synchronous unlock**: `runner.subscribe(listener)` fires only on idle ↔ busy transitions with per-listener error isolation, and unlocks synchronously on `runner.abort()`, external `signal` abort, and `timeout`.
9. **No UMD / Node >= 22**: Do not reference `dist/index.umd.js` or `<script src="...umd.js">`. For browsers without a bundler, use `<script type="module">` with an ESM CDN (`https://esm.sh/async-wave@3`).

## Migrating from v2 to v3

- Replace `asyncWave([a, fn1, fn2], { onBefore, onSuccess, onError, onAbort, onSettled, signal, timeout })` with `asyncWave(async (scope) => { ... }, { signal, timeout })` and branch on `outcome.status`.
- Move `onBefore`/`onSettled` loading state and manual `controllerRef` boilerplate to `createWaveRunner({ mode: 'latest' | 'drop' })` + `subscribe()` (or `useWaveRunner({ mode })` in React).
- Replace `stepIndex`/`stepName` error logging with explicit minifier-safe `scope.step('id', () => ...)` (with `if (!res.ok) throw` inside the step) and `outcome.context.stepId`.
- Replace any reliance on rejected Promises inside multi-step TanStack Query hooks with the 4-line throwing bridge, and switch toasts to `toast.loading()` + `outcome.status` branching.
- Update Node requirement from `>=18` to `>=22` and replace any UMD script tags with ESM imports.
