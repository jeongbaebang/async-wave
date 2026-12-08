---
name: async-wave
description: >-
  Guides coding agents when writing, reviewing, or refactoring sequential async
  pipelines with async-wave v2, or migrating code from async-wave v1 to v2. Use
  whenever a project imports async-wave, calls asyncWave(), or asks to manage
  linear multi-step Promise flows with lifecycle hooks, cancellation, or timeout.
license: MIT
metadata:
  author: jeongbaebang
  version: "2.1"
---

# async-wave (v2.1) Agent Playbook

## When to Use vs. Avoid

- **Use `asyncWave`** for linear multi-step flows (`A -> B -> C`) that share loading, error reporting, fallback recovery, cancellation (`onAbort`), or cleanup hooks, especially when `AbortSignal`, an overall `timeout`, or `stepIndex`/`stepName` error diagnostics are useful.
- **Do NOT use `asyncWave`** when:
  - Steps need complex `if`/`for` branching or later steps reference multiple earlier intermediate values — use plain `async/await` with `try/catch/finally`.
  - Caching, request deduplication, or retries are the primary concern — use TanStack Query, `ky`, or `p-retry` (or call `asyncWave` inside `mutationFn` and re-throw errors).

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

1. **`onBefore` enters synchronously**: `onBefore` runs synchronously in the caller's turn (preserving React event batching and same-tick re-entrancy guards), while `tasks[0]`, `onError`, `onAbort`, and `onSettled` still run asynchronously after a microtask. Do not reference the uninitialized return binding (`const p = asyncWave(...)`) inside `onBefore` (TDZ); referencing `p` in `onSuccess`/`onError`/`onAbort`/`onSettled` is safe.
2. **`onAbort` vs. `onError` cause-based routing**: Only `options.signal` cancellations route to `onAbort` (even with custom `controller.abort(reason)` payloads); `timeout` (`TimeoutError`) and runtime errors always route to `onError`. Returning normally from `onAbort` absorbs cancellation and resolves to `undefined` (widening the return type with `| undefined`); re-throw inside `onAbort` to keep the Promise rejected. Omitting `onAbort` falls back to `onError` (v2.0 compatibility).
3. **`onError` silently recovers if you do not re-throw**: Like `Promise.prototype.catch`, returning any value—including `void`/`undefined`—resolves the returned Promise and widens the return type to `Promise<T | E>`. Always `throw error` inside `onError` when you only want to log or show a toast while keeping the Promise rejected.
4. **`onSettled` runs once per call and sees the original error/reason**: `onSettled(data, error)` receives `(data, undefined)` on success, and `(undefined, originalErrorOrReason)` on failure, abort, or recovery. Because pre-aborted signals or invalid inputs skip `onBefore` yet still run `onSettled`, keep cleanup idempotent (e.g., `setLoading(false)`). Also, when using a `controllerRef.current !== controller` guard inside `onSettled`, any reset path that manually clears `controllerRef.current = null` after `abort()` must reset loading state directly (since `onSettled` will see a mismatched ref and return early).
5. **`onSuccess` does not transform the result**: Its return value is ignored; keep data transformations inside `tasks` steps. `asyncWave` also re-checks cancellation right before calling `onSuccess`.
6. **Aborting in-flight network requests**: `asyncWave`'s `signal` and `timeout` only stop the pipeline flow. Pass a `signal` (e.g., `controller.signal`, `AbortSignal.timeout(ms)`, or `AbortSignal.any([...])`) directly to `fetch()` and call `if (error) controller.abort()` in `onSettled` to abort sockets on timeout.
7. **Type inference limits & production minification**: Tuple overloads infer up to 10 steps automatically; pass `asyncWave<ResultType>(tasks, options)` for dynamic arrays or >10 steps. Pair `stepName` with `stepIndex` or source maps in production telemetry.

## Migrating from v1 to v2

When updating legacy v1 code, apply these breaking changes:

- Replace any `PromiseCircularityError` checks — v2 preserves the original thrown error and passes `{ phase, stepIndex, stepName }` as the second argument to `onError` / `onAbort`.
- Remove reliance on `onSuccess` returning a transformed final value (move transformation to a pipeline step).
- `onBefore` accepts sync functions and enters synchronously in `v2.1`.
- `onSettled` now receives `(data, error)` and is awaited.
- Remove any non-function entries in `tasks[1..]` (v2 rejects with `TypeError` instead of ignoring them).
- Do not assume inputs/outputs are deep-cloned (`lodash.clonedeep` was removed).
- Update CDN imports from `dist/bundle.js` to `dist/index.umd.js` (global `asyncWave`).
