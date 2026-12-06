# Package finish notices remediation 1

Verified candidate `4bf49cbf6cd0f61c5ab20784a922008bacfb654e`, comparison `816d4642a2308738e718f5247bfe1638819355b8`.

## Gaps reported

- GAP: Spec 1, first-start admission — After a refused admission leaves an unlinked stub, editing and confirming the roadmap can still start the member with its old title and scope — `viewer/app/packages.js:601–607` reuses the stub without rebuilding its brief. The isolated Open returned 200 and started the old brief.
- GAP: Spec 1, settled verification withdrawal — The lead and card rules tell ordinary thread leads to withdraw settled checks that the hub only permits package members to withdraw — `protocol/app/lead.md:714–716`, `protocol/app/cards-lead.md:453–456`, `viewer/app/card.js:324–331`.
- GAP: Spec 2, archive dispatch — A member reopen saved during machine lookup or authentication can arrive before the archive request is sent and still allow archive — `viewer/app/threads.js:422–437` releases serialization while `viewer/app/machine-client.js:73–76` is still preparing the request. The isolated machine received `/v1/archive` after the reopen had saved.
- GAP: Spec 2, upgrade reconciliation — Startup preserves an old finish and its legacy closing card when saved history shows a reopen followed by an already-merged Done with identical PR entries — `viewer/app/packages.js:226–243` checks current work and withdrawn cards but misses the intervening progress before the replacement Done. The upgrade fixture retained the original finish timestamp.

## Fix tasks

| Task | Objective and ownership | Validation |
|------|-------------------------|------------|
| R1 | Build a fresh provisional member from the current confirmed roadmap when no link exists. Keep linked retries. `viewer/app/packages.js`, `viewer/test/app-packages.test.js`. | Edited-item admission regression and package suite |
| R2 | Match the lead and card instructions to the package-member-only withdrawal exception. `protocol/app/{lead,cards-lead}.md`, `viewer/test/protocol-rules.test.js`. | Protocol and merge suites |
| R3 | Prepare the authenticated machine request before the final archive check and start the request inside shared serialization. `viewer/app/{machine-client,hub,threads}.js`, `viewer/test/app-packages.test.js`. | Remote archive preparation and authentication races, handoff restart |
| R4 | Check saved post-stamp work history when upgrading an old finish. Preserve equivalent repost and same-head recheck behavior. `viewer/app/packages.js`, `viewer/test/app-packages.test.js`. | Historical startup regression, assistant and package suites |

The verifier reproduced the ordinary-thread polling browser failure on the comparison commit with the same assertion after retry. It is a baseline failure. The package, machine relay, and assistant commands passed independently.
