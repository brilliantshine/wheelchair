# Remediation 4 — Surviving Archive findings

Independent verifier checked `afbf1ea867eb3e8938f86e6c823030cdd8049ef7`. All three Check Once Built rows and the direct rejected-retry custody case passed. The independent verifier's three core Archive screenshots and the package warning screenshot were checkpointed together.

## Verifier gaps

GAP: Legacy Archive dispatch (T11 recurrence, two attempts used) — A legacy planning retirement sent a machine DELETE after confirmed Archive committed and returned HTTP 202. A separate probe showed that a late refusal from the initial legacy request still returned the old refusal instead of the confirmed operation’s pending status. — `viewer/app/threads.js:731`, `viewer/app/threads.js:805`, `viewer/app/planning.js:392`, [legacy probes](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/legacy-probe.log)

GAP: [package-warning] First-tap package warnings (T10 recurrence, two attempts used) — A coordinator warned that its only member would keep running after Archive had confirmed that member stopped. Unresolved handoff ownership kept the package item open for reconciliation and also made it count as running in the warning. — `viewer/app/packages.js:65`, `viewer/app/archive-confirmed.js:122`, [package probes](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/package-edge-probes.log)

GAP: Export dispatch — Archive committed before the prepared export push sent any bytes. The push then reached the isolated machine endpoint, and its reply caused the hub to publish the download and mark the thread handed off. — `viewer/app/handoff.js:428`, `viewer/app/machine-client.js:87`, [export probe](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/export-probe.log)

GAP: Package completion — A carried merge made the last archived member count as merged and produced a package `finished_at` stamp while an unresolved export marker still held ownership open. — `viewer/app/packages.js:57`, `viewer/app/packages.js:324`, [package probes](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/package-edge-probes.log)

GAP: Final transcript evidence — Codex transcript discovery swallowed `EACCES`. The machine returned HTTP 200 with cleanup complete, recorded “provider reported no transcript,” and dropped the session even though its final complete record remained in the source file. — `connectors/codex/machine.js:571`, `machine/lib/archive-confirmed.js:609`, [Codex probe](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/codex-probe.log)

GAP: Browser Spec — Firefox intermittently failed `header and pinned offsets stay stable across both overlays`. The initial sample was `[57, "13px", "68px"]` and changed to `[57, "57px", "112px"]` after opening the menu. The comparison file passed, including this check. Focused repeats passed 16 times on the candidate and 24 times on the comparison commit. — [Exact browser rerun](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/browser-rerun.log:291) · [Comparison file](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/browser-compare.log)

## Disposition

| Task | Gap | Attempt budget and current action |
|------|-----|-----------------------------------|
| T11 | Legacy Archive dispatch | Two fixes used. Escalated to the lead for a decision. |
| T10 | First-tap package warnings | Two fixes used. Escalated to the lead for a decision. |
| T14 | Export dispatch | First fix available. Hold dispatch until the surviving-gap decision. |
| T15 | Package completion | First fix available. Hold reconciliation work until the surviving-gap decision. |
| T16 | Codex transcript discovery | First Codex discovery fix available. Hold implementation until the surviving-gap decision. |
| T17 | Browser Spec stability | A failed exact Spec test is a required fix. The comparison test did not reproduce the error. Hold implementation until the surviving-gap decision. |

The lead received the exact surviving evidence and the other four findings. Full verification has no clean independent verdict. No new fix started in this round.

## User decision and revised invariant

**Revise and fix** was accepted on card `c74a271d-6553-41fa-80a8-8ccc6d2e5c7c`. This bounded revision supersedes the hold above. The direct remediation exception covers these six findings. The shared gate for an already prepared machine request is the actual dispatch boundary for legacy Archive mutations and export push. Planning retirement, the first legacy Archive POST and follow-up aside retirement use that same gate. A confirmation between preparation and send prevents the send. A request already dispatched may settle and contribute only the exact permitted evidence. The caller gets the canonical confirmed Archive status for a late result or refusal. Confirmation does not wait for remote I/O.

