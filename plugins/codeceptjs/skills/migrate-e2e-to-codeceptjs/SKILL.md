---
name: migrate-e2e-to-codeceptjs
description: "Port an E2E (e2e.com) test suite to CodeceptJS 4 with scripted actions and AI only in assertions. Trigger when the project contains `e2e.config.{ts,mts,js,mjs}`, `e2e` or `@e2e-dev/*` in `devDependencies`, `tests/**/*.e2e.{ts,js}` files, imports from `e2e` or `@e2e-dev/web`, calls to `agent.act` / `agent.assert` / `agent.waitFor` / `agent.extract`, or an `.e2e/cache/` directory."
---

# Migrate E2E → CodeceptJS 4

Goal: every action is a scripted `I.*` step. AI only in assertions, via `I.decide`.

- Never replace `agent.act` with another AI action.
- Never guess clicks from the instruction. Read them from the trace and the cache.
- E2E docs: https://e2e.com/docs, or `node_modules/e2e/docs/`.

## 1. Inventory

- Run `codeceptjs-fundamentals` if CodeceptJS is already installed.
- Count `agent.act`, `agent.assert`, `agent.waitFor`, `agent.extract`, `screen.*`, `expect(`.
- Note targets, `test.setup` sessions, `credentials`, `secrets`, `services`, `test.extend` fixtures, project tools.
- Show the inventory before writing code.

## 2. Set up CodeceptJS beside E2E

- `npx codeceptjs init` → Playwright helper. Keep E2E installed until the end.
- Enable `strict: true` and the `Decision` helper.

```js
import { createOpenRouter } from '@openrouter/ai-sdk-provider'

const openrouter = createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY })

export const config = {
  tests: './tests/**/*_test.js',
  ai: {
    decisionModel: { model: openrouter.evaluationModel('typesafe/jev-1.13'), confidence: 0.8 },
  },
  helpers: {
    Playwright: { url: 'http://localhost:3000', browser: 'chromium', strict: true },
    Decision: {},
  },
}
```

| E2E config | CodeceptJS |
|---|---|
| target `app.url` | `helpers.Playwright.url` |
| `web({ browser: 'firefox' })` | `helpers.Playwright.browser` |
| `web({ viewport })` | `helpers.Playwright.windowSize: '1440x900'` |
| `app.command` | `webServer` |
| `services` | `bootstrap` / `teardown` |
| `retries` | `retry` |
| `workers` | `npx codeceptjs run-workers N` |
| `agents.*` | drop; `ai.decisionModel` for assertions |
| `mobile()` target | `Appium` helper, see `docs/mobile.md` |

## 3. Record the clicks

```sh
npx e2e run tests/cart.e2e.ts --trace on
npx e2e cache ls
```

- Runs that miss the cache call a paid model → ask before running the whole suite.
- Test fails → stop. Fix it in E2E or ask the user for the intended flow.
- No model access → use the existing `.e2e/cache/`, or walk the flow on the live page with `codeceptjs-exploration`.

Sources:

- `.e2e/results/<test>/trace.md` — instruction with its actions and screen changes. Read first.
- `.e2e/cache/*.json` → `payload.actions[]` — `name`, `target`, `value`. Match a file to its test by `payload.recordedFor.testId`, to the step by `callIndex` and the actions; the instruction is stored only as a digest.
- `payload.endAnchors` / `goneAnchors` — what appeared and disappeared. Candidates for `I.see` / `I.dontSee`.

No cache entry for a step → nothing visible changed, no check followed it, or CI ran read-only. Use the trace.

## 4. Compare clicks with the goal

| Finding | Do |
|---|---|
| Clicks match the goal | script them |
| Goal reached by another path | report, script the intended path |
| Extra clicks (closed banners, retries, scrolls) | drop if the test passes without them |
| Several paths fit the instruction | ask the user which one is under test |

## 5. Script the actions

| Recorded action | CodeceptJS 4 |
|---|---|
| `tap` | `I.click(locator, context)` |
| `doubleTap` / `secondaryTap` | `I.doubleClick` / `I.rightClick` |
| `hover` | `I.moveCursorTo` |
| `type` | `I.fillField(field, value)` |
| `typeSecret` | `I.fillField(field, secret(process.env.X))` |
| `press` / `pressKey` | `I.pressKey('Enter')` |
| `typeText` | `I.type('text')` |
| `select` | `I.selectOption(field, option)` |
| `check` | `I.checkOption` / `I.uncheckOption` by `checked` |
| `upload` | `I.attachFile(field, path)` |
| `drag` | `I.dragAndDrop(from, to)` |
| `scrollTo`, `scroll`, `scrollUntil` | drop; `I.scrollTo` if content loads on scroll |
| `navigate` | `I.amOnPage(url)` |
| `resize` | `I.resizeWindow(w, h)` |
| `switchTab` / `closeTab` | `I.switchToNextTab` / `I.closeCurrentTab` |
| `tapAt`, `hoverAt`, `dragAt` | find the element on the live page; `I.clickXY` only for canvas |
| `tool` | see below |

