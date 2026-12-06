---
slug: startup-recovery
date: 2026-12-05
implemented-by: "Antigravity gemini-4-hydrogen, Claude claude-sonnet-5-5, GPT gpt-6.1-terra and gpt-6-luna, sub-lead integration"
verified-by:
  - round: 1
    lane: GPT / gpt-6.2-sol
    checks: integrated Antigravity, Claude and GPT build
  - round: 2
    lane: GPT / gpt-6.2-sol
    checks: integrated build and first remediation
  - round: 3
    lane: GPT / gpt-6.2-sol
    checks: integrated build and second remediation
  - round: 4
    lane: GPT / gpt-6.2-sol
    checks: integrated build and third remediation
  - round: 5
    lane: GPT / gpt-6.2-sol
    checks: integrated build and fourth remediation
  - round: 6
    lane: GPT / gpt-6.2-sol
    checks: integrated build and fifth remediation
---

# Completion Report — Sign-in instructions for waiting leads

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. Separate explicit login and tool observations with legacy scheduling inputs preserved | this run | `machine/service.js:2344`, `connectors/common.js:17`, `connectors/codex/machine.js:202`, `connectors/agy/machine.js:351`, `connectors/claude/machine.js:125`, `connectors/pi/machine.js:137`, `viewer/app/usage.js:74` | Machine connector, service and usage tests, T1 and T2 reports |
| 1. Completed slot inventory distinguishes absence from unverified present slots | this run | `machine/service.js:2344`, `viewer/app/usage.js:105`, `viewer/app/balancer.js:57` | Service inventory fixtures and production manifest integration test |
| 1. Kimi guidance uses confirmed absence of a named slot | decision 22 | `connectors/kimi/machine.js:65`, `connectors/kimi/manifest.js:4`, `viewer/app/balancer.js:57` | Machine status and sign-in diagnosis cases for existing configurations and confirmed absence |
| 1. Diagnose only conclusive sign-out with a ready tool and room after sign-in | this run | `viewer/app/balancer.js:44`, `viewer/app/balancer.js:78` | Sign-in diagnosis, balancer, usage and account-switch tests |
| 1. Existing waiting, start failure and assistant notice eligibility | pre-existing | `viewer/app/assistant-notices.js:29`, `viewer/app/assistant-notices.js:68`, `viewer/app/sessions.js:406` | Existing assistant and account-switch fixtures |
| 1. Named sign-in request and notice, existing Settings action, and thread waiting line | this run | `viewer/app/signin-requests.js:11`, `viewer/app/assistant-notices.js:43`, `viewer/app/settings.js:674`, `viewer/pages/settings.js:2466`, `viewer/pages/thread.js:2473` | Hub and assistant tests plus Chromium and Firefox checks |
| 2. Persist card and occurrence together and maintain identity through retry, dismissal and restart | this run | `viewer/app/signin-requests.js:97`, `viewer/app/sessions.js:379`, `viewer/app/assistant-notices.js:43` | Concurrent retries, dismissal and hub restart fixtures |
| 2. Reconcile Settings and machine evidence before machine refusals and close in the same save on terminal transitions | this run | `viewer/app/sessions.js:362`, `viewer/app/sessions.js:385`, `viewer/app/signin-requests.js:108`, `viewer/app/state.js:160`, `viewer/app/threads.js:347`, `viewer/app/sessions.js:222` | Lifecycle, real-balancer integration, restart, notice and public projection fixtures |
| 2. Settings collisions and sign-in action with thread wait restoration | this run | `viewer/test/app-settings.spec.js:1308`, `viewer/test/app-threads.spec.js:1157` | Both browser cases in Chromium and Firefox |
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

For Kimi, confirmed absence of a named slot is the sign-out evidence used for guidance. Existing configurations stay unknown for this feature. Legacy scheduler inputs still apply. The plan accepts the rare case of incorrect sign-in guidance when an OpenRouter limit is injected into persisted state.

