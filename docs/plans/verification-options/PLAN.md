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
| D9 | Persist optional `verification: 'quick' \| 'skip'` on each `done` card when posted, and render the done-card status panel from `card.verification` rather than the mutable thread setting. Use a single-project `PUT /settings/project-verification` endpoint to avoid lost concurrent edits. | Prevents later verification overrides from relabeling earlier `done` cards, prevents failed/fast-forwarded heads from showing `Quick-checked`, and eliminates whole-map write races in Settings. | review-round-1 |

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
- Add `PUT /settings/project-verification` accepting `{ project, verification }`:
  - `project` must be a non-empty string; `verification` must be in `VERIFICATION_LEVELS` (`400` otherwise).
  - Mutates only `settings.project_verification[project]` under the settings write lock: sets `'quick'` or `'skip'`, or deletes the key when `'full'`.
  - Returns `200` `{ project, verification, project_verification: settings.project_verification }`.
  - Using a per-project endpoint prevents concurrent Settings tabs from overwriting another project's default.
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
  - Returns `422` if `special(thread)`, `thread.archived`, or `handoff.frozen(thread)` (covers both `handed_off` and any active/unfinished `handoff_op` import/advance).
  - Returns `422` (`can't change verification while a build or verification is running`) if any session in `thread.sessions` with `role === 'sub-lead'` or `role === 'verifier'` has `live === true`.
  - Updates `thread.verification`, bumps `thread.updated_at`, saves the thread.
  - If the thread has a live `lead` session and the effective verification level changed, enqueue a hidden system notice to that lead: `[wc:from app] Verification level changed to <effective> (<"override" | "project default">).`
  - Returns `200` `{ verification: thread.verification, project_verification: projectDefault, effective_verification: effective, verification_locked: false }`.

1.5 **Thread chat view (`viewer/app/hub.js`, `viewer/app/chat.js`):**
- On `GET /threads/:id/chat`, attach to the returned `thread` object:
  - `verification`: `thread.verification || null`
  - `project_verification`: `projectVerificationFor(settings, thread.project)`
  - `effective_verification`: `effectiveVerification(thread, settings)`
  - `verification_locked`: `Boolean(special(thread) || thread.archived || handoff.frozen(thread) || (thread.sessions || []).some(s => s.live && (s.role === 'sub-lead' || s.role === 'verifier')))`

1.6 **Handoff export/import (`viewer/app/handoff.js`, `viewer/app/handoff-ops.js`):**
- Export (`buildHandoffFile`): include `verification: thread.verification || null` inside `file.thread`.
- Validation (`handoff.js` `validateHandoffFile` / `file.thread` check): allow optional `file.thread.verification` when absent, `null`, or in `VERIFICATION_LEVELS` (reject any other type/value).
- Import/advance (`handoff-ops.js`): copy `verification: file.thread.verification || null` into `op.carried` so it survives Retry, and apply `thread.verification = op.carried.verification || null` only inside `runLocked` when the create or advance succeeds (a cancelled or failed advance never mutates the existing thread).

### 2. Propagation to agent sessions, latching, and `wc.js session list`

2.1 **Authoritative source and work-cycle latching:**
- `wc.js session list` (`verification`) is always the live authoritative level for starting a new work cycle, superseding any older starting-instruction line or notice.
- **Planned builds:** When the hub starts a `sub-lead` for a thread (when `thread.build_verification` is not yet set for the current build, or on a fresh build), the hub snapshots `thread.build_verification = effectiveVerification(thread, settings)` onto the thread (cleared when the lead commits `done` or when no build is active) and passes `thread.build_verification` into the sub-lead's and its verifiers' `role_layers`. This prevents a concurrent project-default edit in Settings from changing verification mid-build, and ensures a replacement sub-lead on restart uses the exact same level. After the sub-lead finishes, the lead uses the sub-lead's `result` and `build_verification` for that build's `done` card and Step 10; any thread override made after the sub-lead stops applies to later after-done fixes, never to the already-built commit.
- **Small fixes, after-done fixes, PR repairs:** The lead checks `wc.js session list` (`verification`) right before starting verification/push for that fix and latches that value through posting that fix's `done` card.

