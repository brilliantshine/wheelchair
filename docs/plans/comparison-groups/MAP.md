# Map: comparison groups

Checked against `be105cff311f4e3129934264e79c6c69a27b378f` (origin/main, parent PR #359 merged). Detail and every citation's context: [build and verification screenshots](../../maps/comparison-evidence.md). Designer replies, the overlay and approval: [mockup-replies MAP](../mockup-replies/MAP.md) and [design review of mockups](../../maps/mockup-design-review.md).

## How it works now

A passing task's report or a verifier's report names screenshot paths. The sub-lead posts **one `image` card per screenshot**. The machine copies the file into thread uploads and queues the card. The hub checks the optional mockup file and stores the card. Chat shows each card as its own Built | Mockup row. Nothing groups them, records which report they came from, or carries a per-screen verdict.

```
report paths -> sub-lead: card.js image (x N) -> machine copyImage -> spool/cards -> hub acceptCard
                                                                    | 4xx: spool/rejected, silent
           -> N separate rows "Built | Mockup" -> picture page (view=image / mockup)
archive: keep stored image files only        handoff: title text only; Advance retracts local images
```

## What matters for this change

1. **The two sharing points stay where they are.** Task: post screenshots before merge and worktree removal (`protocol/app/sub-lead.md:234-242`). Verification: stop each verifier at report (`sub-lead.md:346-347`), post after all have reported (`sub-lead.md:351-352`). Restart while verifying starts a fresh attempt and posts nothing from the old one (`sub-lead.md:42-62`). These are the steps a group publication replaces; acceptance and verdict rules sit next to them and must not move.
2. **Custody is the real gap, confirmed in code.** Stopping a verifier force-removes its worktree (`machine/service.js:2154-2160`); its `$TMPDIR` is swept after it is seen dead twice (15-minute default; `machine/lib/tmp-cleanup.js:355-375`, `service.js:452`). So a verifier screenshot can be gone by the time the sub-lead posts. The only copy into controlled storage today is `copyImage` at post time, which also requires the posting session to be live (`service.js:769-786`).
3. **The existing outbox loses refusals.** Image cards spool first; a later hub 4xx moves them to `spool/rejected/` with only a log line (`service.js:5104-5116`). A missing mockup refuses the whole card, Built included (`viewer/app/cards.js:398-402`). The image CLI has no retry key, so a re-run duplicates (`viewer/app/card.js:229`). The parent's `publish-mockups` path is the synchronous, receipt-keyed alternative (`card.js:537-548`, `machine/service.js:5009-5021`, `viewer/app/gallery.js:161-166`) but is lead-only.
4. **Projection seam exists.** Design replies are stored with `accepted_at` and `seq`, projected as one `reply:<id>` row before slicing, and card IDs resolve to their group row before pagination (`viewer/app/chat-mockups.js:47-80`, `viewer/app/compact.js:131-181`). The full chat sends the same rows (`viewer/app/chat.js:499`, `viewer/pages/thread.js:1716-1725`). A comparison row needs the same treatment and a new revision-proof field (`compact.js:70-81`).
5. **Renderer seam exists but is mockup-only.** `buildGroup` (list, selection, announcement, phone hint, one preview) is generic, but its `memberOf` returns only mockup cards (`thread.js:3149,3188-3300`). The Built | Mockup pair is today's `case 'image'` (`thread.js:4017-4041`). It draws Mockup from the thread's current slug, not the card's plan.
6. **Old links depend on image cards staying cards.** The picture page finds `view=image` and image-mockup cards in the full `/chat` card list (`viewer/pages/picture.js:123-147`); Files and archive keep-lists also read `image` cards (`viewer/app/threads.js:613-614`, `thread.js:1416`).
7. **Archive and handoff.** Archive keeps only files of cards already stored on the hub; a still-spooled screenshot's upload is deleted (`threads.js:614`, `machine/service.js:3459`). Handoff carries image cards as a title line only (`viewer/app/handoff.js:94`), Advance retracts local image cards (`viewer/app/handoff-ops.js:133-138`), and the v5 group allowlist has no comparison section (`viewer/app/handoff-groups.js:1-40`).

## Gaps since the pre-split plan (`fe4d80e22`)

- The pre-split plan says `cards.js:296-308` already has delivery-ID receipts. That is true on the hub (`cards.js:298-300`), but the image CLI never supplies one, so there is no client retry key.
- Parent file references moved: the image render is now `thread.js:4017-4041` (pre-split cited `3486-3508` for legacy image paths); gallery member reading is `routes.js:1044-1050` and `mockup-files.js:11-58`. The sub-lead steps are unchanged at `234-242` and `351-352`.
- Parent-only seams now exist that the pre-split plan expected to add: stable group rows (`chat-mockups.js`), group-aware paging (`compact.js`), `buildGroup`, and handoff v5 groups (`handoff-groups.js`). Comparisons can add a sibling group kind to each.
- Not in the pre-split plan: the image-card mockup check reads the **hub's** disk (`cards.js:384-402`) with no remote path, unlike `mockup-files.js:21,47-55`. Unverified whether this always fails for a thread on another machine.
- Reports still carry no per-screen evidence ID, match flag or public caption (`protocol/app/worker.md:67-77`, `protocol/app/verifier.md:92-97`). Verifier reports are stored as hidden `result` cards with no attempt or report key (`viewer/app/sessions.js:714-718`).

## Ownership and tests (where each part lives)

| Part | Files | Existing tests to extend |
|---|---|---|
| Report and sharing rules | `protocol/app/sub-lead.md`, `worker.md`, `verifier.md`, `cards.md`/`cards-lead.md` | `viewer/test/protocol-rules.test.js`; `machine/test/service.test.js` (picker maps role files to it) |
| CLI and machine custody/outbox | `viewer/app/card.js`, `machine/service.js`, `machine/API.md` | `machine/test/service.test.js:1543-1554,1624`, `machine/test/project-lead.test.js:141-142` |
| Hub admission and storage | `viewer/app/cards.js` or a new module beside `gallery.js`, `routes.js`, `hub.js`, `viewer/app/API.md` | `viewer/test/app-mockup-cards.test.js:67,124-130`, `app-hub.test.js:2165-2175` |
| Projection and paging | `compact.js`, `chat-mockups.js` (or a sibling), `chat.js`, `chat-cache.js` | `viewer/test/app-chat.test.js:2384,2534` |
| Browser group and full size | `viewer/pages/thread.js`, `thread.css`, `picture.js` | `app-mockups.spec.js:112-125` (Firefox list), `app-screenshot-view.spec.js`, `app-chat-stability.spec.js`, `app-spot-comment.spec.js` |
| Archive | `threads.js`, `machine/service.js` archive | `app-uploads-archive.test.js`, `app-kept-files.test.js` |
| Handoff | `handoff.js`, `handoff-groups.js`, `handoff-ops.js` | `app-handoff.test.js`, `app-handoff-ops.test.js`, `app-handoff.spec.js` |
| Routers and guide | `viewer/AGENTS.md`, `machine/AGENTS.md`, `docs/guide/` (no guide answer covers comparisons today) | guide source audit |

## Did not look at

`wc.js session history` handling of image cards; verifier attempt fields on hub session records; `app-screenshot-view.spec.js` contents; `chat-cache.js` privacy filter for a new row type; per-provider `readReport`; multi-repo upload paths beyond one test; how the picture page loads an image card's mockup half in full. No tests were run. No design or build choices proposed.
