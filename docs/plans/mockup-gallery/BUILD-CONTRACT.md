# Build contract: mockup gallery

Written by the sub-lead. Binding for every implementation task in this build. PLAN.md's Spec
is the source of truth for behaviour; this file fixes the shapes and seams so tasks can be
built in parallel. A worker that finds this contract cannot satisfy the Spec stops and
messages the lead instead of inventing a different shape.

## Terms

- **Mockup card**: a stored card with `kind` `artifact` or `diagram` and `format: "mockup"`
  that is not `retracted_at`. Its **file key** is `<plan>/<dir>/<name>.html` where `dir` is
  `artifacts` for `artifact` cards and `graphs` for `diagram` cards (`name` is `artifact` or
  `graph`).
- **Member**: a mockup card referenced by a gallery version. Members are ordinary cards in
  `thread.cards`; their `id` never changes.

## Thread record: `thread.gallery`

Absent means no gallery data. Shape (all written in one `hub.updateThread` / `State.updateThread`
operation per change):

```js
thread.gallery = {
  versions: [                 // stored order; append-only except the handoff merge rule
    {
      id: 'gv-<uuid>',
      label: 'Agreed mockups' | null,   // 'Agreed mockups' only for recovered agreed sets
      origin: 'publication' | 'recovery',
      result_id: '<result card id>',    // origin publication only
      set_key: '<string>',              // origin recovery only
      members: ['<card id>', ...],      // 1..50, ordered, no duplicates
      created_at: '<iso>',
    },
  ],
  current: '<version id>' | null,
  publications: { '<result card id>': '<version id>' },   // replay map
  recoveries: { '<set_key>': '<version id>' },            // replay map
  warning: null | { text: '<one sentence>', at: '<iso>' },
}
```

`set_key` is `sha256` (hex) of the JSON array of the normalized ordered agreed set
`[[ '<plan>/<dir>/<name>.html', title, width, height ], ...]`.

## `viewer/app/gallery.js` (new; owned by T1, read by everyone)

Exports, all pure over a thread record unless noted:

- `isMockupCard(card)`, `fileKey(card)`.
- `eligible(thread)` → true when the thread has at least one non-retracted mockup card or one
  saved version. This is the one condition for showing the gallery row and the Mockups
  shortcut.
- `view(thread)` → `null` when not eligible, else
  ```js
  {
    anchor: '<card id>',          // first eligible mockup card in chat (card `at`) order
    current: '<version id>' | null,
    versions: [{ id, label, created_at, members: [cardId...] }],  // stored order
    earlier: { label: 'Earlier mockups' | null, members: [cardId...] } | null,
    members: { '<card id>': <card record> },  // every referenced member, independent of page
    aliases: { '<omitted duplicate card id>': '<displayed member card id>' },
    warning: null | { text, at },
  }
  ```
  `earlier` holds standalone mockup cards in chat order that are in no version, minus any
  whose file key is already in an `Agreed mockups` version (those go into `aliases`); its
  label is `Earlier mockups` when `versions` is non-empty, else `null`.
  Default selection (initial view and header shortcut): first member of `current`; with no
  `current`, first member of `earlier`.
- `selectionFor(view, cardId)` → `{ version: '<version id>' | 'earlier', index }`: the newest
  version (stored order) containing the card (after `aliases`), else `earlier`.
- `publish(thread, { result, checked }, now)` and `recover(thread, { set, cards }, now)`:
  mutate the record in place inside the caller's update; return the receipt
  `{ version_id, members: [ids], replay: boolean }`. Replays return the original receipt.
- `mergeIncoming(thread, payload)` for handoff advance and `install(thread, payload)` for
  fresh import (used by T5).

## Designer result manifest

A `result` card from a designer with `task: "mockups"` and `outcome: "done"` may carry
`manifest`: an array of 1..50 entries, each exactly one of

- `{ "artifact": "<name>", "title": "<one line>", "width": <int>, "height": <int> }` — a new
  file `docs/plans/<thread slug>/artifacts/<name>.html` (same name and dimension rules as an
  `artifact` mockup card), or
- `{ "card": "<card id>" }` — reuse of an existing member or standalone mockup card of this
  thread with its exact stored file and metadata.

`card.js` validates the shape; the hub stores it on the result card unchanged.

## Publication and recovery transport (synchronous, lead-only, never spooled)

1. CLI (`viewer/app/card.js`, T1):
   - `node card.js publish-mockups <result-card-id>`
   - `node card.js recover-mockups <json-file>` where the file holds
     `{ "set": [ { "path": "docs/plans/<slug>/(artifacts|graphs)/<name>.html", "title", "width", "height" }, ... ] }`
   Both POST to the machine `POST /v1/agent/gallery` with
   `{ op: 'publish', result_id }` or `{ op: 'recover', set }`. On 200 print the receipt JSON
   line `{"version_id":...,"members":[...],"replay":bool}`. On any non-2xx, network error or
   timeout print `could not confirm acceptance; run the same command again` (5xx/network) or
   the hub's reason (4xx) and exit non-zero.
