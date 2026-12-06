---
slug: private-secret-entry
date: 2026-12-05
implemented-by: "Gemini gemini-4-hydrogen Standard workers, GPT gpt-6.2-sol integration"
verified-by:
  - round: 1
    lane: "GPT gpt-6.2-sol"
    checks: "Gemini workers and GPT integration at 0ddc22676559ff8be0b11c87252a32cb18a46492. FAIL."
  - round: 1
    lane: "GEMINI gemini-4-neon"
    checks: "Gemini workers and GPT integration at 0ddc22676559ff8be0b11c87252a32cb18a46492. PASS."
  - round: 2
    lane: "GPT gpt-6.2-sol"
    checks: "Gemini workers and GPT integration at 726c40ec4484356e713d1a45a576ccd883a13d5d. FAIL."
  - round: 2
    lane: "GEMINI gemini-4-neon"
    checks: "Gemini workers and GPT integration at 726c40ec4484356e713d1a45a576ccd883a13d5d. PASS."
  - round: 3
    lane: "GPT gpt-6.2-sol"
    checks: "Gemini workers and GPT integration at 9563134bae11fb651f9ac12aec1a71bf20b09c83. FAIL."
  - round: 3
    lane: "GEMINI gemini-4-neon"
    checks: "Gemini workers and GPT integration at 9563134bae11fb651f9ac12aec1a71bf20b09c83. PASS."
  - round: 4
    lane: "GPT gpt-6.2-sol"
    checks: "Gemini workers and GPT integration at 9ea1c699d4cbf91a2fdcd93b3fa41acf7e302a13. FAIL."
  - round: 4
    lane: "GEMINI gemini-4-neon"
    checks: "Gemini workers and GPT integration at 9ea1c699d4cbf91a2fdcd93b3fa41acf7e302a13. PASS."
  - round: 5
    lane: "GPT gpt-6.2-sol"
    checks: "Gemini workers and GPT integration at 4f6a66847db43bbf251f2f33340b66a0fed80546. FAIL."
  - round: 5
    lane: "GEMINI gemini-4-neon"
    checks: "Gemini workers and GPT integration at 4f6a66847db43bbf251f2f33340b66a0fed80546. PASS."
  - round: 6
    lane: "GPT gpt-6.2-sol"
    checks: "Gemini workers and GPT integration at 0fa216ba5fb5c54ab9d2828b624303427dcf9680. FAIL."
  - round: 6
    lane: "GEMINI gemini-4-neon"
    checks: "Gemini workers and GPT integration at 0fa216ba5fb5c54ab9d2828b624303427dcf9680. PASS."
  - round: 7
    lane: "GPT gpt-6.2-sol"
    checks: "Gemini workers and GPT integration at b9c7a10e75d3b81c44d9976205e4e23621fbc4ef. FAIL."
  - round: 7
    lane: "GEMINI gemini-4-neon"
    checks: "Gemini workers and GPT integration at b9c7a10e75d3b81c44d9976205e4e23621fbc4ef. PASS."
  - round: 8
    lane: "GPT gpt-6.2-sol"
    checks: "Gemini workers and GPT integration at b17d93ad8b6b3cff7c897b9f5169f29bef7798cb. PASS."
  - round: 8
    lane: "GEMINI gemini-4-neon"
    checks: "Gemini workers and GPT integration at b17d93ad8b6b3cff7c897b9f5169f29bef7798cb. PASS."
  - round: 9
    lane: "GPT gpt-6.2-sol"
    checks: "Gemini workers and GPT integration at 3326b5f8402797a31d7f054e7fb5851045842806. FAIL."
  - round: 9
    lane: "GEMINI gemini-4-neon"
    checks: "Gemini workers and GPT integration at 3326b5f8402797a31d7f054e7fb5851045842806. PASS."
  - round: 10
    lane: "GPT gpt-6.2-sol"
    checks: "Gemini workers and GPT integration at 7fbdaa0cc217264e86eb5c27ceb7b57ae3439dd1. PASS."
  - round: 10
    lane: "GEMINI gemini-4-neon"
    checks: "Gemini workers and GPT integration at 7fbdaa0cc217264e86eb5c27ceb7b57ae3439dd1. PASS."
---

