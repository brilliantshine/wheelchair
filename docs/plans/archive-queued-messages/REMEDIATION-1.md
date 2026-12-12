# Remediation 1 — Archive independent verification

Commit checked: `7567ac1e97ee1537991cad10871ac7fd6638a41c`.

The six gaps are fixable within the approved Spec. Ordinary unreadable files, receipt retries, and user-facing evidence are normal use. The alternative Kimi case is in the first required Check Once Built row.

## Verifier gaps

GAP: Preserve attachments — Confirmed Archive sends `keep: []` for ordinary sent and queued attachments referenced in messages. The machine then deletes the upload directory, and archived chat still lists the queued attachment reference without a readable file. Evidence: `viewer/app/archive-confirmed.js:229`, `:685`, `machine/lib/archive-confirmed.js:558`, `:589`, [preservation probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/preservation-probe.log).

GAP: Check once built #1 — A fatally ended Kimi session with a discoverable final record is forgotten if transcript discovery temporarily fails. The isolated machine returned HTTP 200, recorded “provider reported no transcript,” and dropped the session after discovery hit `EACCES`. The existing bound-source test passed. Evidence: `connectors/kimi/machine.js:281`, `machine/lib/archive-confirmed.js:603`, `:507`, [Kimi probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/transcript-probe.log).

GAP: Machine receipt ordering — The hub rejects a regressed receipt when applying evidence, then still uses it to finish Archive. A revision-8 preserve reply marked cleanup complete after revision 11 had reported it outstanding. Evidence: `viewer/app/archive-confirmed.js:700`, `:822`, `:831`, `:789`, [receipt probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/stale-receipt.log).

GAP: Retained artifact location — The hub reports a checkout as retained even when the completed machine receipt explicitly records `removed: true`. The browser uses that projection to label artifacts as kept in the removed checkout. Evidence: `viewer/app/archive-confirmed.js:539`, `viewer/pages/thread.js:4516`, [projection probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/projection-probe.log).

GAP: Last plan status — Confirmed Archive can finish with an old saved status despite a readable `PLAN.md` before preservation. The probe read `verifying` from the checkout and found `planning` still persisted after completion. Evidence: `viewer/app/archive-confirmed.js:786`, `viewer/app/views.js:145`, [preservation probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/preservation-probe.log).

GAP: First-tap warnings — A settled handoff is described as unfinished, and a finished package without a closing summary receives no summary warning. Evidence: `viewer/app/archive-confirmed.js:114`, `viewer/app/packages.js:18`, [projection probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/projection-probe.log).

## Tasks

### T5

T5 — Preserve sent and queued uploads

GAP: Preserve attachments — Confirmed Archive sends `keep: []` for ordinary sent and queued attachments referenced in messages. The machine then deletes the upload directory, and archived chat still lists the queued attachment reference without a readable file. Evidence: `viewer/app/archive-confirmed.js:229`, `:685`, `machine/lib/archive-confirmed.js:558`, `:589`, [preservation probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/preservation-probe.log).

Ownership boundary: viewer/app/archive-confirmed.js and viewer/test/app-uploads-archive.test.js. Deliver the fix, targeted regression, and docs/plans/archive-queued-messages/reports/T5.md. Other production and test files are outside this task.

Use the existing recognized attachment reference parser and legacy keep collection where reusable. Preserve only validated thread-owned upload names from all admitted sent/queued representations, with the existing lead/sub-lead files and previously kept files. Account for ordering around moveQueues and existing archived-operation records from before this correction. Persist the closure of known keep obligations before sending preserve, retaining pre-admission captured references as a floor. Reuse evidence in archived input history without re-delivering it. Avoid foreign thread/machine paths and arbitrary filenames; the machine's keep manifest remains private. Add an exact regression like the preservation probe. Seed both an ordinary sent and queued attachment, verify exact keep names on preserve and readable real kept names in archived chat. Also seed an unrelated reference that must not become owned. The verifier's probe log is available from the quoted gap. Own only your named test and archive-confirmed functions newOperation, stepBody or dedicated keep helper; message the sub-lead before touching other functions in that file.

Exact validation:
npm --prefix viewer test -- test/app-uploads-archive.test.js

### T6

T6 — Keep Kimi transcript custody when discovery fails

GAP: Check once built #1 — A fatally ended Kimi session with a discoverable final record is forgotten if transcript discovery temporarily fails. The isolated machine returned HTTP 200, recorded “provider reported no transcript,” and dropped the session after discovery hit `EACCES`. The existing bound-source test passed. Evidence: `connectors/kimi/machine.js:281`, `machine/lib/archive-confirmed.js:603`, `:507`, [Kimi probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/transcript-probe.log).

