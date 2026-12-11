# Remediation 2 — Remaining Archive verification gaps

Commit checked: `4670abcbbe163f8fe33daaf4a1afeb6ffa49efcb`.

T9 and T10 still have a remote or away-member variant after their first fix attempt. The transport and Claude discovery findings are new gaps. All four occur in supported use. None is a rare-path deferral. The previous one-time direct approval applied to T5–T10 in remediation 1. This round uses the required worker dispatch.

## Verifier gaps

GAP: Legacy Archive dispatch — An ordinary legacy Archive paused before HTTP dispatch still called the machine after confirmed Archive had committed. The isolated probe received the confirmed `202` before releasing the legacy request and recorded one subsequent `/v1/archive` call. [Dispatch code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-85af66abfc18-verifier-2/viewer/app/threads.js:791) · [Probe log](/tmp/wc-1000/d927fbfdca81/wc-scratch-rwF7Sh/probe-legacy.log)

GAP: Final transcript evidence — Claude transcript discovery returned no path after `EACCES`. The machine reported cleanup complete, dropped the session, and left a complete final record in the source with no kept copy or retry state. The corresponding Kimi case passed. [Machine code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-85af66abfc18-verifier-2/machine/lib/archive-confirmed.js:605) · [Probe log](/tmp/wc-1000/d927fbfdca81/wc-scratch-rwF7Sh/probe-claude.log)

GAP: Last plan status — On a remote machine, Archive read the committed `planning` status while the checkout contained `verifying`. Cleanup committed the newer status and removed the checkout, but the archived hub record still reported `planning`. [Hub code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-85af66abfc18-verifier-2/viewer/app/archive-confirmed.js:780) · [Probe log](/tmp/wc-1000/d927fbfdca81/wc-scratch-rwF7Sh/probe-remote-plan.log)

GAP: First-tap package warnings — A coordinator with one settled, handed-off member warned that one part was still open and would keep running, although the package’s own projection classified it as `away` and `owned: false`. [Warning code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-85af66abfc18-verifier-2/viewer/app/archive-confirmed.js:122) · [Probe log](/tmp/wc-1000/d927fbfdca81/wc-scratch-rwF7Sh/probe-package-warning.log)

## Tasks

### T11

T11 — Order legacy transport dispatch with confirmed Archive

GAP: Legacy Archive dispatch — An ordinary legacy Archive paused before HTTP dispatch still called the machine after confirmed Archive had committed. The isolated probe received the confirmed `202` before releasing the legacy request and recorded one subsequent `/v1/archive` call. [Dispatch code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-85af66abfc18-verifier-2/viewer/app/threads.js:791) · [Probe log](/tmp/wc-1000/d927fbfdca81/wc-scratch-rwF7Sh/probe-legacy.log)

Ownership boundary: Legacy Archive path in viewer/app/threads.js, Hub machine transport and its exact pre-send gate, legacyDispatch in viewer/app/archive-confirmed.js, and viewer/test/app-uploads-archive.test.js, plus docs/plans/archive-queued-messages/reports/T11.md.

Reproduce a legacy Archive that has entered the hub API but has not started sending bytes to the machine when browser confirmation commits. Move the final eligibility check and transport enqueue into one short admission turn after preflight. Do not hold the admission lock over endpoint lookup or a network reply. A request actually dispatched before the commit remains tracked and drains through the existing machine fence. Preserve public legacy behavior and add both sides of the transport-order regression. Own legacyDispatch only within the shared archive-confirmed file.

Exact validation
npm --prefix viewer test -- test/app-uploads-archive.test.js test/app-archive-confirmed.test.js

### T12

T12 — Keep Claude transcript custody during failed discovery

GAP: Final transcript evidence — Claude transcript discovery returned no path after `EACCES`. The machine reported cleanup complete, dropped the session, and left a complete final record in the source with no kept copy or retry state. The corresponding Kimi case passed. [Machine code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-85af66abfc18-verifier-2/machine/lib/archive-confirmed.js:605) · [Probe log](/tmp/wc-1000/d927fbfdca81/wc-scratch-rwF7Sh/probe-claude.log)

Ownership boundary: connectors/claude/machine.js, machine/lib/archive-confirmed.js if needed, and machine/test/service.test.js, plus docs/plans/archive-queued-messages/reports/T12.md.