# Completion Report — Private entry for secrets

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1 Administrator-owned installation and upgrades | this run | `secret-helper/install.sh:82`, `secret-helper/install.sh:125`, `secret-helper/README.md:15` | Isolated installer fixture with trusted file, parent, ownership and mode checks |
| §1 Direct tailnet TLS, named sockets, protected certificate, renewal | this run | `secret-helper/systemd/wheelchair-secret-tls.socket:6`, `secret-helper/broker_security.py:107`, `secret-helper/broker_security.py:154`, `secret-helper/service.py:512` | Installer refusal and renewal fixtures, peer and socket tests, and atomic bundle race test |
| §1 No swap, no process dumps, hibernation stop and resume | this run | `secret-helper/broker_security.py:26`, `secret-helper/broker_security.py:38`, `secret-helper/systemd/wheelchair-secret.service:16`, `secret-helper/systemd/wheelchair-secret-sleep.service:1` | Broker gates and hibernation fixtures, static systemd unit verification |
| §1 Separate machine UID and owner surfaces | this run | `secret-helper/service.py:154`, `secret-helper/service.py:240`, `secret-helper/service.py:291` | Unix/HTTPS separation, peer UID refusal, same-host sibling-port isolation, and real-service integration |
| §1 Enrollment, rotation, origin and session limits | this run | `secret-helper/enroll.py:29`, `secret-helper/broker_state.py:600`, `secret-helper/service.py:291`, `secret-helper/web/entry.js:190` | Broker auth, expiry, rotation and no-cache tests, browser token isolation, and HTTP parser error regression |
| §1 Unavailable path and administrator live checks | this run | `machine/lib/private-secret.js:334`, `viewer/app/private-secrets.js:311`, `secret-helper/README.md:70` | Health failure and version mismatch fixtures |
| §2 Proposal v1, owner review and revision comparisons | this run | `secret-helper/broker_schema.py:177`, `secret-helper/broker_state.py:270`, `secret-helper/broker_state.py:888`, `secret-helper/web/entry.js:405`, `protocol/tools.md#private-https-tools` | Broker malformed and stale proposal tests, settings and removal cases, mixed-scope browser review |
| §2 Live CLI and reserved MCP discovery | this run | `machine/service.js:1244`, `machine/lib/private-secret.js:354`, `machine/lib/private-tool-bridge.js:22`, `viewer/app/tool-cli.js:62` | Empty project and collision checks, sandbox socket fixture, and CLI plus already-running MCP integration |
| §2 Bound request, HTTPS and safe scalar responses | this run | `secret-helper/broker_schema.py:337`, `secret-helper/broker_http.py:200`, `secret-helper/broker_security.py:286` | Two HTTPS origins, bearer and named-header bindings, no redirect requests, header/path refusal, projection, bounded bodies, raw and escaped echo refusal |
| §2 Final status and no automatic retry | this run | `secret-helper/broker_http.py:313`, `machine/lib/private-tool-bridge.js:105`, `viewer/app/tool-cli.js:88` | Body loss after final response, withheld data, 204 success, upstream and transport failure semantics in both interfaces |
| §3 Lead-only admission, durable delivery ID and dispatch marker | this run | `viewer/app/card.js:100`, `machine/service.js:3154`, `viewer/app/private-secrets.js:280`, `viewer/app/private-secrets.js:449` | Lost registration replies and replay, stale and old-run first delivery, remote routing and real lead CLI integration |
| §3 Trusted confirmation, full scope and masked submission | this run | `secret-helper/broker_state.py:737`, `secret-helper/broker_state.py:795`, `secret-helper/web/entry.js:298`, `secret-helper/web/entry.js:685` | Private mobile and desktop fixtures, mixed read/write scope, replay-only receipt lookup and isolated TLS owner submission |
| §3 Immutable clock-domain deadlines and safe retirement | this run | `viewer/app/private-secrets.js:300`, `secret-helper/broker_state.py:334`, `secret-helper/broker_state.py:466` | Original-instance reconciliation, ±45-second starts, unhealthy/outage clock cases, late first registration, missing deadline and tombstones |
| §3 In-memory grant, stale owner controls and receipt recovery | this run | `secret-helper/broker_state.py:255`, `secret-helper/broker_state.py:795`, `secret-helper/broker_state.py:994` | Two owner tabs, stale grant and Disable, replay after replacement, receipt lookup after expiry and sign-in renewal |
| §3 Archive and both handoff paths | this run | `viewer/app/threads.js:406`, `viewer/app/handoff.js:133`, `viewer/app/handoff-ops.js:73` | Open-code gate across dispatch, outages and cancellation. Real HTTP older and same-head imports can open while ahead import and export return the usual busy response |
| §3 Status-only notices, stable machine submit ID and local run | this run | `viewer/app/private-secrets.js:127`, `viewer/app/private-secrets.js:155`, `viewer/app/handoff.js:84`, `viewer/app/handoff-ops.js:114` | Crash replay keeps recipient and submit ID, one accepted delivery, ended lead follows the normal queue, and import advance omits previous-run notices |
| §3 Four approved screen states and app rules | this run | `viewer/pages/thread.js:2659`, `secret-helper/web/index.html`, `protocol/app/cards-lead.md`, `docs/guide/private-credentials.md` | Both v3 thread screens and mobile and desktop private entry checked at approved viewports |
| §4 Browser draft, composer, saved idea and free-answer guard | this run | `viewer/pages/credential-guard.js:12`, `viewer/pages/thread.js:106`, `viewer/pages/new.js:838`, `viewer/pages/assistant-popup.js:39` | Browser prevention and post-exposure warning, attachment flow, safe draft retention and recognized examples |
| §4 Hub ingress before persistence and agent guidance | this run | `viewer/app/routes.js:249`, `viewer/app/threads.js:68`, `viewer/app/threads.js:247`, `viewer/app/threads.js:680`, `protocol/app/cards.md` | Structured and non-answer press rejection, saved-idea and initial-message guarding, and no reflected upload name |
| §5 Picker, full runner and protocol checks | this run | `test-support/test-map.json:3`, `test-support/pick-tests.js:14`, `test-support/full-run.sh:145`, `viewer/test/protocol-rules.test.js:34` | Test routing and protocol suites |