Ownership boundary: connectors/kimi/machine.js, relevant provider or machine router if required, machine/lib/archive-confirmed.js and machine/test/service.test.js. Deliver the fix, targeted regression, and docs/plans/archive-queued-messages/reports/T6.md. Other production and test files are outside this task.

Use the existing provider transcript path and archive-only strict observation where needed; do not broaden ordinary live polling failures. Distinguish positively scanned absence after stop from incomplete enumeration or an unreadable candidate (EACCES etc). Treat unknown/unavailable discovery as pending with so-far exact session, source if known, and copy retry metadata. Only tolerate a positive absent path when the provider's discovery contract proves absence. Preserve incompatible wire detection and ordinary behavior. Run the fatally ended Kimi bound-source check and add the unbound fatal Kimi test where a real complete final record becomes discoverable after simulated EACCES; assert no premature HTTP 200, retained metadata/session and later exact copy. Review provider call sites for the optional strict path. Read the connectors router and machine router.

Exact validation:
bash machine/test/run.sh machine/test/service.test.js

### T7

T7 — Apply only current machine receipts

GAP: Machine receipt ordering — The hub rejects a regressed receipt when applying evidence, then still uses it to finish Archive. A revision-8 preserve reply marked cleanup complete after revision 11 had reported it outstanding. Evidence: `viewer/app/archive-confirmed.js:700`, `:822`, `:831`, `:789`, [receipt probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/stale-receipt.log).

Ownership boundary: viewer/app/archive-confirmed.js receipt handling and viewer/test/app-durable-lead-delivery.test.js. Deliver the fix, targeted regression, and docs/plans/archive-queued-messages/reports/T7.md. Other production and test files are outside this task.

The mutation result must prove the same operation accepted the exact valid receipt before any decision about stop/drain, pending/attention, destructive preserve or package and final status uses it. Reject stale older and wrong-operation evidence atomically and keep latest successful proof; exact cumulative repeat remains idempotent. Avoid stale status writes after a rejected reply. Reuse bounded retries. Seed a higher pending revision, return an older structurally valid complete preserve response and prove it cannot finish or advance status; assert a later valid receipt can finish once. Only change receipt mutation/step and minimal guards in run; out-of-scope sections belong to other tasks.

Exact validation:
npm --prefix viewer test -- test/app-durable-lead-delivery.test.js

### T8

T8 — Stop labelling a removed checkout as retained

GAP: Retained artifact location — The hub reports a checkout as retained even when the completed machine receipt explicitly records `removed: true`. The browser uses that projection to label artifacts as kept in the removed checkout. Evidence: `viewer/app/archive-confirmed.js:539`, `viewer/pages/thread.js:4516`, [projection probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/projection-probe.log).

Ownership boundary: viewer/app/archive-confirmed.js checkout projection and viewer/test/app-chat-wire.test.js. Deliver the fix, targeted regression, and docs/plans/archive-queued-messages/reports/T8.md. Other production and test files are outside this task.

A receipt for this exact checkout explicitly marked removed with no retention error projects no retained path; remaining valid custody on a distinct repo must not mask that result. Reuse the tool's existing checkout ownership semantics for safe missing-path proof, default honestly while pending, and avoid showing a stale recorded worktree after successful removal, including after reload. Preserve existing branch and path eligibility for genuinely kept checkout artifacts. Audit the shared checkoutState call sites (including scoped reopen) for preserving behavior. Add a direct projection regression on removed and retained evidence.

Exact validation:
npm --prefix viewer test -- test/app-chat-wire.test.js

### T9

T9 — Capture readable plan status before machine preservation

GAP: Last plan status — Confirmed Archive can finish with an old saved status despite a readable `PLAN.md` before preservation. The probe read `verifying` from the checkout and found `planning` still persisted after completion. Evidence: `viewer/app/archive-confirmed.js:786`, `viewer/app/views.js:145`, [preservation probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/preservation-probe.log).

Ownership boundary: viewer/app/archive-confirmed.js preserve preparation and viewer/test/app-live-restart.test.js. Deliver the fix, targeted regression, and docs/plans/archive-queued-messages/reports/T9.md. Other production and test files are outside this task.

Use views readStatus and existing local/remote plan detection to capture otherwise obtainable status before the first preserve call can remove checkout. Prefer current readable checkout status and preserve the last known status on I/O failure. Never wait on it before Archive admission or while holding the short admission lock. Persist only for the exact still-current archive operation and checkout identity; pre-preserve reads must not reopen or mutate Git. Review both local and away cases for authentic ownership/read-only boundaries. Seed old last_status, readable differing PLAN.md and simulated preserve removing it or invalidating route; prove the new plan status is durably captured before destructive dispatch.