Use the strict Archive-only discovery outcome already established for Kimi, without changing ordinary Claude transcript polling. An unreadable account projects tree or exact candidate is pending with retained identity and retry metadata. A real final Claude record becomes discoverable again after the EACCES probe. Verify exact copy and successful cleanup on retry. Keep Kimi coverage.

Exact validation
bash machine/test/run.sh machine/test/service.test.js machine/test/connectors-contract.test.js

### T9

T9 — Capture remote checkout plan status before removal

GAP: Last plan status — On a remote machine, Archive read the committed `planning` status while the checkout contained `verifying`. Cleanup committed the newer status and removed the checkout, but the archived hub record still reported `planning`. [Hub code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-85af66abfc18-verifier-2/viewer/app/archive-confirmed.js:780) · [Probe log](/tmp/wc-1000/d927fbfdca81/wc-scratch-rwF7Sh/probe-remote-plan.log)

Ownership boundary: Archive plan-status helper/read in viewer/app/archive-confirmed.js, viewer/app/remote-plan.js, machine/service.js planFiles, affected API docs and a dedicated remote archive focused test, plus docs/plans/archive-queued-messages/reports/T9.md.

Reuse the existing authenticated plan-file path, with an exact thread-owned checkout read if needed. A local or remote verified checkout with newer readable status wins over the committed branch status, before the first preserve. Persist evidence with exact operation and repo identity, never mutate refs, read a foreign checkout, or hold the admission lock across I/O. Avoid symlinks and unsafe fallback. Validate an uncommitted remote PLAN.md that is later committed and removed through the real machine. Own only plan-status-related functions in archive-confirmed.

Exact validation
npm --prefix viewer test -- test/app-archive-confirmed.test.js test/app-live-restart.test.js
bash machine/test/run.sh machine/test/archive-plan-status.test.js

### T10

T10 — Warn only for owned open package members

GAP: First-tap package warnings — A coordinator with one settled, handed-off member warned that one part was still open and would keep running, although the package’s own projection classified it as `away` and `owned: false`. [Warning code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-85af66abfc18-verifier-2/viewer/app/archive-confirmed.js:122) · [Probe log](/tmp/wc-1000/d927fbfdca81/wc-scratch-rwF7Sh/probe-package-warning.log)

Ownership boundary: First-tap warnings in viewer/app/archive-confirmed.js, minimal package projection wiring in viewer/app/chat.js and viewer/app/packages.js, and viewer/test/app-packages.test.js, plus docs/plans/archive-queued-messages/reports/T10.md.

Reuse the package projection's shared ownership and open-state classification for first-tap warnings. Only confirmed owned open parts can be described as still running, a settled away part must not be counted. Preserve missing closing-summary and pending handoff warnings, full/compact projection parity, bounded warnings and unchanged package completion. Do not introduce newly blocking I/O for confirm. Reproduce the away-member gap via normal chat projection and cover an actually open owned member. Own warnings only within the shared archive-confirmed file.

Exact validation
npm --prefix viewer test -- test/app-packages.test.js test/app-chat-wire.test.js

## Launch admission blocker

The solo Claude Standard attempt `archive-remediate-2-T12` ran 2026-12-11 from 19:18:19 to 19:19:50 UTC and exited 1 with an explicit `worker task is not active` refusal. No worker session or worktree appeared. The installed viewer checks `pinned.progress.tasks` for an active task before it binds a comparison worker. The required progress state is verification, pass 2, fixing. Verification progress does not have a tasks field, and the sub-lead rules forbid another build progress card during verification. The lead received the refusal and the conflicting requirements. The one-time direct approval for remediation 1 remains limited to those six fixes.

## Approved direct integration

The user pressed **Apply the fixes** on card `0a539988-ff2f-4e97-98bc-5d16b55f9a83`. The approval authorizes direct work on these four in-scope fixes and later eligible in-scope fixes within the existing two-attempt-per-gap limit. The remote status and away-member findings enter their second fix attempt. If either recurs, the lead must resolve it before another fix. Independent verification and the full run remain mandatory. The dependent follow-up owns interrupted handoff export recovery.

The legacy dispatch uses the existing prepared machine call before entering the admission lane, then sends synchronously inside the fresh fence check. The focused fixtures now distinguish transport preparation from dispatch and receipt. Claude uses the established strict Archive transcript resolver and returns retry evidence when discovery is inaccessible. Remote Archive reads the expected branch checkout through a bounded machine operation and captures only its verified plan. Chat uses the existing package ownership projection, with the owned open-part count as a proof dependency. The remote checkout regression lives in the exact Machine Spec service file.