## Deviations from plan

The thread cards use the app's current thread header and theme. The private owner page shows live proposals, active keys and receipts in the approved arrangement and displays the exact HTTPS port. Late definitive receipts update historical status without claiming current availability.

## Routers

`AGENTS.md` and `CONTRIBUTING.md` list the private helper fixture commands. `secret-helper/AGENTS.md` covers the isolated service, administrator installer, owner page and fixtures. `machine/AGENTS.md` routes the private tool socket and bridge. `viewer/AGENTS.md` routes request reconciliation and the shared credential guard.

## Validation evidence

- `python3 -m unittest discover -s secret-helper/test` — `Ran 34 tests ... OK`.
- `bash secret-helper/test/install-test.sh` — `PASS secret-helper installer, renewal, sleep lifecycle, uninstall, and refusals`.
- `node --test machine/test/private-secret-tools.test.js machine/test/key-redact.test.js machine/test/folder-tools-run.test.js` — `# tests 60 # pass 60 # fail 0`.
- `node --test viewer/test/app-private-secret-card.test.js viewer/test/card-receipt.test.js viewer/test/protocol-rules.test.js machine/test/private-secret-tools.test.js` — `# tests 76 # pass 76 # fail 0`.
- `node --test viewer/test/app-private-secret-card.test.js viewer/test/card-receipt.test.js viewer/test/protocol-rules.test.js viewer/test/app-chat.test.js viewer/test/app-handoff.test.js viewer/test/app-handoff-import.test.js viewer/test/app-private-secret-integration.test.js viewer/test/app-uploads-archive.test.js` — `# tests 183 # pass 183 # fail 0`.
- `npm --prefix viewer run test:browser -- test/app-private-secret-card.spec.js test/private-secret-owner.spec.js` — `9 passed (3.9s)`.
- `node --test test-support/test/pick-tests.test.js test-support/test/full-run.test.js` — `# tests 30 # pass 30 # fail 0`.
- `node --test viewer/test/app-private-secret-integration.test.js` — `# tests 1 # pass 1 # fail 0`. The lead CLI issued a card through the real app services, then supplied a dummy value to the isolated TLS broker. The CLI received projected response data and a previously started MCP bridge used the same grant for a second operation with HTTP 204. The test checked the upload route and scanned isolated hub and machine state for the value.
- `systemd-analyze verify` on rendered unit copies with local fixture paths and a loopback listen address — exit 0. This validated unit syntax without starting units.

Worker reports and their command output are under `docs/plans/private-secret-entry/reports/`.

## Known gaps and residual risks