`tool` is a gap, one of:

- a project tool call → custom helper method
- a value read from the screen → `const code = await I.grabTextFrom(...)`
- a date → compute it in the test

| Target field | Locator |
|---|---|
| `name`, `text`, `placeholder` | semantic string: `I.click('Save')` |
| `role` + `name` | `{ role: 'button', name: 'Save' }` |
| `testId` | `[data-testid="save"]`, or `$save` with the `customLocator` plugin |
| `within` | context: `I.click('Edit', locate('tr').withText('Acme'))` |
| `position` | several matches → add a context |

Suggestions:

- Semantic string plus context first. Fall back to role, test id, CSS.
- `position` → don't copy the index. Find the region on the live page.
- Verify each locator with MCP `run_code`.
- `unique(value)` → plain variable in the test.
- Steps repeated across tests → page object.

## 6. Convert assertions

| E2E | CodeceptJS 4 |
|---|---|
| `agent.assert(statement)` | `I.decide(statement)` |
| several `agent.assert` in a row | `I.decide([a, b])` — one request |
| `agent.assert(..., { vision: true })` | `I.decideVisually(statement)`; the model must accept images |
| `agent.assert(..., { explore: true })` | scripted scroll or navigation, then `I.decide` |
| `agent.waitFor(condition)` | `I.waitForText` / `I.waitForElement`, then `I.decide` |
| `agent.extract(what, { schema })` | `I.grab*`; `I.extract(what, schema)` if there is no locator |
| `toHaveText`, `toContainText` | `I.seeTextEquals`, `I.see` |
| `toBeVisible` / `toBeHidden` | `I.seeElement` / `I.dontSeeElement` |
| `toHaveValue` / `toBeChecked` | `I.seeInField` / `I.seeCheckboxIsChecked` |
| `toHaveCount(n)` | `I.seeNumberOfVisibleElements(locator, n)` |
| `toHaveURL` / `toHaveTitle` | `I.seeInCurrentUrl` / `I.seeInTitle` |
| `toHaveScreenshot` | community helper, see `docs/community-helpers.md`; ask before adding one |

Suggestions:

- Statement contains a number, price, name or URL → `I.see*`.
- Statement describes meaning or layout → `I.decide`.
- `expect` retries, `I.decide` reads the page once → put a `waitFor*` before it.
- Test ends with `I.decide` only → add one `I.see*` if an exact value is on the page.
- Break the expected state once and run: `I.decide` must fail. Still passes → make the statement more specific.

## 7. Convert the rest

| E2E | CodeceptJS 4 |
|---|---|
| `describe` / `test` | `Feature` / `Scenario` |
| `tags: ['smoke']` | `.tag('@smoke')` |
| `beforeEach` / `beforeAll` | `Before` / `BeforeSuite` |
| `test.each` | `Data(...).Scenario(...)` |
| `test.setup` + `session: 'admin'` | `auth` plugin, see `codeceptjs-auth` |
| `credentials`, `secrets` | env variables + `secret()` |
| `test.extend` fixtures | page objects or custom helpers |
| `request.*` | `REST` helper |
| `screen.getByRole('button', 'Add').tap()` | `I.click('Add')` |
| `await` on actions | drop; keep on `grab*` and `extract` |

## 8. Verify

```sh
npx codeceptjs check
npx codeceptjs dry-run --steps
npx codeceptjs run --steps
grep -rnE "agent\.(act|assert|waitFor|extract)" tests --include='*_test.*'
```

- `grep` must print nothing.
- Run the suite twice. Steps must be identical.
- Failure → `debugging-codeceptjs-tests`. No `retry` masking.
- Don't enable AI healing (`heal` with `--ai`): it lets a model choose actions again.

## 9. Report and decommission

- Report: tests ported, tests whose recorded clicks didn't match the goal, tests waiting for an answer.
- After approval and green CI: remove `*.e2e.ts`, `e2e.config.*`, `.e2e/`, `e2e` and `@e2e-dev/*` packages, model keys used only by E2E.

## Related skills

- `writing-codeceptjs-tests` — verified steps on the live page
- `codeceptjs-exploration` — pick a locator
- `codeceptjs-auth` — sessions and roles
- `debugging-codeceptjs-tests` — fix failing ported tests
