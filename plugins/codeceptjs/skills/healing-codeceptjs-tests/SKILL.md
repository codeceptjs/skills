---
name: healing-codeceptjs-tests
description: >
  Use with debugging-codeceptjs-tests to write and verify CodeceptJS 4 Heal
  recipes for recurring flaky E2E steps and transient environment failures.
---

# Heal flaky steps

## 1. Debug first

Use `debugging-codeceptjs-tests` and `codeceptjs-run-analysis` to compare passing and failing traces. Identify the first failed step, arguments, error, URL and evidence of a transient cause. Reproduce the recovery manually. Fix broken selectors, missing waits and setup bugs directly.

## 2. Restore one precondition

| Evidence | Recovery before retry |
|---|---|
| Connection reset on read-only navigation | Probe readiness with a deadline. Match the destination in `step.args` since navigation may leave the previous URL. |
| Redirect to `/login` with expiry banner | Restore the same role via `codeceptjs-auth`, verify tenant and identity, reopen the protected route. Exclude auth tests. |
| Expired setup fixture | Verify run and worker ownership. Recreate the missing seed idempotently and register cleanup. Never create the expected test result. |
| Worker’s private server stopped | Capture logs. Use its supervisor to restart once and await readiness. Exclude shared services and test-induced crashes. |
| Search index behind fixture version | Poll for that version within the allowed lag. |
| Dashboard socket disconnected | Reconnect through the app and verify a fresh snapshot. |
| Known banner intercepted click | Dismiss it only if the click never reached its target. |

Never replay a potentially committed write or heal behavior under test.

## 3. Write the recipe

Extend the existing recipes or add `import './heal.js'` to the config and merge `heal: { enabled: true, healLimit: 1 }` into `plugins`.

This example uses a browser helper and the REST helper pointed at the same app. Adapt the routes and selector. The readiness endpoint must return 200 only when ready.

```js
import { Heal } from 'codeceptjs'

Heal('reopen catalog after connection reset')
  .steps('amOnPage')
  .when(step => step.args[0] === '/catalog')
  .error(/ERR_CONNECTION_RESET|ECONNRESET/)
  .fix(async ({ I, error, retryStep }) => {
    const response = await I.sendGetRequest('/readyz')
    if (response.status !== 200) throw error
    retryStep()
    I.seeElement('[data-testid="catalog-ready"]')
  })
```

Use `.url()` for the current page and `.prepare()` for read-only evidence. Inside `.fix()`, throw on missing evidence. Returning false counts as success. `retryStep()` reuses the original arguments. Keep recipes mutually exclusive since one attempt can try several. See `node_modules/codeceptjs/docs/heal.md`.

## 4. Verify

Compare the same fault with healing suppressed and enabled.

```bash
env -u DEBUG npx codeceptjs run --debug --grep 'Catalog smoke'
DEBUG=codeceptjs:heal npx codeceptjs run --debug --grep 'Catalog smoke'
```

- Healthy run → zero heals.
- Transient fault → baseline fails, enabled run heals once. Verify the next queued assertion actually ran. In 4.0.0-rc.1 a successful healing message can precede skipped steps or a hang.
- Persistent or unrelated fault → test still fails. Report clean passes, healed passes and failures separately.