All credentials used during verification were dummy values. The authorized owner environment still needs to check protected checkout provenance and ownership, actual Tailscale operator/certificate permissions, privileged installation and renewal, socket activation and network binding, kernel swap and dump settings, hibernation ordering, and sign-in and private entry from the trusted tailnet device. The exact owner checks are in `secret-helper/README.md`. This build made no privileged service changes.

An owner trusts the approved upstream with the credential. Processes running under the authorized machine UID can invoke the approved operations while their grant is active. A credential already posted to chat remains in that history until addressed outside this feature.

## Remediation rounds

### Attempt 1

GPT found seven gaps. Gemini reported a pass. The remediation record preserves both the round 14 coverage and the required changes. See [REMEDIATION-1.md](REMEDIATION-1.md).

- The broker sweeps idle state once per second, clears expired grants, stops their in-flight calls where possible, and retains status receipts. The isolated Python suite passed 36 cases.
- Late historical cards show supplied status without implying an active grant. A lead can mark a replacement, which adds the confirmed code to the preceding exposed-message warning. Dismissing it restores the ordinary request card.
- The real broker returns evidenced destination metadata and a refusal reason. The 390 × 844 app screenshots cover the full request and warning controls. The private mobile page places active-key removal at the bottom by default. The desktop page groups sign-in, approval and active keys, with recent submissions below.
- Chromium and Firefox passed 20 combined browser checks. The combined hub and machine checks passed 192 cases, including the real broker refusal and replacement marker. The installer fixture and 30 routing tests passed.

### Attempt 2

GPT identified four remaining differences from the v3 screens. Gemini reported a pass. Both reported that the previous functional changes passed. See [REMEDIATION-2.md](REMEDIATION-2.md).

- On the mobile thread, Talk about it uses its own row and redundant author rows are removed for private cards. The usual Export menu still shows the private-request gating reason. The exposure warning names the lead and says it left the key out of its reply. When the main composer detects a credential, it clears the field and shows the paused placeholder while keeping the scrubbed draft.
- The mobile owner view places the paste form at 419 px in the 390 × 844 fixture. The next heading starts beyond the first viewport so it does not collide with the removal strip. At 1280 × 900, all three desktop owner panels and their controls fit with space below. The owner approval explanation stays visible under the panel heading, and proposal labels use New or Update.
- The combined Chromium and Firefox run passed 20 tests. It checked the mobile geometry and warning pause, the desktop approval controls and all previous owner-page scenarios.

### Attempt 3

Gemini passed. GPT measured the remaining mobile spacing difference and reproduced loss of safe edits during a paused draft and a Firefox action assertion race. Both confirmed the handoff and Round 14 cases. See [REMEDIATION-3.md](REMEDIATION-3.md).

- Fixed the mobile 10 px spacing between private request cards and sized the waiting card through padding and button sizes. The viewport tests check its geometry together with the three headings and visible controls.
- Persisted last safe text in the paused composer across edits, reload and repeated detection. The ordinary draft remains plain sanitized text. The thread accepts a newer draft from the other view and writes restored Take back text through the guard. Explicit private-entry requests restore the merged text without either credential.
- The browser assertions wait for both action responses and wait for the composer to finish sending before dismissing the exposure warning. The final combined run passed 22 browser checks. The dark-theme thread run passed 14 checks, and five repeats of two targeted Firefox cases passed. The related draft and Take back browser suites passed 17 checks. The hub/card checks passed 47.

### Attempt 4

Both verifiers confirmed safe edits now survive reload, the action timing fixes hold, and Round 14 behavior passes. Gemini passed all checks. GPT found that the waiting card was 16.5 px shorter than v3 and that the composer trimmed indented text and deduplicated repeated paragraphs. See [REMEDIATION-4.md](REMEDIATION-4.md).

- The waiting card now has three lines of directions and sizes the Talk about it button to its label on the second row. At 390 × 844 it measured 374.0 px in Chromium and 374.1 px in Firefox, matching the corresponding v3 captures. The adjacent cards still have 10 px gaps and the controls fit.
- The composer preserves all scrubbed draft text, including indentation, blank lines and repeated paragraphs. The request action appends guidance with the credential-removed markers still present so it can preserve surrounding characters verbatim.
- The combined Chromium and Firefox run passed 22 tests. The dark-theme thread run passed 14.

### Attempt 5

Both verifiers confirmed the four earlier thread and owner fixes and the Round 14 cases. GPT measured a remaining alignment difference in the desktop owner panels. See [REMEDIATION-5.md](REMEDIATION-5.md).

