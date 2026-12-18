---
name: async-wave
description: >-
  Write, review, or migrate async-wave v3 race-condition and cancellation
  control (createWaveRunner, useWaveRunner, asyncWave, scope.step, WaveOutcome)
  and v2 tasks[]. Use when a repo imports async-wave or async-wave/react, or
  needs latest/drop concurrency with composite AbortSignal and timeouts. Do not
  use for single-fetch timeouts (native AbortSignal.any) or caching/retries
  (TanStack Query, ky, p-retry).
license: MIT
metadata:
  author: jeongbaebang
  version: "3.0"
---

# async-wave (v3) Agent Playbook

## Workflow

1. **Check Native-Wins first**: If the task is a single `fetch` + timeout with no concurrency policy, use native `AbortSignal.any([signal, AbortSignal.timeout(ms)])` — do not wrap with `async-wave`. For caching/dedupe/retries, use TanStack Query, `ky`, or `p-retry`.
2. **Pick the exact API** from the decision table below.
3. **Implement with `scope.signal` + non-throwing `outcome.status`** (never rely on `try/catch` around `asyncWave`/`runner.run` or `toast.promise`).
4. **Verify**: Check the Hard Do-Not-Do list before finishing.

## API Decision Table

| Requirement | Choose | Outcome Type |
| --- | --- | --- |
| Search/filter race control (cancel previous, zero spinner flicker) | `createWaveRunner({ mode: 'latest', timeout? })` | `WaveOutcome<T>` (4-state) |
| Duplicate submit/payment click lock (same-tick drop) | `createWaveRunner({ mode: 'drop', timeout? })` | `DropWaveOutcome<T>` (5-state) |
| Component-scoped `latest`/`drop` + unmount abort in React 19 | `useWaveRunner({ mode })` from `async-wave/react` | `WaveOutcome<T>` or `DropWaveOutcome<T>` |
| One-off abort vs. timeout separation + multi-step `stepId` | `asyncWave(fn, { signal?, timeout? })` | `WaveOutcome<T>` (4-state) |
| Single `fetch` + timeout only | Native `AbortSignal.any` + `AbortSignal.timeout` | Standard Promise |

## Minimal Skeletons

### 1. Race-condition control (`createWaveRunner` `latest` / `drop`)

```ts
import { createWaveRunner } from 'async-wave';

const searchRunner = createWaveRunner({ mode: 'latest', timeout: 5000 });
searchRunner.subscribe((isRunning) => setSpinner(isRunning));

const outcome = await searchRunner.run(async (scope) => {
  const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: scope.signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<Item[]>;
});
if (outcome.status === 'ok') renderResults(outcome.data);
else if (outcome.status !== 'aborted') reportError(outcome.error);
```

### 2. React component hook (`async-wave/react`)

```tsx
'use client';
import { useWaveRunner } from 'async-wave/react';

export function PayButton({ orderId }: { orderId: string }) {
  const { run, isRunning } = useWaveRunner({ mode: 'drop' });

  const handlePay = async () => {
    const outcome = await run(
      async (scope) => {
        const res = await fetch('/api/pay', { method: 'POST', body: JSON.stringify({ orderId }), signal: scope.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Receipt>;
      },
      { timeout: 10_000 },
    );
    if (outcome.status === 'ok') navigate('/receipt');
  };

  return <button disabled={isRunning} onClick={handlePay}>{isRunning ? 'Processing...' : 'Pay'}</button>;
}
```

### 3. Multi-step `asyncWave` + `scope.step` (& 4-line TanStack Query bridge)

```ts
import { asyncWave, type WaveOutcome } from 'async-wave';

const outcome = await asyncWave(
  async (scope) => {
    const user = await scope.step('fetchUser', async () => {
      const r = await fetch(`/api/users/${id}`, { signal: scope.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<User>;
    });
    return scope.step('fetchOrders', () => fetchOrders(user.id, scope.signal));
  },
  { signal: externalSignal, timeout: 5000 },
);

// Optional rejecting bridge ONLY for multi-step TanStack Query mutations
function unwrapWithLog<T>(o: WaveOutcome<T>): T {
  if (o.status === 'ok') return o.data;
  if (o.status !== 'aborted') reportFailure(o.context.stepId, o.error);
  throw o.status === 'aborted' ? o.reason : o.error;
}
```

## Hard Do-Not-Do & Invariants

1. **Always pass `scope.signal` to `fetch()`/cancellable I/O** and put `if (!res.ok) throw` **inside** 0-arg `scope.step('id', () => ...)`. Omit `scope.step()` when `stepId` is unused.
2. **Never pass `timeout` to `useWaveRunner({ mode })`** (throws sync `TypeError`); pass `timeout` (`0 < ms <= 2_147_483_647`) to `run(fn, { timeout })`.
3. **Never pass `AbortSignal.timeout()` as `options.signal`** if you expect `status: 'timeout'` (it yields `'aborted'`); use `options.timeout`.
4. **Never widen `mode` in `createWaveRunner`**: pass inline `{ mode: 'latest' }` or `satisfies WaveRunnerOptions` so `latest` narrows to 4-state `WaveOutcome<T>`.
5. **Never mix `useSyncExternalStore` with post-`await` local `useState`** for shared module runners in React — sync `runner.subscribe` into a global store instead. (`useWaveRunner` already uses internal `useState` for tearing-free batching, StrictMode-safe unmount `abort()`, and re-exports core types including `WaveRunner`.)
6. **Toast guard**: `async-wave` never rejects — use `if (runner.isRunning) return;` before `toast.loading()` and branch on `outcome.status`.
7. **Core invariants**:
   - Uncaught errors abort `scope.signal` (cleaning up sibling `Promise.all` I/O) while keeping `status: 'error'`; `status: 'ok'` never aborts `scope.signal`.
   - `WeakMap` tags object/function errors without breaking `instanceof`/`Object.freeze`; primitive throws and parallel/nested cancellations return `context: {}`.
   - Invalid `run()` args or pre-aborted `options.signal` have zero side effects on an active run (`subscribe` fires `true` synchronously before first `await`, isolates listener throws, and unlocks synchronously on `abort`/external `signal`/`timeout`).
   - Browser macrotasks cannot slip between `finally` and `await run()`; only microtask-scheduled resets or `subscribe(false)` re-entry need a local generation ref.
8. **Runtime**: `Node.js >= 22`, ESM/CJS only — never reference removed UMD (`dist/index.umd.js`).

## Migrating v2 to v3

- `asyncWave([a, fn1, fn2], opts)` → `asyncWave(async (scope) => { ... }, opts)` + `outcome.status` branching.
- `onBefore`/`onSettled` + `controllerRef` → `createWaveRunner({ mode })` + `subscribe()` or `useWaveRunner({ mode })`.
- `stepName`/`stepIndex` → `scope.step('id', () => ...)` + `outcome.context.stepId`.
- Update Node `>= 18` → `>= 22` and replace UMD `<script>` tags with `<script type="module">` (`https://esm.sh/async-wave@3`).
