---
slug: verification-options
status: ready-for-review
created: 2026-11-28
---

# Shorter or skipped verification

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Internal verification level values are `'full'`, `'quick'`, and `'skip'` (UI labels: `Full`, `Quick`, `Skip`). Absent project default means `'full'`; absent thread override means inherit the project default. | Preserves existing behavior for all existing projects and threads with zero migration. | defaulted |
| D2 | Store per-project verification defaults in hub `settings.json` under `project_verification` (object mapping exact project path to `'quick'` or `'skip'`; `'full'` removes the key). | Matches how `templates[].scope` and `lessons[].project` key projects by exact path in `settings.json`, keeping defaults compact and backward-compatible. | defaulted |
| D3 | Propagate the thread's effective verification level to `lead`, `sub-lead`, and `verifier` sessions via hub `role_layers` and expose it in thread views / `session list`. | Agents need the effective level in their starting instructions and when starting sub-leads or verifiers without guessing. | defaulted |
| D4 | Hold auto-merge for both Quick and Skip threads. Auto-merge stays strictly for Full verification; Quick and Skip PRs remain open for the user to test and merge manually. | Quick and Skip are meant for changes the user tests directly; keeping auto-merge off prevents untested work from merging unexpectedly. | user |
| D5 | Allow setting a thread's verification override on the New Thread screen and changing it on the thread page (when not archived/read-only and before verification starts on the current work). | Easy to pick at creation and lets the user adjust mid-thread if a change turns out trickier or simpler than expected. | user |
| D6 | Quick and Skip apply to all flows (planned builds, small fixes, after-done fixes, PR repairs), and both skip the repo's `Test picker and full run` whole-suite run. | Keeps fast-moving projects consistently fast across small fixes, follow-ups, and planned builds. | user |
| D7 | Update `CONTRIBUTING.md` to document that `Skip` verification transitions `PLAN.md` `status:` directly from `implementing` to `done` (bypassing `verifying`). | Keeps the documented state machine honest instead of writing an unused `verifying` stage. | user |
| D8 | Agreed the 8 mockups from `design-1` (`mockup-settings-phone.html`, `mockup-settings-desktop.html`, `mockup-new-thread-phone.html`, `mockup-new-thread-desktop.html`, `mockup-thread-quick-phone.html`, `mockup-thread-quick-desktop.html`, `mockup-thread-skip-phone.html`, `mockup-thread-skip-desktop.html`). | User approved all phone and desktop mockups for Settings, New Thread, and Thread page states. | user |

## Spec

### Mockups

| Path | Screen / state | Size |
|------|----------------|------|
| `docs/plans/verification-options/graphs/mockup-settings-phone.html` | Settings -> Threads: per-project verification defaults (phone) | 390 x 844 |
| `docs/plans/verification-options/graphs/mockup-settings-desktop.html` | Settings -> Threads: per-project verification defaults (desktop) | 1280 x 800 |
| `docs/plans/verification-options/graphs/mockup-new-thread-phone.html` | New Thread: verification selector with project default (phone) | 390 x 844 |
| `docs/plans/verification-options/graphs/mockup-new-thread-desktop.html` | New Thread: verification selector with project default (desktop) | 1280 x 800 |
| `docs/plans/verification-options/graphs/mockup-thread-quick-phone.html` | Thread page: Quick verification header control & done card (phone) | 390 x 844 |
| `docs/plans/verification-options/graphs/mockup-thread-quick-desktop.html` | Thread page: Quick verification header control & done card (desktop) | 1280 x 800 |
| `docs/plans/verification-options/graphs/mockup-thread-skip-phone.html` | Thread page: Skip verification header control & done card (phone) | 390 x 844 |
| `docs/plans/verification-options/graphs/mockup-thread-skip-desktop.html` | Thread page: Skip verification header control & done card (desktop) | 1280 x 800 |

### 1. Verification levels, settings storage, and thread state

1.1 **Canonical values and resolution (`viewer/app/settings.js`):**
- Export `VERIFICATION_LEVELS = ['full', 'quick', 'skip']`.
- Export `projectVerificationFor(settings, project)`: returns `settings?.project_verification?.[project]` if it is `'quick'` or `'skip'`, otherwise `'full'`.
- Export `effectiveVerification(thread, settings)`: if `thread?.verification` is in `VERIFICATION_LEVELS`, return `thread.verification`; otherwise return `projectVerificationFor(settings, thread?.project)`.
- Add `project_verification: {}` to default settings in `viewer/app/settings.js`. During canonicalization/load, keep only own entries whose key is a non-empty string and whose value is `'quick'` or `'skip'`; drop `'full'` and invalid values so `settings.json` stays compact and backward-compatible.
- Include `project_verification` in `settings.describe(hub)` (`GET /settings`).

