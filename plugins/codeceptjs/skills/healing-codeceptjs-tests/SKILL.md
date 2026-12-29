---
name: healing-codeceptjs-tests
description: >
  Use with debugging-codeceptjs-tests to write, narrow or verify CodeceptJS 4
  Heal recipes for recurring flaky E2E steps.
---

# Healing flaky CodeceptJS steps

Identify the failure, restore its precondition, retry and verify.

## 1. Debug the unhealed failure

Use `codeceptjs-fundamentals` to check helpers, recipes and retries. Pause before failure with `debugging-codeceptjs-tests`. Compare traces via `codeceptjs-run-analysis` for arguments, error, URL and preceding request.

Prove recovery manually. Fix deterministic bugs directly. Never replay possibly committed writes.

## 2. Choose the smallest recovery

- **Connection reset** — probe readiness before retrying navigation. Rendered 503s may pass navigation.
- **Expired session** — restore identity via `codeceptjs-auth`. Exclude auth tests.
- **Expired fixture** — recreate worker-owned prerequisites idempotently. Register cleanup.
- **Stopped server** — preserve logs. Never restart shared or crashed services.
- **Stale index** — await fixture version within allowed lag.
- **Dropped socket** — reconnect and verify fresh data.
- **Intercepted click** — dismiss known banner only after confirming no click landed.

## 3. Register a focused recipe

Extend recipes or run `npx codeceptjs generate:heal`. Disable unrelated examples with `Heal.skip`. In `codecept.conf.js`, add `import './heal.js'` and merge `heal: { enabled: true, healLimit: 1 }` into `plugins` (one attempt per test).

**Network.** Configure REST against the same app. Adapt routes and selectors.

```js
import { Heal } from 'codeceptjs'

Heal('reopen catalog')
  .steps('amOnPage')
  .when(s => s.args[0] === '/catalog')
  .error(/ERR_CONNECTION_RESET|ECONNRESET/)
  .fix(async ({ I, error, retryStep }) => {
    if ((await I.sendGetRequest('/readyz')).status !== 200) throw error
    retryStep()
    I.seeElement('#catalog-ready')
  })
```

**Session.** Confirm expiry after redirect, then restore the tagged reader.

```js
Heal('restore reader')
  .steps('seeElement')
  .when(s => s.args[0] === '#reports-list')
  .url('/login')
  .prepare({ expired: ({ I }) => I.grabNumberOfVisibleElements('#session-expired') })
  .fix(async ({ I, test, expired, error, login, retryStep }) => {
    if (expired !== 1 || !test?.fullTitle().includes('@reports-reader')) throw error
    await login('reader')
    I.amOnPage('/reports')
    I.seeElement('[data-user="reader"][data-tenant="demo"]')
    retryStep()
  })
```

**Data.** Require worker isolation, 410 on expiry and conditional PUT support.

```js
Heal('restore catalog seed')
  .steps('seeElement')
  .when(s => s.args[0] === '#spring-seed')
  .url('/catalog')
  .fix(async ({ I, error, retryStep }) => {
    const path = '/test/fixtures/spring'
    if ((await I.sendGetRequest(path)).status !== 410) throw error
    const result = await I.sendPutRequest(path, { season: 'spring' }, { 'If-None-Match': '*' })
    if (result.status !== 201) throw error
    I.refreshPage()
    retryStep()
  })
```

**Server.** Call `registerPreview(server, port)` during bootstrap for a private Node HTTP server with idle shutdown.

```js
import { once } from 'node:events'

export function registerPreview(server, port) {
  let restarted = false
  Heal('restart preview')
    .steps('amOnPage')
    .when(s => s.args[0] === '/preview')
    .error(/ERR_CONNECTION_REFUSED|ECONNREFUSED/)
    .fix(async ({ I, error, retryStep }) => {
      if (server.listening || restarted) throw error
      restarted = true
      server.listen(port, '127.0.0.1')
      await once(server, 'listening', { signal: AbortSignal.timeout(3000) })
      retryStep()
      I.seeElement('#preview-ready')
    })
}
```

## 4. Check the recipe contract

Use unique `Heal` names. All filters must match.

- `.steps('click')` selects actor methods without `I.`. Arrays allow alternatives.
- `.when(step => step.args[0] === '/catalog')` checks the first argument synchronously.
- `.error()` matches message substrings, regexes or synchronous error predicates.
- `.grep()` filters available test titles.
- `.url()` matches current path/URL globs. After redirects, distinguish `/login` from requested `/reports`.
- `.prepare()` awaits read-only functions before URL filtering. The session example passes the banner count into `.fix()` as `expired`.
- Lower `.priority()` runs first. Several recipes can run per attempt.
- `.fix()` registers the recovery function. It receives support objects, `step`, `error`, `test`, `prevSteps` and prepared fields. **Throw on missing evidence.** Returning false counts as success.
- `retryStep()` repeats the failed step with its original arguments. Supplied arguments replace all. Avoid grabbers whose results matter.
- `.suggest()` supplies replacements CodeceptJS executes and reports. Redact secrets.

See `node_modules/codeceptjs/docs/heal.md`.

## 5. Verify with and without healing

Without `DEBUG`, `--debug` and `--verbose` suppress healing.

```bash
env -u DEBUG npx codeceptjs run --debug --grep 'Catalog smoke'
DEBUG=codeceptjs:heal npx codeceptjs run --debug --grep 'Catalog smoke'
npx codeceptjs run --grep 'Catalog smoke' --steps
```

**Verify the next assertion ran.** Version 4.0.0-rc.1 can skip steps or hang after reporting success. Investigate with `DEBUG=codeceptjs:heal,codeceptjs:recorder`.

Healthy runs need zero heals. Inject one transient fault and confirm one recovery in the Self-Healing Report. Persistent and unrelated failures must remain visible. Report clean, healed and failed counts separately.