Package warnings count stopped unresolved members separately and package completion checks ownership before merge evidence. Codex Archive discovery retries transient filesystem errors while keeping the exact session and source. Sticky offsets are committed with the render, so delayed observer delivery cannot change the initial geometry when a menu opens. The exact invariants and regression scope are recorded in PLAN.md. Automatic interrupted-export recovery belongs to the dependent follow-up.

If independent verification finds an unresolved violation of the revised invariants, report it to the lead before another implementation round.

## Integrated checks

The exact Hub, Machine and Browser Spec commands passed with 490, 302 and 271 tests. The focused suites passed 223 Archive and protocol tests, 168 Archive, handoff and package tests, five machine preservation tests, and 25 browser handoff tests. The Firefox offset regression reproduced on the previous production code when observer delivery was held, then passed six repetitions after the render change. The held planning and export transport probes made no machine mutation after confirmation. Late legacy refusals returned both the pending and complete outcomes in their respective cases. The package regression kept the coordinator unfinished after both local merge and carried merge evidence. Codex retained the exact session and copied the final record after access returned.

## Independent verification of the revised invariant

Attempt 5 checked `ae68bfb5312533a2aa86c809eeccde8ffe426647` and returned FAIL. The four prepared transport paths passed independently: initial legacy POST, planning retirement, legacy aside retirement and export push. Already dispatched exact export evidence stayed available through Download. All three Check Once Built rows and the direct rejected-retry case passed. The exact Spec commands passed 490 hub, 302 machine, and 271 browser tests. The focused suite passed 223 hub tests and reproduced the old Firefox problem with observer delivery held.

GAP: Export follow-up aside dispatch — A successful export entered its aside cancellation loop before confirmation. The verifier held transport preparation for the first cancellation, received `202` from authenticated confirmed Archive, checked the persisted operation, then released preparation. Two export follow-up aside DELETEs reached the machine after confirmation. The Export caller returned the canonical pending conflict. Evidence: `viewer/app/handoff.js:501` and [the failing HTTP probe](/tmp/wc-1000/b8867c68d1ef/wc-scratch-q2SkZZ/transport-results.log:87).

The result is `9eb26f87-759c-4137-8616-00b210694494`. Its three comparison captures were checkpointed. The remaining dispatch violation is escalated under the approved stop rule. The implementation is parked, and the full run awaits a passing independent verdict.

## Narrow cleanup ownership approval

The user selected **Unify cleanup** on `fa80c758-416e-4d29-a05b-4b4b2efe5f56`. Direct remediation uses the existing verification-stage launch exception. The new invariant and regression cases are recorded in PLAN.md. Export and legacy Archive share the aside sweep. Export managed-session stops and frozen gated retirement are ordered at the same prepared transport boundary. Confirmation records exact sends in its operation and hands remaining stops to the existing machine workflow. The dependent interrupted-export recovery work is unchanged.

Integrated exact Spec commands passed 490 Hub, 303 Machine and 271 Browser tests. Focused Hub checks passed 227, and the sudo contract passed nine. Prepared aside and managed-session sends stayed at the hub after confirmation. Already admitted requests recorded one exact identity each, with no second legacy send. The unknown aside reply retained both obligations for confirmed Archive. Normal export stopped its aside and session and served its exact download. The gated-retirement and real machine drain tests also passed. A fresh independent verifier and full run are outstanding.

## Independent verification after cleanup unification

Attempt 9 checked `a4ccace4a5869d771e4485bc59d51f99a8a5701f` and returned FAIL. The exact commands passed 490 hub, 303 machine, and 271 browser tests. The 227 focused hub tests passed on rerun after one fixture port collision. The 55 integration checks, 13 picker checks, and nine sudo contract checks passed. All three Check Once Built rows and the direct rejected-retry case passed. The original export follow-up race, shared aside sweep, managed-session stop, frozen gated retirement, held positive and lost results, and ordinary export with exact Download also passed.

