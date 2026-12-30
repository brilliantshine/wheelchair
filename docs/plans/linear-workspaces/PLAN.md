---
slug: linear-workspaces
status: verifying
created: 2026-12-30
---

# Sign in to Linear from each project's settings

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Linear's private apps can be used only by their own workspace | Each workspace then needs its own registration and client ID; confirm in the Q1 test | yes | settled: Decision 14 |
| 2 | Some per-project settings are keyed by path alone and shared across machines; project leads and boards use machine and path | Which identity the workspace choice uses | no | settled: Decision 10 |
| 3 | A limit pause, queue, timer check, notice and attempt are each single today | Each must belong to one workspace so a problem in one never stops the others | no | settled: Decision 9, Spec sections 1 and 6 |
| 4 | Removing a project leaves its path-keyed settings behind | What happens to its workspace choice | no | settled: Decision 12 |
| 5 | Upgrade can find an interrupted renewal, interrupted sign-out or unreadable file | The move to the new layout must carry all three files together | no | settled: Spec section 8 |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan thoroughly | Later parts build on this, and a mistake could post to the wrong company's Linear | user |
| 2 | One person per workspace: projects sharing a workspace share its sign-in and post as the same person | Follows from the idea | defaulted |
| 3 | An existing sign-in is kept and listed, and no project is attached to it automatically | Nothing uses it yet, and guessing could point a project at the wrong company | defaulted |
| 4 | Main Settings keeps a Linear page listing every signed-in workspace, its person, its state and the projects using it, with Reconnect and Sign out. New sign-ins start from a project | Signing out can affect several projects, so it belongs where they all show | user |
| 5 | A project can stop using a workspace without signing out, and the sign-in stays even when no project uses it. Signing out happens only in main Settings and names every project it disconnects | Nothing is disconnected by surprise, and returning takes one press | user |
| 6 | When a project changes workspace or stops using Linear, it says how many of that project's posts are waiting; going ahead drops them. Other projects' posts for the same workspace are untouched | Matches sign-out, and nothing reaches a workspace the project has left | user |
| 7 | A project's issue links are kept but inactive after it leaves a workspace, and work again if it returns. No links exist yet; the board part builds them to this rule | Links are cheap to keep and tedious to rebuild; the user was told and can overrule | defaulted |
| 8 | The eleven mockups are agreed (question 9dd01455-bec0-6aa2-be76-6a7593041324, group ga-c4445510-48a7-43eb-9699-9968862c7b0e), in this order: cc2db223-7d90-4f43-8d93-7155366cb547 `docs/plans/linear-workspaces/artifacts/mockup-project-choose.html` Project settings — choose a workspace 390x844; 9e2f8d4f-3276-4cde-8208-21a87e96a783 `docs/plans/linear-workspaces/artifacts/mockup-project-empty.html` Project settings — no sign-ins 390x844; 1cbcc1c5-5ecd-4478-a6d5-715e3e053585 `docs/plans/linear-workspaces/artifacts/mockup-project-register-v2.html` Project settings — register and sign in 390x844; 6d31dc54-48d2-4ef7-af87-f4f3d3bff1f5 `docs/plans/linear-workspaces/artifacts/mockup-project-connected-v2.html` Project settings — connected 390x844; 920993c2-8dbb-4512-87dd-41dd152881fd `docs/plans/linear-workspaces/artifacts/mockup-project-ended-v3.html` Project settings — sign-in ended 390x844; dc106ec1-cdf5-4cca-8e43-1f21a33198ee `docs/plans/linear-workspaces/artifacts/mockup-project-change-v2.html` Project settings — change workspace with posts waiting 390x844; ef1a81fe-c4c6-47cd-b6df-61e5e49197ce `docs/plans/linear-workspaces/artifacts/mockup-project-stop-confirm.html` Project settings — stop using Linear 390x844; 30ee8cbb-5c23-44a7-b2ce-33bda8320256 `docs/plans/linear-workspaces/artifacts/mockup-settings-list-v2.html` Settings — workspace list 390x844; e36a8565-1719-41e1-8c00-f36d9df58e56 `docs/plans/linear-workspaces/artifacts/mockup-settings-signout.html` Settings — sign-out confirmation 390x844; 86760b91-e0a7-4fbd-923a-1278c822952c `docs/plans/linear-workspaces/artifacts/mockup-project-connected-desktop-v2.html` Project settings — connected, desktop 1280x800; 40f56d91-a531-4bbe-92e4-99afbcd308c4 `docs/plans/linear-workspaces/artifacts/mockup-settings-list-desktop-v2.html` Settings — workspace list, desktop 1280x800 | They follow the decisions above and keep the agreed look of the Linear section. If the Q1 test contradicts one, only the affected screens are agreed again | user |
| 9 | Each workspace gets its own complete copy of today's service, and callers name a project rather than a workspace. The alternative was one shared service with a workspace argument everywhere | A problem in one workspace cannot reach another, and no caller can address the wrong company | defaulted |
| 10 | A project is identified by machine and path, as boards and project leads do | The same folder path on two machines can be two different projects | defaulted |
| 11 | Signing in to a workspace already held by a different person is refused until the user signs out of it | Otherwise one project could silently change who the others post as | defaulted |
| 12 | A disconnected project keeps its choice of workspace | Same as its other settings; adding the folder back restores it | defaulted |
| 13 | Signing out remembers the workspace's client ID and offers it when registering again | Otherwise signing in as the right person means finding the ID again, or asking an admin | defaulted |
| 14 | Tested by the user with two real workspaces on 2026-12-30: each workspace needs its own registration, and two sign-ins work side by side, renew separately and end separately | Settles the constraint in IDEA.md; the Log has the details | user |
| 15 | Dropping a project's posts ends them at once and tells the caller, noting when one may already be in Linear, instead of following it up | Following up needed a lasting mark, lookups and special cases for returning and signing out, and each drew findings in reviews 1 to 3 | review-round-3 |
| 16 | What happens to a project's posts when it leaves a workspace stays in this plan, with Decision 15's simpler rule (split question bc1c7144-9139-8c09-4e2a-85c87eb49044, round 3) | The user chose "Keep it here" | user |
| 17 | When Linear returns to a sign-in the hub no longer knows (it restarted, or a newer sign-in replaced it), main Settings → Linear shows one fixed line once. The return page passes only the outcome on, in the browser; nothing is saved on the hub and no text comes from the address | The user would otherwise land in Settings, not signed in, with no reason given | defaulted |

## Spec

