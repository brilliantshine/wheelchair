---
slug: private-entry-button
date: 2026-12-06
implemented-by: "Standard (Gemini gemini-4-hydrogen), integration (GPT gpt-6.2-sol)"
verified-by:
  - round: 1
    lane: GPT gpt-6.2-sol
    checks: initial build cd3748126
  - round: 2
    lane: GPT gpt-6.2-sol
    checks: first remediation 0cfb989d7
  - round: 3
    lane: GPT gpt-6.2-sol
    checks: final build 13ddfb3a7
---

# Completion Report — Open private entry from its card

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| Exact recorded machine, existing waiting cards, and fallback when identity is missing | this run | `viewer/pages/thread.js:1887`, `viewer/pages/private-entry.js:18`, `viewer/pages/thread.js:3126` | Browser checks for old cards, missing identity, and separate hub and hostname enrollments |
| Saved sign-in origin distinct from API destination and request code | this run | `viewer/pages/thread.js:2157`, `viewer/pages/thread.js:3098`, `viewer/pages/thread.js:3134` | Browser assertions for card-provided URLs, URL payload, clipboard, and both renderers |
| Checked Open button, root-only target, and new tab with opener and referrer isolation | this run | `viewer/pages/thread.js:2069`, `viewer/pages/private-entry.js:195` | Browser window-open spy and assertions against native link activation and stale buttons |
| Setup and Edit use an inline, focus-preserving form with machine and browser scope, Save, Cancel and Remove | this run | `viewer/pages/thread.js:1390`, `viewer/pages/thread.js:1979`, `viewer/pages/thread.js:2095` | Browser tests for setup, edit, remove, cancellation, focus, and draft restoration |
| Waiting replacement inside an exposure warning with the same controls and preserved copy and dismiss behavior | this run | `viewer/pages/thread.js:1530`, `viewer/pages/thread.js:1572`, `viewer/pages/thread.js:1585` | Inline replacement and stale click browser tests |
| Eligibility at render and activation, terminal and historical states, and deadline cleanup during deferred redraw | this run | `viewer/pages/thread.js:1880`, `viewer/pages/thread.js:1920`, `viewer/pages/thread.js:1955`, `viewer/pages/thread.js:3392` | Browser clock, terminal, handoff and deferred redraw checks |
| Browser-origin storage scoped by exact machine, only local writes, cross-tab refresh, current-value comparison before edits and opening | this run | `viewer/pages/private-entry.js:18`, `viewer/pages/private-entry.js:120`, `viewer/pages/private-entry.js:141`, `viewer/pages/thread.js:2083`, `viewer/pages/thread.js:2179` | Two-tab, browser-context, storage-failure and Wheelchair network-isolation checks |
| Strict raw HTTPS origin validation, canonical display, optional root slash and custom HTTPS port | this run | `viewer/pages/private-entry.js:57`, `viewer/pages/private-entry.js:120`, `viewer/pages/thread.js:2164` | Typed and stored malformed-input checks, including dot segments and empty delimiters |
| Four approved layouts at 390 × 844 and 1280 × 900 | this run | `viewer/pages/thread.js:3090`, `viewer/pages/thread.css:698`, `viewer/pages/thread.css:793` | Captures of saved, missing, and edit states at approved sizes, compared with the plan artifacts |
| Owner and administrator documentation, index, lead guidance and original bookmark-only decision supersession | this run | `docs/guide/private-credentials.md:3`, `docs/guide/README.md:97`, `secret-helper/README.md:41`, `protocol/app/lead.md:1060`, `docs/plans/private-secret-entry/PLAN.md:48` | Link and source checks, 59 protocol-rule tests |
| Private request admission, delivery and exported historical status | pre-existing | `viewer/app/private-secrets.js:61`, `viewer/app/handoff.js:71` | Private card schema and integration tests |

## Deviations from plan

None. The card uses the app's active theme and existing thread rails. The desktop address fits the approved example on one line and wraps longer values, so the displayed address includes the port. The inline form uses the URL keyboard and app validation, with a text input that can restore the caret on redraw.

## Routers

`viewer/AGENTS.md` lists the private entry browser module and its storage and origin-validation responsibilities.

## Validation evidence

### `npm --prefix viewer run test:browser -- test/app-private-secret-card.spec.js`

```text
Exit 0
  ✓  29 [chromium] › test/app-private-secret-card.spec.js:1311:3 › private_secret card and credential guarding › 15 [req 10] capture waiting saved, no-address, setup/edit mobile (390x844) and waiting saved desktop (1280x900) screenshots (3.0s)
  ✓  26 [firefox] › test/app-private-secret-card.spec.js:889:3 › private_secret card and credential guarding › 10 [req 5] rejects invalid typed and stored origins, handles unavailable storage locally, and allows custom HTTPS port (13.9s)
  ✓  30 [firefox] › test/app-private-secret-card.spec.js:983:3 › private_secret card and credential guarding › 11 [req 6] terminal, withdrawn, cancelling, expired, unavailable, archived, frozen, and historic cases have no address actions; open form closes at deadline (7.4s)
  ✓  31 [firefox] › test/app-private-secret-card.spec.js:1055:3 › private_secret card and credential guarding › 12 [req 7] inline replacement warning has same controls, copy and dismiss behavior; warning without eligible request has none; no native links in either renderer (4.9s)
  ✓  32 [firefox] › test/app-private-secret-card.spec.js:1121:3 › private_secret card and credential guarding › 13 [req 8] two tabs refresh on save/remove, stale Save and Remove refuse to overwrite newer value, and obsolete still-rendered button never opens old target (9.8s)
  ✓  33 [firefox] › test/app-private-secret-card.spec.js:1211:3 › private_secret card and credential guarding › 14 [req 9] both renderers with deferred redraw and unchanged storage block old Open button once latest request becomes ineligible (5.4s)
  ✓  34 [firefox] › test/app-private-secret-card.spec.js:1311:3 › private_secret card and credential guarding › 15 [req 10] capture waiting saved, no-address, setup/edit mobile (390x844) and waiting saved desktop (1280x900) screenshots (5.3s)

  34 passed (1.7m)
```