## Remediation rounds

### Attempt 1

GPT gpt-6.2-sol checked `41d2b87047c1c23d40db77ea7d72be4a9ef494d5` and reported four gaps. Selection passed 131 tests, machine passed 202, and hub lifecycle passed 331. The two feature browser tests passed in Chromium and Firefox. The existing Chromium phone S4 failure reproduced at the comparison commit with the same answered-label assertion.

The hub now clears the old occurrence when the fallback selector observes sign-in or when its own tool is confirmed missing or outdated. Kimi leaves malformed or unsupported configuration and invalid OAuth hosts unknown. The machine keeps subprocess details internal to the tool evidence checks and returns the original preflight response fields.

- T6 viewer and diagnosis tests: 342 passed. The new fallback regression failed on the earlier commit and passed on the corrected code.
- T7 Kimi and connector contract tests: 45 passed. The regression detects the old confirmed sign-out result for malformed configuration.
- T8 machine service and name guard tests: 149 passed. Preflight success, refusal, and spawn failure assertions require the original four fields.

### Attempt 2

GPT gpt-6.2-sol checked `b350b2225e1c918273afc2c13d135ca49027bbe2`. The first four regressions passed. The verifier reported additional gaps in Kimi TOML validity and the documented managed configuration, rendering account names containing Markdown punctuation, and closing the old request when fallback identifies another actionable account. Machine passed 203 tests, selection 131 and lifecycle 333. The Chromium phone S4 assertion also failed at the comparison commit with the same expected and displayed label.

- T9 Kimi and connector contract tests: 46 passed. Standards-based validation rejects malformed bytes and TOML, recognizes the documented shape, and preserves legacy scheduler fields.
- T10 browser check: 2 passed, Chromium and Firefox. The request renders literal account and machine text, with the existing waiting line and restoration.
- T11 lifecycle and diagnosis checks: 8 and 9 passed. The original implementation failed on the stale request. The corrected fallback closes it and the ordinary retry can open the new occurrence.

### Attempt 3

GPT gpt-6.2-sol checked `418e203e7868caa73fed12b83719c02ce4e16319`. The earlier regression cases passed. The verifier found the installed Antigravity CLI reports a bare version, malformed version strings could produce readiness observations, and a request could remain open after known capacity loss when another eligible tool's readiness was unknown. The comparison confirmed the existing Chromium phone S4 failure. A separate Firefox timeout passed on all four focused candidate reruns and the comparison file.

- T12 recognizes the installed Antigravity version format and validates SemVer for explicit readiness evidence. Existing placement and launch status fields retain their current interpretation.
- T13 reuses the capacity rule to close requests after known loss of room. Nine lifecycle and nine diagnosis checks passed, including retention when only other evidence is unknown and recurrence when room returns.

### Attempt 4

GPT gpt-6.2-sol checked `35c9861c2b8fd46ae56d45a355f73356304843cb`. The earlier regression cases passed, and the comparison reproduced the same Chromium phone S4 assertion. Two Kimi credential cases and a Claude named-slot assumption needed correction. One injected-state OpenRouter scenario met the plan's rare-path bar.

- T14 restricts Kimi's file-based sign-in evidence to the supported credential method. The independent rerun passed 47 tests with standard TOML validation and 39 with the optional module unavailable.
- T15 removes the universal Claude isolation flag because Claude accounts can share credentials. The independent registry check and 17 connector and diagnosis tests passed.

### Attempt 5

GPT gpt-6.2-sol checked `a7524e102b2ce29976d279715fdba7cdb03e71f0`. Earlier regressions passed, and the comparison again reproduced the existing Chromium phone S4 assertion. The verifier identified incomplete managed Kimi credential configuration and literal sign-in rendering in the assistant pop-up.

