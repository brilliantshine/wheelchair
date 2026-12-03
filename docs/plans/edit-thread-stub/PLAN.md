---
slug: edit-thread-stub
status: ready-for-review
created: 2026-12-02
---

# Edit a thread stub

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Only unopened, non-archived, non-frozen, non-package-member stubs can be edited (`stub && !sessions.length && !archived && !package_of`, not handed off). | Package member stubs are owned by the package coordinator's roadmap; editing them directly would drift from the roadmap. Started, archived, or handed-off threads are no longer editable stubs. | defaulted |
| 2 | Editing a stub does not retroactively rewrite historical `stub` cards in a parent thread's chat log. | The parent thread's card is a historical record of what it emitted; the stub thread itself (header, Threads list, Project board, peer discovery, and lead start context) reflects the edits. | defaulted |
| 3 | Verification level remains controlled by its existing header selector (`PUT /threads/:id/verification`) rather than being duplicated in the stub edit form. | Avoids two competing controls for the same field. | defaulted |
| 4 | Unopened stubs allow editing only their title and description text; existing attached files stay untouched. | Chosen by user. Existing `[attached: ...]` lines in `context` are preserved automatically rather than exposed for accidental deletion. | user |
| 5 | The Edit button lives only on the stub page inside `#stub-open`, next to Open and start. | Chosen by user. Keeps Threads list and Project board uncluttered and avoids touching `project-board.js`. | user |
| 6 | Agreed mockups: `docs/plans/edit-thread-stub/artifacts/mockup-desktop-view.html` (1280×800), `docs/plans/edit-thread-stub/artifacts/mockup-desktop-edit.html` (1280×800), and `docs/plans/edit-thread-stub/artifacts/mockup-phone-edit.html` (390×844). | Approved by user. | user |

## Spec

### Mockups

- `docs/plans/edit-thread-stub/artifacts/mockup-desktop-view.html` — Thread page unopened stub card in view mode with `Edit` next to `Open and start` (`1280x800`)
- `docs/plans/edit-thread-stub/artifacts/mockup-desktop-edit.html` — Thread page unopened stub card in inline edit mode with `Title`, `Text`, kept-attachments note, `Save`, and `Cancel` (`1280x800`)
- `docs/plans/edit-thread-stub/artifacts/mockup-phone-edit.html` — Thread page unopened stub card in inline edit mode on phone (`390x844`)

### 1. Context attachment helper (`viewer/app/threads.js`)

Add and export a pure helper `splitStubContext(raw)` that splits a stub's `context` string into `{ text, attachments }`:
- Normalize line endings (`\r\n` → `\n`) and split by `\n`.
- Any line whose trimmed form matches `/^\[attached:\s+.+\]$/` is collected in order in `attachments` (trimmed).
- All remaining lines are joined with `\n` and trimmed (`text`).
- Add a companion helper `joinStubContext(text, attachments)`:
  - `const cleanText = String(text || '').trim();`
  - `const lines = (attachments || []).filter(Boolean).join('\n');`
  - Return `[cleanText, lines].filter(Boolean).join('\n\n')` (matching `POST /threads/:id/stub-attachments` in `viewer/app/routes.js:1099`).

### 2. Hub stub update logic (`viewer/app/threads.js`, `viewer/app/hub.js`, `viewer/app/routes.js`, `viewer/app/API.md`)

1. **`updateStub(hub, id, input)` in `viewer/app/threads.js`** (exposed on `hub` in `viewer/app/hub.js` as `updateStub(id, input)` wrapped in `this.withThread(id, () => threads.updateStub(this, id, input))`):
   - Validate request fields before mutating:
     - `input` must be an object with `typeof input.title === 'string'` and `typeof input.context === 'string'`; otherwise throw `appError(400, 'title and context must be strings')`.
     - Normalize title with `truncateTitle(input.title, 80)` (collapses newlines/whitespace, trims, caps at 80 chars, matching `title` cards in `viewer/app/cards.js:241`). If empty → throw `appError(400, 'title is required')`.
   - Load `thread = await hub.thread(id)` (throws `404` if unknown).
   - Check eligibility in order:
     1. `require('./handoff.js').refuseFrozen(hub, thread)` (`409` if handed off / frozen).
     2. If `thread.package_of` → throw `appError(409, 'package parts are managed by the coordinator')`.
     3. If `!isUnopenedStub(hub, thread)` → throw `appError(409, 'this thread is not an unopened stub')`.
   - Preserve existing attachments:
     - `const { attachments } = splitStubContext(thread.context || '');`
     - `const incomingText = input.context.trim();`
     - If `!incomingText && !attachments.length && !thread.saving_files` → throw `appError(400, 'a stub needs a message')`.
     - `const combinedContext = joinStubContext(incomingText, attachments);`
   - Persist:
     - `thread.title = normalizedTitle;`
     - `thread.context = combinedContext;`
     - `thread.updated_at = new Date().toISOString();`
     - `await hub.save(thread);`
     - Return `{ title: thread.title, context: thread.context, updated_at: thread.updated_at }`.

