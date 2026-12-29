---
name: healing-codeceptjs-tests
description: >
  Use with debugging-codeceptjs-tests to write, narrow, or verify CodeceptJS 4
  Heal recipes for recurring flaky E2E steps. Use for self-healing requests
  and diagnosed transient failures such as lost sessions, network interruptions,
  missing test fixtures, or a stopped test server.
---

# Healing flaky CodeceptJS steps

A recipe answers three questions. What proves this failure is the one we know? What restores the missing precondition? How do we prove the original step still works?

## 1. Debug the unhealed failure

- Use `codeceptjs-fundamentals` to identify the active helper, config, auth, fixtures, existing recipes and retry plugins. Check `setCommonPlugins()` and CI overrides. Count retries at the step, scenario and CI levels before adding recovery.
- Follow `debugging-codeceptjs-tests`. Reproduce the smallest scenario, pause just before the suspect step and inspect the live page. Compare failing and passing traces with `codeceptjs-run-analysis`. Capture the first failing actor method, arguments, error, current URL, preceding request and state that distinguishes this failure. Redact secrets.
- Prove the recovery manually in an isolated run. A successful rerun alone doesn't explain what changed. Fix deterministic problems directly, including stale selectors, missing readiness waits, broken auth checks and shared fixtures. Keep product regressions visible.
- Choose a recipe when the same transient condition recurs and a specific recovery preserves the scenario's intent. If the failed action might already have committed a payment, submission or deletion, stop. Check the outcome by operation ID before considering any replay.

## 2. Choose the smallest recovery

| Evidence from the failing run | Recovery and boundary |
|---|---|
| A read-only navigation loses its connection | Probe the expected service with a short deadline, then retry the exact route once. A rendered 503 page may leave `amOnPage` successful. Match the actual failing step and confirm the outage marker. |
| An established session redirects to sign-in | Confirm expiry and the original user and tenant. Use `codeceptjs-auth` to restore that role, verify identity, reopen the known protected route and retry a read. Exclude login, logout, access-control and expiry tests. |
| A worker's setup fixture expired | Verify ownership and absence by run and worker ID. Recreate the same prerequisite idempotently via the fixture factory, register cleanup, reload and retry. Never create the result the test was supposed to produce. |
| A private test server exited | Verify the worker owns the stopped process and capture its logs. Use the project's authorized supervisor once, wait for readiness with a deadline, then retry a safe read. Leave shared services and crashes caused by the scenario alone. |
| A search index trails a committed fixture | Compare the fixture version with the indexed version. Wait for that version within the allowed lag, then repeat the search. Preserve failures when testing indexing latency. |
| A websocket dropped during a read-only dashboard test | Confirm the disconnect, reconnect through the app, wait for a fresh subscription snapshot and retry the read. Skip this when reconnect behavior is under test. |
| A known third-party banner intercepted a specific click | Verify the banner is present and the click never reached its target. Dismiss that banner, wait for it to disappear and retry. Leave application dialogs intact. |

## 3. Register a focused recipe

Look for `Heal(` and the recipe import in the active config. Extend the existing file. For a new one, add `import './heal.js'` in `codecept.conf.js` (follow local TS conventions) and merge `heal: { enabled: true, healLimit: 1 }` into `plugins`. Start with one attempt per test. Preserve existing limits unless tuning them is part of the task.

`npx codeceptjs generate:heal` optionally scaffolds `heal.js` or `heal.ts`. Review the generated AI and click-and-type examples before importing. Remove or disable unrelated examples with `Heal.skip`. See `node_modules/codeceptjs/docs/heal.md` and the installed `lib/heal.js` and `lib/plugin/heal.js` for version-specific behavior.

Use the examples independently. Replace routes, errors and markers with observed values. The first expects a project support object named `catalog` with a bounded readiness probe that rejects on timeout.

```js
import { Heal } from 'codeceptjs'

Heal('reopen catalog after connection reset')
  .steps('amOnPage')
  .when(step => step.args[0] === '/catalog')
  .error(/ERR_CONNECTION_RESET|ECONNRESET/)
  .fix(async ({ catalog, retryStep, I }) => {
    await catalog.waitUntilReady(3000)
    retryStep()
    I.seeElement('[data-testid="catalog-ready"]')
  })
```

For a session, match the **current** login page and an explicit expiry marker. Here the reader scenario always uses one tenant, the `auth` plugin validates cached sessions, and the page exposes an identity marker.

