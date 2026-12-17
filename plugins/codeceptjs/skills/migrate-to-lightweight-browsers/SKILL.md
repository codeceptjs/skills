---
name: migrate-to-lightweight-browsers
description: "Run the compatible part of a CodeceptJS 4 suite on a lightweight browser (Lightpanda, Obscura, Moli) and keep the rest on Playwright, Puppeteer or WebDriver. Trigger on: \"run tests on Lightpanda / Obscura / Moli\", \"which tests can move to a lighter browser\", \"try an alternative browser engine\", \"benchmark Lightpanda against Playwright\"."
---

# Migrate to Lightweight Browsers

Goal: a list of tests that pass on the engine **unchanged**. Not a full migration.

- Never rewrite tests, page objects or helpers to fit the engine. Report the blocker, leave the test.
- Migrated tests stay in the full-browser suite: the engines are experimental.
- Setup and limitations per engine: `node_modules/codeceptjs/docs/alternative-browsers.md`.

## 1. Prepare

- Run `codeceptjs-fundamentals` discovery.
- `node_modules/codeceptjs/lib/helper/<Engine>.js` missing → upgrade CodeceptJS.
- No engine preference → Lightpanda; need real screenshots → Obscura or Moli.
- Binary: on `PATH`, or in `LIGHTPANDA_PATH` / `OBSCURA_PATH` / `MOLI_PATH`. Ask before installing.

## 2. Separate config

```js
// codecept.light.conf.js
import { config as base } from './codecept.conf.js'

const { Playwright, ...otherHelpers } = base.helpers

export const config = {
  ...base,
  grep: '@light',
  output: './output/light',
  helpers: {
    ...otherHelpers,
    Lightpanda: { url: Playwright.url }, // or Obscura / Moli
  },
}
```

- `bootstrap` / `bootstrapAll` starts Playwright → set to `undefined`.
- Playwright-only options (`storageState`, ...) are ignored.
- Custom helpers using `this.helpers.Playwright` fail at run time → list them.
- No `keepCookies` in `lib/helper/CDPBrowser.js` → cookies leak between tests, login as a second user fails. Wrap each `auth` user's `login` in this config: `I.amOnPage('/')`, `I.clearCookie()`, then the original login.

## 3. Detect with dry-run

Needs no browser. A missing action fails by name, even inside page objects.

```sh
mkdir -p output/dry
for f in $(git ls-files 'tests/*_test.js'); do   # use the project's test pattern
  timeout 60 npx codeceptjs dry-run "$f" -c codecept.light.conf.js --steps --no-ansi --grep '.*' > "output/dry/$(echo "$f" | tr / _).log" 2>&1
done
grep -rhoE '^ +I\.[A-Za-z]+ is not a function' output/dry | sort | uniq -c | sort -rn
```

| Result | Group |
|---|---|
| `✔ OK` | candidate |
| `I.<action> is not a function` | blocked |
| other error, skipped `S`, timeout | unknown |

- `--grep '.*'` overrides the config's `grep`.
- Unknown ≠ blocked: dry-run has no API responses or `grab*` values. Check the scenario, hooks and page objects against `npx codeceptjs list -c codecept.light.conf.js`.
- `✔ OK` ≠ proof: helper code and layout are not checked.
- Only `I.*` is faked. `fetch`, SDK and DB calls are real → use a test environment.
- Logs contain step arguments, tokens included → keep them out of git and reports.
- Drop tests that rely on the engine's documented limitations: rich text editors, scrolling, clipboard, uploads, `clickXY`.

## 4. Prove with real runs

```sh
npx codeceptjs run -c codecept.light.conf.js --grep 'add a todo|reject empty todo'
```

- Run all candidates once. Drop failures, note the first error.
- Run the rest at least twice more, deleting `output/light/*_session.json` before each run.
- Run the same tests on the main config. Both must be green.
- Passes only sometimes → not migrated.
- Asserts only absence (`dontSee*`) → also passes on an empty page. Keep only if a test asserting presence on that page passes too.

## 5. Report, then tag

- Show: tests to migrate, blocked count per action, failures with cause or "not diagnosed".
- After approval: add `.tag('@light')` and `"test:light": "codeceptjs run -c codecept.light.conf.js"`.
- Run `npm run test:light` the way the user will, with their binary.

## 6. Benchmark

```sh
node <skill-dir>/scripts/benchmark.mjs @light 3 codecept.conf.js codecept.light.conf.js
```

- Linux and macOS. Prints green runs, median time, peak memory (summed RSS, approximate).
- Same machine, headless, video and trace off.
- Compare only if every run is green.
- Report this suite's numbers, not published ones. API-heavy tests gain little from the engine alone → replay their HTTP with the `vcr` plugin (`speed-up-tests-with-vcr` skill); cassettes recorded on Playwright replay on these engines.

## 7. CI

- Propose a separate job with a pinned engine version. Keep the full-browser job.

## Related skills

- `codeceptjs-auth` — sessions and roles
- `speed-up-tests-with-vcr` — record HTTP once, replay it on any engine
- `codeceptjs-run-analysis` — cluster candidate failures