### `node --test viewer/test/app-private-secret-card.test.js viewer/test/app-private-secret-integration.test.js`

```text
Exit 0
1..12
# tests 12
# suites 0
# pass 12
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10628.026768
```

### `node --test machine/test/name-guard.test.js`

```text
Exit 0
1..2
# tests 2
# suites 0
# pass 2
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 765.720016
```

### `node --test viewer/test/protocol-rules.test.js`

```text
Exit 0
1..59
# tests 59
# suites 0
# pass 59
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 241.699478
```

### Origin validation spot check

```text
13 malformed origins rejected for typed and stored validation. Custom HTTPS port preserved.
```

### `git diff --check`

```text
Exit 0
```

## Known gaps and residual risks

Two tabs can both compare the same old value before either writes. The last of those overlapping writes can win. The plan accepts that narrow race. Opening a page still compares the exact stored value against the rendered entry.

## Remediation 1

The first independent check at `cd3748126a490cd16e1bdeb9a2865fc9d25eb9d1` found an intermittent Firefox stale Remove check, an expired-button redraw race, two mockup discrepancies, and older bookmark wording. The narrow simultaneous-write risk remains as agreed in the Spec.

- The two-tab test uses stable polled cards, waits for the new value in the second tab, and activates Save and Remove with the keyboard. The second tab still starts from the previous address and must reject both actions. [T5 report](reports/T5.md)
- Current eligibility changes the chat signature if a render crosses the deadline before the timer callback. The saved buttons are cleared in both renderers. [T4 report](reports/T4.md)
- The default light card uses the approved primary color and the desktop row makes room for the complete address beside the code. [T4 report](reports/T4.md)
- The canonical lead card instructions name **Open private entry** and the trusted bookmark fallback. See `protocol/app/cards-lead.md:359`.

```text
Firefox two-tab repetitions: 5 passed
Chromium and Firefox deadline redraw regression: 2 passed
Standalone clock probe: both obsolete Open buttons cleared in Chromium and Firefox
Theme tests: 13 passed
Protocol rules: 59 passed
```

The eligibility regression test was also checked by removing the activation guard in a scratch clone. It observed both stale buttons trying to open the dummy URL and failed at the expected assertion. The integrated code retains the guard.

## Remediation 2

The second independent check at `0cfb989d70d8174991b4ba25a8f32c92e97ee8d6` passed the behavior checks and found two remaining differences.

- At the approved 712 px card width, the request code box now measures 220 px in Chromium and Firefox. The example code and address each fit on one line at the default rail widths, and longer addresses wrap without horizontal overflow. See `viewer/pages/thread.css:802` and the [T6 measurements](reports/T6.md).
- The guide's five HTML citations now point to the list toggle, Files toggle, Files sheet, search and sort elements after the script was added. See `docs/guide/threads.md:80` and `docs/guide/threads.md:92`.

## Independent verification

Attempt 3 passed at `13ddfb3a7dcb383407c8e1c0d4fe465bdef228c4`. The verifier compared all four approved screens in Chromium and Firefox, checked browser-local enrollment and the current-request guards in both renderers, and confirmed the five corrected HTML citations. The verifier reported 34 browser tests, 12 admission and delivery tests, 2 name-guard tests, 59 protocol tests, and 13 theme tests passing. The raw origin probe rejected 15 malformed fixtures. The simultaneous-edit risk remains the one accepted risk.

## Full repository run

```text
commit 13ddfb3a7dcb383407c8e1c0d4fe465bdef228c4
suite viewer-browser exit 1 seconds 1107
suite viewer-node exit 0 seconds 297
suite machine exit 0 seconds 247
suite test-support exit 0 seconds 58
suite sensitivity exit 0 seconds 6
suite codex exit 0 seconds 27
suite install exit 0 seconds 73
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 41
```

The browser run completed with 2,748 passes, 47 skips, and one failure. All 34 private entry browser cases passed under the full run.

Chromium’s `background-network.spec.js` test “failed late save cannot affect a new section visit” failed at line 233 because its image-identity assertion expected `true` and received `false`. A detached clone at comparison commit `43ff7dd6a0daf6193ac13072a083ce24caee880d` reproduced the same test name, assertion, line and error twice with `npm --prefix viewer run test:browser -- test/background-network.spec.js --project=chromium --repeat-each=10 --max-failures=3`. The comparison run reported 98 passed and 2 failed. It used the same isolated browser and server fixtures.
