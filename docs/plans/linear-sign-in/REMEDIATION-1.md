# Remediation 1

The verifier passed `90873401db44d129af3eb5692f5dcb7fe4dccfb4` with no gaps. The full run on that commit failed:

```text
commit 90873401db44d129af3eb5692f5dcb7fe4dccfb4
suite viewer-browser exit 1 seconds 963
suite viewer-node exit 1 seconds 479
suite machine exit 1 seconds 555
suite test-support exit 0 seconds 61
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 1
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 27
```

## Gaps

GAP: [settings-count] `viewer/test/app-updates.spec.js:73` and `:318`, and `viewer/test/background-settings-surfaces.spec.js:124` (phone, Chromium and Firefox) fail because they expect nine Settings categories and Linear makes ten: `toHaveCount` expected 9, received 10. The desktop form of the second test passes without ever looking at the Linear section.

Cause: section 10 added a category, but these two tests state the category list themselves (a count, and the `OWNERS` table), and the build ran only the browser specs the Spec named.

## Failures that came from a busy machine

Each failed once under the full run (load average up to 33) and passed when run alone on the same commit. The two Node files and the split spec do run `viewer/app/hub.js`, which this change edits, so their passing alone matters; the machine files run no changed code.

| File | Alone |
|---|---|
| `viewer/test/app-hub-planning-typing.test.js` | 57 pass, twice |
| `viewer/test/app-follow-through-http.test.js` | 53 pass, twice |
| `viewer/test/app-mockup-split.spec.js` | 35 pass |
| `machine/test/screen.test.js` | 47 pass, 1 skipped |
| `machine/test/try.test.js` | 36 pass |
| `machine/test/service-live-restart.test.js` | 45 pass |

They still have to pass in the next full run.

## Retry for the next verifier

Picker base: `90873401db44d129af3eb5692f5dcb7fe4dccfb4`. Commands that failed:

```bash
npm --prefix viewer run test:browser -- test/app-updates.spec.js test/background-settings-surfaces.spec.js
```

## Task

# T12 · Two older Settings browser tests must know the Linear category

You own `viewer/test/app-updates.spec.js`, `viewer/test/background-settings-surfaces.spec.js` and your report. Change no product file: if a check below fails because of how the Linear section looks or behaves, stop and message `wc-890cef43787e-sub-lead-2` with the output.

The full run on `90873401d` failed four tests:

- `app-updates.spec.js:73` (chromium) and `:318` (firefox): `toHaveCount(9)` found 10.
- `background-settings-surfaces.spec.js:124`, phone (chromium and firefox): `.cat-link` expected 9, found 10.

Linear became the ninth Settings category and Updates the tenth (`viewer/pages/settings-categories.js`), as the Spec's section 10 asks. These two tests state the category list themselves and were not updated.

1. `app-updates.spec.js`: the desktop test's title says "tenth", the count is 10 and Updates is `links.nth(9)`; the phone test's count is 10.
2. `background-settings-surfaces.spec.js`: add `linear` to `OWNERS` (`[LEAD]`) and to `NESTED` (`['.cat-head']`), between `shared-tools` and `updates`, so the Linear section goes through the same panel, opaque-content and no-sideways-scroll checks as every other category on desktop and phone. The bordered box inside the panel is the agreed mockup's look, so `.linear-box` does not belong in `NESTED`. If the section's first paint needs waiting for, wait for its "Client ID" field, with no sleep.
3. Search `viewer/test` for any other place that counts or lists Settings categories and report what you find, with `file:line`. Fix it only in the two files you own.

Write the cause note before the edit; put it after a line `Cause:` in the commit body and in a **Cause** section of your report. Do not add new test files.

## Validation

```bash
npm --prefix viewer run test:browser -- test/app-updates.spec.js test/background-settings-surfaces.spec.js
node test-support/code-checks.js
```

