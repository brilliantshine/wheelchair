# Map: design review of mockups (live code)

Checked against: `4e7226ebdd2578e1fb5812706a81974d953319db` (origin/main).
Files covered: `protocol/app/designer.md`, `protocol/app/lead.md` (Mockups), `protocol/app/cards.md`, `protocol/app/cards-lead.md`, `protocol/app/sub-lead.md`, `protocol/app/verifier.md`, `viewer/app/gallery.js`, `viewer/app/compact.js`, `viewer/app/cards.js`, `viewer/app/card.js`, `viewer/app/chat.js`, `viewer/app/mockup-files.js`, `viewer/app/lead-recipient.js`, `viewer/app/threads.js`, `viewer/app/handoff.js`, `viewer/app/handoff-ops.js`, `viewer/pages/thread.js`, `viewer/pages/picture.js`, `viewer/pages/diagram.js`.

> Build and verification screenshots (the "build:" line below) rechecked at `be105cff311f4e3129934264e79c6c69a27b378f`: see [build and verification screenshots](comparison-evidence.md). Other claims retain their historical checked commit.

This supersedes the "what is missing" parts of [mockup-gallery MAP](../plans/mockup-gallery/MAP.md) (written before the gallery was built; it is `done`) and the thread-rebuild diagnosis in [mockup-viewer-flow](mockup-viewer-flow.md). Code below is what runs.

```text
designer (files + result with manifest) -> lead: publish-mockups -> hub gallery version + member cards
  -> chat projection: ONE gallery row + members/versions on every page -> thread gallery / Files / picture page
user comment (spot or composer) -> hub /messages -> lead -> message to designer -> new result -> next publish
build: worker/verifier screenshot -> lead/sub-lead posts image card (optional mockup file) -> "Built | Mockup" card in timeline
```

## 1. Designer feedback and replies

- The user's words reach the lead only: spot comments and the composer both POST `/messages` (`viewer/pages/thread.js:667`, `:677-688`; `viewer/pages/picture.js:104-113`). The comment text names title, path, size and point/rectangle (`viewer/pages/diagram.js:102`). Nothing forwards it automatically; the lead rule is to pass it on in a `message` quoting it verbatim (`protocol/app/lead.md:1516-1523`).
- A lead `message` to a designer is queued with a `reopen_designer` flag, true only when the sender is the current live lead and the designer is live (`viewer/app/cards.js:700-710`, `viewer/app/lead-recipient.js:25-30`). A finished designer is reopened by it (`viewer/app/sessions.js:1606-1611`). Tests: `viewer/test/app-designer-revision.test.js:36,51`.
- The designer's reply is a `result` card (`task: mockups`, `manifest`). The lead's notice carries `[result-card <id>]` only for designer mockups results (`viewer/app/cards.js:722`). The designer says nothing to the user and posts no shown cards (`protocol/app/designer.md:46`). The reply the user sees is whatever the lead says plus the gallery.
- The manifest is the complete ordered set: `{artifact,title,width,height}` for new files, or `{card}` to reuse an existing mockup card (`viewer/app/card.js:259`, `protocol/app/designer.md:42`). Hub-side `{card}` is accepted only for non-retracted `artifact`/`diagram` cards with `format: 'mockup'` (`viewer/app/gallery.js:5,95`); an `image` card id is refused ("invalid mockup card"). New entries are checked under the primary worktree (`gallery.js:108-118`), then one version is stored in one thread update (`gallery.js:27-41`).
- Publication is lead-only, synchronous and idempotent by result id (`gallery.js:86,93,26,41`; `viewer/app/card.js:516-535`; route `viewer/app/routes.js:916`, `hub.js:347`). A restart context lists accepted ids and unpublished results (`viewer/app/threads.js:342-344`).

## 2. Cards, membership, ordering

- Every card gets `at` = `created_at` = creation time (`viewer/app/cards.js:69-75`). Only `offer, idea, deferred, progress` replace each other (`cards.js:17,80-93`). `image` cards are never replaced; only retracted (`cards.js:119-126`).
- Gallery membership: a card is eligible if `artifact`/`diagram`, `format: 'mockup'`, not retracted (`gallery.js:5`). Versions list member ids (`gallery.js:11`). Unversioned eligible cards form "Earlier mockups" unless their file key is already in an "Agreed mockups" version, then they become aliases (`gallery.js:12-18`). `image` cards (including ones with `mockup`) are never members.
- Timeline: `projectChat` drops all mockup cards from card rows and inserts one `gallery` row at the first (earliest-`at`) eligible mockup, using `gallery_at || at` (`viewer/app/compact.js:101-105`, `gallery.js:10,18`). Events sort by time (`compact.js:106`); a card goes after an item with an equal timestamp (`compact.js:110`). Anchor never moves on publication (test `viewer/test/app-chat.test.js:2267`).
- Without compact rows, the page makes the same single row (`viewer/pages/thread.js:1651-1660`; test `viewer/test/app-mockups.spec.js:524`).

## 3. Pages, legacy, latest access

