---
name: async-wave
description: >-
  Use when writing, reviewing, or refactoring sequential async pipelines with
  async-wave v2, or migrating code from async-wave v1 to v2. Trigger whenever
  a project imports async-wave, calls asyncWave(), or needs linear multi-step
  Promise orchestration with lifecycle hooks, AbortSignal cancellation, or
  timeouts. Do not use for unrelated Promise code, complex if/for branching
  workflows, or caching/retry setups better served by TanStack Query, ky, or
  p-retry.
license: MIT
metadata:
  author: jeongbaebang
  version: "2.1"
---

# async-wave (v2.1) Agent Playbook

## When to Use vs. Non-Goals

- **Use `asyncWave`** for linear multi-step flows (`A -> B -> C`) that share loading, error reporting, fallback recovery, cancellation (`onAbort`), or cleanup hooks, especially when `AbortSignal`, an overall `timeout`, or `stepIndex`/`stepName` error diagnostics are useful.
- **Non-Goals (do NOT use `asyncWave` when)**:
  - Steps need complex `if`/`for` branching or later steps reference multiple earlier intermediate values — use plain `async/await` with `try/catch/finally`.
  - Caching, request deduplication, or retries are the primary concern — use TanStack Query, `ky`, or `p-retry` (or compose `asyncWave` inside `mutationFn` / `queryFn`).
  - Cross-hook UI batching across async boundaries is expected — commit coupled state fields atomically in the app when intermediate states matter.

## Canonical v2.1 Pattern

```ts
import { asyncWave } from 'async-wave';

controllerRef.current?.abort();
const controller = new AbortController();
controllerRef.current = controller;

void asyncWave(
  [
    () => fetch(`/api/users/${id}`, { signal: controller.signal }),
    (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<User>;
    },
    formatProfile,
  ],
  {
    signal: controller.signal,
    timeout: 5000,
    onBefore: () => setLoading(true),
    onSuccess: (data) => setProfile(data),
    onError: (error, { phase, stepIndex, stepName }) => {
      reportError({ phase, stepIndex, stepName, error });
      throw error; // omit throw only when intentionally recovering with a fallback value
    },
    onAbort: () => {}, // absorbs signal cancellation (including custom abort reasons) as undefined
    onSettled: (_data, error) => {
      if (error) controller.abort();
      if (controllerRef.current !== controller) return;
      controllerRef.current = null;
      setLoading(false);
    },
  },
);
```

## Pitfalls & Review Checklist

1. **`onBefore` enters synchronously & TDZ rule**: `onBefore` runs synchronously in the caller's turn (preserving React event batching and same-tick re-entrancy guards), while `tasks[0]`, `onError`, `onAbort`, and `onSettled` still run asynchronously after a microtask. Never reference the uninitialized return binding (`const p = asyncWave(...)`) inside `onBefore` (TDZ); referencing `p` in `onSuccess`/`onError`/`onAbort`/`onSettled` is safe.
2. **`onAbort` vs. `onError` routing & `AbortSignal.timeout()`**: Only `options.signal` cancellations route to `onAbort` (even with custom `controller.abort(reason)` payloads); `options.timeout` (`TimeoutError`) and runtime errors route to `onError`. Never pass `AbortSignal.timeout(ms)` or `AbortSignal.any([..., AbortSignal.timeout(ms)])` to `asyncWave`'s `signal` when `onAbort` is set—timeouts would hit `onAbort` instead of `onError`. Pass `AbortSignal.any([controller.signal, AbortSignal.timeout(ms)])` only to `fetch()`, and pass `signal: controller.signal` + `timeout: ms` separately to `asyncWave`.
3. **Rejection absorption & TanStack Query**: Returning normally (even `undefined`/`void`) from `onError` or `onAbort` resolves the Promise instead of rejecting. Always `throw error` in `onError` when logging. Inside TanStack Query `mutationFn` / `queryFn`, always re-throw errors in `onError` and **omit `onAbort` (or `throw reason`)** inside `queryFn` so an external signal abort never resolves `undefined` and triggers TanStack Query v5's `data is undefined` error.
4. **Atomic state updates in stores & watchers**: React 19 `useState` (`DefaultLane`) coalesces sync `onSuccess`/`onError` and `onSettled`, whereas Zustand (`useSyncExternalStore`), Vue `watch`, `flushSync`, and `async` hooks observe each state mutation across microtasks. Commit coupled fields (`items`, `isSearching`) together in one transition in those environments.
5. **Idempotent `onSettled` cleanup & ref resets**: `onSettled(data, error)` receives `(data, undefined)` on success and `(undefined, originalErrorOrReason)` otherwise. Pre-aborted signals and validation errors skip `onBefore` yet still run `onSettled`, so keep cleanup idempotent (`setLoading(false)`). When guarding `onSettled` with `controllerRef.current !== controller`, any manual reset path that clears `controllerRef.current = null` after `abort()` must reset loading state directly.
6. **`onSuccess` ignores return values & re-checks abort**: Keep data transformations inside `tasks` steps. `asyncWave` awaits Promises/thenables returned by `onSuccess` (racing them against `signal`/`timeout`) and re-checks cancellation right before invoking `onSuccess`. Wrapping requests as `() => fetch(...)` also prevents opening a socket if aborted in the same tick.
7. **TypeScript DX (`10+` steps & hook block bodies)**: Tuple overloads infer up to 10 steps automatically; pass `asyncWave<ResultType>(tasks, options)` for dynamic arrays or >10 steps. Because `onBefore`, `onSuccess`, `onAbort`, and `onSettled` return `void | Promise<void>`, concise arrows returning non-`void` values like `() => log.push('x')` fail overload matching with a `never` error on `tasks`—wrap them in `{ ... }` braces.

## Migrating from v1 to v2

When updating legacy v1 code, apply these breaking changes:

- Replace any `PromiseCircularityError` checks — v2 preserves the original thrown error and passes `{ phase, stepIndex, stepName }` as the second argument to `onError` / `onAbort`.
- Remove reliance on `onSuccess` returning a transformed final value (move transformation to a pipeline step).
- `onBefore` accepts sync functions and enters synchronously in `v2.1`.
- `onSettled` now receives `(data, error)` and is awaited.
- Remove any non-function entries in `tasks[1..]` (v2 rejects with `TypeError` instead of ignoring them).
- Do not assume inputs/outputs are deep-cloned (`lodash.clonedeep` was removed).
- Update CDN imports from `dist/bundle.js` to `dist/index.umd.js` (global `asyncWave`).
