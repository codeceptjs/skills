---
name: writing-property-based-tests
description: >
  Use when adding property-based testing to a CodeceptJS 4 project or writing a
  property — a rule about the whole app (dialogs can be closed, tabs select,
  forms explain errors, no console errors) checked in the background after the
  steps of every existing test. Covers the `properties` plugin, `Property()`
  with `.when()` / `.check()`, element functions, Decision checks, request
  side-checks with BrowserRequest and reading the report. Trigger on property, invariant, "check on
  every page", "always true", "never happens", accessibility rules, Bombadil.
---

# Writing Property-Based Tests in CodeceptJS

A test checks what its author thought of. A **property** is a rule about the whole application, written once in `./properties/*.js` and checked by the `properties` plugin after the steps of every test that change the page. Existing tests become the input; properties are extra assertions running beside them. Violations are reported, never fail a test unless `failOn` says so.

Full reference: `node_modules/codeceptjs/docs/property-based-testing.md`. Element functions: `docs/element-based-testing.md`.

## Workflow

1. **Fundamentals first** — run `codeceptjs-fundamentals`: web helper, base URL, existing plugins, whether `BrowserRequest` is enabled.
2. **Enable the plugin and get the defaults:**
   ```
   npx codeceptjs generate:properties
   ```
   Creates `./properties/` with one file per default property and prints the config to add (`plugins.properties: { enabled: true, specs: './properties/*.js' }`). Read them — they are the best examples. Delete what doesn't apply to the app.
3. **Find rules worth checking** — look at the app with `codeceptjs-exploration`: which widgets repeat (dialogs, tabs, forms, tables, toasts)? What must always hold for them? Ask the user which rules matter; don't invent business rules.
4. **Write each property** — one file per rule, shape below.
5. **Run the existing suite with the plugin** and read the report (see *Verify*).
6. **Fix false positives in the property, not in the tests.** A property that fires on a correct page is a wrong property.

## Shape

```js
Property('a rule, as a sentence')
  .when(({ step, url, I, helper }) => /* where it applies */)
  .check(({ when, I, step, helper, history }) => /* what must hold */)
```

- **`.when()` runs after the step** and narrows *where* the property applies: by step (`step.name`, `step.args`, `step.element` — the element the step acted on), by `url`, and by elements on the page.
- **What `.when()` returns is what `.check()` gets as `when`.** Falsy or an empty array → the check doesn't run and isn't counted. An array → the check runs **once per item**, and a violation names the item (`#2: …`).
- **`.check()` asserts** with `I.see*` / `I.dontSee*` / `I.grab*` + `assert`, element functions, or `I.decide*`. The first failed assertion is a violation; the rest of the check is skipped, like `tryTo`.
- Properties only **observe**. `I` inside a property has only `see*`, `dontSee*`, `grab*`, `wait*`, `expect*`, `decide*`; `I.click` is a property error.

Checks run after `amOnPage`, `click` and `fillField` only. For keyboard rules add `pressKey` to the plugin's `steps` option.

## Element properties — find in `.when()`, assert in `.check()`

Grab the containers in `.when()`, assert inside each one with the functions from `codeceptjs/els`. They take a `WebElement`, an array of them, or a root element plus a locator to search inside it. Never loop by hand, never `forEach` over `when`.

```js
import { expectElement, expectAnyElement, expectAllElements } from 'codeceptjs/els'

Property('every dialog offers Close or Cancel')
  .when(({ I }) => I.grabWebElements({ role: 'dialog' }))
  .check(({ when: dialog }) =>
    expectAnyElement(dialog, 'button', async button => /close|cancel/i.test(await button.getText())))

Property('table cells are not empty')
  .when(({ I }) => I.grabWebElements({ role: 'table' }))
  .check(({ when: table }) => expectAllElements(table, 'td', async cell => !!(await cell.getText()).trim()))

Property('a clicked tab becomes selected')
  .when(({ step }) => step.name === 'click' && step.element?.attrs?.role === 'tab' && step.element)
  .check(({ when: tab }) => expectElement(tab, async el => (await el.getAttribute('aria-selected')) === 'true'))
```

Prefer ARIA locators (`{ role: 'dialog' }`); CSS / XPath where ARIA can't express it.

## Page properties — assert with `I`

```js
import assert from 'assert'

Property('at most one modal dialog is open').check(async ({ I }) => {
  const dialogs = await I.grabNumberOfVisibleElements({ role: 'dialog' })
  assert.ok(dialogs <= 1, `${dialogs} dialogs are open`)
})
```