```js
import { Heal } from 'codeceptjs'

Heal('restore reader on reports')
  .steps('seeElement')
  .when(step => step.args[0] === '#reports-list')
  .url('/login')
  .prepare({ expiredBanner: ({ I }) => I.grabNumberOfVisibleElements('#session-expired') })
  .fix(async ({ expiredBanner, test, error, login, I, retryStep }) => {
    if (expiredBanner !== 1 || !test?.fullTitle().includes('@reports-reader')) throw error
    await login('reader')
    I.amOnPage('/reports')
    I.seeElement('[data-user="reader"][data-tenant="demo"]')
    retryStep()
  })
```

For test data, use the worker's fixture registry as the source of truth. Here a setup-only helper throws a specific error before the UI flow starts. The project supplies `fixtures`, including a create-if-absent operation that records cleanup and rejects conflicting ownership.

```js
import { Heal } from 'codeceptjs'

Heal('restore expired catalog seed')
  .steps('openSeededCatalog')
  .when(step => step.args[0] === 'spring')
  .error(/CATALOG_SEED_EXPIRED/)
  .fix(async ({ fixtures, step, error, retryStep }) => {
    const seed = await fixtures.expiredSeedForCurrentWorker(step.args[0])
    if (!seed) throw error
    await fixtures.ensureSeedWithCleanup(seed)
    retryStep()
  })
```

For a stopped server, use a project fixture with an explicit ownership check and a once-per-worker restart guard. The project supplies these support methods. If the harness lacks that control, handle startup in the test environment.

```js
import { Heal } from 'codeceptjs'

Heal('recover worker preview server')
  .steps('amOnPage')
  .when(step => step.args[0] === '/preview')
  .error(/ERR_CONNECTION_REFUSED|ECONNREFUSED/)
  .fix(async ({ preview, error, retryStep, I }) => {
    if (!(await preview.isOwnIdleProcessStopped())) throw error
    await preview.restartOnceAndWaitUntilReady(5000)
    retryStep()
    I.seeElement('#preview-ready')
  })
```

## 4. Check the recipe contract

- Use unique names. `.steps()` matches actor method titles. Keep `.when()` and `.error()` predicates synchronous. `.url()` matches the current path or URL, which may be the previous page after failed navigation. Use `step.args` for the intended destination.
- Keep `.prepare()` read-only. Matching recipes share prepared keys and preparation can run before URL filtering. Missing evidence must fail closed. Use explicit ownership checks inside `.fix()` before mutations, even with `.grep()` title filtering.
- Lower `.priority()` values run first. Multiple matching recipes can run within one healing attempt. Keep mutating recipes mutually exclusive. `healLimit` alone can't prevent duplicate side effects.
- A `.fix()` that finishes without error counts as healed. **Throw on a failed guard.** A bare return or `return false` can hide the failure. Queue `retryStep()` with the original arguments or perform a verified equivalent. `retryStep(...args)` replaces the entire argument list. Preserve downstream assertions. Avoid healing a grabber whose return value the caller needs.
- Use `.suggest()` only for executable replacement candidates intended for the suggestions report. CodeceptJS runs those candidates. Keep credentials and sensitive page data out of snippets and logs.

## 5. Verify with and without healing

With the plugin enabled, compare the same isolated scenario and fault. In this version `--debug` and `--verbose` suppress healing when `DEBUG` is unset. Setting `DEBUG` enables the plugin in debug mode.

```bash
env -u DEBUG npx codeceptjs run --debug --grep 'Catalog smoke'
DEBUG=codeceptjs:heal npx codeceptjs run --debug --grep 'Catalog smoke'
npx codeceptjs run --grep 'Catalog smoke' --steps
```

**Verify continuation explicitly.** Check the trace for an independent assertion queued after the failing step. In a local 4.0.0-rc.1 reproduction the runner printed “Code healed successfully” but skipped a queued step or stalled. If that happens, disable the recipe, keep the minimal reproduction and investigate with `DEBUG=codeceptjs:heal,codeceptjs:recorder`. Don't accept a green summary alone.

1. Healthy run → no recipe fires.
2. Reproduce the known fault once in a disposable fixture → baseline fails, enabled run heals once, original assertion and subsequent steps pass. Check the recipe name and Self-Healing Report.
3. Keep the dependency down or remove the expected result → the test still fails within the budget. Change the route, role or error → unrelated failures stay red and trigger no mutation.
4. Repeat under the original CI or worker conditions when relevant. Report clean passes, healed passes and failures separately, with the evidence, files changed and any cases you couldn't run. Frequent healing is a reason to debug the underlying cause again.
