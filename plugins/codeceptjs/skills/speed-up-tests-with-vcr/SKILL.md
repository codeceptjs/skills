---
name: speed-up-tests-with-vcr
description: "Cut the run time of a CodeceptJS 4 suite by recording HTTP responses once and replaying them with the `vcr` plugin. Trigger on: \"tests are slow\", \"speed up the suite\", \"make CI faster\", \"run tests without the backend\", \"backend is slow or flaky\", \"record and replay requests\", \"VCR / cassettes / HAR replay\", or after a benchmark shows most time is spent waiting on the API."
---

# Speed Up Tests with VCR

Goal: the same tests, unchanged in what they check, answered from recorded responses.

- First run records each test's HTTP traffic into a cassette (HAR file). Later runs replay it.
- Works with Playwright, Lightpanda / Obscura / Moli, REST and GraphQL helpers. One cassette replays on all of them.
- Reference: "Record and Replay Requests" in `node_modules/codeceptjs/docs/data.md`, options in `docs/plugins/vcr.md`.
- One suite, 14 scenarios against a remote backend: 208s live → 64s replay on Playwright → 33s replay on Lightpanda. Report this suite's numbers, not these.

## When to recommend it

- Tests wait on a remote or slow backend, or create data through the API before each scenario.
- The backend is flaky and tests fail for reasons unrelated to the change.
- Recommend it **before** adding workers or hardware: replay removes the wait, workers only split it.

Do not recommend it as the only run:

- Replay proves the frontend against **recorded** responses. A backend change is invisible until re-recording.
- Keep a live run (nightly or pre-release). Replay is for PR feedback and local runs.

## 1. Prepare

- Run `codeceptjs-fundamentals` discovery.
- `node_modules/codeceptjs/lib/plugin/vcr.js` missing → upgrade CodeceptJS.
- Time the target tests live first: `time npx codeceptjs run --grep '<tag>'`. No baseline, no claim.

## 2. Config

```js
// codecept.conf.js
const vcrMatch = ['/api/**', '/projects/**', '/'].map(path => `${baseUrl}${path}`)

plugins: {
  vcr: { enabled: false, match: vcrMatch },
}
```

- `enabled: false` + `-p vcr:mode=...` per run. Never turn it on for every run by default.
- `match` decides what is recorded. Everything else stays live.
  - Globs follow minimatch rules: `**` spans path segments, `*` stays within one.
  - Pin the app's host. `**/api/**` also catches third-party URLs.
  - Include API calls.
  - Include HTML pages whose content depends on backend state (`/projects/<id>`). Replayed API + live page for data that no longer exists = failure.
  - Exclude JS / CSS / images: large cassettes, tied to one frontend build. Lightpanda drops the connection on replayed responses over 1 MB.
- Cassettes: `./cassettes/<suite>/<test>.har`. They contain tokens and cookies as sent → add `cassettes/` to `.gitignore` unless the project scrubs them.

## 3. Make generated data repeatable

A replay must send what the recording sent. Find random sources:

```sh
grep -rnE 'randomUUID|Math\.random|Date\.now|faker' src tests --include='*.js' --include='*.ts'
```

- Random value in a request body → `No cassette entry for POST ...`.
- Random value asserted in the UI → the page shows the recorded value, the test waits for the new one.
- Fix at the generator, once. The plugin sets `store.vcr` (`{ mode, file }`, new object per cassette) while a test runs:

```js
import { createHash, randomUUID } from 'node:crypto'
import { store } from 'codeceptjs'

let cassette, count

export function uniqueName(type) {
  if (!store.vcr) return `${type}-${randomUUID().slice(0, 6)}`
  if (cassette !== store.vcr) [cassette, count] = [store.vcr, 0]
  return `${type}-${createHash('sha1').update(`${store.vcr.file}:${count++}`).digest('hex').slice(0, 6)}`
}
```

- Seed with the cassette file → two tests never ask the backend for the same name while recording. Use the part of the path after the cassettes dir, so names do not depend on the machine.
- Normal runs keep the random source.
- This is a change to shared test code → propose it, do not apply silently.

## 4. Skip cleanup in replay

- A replay creates nothing. Cleanup by id must not run: `if (store.vcr?.mode === 'replay') return`.
- Node `fetch`, SDK and DB calls are **not** intercepted. In replay they hit the live backend with recorded ids.
- Check `After` hooks, `_after` of data objects and helpers.

## 5. Record, then prove

```sh
npx codeceptjs run --grep '<tag>' -p vcr:mode=record
npx codeceptjs run --grep '<tag>' -p vcr:mode=replay
```

- A cassette is saved only when the test passes.
- Replay at least twice. All green both times, or the test is not converted.
- Replay fails → read the first `No cassette entry` line:

| First miss | Cause |
|---|---|
| `POST` / `PUT` with a body | generated data, step 3 |
| `GET` of a page, or the page shows "not found" | HTML page not in `match` |
| `CDP connection closed` on Lightpanda | response over 1 MB in `match`, drop assets |
| request the recording never made | test order or login state differs between runs |

- Misses printed while the test still passes = background requests. Report the count, do not chase them.
- Login: record with the same session setup the replay will use (`auth` plugin with saved sessions). A login that happens only in the first test changes that test's cassette.

## 6. Measure and report

- Same machine, headless, video and trace off: live time, replay time, pass counts.
- Report what still goes to the network in replay (assets, unmatched URLs, uncovered clients).
- No speed-up → the time is not in HTTP. Say so and stop.

## 7. CI

- PR job: `-p vcr:mode=replay`. `auto` on CI records silently against whatever backend it reaches.
- Keep the live job. Re-record when the backend contract or the test changes.
- Cassettes with secrets cannot be committed → restore them from a protected cache or artifact, or scrub first. Ask the user which.

## Related skills

- `migrate-to-lightweight-browsers` — replay the same cassettes on Lightpanda for a second speed-up
- `codeceptjs-auth` — saved sessions, needed for stable recordings
- `lint-codeceptjs-tests` — fixed sleeps and raw `fetch()` that replay cannot speed up or intercept
- `codeceptjs-run-analysis` — cluster replay failures