- Pages hold 50 rows; `older`/`newer`/`item`/`card`/`row` modes (`compact.js:19,123-131`). The gallery view (all members, versions, `current`, aliases, `earlier`) and `gallery_target` ride on every page (`compact.js:156`), independent of the loaded rows. Bodies of all `artifact`, `diagram`, `image`, `file`, `check` cards ride on every page as `active` (`compact.js:134-139`), so image card bodies are available even when their row is off-page; the browser unions them (`thread.js:100-102`).
- `mode=card` for a mockup id maps to the gallery row and selects the newest version containing it, else "earlier" (`gallery.js:20-25`, `compact.js:100,126`). A mockup card id that is not in any version, alias or earlier (e.g. retracted) finds no row and returns 404 `chat row not found` (`compact.js:126-127`; code reading, not run).
- Revision keeps a cursor-stable prefix and also fingerprints the gallery view (`compact.js:69-74`); a publication changes the revision, appends do not.
- Latest-design access: `gallery.current` is set by every publication, and by the first recovery only (`gallery.js:36`); initial selection and the header "Mockups" button use `current` (`thread.js:2937-2956`); the shortcut shows whenever `data.gallery` exists (`thread.js:965`). Eligibility needs a live mockup card or a saved version (`gallery.js:7`). A version member that was retracted drops out of `view().members` (`gallery.js:10-13`) and `galleryMember()` returns undefined (`thread.js:2944-2948`); not tested, observed from reading only.
- Legacy: unversioned mockup cards stay addressable; picture links use `thread` + `card` (`thread.js:1334`), and full-size loads by card id from `/chat` cards (`picture.js:118-130`). The preview route `/threads/<id>/mockups/<card>/html|download` serves only mockup `artifact`/`diagram` cards (`viewer/app/mockup-files.js:13`, `routes.js:1044`). Old exports recover an agreed set (`handoff-ops.js:78-94`, `viewer/app/agreed-mockups.js`); the handoff payload carries mockup members only, not image cards (`handoff.js:118-125`).
- Files list: one entry per mockup file key, latest card wins; image-card mockup halves are not listed, but image cards with files are listed under sent files (`thread.js:1337-1344,1357-1360`).

## 4. Approvals and the Spec

- The `approval` card has no mockup field: only objections and `ready` (`protocol/app/cards-lead.md:111-120`; render `thread.js:3188-3213`). Mockups reach approval through the plan: "Agree the mockups" Open Question, a Decision naming the agreed files, and the Spec's "Mockups" table (`protocol/app/lead.md:1512,1519-1520`; `protocol/templates/PLAN.md:46`). A design change after approval retracts the approval and returns to `planning` (`lead.md:1526-1540`). Hub code reads agreed sets from plan Markdown only for legacy handoff recovery (`agreed-mockups.js`).

## 5. Built vs mockup during build and verification

- A worker names the mockup in its report and screenshots the built screen (`protocol/app/worker.md:67-76`); a verifier compares each Spec mockup and names screenshot paths, or says "visual comparison not tried" (`protocol/app/verifier.md:92-97`).
- The sub-lead posts one `image` card per passing task screenshot and per verifier screenshot, setting `mockup` when named (`protocol/app/sub-lead.md:235,352`).
- Schema: `image.mockup` is `{artifact|graph, width, height}` of a file, never a card id (`viewer/app/card.js:225`); the hub checks the file under the thread plan (`viewer/app/cards.js:382-402`). Display: "Built" half plus "Mockup" half with its own open and spot buttons (`thread.js:3494-3507`). The mockup half is not a gallery member and loads by file path, not by `mockups/<card>` (`viewer/pages/diagram.js:16-23`, `picture.js:130-133`).
- Image cards are timeline cards in order at their own `at`; one card per screenshot, no grouping (`compact.js:113`).

## 6. Where to hook tests

- Projection fixtures: `viewer/test/app-chat.test.js:2218-2290` (`galleryProjection`: `card`, `item`, `fixture`, `project`).
- Gallery logic and manifest: `viewer/test/app-gallery.test.js:10-64` (`fixture`, `result`, `hub` stub), recovery `app-gallery-recovery.test.js`.
- Access and preview: `viewer/test/app-mockup-access.test.js`; card schema `app-mockup-cards.test.js`; handoff `app-handoff*.test.js`.
- Browser: `viewer/test/app-mockups.spec.js` (seed `:15-26`, gallery `:209-540`, image pair `:112-206`), `app-chat-stability.spec.js`, `app-spot-comment.spec.js`, `app-files.spec.js`, `app-pictures.spec.js`, `app-picture-zoom.spec.js`. Firefox list: `viewer/test/firefox-specs.js` (spot comment, chat stability, Files, PNG).
- Test picker: `test-support/test-map.json:277` covers plan Markdown formats.

## Did not look at

Live reproduction; running any test; the machine-side `plan-files` implementation; Files panel code beyond `pictureList`/`sentList`; image upload path in the machine service; verifier/sub-lead behavior beyond their written rules; `mockup-viewer-flow.md` claims other than the superseded rebuild diagnosis.