2. **Route in `viewer/app/routes.js` (`handleThreads`)**:
   - Add `PUT /threads/:id/stub` (`request.method === 'PUT' && bits.length === 3 && bits[2] === 'stub'`).
   - Calls `await hub.updateStub(id, body)` and responds `200` with `{ title, context, updated_at }`.
   - Uses the existing cookie + same-origin browser write boundary in `server.js` / `routes.js` automatically.

3. **API contract (`viewer/app/API.md`)**:
   - Document `PUT /threads/:id/stub` beside `POST /threads/:id/stub-attachments` and `POST /threads/:id/open`:
     - Request: `{title:string, context:string}`
     - Response: `200 {title, context, updated_at}`; `400` for non-string fields, empty title, or empty text when no attachments or `saving_files` exist; `404` for unknown thread; `409` for frozen/handed-off threads, package member stubs, or threads that are not unopened stubs.

4. **Downstream consistency (already wired, verified by tests)**:
   - `GET /threads`, `GET /threads?view=list`, `GET /threads/:id/chat`, `GET /boards`, `peers.js` (`session leads`), and `openStub()` all read `thread.title` and `thread.context` directly from the saved thread record, so no extra cache invalidation beyond `hub.save(thread)` is needed.
   - `openStub()` continues to prepend `SAVED_IDEA` dynamically when `!thread.parent` and append `stubCommits(thread)` when `thread.commits` is non-empty, delivering the edited `thread.context` to the new lead.
   - Historical `stub` cards in a parent thread are untouched.

### 3. Thread page inline stub editor (`viewer/pages/thread.js`, `viewer/pages/thread.css`)

Match the layout and visual treatment of the three agreed mockups (`mockup-desktop-view.html`, `mockup-desktop-edit.html`, `mockup-phone-edit.html`).

1. **Client-side attachment split**:
   - Add a small `splitStubContext(raw)` helper in `viewer/pages/thread.js` using the same `/^\[attached:\s+.+\]$/` rule as the server.
   - Track local UI state: `stubEditing = false`, `stubSaving = false`, `stubEditError = ''`.

2. **Editable check**:
   - `function canEditStub(t) { return Boolean(t && t.stub && !t.sessions.length && !t.archived && !frozen() && !t.package_of); }`

3. **View mode (`renderStub()` when `!stubEditing`)**:
   - Existing heading, `t.context` paragraph (unchanged), parent link/PR, `saving_files` warning, and package-member notice remain as today.
   - When `canEditStub(t)` is true, add a secondary `Edit` button inside `.actions` beside `Open and start` (or `Start now anyway`).
   - Clicking `Edit` sets `stubEditing = true`, clears `stubEditError`, and calls `renderStub()`.

4. **Edit mode (`renderStub()` when `stubEditing && canEditStub(t)`)**:
   - Renders `#stub-open` with the heading `This thread has not started` and an inline `<form class="stub-edit-form">` containing:
     - `Title` field: `<label for="stub-edit-title">Title</label>` + `<input id="stub-edit-title" type="text" maxlength="80" required>` initialized to `t.title || ''`.
     - `Text` field: `<label for="stub-edit-text">Text</label>` + `<textarea id="stub-edit-text" rows="5">` initialized to `splitStubContext(t.context || '').text`.
     - Kept-attachments note (rendered only when `attachments.length > 0`): `<p class="stub-attach-note dim">` showing `1 attached file will be kept` or `<N> attached files will be kept`.
     - Inline error element (`<p class="card-error" role="alert">` hidden when empty).
     - `.actions` row with `Save` (`type="submit"`, class `primary`) and `Cancel` (`type="button"`).
   - **Submit handling**:
     - Prevent default form submission; ignore double-submit while `stubSaving` is true.
     - Read current input values; trim title and text.
     - Client-side validation: if `!trimmedTitle`, show `Title is required` in the inline error and focus the title input; if `!trimmedText && !attachments.length && !t.saving_files`, show `A stub needs a message` and focus the text area.
     - Set `stubSaving = true`, disable `Save`, `Cancel`, and inputs while saving.
     - Send `PUT` to `T + '/stub'` with `{ title: titleInput.value, context: textInput.value }` using the same fetch/error-parsing convention as `post()`.
     - On success (`200`): set `stubEditing = false`, `stubSaving = false`, `stubEditError = ''`, clear `sigs.stub = null` and `sigs.head = null`, and trigger `await poll()` (plus refresh the sidebar list via the existing thread-list refresh so the updated title shows immediately in the sidebar as well as the header and `#stub-open`).
     - On error: set `stubSaving = false`, re-enable controls, keep `stubEditing = true` and preserve the user's typed values, and display the error message in the inline alert. If the server returned `409`, call `poll()` so that if the stub was opened/archived/frozen elsewhere, edit mode closes cleanly.
   - **Cancel handling**:
     - Clicking `Cancel` sets `stubEditing = false`, clears `stubEditError`, clears `sigs.stub = null`, and calls `renderStub()` to restore view mode without saving.

