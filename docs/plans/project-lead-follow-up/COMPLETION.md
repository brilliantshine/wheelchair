---
slug: project-lead-follow-up
date: 2026-12-04
implemented-by: "Standard lanes: Gemini 4 Hydrogen, Claude Sonnet 5.5, GPT-6.1 Terra"
verified-by:
  - round: 1
    lane: GPT-6.2 Sol
    checks: Standard Gemini 4 Hydrogen, Claude Sonnet 5.5, and GPT-6.1 Terra
  - round: 2
    lane: GPT-6.2 Sol
    checks: GPT-6.1 Terra remediation across S2, S3 and S4
---

# Completion Report — Project lead follow-up

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 — project lead attribution and guardrails | this run | `viewer/app/project-lead-actions.js:141`, `viewer/app/assistant-actions.js:22`, `viewer/app/threads.js:622`, `connectors/hub-common.js:116`, `viewer/app/sessions.js:691` | T1 Node and browser runs |
| S2 / D2 — accepted pop-up backlog | pre-existing; regression coverage this run | `viewer/pages/assistant-popup.js:115`, `viewer/test/app-project-lead.spec.js:488` | T2 browser run |
| S2 / D3 — unexpected exit recovery and error state | this run | `viewer/app/sessions.js:1178`, `viewer/app/project-lead.js:218`, `viewer/pages/thread.js:1134`, `viewer/pages/assistant-popup.js:381` | T2 Node and browser runs |
| S3 — other-project PR links and paths | this run | `viewer/app/project-lead-actions.js:105` | T3 project lead Node run |
| S4 / D4–D9 — visual reconciliation | pre-existing app styles; mockup reconciliation this run | `docs/plans/project-lead-follow-up/reports/T4.md:27`, `viewer/pages/settings.js:15` | Isolated comparison at 390 × 844 and 1280 × 800; T4 browser run |
| S5 — guide and source references | this run | `docs/guide/assistant-and-project-lead.md:51`, `docs/guide/README.md:58` | T5 source and index checks |

## Deviations from plan

The five affected mockups now reflect the measured app layouts. At the approved phone and desktop sizes, the Settings category and toggle layout match the approved design. Inter in the app and the standalone mockup's system font wrap the Settings label differently, as described in S4.

## Routers

No ownership moved and the existing router entries describe the changed files.

## Validation evidence

**T1 — attribution**

```text
$ node --test viewer/test/assistant.test.js viewer/test/assistant-render.test.js viewer/test/project-lead.test.js viewer/test/protocol-rules.test.js
1..147
# tests 147
# suites 0
# pass 147
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 39342.139923
```

**T1 — attribution**

```text
$ npm --prefix viewer run test:browser -- app-project-lead.spec.js app-assistant-popup.spec.js
  ✓  64 [firefox] › test/app-assistant-popup.spec.js:501:1 › pop-up renders project-lead attribution, answered card label, and take-back guard (632ms)

  64 passed (1.3m)
```

**T2 — recovery**

```text
$ node --test viewer/test/project-lead.test.js viewer/test/assistant.test.js
1..101
# tests 101
# suites 0
# pass 101
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 62790.028857
```

**T2 — recovery**

```text
$ npm --prefix viewer run test:browser -- app-project-lead.spec.js app-assistant-popup.spec.js
  ✓  69 [firefox] › test/app-assistant-popup.spec.js:544:1 › pop-up shows an accepted queued message once after a reload (4.4s)

  69 passed (2.0m)
```

**T3 — project filtering**

```text
$ node --test viewer/test/project-lead.test.js
1..79
# tests 79
# suites 0
# pass 79
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 99115.904663
```

**T4 — visual reconciliation**

```text
$ npm --prefix viewer run test:browser -- app-project-lead.spec.js app-settings.spec.js
  ✓  257 [firefox] › test/app-settings.spec.js:2561:3 › session compaction › a clean block follows outside changes, open or reopened (2.6s)

  2 skipped
  255 passed (3.8m)
```

The isolated T4 comparison produced eight pairs at the approved viewport sizes and checked keyboard focus and link styling in both pop-up modes. The measurements and screenshots are recorded in [T4](reports/T4.md). T5 checked the guide index anchors and changed source references. See [T5](reports/T5.md) for the method and output.

## Known gaps / residual risks

The approved Accepted Risks and Check Once Built tables are empty. The project filter is for ordinary references in action results, as scoped in IDEA.md.

## Remediation rounds

### Remediation 1

The independent verifier checked `5f939d827828a9734ae66da61e64561b897365cb`. All Spec test commands passed. Manual checks found two behavior gaps and four mockup differences. [Remediation record](REMEDIATION-1.md)

- Successful background grouping starts clear a previous recovery error. The recovery and assistant test rerun passed 105 tests. [R1](reports/R1.md)
- Registered projects are included in path ownership even before they have threads. The project-lead and saved-path Node run passed 80 tests. The saved-path test and original isolated reproduction passed again after limiting the additional discovery to registrations. [R2](reports/R2.md)
- Five mockups reconcile the Threads spacings, shared composer, phone launcher offsets and Usage page behind the desktop pop-up. The isolated comparison captured all eight at their approved sizes. The S4 browser rerun passed 259 tests with 2 skipped. [R3](reports/R3.md)

### Remediation 2

The independent verifier checked `8eac534b76aef7646bccad6299065bcd7fc9e5c2`. The initial reproductions, all Spec commands and the picker commands passed. Manual checks found a queued-press display gap and two remaining mockup differences. [Remediation record](REMEDIATION-2.md)

- Pending chat now renders project lead presses from entries with the card queue source. The existing user-only counts and actions remain in effect. The isolated machine-route reproduction passed and the browser rerun passed 69 tests. [R4](reports/R4.md)
- The lead conversation mockups now match the inner composer control positions at both sizes. The desktop pop-up's Usage background composer aligns with the measured app. The isolated comparison and 259 S4 browser tests passed, with 2 skipped. [R5](reports/R5.md)
