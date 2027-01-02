# Map: linear-reassignment-handoff

Checked against: `dd3d427cbc46686ad6ccddab3a0798de1ff63bb4` (`origin/main`; worktree HEAD `3aa8a8ff61e2dba3bfdffcf381bd66d591f37cd4`).
Area maps updated: [thread-handoffs](../../maps/thread-handoffs.md), [linear-runtime](../../maps/linear-runtime.md).

## End-to-end flow (current code)

```text
Linear issue changed (watcher / sync)
  -> linear-board/sync.js applyIssue
  -> if reassigned away in Linear (not board, not baseline, non-stub):
       adds problem { field: 'owner', kind: 'taken', name }
  -> board-linear.js shows note ("Take it back" / "Dismiss")
     (NO handoff offer is created today)

Manual export (thread page ⋯ menu)
  -> viewer/pages/thread/head.js ("Export" -> "Confirm" inline)
  -> POST /threads/:id/export -> handoff.js exportThread
  -> checks quiet, clean worktree, GitHub origin, stage (idea-confirmed | approved | done | package)
  -> builds v4–v6 JSON (<=10 MB), stages bytes in handoffs/staging/<id>/<exportId>.json
  -> pushes branch to GitHub (machine handoff action: push)
  -> writes handoffs/<id>.json, marks thread.handed_off, stops live agents & closes asides
  -> returns attachment download

Manual import (New thread page)
  -> viewer/pages/new.js file picker -> POST /threads/import?machine=&project=
  -> handoff-import.js importHandoff
  -> validates JSON, checks project GitHub repo == file.repository, remote branch & stage
  -> if absent: handoff-ops.js createLocked -> claim-commit / claim-push -> set-branch -> reopen
  -> if present & ahead & quiet: advanceLocked -> claim -> fast-forward -> reopen
  -> restarts lead (does NOT link or reuse any Linear issue today)

Sender checks status
  -> GET /threads/:id/handoff -> handoff.js banner()
  -> inspects remote_tip vs thread.handed_off.head (+ revoke.json)
  -> returns 'unchanged' | 'own-cancelled' | 'moved' (picked_up_at) | 'inspect-failed'
```

## 1. Manual handoff export, format, exclusions, preview/approval, busy gates, stop/resume

- **Export route and UI**: `POST /threads/:id/export` calls `hub.exportThread(id)` (`viewer/app/routes.js:1484`). The thread header shows an inline "Export and hand off? This thread stops taking work here." confirmation with Confirm/Cancel (`viewer/pages/thread/head.js:169-174`). There is **no preview** of file contents or destination before Confirm. Download again is `GET /threads/:id/handoff-file` (`viewer/app/routes.js:1479`, `viewer/app/handoff.js:560`).
- **Format & contents**: `wheelchair-handoff`, versions 1–6, max 10 MB (`viewer/app/handoff.js:7`, `:22`). `buildHandoffFile` writes version 4 by default, upgrades to 5 when `gallery.groups` (mockup replies/agreements/read-only approvals) are present or needed, and upgrades to 6 when `thread.base_branch` is set (`viewer/app/handoff.js:132`, `:155-161`).
  - Included: `exported_at`, `thread` (`id`, `title`, `slug`, optional `verification`, v6 `base_branch`), `repository` (`github.com/<owner>/<repo>`), `branch`, `head`, `stage` (`idea-confirmed` | `approved` | `done` | `package`), `pr_url` (when `done`), bounded `history` (<=2000 entries, each text <=20000 chars, oldest dropped with omission note), `lessons` (v3+, scoped to this thread), optional `gallery` (v4+/v5), optional `package` / `package_of` (v4+).
  - Exclusions & redaction: `sent` only includes `['user', 'card']` without `private_secret_notice`, passed through `follow-through-publication.publicText` and `redactTokens` (`viewer/app/handoff.js:121`, `:129-130`). `historyText` omits `lesson` cards and returns `null` for unknown kinds (`viewer/app/handoff.js:88-107`). Message IDs are stripped except user rows targeted by a mockup reply (`viewer/app/handoff.js:179-181`). No settings, credentials, session transcripts, or Linear link metadata are exported (`viewer/app/handoff.js:21`).
  - Strict top-level keys (`viewer/app/handoff.js:21`): adding any new field (e.g. Linear issue ID) requires a format version bump and validator change.