1.2 **Settings API (`viewer/app/routes.js`):**
- In `PUT /settings/preferences`: accept optional `project_verification`.
  - Validate that it is a plain object (not `null`, not an array), every key is a non-empty string, and every value is in `VERIFICATION_LEVELS`; return `400` with a plain error message otherwise.
  - Normalize by storing only keys whose value is `'quick'` or `'skip'` (setting a project to `'full'` removes its key from `project_verification`).
  - Include `project_verification` in the `200` response body.
- In `GET /new-thread`: include `project_verification: settings.project_verification || {}` in the JSON response alongside `machines`, `machine`, `default_folder`, `saved`, `found`, and `previous`.

1.3 **Thread record and creation (`viewer/app/threads.js`, `viewer/app/routes.js`):**
- Add `verification: null` to `emptyThread` (`null` means inherit the project's default; `'full' | 'quick' | 'skip'` means an explicit per-thread override).
- In `POST /threads` / `hub.createThread`: accept optional `verification`.
  - `undefined`, `null`, or `''` stores `null`.
  - `'full'`, `'quick'`, or `'skip'` stores that value.
  - Any other value returns `400` (`invalid verification level`).
  - Applies to both normal threads and saved stubs.

1.4 **Updating a thread's verification override (`viewer/app/routes.js`, `viewer/app/threads.js`):**
- Add `PUT /threads/:id/verification` accepting `{ verification }`:
  - `null` or `''` clears the override (inherits project default); `'full'`, `'quick'`, `'skip'` sets the override; anything else returns `400`.
  - Returns `404` if the thread does not exist.
  - Returns `422` if `special(thread)`, `thread.archived`, or `thread.handed_off`.
  - Returns `422` (`can't change verification while a build or verification is running`) if any session in `thread.sessions` with `role === 'sub-lead'` or `role === 'verifier'` has `live === true`.
  - Updates `thread.verification`, bumps `thread.updated_at`, saves the thread.
  - If the thread has a live `lead` session and the effective verification level changed, enqueue a hidden system notice to that lead: `[wc:from app] Verification level changed to <effective> (<"override" | "project default">).`
  - Returns `200` `{ verification: thread.verification, project_verification: projectDefault, effective_verification: effective, verification_locked: false }`.

1.5 **Thread chat view (`viewer/app/hub.js`, `viewer/app/chat.js`):**
- On `GET /threads/:id/chat`, attach to the returned `thread` object:
  - `verification`: `thread.verification || null`
  - `project_verification`: `projectVerificationFor(settings, thread.project)`
  - `effective_verification`: `effectiveVerification(thread, settings)`
  - `verification_locked`: `Boolean(special(thread) || thread.archived || thread.handed_off || (thread.sessions || []).some(s => s.live && (s.role === 'sub-lead' || s.role === 'verifier')))`

1.6 **Handoff export/import (`viewer/app/handoff.js`, `viewer/app/handoff-ops.js`):**
- Export: include `verification: thread.verification || null` inside `file.thread` in `buildHandoffFile`.
- Import: when creating a new thread or advancing an existing thread from a handoff file, restore `thread.verification` if `file.thread.verification` is in `VERIFICATION_LEVELS`, otherwise set `null` (backward-compatible with existing handoff files).

### 2. Propagation to agent sessions and `wc.js session list`

2.1 **`wc.js session list` (`viewer/app/sessions.js`, `viewer/app/wc.js`):**
- In `sessions.sessionRequest` (`action === 'list'`), include `verification: effectiveVerification(thread, settings)` in the returned object: `{ sessions, review_families, verification }`.
- Ensure `wc.js` preserves the top-level `verification` field when compacting `session list` output.

2.2 **Starting instructions (`viewer/app/sessions.js`, `viewer/app/settings.js`):**
- Pass `verification: effectiveVerification(thread, settings)` into `settingsStore.roleLayers(...)` when starting a `lead`, `sub-lead`, or `verifier` on a non-special thread.
- In `settings.roleLayers`:
  - When `verification` is `'quick'` or `'skip'` and `role` is `'lead'` or `'sub-lead'`, append: `Verification level for this thread: <quick|skip>. Follow the <Quick|Skip> verification rules in your role instructions.`
  - When `verification` is `'quick'` and `role` is `'verifier'`, append: `Verification level for this thread: quick. Follow the Quick verification rules in your role instructions.`
  - When `verification` is `'full'` (or absent), append nothing so existing prompts are byte-for-byte unchanged.

### 3. Auto-merge and `done` card safeguards

3.1 **Auto-merge gate (`viewer/app/auto-merge.js`):**
- In `afterCheck(hub, threadId, checkCardId)`: at Gate 1 (silent return, no attempt recorded, no `needs` card), return early if `effectiveVerification(thread, settings) !== 'full'`.
- Combined with `done.verified` being omitted on `quick` and `skip` threads and no `check` card being posted, `quick` and `skip` PRs never auto-merge and always stay open for the user to test and merge.

### 4. UI: Settings, New Thread, and Thread page

All UI changes follow the 8 agreed mockups under `docs/plans/verification-options/graphs/` at both phone (390 x 844) and desktop (1280 x 800) viewports.

4.1 **Settings -> Threads (`viewer/pages/settings.js`, `viewer/pages/settings.css`):**
- Inside the `#threads` category (`thread-view` block), add a **Project verification defaults** section.
- Render one row per project in `data.projects`, showing the project name/path and a 3-way control (`Full`, `Quick`, `Skip`) initialized from `data.project_verification[project] || 'full'`.
- Changing any project's selection sends `PUT /settings/preferences` with the updated `project_verification` map and shows inline saved/error feedback matching other Settings controls.
- When `data.projects` is empty, show a muted note (`"Projects appear here once you start a thread in them."`).

4.2 **New Thread (`viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/new.js`):**
- Add a **Verification** selector to the New Thread form with 4 options:
  - `Project default (<Full|Quick|Skip>)` (value `""`, default)
  - `Full` (value `"full"`)
  - `Quick` (value `"quick"`)
  - `Skip` (value `"skip"`)
- Populate the `Project default (...)` label from `project_verification[selectedProject] || 'full'` returned by `GET /new-thread`, updating it whenever the selected project changes.
- On Start (`POST /threads`) and Save for later (`POST /threads` with `stub: true`), include `verification` when a non-empty override is selected (omit or `null` for project default).

4.3 **Thread page (`viewer/pages/thread.js`, `viewer/pages/thread.css`):**
- In `#head` (for non-special threads), render a compact verification control showing the current level (`Full`, `Quick`, or `Skip`) and whether it is inherited (`Project default (Quick)`) or overridden.
- Changing it sends `PUT /threads/:id/verification` and updates the header state immediately (showing an inline error if the server rejects it). When `thread.verification_locked` is true, disable the control with an explanatory `title` (`"Locked while building or verifying"` or archived/handed-off reason).
- In `renderCard` (`case 'done'`): when `card.verified !== true` and the thread's `effective_verification` is `'quick'` or `'skip'` (or `card.note` indicates quick/skipped verification), display a compact badge in `.approval-head` (`Quick check` for `quick`, `Verification skipped` for `skip`) matching the agreed mockups.

### 5. Protocol rules and repo law

5.1 **`protocol/app/lead.md`:**
- Add a **Verification levels (`full`, `quick`, `skip`)** section (and cross-reference it in steps 1, 7, 8, 9, 10, and Making the pull request mergeable):
  - Read the thread's effective level from starting instructions, `wc.js session list` (`verification`), and any `[wc:from app] Verification level changed...` notice. Missing means `full`.
  - **`full`**: existing rules unchanged.
  - **`quick`**:
    - Applies to planned builds, small fixes, after-done fixes, and PR repairs.
    - Skip any repo `Test picker and full run` whole-suite run.
    - Small fixes, after-done fixes, and PR repairs: start **one** verifier with no provider flag (single verifier, no cross-family requirement), briefed for Quick verification; allow at most **1** fix attempt on failure before asking the user (push as is or drop; or repair budget `needs` card).
    - Planned builds: start the sub-lead as usual (hub injects the level); after its `result`, commit `status: done`, push, open PR, wait for PR readiness, and post `done` **omitting `verified`** and with a `note` saying Quick verification passed and the PR is ready for the user to test and merge.
    - Step 10 (`Check it yourself`): **skip** (do not start a steps-only verifier or post a `check` card).
  - **`skip`**:
    - Applies to planned builds, small fixes, after-done fixes, and PR repairs.
    - Skip starting any verifier and skip any repo `Test picker and full run` whole-suite run.
    - Small fixes, after-done fixes, and PR repairs: commit the fix (for a small fix, post `progress` `stage: build`, `done: 1`, `total: 1`), push, open/update PR, wait for PR readiness, and post `done` **omitting `verified`** and with a `note` saying verification was skipped and the PR is ready for the user to test and merge.
    - Planned builds: after the sub-lead sends `result` (`task: build`, `outcome: done`, no `verifying` stage), commit `status: done` directly from `implementing`, push, open PR, wait for PR readiness, and post `done` **omitting `verified`** and with a `note` saying verification was skipped and the PR is ready for the user to test and merge.
    - Step 10 (`Check it yourself`): **skip**.

5.2 **`protocol/app/sub-lead.md`:**
- In `## Finishing and verifying`, check the thread's verification level from starting instructions / `wc.js session list` (`verification`; absent means `full`):
  - **`full`**: unchanged.
  - **`quick`**: after tasks finish and task checks pass, write `COMPLETION.md`, set `status: verifying` in `PLAN.md`, commit both, and start **one** top-tier verifier with **no provider flag** (even when `review_families` is `both` or multiple providers built). Do **not** run the repo `Test picker and full run` command. Brief the verifier with `Quick verification`, `PLAN.md`, `COMPLETION.md`, `Accepted Risks`, and `Check Once Built` (plus `Deferred` in lighter plan modes). On `FAIL`, allow at most **1** fix attempt before escalating surviving non-rare gaps to the lead. On `PASS`, post `phase: clean` and send `result` (`task: build`, `outcome: done`, `report: COMPLETION.md`, `commit`).
  - **`skip`**: after tasks finish and task checks pass, write `COMPLETION.md` and commit it (leave `PLAN.md` at `status: implementing`, do **not** set `status: verifying`, do **not** start any verifier, do **not** run the repo full-run). Immediately send `result` (`task: build`, `outcome: done`, `report: COMPLETION.md`, `commit: <HEAD>`).

5.3 **`protocol/app/verifier.md`:**
- Add a `## Quick verification` section (before `## Steps only`):
  - Applies when starting instructions or the brief say `Quick verification` (and not `steps only`).
  - Focus on essentials: run the Spec/request build and targeted test commands, confirm the main requested behavior is implemented and works, and flag obvious broken wiring, missing core behavior, or repo-law violations.
  - Skip exhaustive regression/edge-case hunts, skip `Test picker and full run` picker expansion, and skip mockup pixel screenshots unless the request is purely visual.
  - Report using the standard `COMMIT:` / `VERDICT:` / `GAP:` format.

5.4 **`CONTRIBUTING.md` (repo law amendment, per D7):**
- Update lines 36–38 to document that the `PLAN.md` `status:` state machine is `planning -> ready-for-review -> approved -> implementing -> verifying -> done`, except when a thread's verification level is `skip`, which transitions directly from `implementing` to `done` (bypassing `verifying`).

### 6. Non-goals

- Do not alter default `full` verification behavior for existing projects or threads.
- Do not skip plan review or change plan modes (`thorough`, `two-part`, `proof-of-concept`).
- Do not add per-project auto-merge toggles or per-machine keys for `project_verification`.

### 7. Validation commands

Targeted unit and browser checks (the pusher's full run covers the whole repository suite per `AGENTS.md`):
- Hub settings, threads, auto-merge, handoff, and new verification options unit tests:
  ```bash
  node --test viewer/test/app-verification-options.test.js viewer/test/app-settings.test.js viewer/test/app-new-thread.test.js viewer/test/app-auto-merge.test.js viewer/test/app-handoff.test.js viewer/test/app-handoff-ops.test.js viewer/test/app-done-gate.test.js
  ```
- Browser UI specs (Chromium; and Firefox for specs listed in `viewer/test/firefox-specs.js`):
  ```bash
  npx --prefix viewer playwright test viewer/test/app-verification-options.spec.js viewer/test/app-settings.spec.js viewer/test/app-new-thread.spec.js viewer/test/app-threads.spec.js
  ```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-28

**Lanes:** *(pending)*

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

- 2026-11-28: IDEA.md confirmed (`thorough` mode). Checked `session leads`: only two unrelated unopened Windows-tools stubs; no overlaps. Started designer (`design-1`) alongside Q1.
- 2026-11-28: All Open Questions (Q1–Q5) settled, designer stopped, `session leads` rechecked (still no overlaps). Spec finalized and set `status: ready-for-review`.