- The desktop paste form sits at about y=401–554 px and the three equal owner panels at about y=598–795 px in both browsers, within 4 px of v3. The narrower collapsed operation summaries open to the full details. Proposal and tool lists scroll for extra content. Sign out, Approve destination, Reject and the active Remove key fit in the default view. Recent submissions follow the three panels.
- The mobile form and removal strip retained their earlier positions. The combined browser run passed 22 checks, and the independent dark-theme owner run passed eight.

### Attempt 6

Both verifiers confirmed the desktop v3 proportions. GPT found new horizontal overflow from long operation paths in its real broker probe. See [REMEDIATION-6.md](REMEDIATION-6.md).

- The shared owner page wraps long operation paths and IDs, including unbroken text, while keeping the exact operation and schema available. The proposal list's visible and scroll widths both measured 225 px in Chromium and Firefox, collapsed and expanded with real broker metadata.
- The combined browser run passed 24 tests. The new browser regression exercises 1280 px, 720 px and 390 px layouts, complete disclosure, vertical scrolling, and approval and rejection.

### Attempt 7

Both verifiers confirmed the long path and ID wrapping. GPT identified an independent heading overlap at the 720 px desktop breakpoint. See [REMEDIATION-7.md](REMEDIATION-7.md).

- Desktop owner headers can wrap within their own columns. The gap between heading and control keeps short headers on one row at the approved 1280 px viewport. The owner page checks passed all 10 Chromium and Firefox tests, including containment and actual Refresh at 720, 820 and 1280 px. The isolated real broker heading probe passed at all three widths in both browsers.

### Attempt 8

Both independent verifiers passed the responsive owner views and Round 14. The first full-run command stopped before writing its summary. A complete rerun on the same commit found four branch gaps and two browser failures reproduced on the comparison commit. See [REMEDIATION-8.md](REMEDIATION-8.md).

- The convergence test checks that an import advance rotates the local run ID, clears stale notice keys, and preserves the rotated ID after a finalization fault. It normalizes fresh UUIDs only when comparing independent fixtures. The exact retraction assertion now includes the private request card kind.
- The Linux machine-owned MCP bridge stays in eligible launches while project-tool reporting uses only project folder extras. Existing invalid and missing config behavior, tool status ownership, and warning reset are restored. Multi-repo and Windows forwarding tests check the Linux bridge while preserving their existing project tool expectations.
- The worker ran 180 handoff and hub checks and 48 on private cards and imports. The combined machine checks passed 80 cases, and the combined isolated integration, private card and import tests passed 49.

### Attempt 9

Both verifiers passed the full-run retry files. GPT demonstrated that valid near-limit project data could still displace the Linux bridge in Codex. See [REMEDIATION-9.md](REMEDIATION-9.md).

- Codex now gives the machine-generated private bridge up to 8 KiB of separate headroom within a 112 KiB combined quoted argument bound. Only the machine-generated entry carries the internal marker for that allowance. The ordinary 64 KiB project and folder allowance, tool precedence and warnings remain in effect.
- Actual launch and connector fixtures cover project configuration at and above its limit, folder precedence, unmarked entries, connector contracts and non-Linux eligibility. The worker's targeted runs passed 93 tests, including the isolated broker integration.

## Full verification

Both independent verifiers passed attempt 10. No rare paths were accepted. The full repository run used the commit below.

```text
commit 7fbdaa0cc217264e86eb5c27ceb7b57ae3439dd1
suite viewer-browser exit 0 seconds 1005
suite viewer-node exit 0 seconds 315
suite machine exit 0 seconds 247
suite test-support exit 0 seconds 59
suite sensitivity exit 0 seconds 7
suite codex exit 0 seconds 27
suite install exit 0 seconds 76
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 39
```

The browser suite passed 2,659 tests with 47 fixture-declared skips. Neither Chromium failure from the first full run recurred on the verified commit.

## Push protection repair

GitHub rejected the unpublished branch because Stripe-shaped test fixtures appeared in its commits. Generic test-only Bearer strings now exercise the same credential detection and rejection paths. The unpublished branch was consolidated and brought up to current main. The original history is held in a local backup branch.

After merging GPT lead recovery, the machine suite detected that the private-tool launch fixture had rewritten the local Antigravity hooks. The exact previous file contents were restored. The fixture now stubs the hook installer while exercising real launch-configuration assembly.