2.2 **`wc.js session list` (`viewer/app/sessions.js`, `viewer/app/wc.js`):**
- In `sessions.sessionRequest` (`action === 'list'`), include `verification: effectiveVerification(thread, settings)` (and `build_verification: thread.build_verification || null`) in the returned object: `{ sessions, review_families, verification, build_verification }`.
- Ensure `wc.js` preserves the top-level `verification` and `build_verification` fields when compacting `session list` output.

2.3 **Starting instructions (`viewer/app/sessions.js`, `viewer/app/settings.js`):**
- Pass `verification` into `settingsStore.roleLayers(...)` when starting a `lead` (`effectiveVerification(thread, settings)`), `sub-lead` (`thread.build_verification || effectiveVerification(thread, settings)`), or `verifier` (`thread.build_verification || effectiveVerification(thread, settings)`) on a non-special thread.
- In `settings.roleLayers`:
  - When `verification` is `'quick'` or `'skip'` and `role` is `'lead'` or `'sub-lead'`, append: `Verification level for this thread: <quick|skip>. Follow the <Quick|Skip> verification rules in your role instructions.`
  - When `verification` is `'quick'` and `role` is `'verifier'`, append: `Verification level for this thread: quick. Follow the Quick verification rules in your role instructions.`
  - When `verification` is `'full'` (or absent), append nothing so existing prompts are unchanged.

### 3. `done` card `verification` field and auto-merge safeguards