"Either/or" rules: `grab*` + `assert`, or `tryTo` around strict `see*` commands.

## Judgement calls — Decision helper

When a rule needs judgement (labels readable, error message explains the problem), find the place with `.when()` and let a decision model judge it. Needs the `Decision` helper and `ai.decisionModel` (`visualModel` for `decideVisually`). Model calls are slow: always set `.timeout()`, and narrow `.when()`.

```js
Property('form labels are clearly visible')
  .when(({ I }) => I.grabNumberOfVisibleElements('form'))
  .timeout(20000)
  .check(({ I }) => I.decideVisually('every field of the form has a clearly visible, readable label'))
```

## Requests — side-check them with BrowserRequest

`step` is the plain CodeceptJS step — no requests, responses or console on it. Check the requests a step caused with the [BrowserRequest](https://codecept.io/helpers/browser-request) helper (Playwright, Puppeteer, WebDriver, CDP browsers). It looks at requests sent **since the last action** — inside a property, that's the step that triggered it. Enable it next to the browser helper:

```js
helpers: {
  Playwright: { url: 'http://localhost' },
  BrowserRequest: {},
}
```

**Prefer checking the request over the response.** The page sends a request milliseconds after the action, so the check finishes almost at once. A response depends on the server and may take seconds — longer than the 1000ms check window. And the request is what the front end controls: method, URL, query and body show whether the click did the right thing.

```js
Property('Save sends the form')
  .when(({ step }) => step.name === 'click' && step.element?.text?.includes('Save'))
  .check(({ I }) => I.seeRequest({ method: ['POST', 'PUT'], url: '/api/**' }))
```

The options, and how each behaves inside a property:

| Command | Waits? | When it fails |
|---|---|---|
| `I.seeRequest`, `I.seeResponse` | until the request / response arrives, at most the check window (`checkTimeout` or `.timeout()`) | a violation when the window ends. The check keeps running in BrowserRequest, and when its own time (`timeout` of the helper, default 5s, or the seconds passed) runs out, **it fails the test** too |
| `I.dontSeeRequest`, `I.dontSeeResponse` | up to 1s after the step for a matching request | a violation at once if the request is already there; a request sent later **fails the test** |
| `I.waitForRequest`, `I.waitForResponse` | until it arrives or its seconds run out; the next step of the test waits too | a violation only; returns the request / response for `assert` |
| `I.grabRequests` | never | only what you `assert`; sees only requests already sent, with `status` of those already answered |

What that means in practice:

- `seeRequest` fits requests the step sends right away: it passes within milliseconds. Pass a time shorter than the check window (`I.seeRequest('POST', '/api/**', 1)`) so a missing request is a violation and not a test failure.
- `seeResponse` and `waitForResponse` wait for the server. Every millisecond the server takes is a millisecond the test is held, and a slow or failing response can fail the test (`seeResponse`). Use them only for rules about the server's answer, with a short time.
- `waitFor*` returns data to assert on (`body` of the request, `status` and `data` of the response) and fails only the property. It blocks the test for as long as it waits — keep the seconds small.
- `grabRequests` never waits. Use it for rules over what already happened (`no request in this test returned 500`), filtering by `status` and asserting.
- `mockRequest`, `blockRequest` and `sendRequest` change the app — not available in properties.
- Console: `I.grabBrowserLogs()` returns messages since its previous call; see the `no console errors` default.

## Timing and severity

- All checks of a step share a 1000ms window (`checkTimeout`). Slow checks: `.timeout(ms)`. Background checks: `.async()` (no `I` inside).
- Uncertain rules start as `.warning()` — reported, never fail anything.
- No auto-retries inside properties; `.retry(n)` only for checks that are legitimately racy.

## Verify

```
npx codeceptjs run -p properties --debug          # passing checks are printed only with --debug
npx codeceptjs run -p properties:only="a rule, as a sentence"
```

- Each property must show as **exercised** in the summary. *Never exercised* → `.when()` never matched: wrong locator, wrong `step.name`, or the step isn't in `steps`.
- Read `output/properties.json` for violations (step, URL, test) and per-property coverage.
- A violation on a correct page → fix `.when()` or the check. A violation on a broken page → report it to the user as a bug found; don't weaken the property.
- In CI: `-p properties:failOn=run` fails the run on any violation; `failOn=test` fails the violating test.

## Don't

- Don't act in properties (no clicks, fills, navigation).
- Don't put properties in test files — they live in `./properties/`.
- Don't run a property on every step when it only matters on a few — narrow `.when()`.
- Don't write `if`/loops over elements — that's what element functions are for.