### Mockups

| Path | Screen / state | Size |
|---|---|---|
| `docs/plans/linear-workspaces/artifacts/mockup-project-choose.html` | Project settings — choose a workspace | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-empty.html` | Project settings — no sign-ins | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-register-v2.html` | Project settings — register and sign in | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-connected-v2.html` | Project settings — connected | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-ended-v3.html` | Project settings — sign-in ended | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-change-v2.html` | Project settings — change workspace with posts waiting | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-stop-confirm.html` | Project settings — stop using Linear | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-settings-list-v2.html` | Settings — workspace list | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-settings-signout.html` | Settings — sign-out confirmation | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-connected-desktop-v2.html` | Project settings — connected, desktop | 1280x800 |
| `docs/plans/linear-workspaces/artifacts/mockup-settings-list-desktop-v2.html` | Settings — workspace list, desktop | 1280x800 |

**This Spec changes the service built in `docs/plans/linear-sign-in/PLAN.md` ("the first plan").** Everything there still holds unless a section below replaces it: PKCE and return handling (its section 2), what is kept out of outputs (3), renewal (4), the write rules (7) and limits (9). Each now applies to one workspace at a time.

### How it fits together

Each project points at one workspace or none. Signing in from a project adds that workspace, or refreshes it if it is already here, and points the project at it. Several projects can point at the same workspace and share its sign-in. Every read and post goes through the project's own choice, checked again just before a post leaves. Changing or stopping only moves the project's pointer and drops its unfinished posts; signing out, in main Settings, removes the workspace for every project using it.

```mermaid
flowchart TD
  A[Project settings] --> B{workspace already signed in here?}
  B -- yes --> C[choose it]
  B -- no --> D[enter its client ID and approve in Linear]
  D --> E{who approved?}
  E -- first person here, or the same one --> F[save the sign-in]
  E -- someone else --> G[refuse it and change nothing]
  C --> H[the project uses this workspace]
  F --> H
  H --> I[reads and posts go only to this workspace]
  H --> J[change or stop]
  J --> K[this project's unfinished posts are dropped; the sign-in stays]
  L[Sign out in main Settings] --> M[every project using it is disconnected and the sign-in is deleted]
```

### 1. Shape of the service

`viewer/app/linear/`:

- `index.js`, class `Linear`, stays the only entrance (`hub.linear`). It holds the workspaces, the projects' choices and the one open sign-in attempt. It has no Linear traffic of its own except the code exchange.
- `workspace.js` (new), class `Workspace`: what `Linear` is today for one sign-in. Each has its own `LinearClient`, `LinearReads`, `Registration`, `Signin` and `Writes`, status, check, backoff and tick. Nothing is shared between two workspaces, so a limit, outage, full queue or ended sign-in in one cannot reach another.
- `projects.js` (new): which workspace each project uses, and its unfinished setup.
- `attempts.js` (new): the open sign-in attempt, the return and its outcomes, moved out of `signin.js`.
- `upgrade.js` (new): moves the earlier single sign-in (section 8).
- `registration.js`, `signin.js`, `client.js`, `reads.js`, `writes.js`, `routes.js` keep their roles. `signin.js` keeps the stored sign-in, renewal and sign-out.

The alternative was to give every module a workspace argument and one shared queue. It was rejected: each limit, queue and timer would need its own lookup, and one missed lookup would mix two companies.

**State**, in `<hub state>/linear/` (folders 0700, files 0600, `atomicWrite` through `state.queued`):

| File | Holds |
|---|---|
| `projects.json` | `{version:1, projects:{<projectKey>:{machine, path, workspace_id or null, setup:{client_id} or null}}}` |
| `workspaces/<workspace id>/registration.json` | `{client_id, addresses, workspace_name}` |
| `workspaces/<workspace id>/signin.json` | as today |
| `workspaces/<workspace id>/writes.json` | as today; each entry also has `project` (the projectKey) |

A workspace id becomes a folder name only when it matches `[A-Za-z0-9-]{1,64}`; otherwise the sign-in fails as `start-again`. A workspace is **signed in** when its `signin.json` exists, including ended and signing-out ones. Folders without one hold only a remembered client ID and settled keys.

An unreadable file affects only its own workspace, which reads as `ended`, reason `unreadable`, as today. While `projects.json` is unreadable, every project reads as having no workspace, nothing is sent and no waiting post is dropped; choosing a workspace in a project starts a new file.

### 2. Projects

- A project is `settings.projectKey(await settings.canonicalMachine(hub, machine), path)` (`viewer/app/settings.js:552`), where the hub's own machine is always `hub`. `projects.js` has the one function that builds this key, and every lookup goes through it: a thread, board item or catalog entry is turned into it from its machine and path, never from project-lead's own identity string, which names the hub differently. The same path on two machines is two projects. A multi-repo project (`multi:<id>`) has its own choice; its member repositories' choices are not consulted.
- **A project's workspace is its entry in `projects.json` and nothing else decides it.** Choosing, stopping, sign-in completion and sign-out change it under one queue in `projects.js`.
- **Which projects:** any project whose Settings tab the Projects page can open. Like the other project settings, the routes take a machine and path rather than a catalog entry: the machine must be known, a `multi:` id must exist on that same canonical machine, and `settings.projectAdmission` must pass (not disconnected, not being removed). A discovered folder with no thread yet therefore works.
- **Changing or stopping:** the request carries `from`, the workspace the user was shown (or null), and the number of that project's waiting posts. If the project now uses another workspace, or more posts wait, answer 409 with the current values and change nothing. Otherwise save the new choice, then drop that project's posts in the old workspace. The save is the point of no return.
- **What is dropped**, in one step on that workspace's writes queue: every post of that project that is not settled yet is settled at once as failed, kind `workspace-changed`, and its content is removed. Its caller is told through `onSettled` like any other result.
  - A post marked `sending` or `uncertain` may already be in Linear, so its result also carries `may_exist: true`; `get` shows it too. Wheelchair does not look it up or send it again, and a late answer to its request changes nothing.
  - Its key stays used, as for any settled post. To post the same thing after returning, the caller uses a new key, and after `may_exist` reads the old id first. A dropped create with `may_exist` does not fail later posts on that item as `parent-failed`: they are sent, and Linear answers `not-found` if it never arrived.
  - If the hub stops after the choice is saved but before this step, the same step runs at the next start for every post whose project does not use its workspace, before any choice is accepted or post sent.
  - Other projects' posts are untouched.
- **The last check is at the moment of sending.** A post can wait for a renewal or a free slot after it is picked. `client.js` takes an optional check that it runs immediately before `fetch`, with nothing awaited in between, on the first try and on the retry after a 401. For posts it asks whether the post is still marked `sending` in its queue, so a dropped one never goes out even if the project has returned, and asks `projects.js` whether the project still uses this workspace. If either is no longer so, the call fails as `workspace-changed` with `sent: false`. A request that has already left may still land.
- Choosing the workspace already in use changes nothing.
- **Disconnecting a project** keeps its choice, like its other settings (`viewer/app/API.md:70`). It is left out of the lists of projects using a workspace, its waiting posts still go out, and adding the folder back restores it. Deleting a multi-repo project removes its entry first, which drops its waiting posts, and then its catalog record, so a crash between them cannot leave a deleted project able to post.
- Nothing here goes into `settings.json`, thread records, handoffs or agent instructions.

### 3. Signing in

A sign-in attempt starts from one of two places:

| Start | Carries | Client ID |
|---|---|---|
| **New**: a project's settings | the project, the workspace it is leaving (or null) and the count of its posts the user agreed to drop | the one typed, saved as the project's `setup` before Linear opens, so a cancelled or pending sign-in does not lose it |
| **Reconnect**: a project's settings or main Settings, on an ended workspace | the workspace | that workspace's own; when it ended for reason `registration` or has none, the page asks for a new one |

One attempt is open at a time for the whole install; a newer one replaces it. The first plan's return handling, single exchange and re-check before saving are unchanged. After the exchange and the identity read, on the shared queue:

| Linear says the sign-in is for | Result |
|---|---|
| A workspace not signed in here | Create it and save. A new sign-in also points the project at it and clears `setup` |
| A workspace signed in here, same person | Replace its sign-in, keep its posts. A new sign-in also points the project at it |
| A workspace signed in here as someone else | `different-person`: revoke the new one, save nothing. The notice names both people and says to sign out of that workspace in Settings first |
| Reconnect, but another workspace came back | `different-workspace`: nothing is attached. If that workspace is signed in here as the same person, keep the new pair for it, because Linear's docs say a new approval replaces the credentials it had; otherwise revoke it. The notice names both workspaces |

- Projects sharing a workspace therefore always post as one person, and one project's sign-in can never change who the others post as.
- If a new sign-in succeeds but the project has meanwhile changed workspace, or more of its posts wait than the user agreed to drop, the workspace is saved and the project is not moved: `choose-again`, "You're signed in to X. Choose it to switch." If the project has been disconnected or deleted, the workspace is saved and `next` is main Settings.
- **Sign-out and open attempts:** signing out of a workspace does not touch an attempt for another. Each sign-out records its time in memory for that workspace. A return that turns out to be for a workspace that is signing out, or was signed out after the attempt was opened, saves nothing, is revoked, and ends as `start-again`.
- `cancelled`, `refused`, `start-again` and `unfinished` keep their meaning and words.
- **Notices** are kept in memory for the place the attempt started: that project, or that workspace. Each is cleared by the next attempt, choice or success there.
- **After Linear**, `POST /settings/linear/return` answers `{outcome, next}`, where `next` is a path the hub builds itself: `/wheelchair/app/projects?machine=…&project=…&tab=settings#linear` or `/wheelchair/app/settings#linear`. An unknown attempt goes to main Settings. `linear-return.js` accepts only those two page paths.
- **Remembered client IDs:** signing out keeps that workspace's `registration.json`. A `linear/registration.json` from the first layout that no workspace uses is offered too, as "From before the update" (section 8). The register form offers "Used before: <workspace>" for each remembered workspace that is not signed in, which fills the field. Typing a different ID replaces it.
- A changed served address is tracked per workspace. Its notice and "I added it" show in main Settings under that workspace.

### 4. Signing out

Only in main Settings, for one workspace. The confirmation names every project that would lose its connection, including disconnected ones, marked "(disconnected)", and the waiting posts. The request sends back both. If more posts wait, or a project not named now uses it, answer 409 with the new values and change nothing. Otherwise:

1. In one step: save `signing_out` and clear the choice of every project using the workspace. From here no project can choose it and nothing uses its sign-in except the revoke. If a project's new sign-in is open, was started to leave this workspace, and the project was still using it, that attempt now counts as leaving none, so it can still move the project. A project that had already stopped or switched by itself is not affected.
2. Then the first plan's section 5 from its step 3, for this workspace only: let a post in progress settle, revoke, clear the posts still not settled the way section 2 drops them, delete `signin.json` last.

A restart that finds `signing_out` clears any choices left, then finishes step 2. Settled keys and the registration stay.

**Queues.** Each workspace has its own sign-in queue and writes queue; there is one projects queue. They are always taken in the order sign-in, projects, writes. Requests to Linear, including renewal and revoke, may run while holding a workspace's own sign-in queue, never while holding the projects queue or a writes queue. So a slow sign-out in one workspace cannot hold up a choice or a post in another.

### 5. Interface for later parts

Callers name a project, never a workspace, so a caller cannot reach another project's workspace by mistake.

- `await hub.linear.forProject({machine, project})` returns a handle, or throws `not-connected` when the project has no workspace.
- The handle has `identity()` → `{workspace, person}`, `status()`, the first plan's reads, `writes.add(...)` and `writes.get(key)`. Before every call it checks that the project still uses that workspace, and throws `workspace-changed` if not.
- A write's owner is workspace, person and project, so two projects may use the same key.
- `hub.linear.onSettled(prefix, handler)` covers every workspace, including ones signed in to later. Results also carry `workspace_id`, `machine` and `project`. Delivering a result needs nothing from Linear, so it does not depend on being signed in: a result for a project that has since left, or for a workspace signing out or signed out, is still delivered, also after a restart. This replaces the first plan's rule that undelivered results wait for their owner to sign in again. For that, the hub loads the settled posts of every workspace folder, and lists only the signed-in ones.
- `hub.linear.workspaces()` lists signed-in workspaces with person, state and projects, without tokens.
- `secretsToRedact()` returns the tokens of every workspace and of an exchange in progress.
- The old install-wide `status()`, `identity()`, reads and `writes` on `hub.linear` are removed. No released code calls them (MAP.md).

Rules for later parts: an issue link stores its workspace id, is inactive while its project uses another workspace, and works again if the project returns (Decision 7). The change check runs per workspace.

### 6. Timer, checks and status

- The hub's Linear tick starts each workspace's own tick unless that workspace's last one is still running, and does not wait for them, so a slow workspace never delays another. `close()` waits for all of them.
- The open page asks for checks as today: main Settings for every workspace listed, a project's settings for its own. Each workspace keeps its own 30 s spacing.
- Any change to a workspace, choice, setup or notice bumps the one existing `linear` revision.

### 7. Routes and pages

All under `/wheelchair/api/settings/linear`, with the existing authentication and exact bodies. `project` is `{machine, path}`.

| Route | Body | Answer |
|---|---|---|
| `GET /` | | `{workspaces:[…], registration_url, addresses}` |
| `GET /project?machine=&path=` | | `{workspace or null, waiting, choices:[…], setup, notice, remembered:[{name, client_id}], registration_url, addresses}` |
| `PUT /project` | `{project, from, workspace_id or null, waiting}` | the project answer |
| `POST /check` | `{workspace_id}` | `{ok:true}` |
| `POST /sign-in` | `{project, client_id, from, waiting}` or `{workspace_id, client_id?, project?}` | `{url}` |
| `POST /return` | `{state, code}` or `{state, error}` | `{outcome, next}` |
| `POST /addresses` | `{workspace_id}` | `{ok:true}` |
| `POST /sign-out` | `{workspace_id, waiting, projects:[projectKey]}` | `{revoked}` |

In a reconnect, `project` only says where to return. A workspace entry has `id, name, person{name}, state, reason, notice, since, retry_at, waiting, projects:[{key, name, machine, disconnected}], address_changed, needs_client_id`. The page lists only connected projects and uses the full list in the sign-out confirmation. An unknown workspace answers 404; a project that section 2 does not admit gets `projectAdmission`'s own error. Responses are built from named fields, never by copying records.

Pages:

- `viewer/pages/project-linear.js` and `.css` (new): the Linear section at the top of a project's Settings tab, mounted and removed with the project tools (`viewer/pages/projects.js:1077`). It refreshes when `checkSettings` (`viewer/pages/projects.js:1238`) sees a new `linear` revision; no second poll. A half-typed client ID, an open confirmation and focus survive a refresh.
- `linear-settings.js`: becomes the workspace list with Reconnect, Sign out, the address notice, and "No workspaces yet. To sign in, open a project's settings." It offers no new sign-in.
- Shared words, states and request handling go in `viewer/pages/linear-common.js` (new) rather than being written twice.
- `projects.js` (1,412 lines) and `routes.js` may not grow: make room by moving code out, not by asking for a larger limit.

Where a state has no mockup (unreachable, notices, the empty list, remembered client IDs, a new client ID on reconnect), use the notice box or a plain line in the same card, with the first plan's words. On the ended screen, "Stopping here doesn't affect other projects." The waiting line is absent at zero and reads "1 post is" for one.

### 8. Upgrade

On start, before anything is sent, `upgrade.js` looks for the first layout's `linear/signin.json`:

1. Create `workspaces/<its workspace id>/`, write `registration.json` there with the sign-in's client ID and the saved addresses, then rename `signin.json` into it. The rename is the commit point: before it a restart repeats the step, after it only cleanup remains.
2. Delete the old `writes.json`. No released code adds writes, so none can be waiting.
3. Delete `linear/registration.json` if any workspace's registration has the same client ID.

Steps 2 and 3 run at every start, whether or not an old `signin.json` is there, so a restart after the rename still cleans up. Step 3 also runs after each successful sign-in. A client ID saved without signing in, or left by an earlier sign-out, matches no workspace, so it stays and is offered as a remembered one until a sign-in uses it.

The sign-in keeps its tokens, `renewing_since`, `signing_out` and `ended`, so an interrupted renewal or sign-out continues. No project is attached to it (Decision 3); it appears in the list as "Not used by any project". If the destination already has a `signin.json`, that one is kept and the old one deleted. An old sign-in whose contents cannot be understood is deleted, and the user signs in again; one that cannot be read for another reason is left for the next start.

### 9. What the real test showed, and what stays unknown

Tested on 2026-12-30 with two real workspaces and one Linear login:

- One workspace's client ID used in the other: Linear shows "Could not find OAuth client with clientId …. Please check that you are logged into the correct workspace." and never returns. Wheelchair sees only an unfinished attempt, so the `unfinished` notice of a new sign-in adds: "If Linear says it could not find the client, switch to the right workspace in Linear and try again."
- The person's id differs between workspaces even with one login, so a person is only ever compared within one workspace.
- After Linear accepts a revoke, the old access token can keep answering for some seconds (it had stopped within half a minute) and renewing is then refused. Sign-out therefore never checks that the token is dead; deleting the stored sign-in is what ends Wheelchair's access at once.

Not confirmed, and how the design copes: whether a second person approving the same app in the same workspace ends the first person's sign-in. If it does, that workspace reads `ended` at its next check and offers Reconnect.

### 10. Documents

In the same change: rewrite `docs/guide/linear.md` (sign in from a project, share, change, stop, reconnect, sign out, where it is listed) and its index line; `viewer/app/API.md` Linear section; `viewer/AGENTS.md` rows; `test-support/test-map.json` rows for the new pages. Update guide `Source:` lines that move.

### 11. Owners

- Which workspace a project uses, its key, its setup, leaving a workspace: `projects.js`; callers `index.js`, `attempts.js`, `signin.js` (sign-out), `writes.js` (asks before sending), `routes.js`, and the multi-repo delete in `viewer/app/routes.js`.
- Running the check immediately before a request leaves: `client.js`; caller `writes.js`.
- The open attempt, return outcomes, notices, `next`: `attempts.js`; callers `routes.js`.
- One workspace's status, check and tick: `workspace.js`; caller `index.js`.
- Stored sign-in, renewal, sign-out steps: `signin.js`; caller `workspace.js`.
- Registration and addresses: `registration.js`; callers `workspace.js`, `routes.js`.
- Queue, keys, agent line: `writes.js`; callers through the handle.
- The set of workspaces, `forProject`, `onSettled`, `secretsToRedact`: `index.js`; callers `hub.js`, `routes.js`, `problem-report.js`, later parts.
- Moving the first layout: `upgrade.js`; callers `index.js` at start, `attempts.js` after a sign-in (step 3).

### 12. Validation

The fake (`viewer/test/helpers/linear.js`) gains several workspaces and people, tokens tied to the one they were issued for, and per-workspace limits, holds and failures.

```bash
npm --prefix viewer test -- test/linear-signin.test.js      # one workspace: stored sign-in, renewal, sign-out
npm --prefix viewer test -- test/linear-client.test.js
npm --prefix viewer test -- test/linear-writes.test.js      # plus project in the owner, and dropping one project's posts
npm --prefix viewer test -- test/linear-workspaces.test.js  # new: sections 2 to 6 and 8
npm --prefix viewer test -- test/linear-hub.test.js
npm --prefix viewer test -- test/linear-privacy.test.js     # two workspaces' markers, and the new routes
npm --prefix viewer test -- test/problem-report.test.js test/app-remove-project.test.js test/multi-repo-projects.test.js
npm --prefix viewer run test:browser -- test/linear-settings.spec.js   # the list
npm --prefix viewer run test:browser -- test/project-linear.spec.js    # new: project section, return, live refresh, phone width
node test-support/code-checks.js
```

`linear-workspaces.test.js` proves at least: two workspaces read and post at once, each request carrying only its own token; a limit, outage or ended sign-in in one leaves the other sending; a held request in one does not delay the other's tick; a handle refuses after its project switches; a switch drops only that project's posts, also when the hub stops right after the choice is saved; a post held in a real client slot, and one held in a renewal, across a switch are never sent; every dropped post gives its caller one `workspace-changed` result, with `may_exist` only if it was `sending` or `uncertain`; a request held at the fake across a switch, or a switch and back, then answered with success or a 401, changes nothing and is not sent again; the same key added after returning gives the settled entry; a comment on an issue whose create was dropped but had landed is sent after returning; a result settled during sign-out is delivered; a stale `from` changes nothing; every 409; a sign-out during an exchange for the same workspace, and for another one, which completes and moves its project even when the workspace signed out is the one it was leaving, but not when the project stopped using Linear or switched to another workspace before the sign-out; a held revoke in one workspace does not delay a choice or post in another; every row of the section 3 table; sign-out restarted at each saved step; the upgrade restarted at each step, with no old file left behind, with an interrupted renewal, an interrupted sign-out, and a client ID that was never used.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A crash between removing a multi-repo project's Linear choice and removing the project leaves it listed without Linear, and its waiting posts are gone | Two saves a moment apart; the user was deleting it and can press Delete again | review-round-2 |
| When a workspace's `signin.json` is unreadable, its person is unknown, so reconnecting accepts whoever signs in | Needs a damaged state file | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Disconnect a project that has a workspace and a waiting post through the real project route. Main Settings stops listing it, the post still goes out, and adding the folder back restores the choice | review-round-1 |
| 2 | Register `hub.linear.onSettled` before any workspace exists, then settle the same key for two projects in one workspace and one in another. The handler gets three results that name their workspace, machine and project, and one not yet delivered survives a restart with those intact | review-round-1 |
| 3 | With main Settings open on two workspaces and a project's Settings open in another tab, revoke one at the fake Linear. Main Settings checks both, the project page only its own, and the affected row turns to ended by itself. Leaving the project's Settings tab stops its checks | review-round-1 |
| 4 | Start the real hub with only a first-layout `registration.json` and open a project's Linear settings. "From before the update" fills in that client ID, and is gone after signing in with it | review-round-2 |
| 5 | Choose workspaces for a multi-repo project through its real Settings page, then delete the project. No choice for it is left | review-round-2 |
| 6 | Leave a settled result undelivered, finish signing out, and restart the hub. A handler registered then receives it with its workspace, machine and project, and Settings does not list the workspace | review-round-3 |
| 7 | Choose a workspace through the real project route with an existing multi-repo id and a different known machine. It is refused and nothing is saved | review-round-3 |
| 8 | Hold an `uncertain` post's lookup in a real client slot, switch the project away, then release it. The caller keeps the one `workspace-changed` result with `may_exist`, and nothing is posted | review-round-4 |
| 9 | Let an issue create land, switch away before its reply, let the handler take the dropped result, restart, return, and comment on the issue. `get` still shows `may_exist: true` and the comment reaches Linear | review-round-5 |

## Review Rounds

### Round 1 — 2026-12-30

**Lanes:** gpt / gpt-6.2-sol (intent); gpt / gpt-6.2-sol (mechanics); cross-family: no.

**Input:** `40ab18ac0b0d03225522279d541e74d5e2c55ba6`. **Outcome:** unclean

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| both | blocking | Projects the page can open are refused by the route | upheld | Section 2: same admission as other project settings |
| mechanics | blocking | A picked post can be sent after a switch | upheld | Section 2: check immediately before `fetch` |
| mechanics | blocking | Dropping a sent post loses its result | upheld | Section 2: looked up, never resent |
| both | major | A confirmation can apply to a workspace the user was not shown | upheld | `from` in sections 2, 3 and 7 |
| both | major | Sign-out clears a disconnected project it did not name | upheld | Sections 4 and 7 |
| mechanics | major | A callback can finish into a workspace being signed out | upheld | Section 3 |
| mechanics | major | A slow sign-out can hold the shared queue | upheld | Section 4, Queues |
| mechanics | major | A deleted multi-repo project can still post | upheld | Section 2: choice removed first |
| intent | major | The upgrade loses a client ID saved without a sign-in | upheld | Sections 3 and 8 |
| intent | major | A reconnect that lands in workspace B should leave B's sign-in alone | declined | Linear's docs: "Updating an authorization-code app installation replaces its current access and refresh credentials", so B's stored pair may already be dead. Person, workspace and posts stay the same |
| mechanics | minor | Project leads name the hub's machine differently | upheld | Section 2: one key function (`settings.js:552`, `project-lead.js:11`) |
| mechanics | minor | A restart after the rename skips cleanup | upheld | Section 8 |
| mechanics | minor | Unreadable sign-in has no known person | accepted-risk | Rare path |
| mechanics | minor | Disconnect and re-add; settled results; checks per page | check-once-built | Rows 1 to 3 |

### Round 2 — 2026-12-30

**Lanes:** gpt / gpt-6.2-sol (intent); gpt / gpt-6.2-sol (mechanics); cross-family: no.

**Input:** `655822cae7c07b1ce0a270d380d7db497213f23a`. **Outcome:** unclean

**Changed since Round 1:** (diff `40ab18ac0..655822cae`)

- Section 2: one project key function; admission like other project settings; `from` with every change; what is dropped and what is looked up; the check immediately before a request leaves; multi-repo deletion order.
- Section 3: `choose-again`; sign-out closes the open attempt; remembered ID from before the update.
- Section 4: rewritten as two steps, with choices cleared first, disconnected projects named, and the queue rules.
- Section 7: `from`, `disconnected`, admission. Section 8: cleanup at every start and the unused client ID.
- Sections 11 and 12 follow these. Accepted Risks row 1; Check Once Built rows 1 to 3.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Cleanup can erase a post whose request is still running | upheld | Section 2: the running request settles it |
| mechanics | blocking | Returning to a workspace can resend a dropped post | upheld | Section 2: permanent `no_resend` |
| both | major | A lost update is reported as done because the record exists | upheld | Section 2: field comparison |
| both | major | One workspace's sign-out breaks a sign-in to another | upheld | Section 3: only the same workspace's return is refused |
| intent | major | A post that landed during sign-out has no delivered result | upheld | Section 5: delivery does not need a sign-in |
| mechanics | major | A multi-repo choice under another machine survives deletion | upheld | Section 2: same machine required; row 5 |
| intent | major | A crash between the two deletion steps | accepted-risk | Rare path: two saves a moment apart |
| mechanics | minor | The remembered ID reaching the form | check-once-built | Row 4 |

### Round 3 — 2026-12-30

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `517cd05a8d18d41a810f56532c2475e7c47ee537`. **Outcome:** unclean

**Changed since Round 2:** (diff `655822cae..517cd05a8`)

- Section 2: what is dropped, with the permanent `no_resend` mark; a multi-repo project must be on its own machine.
- Section 3: sign-out refuses only returns for the same workspace.
- Section 4 step 1: no longer closes the open attempt.
- Section 5: results are delivered without a sign-in.
- Section 12 cases; Accepted Risks row 1; Check Once Built rows 4 and 5.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | A retry after a 401 can send a dropped post if the project left and came back meanwhile | downgraded | Minor: needs a switch away and back while one request is held, and that request answered 401. Section 2: the check also asks whether the post is still `sending` |
| intent | major | A post repeated after returning to a workspace can vanish without a result | upheld | Section 2, Decision 15: a dropped post is settled and its caller told |
| mechanics | major | A failed lookup can remove a dropped post that landed | upheld | Decision 15: no lookup |
| mechanics | major | A late answer is lost when a switch is followed by a sign-out | upheld | Decision 15: the result is settled at the switch |
| intent | minor | Signing out of the workspace being left stops the new sign-in from moving the project | upheld | Section 4 step 1 |
| mechanics | minor | Undelivered result after sign-out and restart; multi-repo id on another machine | check-once-built | Rows 6 and 7 |

### Round 4 — 2026-12-30

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `e2bc4b5257557c28ad0df8c815f24806d8a0b811`. **Outcome:** unclean

**Changed since Round 3:** (diff `517cd05a8..e2bc4b525`)

- Section 2: a dropped post is settled at once and its caller told (`workspace-changed`, `may_exist`); no lasting mark and no lookup. The check before a request also asks whether the post is still `sending`.
- Section 4: signing out of the workspace a project is leaving does not stop its new sign-in from moving it; posts left at sign-out are dropped the same way.
- Decisions 15 and 16; section 12 cases; Check Once Built rows 6 and 7.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | A dropped create that landed makes later posts on that item fail | upheld | Section 2: it does not count as a failed parent |
| mechanics | major | Sign-out can undo a newer Stop choice | downgraded | Minor: it needs Stop and a sign-out while a sign-in is open, and the project lands on the workspace the user just approved. Section 4 step 1: only a choice this sign-out clears |
| mechanics | minor | A lookup already queued when its post is dropped | check-once-built | Row 8 |
| intent | | No findings | | |

### Round 5 — 2026-12-30

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `8a98344697fe2fd2a6e5e38fe35719560efc5113`. **Outcome:** clean

**Changed since Round 4:** (diff `e2bc4b525..8a9834469`)

- Section 2: a dropped create with `may_exist` does not fail later posts on that item.
- Section 4 step 1: sign-out adjusts an open attempt only when it clears that project's choice itself.
- Section 12: a case for each. Check Once Built row 8.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| both | minor | Sign-out of a workspace the project switched to meanwhile could still move it | upheld | Section 4 step 1: only the workspace the attempt was leaving |
| mechanics | minor | `may_exist` after the result is taken and the hub restarts | check-once-built | Row 9 |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky: posts belong to a project, can be dropped when it leaves, and are checked right before sending | `viewer/app/linear/{client,reads,writes}.js`, `viewer/test/linear-{client,writes}.test.js` | Standard (gpt-6.1-terra) | wc-8659df161300-worker | linear-client and linear-writes tests; code-checks | done |
| T2 | Fake Linear with several workspaces and people | `viewer/test/helpers/linear.js`, new `viewer/test/linear-fake.test.js` | Standard (gpt-6.1-terra) | wc-8659df161300-worker-2 | linear-fake, linear-client, linear-signin tests; code-checks | done |
| T3 | tricky: project choices, one service per workspace, and sign-out | `viewer/app/linear/{projects,workspace,registration,signin,index}.js`, `viewer/test/linear-{signin,writes,client,upgrade,workspaces}.test.js` | Standard, effort high (gpt-6.1-terra) | wc-8659df161300-worker-5 | linear-workspaces and the other service tests; code-checks | done |
| T4 | Tests for two workspaces side by side, switching, sign-out and upgrade, with Check Once Built rows 1, 2, 5 to 9 | `viewer/test/linear-workspaces*.test.js`, `viewer/test/linear-hub.test.js`, `viewer/test/multi-repo-projects.test.js`, `viewer/test/app-remove-project.test.js` | Standard (gpt-6.1-terra) | wc-8659df161300-worker-8 | Spec Node commands; code-checks | done |
| T5 | Linear section in project settings, workspace list in main Settings, return page, with Check Once Built rows 3, 4 and the page half of 5 | `viewer/pages/{project-linear,linear-common,linear-settings,linear-return}.*`, `viewer/pages/{projects,settings,settings-categories}.*`, `viewer/test/{linear-settings,project-linear}.spec.js` | Standard, effort high (gpt-6.1-terra) | wc-8659df161300-worker-9 | Both browser specs; projects specs; code-checks | done |
| T6 | Guide, API document, routers, test map and moved Source lines | `docs/guide/**`, `viewer/app/API.md`, `viewer/AGENTS.md`, `test-support/test-map.json` | Standard (gpt-6.1-terra) | wc-8659df161300-worker-13 | Source line check; test-support tests; code-checks | done |
| T7 | Move the earlier single sign-in into the new layout | new `viewer/app/linear/upgrade.js`, `viewer/test/linear-upgrade.test.js`, small seams in `signin.js` and `workspace.js` | Standard (gpt-6.1-terra) | wc-8659df161300-worker-3 | linear-upgrade and linear-signin tests; code-checks | done |
| T8 | tricky: signing in to a workspace: the open attempt, its outcomes and notices | new `viewer/app/linear/attempts.js`, seams in the other service files, `viewer/test/linear-{signin,workspaces}.test.js` | Standard, effort high (gpt-6.1-terra) | wc-8659df161300-worker-6 | linear-signin and linear-workspaces tests; code-checks | done |
| T9 | Linear routes, and dropping the choice when a multi-repo project is deleted | `viewer/app/linear/routes.js`, the multi-repo delete in `viewer/app/routes.js`, `viewer/test/linear-{hub,privacy}.test.js`, `viewer/test/{problem-report,multi-repo-projects}.test.js` | Standard, effort high (gpt-6.1-terra) | wc-8659df161300-worker-7 | Spec Node commands; code-checks | done |
| T10 | Small service corrections and stronger route tests | `viewer/app/linear/{projects,index,registration,attempts,routes}.js` (named functions), `viewer/test/linear-{hub,signin}.test.js`, `viewer/test/app-remove-project.test.js` | Standard (gpt-6.1-terra) | wc-8659df161300-worker-10 | Linear and project removal Node tests; code-checks | done |
| T11 | Close the gaps the check found in the isolation tests | `viewer/test/linear-{isolation,workspaces,upgrade,signin,hub}.test.js`, `viewer/test/helpers/linear*.js` | Standard (gpt-6.1-terra) | wc-8659df161300-worker-11 | All Linear Node tests three times; code-checks | done |
| T12 | Two faults and the wording on the Linear pages | `viewer/pages/{project-linear,linear-common,linear-settings}.*`, `viewer/pages/settings-categories.js`, `viewer/test/{project-linear,linear-settings}.spec.js` | Standard (gpt-6.1-terra) | wc-8659df161300-worker-12 | Both browser specs; settings specs; code-checks | done |

## Log

- 2026-12-30: overlap look found no running thread on this work apart from the package coordinator. The unopened "Notice changes made in Linear" builds on this part.
- 2026-12-30: Linear's app manifest docs say apps are private by default and only the current workspace can use them.
- 2026-12-30: the user chose the test page for Q1. It runs as the user service `linear-two-test` from `~/.cache/linear-two-test/page.js` on loopback port 18447, holds sign-ins in memory, and writes findings without names or tokens to `results.json` beside it. Its address is `https://<private address>:8447/<KEY>/`; the key is in `systemctl --user show linear-two-test -p Environment`. The Tailscale address needs a root command, asked on a sudo card, and is removed by a timer after two days. When the test is over, stop the service and delete the folder.
- 2026-12-30: two-workspace test done. Both sign-ins read at once; each renewed without affecting the other; each was revoked without affecting the other. Read again about half a minute after the revoke, both tokens were dead and both renewals were refused (`invalid_grant`). The test service and its folder are removed; the Tailscale address on port 8447 is removed by its own timer by 2027-01-01.
- 2026-12-30: MAP.md's Not checked items: real Linear behaviour is settled by the test or tolerated in Spec section 9; project-tools providers and archive attachments are not relied on, since no Linear state enters them.
- 2026-12-30: pending review decision, round 3: dropping a project's posts drew upheld blocking or major findings in rounds 1 to 3, and nothing else did in round 3. Asking the user whether to split off "what happens to posts when a project leaves a workspace" or keep it here with Decision 15's simpler rule. Question card bc1c7144-9139-8c09-4e2a-85c87eb49044 (replaces the withdrawn 4ec7b684-ee94-efeb-7d48-c6177d30033b).
- 2026-12-30: Ready check passed: hub and machine service answer, claude, codex and gh are installed and signed in, and the Codex preflight passes.
- 2026-12-30: build started. T1 and T2 run together; T3 follows both; T4 and T5 follow T3; T6 is last. Check Once Built: rows 1, 2, 6, 7, 8, 9 belong to T4, rows 3 and 4 to T5, and row 5 to T5 through the page and T4 through the route.
- 2026-12-30: T7 split from T3: the upgrade works only on files, so it runs beside T1 and T2.
- 2026-12-30 — T2 accepted (band: scout): fake Linear with several workspaces; all 131 Linear Node tests pass.
- 2026-12-30 — Choice: T2, fake Linear: a new workspace's URL key defaults to its name and its person to "Example Person"; `approveIn` and `landIn` count for one approval; the request history keeps the token given to a revoke; its eight cases share one test server.
- 2026-12-30 — T7 accepted (band: scout): upgrade steps on files; 54 upgrade and sign-in tests pass. T4 tightens four of its tests.
- 2026-12-30 — Choice: T7, cleanup: a registration in a folder whose move has not finished does not count as in use, so a failed rename cannot lose the saved addresses.
- 2026-12-30 — Choice: T7, addresses: an old registration that cannot be read gives empty addresses, so Settings asks the user to confirm the return addresses.
- 2026-12-30 — Choice: T7, tests: restart points are built as saved files, with one injected rename failure.
- 2026-12-30 — T1 accepted (band: self): posts carry their project; 147 Linear tests pass. T1 was allowed to add the project to old test entries in linear-signin and linear-privacy tests.
- 2026-12-30 — Choice: T1, index.js: a temporary stand-in for the project choices, which T3 replaces.
- 2026-12-30 — Choice: T1, tests: related numbered cases share tests; added cases for a missing project, adding after leaving, and a failed save while dropping.
- 2026-12-30: T3 stopped after a draft of projects.js and sent nothing usable. The task was too large as written: split into T3 (choices, workspaces, sign-out), T8 (signing in) and T9 (routes), rewritten, and restarted one effort step up (Standard, high). T4 and T5 now follow T9.
- 2026-12-30 — Choice: T3, unreadable choices: the first choice after an unreadable projects.json is one save; that project's posts in the workspace it picks stay, and posts of projects without a choice are then dropped (sub-lead).
- 2026-12-30 — T3 accepted (band: self): 143 service tests pass and code-checks pass, re-run by the sub-lead at cfc462c4d. Four small faults found in the read (overlapping change checks, delivery retries during a sign-out, an unreadable sign-in's half-finished sign-out, a failed drop in `forget`) go to T8.
- 2026-12-30 — Choice: T3, `projects.js`: a failed drop is remembered in memory and retried before the next choice; it never stops the hub from starting.
- 2026-12-30 — Choice: T3, `projects.js`: `move` takes `clearSetup: true`, so a completed sign-in saves the choice and clears the setup ID in one save.
- 2026-12-30 — Choice: T3, `signin.js`: an unreadable sign-in that is being signed out is marked in memory only; a sign-in whose workspace ID differs from its folder counts as unreadable.
- 2026-12-30 — Choice: T3, `index.js`: a project's shown name is its saved folder name when there is one, otherwise the last part of its path.
- 2026-12-30 — Choice: T3, tests: related checks share scenarios; four route tests wait for T9 and fifteen sign-in tests for T8.
- 2026-12-30 — T8 starts at effort high: it was split from T3, whose first attempt at medium came back unfinished.
- 2026-12-30 — T8 accepted (band: self): 173 service tests pass and code-checks pass, re-run by the sub-lead at ff9070581. Three small faults found in the read (a reconnect hid an unfinished address change, a replaced or expired return revoked its new pair, the exchange client closed last) go to T9.
- 2026-12-30 — Choice: T8, `signin.js`: a `cleaning_owner` mark in `signin.json` holds sending until another person's leftover posts are dropped after a new sign-in, also across a restart.
- 2026-12-30 — Choice: T8, `registration.js`: when saving the sign-in fails, the earlier registration is put back.
- 2026-12-30 — Choice: T8, `index.js`: two returns that find the same new workspace share its creation.
- 2026-12-30 — Choice: T8, `attempts.js`: a known but expired attempt goes back to its project; an unknown one goes to main Settings.
- 2026-12-30 — Choice: T8, tests: related cases are grouped in the existing sign-in suite.
- 2026-12-30 — T9 accepted (band: bigger-scout): 325 Node tests pass, re-run by the sub-lead at ad3f64047, and code-checks pass. The scout found four small service faults and several weak route tests; they became T10, which runs beside T4 and T5.
- 2026-12-30 — Choice: T9, `routes.js`: the 409 answer keeps today's `error` and `detail` and adds the current workspace or project list and the count; another method on the base path answers 405.
- 2026-12-30 — Choice: T9, `routes.js`: an unknown or signed-out workspace answers 404; an empty client ID on reconnect uses the saved one.
- 2026-12-30 — Choice: T9, tests: related body, error and conflict cases share fixtures.
- 2026-12-30 — T10 accepted (band: scout): 335 Node tests pass and code-checks pass, re-run by the sub-lead at 4a6d0387a. The scout's remaining notes are test polish; the deadline and early-release points in `linear-signin.test.js` are noted for the last test pass.
- 2026-12-30 — Choice: T10, `index.js`: a project's name comes from the first saved folder that matches its machine and path, including a disconnected one; this replaces T9's path-only name.
- 2026-12-30 — Choice: T10, `projects.js`: `forget` takes the already canonical machine and path, so a removed machine cannot block deleting a project.
- 2026-12-30 — Choice: T10, tests: malformed bodies are grouped by route and compared with a snapshot of the state folder.
- 2026-12-30 — T4 accepted (band: bigger-scout): 169 tests in its suites pass, re-run by the sub-lead at 33ab8b7a7, no service change. The scout found seven cases only partly proven, Check Once Built row 1 among them; T11 closes them.
- 2026-12-30 — Choice: T4, tests: one new file `linear-isolation.test.js`; late answers and exchange races are subtests; interrupted records in the upgrade test come from real interrupted service runs.
- 2026-12-30 — Choice: T4, `helpers/linear.js`: the fake can hold a reply after the change has landed.
- 2026-12-30 — T11 accepted (band: scout; the sub-lead read the diff and broke the code itself): 239 Linear Node tests pass on the merged build. The worker stopped before its own break-it checks, so the sub-lead ran the main three in a scratch copy: ticks run one after another, leftover posts not dropped at start, and a disconnected project losing its workspace; each made its test fail.
- 2026-12-30 — T11: left as it is: some `waitHeld` calls in `linear-signin.test.js` sit just before their `try`. Each has its own deadline, so a regression still fails.
- 2026-12-30 — Choice: T11, tests: four held reads fill the client's slots to keep a post unsent.
- 2026-12-30 — T5 accepted (band: self): the sub-lead read the page code and compared all eleven captures with their mockups; layout and order match. Two page faults and wording differences go to T12.
- 2026-12-30 — Choice: T5, `project-linear.js`: an open confirmation or form keeps the workspace and waiting count it opened with; Cancel drops an unsaved client ID.
- 2026-12-30 — Choice: T5, `project-overflow.js`: the stages overflow controls moved out of `projects.js`, which is now 1,371 lines.
- 2026-12-30 — Choice: T5, `linear-settings.js`: workspaces are listed by name, so the order differs from the mockup's sample.
- 2026-12-30 — Choice: T5, tests: `app-repo-law.spec.js` and `background-settings-surfaces.spec.js` each changed one line for the new section and list; `page.route` is used only for hub faults the fake cannot make.
- 2026-12-30 — T12 accepted (band: scout; the sub-lead read all 71 lines): both Linear browser specs pass, re-run by the sub-lead at 10f2aacfe, and code-checks pass. One more fault, a refusal's own reason hidden behind "This changed", is item 0 of T6.
- 2026-12-30 — Choice: T12, `linear-settings.css`: notice text uses the app's secondary ink colour in both themes; a failed first load is retried by the existing one-minute check as well as the revision poll.
- 2026-12-30 — T6 accepted (band: bigger-scout): 50 Linear browser tests, 192 test-support tests and code-checks pass in the worker's run. The scout checked the documents against the code; the sub-lead corrected one stale `Source:` line, a missing mention in `threads.md`, two guide sentences and four unclear points in `API.md`.
- 2026-12-30 — Choice: T6, `linear-common.js`: the "Sign-in has not ended" refusal is recognised by its fixed text, since the route has no separate code for it.
- 2026-12-30 — Choice: T6, `test-map.json`: `project-overflow.js` maps to the whole viewer suites, as `projects.js` falls back to.
- 2026-12-30 — All tasks done. The nine Check Once Built rows pass on `00a9a2811`; evidence in COMPLETION.md. Verification starts.
- 2026-12-30 — Verification 1 passed on `269da5574` with no gaps and no rare paths. The uncached full run of that commit passes: its five failures are also on main. Details in COMPLETION.md.