3.1 **`done` card `verification` field (`viewer/app/card.js`, `viewer/app/cards.js`, `protocol/app/cards-lead.md`):**
- Allow an optional `verification` field on `done` cards: `'quick' | 'skip'` (rejected with `400` for any other value; omitted for Full verification or when a check failed and was pushed at the user's request, or when PR readiness fast-forwarded to unverified commits).
- Reject (`400`) a `done` card that sets both `verified: true` and `verification: 'quick'` or `verification: 'skip'`.
- `done.verification` is immutable once stored on the card, so later changes to the thread's verification override never relabel earlier `done` cards.

3.2 **Auto-merge gate (`viewer/app/auto-merge.js`):**
- In `afterCheck(hub, threadId, checkCardId)`: at Gate 1 (silent return, no attempt recorded, no `needs` card), return early if `effectiveVerification(thread, settings) !== 'full'` or if `currentDone(thread)?.verification` is `'quick'` or `'skip'`.
- Combined with `done.verified` being omitted on `quick` and `skip` threads and no `check` card being posted, `quick` and `skip` PRs never auto-merge and always stay open for the user to test and merge.

### 4. UI: Settings, New Thread, and Thread page

All UI changes follow the 8 agreed mockups under `docs/plans/verification-options/graphs/` at both phone (390 x 844) and desktop (1280 x 800) viewports.

4.1 **Settings -> Threads (`viewer/pages/settings.js`, `viewer/pages/settings.css`):**
- Inside the `#threads` category (`thread-view` block), add a **Project verification defaults** section with a short legend explaining Full, Quick, and Skip (matching `mockup-settings-*.html`).
- Render one row per project in `data.projects`, showing the project name/path and a 3-way segmented control (`Full`, `Quick`, `Skip`) initialized from `data.project_verification[project] || 'full'`.
- Clicking a segment sends `PUT /settings/project-verification` with `{ project, verification }` and updates only that project's state with inline saved/error feedback.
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
- In `#head` (for non-special threads), render a compact verification control (`Verification: Full / Quick / Skip`, showing when inherited vs overridden, styled in amber when Quick or Skip per `mockup-thread-quick-*.html` and `mockup-thread-skip-*.html`).
- Changing it sends `PUT /threads/:id/verification` and updates the header state immediately (showing an inline error if the server rejects it). When `thread.verification_locked` is true, disable the control with an explanatory `title` (`"Locked while building or verifying"`, `"Archived"`, or `"Handoff in progress"`).
- In `renderCard` (`case 'done'`): render the status panel inside `.done-body` strictly from `card.verification` (matching `mockup-thread-quick-*.html` and `mockup-thread-skip-*.html`):
  - When `card.verification === 'quick'`: `<div class="done-status"><strong>Quick-checked</strong><span>One verifier checked the build, tests and main request. No post-done agent check.</span></div>`
  - When `card.verification === 'skip'`: `<div class="done-status"><strong>Verification skipped</strong><span>No verification or post-done agent check was run.</span></div>`
  - When `card.verification` is absent: render no `.done-status` panel (standard `done` card; any failure/fast-forward note stays in `card.note`).

### 5. Protocol rules and repo law

5.1 **`protocol/app/lead.md`:**
- Add a **Verification levels (`full`, `quick`, `skip`)** section (and cross-reference it in steps 1, 7, 8, 9, 10, Making the pull request mergeable, and Restart):
  - Read the live level from `wc.js session list` (`verification`, or `build_verification` for an active/just-finished planned build); starting instructions and `[wc:from app] Verification level changed...` notices keep the lead aware, while `session list` is authoritative before starting any work cycle. Missing means `full`.
  - **`full`**: existing rules unchanged.
  - **`quick`**:
    - Applies to planned builds, small fixes, after-done fixes, and PR repairs.
    - Skip any repo `Test picker and full run` whole-suite run.
    - Small fixes, after-done fixes, and PR repairs: start **one** verifier using the existing provider rule (`--not-provider <lead provider>` when `review_families` is `both`, else no flag), briefed for Quick verification; allow at most **1** fix attempt on failure before asking the user (push as is or drop; or repair budget `needs` card).
    - Planned builds: when the sub-lead reports a gap surviving its 1 Quick fix attempt, handle it through the same surviving-gap `question` card flow as Full (including lighter plan mode defer/fix choices). After the sub-lead's `result` (`outcome: done`), commit `status: done`, push, open PR, wait for PR readiness, and post `done` **omitting `verified`**. Set `verification: 'quick'` on `done` **only** when all three exact-head conditions hold: (a) lead holds a passing Quick check result naming a commit, (b) `git diff --name-only <that commit> <done head>` lists only `docs/plans/` or nothing, and (c) no surviving gap was pushed "as it is". Otherwise (pushed as is after failure, or PR readiness fast-forwarded to unverified commits), omit `verification` and explain in `note`.
    - Step 10 (`Check it yourself`): **skip** in `quick` mode (do not start a steps-only verifier or post a `check` card).
  - **`skip`**:
    - Applies to planned builds, small fixes, after-done fixes, and PR repairs.
    - Skip starting any verifier and skip any repo `Test picker and full run` whole-suite run.
    - Small fixes, after-done fixes, and PR repairs: commit the fix (for a small fix, post `progress` `stage: build`, `done: 1`, `total: 1`), push, open/update PR, wait for PR readiness, and post `done` with `verification: 'skip'`, omitting `verified`, and with a `note` saying verification was skipped and the PR is ready for the user to test and merge.
    - Planned builds: after the sub-lead sends `result` (`task: build`, `outcome: done`, no `verifying` stage), commit `status: done` directly from `implementing`, push, open PR, wait for PR readiness, and post `done` with `verification: 'skip'`, omitting `verified`, and with a `note` saying verification was skipped and the PR is ready for the user to test and merge.
    - Step 10 (`Check it yourself`): **skip**.
  - **Restart (Step 10):** On `[wc:context restart]`, do **not** run Step 10 (`Check it yourself`) if the latest current `done` card has `verification: 'quick'` or `verification: 'skip'`, or if `session list` shows `verification` is `quick` or `skip` for that completed head.

5.2 **`protocol/app/sub-lead.md`:**
- In `## Starting, and resuming after a restart` and `## Finishing and verifying`, read `verification` from starting instructions / `wc.js session list` (`build_verification || verification`; absent means `full`):
  - **`full`**: unchanged.
  - **`quick`**: after tasks finish and task checks pass, write `COMPLETION.md`, set `status: verifying` in `PLAN.md`, commit both, and start **one** top-tier verifier (never two: use `--not-provider <builder>` if `review_families` is `both` and one family built, else no provider flag). Do **not** run the repo `Test picker and full run` command. Brief the verifier with `Quick verification`, `PLAN.md`, `COMPLETION.md`, `Accepted Risks`, and `Check Once Built` (plus `Deferred` in lighter plan modes). On `FAIL`, allow at most **1** remediation attempt (`REMEDIATION-1.md`) before sending the surviving-gap `message` to the lead (same escalation/lighter-mode protocol as Full's 2-attempt limit). On restart while `status: verifying`, read `verification` from starting instructions / `session list` and check existing `REMEDIATION-N.md` files to determine whether the 1 Quick fix attempt was already used (never reset to `implementing` or run `full-run`). On `PASS`, post `phase: clean` and send `result` (`task: build`, `outcome: done`, `report: COMPLETION.md`, `commit`).
  - **`skip`**: after tasks finish and task checks pass, write `COMPLETION.md` and commit it (leave `PLAN.md` at `status: implementing`, do **not** set `status: verifying`, do **not** start any verifier, do **not** run the repo full-run). Immediately send `result` (`task: build`, `outcome: done`, `report: COMPLETION.md`, `commit: <HEAD>`). On restart, never enter `verifying` or start verifiers.

5.3 **`protocol/app/verifier.md`:**
- Add a `## Quick verification` section (before `## Steps only`):
  - Applies when starting instructions or the brief say `Quick verification` (and not `steps only`).
  - Focus on essentials: run the Spec/request build and targeted test commands, confirm the main requested behavior is implemented and works, and flag obvious broken wiring, missing core behavior, or repo-law violations.
  - Skip exhaustive regression/edge-case hunts, skip `Test picker and full run` picker expansion, and skip mockup pixel screenshots unless the request is purely visual.
  - Report using the standard `COMMIT:` / `VERDICT:` / `GAP:` format.

5.4 **Repo law amendments (`CONTRIBUTING.md`, `AGENTS.md`, per D6 and D7):**
- `CONTRIBUTING.md:36-38`: document that `PLAN.md` `status:` transitions `planning -> ready-for-review -> approved -> implementing -> verifying -> done`, except when a thread's verification level is `skip`, which transitions directly from `implementing` to `done` (bypassing `verifying`).
- `CONTRIBUTING.md:73-78` and `AGENTS.md:80-88`: document that threads running with `quick` or `skip` verification waive the pre-push full-run requirement.

### 6. Non-goals

- Do not alter default `full` verification behavior for existing projects or threads.
- Do not skip plan review or change plan modes (`thorough`, `two-part`, `proof-of-concept`).
- Do not add per-project auto-merge toggles or per-machine keys for `project_verification`.

### 7. Validation commands

Targeted unit and browser checks (the pusher's full run covers the whole repository suite per `AGENTS.md`):
- Hub settings, threads, auto-merge, handoff, protocol rules, and new verification options unit tests (including `roleLayers` / prompt composition for `quick`/`skip` and `implementing -> done` handoff checks):
  ```bash
  node --test viewer/test/app-verification-options.test.js viewer/test/app-settings.test.js viewer/test/app-new-thread.test.js viewer/test/app-auto-merge.test.js viewer/test/app-handoff.test.js viewer/test/app-handoff-ops.test.js viewer/test/app-done-gate.test.js viewer/test/protocol-rules.test.js
  ```
- Browser UI specs (run via the `viewer` package script so `viewer/playwright.config.js` loads Chromium and Firefox projects):
  ```bash
  npm --prefix viewer run test:browser -- test/app-verification-options.spec.js test/app-settings.spec.js test/app-new-thread.spec.js test/app-threads.spec.js
  ```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-28

**Lanes:** intent: `claude / claude-opus-5-5`; mechanics: `gpt / gpt-6.2-sol`; cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `done` card badge derived from mutable thread `effective_verification` breaks IDEA constraint if user changes level later | upheld | Added immutable `done.verification` (`'quick' \| 'skip'`) in Spec 3.1; UI renders strictly from `card.verification` (Spec 4.3). |
| intent | minor | Dropping Step 10 (`Check it yourself`) completely instead of posting `not-tried` steps | declined | User chose Quick/Skip to avoid post-done steps and extra turns; `done.can_do` already tells them what to try. |
| intent | minor | Quick's "no provider flag" on small fixes / after-done fixes / PR repairs drops cross-family single verifier | upheld | Kept `--not-provider <lead>` for single-verifier Quick flows when `review_families` is `both` (Spec 5.1, 5.2). |
| mechanics | blocking | Browser validation command ran from repo root without `viewer/playwright.config.js` | upheld | Switched Spec 7 to `npm --prefix viewer run test:browser -- ...`. |
| mechanics | major | Session-based lock leaves policy mutable across project-default edits and between sub-lead stop and `done` | upheld | Added `build_verification` snapshot for planned builds, `session list` authority rule, and work-cycle latching (Spec 2.1, 2.2). |
| mechanics | major | `done` card badge derived from mutable thread setting / free-text note | upheld | Fixed via immutable `done.verification` (Spec 3.1, 4.3). |
| mechanics | major | Quick pass may not cover final `done` head after "push as is" or PR fast-forward | upheld | Added exact-head evidence rule for `done.verification: 'quick'`, omitting it on failed push or unverified fast-forward (Spec 5.1). |
| mechanics | major | Restart recovery can trigger Step 10 for Quick/Skip or lose Quick sub-lead retry budget | upheld | Added explicit lead Step 10 restart skip and sub-lead `REMEDIATION-N.md` budget recovery rules (Spec 5.1, 5.2). |
| mechanics | major | Planned Quick failure has no defined continuation after 1 remediation attempt | upheld | Defined sub-lead escalation after 1 attempt through the standard lead surviving-gap `question` card flow, including lighter modes (Spec 5.1, 5.2). |
| mechanics | major | Handoff strict `file.thread` validator and durable `handoff-ops.js` import op omitted | upheld | Specified validator allowance, `op.carried.verification`, and apply-only-on-success inside `runLocked` (Spec 1.6). |
| mechanics | major | Lock omits unfinished imports (`handoff_op` / handoff freeze guard) | upheld | Used `handoff.frozen(thread)` in `PUT /threads/:id/verification` and `verification_locked` (Spec 1.4, 1.5). |
| mechanics | major | Saving whole `project_verification` map loses concurrent edits across Settings tabs | upheld | Replaced with single-project `PUT /settings/project-verification` endpoint (Spec 1.2, 4.1). |
| mechanics | major | Waiving repo full-run in wheelchair needs named amendment to `CONTRIBUTING.md` and `AGENTS.md` | upheld | Added explicit Spec 5.4 amendments to `CONTRIBUTING.md:73-78` and `AGENTS.md:80-88`. |
| mechanics | minor | Validation list omits `viewer/test/protocol-rules.test.js` and rendered handoff check | upheld | Added `viewer/test/protocol-rules.test.js` and prompt/handoff unit coverage to Spec 7. |
| mechanics | minor | Quick mockup uses `.done-status` body panel (`Quick-checked`) vs Spec's header badge (`Quick check`) | upheld | Updated Spec 4.3 to match the agreed mockups verbatim (`.done-status` panel with exact `Quick-checked` / `Verification skipped` text). |

### Round 2 — 2026-11-28

**Lanes:** *(pending)*

**Changed since Round 1:**
- Spec 1.2 & 4.1: Replaced whole-map `project_verification` save with per-project `PUT /settings/project-verification`.
- Spec 1.4 & 1.5: Used `handoff.frozen(thread)` for write lock and `verification_locked`.
- Spec 1.6: Added `handoff.js` validator update, `op.carried.verification`, and apply-only-on-success in `runLocked`.
- Spec 2.1–2.3: Added `thread.build_verification` snapshot for planned builds, `session list` authority rule, and work-cycle latching.
- Spec 3.1–3.2 & 4.3: Added immutable `done.verification` (`'quick' | 'skip'`) with exact-head evidence rule and matched `.done-status` body panel wording/placement to the agreed mockups.
- Spec 5.1–5.2: Kept `--not-provider` on single-verifier Quick flows, defined planned Quick continuation after 1 remediation attempt (including lighter modes), and specified lead/sub-lead restart recovery.
- Spec 5.4: Added `CONTRIBUTING.md:73-78` and `AGENTS.md:80-88` full-run waiver amendments.
- Spec 7: Fixed Playwright command to `npm --prefix viewer run test:browser -- ...` and added `viewer/test/protocol-rules.test.js`.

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
- 2026-11-28: Round 1 triaged (14 upheld, 1 declined). All fixes folded into Spec; starting Round 2.