- **Busy-thread gates & eligibility**: `exportReason` (`viewer/app/handoff.js:295-315`) rejects multi-repo threads, special threads (assistant/project lead), pending round starts, pending base switches, open/starting saved deferred lists, saved `next_round`, archived/handed-off/unfinished-op threads, merged/closed PRs, non-GitHub origins, dirty worktrees, unpushed fixes when `done`, and anything rejected by `quietReason`.
  - `quietReason` (`viewer/app/handoff.js:252-267`) blocks on: transferred terminal input, pending lead restart, running `post_verify`, live non-lead sessions, open/running asides, active lead turn or non-held queued messages, busy `follow-through`, waiting/starting/running `command` or `sudo`, unresolved `private_secret`, `lead-input.handoffBlockReason`, waiting `reach` card, or in-flight uploads.
  - Because `IDEA.md` asks to surface a handoff offer **even while the thread is busy**, the offer cannot be gated on `exportReason`/`quietReason`; only the actual export/stop step needs quiet state (or explicit stop/quiesce).
- **Staged export & stop/freeze**: `exportThread` writes bytes to `handoffs/staging/<id>/<exportId>.json`, stores a private `_handoff_exports` marker protected by `_handoff_export_revision`, pushes via machine `push` (with `export_id` / `pre_push_remote_tip`), writes `handoffs/<id>.json.new` -> `.json`, verifies `servedDownload`, sets `thread.handed_off = { at, head, stage }`, drops held peer messages, closes/cancels asides, and calls `stopManagedSession` on live sessions (`viewer/app/handoff.js:343-432`).
- **Import, repository access, and claim/undo**: `POST /threads/import?machine=&project=` accepts up to 10 MB (`viewer/app/routes.js:163-183`, `viewer/pages/new.js:766-772`). `importHandoff` validates the chosen project via `checkProject` and `projectAdmission`, calls machine `inspect`, and requires `inspect.repository === file.repository`, `remote_has_branch`, `remote_contains_head`, and matching `stage` (`viewer/app/handoff-import.js:9-46`).
  - Existing thread with `same` / `behind` / `diverged` / `null` opens without applying the file (`viewer/app/handoff-import.js:54-62`).
  - If `inspect.remote_tip !== file.head`, import refuses with 409 (`TAKING_BACK` if in `revoke.json`, else "already picked up elsewhere") (`viewer/app/handoff-import.js:63-66`).
  - `handoff-ops.js` runs `preclaim` -> `claim-commit` -> `claim-push` -> stop agents -> `fast-forward` / `set-branch` -> `reopen` -> `applyOperation` -> clears `handed_off` -> restarts lead (`viewer/app/handoff-ops.js:194-243`, `viewer/app/handoff-import.js:79`). `undo` reverses a local `handed_off` thread when the remote tip is unchanged (`viewer/app/handoff-ops.js:419-440`). `cancel` on an unlanded `claim_sha` records an entry in `revoke.json` swept every 10 minutes via `claim-revoke` (`viewer/app/handoff-ops.js:442-480`).
  - Machine handoff actions live in `machine/lib/service/handoff.js`: `status`, `push`, `inspect`, `known`, `claim-commit`, `claim-state`, `claim-push`, `claim-revoke`, `fast-forward`, `set-branch`, `reopen-check`, `reopen`, `running`, `kill`.

## 2. Project board assignment, change delivery, uniqueness, issue reuse, and recipient board

- **Reassignment from Linear vs from the board**:
  - `linear-board/sync.js:33-46`: `applyIssue` records `{ field: 'owner', kind: 'taken', name, wish: null }` in `entry.problems[record.id]` **only** when `!baseline && !own.includes('owner') && old && item && !item.is_stub && old.record.assignee_id === entry.read_person && record.assignee_id && record.assignee_id !== entry.read_person && !unsettled(entry, record.id, 'owner')`.
  - **Reassigning from the board** (`linear-board/actions.js:186`) passes through `changes.wish(..., { owner: input.assignee_id }, seen, null)` and settles with `own: ['owner']`, which clears any existing `owner` problem and **never** creates a `taken` problem.
  - **Unassigning** (`record.assignee_id == null`) does not create `taken`, and removes an existing `taken` problem.
  - **Reassigned to someone else** while `taken` exists updates `taken.name` (`linear-board/sync.js:40-42`).
  - **Reassigned back to me** clears `taken` (`linear-board/sync.js:43-46`).
  - **Stale events**: `applyIssue` drops records with `Date.parse(old.record.updated_at) > Date.parse(record.updated_at)` (`linear-board/sync.js:24`). `linear/changes.js:185-204` deduplicates by `kind:id:updated_at` with a 120s overlap window and sorts additions by `updated_at`.
  - **UI**: `board-linear.js:54`, `:111-119` renders the `taken` note inline on the card with "Take it back" (calls `assign` to `context.me.id`) and "Dismiss". `taken` is excluded from the top board banner (`board-linear.js:130`).