| Remaining mechanism | Independent evidence |
|---|---|
| Ordinary gated restart retirement uses the unscoped path in `viewer/app/succession.js:1165`. One POST left after Archive returned `202`, with zero admitted cleanup sends in the durable operation. The real machine accepted the unscoped request after its fence and returned `409` for the scoped request. | [Hub probe](/tmp/wc-1000/a1ec98759e2d/wc-scratch-xR6MXp/http-exact-results.log:90) · [Machine probe](/tmp/wc-1000/a1ec98759e2d/wc-scratch-xR6MXp/machine-gated-probe.log:3) |
| The live-restart replacement retirement at `viewer/app/live-restart.js:545` prepared an unscoped POST that left after Archive returned `202`. The operation recorded zero admitted cleanup sends. | [Probe](/tmp/wc-1000/a1ec98759e2d/wc-scratch-xR6MXp/http-exact-results.log:120) |
| The live-restart `stop_pending` retry at `viewer/app/live-restart.js:1285` sent an unscoped stop after Archive returned `202`. The operation recorded zero admitted cleanup sends. | [Probe](/tmp/wc-1000/a1ec98759e2d/wc-scratch-xR6MXp/http-exact-results.log:150) |
| The initial live-restart stop at `viewer/app/live-restart.js:1234` prepared transport inside the thread write. Confirmation remained unanswered and the thread active during the hold. The stop sent before the browser received `202` after release. | [Probe](/tmp/wc-1000/a1ec98759e2d/wc-scratch-xR6MXp/live-initial-final.log:2) |

Round 9 replaced a verifier that ended twice without a report. The accepted result is `61e8182a-d69a-4aaa-9fda-6cbc10ed0116`, and all three comparison captures were checkpointed. The four failures are escalated under the cleanup approval's stop rule. The implementation is parked. The full run did not start.

## Bounded restart cleanup approval

The user selected **Fix restart cleanup** on card `b487d525-26da-4c00-b688-47c3abfc851f`. Direct remediation covers the four reproduced restart paths and equivalent restart-retirement entry points. Exact stopped, retired and unadmitted receipts use the shared prepared dispatch boundary. The first stop keeps its durable intent and disconnect checks while transport preparation runs outside the thread write. Confirmation retires an in-progress attempt and owns any unsent cleanup. The machine derives admission from the validated request identity even without a query. Independent Full verification and the full run remain required.

The integrated exact commands passed 496 hub, 304 machine and 271 browser tests. All eight held-transport cases passed for ordinary gated retirement and live initial stop, retry and replacement retirement. The previously blocked initial confirmation failed the new timed probe on production from `c27d218de`. The real machine passed the unscoped drain and the late restart, unadmitted, abort and managed-lead DELETE refusals. The overlapping and failed first retirement tests passed with marker persistence outside the per-session finalization lock.

## Independent restart cleanup verdict

Round 10 checked `b990181fdb76eb9623fdd1f813b493adda35d158` and returned FAIL. All four reported cleanup paths passed through authenticated viewer HTTP with preparation and replies held. The real machine drained an admitted unscoped stop once, rejected the late stop and retirement entry points, and preserved inspection and overlapping retirement. All three Check Once Built rows and the direct rejected-retry case passed. The exact suites passed 496 hub, 304 machine on rerun, and 271 browser tests. The machine picker hit the connector-name guard with the same assertion on the comparison commit.

GAP: Gated activation escaped the restart cleanup boundary. A held activation in `viewer/app/succession.js:1515` sent after authenticated Archive returned `202`. The separate real-machine probe got `200` from the activation and found `succession_activated: true` on disk after the fence was durable, while stop was still draining. The machine entry is `machine/service.js:719`. [Hub probe](/tmp/wc-1000/7d0bb2e4f65d/wc-scratch-QCCvyZ/gated-activation.log:24) · [Machine probe](/tmp/wc-1000/7d0bb2e4f65d/wc-scratch-QCCvyZ/machine-activation.log:24)

