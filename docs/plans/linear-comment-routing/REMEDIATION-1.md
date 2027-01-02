# Linear comment routing verification attempt 1

Tested commit `d553ba24bfbc1c0035feff6034d616f8e73d15e3`. Gemini passed the focused checks. GPT reproduced the gaps below in isolated fixtures. Each is a must-fix because it affects a required behavior or validation command. The repository-wide run is pending a clean recheck.

## Persist the mention and its ownership change together

A verified mention can be saved while its ownership change fails. Replay then skips the notification and a queued thread lead can still send.

Owned by T6.

## Fence handoff changes across the final source lookup

The guard checks the lead before reading the source, then captures the thread version afterward. A handoff during the read can leave the guard with a current version for a former owner.

Owned by T6.

## Keep an active reservation until write admission settles

A poll sees no receipt while the common writes queue is still saving admission, clears the pending claim, and leaves an acknowledged reply unsent.

Owned by T6.

## Recheck unique ownership before delivering or reading an offer

A second current project link can create an equal claim, but the original lead can still read through the existing offer.

Owned by T6.

## Keep comment tool data out of public history

With Tool steps set to Show, a later user turn exposes the scoped comment tool arguments and reply body in public chat.

Owned by T7.

## Generate offer references accepted by both tool paths

Base64url references may start with a hyphen or underscore, which the enqueue and action validators reject.

Owned by T6.

## Hold verified mentions while a project lead is restarting

Live session routing assigns the outgoing project lead before checking the pending live restart.

Owned by T6.

## Make the new hub checks wait for the expected state

The verifier reproduced intermittent failures in new hub cases even when the product route completed.

Owned by T6.

## Validation

T6 runs the real hub, guarded write and project lead focused checks and carries Check Once Built row 2. T7 runs public session history, production connector parsing, project lead Linear and code checks. Both use scrubbed fixtures only. The re-check covers the integrated build.

## Verifier findings

- Check once built #2 — A verified mention saved before dispatch can still leave the thread lead in control. If saving the ownership change fails, the next poll skips the already-recorded notification. In the fixture, the queued thread reply then sent one `CreateComment` to fake Linear.
- Current thread eligibility — A handed-off thread can send after losing authority during the final source lookup. The guard checks the lead before the lookup and captures the thread version afterward. The fixture recorded one mutation after the handoff.
- Reply claim recovery — The poller can clear a live reservation while Writes is still saving its admission. The reply endpoint returned HTTP 200, but the write then failed its guard and fake Linear received zero mutations.
- Workspace ownership — Adding a second current project link leaves the original offer readable. After a routing tick, the original lead’s scoped read still returned HTTP 200 with the comment body. The existing offer check only verifies the original link.
- Public history — With Tool steps set to Show, a lead who reads an offered comment during a later user turn exposes the comment body and ref in public chat. A scrubbed Codex transcript reproduced the leak using the actual scoped read response.
- Private delivery — The router generates refs that can begin with `-` or `_`. The enqueue and action validators reject those refs. A ref from the production generator failed to enqueue and returned HTTP 400 on read.
- Project lead lifecycle — A verified mention was offered to the outgoing project lead during a pending live restart. The router offers to the live session before checking the restart hold.
