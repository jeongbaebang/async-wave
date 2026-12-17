<div align="center">
  <img src="assets/async-wave.png" alt="async-wave logo" width="160" height="160" style="border-radius: 32px;" />
  <h1>async-wave</h1>
  <p>Zero-dependency scoped async runner with composite <code>AbortSignal</code> cancellation, timeouts, <code>latest</code>/<code>drop</code> concurrency control, minifier-safe step diagnostics, and an optional React hook.</p>

  <p>
    <a href="https://www.npmjs.com/package/async-wave"><img src="https://img.shields.io/npm/v/async-wave.svg" alt="npm version" /></a>
    <img src="https://img.shields.io/badge/gzip-~3.3_kB-blue.svg" alt="core ESM gzip size ~3.3 kB" />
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
    <a href="#install--30-second-quick-start">Quick Start</a> ·
    <a href="#why-v3--when-to-use-vs-native">When to Use</a> ·
    <a href="#core-concepts">Core Concepts</a> ·
    <a href="#recipes">Recipes</a> ·
    <a href="#api-reference">API Reference</a> ·
    <a href="#migration-guide-v2--v3">Migration</a>
  </p>
</div>

## Install & 30-Second Quick Start

Requires `Node.js >= 22`. Ships ESM and CJS (`async-wave` + optional `async-wave/react`).

```bash
pnpm add async-wave
# or npm install async-wave
# or yarn add async-wave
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
</script>
```

</details>

### 1. Multi-step scoped run (`asyncWave`)

```ts
import { asyncWave } from 'async-wave';

const outcome = await asyncWave(
  async (scope) => {
    const res = await scope.step('fetchUser', async () => {
      const r = await fetch(`/api/users/${userId}`, { signal: scope.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r;
    });
    return scope.step('parseJson', () => res.json() as Promise<User>);
  },
  { signal: externalController.signal, timeout: 5000 },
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

### 2. Concurrency control (`createWaveRunner`)

```ts
import { createWaveRunner } from 'async-wave';

const searchRunner = createWaveRunner({ mode: 'latest', timeout: 5000 });
const unsubscribe = searchRunner.subscribe((isRunning) => {
  spinner.hidden = !isRunning;
});

const outcome = await searchRunner.run(async (scope) => {
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
    signal: scope.signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<SearchItem[]>;
});
```

### 3. React hook (`async-wave/react`)

```tsx
'use client';

import { useWaveRunner } from 'async-wave/react';

