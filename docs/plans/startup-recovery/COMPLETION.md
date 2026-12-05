---
slug: startup-recovery
date: 2026-12-05
implemented-by: "Antigravity gemini-4-hydrogen, Claude claude-sonnet-5-5, GPT gpt-6.1-terra, sub-lead integration"
verified-by: []
---

# Completion Report — Sign-in instructions for waiting leads

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. Separate explicit login and tool observations; preserve legacy scheduling inputs | this run | `machine/service.js:2341`, `connectors/common.js:16`, `connectors/codex/machine.js:201`, `connectors/agy/machine.js:350`, `connectors/claude/machine.js:124`, `connectors/kimi/machine.js:89`, `connectors/pi/machine.js:137`, `viewer/app/usage.js:74` | Machine connector, service and usage tests, T1 and T2 reports |
| 1. Completed slot inventory distinguishes absence from unverified present slots | this run | `machine/service.js:2341`, `viewer/app/usage.js:105`, `viewer/app/balancer.js:57` | Service inventory fixtures and production manifest integration test |
| 1. Diagnose only conclusive sign-out with a ready tool and room after sign-in | this run | `viewer/app/balancer.js:44`, `viewer/app/balancer.js:75` | Sign-in diagnosis, balancer, usage and account-switch tests |
| 1. Existing waiting, start failure and assistant notice eligibility | pre-existing | `viewer/app/assistant-notices.js:29`, `viewer/app/assistant-notices.js:68`, `viewer/app/sessions.js:401` | Existing assistant and account-switch fixtures |
| 1. Named sign-in request and notice, existing Settings action, and thread waiting line | this run | `viewer/app/signin-requests.js:11`, `viewer/app/assistant-notices.js:43`, `viewer/app/settings.js:674`, `viewer/pages/settings.js:2466`, `viewer/pages/thread.js:2467` | Hub and assistant tests plus Chromium and Firefox checks |
| 2. Persist card and occurrence together; maintain identity through retry, dismissal and restart | this run | `viewer/app/signin-requests.js:99`, `viewer/app/sessions.js:379`, `viewer/app/assistant-notices.js:43` | Concurrent retries, dismissal and hub restart fixtures |
| 2. Reconcile Settings and machine evidence before machine refusals; close in same save on terminal transitions | this run | `viewer/app/sessions.js:362`, `viewer/app/sessions.js:385`, `viewer/app/signin-requests.js:110`, `viewer/app/state.js:160`, `viewer/app/threads.js:347`, `viewer/app/sessions.js:222` | Lifecycle, real-balancer integration, restart, notice and public projection fixtures |
| 2. Settings collisions and sign-in action; thread wait clears | this run | `viewer/test/app-settings.spec.js:1308`, `viewer/test/app-threads.spec.js:1157` | Both browser cases in Chromium and Firefox |
| 3. Guide, index, machine API and viewer API | this run | `docs/guide/assistant-and-project-lead.md:39`, `docs/guide/assistant-and-project-lead.md:107`, `docs/guide/README.md:63`, `machine/API.md:40`, `viewer/app/API.md:162` | Guide links, source references and contract review |

## Deviations from plan

None.

## Routers

`viewer/AGENTS.md` identifies the module responsible for sign-in request reconciliation and closure.

## Validation evidence

- Machine status, name guard, Kimi, Pi and connector contract checks
  `node --test machine/test/service.test.js machine/test/name-guard.test.js machine/test/kimi.test.js machine/test/pi.test.js machine/test/connectors-contract.test.js`
- Connector registry
  `node connectors/export.js --check`
- Selection and switching
  `node --test viewer/test/app-balancer.test.js viewer/test/app-usage.test.js viewer/test/app-switch.test.js viewer/test/assistant.test.js viewer/test/app-signin-diagnosis.test.js`
- Hub lifecycle
  `node --test viewer/test/app-balancer.test.js viewer/test/app-hub.test.js viewer/test/assistant.test.js viewer/test/project-lead.test.js`
- Browser Checks
  `npm --prefix viewer run test:browser -- app-settings.spec.js app-threads.spec.js --workers=4`

Machine status and registry

```text
1..210
# tests 210
# suites 0
# pass 210
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 83634.734448
```

Selection and switching

```text
1..125
# tests 138
# suites 0
# pass 138
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 47437.343716
```

Hub lifecycle

```text
1..318
# tests 331
# suites 0
# pass 331
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 120326.968523
```

Browser checks

```text
Both feature tests passed on Chromium and Firefox.
1 failed
  [chromium] › test/app-threads.spec.js:973:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error
2 skipped
469 passed
```

The comparison tree `fa073ec815d6dca839bf80b7d9cdac625a4e2d44` reproduced the phone S4 failure with the same assertion. It expected “You picked Not quite” and received “Answered”.

123 local guide links and heading fragments valid
687 Source references resolve in the refreshed guide files


## Known gaps / residual risks

None from implementation acceptance.

## Remediation rounds