2. Machine (`machine/service.js`, T2): `POST /v1/agent/gallery` authorizes the agent token like
   `/v1/agent/cards`, refuses any session whose role is not `lead` (403), and relays
   synchronously to the hub `POST /api/machine/gallery` with
   `{ session, thread_id, op, result_id?, set? }`. No spool file is ever written. Hub 2xx →
   200 with the hub body; hub 4xx → same status and reason; hub 5xx/network → 503.
3. Hub (`/api/machine/gallery`, T1): checks the session is this thread's live lead. For
   `publish`: the result card belongs to the thread, has `task: "mockups"`, `outcome: "done"`,
   a `manifest`, and was posted by a session with role `designer` whose `started_by` is a lead
   of this thread. Resolves `{card}` entries to eligible mockup cards of this thread. Rejects
   duplicate file keys within the manifest and new entries whose file key is already
   published with different title or dimensions (an identical one reuses the existing card).
   Calls the file check (below) for every new file **before** any write, then commits the whole
   version (new `artifact` mockup cards + version + `current` + `publications` entry + clearing
   `warning`) in one thread update. A repeated `result_id` returns the stored receipt with
   `replay: true`, also after restart. Any refusal leaves `thread.gallery` and `thread.cards`
   unchanged.
   For `recover`: normalizes and keys the set, returns the stored receipt on replay, reuses the
   latest matching existing mockup card per exact file key, checks files that have no card, and
   creates `diagram` (graphs/) or `artifact` (artifacts/) mockup cards for them, a version with
   `label: 'Agreed mockups'`, `origin: 'recovery'`, and sets `current` only when there was no
   current version. One thread update.

## Machine plan-files bridge additions (`machine/service.js` `planFiles`, T2)

Hub → machine `POST /v1/plan-files` (hub-authorized, existing). New actions, all taking the
existing `thread_id` and `project` and refusing a non-direct-child name, `..`, or a name not
matching `^[A-Za-z0-9][A-Za-z0-9._-]*\.html$`:

- `check-mockups` `{ worktree, slug, files: ['artifacts/<name>.html', ...] }` → `{ ok: true }` or
  400 naming the first bad file. `worktree` must be a git worktree of `project` whose checked
  out branch is `wc/<thread_id>` (verified with git on the machine; also accepted when the
  machine's own session registry lists a live session for that thread with that worktree).
  Each file: `realpath` of `<worktree>/docs/plans/<slug>/artifacts` must equal
  `<realpath worktree>/docs/plans/<slug>/artifacts`; the file's realpath must be a direct child
  of that directory; regular file; at most 2 MiB. Recovery also allows `graphs/`.
  `{ commit }` instead of `worktree` checks regular blobs at that commit (mode 100644/100755,
  size ≤ 2 MiB) at the exact path.
- `read-mockup` `{ slug, file: '<artifacts|graphs>/<name>.html', source: 'worktree', worktree }`
  or `source: 'commit', commit` or `source: 'branch'` → `{ content }` (utf8), with the same
  scope, regular-file/blob and size checks; 404 when missing.
- `read` gains an optional `commit` (40-hex) that replaces the branch ref, for reading the
  claimed commit's `PLAN.md` during handoff recovery.

The hub never passes a browser-supplied path or ref: it derives `slug`, `dir`, `name`
from the stored card and `worktree` / `commit` from its own thread record.

## Chat projection (`viewer/app/compact.js`, T3)

- Before slicing pages, replace the first eligible mockup card row with one row
  `{ key: 'gallery', gallery: true }` at that position, and drop every other mockup card row
  from the rows (display only; cards stay stored and addressable).
- Every chat response for an eligible thread carries `gallery: <view(thread)>` regardless of
  the page.
- A `card` target (`normalizeQuery` mode `card`) naming a mockup card resolves to the page
  holding the `gallery` row, and the response adds `gallery_target: { card, version, index }`
  from `selectionFor`.
- Row and revision semantics for every other row are unchanged.

## Member access route (T4)

`GET /api/threads/<id>/mockups/<card id>/html` (inline, sandboxed as today) and
`GET /api/threads/<id>/mockups/<card id>/download` (inert attachment). The card id must name a
mockup card of that thread. Source: live thread with primary worktree → `read-mockup`
`source: 'worktree'`; imported thread without worktree → `source: 'commit'` at
`thread.checkout_sha`; archived → `source: 'branch'` (existing archive behaviour). Local
threads may read the filesystem directly with the same checks. Missing → existing
unavailable state. Preview, full size and download in the UI use these URLs for gallery
members and standalone mockups.

## Handoff payload (T5)

`buildHandoffFile` adds optional `gallery`:
`{ members: [{ id, kind, plan, artifact|graph, title, format: 'mockup', width, height, at }], versions: [{ id, label, origin, created_at, members }], current }`.
Limits: ≤ 500 members, ≤ 200 versions, ≤ 50 members per version. Validated as untrusted
input. Absent → legacy recovery rules in the Spec.