export function PayButton() {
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

## Why v3 & When to Use (vs Native)

Node 22+ and modern browsers already ship `AbortSignal.any()` and `AbortSignal.timeout()`. Use native primitives directly when they are enough; reach for `async-wave` when you need the orchestration layer around them.

| Need | Native (`AbortSignal.any` + `async/await`) | `async-wave` v3 |
| --- | --- | --- |
| Single `fetch()` with one timeout | **Use native** — 3 lines, zero dependency | Overkill |
| Caching, deduplication, background refetch, retries | **Use TanStack Query / `ky` / `p-retry`** | Out of scope (compose via bridge when step telemetry is needed) |
| Distinguish user abort vs timeout vs runtime error without string checks | Manual controller bookkeeping + `try/catch` branching | Built-in `WaveOutcome<T>` (`ok` \| `aborted` \| `timeout` \| `error`) |
| Flicker-free `latest` search or same-tick `drop` rapid-click lock | Manual `AbortController` refs, race guards, and loading flags | `createWaveRunner({ mode })` + `subscribe()` |
| Minifier-safe failed step telemetry (`stepId`) without mutating errors | Manual `let step` mutation + breaks on parallel `Promise.all` | `scope.step(id, () => ...)` with `WeakMap` + active-step snapshot |
| Sibling I/O cleanup on `Promise.all` failure | Manual `AbortController` + `catch` cleanup | Uncaught scope error automatically aborts `scope.signal` |
| Cross-realm `AbortSignal` (`node:vm`, iframes) | `AbortSignal.any` can throw `TypeError` across realms | Structural duck-typing + internal `AbortController` |
| React 18/19 SSR & StrictMode lifecycle binding | Manual `useRef` + `useEffect` cleanup + `useState` | `useWaveRunner({ mode })` via `useSyncExternalStore` |

## Core Concepts

### Composite `scope.signal` & Cause Separation

Every run creates a fresh internal `AbortController` exposed as `scope.signal`. It aborts automatically on any of:
- external `options.signal` abort
- `runner.abort(reason)` or `latest` superseding an older run
- `timeout` expiration
- uncaught runtime error exiting the scope (cleans up sibling `fetch()` calls in `Promise.all` without changing `status: 'error'`; normal `status: 'ok'` leaves `scope.signal` open so streaming `Response` bodies keep working)

Because causes are tracked internally with first-writer-wins semantics, `outcome.status` never relies on parsing `error.name === 'AbortError'` strings:
- External/runner cancellation → `{ status: 'aborted', reason, context }` (even with custom `reason` values)
- `options.timeout` or runner default `timeout` → `{ status: 'timeout', error: TimeoutError, context }`
- Thrown/rejected runtime error → `{ status: 'error', error, context }`

> [!NOTE]
> Passing `AbortSignal.timeout(ms)` into `options.signal` arrives through the external `signal` path and therefore resolves as `'aborted'`. Use `options.timeout` (or `createWaveRunner({ mode, timeout })`) to classify expirations as `'timeout'`.

### Minifier-Safe `scope.step(id, () => ...)` Diagnostics

`scope.step(id, fn)` takes a 0-argument callback so you always reuse `scope.signal` from the enclosing scope and your diagnostic `stepId` survives production minification. Keep `if (!res.ok) throw ...` **inside** the step callback so HTTP errors carry `stepId`.

- **`WeakMap` tagging**: Object and function errors are tagged in a `WeakMap` without mutating them. Original references, `instanceof`, `err.code`, and `Object.freeze(err)` remain untouched. Innermost failing steps win in nested `step()` calls.
- **Honest `{}` on primitives**: Throwing primitives (`'bad'`, `404`, `null`) returns `context: {}` instead of risking false attribution.
- **Parallel & nested cancellation guard**: On abort or timeout, `stepId` is captured **only when exactly one step is active**. Cancelling while multiple parallel or nested steps are active returns `context: {}` rather than guessing an arbitrary step.
- **Stale `'ok'` suppression**: Even if user code catches an abort/timeout in `try/catch` and returns a fallback value, `async-wave` re-checks cancellation and returns `'aborted'` or `'timeout'`.
- **When to omit `scope.step`**: For single-step requests where `stepId` is never logged, write plain `await fetch(..., { signal: scope.signal })` directly inside the callback.

> [!TIP]
> To avoid repeating `if (!res.ok) throw ...` blocks inside multi-step `scope.step()` calls, keep a 4-line app helper:
>
> ```ts
> async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
>   const res = await fetch(url, init);
>   if (!res.ok) throw new Error(`HTTP ${res.status}`);
>   return res;
> }
> // Usage: const res = await scope.step('searchApi', () => fetchOk(url, { signal: scope.signal }));
> ```

### Concurrency Runner State Machine (`latest` & `drop`)

```text
         Pre-flight pass → commit active run → notify(true)
  [Idle] ──────────────────────────────────────────────────► [Busy]
    ▲                                                          │  ▲
    │  active run settles → unlock → notify(false)             │  │ latest: commit next run → abort previous (no notify)
    │  or abort / ext signal / timeout → unlock → notify(false)│  │ drop:   same-tick { status: 'dropped' }
    └──────────────────────────────────────────────────────────┘  └──────────────────────────┘
```

- **`latest`**: Commits the next run before aborting the previous controller. `isRunning` stays `true` with zero flicker while requests overlap, and superseded runs never clear the active lock.
- **`drop`**: Rejects concurrent calls on the same tick with `{ status: 'dropped' }` without invoking their callback. Releases the lock synchronously on `runner.abort()`, external `signal` abort, and `timeout` (and on settle for `ok`/`error`), so same-tick retries immediately after cancellation never falsely drop.
- **`subscribe(listener)`**: Notifies `(isRunning: boolean) => void` only on idle ↔ busy transitions. Listeners iterate over a snapshot with per-listener `try/catch` isolation and mid-emission unsubscribe checks so a failing or mutating subscriber cannot break other subscribers or lock release.
- **`abort(reason?)`**: Synchronously clears the active lock, aborts the in-flight controller, and notifies `false` if no re-entrant `run()` started during the abort callback. The runner instance stays reusable.

### 4-Step Pre-flight Contract (Zero Side Effects)

Before changing runner state, `runner.run(fn, options)` evaluates in strict order:

1. **Validate inputs**: Non-function `fn`, non-plain-object `options` (including accidentally passing an `AbortSignal` directly as the second argument), non-`AbortSignal` `options.signal` (for example passing an `AbortController`), or `timeout` outside `(0, 2_147_483_647]` → returns `{ status: 'error', error: TypeError | RangeError, context: {} }` without touching an active run.
2. **Check pre-aborted external `signal`**: If `options.signal.aborted === true` → returns `{ status: 'aborted', reason, context: {} }` without cancelling an active `'latest'` run or returning `'dropped'`.
3. **Apply `drop` lock**: If `mode === 'drop'` and busy → immediately returns `{ status: 'dropped' }`.
4. **Commit & execute**: Transitions state and runs `fn(scope)`.

Static configuration errors in `createWaveRunner(options)` (invalid `mode` or `timeout`) and `useWaveRunner(options)` (non-object options, invalid `mode`, or passing `timeout`) throw synchronously (`TypeError` / `RangeError`).

### Non-Goals

- **Killing non-abortable JS execution**: `async-wave` races the top-level `fn(scope)` promise against cancellation so non-abortable `await`s never hang callers or deadlock `drop` mode. However, JavaScript cannot preemptively terminate remaining synchronous/async side effects in an uncooperative body — always pass `scope.signal` to `fetch()` and timers.
- **Caching, deduplication, or retries**: Use TanStack Query, `ky`, or `p-retry`, and bridge `async-wave` inside `queryFn` / `mutationFn` only when multi-step `stepId` diagnostics or runner concurrency add value.

## Recipes

### 1. Search Input (`latest`, flicker-free)

```ts
import { createWaveRunner } from 'async-wave';

const searchRunner = createWaveRunner({ mode: 'latest', timeout: 4000 });
searchRunner.subscribe((isRunning) => {
  searchSpinner.hidden = !isRunning;
});

async function onSearchInput(query: string) {
  if (!query.trim()) {
    searchRunner.abort();
    renderResults([]);
    return;
  }

  const outcome = await searchRunner.run(async (scope) => {
    const res = await scope.step('searchApi', async () => {
      const r = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
        signal: scope.signal,
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r;
    });
    return scope.step('parse', () => res.json() as Promise<SearchHit[]>);
  });

  if (outcome.status === 'ok') {
    renderResults(outcome.data);
  } else if (outcome.status === 'timeout' || outcome.status === 'error') {
    showBanner(`Search failed at ${outcome.context.stepId ?? 'request'}`);
  }
}
```

### 2. Payment / Save Button (`drop`, rapid-click guard)

```ts
import { createWaveRunner } from 'async-wave';

const checkoutRunner = createWaveRunner({ mode: 'drop', timeout: 10_000 });

async function submitPayment(payload: PaymentInput) {
  const outcome = await checkoutRunner.run(async (scope) => {
    const res = await scope.step('authorize', async () => {
      const r = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: scope.signal,
      });
      if (!r.ok) throw new Error(`Payment failed (${r.status})`);
      return r;
    });
    return scope.step('parseReceipt', () => res.json() as Promise<Receipt>);
  });

  if (outcome.status === 'dropped') return; // Duplicate click ignored on the same tick
  if (outcome.status === 'ok') return openReceipt(outcome.data);
  if (outcome.status === 'timeout') return showRetryDialog('Payment timed out');
  if (outcome.status === 'error') reportPaymentError(outcome.error, outcome.context);
}
```

### 3. Integrating with TanStack Query & Toast Notifications

`unwrapWave` is intentionally not exported from core. Pick the right boundary for each ecosystem:

```ts
import { asyncWave, type WaveOutcome } from 'async-wave';

// (a) Single request + timeout in TanStack Query → native 1-liner wins
useQuery({
  queryKey: ['user', id],
  queryFn: ({ signal }) =>
    fetchUser(id, AbortSignal.any([signal, AbortSignal.timeout(5000)])),
});

// (b) Multi-step query/mutation where stepId telemetry matters → 4-line throwing bridge
function unwrapWithLog<T>(outcome: WaveOutcome<T>): T {
  if (outcome.status === 'ok') return outcome.data;
  if (outcome.status !== 'aborted') reportStepFailure(outcome.context.stepId, outcome.error);
  throw outcome.status === 'aborted' ? outcome.reason : outcome.error;
}

useMutation({
  mutationFn: (input: ProfileInput) =>
    asyncWave((scope) => multiStepProfileUpdate(input, scope), { timeout: 8000 }).then(
      unwrapWithLog,
    ),
});

// (c) Toast notifications → guard rapid clicks before toast.loading and branch on outcome.status
async function handleSave(formData: FormData) {
  if (saveRunner.isRunning) return;
  const toastId = toast.loading('Saving...');
  const outcome = await saveRunner.run((scope) => saveProfile(formData, scope), {
    timeout: 5000,
  });

  if (outcome.status === 'ok') {
    toast.success('Saved', { id: toastId });
  } else if (outcome.status === 'aborted' || outcome.status === 'dropped') {
    toast.dismiss(toastId);
  } else {
    toast.error(`Save failed (${outcome.context.stepId ?? outcome.status})`, {
      id: toastId,
    });
  }
}
```

### 4. Module-Shared Runner + `subscribe()` (Vanilla / React)

`runner.subscribe` is a stable bound closure, so React components can subscribe to a module-shared runner in a single line via `useSyncExternalStore` (no extra hook required):

```ts
import { useSyncExternalStore } from 'react';
import { createWaveRunner } from 'async-wave';

export const syncRunner = createWaveRunner({ mode: 'drop', timeout: 15_000 });

// Vanilla / store subscription
const unsubscribe = syncRunner.subscribe((isRunning) => {
  appStore.setState({ isSyncing: isRunning });
});

// React component binding (SSR-safe)
export function SyncIndicator() {
  const isSyncing = useSyncExternalStore(
    syncRunner.subscribe,
    () => syncRunner.isRunning,
    () => false,
  );
  return isSyncing ? <span>Syncing...</span> : null;
}
```

### 5. Next.js App Router + React 19 (`async-wave/react`)

`async-wave/react` ships with a top-level `'use client';` directive, re-exports core TypeScript types (`WaveRunner`, `WaveOutcome`, `DropWaveOutcome`, `WaveScope`, etc.), uses `useSyncExternalStore` with an SSR-safe `getServerSnapshot: () => false`, and aborts in-flight work on unmount (including React StrictMode double mount and parent→child effects).

```tsx
'use client';

import { useState } from 'react';
import { useWaveRunner } from 'async-wave/react';

export function LiveSearch() {
  const [items, setItems] = useState<string[]>([]);
  const { run, abort, isRunning } = useWaveRunner({ mode: 'latest' });

  const handleChange = async (value: string) => {
    if (!value) {
      abort();
      setItems([]);
      return;
    }

    const outcome = await run(
      async (scope) => {
        const res = await fetch(`/api/suggest?q=${encodeURIComponent(value)}`, {
          signal: scope.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<string[]>;
      },
      { timeout: 3000 },
    );

    if (outcome.status === 'ok') {
      setItems(outcome.data);
    }
  };

  return (
    <div>
      <input onChange={(e) => void handleChange(e.target.value)} />
      {isRunning && <span>Searching...</span>}
      <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
    </div>
  );
}
```

## API Reference

### `asyncWave<T>(fn, options?)`

- `fn: (scope: WaveScope) => T | PromiseLike<T>`
- `options?: WaveOptions` (`{ signal?: AbortSignal | undefined; timeout?: number | undefined }`, `timeout` in `(0, 2_147_483_647]`)
- **Returns**: `Promise<WaveOutcome<T>>` (never rejects)

### `createWaveRunner<M>(options)`

- `options: WaveRunnerOptions<M>` (`{ mode: 'latest' | 'drop'; timeout?: number | undefined }`)
- Throws `TypeError` / `RangeError` synchronously on invalid static options.
- **Returns**: `WaveRunner<M>`:
  - `readonly isRunning: boolean`
  - `run<T>(fn, options?): Promise<M extends 'drop' ? DropWaveOutcome<T> : WaveOutcome<T>>`
  - `abort(reason?: unknown): void`
  - `subscribe(listener: (isRunning: boolean) => void): () => void`

> [!IMPORTANT]
> Pass an inline literal (`createWaveRunner({ mode: 'latest' })`) or `satisfies WaveRunnerOptions` so `run()` narrows to 4-state `WaveOutcome<T>`. Annotating a variable as `const opts: WaveRunnerOptions = { mode: 'latest' }` widens `M` to `'latest' | 'drop'`, causing `run()` to distribute to `DropWaveOutcome<T>`.

### `useWaveRunner<M>(options)` (`async-wave/react`)

- `options: UseWaveRunnerOptions<M>` (`{ mode: M }`, fixed on mount; passing `timeout` throws `TypeError` — pass `timeout` per call to `run(fn, { timeout })`)
- **Returns**: `UseWaveRunnerResult<M>` (`{ readonly run, readonly abort, readonly isRunning }`)
- Also re-exports `WaveRunner`, `WaveOutcome`, `DropWaveOutcome`, `WaveErrorContext`, `WaveOptions`, `WaveRunnerMode`, and `WaveScope` types (0 B runtime cost).

### Key Types

| Type | Definition |
| --- | --- |
| `WaveErrorContext` | `{ stepId?: string }` |
| `WaveOutcome<T>` | `{ status: 'ok'; data: T } \| { status: 'aborted'; reason: unknown; context: WaveErrorContext } \| { status: 'timeout'; error: Error; context: WaveErrorContext } \| { status: 'error'; error: unknown; context: WaveErrorContext }` |
| `DropWaveOutcome<T>` | `WaveOutcome<T> \| { status: 'dropped' }` |
| `WaveScope` | `{ readonly signal: AbortSignal; step<T>(id: string, fn: () => T | PromiseLike<T>): Promise<T> }` |
| `WaveOptions` | `{ signal?: AbortSignal \| undefined; timeout?: number \| undefined }` |
| `WaveRunnerMode` | `'latest' \| 'drop'` |
| `WaveRunnerOptions<M>` | `{ mode: M; timeout?: number \| undefined }` |
| `WaveRunningListener` | `(isRunning: boolean) => void` |
| `WaveRunner<M>` | `{ readonly isRunning: boolean; run<T>(fn, options?): Promise<...>; abort(reason?): void; subscribe(listener): () => void }` |
| `UseWaveRunnerOptions<M>` | `{ mode: M }` (`async-wave/react`) |
| `UseWaveRunnerResult<M>` | `{ readonly run: WaveRunner<M>['run']; readonly abort: WaveRunner<M>['abort']; readonly isRunning: boolean }` (`async-wave/react`) |

## Migration Guide (v2 → v3)

### Breaking Changes Checklist

- [ ] **Node.js `>= 22`** required (was `>= 18`).
- [ ] **`tasks[]` tuple API removed**: pass a scoped callback `async (scope) => { ... }` instead of `[initial, fn1, fn2]`.
- [ ] **Lifecycle hooks removed**: `onBefore`, `onSuccess`, `onError`, `onAbort`, `onSettled` are replaced by non-throwing `WaveOutcome<T>` branching and `createWaveRunner().subscribe()`.
- [ ] **Never-reject return contract**: `asyncWave()` no longer throws on failure/abort/timeout; check `outcome.status` (or use a call-site bridge for TanStack Query).
- [ ] **Minifier-safe diagnostics**: `{ phase, stepIndex, stepName }` is replaced by explicit `scope.step('id', () => ...)` and `outcome.context.stepId`.
- [ ] **UMD bundle removed**: `dist/index.umd.js`, `unpkg`, and `jsdelivr` fields are gone. Use ESM CDN (`https://esm.sh/async-wave@3`) in browsers without a bundler.

### Before (v2) → After (v3)

```ts
// v2
const controller = new AbortController();
const user = await asyncWave(
  [() => fetch(`/api/users/${id}`, { signal: controller.signal }), (r) => r.json()],
  {
    signal: controller.signal,
    timeout: 5000,
    onBefore: () => setLoading(true),
    onError: (err, { stepName }) => {
      reportError(stepName, err);
      throw err;
    },
    onAbort: () => {},
    onSettled: () => setLoading(false),
  },
);
```

```ts
// v3
const runner = createWaveRunner({ mode: 'latest', timeout: 5000 });
runner.subscribe((isRunning) => setLoading(isRunning));

const outcome = await runner.run(async (scope) => {
  const res = await scope.step('fetchUser', async () => {
    const r = await fetch(`/api/users/${id}`, { signal: scope.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r;
  });
  return scope.step('parseJson', () => res.json() as Promise<User>);
});

if (outcome.status === 'ok') {
  renderUser(outcome.data);
} else if (outcome.status === 'timeout' || outcome.status === 'error') {
  reportError(outcome.context.stepId, outcome.error);
}
```

## License

[MIT](./LICENSE)
