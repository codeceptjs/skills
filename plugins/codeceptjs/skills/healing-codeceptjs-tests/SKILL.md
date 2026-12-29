---
name: healing-codeceptjs-tests
description: >
  Use with debugging-codeceptjs-tests to write and verify CodeceptJS 4 Heal
  recipes for recurring flaky E2E steps.
---

# Heal flaky steps

## 1. Diagnose

Compare passing and failing traces with `debugging-codeceptjs-tests` and `codeceptjs-run-analysis`. Inspect the first failed step, arguments, error, URL and request. Reproduce manually. Fix selectors, waits and setup bugs directly. Never replay a possibly committed write.

## 2. Write the recipe

Import `./heal.js` from config. Merge `heal: { enabled: true, healLimit: 1 }` into `plugins`. Adapt routes and selectors.

### Network

Configure REST against the same app. Match the requested destination before retrying read-only navigation.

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

### Expired session

Configure `reader` via `codeceptjs-auth`. Tag only established reader sessions. Exclude auth tests.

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

### Expired fixture

Require worker isolation, teardown cleanup, 410 on expiry and conditional PUT support. Restore prerequisites only.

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

### Stopped server

Register the worker’s private Node HTTP server during bootstrap. Only restart after idle shutdown. Preserve crash logs.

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

### Other recoveries

- Stale index → poll for the fixture version within allowed lag, then search again.
- Dropped socket → reconnect and verify a fresh dashboard snapshot.
- Intercepted click → dismiss the known banner only if the target never received the click.

## 3. Verify

Keep recipes mutually exclusive. One attempt can try several. Keep `.prepare()` read-only. Throw on missing evidence. Returning false counts as success. `retryStep()` reuses original arguments.

```bash
env -u DEBUG npx codeceptjs run --debug --grep 'Catalog smoke'
DEBUG=codeceptjs:heal npx codeceptjs run --debug --grep 'Catalog smoke'
```

Healthy → zero heals. Transient → one recovery **and the next queued assertion runs**. Version 4.0.0-rc.1 can skip steps or hang after reporting success. Persistent or unrelated → fail. Report counts separately.