Exact validation:
npm --prefix viewer test -- test/app-live-restart.test.js

### T10

T10 — Use exact handoff and package facts in first-tap warnings

GAP: First-tap warnings — A settled handoff is described as unfinished, and a finished package without a closing summary receives no summary warning. Evidence: `viewer/app/archive-confirmed.js:114`, `viewer/app/packages.js:18`, [projection probe](/tmp/wc-1000/be1182002864/wc-scratch-IanEN0/projection-probe.log).

Ownership boundary: viewer/app/archive-confirmed.js warnings and viewer/test/app-packages.test.js. Deliver the fix, targeted regression, and docs/plans/archive-queued-messages/reports/T10.md. Other production and test files are outside this task.

A settled handed-off copy is local-only, with continued destination/remote handoff unaffected. Use the shared actual handoff ownership predicate for unresolved warnings; distinguish settled history from unsettled import, Undo or export. Use existing package summary/closing semantics (including pending or finished package missing its summary) and preserve owned open member warning. Keep full/compact projection consistent, no extra acknowledgement. Add supported fixture cases for settled local/away, unresolved attempt holding custody, owned open member and missing closing summary. Do not change package completion semantics or recover lost results.

Exact validation:
npm --prefix viewer test -- test/app-packages.test.js

## Launch blocker and isolated evidence

The original six Claude Standard launches returned `wc: hub unavailable`. The exact T6 attempt `archive-remediate-1-T6` retried on 2026-12-11 at 13:51:26 UTC and exited 1 at 13:53:00 UTC. The exact T5 attempt `archive-remediate-1-T5` retried at 13:53:00 UTC and exited 1 at 13:54:31 UTC. Neither had a matching session or new worktree after the retries. A 12-second diagnostic session list call at 13:52:41 UTC timed out. The lead has the launch evidence and the attempt IDs.

An isolated prototype based on `7567ac1e9` is at `/tmp/wc-archive-build.PAHjdtXv/archive-remediation-prototype.patch`. It has no feature-branch commit. The five hub regression probes failed before the prototype and passed with it. The Kimi discovery repro failed before the prototype and passed alongside the original bound-source case with it. The same-head publication, rejected-retry custody, and final-member package scenarios passed again. The exact Spec suites in the isolated checkout passed with 488 hub, 299 machine, and 271 browser tests.

The additional Kimi and connector checks passed 80 of 81 tests. The failure, `tool names do not dispatch outside connectors`, reproduces in `machine/test/name-guard.test.js` at comparison commit `9b23fcf70bb016b0705cba95164135b37b3fdf99` with the same two `viewer/pages/settings.js` Gemini matches. This targeted comparison is separate from Full verification.

At the lead's direction, session list returned before a solo launch retry with no matching attempt. That retry of `archive-remediate-1-T6` ran 13:56:17–13:57:47 UTC on 2026-12-11 and exited 1 with `wc: hub unavailable`. No worker was recorded and no worktree appeared. Other launches stayed idle. Separately, the isolated prototype passed 107 Archive and protocol tests and 79 Kimi and connector tests without the pre-existing name-guard case.

After the shared viewer restart, session list returned Full verification with no remediation reservation. The identical solo T6 retry ran on 2026-12-11 from 18:54:18 to 18:55:53 UTC and exited 1 with `wc: hub unavailable`. The viewer (PID 2461286) and machine (PID 169535) were active during launch. No matching worker or new worktree appeared. The lead received the updated launch evidence.

## Approved direct integration

The user chose **Apply the fixes** on card `ef4a21dc-76e7-4fac-b094-deccaa14dfdb`. That approval authorizes the build sub-lead to implement exactly T5–T10 directly as a one-time exception to worker dispatch. Full verification, the existing remediation attempt budget, and protected checkout custody still apply. Automatic recovery of interrupted handoff exports remains in the dependent follow-up.

The isolated patch matched its recorded SHA-256 `eeb3aa744e19a86f23d863da772cfd64783ff0b87a591d0cfdbccd00cb941cfc` and applied cleanly to `b8c47b8d4`. Only plan records had changed since the isolated patch's base. Direct integration keeps the hub regressions together in `viewer/test/app-archive-confirmed.test.js` and the Kimi regression in `machine/test/service.test.js`. It also checks spilled sent history, commits accepted receipt evidence and status together, and tests that the readable plan status is on disk before machine preservation removes the file.
