# Map: build and verification screenshots (Built | Mockup)

Checked against: `be105cff311f4e3129934264e79c6c69a27b378f` (origin/main, includes parent PR #359).
Files covered: `protocol/app/sub-lead.md`, `protocol/app/worker.md`, `protocol/app/verifier.md`, `viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/sessions.js` (report delivery), `viewer/app/threads.js` (archive keep list), `viewer/app/routes.js` (machine, files and mockup routes), `viewer/app/hub.js` (gallery hook), `viewer/app/gallery.js` (publish receipt pattern), `viewer/app/mockup-files.js`, `viewer/app/compact.js`, `viewer/app/chat-mockups.js`, `viewer/app/chat.js` (fallback field), `viewer/app/handoff.js`, `viewer/app/handoff-ops.js` (Advance), `viewer/pages/thread.js` (image card, group renderer, fallback timeline), `viewer/pages/picture.js`, `machine/service.js` (image copy, card spool, uploads, archive, verifier stop), `machine/lib/tmp-cleanup.js`, `machine/lib/screen.js`.

This replaces the one "build:" line in [design review of mockups](mockup-design-review.md). Designer replies, the overlay and approval are in that map and in [mockup-replies MAP](../plans/mockup-replies/MAP.md).

## Flow today

A worker or verifier writes screenshot paths into its report. The sub-lead turns each path into its own `image` card. The machine copies the file into the thread's uploads folder and queues the card for the hub. The hub checks the optional mockup file and stores the card. Chat shows each card as its own row: Built on the left, Mockup on the right.

```
worker report (paths)                 verifier report (paths, in a hidden result card)
   |                                       |
sub-lead step 3: one image card       sub-lead stops verifier at report, then
per screenshot, BEFORE merge          after ALL verifiers: one image card per path
and worktree removal                       |
   \__________________ card.js image _____/
                          |
        machine /v1/agent/cards: copyImage -> uploads/<thread>/<n>-<name>
                          |
               spool/cards/<ts>-<delivery>.json -> hub /api/machine/cards
                          | 4xx                       | 5xx / down
                   moved to spool/rejected        stays, drained later
                          |
        hub acceptCard: mockup file check on hub disk -> card {file: basename}
                          |
        compact projection: one row per image card -> thread.js "Built | Mockup"
```

1. **When the sub-lead shares.** Passing task: "first post one `image` card per screenshot, setting `mockup` when the report names one", then merge, then stop the worker and remove its worktree (`protocol/app/sub-lead.md:234-242`). Verification: the verifier is stopped as soon as its report arrives (`sub-lead.md:346-347`); only "once every verifier has reported" are its paths posted (`sub-lead.md:351-352`).
2. **What reports say.** Worker: "List each screenshot path with its mockup and any difference left and why" (`protocol/app/worker.md:67-77`). Verifier: name the screenshot paths compared; a missing capture is not a gap (`protocol/app/verifier.md:92-97`); scratch lives under the session `$TMPDIR` (`verifier.md:31-32`). Neither has a per-screen evidence ID or a match/difference field.
3. **Verifier report storage.** The hub reads the verifier's last message and stores it as a hidden `result` card `{task: 'verifier', summary: <text>, commit?}` under the verifier's session, then queues it to the starter's lead recipient (`viewer/app/sessions.js:689-735`). No attempt number or report key is stored on it; the attempt is known only from PLAN.md and the sub-lead's own bookkeeping.
4. **CLI.** `image` takes `{path (absolute), title, mockup?}` where `mockup` is exactly `{artifact|graph, width, height}` (`viewer/app/card.js:229`); only lead and sub-lead may post it (`card.js:57`). The CLI sends no retry key; unknown fields are refused, so a re-run after a lost reply makes a second card. `queued: true` is printed when the machine spooled it (`card.js:586`).
5. **Machine copy.** `copyImage` requires the posting session still live, an absolute path with an image extension, a regular file under 25 MB, then copies it to `uploads/<thread>/<n>-<basename>` (`machine/service.js:769-786`, reservation `714-731`). Unlike `copyFile` (`service.js:789-800`), it does not restrict the source to worktrees.
6. **Outbox.** Every image card is written to `spool/cards/` first and relayed; 2xx deletes it, 5xx or no hub returns `202 spooled`, 4xx moves it to `spool/rejected/` and only logs (`service.js:5104-5116`, drain `3645-3720`). Cards drain in file order (`service.js:5081-5084`). A spooled card later refused leaves the sub-lead with only the earlier `queued` receipt.
7. **Hub admission.** Replay by `delivery_id` against the last 500 delivered IDs (`viewer/app/cards.js:298-300`); frozen and archived threads refuse (`cards.js:296-297`). No live-session check, so a spooled card from an ended sub-lead is still accepted. With `mockup`, the hub resolves `docs/plans/<slug>/artifacts|graphs/<name>.html` under the primary repo's worktree **on the hub's own disk** and refuses the whole card (`422 mockup file does not exist`) if it is missing (`cards.js:382-402`). The stored card keeps `file: basename(path)` (`cards.js:682-683`).
8. **Chat.** `image` is an ordinary card kind; each one is its own `card:<id>` row (`viewer/app/compact.js:9,150-158`), and every image card body rides on every page through `active` (`compact.js:183`). Pagination slices 50 rows after grouping (`compact.js:166-181`). Revision proof fingerprints each row (`compact.js:70-81`).
9. **Render.** `case 'image'` shows the screenshot from `/threads/<id>/files/<file>`; with `mockup` it adds a Mockup half drawn from the **thread's current slug** plus the card's artifact name, with Open full size and a spot button (`viewer/pages/thread.js:4017-4041`). After archive a screenshot shows only if its file is in `kept_files` (`thread.js:1416`).
10. **Full size.** Built opens `picture?thread&card&view=image`; Mockup opens `picture?thread&card` (`thread.js:1383-1384`). The picture page finds the card in the full `/chat` `cards` list (`viewer/pages/picture.js:123-147`), so it depends on image cards staying cards.
11. **Archive.** The hub keeps every unretracted `file`/`image` card posted by a lead or sub-lead (`viewer/app/threads.js:613-614`); the machine moves those names to `kept/<thread>` and deletes the rest of `uploads/` (`machine/service.js:3325-3326,3447-3460`); the hub records `kept_files` (`threads.js:739`). The machine serves files from `uploads` then `kept` (`service.js:4881-4893`).
12. **Handoff.** Image cards travel only as a history text line (the title) (`viewer/app/handoff.js:94,118-123`). Advance retracts every local non-mockup card not trusted by the gallery groups, including image cards (`viewer/app/handoff-ops.js:133-138`). Screenshot bytes never travel.

## Seams to build on (from the parent)

- **Synchronous receipt pattern.** `card.js publish-mockups` posts to machine `/v1/agent/gallery`, which relays synchronously to hub `/api/machine/gallery` and returns 503 "run the same command again" rather than spooling (`card.js:537-548`, `machine/service.js:5009-5021`, `viewer/app/routes.js:916`, `viewer/app/hub.js:347`). The hub keys replay on the source result ID and refuses conflicting metadata with 409 (`viewer/app/gallery.js:161-166`). It admits leads only (`gallery.js:151`, `service.js:5011`).
- **Stable group row.** Replies are stored with `accepted_at` and a per-thread `seq`, projected to `{key: 'reply:<id>', mockup_reply}` rows before slicing and placed by time, then saved order (`gallery.js:81`, `viewer/app/chat-mockups.js:47-80`, `compact.js:83-95,139-158`). Card targets resolve to their group row before pagination (`compact.js:131-137,167-180`). The full (non-compact) chat carries the same rows as `mockup_replies` (`viewer/app/chat.js:499`) and the page splices them in `fallbackTimeline` (`thread.js:1716-1725`).
- **Group renderer.** `buildGroup` gives the numbered screen list, selection persistence by `groupPicks`, live announcement, the phone hint and a single mounted preview (`thread.js:3188-3300`). It looks members up with `memberOf`, which only returns mockup cards (`thread.js:3149`), and renders the preview with `renderCard`.
- **Member reader.** `/threads/<id>/mockups/<card>/html` resolves a mockup card from worktree, commit, branch or a remote machine (`viewer/app/mockup-files.js:11-58`, `routes.js:1044-1050`). An image card's mockup half does not use it; it names a file.
- **Handoff v5 groups.** `handoff-groups.js` is the strict allowlisted projection pattern for new group kinds (`viewer/app/handoff-groups.js:1-40`); the file version rises to 5 only when groups are carried (`handoff.js:128-153`).

## Wrong or risky today

- **Verifier screenshots can be gone before they are shared.** Stopping a verifier force-removes its worktree (`machine/service.js:2154-2160`), and the sub-lead stops it before posting (`sub-lead.md:346-352`). Files in its `$TMPDIR` survive only until the temp sweep has seen the session dead on two passes (15-minute default interval; `machine/lib/tmp-cleanup.js:355-375`, `service.js:452`). `wc.js screen shot` files under `state/screens/` are kept per session up to 50 until archive (`machine/lib/screen.js:14,290-291,81`).
- **A missing mockup drops the Built screenshot.** Admission refuses the whole image card (`cards.js:398-402`); from the spool that refusal is silent (`service.js:5112`; drain refusal `3713-3719`).
- **Image-card mockup check reads the hub's disk.** `cards.js:384-402` has no remote-machine path, unlike `mockup-files.js:21,47-55` and the gallery's machine file check (`gallery.js:188-196`). Not exercised here: whether a thread on another machine always fails this check.
- **No retry key for image cards** (point 4), so a re-run after a lost reply duplicates the card.
- **Archive can drop a queued screenshot.** The keep list names only cards the hub already stored (`threads.js:614`); a still-spooled image's upload is deleted with `uploads/` (`service.js:3459`).

## Tests that cover these paths

- Machine: image copy and refusal `machine/test/service-modes-and-accounts.test.js:227`; `machine/test/service-modes-and-accounts.test.js:239`; `machine/test/service-modes-and-accounts.test.js:307`; project-lead image scope `machine/test/project-lead.test.js:141-142`; multi-repo copy `machine/test/multi-repo-workspace.test.js:183`.
- Hub: image mockup admission and graph fallback `viewer/test/app-mockup-cards.test.js:67,124-130`; image validation `machine/test/service-uploads-and-handoff.test.js:402`; kept files `viewer/test/app-kept-files.test.js:13`; archive uploads `viewer/test/app-uploads-archive.test.js`; standalone image in projection `viewer/test/app-chat.test.js:2384,2534`.
- Browser: Built | Mockup pair `viewer/test/app-mockups.spec.js:112-125` (on the Firefox list, `viewer/test/firefox-specs.js:38`); screenshot view `app-screenshot-view.spec.js` (Firefox list `:18`); `app-chat-stability.spec.js`, `app-spot-comment.spec.js`, `app-handoff.spec.js`.

## Did not look at

`history.js` (`wc.js session history`) treatment of image cards; the hub's session record fields for verifier attempts; `app-screenshot-view.spec.js` contents; Codex/Gemini report parsing differences in `readReport`; `docs/guide/` wording; multi-repo upload paths beyond the one test; whether the picture page's mockup half for an image card uses the member reader or the archived-HTML route (`picture.js:139-147` was read only in part). No tests were run.