- T16 requires complete supported file-backed OAuth configuration when a managed provider is populated. The independent Kimi and contract rerun passed 48 tests, and two focused scenarios passed with a missing-module shim.
- T17 renders the linked sign-in needs card literally in the assistant pop-up. Both browser projects passed the focused regression, including the existing Markdown renderer for an ordinary needs card.

### Attempt 6

GPT gpt-6.2-sol checked `5d9be7ac45aee5dddf296d9a6fdcdb6de374219d`. All earlier regression cases passed. Kimi still reported confirmed sign-out for an OAuth record with missing storage and a managed OAuth provider whose selected model supplied its own key. The upstream schema and credential precedence support both findings. After T14 and T16, Collin chose to limit Kimi sign-out evidence to confirmed absence of the named slot. Decision 22 records that scope.

- T18 restores the legacy Kimi connector login logic, so existing configurations yield no explicit login observation. Independent checks passed 57 focused tests and all 207 machine Spec tests. Both reported configurations keep the ordinary wait without a sign-in target. A complete inventory that excludes the eligible named slot yields a sign-in target, while an unknown default or incomplete inventory keeps the ordinary wait.

### Attempt 7

Antigravity Gemini 4 Neon independently verified the candidate at `e4eb0e8582d6af62e41411aa5400626e787519a1`. The verifier exercised Decision 22 against the real machine service and hub selector. Both existing-setup reproductions kept the ordinary wait. An eligible confirmed missing named slot produced the expected sign-in target, and legacy signed-in Kimi placement still worked. An isolated lead-creation check also observed no sign-in cards for either existing setup and one correctly named card for the missing slot.

The verifier passed all 207 machine tests, 131 selection and switching tests, 336 lifecycle tests, and 18 focused connector and diagnosis tests. The guide check resolved 161 local links and 1,032 source references. Settings, Threads, and assistant pop-up feature checks passed in Chromium and Firefox. The Settings and Threads run reported 469 passed and two skipped, with the known Chromium phone S4 failure matching the comparison commit.

The full run on this candidate found one new failure in the machine status characterization fixture. It expected the legacy response without the recognized Kimi version readiness field. See REMEDIATION-7.md.

### Attempt 8

Antigravity Gemini 4 Neon independently verified `a451193452eed8ba769881b8938cb967150c70f3`. T19 updates only the characterization fixture. It now expects `tool_observation: 'ready'` for recognized Kimi and Pi versions, checks the unchanged legacy fields, and checks that other unrecognized samples omit the observation.

The retry passed all 12 characterization tests, 18 focused connector and diagnosis tests, 207 machine tests, 131 selection and switching tests, and 336 lifecycle tests. Both sign-in feature browser tests passed in Chromium and Firefox. The Settings and Threads run reported 469 passed and two skipped, with the same Chromium phone S4 failure reproduced on the comparison commit.

### Full run

```text
commit a451193452eed8ba769881b8938cb967150c70f3
suite viewer-browser exit 1 seconds 807
suite viewer-node exit 1 seconds 209
suite machine exit 0 seconds 200
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 53
suite sudo-helper exit 0 seconds 10
```

The run meets the full verification gate. Every nonzero suite exit came from a test that failed with the same error at comparison commit `fa073ec815d6dca839bf80b7d9cdac625a4e2d44`.

| Comparison failure | Matching result |
| --- | --- |
| Viewer Node snapshot, “list matches the captured response without rereading unchanged files” | The deep equality assertion reports the additional `board_lane` and `show_in_threads` fields. |
| Chromium aside archival | The test times out and `page.unrouteAll` reports that the page, context or browser closed. |
| Chromium hidden-tab aside polling | The click on the Aside 1 control times out as the Threads sidebar intercepts pointer events. |
| Chromium phone S4 | The card displays “Answered” where the test expects “You picked Not quite”. |
| Features panel count at 1,280px and 390px in Chromium and Firefox | All four cases expect eight groups and find nine. |

The machine suite passed 1,193 tests with two skipped. The browser suite passed 2,565 tests with 47 skipped and the seven comparison failures above.