The accepted result is `01e98e82-1463-4d77-a07f-a4cec6bddacf`. Its three comparison captures were checkpointed. The activation finding goes to the lead under the stop rule before another revision. The implementation is parked and the full run did not start.

## First repair of the distinct activation dispatch

The lead confirmed that the existing restart ownership approval `b487d525-26da-4c00-b688-47c3abfc851f` covers this first activation repair. Attempt 10 independently passed ordinary gated retirement, the initial live stop, the pending stop retry and replacement retirement. The new issue is a positive activation that allows an idle replacement to take input. Prepared activation now checks the exact current lead and initialization gate. A late receipt adds Archive evidence only. The machine uses the same runtime fence at activation, predecessor fence and release mutation, and waits for admitted work. Ready and promotion commits and initialization dispatch reject archived state. The dependent handoff split is unchanged.

### Independent round 11

Verifier 11 reported FAIL in its session on `0b4e831f37a76e5012fb7ed4834e3960752b7128`. Both gated activation probes and the four prior stop and retirement mechanisms passed. The remaining violation is the Enter keypress from an already admitted successor initialization. The real-machine probe held the submit after persisting its Enter intent, established the durable Archive fence, and resumed the submit. It recorded one tmux Enter after the fence and returned HTTP 200 with an accepted turn. `machine/lib/lead-input.js:464` checks the fence at session-lock entry. The `send-keys` at `machine/lib/lead-input.js:906` follows asynchronous receipt and focus checks without a new Archive check. Ordinary pre-Archive initialization sent Enter and returned the expected receipt. [Independent machine probe](/tmp/wc-1000/10aa4d8d0f86/wc-scratch-6go2iY/machine-initialize.log:23)

The exact Spec results were 496 hub, 306 machine on isolated rerun, and 271 browser tests. All three Check Once Built rows and the direct rejected retry passed. The machine picker connector-name failure matched the comparison commit. The verifier's terminal showed its report and the response to a status nudge, but no accepted result or comparison roster receipt appeared. Comparison lookup returned `comparison authority refused`. The implementation is parked and the full run did not start.

### Machine input effect and round 11 disposition

The lead confirmed that the first repair of the machine Enter effect is covered by `b487d525-26da-4c00-b688-47c3abfc851f` and the direct-remediation exception. The enrolled submit and the confirmed fence now order the synchronous Enter effect after the awaited composer and intent checks. A receipt blocked before paste is durably unsent. A receipt blocked after paste remains buffered with its owned draft and no Enter evidence until confirmed pane retirement settles it. A proven Enter before the fence keeps its receipt for replay. The legacy restart submission also rechecks after its protected boundary, and an armed startup retry stops at the confirmed fence. Direct non-enrolled raw input already checks before its synchronous send. The enrolled terminal controller refuses unscoped submission keys on owned initialization drafts. The interrupted-export follow-up remains separate.

Verifier 11 retried its complete original report after a direct request. The authored terminal report retained the original comparison block and capture paths. No accepted result appeared, and comparison status for `3be4356b-f615-4876-94de-0d42adf69d38` returned `comparison authority refused`. After the turn ended and these checks were repeated, `archive-verify-11` was retired via the normal session stop. Session list confirmed `stopped` and `live: false`. The original report and capture files remain evidence of the probe. The verdict and comparison entries were never registered, and the replacement uses a fresh cohort on the repaired commit.

### Independent round 12

Accepted result `e3d62154-0fc6-4e32-b64d-10b2fd20f1d0` returned FAIL on `c0c6b214441336bb51bb8a350a93999649fbc7da`. The checkpoint enrolled all three comparison captures. The held enrolled initialization, before-paste outcome, earlier accepted Enter, normal replay and legacy restart regressions passed. The exact suites passed 496 Hub, 311 Machine and 271 Browser tests. All Check Once Built rows and the direct rejected-retry case passed.