- **Workspace/account & issue-link uniqueness**:
  - Linear workspace mappings live in `projects.js`, keyed by `settings.projectKey(canonicalMachine, path)` (`viewer/app/linear/projects.js:17`, `:38`). Each workspace maps to one signed-in person (`viewer/app/linear/attempts.js:116-123`).
  - Board state lives in `linear/boards.json` (`viewer/app/linear-board/store.js:88`), keyed by the same project key.
  - `draft.links[threadId] = { issue_id, round }` (`viewer/app/linear-board/actions.js:11-13`). Both `link()` (`:39-46`) and `start()` (`:361-366`) enforce **one active thread per issue** per project board (an archived or missing-from-board thread's link is deleted when re-linked/started).
- **Start / import issue reuse**:
  - Starting from a Linear issue (`viewer/pages/new-linear.js:82`, `viewer/app/linear-board/actions.js:285-380`) sends `linear: { issue_id, seen }`, runs `checkStart` (verifying scope, open status, not linked, owner guard), then `start` calls `writeLink` and queues `take_on` (assigns to `me`, moves lane if needed).
  - Opening a stub (`viewer/app/linear-board/actions.js:391-470`) runs `checkOpen` / `open` with the same owner guard and `take_on`.
  - **Gap**: `handoff-import.js` accepts no `linear` parameter and never calls `linearBoard.link` / `writeLink`, so an imported thread is **not** linked to the existing Linear issue. If `new_issues` is on, `linear-updates` explicitly skips creating an issue for `rounds.imported(thread)` (`viewer/app/linear-updates/index.js:10`, `:159`).
- **Recipient board paths**:
  - `linear-board/sync.js:182` polls `{ ...follow, mine: identity.person.id, open: true }` plus `linked` / `outstanding` / `problems` / `trackedIssues`.
  - `linear-board/match.js:44-47` (`isFollowed`): open, in scope, and `assignee_id === me || creator_id === me`.
  - Once the issue is reassigned to the recipient, it appears on their board as a virtual `linear:${id}` card (`viewer/app/linear-board/index.js:91-94`), unless already linked to a local thread on that board.
  - Clicking it today opens the New thread screen (`?linear_issue=`), which starts a **fresh** thread instead of picking up a handoff attachment.

## 3. `hub.linear` writes, reads, downloads, and idempotency/recovery boundaries

- **No upload or attachment support exists today**: grep across `viewer/app/linear*` finds no `fileUpload`, `attachmentCreate`, or `attachments` queries/mutations.
- **OAuth scope**: `attempts.js:63` requests `scope: 'read,write'` with `prompt: 'consent'`. Returned scope is stored and refreshed as a string without parsing individual scopes (`viewer/app/linear/attempts.js:129`).
- **Client limits & error handling**: `client.js` allows 4 concurrent requests per workspace, honors `Retry-After` (`:72`, `:83-90`), sets `redirect: 'manual'` (`:111`), and classifies HTTP 3xx as `linear-error`, 429 as `busy`, 5xx as `offline` (`:112-114`). It only supports JSON/GraphQL responses (`:115-128`) — **not** raw binary PUTs to a presigned upload URL or authenticated file downloads.
- **Durable write queue (`viewer/app/linear/writes.js`)**:
  - Currently supports `createIssue`, `updateIssue`, `createComment`, `updateComment` plus generic resources in `resources.js` (`createLabel`, `createTeam`, `createWorkflowState`, `createProject`).
  - Keys are scoped to `(project, owner)` with 30-day receipt retention (`:12`, `:150`, `:162`).
  - Entries persist `waiting` -> `sending` (turned into `uncertain` on restart) -> `settled`; `reconcile` looks up the target by ID before retrying (`:109`, `:262-286`).
  - Guarded writes (`expect`) exist for `updateIssue` (`:28-35`, `:74-86`).
  - Adding Linear file upload + issue attachment needs:
    1. A two-step (or multi-step) upload: `fileUpload` mutation (gets presigned PUT URL + `assetUrl`), raw PUT to the storage URL (separate from `/graphql`, no Bearer token leaked), then `attachmentCreate` mutation (with durable UUID `id` and `url: assetUrl` or issue-scoped lookup for reconciliation).
    2. Explicit validation, conversion, lookup/reconciliation in `reads.js` + `writes.js` (and `resources.js` if modeled there).
    3. Authenticated download path (respecting `redirect: 'manual'` or an allowlisted asset host, with 10 MB cap matching `handoff.js:7`).
    4. Checking that `fileUpload` does not append `AGENT_LINE` (`writes.js:158-159` only touches `description`/`body`).
- **Changes watcher (`viewer/app/linear/changes.js`)**: only polls `ChangedIssues` and `ChangedComments` (`:156`, `:209`). It does **not** watch attachments.

## 4. Sender acknowledgement & overlaps with merged package parts

- **Where sender acknowledgement can come from today**:
  - There is **no** direct hub-to-hub callback between two Wheelchair instances.
  - Existing signal 1: Git remote tip via `handoff.js:banner()` (`viewer/app/handoff.js:587-602`), which calls machine `inspect` to compare `remote_tip` with `thread.handed_off.head`. It returns `moved` + `picked_up_at` when another instance landed a `claim-push` commit, and `own-cancelled` when the tip matches an entry in `revoke.json`. Note: this is only pulled on `GET /threads/:id/handoff` (`viewer/app/routes.js:1478`) — it is not pushed or polled automatically.
  - Existing signal 2: Linear watcher (`linear/changes.js`) sees issue `updated_at` and comment updates every 60s (`:222`).
- **Overlaps with merged package parts**:
  - `linear-updates` (`viewer/app/linear-updates/index.js`) handles automatic issue creation, status comments, key-moment comments, rewording, and finishing/reopening. **Linear comment replies are owned by another member** — avoid modifying comment reply ownership here.
  - `linear-updates/runs.js:10` treats `thread.handed_off` as `out-of-scope`, and `linear-updates/index.js:110` still flushes unsent outbox rows when a thread is `handed_off`.
  - `linear-updates/index.js:10`, `:159` skips automatic issue creation when `rounds.imported(thread)` is set.
  - Package coordinator/member threads are already carried in handoff v4+ (`package`, `package_of`), and `handoff.js` v6 carries `base_branch`.

## 5. Relevant tests

- Handoff: `viewer/test/app-handoff.test.js`, `viewer/test/app-handoff-import.test.js`, `viewer/test/app-handoff-ops.test.js`, `viewer/test/app-handoff-restart.test.js`, `viewer/test/app-handoff.spec.js`, `viewer/test/app-archive-handoff.spec.js`, `viewer/test/helpers/handoff-plan.js`.
- Linear board: `viewer/test/linear-board.test.js`, `viewer/test/linear-board-changes.test.js`, `viewer/test/linear-board-sync.test.js`, `viewer/test/linear-board-take-on.test.js`, `viewer/test/linear-board-match.test.js`, `viewer/test/linear-board-create.test.js`, `viewer/test/linear-board-on.test.js`, `viewer/test/linear-guarded-writes.test.js`, `viewer/test/app-board-linear.spec.js`, `viewer/test/app-new-thread-linear.spec.js`.
- Linear service: `viewer/test/linear-client.test.js`, `viewer/test/linear-writes.test.js`, `viewer/test/linear-resource-writes.test.js`, `viewer/test/linear-changes.test.js`, `viewer/test/linear-hub.test.js`, `viewer/test/linear-privacy.test.js`, `viewer/test/linear-isolation.test.js`, `viewer/test/linear-workspaces.test.js`, `viewer/test/linear-signin.test.js`, `viewer/test/linear-fake.test.js`.
- Linear updates: `viewer/test/linear-updates*.test.js`, `viewer/test/helpers/linear-updates.js`, `viewer/test/helpers/package-linear.js`.

## Gaps needing research

- **Linear attachment visibility & access**: who can see an issue attachment uploaded via `fileUpload` + `attachmentCreate`, and whether the returned `assetUrl` requires workspace auth headers, signed URLs, or is readable by any workspace member / external viewer.
- **Linear OAuth scope & upload limits**: whether the existing `read,write` scope covers `fileUpload`, `attachmentCreate`, and downloading `assetUrl`, and Linear's max file size / accepted MIME types (`application/json` vs generic bytes).
- **Observing acceptance and competing imports**: `claim-push` on the GitHub branch is currently the only authoritative arbitration point between competing imports (`handoff-ops.js:121-130`). Research whether the sender's thread should poll `banner()`/Git remote or watch a Linear signal (without colliding with the member owning Linear comment replies).
- **Reassignment from the board**: because `linear-board/actions.js:186` clears `owner` problems and `sync.js` ignores `own.includes('owner')`, board-initiated reassignment currently emits no event that a handoff offer could hook into.
- **Busy-thread export**: how to surface an offer while busy without allowing an unsafe export while the lead/agents/commands are still running.

## Not checked

- Real Linear API behavior, upload URL hosts, auth headers, permissions, or rate limits (only repo source code was checked).
- Full implementation of `machine/lib/service/handoff.js` beyond its action dispatch names.
- `viewer/app/linear/signin.js`, `viewer/app/linear/workspace.js`, and `viewer/app/linear/upgrade.js` internals (only callers and prior map notes were checked).
- `viewer/pages/project-board.js` layout details beyond `board-linear.js` callbacks.
- Linear comment reply design owned by another package member.
