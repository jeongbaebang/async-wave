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
  version: "2.0"
---

# async-wave (v2) Agent Playbook

## When to Use vs. Avoid

- **Use `asyncWave`** for linear multi-step flows (`A -> B -> C`) that share loading, error reporting, fallback recovery, or cleanup hooks, especially when `AbortSignal`, an overall `timeout`, or `stepIndex`/`stepName` error diagnostics are useful.
- **Do NOT use `asyncWave`** when:
  - Steps need complex `if`/`for` branching or later steps reference multiple earlier intermediate values — use plain `async/await` with `try/catch/finally`.
  - Caching, request deduplication, or retries are the primary concern — use TanStack Query, `ky`, or `p-retry` (or call `asyncWave` inside `mutationFn` and re-throw errors).

## Canonical v2 Pattern

```ts
import { asyncWave } from 'async-wave';

const controller = new AbortController();

const profile = await asyncWave(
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
      if (error instanceof Error && error.name === 'AbortError') return;
      reportError({ phase, stepIndex, stepName, error });
      throw error; // omit throw only when intentionally recovering with a fallback value
    },
    onSettled: (_data, error) => {
      if (error) controller.abort();
      setLoading(false);
    },
  },
);
```

## Pitfalls & Review Checklist

1. **`onError` silently recovers if you do not re-throw**: Like `Promise.prototype.catch`, returning any value—including `void`/`undefined`—resolves the returned Promise and widens the return type to `Promise<T | E>`. Always `throw error` inside `onError` when you only want to log or show a toast while keeping the Promise rejected.
2. **`onSettled` still sees the original error after recovery**: `onSettled(data, error)` receives `(data, undefined)` on success, and `(undefined, originalError)` on failure—including when `onError` returned a fallback. It is awaited before settling, its return value is ignored, and throwing inside it rejects the Promise.
3. **`onSuccess` does not transform the result**: Its return value is ignored; keep data transformations inside `tasks` steps.
4. **Error-name checks for cancellation and timeout**: Check `error instanceof Error && error.name === 'AbortError'` or `'TimeoutError'`. Do not rely on `instanceof DOMException`. Invalid `timeout` values (non-positive or non-finite) reject with `RangeError`.
5. **Aborting in-flight network requests**: `asyncWave`'s `signal` and `timeout` only stop the pipeline between/around steps. Pass a `signal` (e.g., `controller.signal`, `AbortSignal.timeout(ms)`, or `AbortSignal.any([...])`) directly to `fetch()` to cancel the underlying socket.
6. **Type inference limits**: Tuple overloads infer up to 10 steps automatically. For dynamic arrays or >10 steps, pass an explicit result type: `asyncWave<ResultType>(tasks, options)`.
7. **Production minification**: Minifiers shorten function names, so pair `stepName` with `stepIndex` or source maps in production telemetry.

## Migrating from v1 to v2

When updating legacy v1 code, apply these breaking changes:

- Replace any `PromiseCircularityError` checks — v2 preserves the original thrown error and passes `{ phase, stepIndex, stepName }` as the second argument to `onError`.
- Remove reliance on `onSuccess` returning a transformed final value (move transformation to a pipeline step).
- `onBefore` no longer needs to be `async` when running synchronous setup.
- `onSettled` now receives `(data, error)` and is awaited.
- Remove any non-function entries in `tasks[1..]` (v2 rejects with `TypeError` instead of ignoring them).
- Do not assume inputs/outputs are deep-cloned (`lodash.clonedeep` was removed).
- Update CDN imports from `dist/bundle.js` to `dist/index.umd.js` (global `asyncWave`).