5. **Polling stability (`render()` in `viewer/pages/thread.js`)**:
   - Update the stub signature in `render()` to include `[t.stub, t.sessions.length, t.archived, frozen(), Boolean(t.package_of), t.depends_on_parent, t.ready, Boolean(t.saving_files), t.title, t.context, t.parent_pr_url]`.
   - If `stubEditing` is true and `!canEditStub(t)` (e.g., stub was started, archived, or handed off in another tab), set `stubEditing = false`, `stubSaving = false`, `stubEditError = ''`, and let `renderStub()` run.
   - If `stubEditing` is true and `canEditStub(t)` is still true, skip calling `renderStub()` on background polls so the user's in-progress form inputs and focus are never overwritten.

6. **Styling (`viewer/pages/thread.css`)**:
   - Style `.stub-edit-form`, its `.stub-field` label/input/textarea spacing, `.stub-attach-note`, and responsive `.actions` button layout (full-width/flex-1 `min-height: 44px` on narrow screens `<= 700px`) using existing `app.css` theme tokens (`--bg`, `--panel`, `--line`, `--ink`, `--dim`, `--accent`, etc.) to match the approved mockups in both dark and light themes.

### 4. User guide (`docs/guide/stubs.md`, `docs/guide/README.md`)

Per `CONTRIBUTING.md`:
- Add a section `## Can I edit a saved stub before starting it?` in `docs/guide/stubs.md` explaining that unopened stubs can be edited (title and text) from the stub page using the `Edit` button, that already-attached files stay untouched, and that started threads and package parts cannot be edited this way. Include accurate `Source:` file:line references.
- Add the matching link under `## Stubs and follow-ups` in `docs/guide/README.md`.

### 5. Non-goals

- Editing threads that have already been started, archived, or handed off.
- Editing package member stubs (owned by the package coordinator).
- Adding or removing stub file attachments during editing.
- Changing parent dependency (`depends_on_parent`), project, or machine on a stub.
- Adding Edit shortcuts to the Threads list or Project board.
- Rewriting historical `stub` cards in a parent thread's chat log.

### 6. Validation

Targeted commands (per `AGENTS.md` — whole-suite full run is performed before push):
- **Node API & integration tests (`viewer/test/app-edit-stub.test.js`)**:
  - Covers `PUT /threads/:id/stub` success on saved-idea and parent-created stubs, title whitespace collapse and 80-char cap, preservation of `[attached: ...]` lines (including empty text when attachments exist), `400` validation errors, `404` unknown thread, `409` guards (started, archived, handed-off/frozen, non-stub, package member), `openStub()` delivering the updated context (with `SAVED_IDEA` and `commits` intact), updated title/summary visible in `GET /threads`, `GET /boards`, and `peers.js`, and historical parent `stub` card left unchanged.
  - Run: `node --test viewer/test/app-edit-stub.test.js viewer/test/app-new-stub.test.js`
- **Browser end-to-end tests (`viewer/test/app-edit-stub.spec.js`)**:
  - Covers desktop (`1280x800`) and phone (`390x844`) viewports: `Edit` button shown beside `Open and start`, inline edit form saves updated title and text across header/stub card/sidebar list, background poll does not wipe unsaved edits, `Cancel` discards edits, kept-attachments note displays and preserves `[attached: ...]` lines on save, validation error stays inline without losing input, and `Edit` is hidden for package-member stubs and after opening a stub.
  - Run: `npx --prefix viewer playwright test viewer/test/app-edit-stub.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** pending

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-02: IDEA.md confirmed. Created PLAN.md and checked `session leads` (two active threads in this project: `fd891ce1f25f` Project board search and quick manage, `11c3c30baf51` Auto-place threads into groups; no overlap with stub editing on the stub page).
- 2026-12-02: All planning questions and Watch List items settled; mockups approved and designer stopped. Second `session leads` check showed the same two non-overlapping threads. Set `status: ready-for-review` and launched Round 1 review.