The remaining reproduced path is ordinary legacy submit. `machine/service.js:3513` checks the last machine input effect only when the session is an idle successor or the request carries restart context. An ordinary authenticated Claude submit resumed from the paste delay after the fence. An ordinary authenticated Codex submit resumed after its protected boundary persisted. Each issued one tmux Enter, returned HTTP 200 and recorded an active accepted turn. This is covered by the Spec's requirement to freeze submit and Enter. [Independent authenticated probe](/tmp/wc-1000/4ceb0d717ff8/wc-scratch-xRvidK/legacy-effective-probe.log:3)

The exact verifier was stopped after its checkpoint. The full run did not start.

### First ordinary legacy input repair and effect audit

The lead authorized this first repair of ordinary legacy submit under the existing Archive input approval and direct-remediation exception. Round 12 passed the enrolled initialization and restart-context repairs. Ordinary submits share their final Archive check without requiring an idle startup or restart flag. The prepared Codex receipt stays pending while its keypress is still being prepared. If Archive wins, the attempt restores the prior protected receipt and boundary. A pasted draft remains discoverable until stop. Both tools continue to submit and replay normally on an open thread.

| Managed input path | Final effect check |
|---|---|
| Legacy, managed, restart, and initial-message submits | Shared `runSubmit` checks before paste and after awaited protected preparation. The common tmux call checks confirmed ownership at the terminal effect. |
| Enrolled submits and consultations | `lead-input.js` checks before actual paste and Enter. Enrolled receipts keep their unsent, buffered, uncertain, and accepted distinctions. Consultation keeps a pasted draft when the final check refuses Enter. |
| Browser raw keys and enrolled terminal keys | Unenrolled keys use the guarded tmux call. The enrolled controller rechecks after persisted permission or interrupt intent and provider evidence. On refusal it clears a pending dismissal or records the interrupt as refused. Editing and navigation use the same final check. |
| Startup prompt answers, initial input, and startup Enter retries | Readiness checks Archive before answering prompts, initial input uses `runSubmit`, and the retry checks the fence before sending. All use the guarded tmux call. |
| Compaction command, repeats, and draft cleanup | Compaction paste and every Enter use the shared tmux boundary. Draft cleanup exits when Archive owns the pane. |
| Detached login and tools without a managed input pane | Detached login has no managed thread and retains its existing input path. Headless asides and tool processes use their existing launch and stop paths. |

The held Claude and Codex cases, ordinary controls, earlier restart and initialization tests, and shared managed tmux effect passed locally. A scratch control without the applicable effect checks failed both ordinary held probes, the managed tmux case, and the prepared permission and interrupt cases. The approved interrupted-export handoff split remains in place.

### Independent round 13 and protected receipt repair

Accepted result `f1aea754-ee04-47c6-93ef-538a0abd37a1` returned FAIL on `aa9eb425236ac22a53c45fcd157df104becb9333`. Three comparison captures were checkpointed and the verifier stopped. Both authenticated ordinary submit probes, normal replay and the managed terminal effect audit passed. The exact suites passed 496 hub, 316 machine and 271 browser. All three Check Once Built rows and the direct rejected-retry case passed.

The first ordinary legacy input repair still exposed the second protected Codex boundary to a late callback before Enter. An authenticated hook for the first same-text send reported the second submit ID as done after the durable Archive fence. The hub then marked the wrong archive queue row delivered. The second submit ultimately returned 409 and the machine recorded one Enter total. [Independent probe](/tmp/wc-1000/85d8d4a3177d/wc-scratch-ZnO1Es/codex-late-hook-1.log)

The bounded second repair uses the existing per-session hook lock across protected boundary preparation and its Enter or rollback. Concurrent receipt reads still report pending. A late hook waits for the prepared state to resolve, then can only see the earlier valid receipt if Archive refused Enter. The confirmed fence does not take that hook lock. The authenticated regression returned 202 while the second send and first callback were held, then published completion for the first identity only. With the hook ordering removed, the unchanged regression reproduced the false second ID. Terminal input coverage and the dependent export split remain governed by the approved plan.
