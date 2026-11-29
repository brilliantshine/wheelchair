---
slug: verification-options
status: verifying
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
| D3 | Propagate the thread's effective verification level to `lead` and `sub-lead` sessions via hub `role_layers` and expose it in thread views / `session list`; verifiers get `Quick verification` explicitly in their brief (matching `steps only`). | Agents need the effective level without guessing, and briefing verifiers explicitly prevents Settings edits from altering an in-flight Full verifier. | defaulted |
| D4 | Hold auto-merge for both Quick and Skip threads. Auto-merge stays strictly for Full verification; Quick and Skip PRs remain open for the user to test and merge manually. | Quick and Skip are meant for changes the user tests directly; keeping auto-merge off prevents untested work from merging unexpectedly. | user |
| D5 | Allow setting a thread's verification override on the New Thread screen and changing it on the thread page (when not archived/read-only and before verification starts on the current work). | Easy to pick at creation and lets the user adjust mid-thread if a change turns out trickier or simpler than expected. | user |
| D6 | Quick and Skip apply to all flows (planned builds, small fixes, after-done fixes, PR repairs, and fixing someone else's PR), and both skip the repo's `Test picker and full run` whole-suite run. | Keeps fast-moving projects consistently fast across small fixes, follow-ups, and planned builds. | user |
| D7 | Update `CONTRIBUTING.md` to document that `Skip` verification transitions `PLAN.md` `status:` directly from `implementing` to `done` (bypassing `verifying`). | Keeps the documented state machine honest instead of writing an unused `verifying` stage. | user |
| D8 | Agreed the 8 mockups from `design-1` (`mockup-settings-phone.html`, `mockup-settings-desktop.html`, `mockup-new-thread-phone.html`, `mockup-new-thread-desktop.html`, `mockup-thread-quick-phone.html`, `mockup-thread-quick-desktop.html`, `mockup-thread-skip-phone.html`, `mockup-thread-skip-desktop.html`). | User approved all phone and desktop mockups for Settings, New Thread, and Thread page states. | user |
| D9 | Persist optional `verification: 'quick' \| 'skip'` on each `done` card when posted, and render the done-card status panel from `card.verification` rather than the mutable thread setting. Use a single-project `PUT /settings/project-verification` endpoint to avoid lost concurrent edits. | Prevents later verification overrides from relabeling earlier `done` cards, prevents failed/fast-forwarded heads from showing `Quick-checked`, and eliminates whole-map write races in Settings. | review-round-1 |
| D10 | Lock `PUT /threads/:id/verification` only while verifying (`views.readStatus(thread) === 'verifying'` or a live `verifier`), archived, special, or handoff-frozen (not during `implementing`); keep the standard 2-attempt remediation budget in Quick; omit `verification` from handoff export when `null`. | Honors D5 during implementation, simplifies Quick remediation/restart by reusing existing rules, and keeps default handoff exports backward-compatible with older destinations. | review-round-2 |

## Spec

```mermaid
flowchart TD
  A["Project default in Settings (Full, Quick, or Skip)"] --> B["New Thread inherits default or sets override"]
  B --> C["Thread header shows level and allows changes before verification starts"]
  C --> D{"Effective verification level when work finishes"}
  D -- "Full" --> E["Full verification, repo full run, done with verified flag, Check it yourself, auto-merge eligible"]
  D -- "Quick" --> F["One essentials-only verifier, no full run, done marked Quick-checked, no Check it yourself, manual merge"]
  D -- "Skip" --> G["No verifier or full run, implementing goes straight to done marked Verification skipped, manual merge"]
```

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
  - Run the read, guard checks, mutation, and save inside `hub.withThread(id, ...)` so an active handoff cannot interleave with the write.
  - Returns `404` if the thread does not exist.
  - Returns `422` if `special(thread)`, `thread.archived`, or `handoff.frozen(hub, thread)` (covers both `handed_off` and any active/unfinished `handoff_op`).
  - Returns `422` (`can't change verification while verification is running`) if `await views.readStatus(thread) === 'verifying'` or any session in `thread.sessions` with `role === 'verifier'` has `live === true`. (Export `readStatus` from `viewer/app/views.js` with a guard `if (!thread.worktree || !thread.slug) return thread.last_status;` so it is lock-safe inside `hub.withThread` and safe for small-fix threads without a plan slug. Changing the override while a `sub-lead` is still in `implementing` is allowed per D5.)
  - Updates `thread.verification`, bumps `thread.updated_at`, saves the thread.
  - If the effective verification level changed, enqueue a hidden system notice `[wc:from app] Verification level changed to <effective> (<"override" | "project default">).` to any live `lead` session and any live `sub-lead` session in `thread.sessions`.
  - Returns `200` `{ verification: thread.verification, project_verification: projectDefault, effective_verification: effective, verification_locked: false }`.

1.5 **Thread chat view (`viewer/app/hub.js`, `viewer/app/chat.js`):**
- On `GET /threads/:id/chat`, attach to the returned `thread` object:
  - `verification`: `thread.verification || null`
  - `project_verification`: `projectVerificationFor(settings, thread.project)`
  - `effective_verification`: `effectiveVerification(thread, settings)`
  - `verification_locked`: `Boolean(special(thread) || thread.archived || handoff.frozen(hub, thread) || (await views.readStatus(thread)) === 'verifying' || (thread.sessions || []).some(s => s.live && s.role === 'verifier'))`

1.6 **Handoff export/import (`viewer/app/handoff.js`, `viewer/app/handoff-ops.js`):**
- Export (`buildHandoffFile`): include `verification: thread.verification` inside `file.thread` **only** when `thread.verification` is non-null (inheriting threads emit the exact existing key set so older destination apps still import them; threads with an explicit override require an updated destination).
- Validation (`handoff.js` `file.thread` check): allow optional `file.thread.verification` when absent, `null`, or in `VERIFICATION_LEVELS` (reject any other type/value).
- Import/advance (`handoff-ops.js`): copy `verification: file.thread.verification || null` into `op.carried` so it survives Retry, and apply `thread.verification = op.carried.verification || null` only inside `runLocked` when the create or advance succeeds (a cancelled or failed advance never mutates the existing thread).

### 2. Propagation to agent sessions and `wc.js session list`

2.1 **Authoritative source:**
- `wc.js session list` (`verification`) is the live authoritative level whenever an agent starts a verification decision (a sub-lead finishing implementation tasks, or a lead starting verification/push for a small fix, after-done fix, PR repair, or someone else's PR), superseding any older starting-instruction line or notice.
- For verifiers, the starter's brief is authoritative (`Quick verification` in the brief, matching `steps only`), never live Settings — so a Settings edit during a repair never turns a Full verifier into a Quick verifier.

2.2 **`wc.js session list` (`viewer/app/sessions.js`, `viewer/app/wc.js`):**
- In `sessions.sessionRequest` (`action === 'list'`), include `verification: effectiveVerification(thread, settings)` in the returned object: `{ sessions, review_families, verification }`.
- Ensure `wc.js` preserves the top-level `verification` field when compacting `session list` output.

2.3 **Starting instructions (`viewer/app/sessions.js`, `viewer/app/settings.js`):**
- Pass `verification: effectiveVerification(thread, settings)` into `settingsStore.roleLayers(...)` when starting a `lead` or `sub-lead` on a non-special thread (do **not** inject into `verifier`).
- In `settings.roleLayers`:
  - When `verification` is `'quick'` or `'skip'` and `role` is `'lead'` or `'sub-lead'`, append: `Verification level for this thread: <quick|skip>. Follow the <Quick|Skip> verification rules in your role instructions.`
  - When `verification` is `'full'` (or absent), append nothing so existing prompts are unchanged.

### 3. `done` card `verification` field and auto-merge safeguards

3.1 **`done` card `verification` field (`viewer/app/card.js`, `viewer/app/cards.js`, `protocol/app/cards-lead.md`):**
- Allow an optional `verification` field on `done` cards: `'quick' | 'skip'` (rejected by `card.js` CLI validation and by `cards.js` hub validation with its standard `422` status for any other value).
  - `'quick'` is set only when Quick verification passed for the exact `done` head (omitted if a Quick check failed and was pushed as-is, or if PR readiness fast-forwarded to unverified commits).
  - `'skip'` is set whenever verification was skipped (including if PR readiness fast-forwarded during the wait, since no verification was run).
  - Omitted for Full verification.
- Reject (same `card.js` / `cards.js` `422` validation) a `done` card that sets both `verified: true` and `verification: 'quick'` or `verification: 'skip'`.
- `done.verification` is immutable once stored on the card, so later changes to the thread's verification override never relabel earlier `done` cards.

3.2 **Auto-merge gate (`viewer/app/auto-merge.js`):**
- In `afterCheck(hub, threadId, checkCardId)`: at Gate 1 (silent return, no attempt recorded, no `needs` card), return early if `currentDone(thread)?.verification` is `'quick'` or `'skip'`. (Do **not** check mutable `effectiveVerification(thread, settings)` here, so changing Settings after a Full check passed never blocks an already-verified Full PR.)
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
- Changing it sends `PUT /threads/:id/verification` and updates the header state immediately (showing an inline error if the server rejects it). When `thread.verification_locked` is true, disable the control with an explanatory `title` (`"Locked while verifying"`, `"Archived"`, or `"Handoff in progress"`).
- In `renderCard` (`case 'done'`): render the status panel inside `.done-body` strictly from `card.verification` (matching `mockup-thread-quick-*.html` and `mockup-thread-skip-*.html`):
  - When `card.verification === 'quick'`: `<div class="done-status"><strong>Quick-checked</strong><span>One verifier checked the build, tests and main request. No post-done agent check.</span></div>`
  - When `card.verification === 'skip'`: `<div class="done-status"><strong>Verification skipped</strong><span>No verification or post-done agent check was run.</span></div>`
  - When `card.verification` is absent: render no `.done-status` panel (standard `done` card; any failure/fast-forward note stays in `card.note`).

### 5. Protocol rules and repo law

5.1 **`protocol/app/lead.md`:**
- Add a **Verification levels (`full`, `quick`, `skip`)** section (and cross-reference it in steps 1, 7, 8, 9, 10, Making the pull request mergeable, Fixing someone else's pull request, and Restart):
  - Read the live level from `wc.js session list` (`verification`) right before starting verification/push for a small fix, after-done fix, PR repair, or someone else's PR; for a planned build, use the verification outcome reported in the sub-lead's `result` `summary` (`Quick verification passed` or `Verification skipped`). When a PR repair runs after an earlier push, the latest repair cycle that produced the pushed head governs `done` and Step 10. Starting instructions and `[wc:from app] Verification level changed...` notices keep the lead informed. Missing means `full`.
  - **`full`**: existing rules unchanged.
  - **`quick`**:
    - Applies to planned builds, small fixes, after-done fixes, PR repairs, and fixing someone else's PR.
    - Do not run any repo `Test picker and full run` whole-suite run.
    - Small fixes, after-done fixes, PR repairs, and fixing someone else's PR: start **one** verifier using the existing provider rule (`--not-provider <lead provider>` when `review_families` is `both`, else no flag), with `"Quick verification"` in its brief; keep the existing 2-attempt check/repair budget.
    - Exact-head rule for `done.verification: 'quick'` (applies uniformly to all flows): omit `verified`, and set `verification: 'quick'` **only** when all three hold: (a) lead holds a passing Quick result naming a commit (sub-lead's build `result` stating `Quick verification passed` — including lighter-mode "Defer them and finish" — with its `commit`, or a passing Quick verifier's `COMMIT:` line), (b) `git diff --name-only <that commit> <done head>` lists only `docs/plans/` or nothing, and (c) no surviving gap was pushed "as it is". Otherwise (pushed as-is after failure, or PR readiness fast-forwarded to unverified commits), omit `verification` and explain in `note`.
  - **`skip`**:
    - Applies to planned builds, small fixes, after-done fixes, PR repairs, and fixing someone else's PR.
    - Skip starting any verifier and do not run any repo `Test picker and full run` whole-suite run.
    - Small fixes, after-done fixes, PR repairs, and fixing someone else's PR: commit the fix (for a small fix, post `progress` `stage: build`, `done: 1`, `total: 1`), push, open/update PR, wait for PR readiness, and post `done` with `verification: 'skip'`, omitting `verified`, and with a `note` saying verification was skipped and the PR is ready for the user to test and merge (even if PR readiness fast-forwarded during the wait).
    - Planned builds: after the sub-lead sends `result` (`task: build`, `outcome: done`, summary naming `Verification skipped`, `commit: <HEAD>`), commit `status: done` directly from `implementing`, push, open PR, wait for PR readiness, and post `done` with `verification: 'skip'`, omitting `verified`, and with a `note` saying verification was skipped and the PR is ready for the user to test and merge.
  - **Step 10 (`Check it yourself`):** On the normal path, skip Step 10 whenever the work cycle ran as `quick` or `skip` (even if `done.verification` was omitted after a failed Quick push-as-is or fast-forward). On `[wc:context restart]`, decide Step 10 solely from the latest current `done` card's `verification` field: if `verification` is `'quick'` or `'skip'`, skip Step 10; if absent, run Step 10 as usual.
  - **Restart during PR readiness (before `done` is posted):** When a restarted lead resumes PR readiness (`Making the pull request mergeable` step 9) with no passing check result in its context, check `wc.js session list` (`verification`): if `'skip'`, post `done` with `verification: 'skip'` (omitting `verified`) and note that verification was skipped; otherwise omit both `verified` and `verification` as usual.

5.2 **`protocol/app/sub-lead.md`:**
- In `## Starting, and resuming after a restart` and `## Finishing and verifying`, read `verification` from `wc.js session list` right when implementation tasks finish (absent means `full`):
  - **`full`**: unchanged.
  - **`quick`**: after tasks finish and task checks pass, write `COMPLETION.md`, set `status: verifying` in `PLAN.md`, commit both, and start **one** top-tier verifier (never two: use `--not-provider <builder>` if `review_families` is `both` and one family built, else no provider flag). Do **not** run the repo `Test picker and full run` command. Brief the verifier with `"Quick verification"`, `PLAN.md`, `COMPLETION.md`, `Accepted Risks`, and `Check Once Built` (plus `Deferred` in lighter plan modes). Remediation, surviving-gap escalation (2 attempts), lighter-mode deferrals, and restart recovery work identically to Full (except still 1 Quick verifier and no full-run). On `PASS` (or lighter-mode "Defer them and finish"), post `phase: clean` and send `result` (`task: build`, `outcome: done`, `report: COMPLETION.md`, `commit: <HEAD>`, summary explicitly stating `Quick verification passed`).
  - **`skip`**: after tasks finish and task checks pass, write `COMPLETION.md` and commit it (leave `PLAN.md` at `status: implementing`, do **not** set `status: verifying`, do **not** start any verifier, do **not** run the repo full-run). Immediately send `result` (`task: build`, `outcome: done`, `report: COMPLETION.md`, `commit: <HEAD>`, summary explicitly stating `Verification skipped`).
  - **Restart while `status: verifying`:** Once `PLAN.md` is already at `status: verifying`, a restarted sub-lead never switches to `skip` (even if a project default was later changed to `skip`); it finishes verification as `quick` if `session list` is `quick`, otherwise `full`.

5.3 **`protocol/app/verifier.md`:**
- Add a `## Quick verification` section (before `## Steps only`):
  - Applies when the brief says `Quick verification` (and not `steps only`), and explicitly overrides the conflicting parts of `## How to check` (exhaustive edge-case/regression checks, `Test picker and full run` picker expansion, and mockup pixel screenshots unless the request is purely visual).
  - Focus on essentials: run the Spec/request build and targeted test commands, confirm the main requested behavior is implemented and works, and flag obvious broken wiring, missing core behavior, or repo-law violations.
  - Report using the standard `COMMIT:` / `VERDICT:` / `GAP:` format.

5.4 **Repo law amendments (`protocol/app/repo-law.md`, `CONTRIBUTING.md`, `AGENTS.md`, per D6 and D7):**
- `protocol/app/repo-law.md`: clarify under the `Test picker and full run` paragraph that the pre-push full-run coverage rule applies to `full` verification threads (`quick` and `skip` threads do not run the pre-push full run), phrased as the rule's scope rather than a waiver so it does not conflict with `"There are no waivers."`.
- `CONTRIBUTING.md:36-38`: document that `PLAN.md` `status:` transitions `planning -> ready-for-review -> approved -> implementing -> verifying -> done`, except when a thread's verification level is `skip`, which transitions directly from `implementing` to `done` (bypassing `verifying`).
- `CONTRIBUTING.md:73-78` and `AGENTS.md:80-88`: document that the pre-push full-run requirement applies to `full` verification threads (`quick` and `skip` threads do not run it).

### 6. Non-goals

- Do not alter default `full` verification behavior for existing projects or threads.
- Do not skip plan review or change plan modes (`thorough`, `two-part`, `proof-of-concept`).
- Do not add per-project auto-merge toggles or per-machine keys for `project_verification`.

### 7. Validation commands

Targeted unit and browser checks (the pusher's full run covers the whole repository suite per `AGENTS.md`):
- Hub settings, threads, auto-merge, handoff, protocol rules, and new verification options unit tests (including `roleLayers` / `composeRolePrompt` rendered output for `quick`/`skip` and stage-to-stage handoff checks for `Quick verification` and `implementing -> done`):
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
| Rare path: a failed Quick check is pushed as-is (omitting `done.verification`), the user then changes the thread from Quick to Full, and the lead crashes/restarts before Step 10, causing restart recovery to run Step 10 for that head. | Requires three independent events together (failed Quick push-as-is + level switch to Full + lead crash before Step 10); worst outcome is a harmless Check it yourself card. | review-round-2 |
| Rare path: on a remote machine thread, the user changes the thread's verification override during the brief window after remote `PLAN.md` enters `verifying` and before the verifier session starts (while cached `last_status` has not refreshed yet). | Requires a remote thread plus a narrow timing window before verifier launch; verifiers follow their explicit brief, so verification correctness is unaffected. | review-round-4 |
| Rare path: a project default in Settings is changed while an inheriting planned build is already in `verifying`, AND the sub-lead crashes and restarts during `verifying`, resuming with the updated project default (`quick` vs `full`). | Requires both a concurrent Settings change and a sub-lead crash during `verifying`; `skip` is still forbidden once at `status: verifying`. | review-round-4 |
| Rare path: the user changes a thread's verification level between Skip and Full during PR readiness AND the lead crashes and restarts before posting `done`. | Requires changing the verification level mid-PR-readiness and a simultaneous lead crash before `done` is posted. | review-round-5 |
| Rare path: an override is changed on an in-flight thread whose lead or sub-lead started before wheelchair itself was upgraded. | One-time upgrade transition; `CONTRIBUTING.md:67` already documents that role instruction changes apply to sessions started after the edit. | review-round-5 |
| Rare path: on someone else's PR in Skip mode, the author merges the PR at the pushed head while the lead is crashed/down before posting `done`. | Requires target-PR Skip mode plus an author merge coinciding with a lead crash. | review-round-5 |
| Rare path: a user switches a thread's verification override from Quick to Skip during the brief window after the sub-lead reads `session list` and before it commits `status: verifying`. | Requires a concurrent override inside a narrow window while `COMPLETION.md` is being written; Spec 1.4/D10 intentionally leaves `implementing` unlocked until `verifying` begins. | verification-1 |
| Rare path: a Thorough sub-lead crashes and restarts during `status: verifying` after the previous verifier has already stopped, momentarily reopening the override if `status: implementing` is re-committed while the user concurrently changes it. | Requires a sub-lead crash during `verifying` coinciding with a stopped verifier and a concurrent user override; existing `sub-lead.md` recovery + our rule forbidding `skip` once at `verifying` already govern this path. | verification-2 |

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

**Lanes:** intent: `claude / claude-opus-5-5`; mechanics: `gpt / gpt-6.2-sol`; cross-family: yes.

**Changed since Round 1:** Per-project settings endpoint, handoff freeze/validator, `build_verification` latching, immutable `done.verification` + mockup alignment, Quick provider/continuation/restart rules, repo-law amendments, Playwright command.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Locking while `sub-lead` is live prevents changing verification during `implementing`, breaking D5 | upheld | Locked only while `thread.last_status === 'verifying'` or a `verifier` is live; notified live `sub-lead` on change (Spec 1.4, 1.5, D10). |
| intent | minor | Auto-merge Gate 1 checking mutable `effectiveVerification` is redundant and can block a Full-verified PR if Settings changes | upheld | Removed `effectiveVerification` check from `auto-merge.js`; gate solely on immutable `currentDone(thread)?.verification` (Spec 3.2). |
| intent | minor | Failed Quick check pushed as-is shows no `.done-status` panel | declined | Agreed mockups (D8) define only `Quick-checked` and `Verification skipped`; failed push-as-is uses `card.note` and omits `verified`, matching Full. |
| mechanics | blocking | `handoff.frozen(thread)` takes `(hub, thread)` and needs thread lock | upheld | Updated Spec 1.4 & 1.5 to call `handoff.frozen(hub, thread)` inside `hub.withThreadLock(id, ...)`. |
| mechanics | major | `build_verification` clear timing breaks PR readiness / `done` / Step 10 | upheld | Removed `build_verification`; sub-lead reads `session list` when tasks finish and reports outcome in `result` `summary` (Spec 2.1, 5.2). |
| mechanics | major | Restart recovery for Step 10 if failed Quick push-as-is switches to Full before restart | accepted-risk | Rare path per `realism.md` (requires failed push-as-is + switch to Full + lead crash); recorded in Accepted Risks. |
| mechanics | major | Verifier prompt from live settings can override starter's latched Full level | upheld | Removed `verifier` from `roleLayers` verification injection; `verifier.md` triggers Quick solely from `"Quick verification"` in its brief (Spec 2.1, 2.3, 5.3). |
| mechanics | major | Planned Quick continuation after 1 remediation attempt undefined | upheld | Cut custom 1-attempt limit; Quick reuses existing 2-attempt remediation and surviving-gap flow unchanged (Spec 5.1, 5.2, D10). |
| mechanics | major | `REMEDIATION-N.md` restart recovery for 1-attempt Quick budget | upheld | Resolved by cutting the custom 1-attempt limit and reusing existing `sub-lead.md` remediation recovery (Spec 5.2). |
| mechanics | major | Exact-head rule only written for planned builds and sub-lead `result` didn't state passing Quick verdict | upheld | Required `Quick verification passed` / `Verification skipped` in sub-lead `result` `summary` and applied exact-head rule uniformly to all flows (Spec 5.1, 5.2). |
| mechanics | major | Auto-merge readiness loop could outlive a user change to Quick/Skip | declined | Auto-merge only runs for an already Full-verified `done` card (`verified: true`, no `done.verification: 'quick'\|'skip'`); later Settings edits should not cancel an already-verified merge (aligned with Intent #2). |
| mechanics | major | Waiving whole-suite runs across other opted-in projects conflicts with `repo-law.md` | upheld | Added `protocol/app/repo-law.md` amendment in Spec 5.4 waiving pre-push full-runs for `quick`/`skip`. |
| mechanics | major | Handoff export writing `verification: null` breaks older destination apps | upheld | Export `file.thread.verification` only when non-null (Spec 1.6, D10). |
| mechanics | minor | `done` card validation status code (`400` vs `422`) | upheld | Aligned Spec 3.1 with `cards.js`'s standard `422` status for invalid `done` fields. |
| mechanics | minor | Spec 7 omits rendered protocol output / stage-to-stage handoff check | upheld | Added `composeRolePrompt` / `roleLayers` and stage-handoff assertions to Spec 7. |

### Round 3 — 2026-11-28

**Lanes:** intent: `claude / claude-opus-5-5`; mechanics: `gpt / gpt-6.2-sol`; cross-family: yes.

**Changed since Round 2:** Narrowed lock to verifying/verifier, omitted null verification from handoff export, removed `build_verification` and verifier `roleLayers` injection, simplified Quick to standard 2-attempt remediation, added `repo-law.md` amendment, tightened `done.verification` and `auto-merge.js`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Outside restarts, Spec 5.1 didn't tie Step 10 strictly to `done.verification` | upheld | Tied Step 10 (normal and restart) solely to `done.verification` (Spec 5.1). |
| intent | minor | `repo-law.md` "waive" wording clashed with "There are no waivers." | upheld | Reworded Spec 5.4 as the rule's scope (`full` threads only) rather than a waiver. |
| intent | minor | "Fixing someone else's pull request" flow omitted from Spec 5.1 | upheld | Explicitly included "fixing someone else's PR" in Spec 5.1 (matching D6). |
| intent | minor | Lock used cached `thread.last_status` instead of `views.currentStatus` | upheld | Switched Spec 1.4 & 1.5 to `views.currentStatus(hub, thread)`. |
| mechanics | blocking | Spec 1.4 named `hub.withThreadLock` instead of existing `hub.withThread` | upheld | Fixed Spec 1.4 to use `hub.withThread(id, ...)`. |
| mechanics | major | Cached `last_status` can be stale during `verifying`/remediation or after completion | upheld | Switched Spec 1.4 & 1.5 to `views.currentStatus(hub, thread)`. |
| mechanics | major | Restarting sub-lead while `status: verifying` if project default changed to `skip` | upheld | Added 1-sentence rule in Spec 5.2: once at `status: verifying`, a restarted sub-lead never switches to `skip` (finishes as `quick` or `full`). |
| mechanics | major | Step 10 restart rule consulting live `session list` could suppress Step 10 for a Full `done` card | upheld | Tied Step 10 (normal and restart) solely to `done.verification` (Spec 5.1). |
| mechanics | major | Skip + PR readiness fast-forward conflict between Spec 3.1 and Spec 5.1 | upheld | Clarified in Spec 3.1 & 5.1 that `skip` keeps `verification: 'skip'` even after fast-forward (omitting applies only to `quick`). |
| mechanics | minor | `verifier.md` `## Quick verification` should explicitly override conflicting parts of `## How to check` | upheld | Stated explicit override in Spec 5.3 (matching `## Steps only`). |

### Round 4 — 2026-11-28

**Lanes:** intent: `claude / claude-opus-5-5`; mechanics: `gpt / gpt-6.2-sol`; cross-family: yes.

**Changed since Round 3:**
- Spec 1.4 & 1.5: Replaced `hub.withThreadLock` with `hub.withThread(id, ...)` and replaced cached `thread.last_status` with live `views.currentStatus(hub, thread)`.
- Spec 3.1 & 5.1: Clarified `skip` keeps `verification: 'skip'` after a PR fast-forward; tied Step 10 (normal and restart) solely to `done.verification`; explicitly included "fixing someone else's PR" in Spec 5.1.
- Spec 5.2: Added rule that once `PLAN.md` is at `status: verifying`, a restarted sub-lead never switches to `skip`.
- Spec 5.3: Stated explicitly that `## Quick verification` overrides conflicting parts of `## How to check`.
- Spec 5.4: Reworded `repo-law.md` full-run change as scope (`full` threads only) rather than a waiver.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Tying Step 10 solely to `done.verification` runs Step 10 on normal path after a failed Quick push-as-is or fast-forward | upheld | Normal path now skips Step 10 whenever the work cycle ran as `quick` or `skip`; restart still decides from `done.verification` (Spec 5.1). |
| mechanics | blocking | `currentStatus` inside `hub.withThread` deadlocks on re-entrant thread lock | upheld | Switched Spec 1.4 & 1.5 to pure read-only `views.readStatus(thread)`. |
| mechanics | blocking | `readStatus` fails when `thread.slug` is missing (small-fix threads) | upheld | Added `if (!thread.worktree \|\| !thread.slug) return thread.last_status;` guard to exported `views.readStatus` (Spec 1.4, 1.5). |
| mechanics | major | Remote worktree `readStatus` falls back to cached `last_status` during brief window before verifier starts | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks. |
| mechanics | major | Sub-lead crash/restart during `verifying` after concurrent Settings default change could switch between `quick` and `full` | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks (`skip` remains forbidden once at `verifying`). |
| mechanics | major | Lead restart during PR readiness (after Skip push, before `done`) had no recovery rule for `done.verification: 'skip'` | upheld | Added restart-during-readiness rule in Spec 5.1 checking `session list` (`skip` -> `done.verification: 'skip'`). |
| mechanics | minor | Quick PR fast-forward omitting `done.verification` triggered Step 10 on normal path | upheld | Fixed alongside Intent #1 (normal path skips Step 10 for `quick`/`skip` work cycles). |

### Round 5 — 2026-11-28

**Lanes:** intent: `claude / claude-opus-5-5`; mechanics: `gpt / gpt-6.2-sol`; cross-family: yes.

**Changed since Round 4:**
- Spec 1.4 & 1.5: Replaced `views.currentStatus(hub, thread)` with lock-safe, slug-guarded `views.readStatus(thread)` exported from `viewer/app/views.js`.
- Spec 5.1: Clarified Step 10 normal path skips whenever work cycle ran as `quick` or `skip` (restart decides from `done.verification`); added restart-during-PR-readiness recovery for `skip`.
- Accepted Risks: Added two rare paths (remote worktree `last_status` window before verifier launch; concurrent Settings default change + sub-lead crash during `verifying`).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Rare path: changing Full to Skip during PR readiness + lead restart before `done` could mark a Full build as Skip | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks. |
| mechanics | major | Changing Skip<->Full during PR readiness + lead restart before `done` could drop Skip or mark Full as Skip | accepted-risk | Same rare path as Intent #1 per `realism.md`; recorded in Accepted Risks. |
| mechanics | major | PR readiness repair after a changed verification level could leave which level controls `done` and Step 10 unclear | downgraded | Downgraded to minor (Spec 5.1 already says PR repairs read live level from `session list`); added 1-sentence clarification that the latest repair cycle governs `done` and Step 10. |
| mechanics | major | Override on an in-flight thread whose lead/sub-lead started before upgrade keeps old instructions | accepted-risk | Rare path (one-time upgrade transition, already governed by `CONTRIBUTING.md:67`); recorded in Accepted Risks. |
| mechanics | minor | Target-PR flow merged at pushed Skip head while lead is down | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks. |
| mechanics | minor | Planned Quick pass posts `phase: clean` labeled `Verified` during PR readiness before `done` card appears | declined | Transient progress label during PR readiness; Quick did run a passing verifier and the durable `done` card shows `Quick-checked`. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Hub backend core: verification levels, settings storage & API, thread state & update route, chat view, session list & roleLayers prompt propagation + unit tests (Spec 1.1–1.5, 2.1–2.3) | `viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/app/threads.js`, `viewer/app/views.js`, `viewer/app/hub.js`, `viewer/app/chat.js`, `viewer/app/sessions.js`, `viewer/app/wc.js`, `viewer/test/app-verification-options.test.js`, `viewer/test/app-settings.test.js`, `viewer/test/app-new-thread.test.js` | standard (`gpt / gpt-6.1-terra`) | `wc-5859c9000e82-worker` | `node --test viewer/test/app-verification-options.test.js viewer/test/app-settings.test.js viewer/test/app-new-thread.test.js` | done |
| T2 | Done card `verification` field, auto-merge Gate 1 safeguard, and handoff export/import/validation + unit tests (Spec 1.6, 3.1 code, 3.2) | `viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/auto-merge.js`, `viewer/app/handoff.js`, `viewer/app/handoff-ops.js`, `viewer/test/app-done-gate.test.js`, `viewer/test/app-auto-merge.test.js`, `viewer/test/app-handoff.test.js`, `viewer/test/app-handoff-ops.test.js` | standard (`gpt / gpt-6.1-terra`) | `wc-5859c9000e82-worker-2` | `node --test viewer/test/app-done-gate.test.js viewer/test/app-auto-merge.test.js viewer/test/app-handoff.test.js viewer/test/app-handoff-ops.test.js` | done |
| T3 | Protocol rules (`lead.md`, `sub-lead.md`, `verifier.md`, `cards-lead.md`, `repo-law.md`), repo law (`CONTRIBUTING.md`, `AGENTS.md`), and protocol-rules tests (Spec 3.1 docs, 5.1–5.4) | `protocol/app/lead.md`, `protocol/app/sub-lead.md`, `protocol/app/verifier.md`, `protocol/app/cards-lead.md`, `protocol/app/repo-law.md`, `CONTRIBUTING.md`, `AGENTS.md`, `viewer/test/protocol-rules.test.js` | standard (`gpt / gpt-6.1-terra`) | `wc-5859c9000e82-worker-3` | `node --test viewer/test/protocol-rules.test.js` | done |
| T4 | UI for Settings, New Thread, and Thread page matching all 8 mockups (390x844 & 1280x800) + Playwright browser tests & screenshots (Spec 4.1–4.3) | `viewer/pages/settings.js`, `viewer/pages/settings.css`, `viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/new.js`, `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/test/app-verification-options.spec.js`, `viewer/test/app-settings.spec.js`, `viewer/test/app-new-thread.spec.js`, `viewer/test/app-threads.spec.js` | standard (`claude / claude-sonnet-5-5`) | `wc-5859c9000e82-worker-4` | `npm --prefix viewer run test:browser -- test/app-verification-options.spec.js test/app-settings.spec.js test/app-new-thread.spec.js test/app-threads.spec.js` | done |

## Log

- 2026-11-28: IDEA.md confirmed (`thorough` mode). Checked `session leads`: only two unrelated unopened Windows-tools stubs; no overlaps. Started designer (`design-1`) alongside Q1.
- 2026-11-28: All Open Questions (Q1–Q5) settled, designer stopped, `session leads` rechecked (still no overlaps). Spec finalized and set `status: ready-for-review`.
- 2026-11-28: Round 1 triaged (14 upheld, 1 declined). All fixes folded into Spec; started Round 2.
- 2026-11-28: Round 2 triaged (12 upheld, 1 rare-path accepted-risk, 2 declined). Simplified Spec by cutting `build_verification` and custom 1-attempt Quick limit; started Round 3.
- 2026-11-28: Round 3 triaged (10 upheld; 3-round review budget reached). All fixes folded into Spec; posted budget `needs` card for user to Keep going or Talk about it.
- 2026-11-28: User chose to keep the full spec and re-check. Round 4 triaged (5 upheld, 2 rare-path accepted-risk). Round 5 clean (0 blocking/major upheld; 1 major downgraded to minor and clarified, 4 rare-path accepted-risk, 1 minor declined). Added Spec Mermaid diagram, passed Ready check (`session list` ok, `codex/preflight.sh` fresh 32h), set `status: approved`, and posted approval card.
- 2026-11-28 — T2 accepted (band: scout): Implemented `done.verification` validation, auto-merge Gate 1 safeguard, and handoff export/import/validation (71/71 tests passed; choices: none).
- 2026-11-28 — T3 accepted (band: scout): Updated protocol rules (`lead.md`, `sub-lead.md`, `verifier.md`, `cards-lead.md`, `repo-law.md`), `CONTRIBUTING.md`, `AGENTS.md`, and `protocol-rules.test.js` (50/50 tests passed; choices: none).
- 2026-11-28 — Choice: T1, `viewer/app/routes.js`: Use the existing app-source queue and deliver helpers for hidden notices, saving all queued notices with the thread before delivery.
- 2026-11-28 — Choice: T1, `viewer/test/app-verification-options.test.js`: Load the private `composeRolePrompt` through a test-only module wrapper because `machine/service.js` is outside T1's ownership boundary.
- 2026-11-28 — T1 accepted (band: scout): Implemented verification settings, thread override API, lock checks, notices, chat view, session list, and prompt layers (49/49 tests passed).
- 2026-11-28 — Choice: T4, `viewer/pages/settings.js`: Used the mockup heading `"Verification defaults"` below existing Threads rows, naming each project by its folder with full path beneath it, and persisted per-project `"Saved"`/error state in `verificationSaves`.
- 2026-11-28 — Choice: T4, `viewer/pages/thread.js`: Rendered an inherited level as `"Verification: Quick (default)"` and an override as `"Verification: Quick"` in a native `<select>` placed before `Agents` (with optimistic update, `verifySeq` poll guard, locked title precedence `archived` -> `frozen` -> `Locked while verifying`, and `field-sizing: content` with explicit `option` colors), placing `.done-status` after the note and before `"What you can do now"`.
- 2026-11-28 — Choice: T4, `viewer/pages/new.js`: Added hint copy matching the mockups with link to Settings and preserved the chosen override when switching projects.
- 2026-11-28 — Choice: T4, `viewer/test/app-verification-options.spec.js`: Made screenshot capture opt-in via `WC_SCREENSHOTS` and used a fake `gh` on `PATH` for the done card's pull request gate.
- 2026-11-28 — T4 accepted (band: bigger-scout): Built Settings, New Thread, and Thread page UI matching all 8 mockups (427 passed, 4 opt-in screenshot skips; 8 mockup comparison `image` cards posted). Added `app-verification-options.spec.js` to `viewer/test/firefox-specs.js`.
- 2026-11-28 — Choice: R1, `viewer/app/chat.js`: Excluded app notices from queues with missing sessions as well, consistent with excluding app notices from the count.
- 2026-11-28 — R1 accepted (band: scout): Excluded hidden `source: 'app'` notices from `chat.queued` and added regression test (35/35 tests passed).
- 2026-11-28 — Choice: R2, `viewer/pages/thread.css`: Kept the phone thread details metadata line (`.meta`) on a single swipeable line (`white-space: nowrap; overflow-x: auto; scrollbar-width: none`) and reduced phone header row gap from 6px to 4px to preserve mockup spot-comment clearance above the composer.
- 2026-11-28 — Choice: R2, `viewer/pages/thread.js`: Dropped `/chat` polls returning while `verifySaving` is true so optimistic verification state is never overwritten mid-save.
- 2026-11-28 — Choice: R2, `viewer/pages/settings.js`: Placed Verification defaults directly after Tool steps, with Merge settings and Default project folder in a following box under the Threads heading.
- 2026-11-28 — R2 accepted (band: scout): Fixed pending-save poll race, `app-spot-comment.spec.js` far-corner regression, and Settings placement (76/76 passed, 4 opt-in screenshot skips).
- 2026-11-28 — Verification Pass 2 passed on `50a31748`: `verifier-5` (`claude / claude-opus-5-5`) PASS; `verifier-6` (`gpt / gpt-6.2-sol`) 1 rare path recorded in Accepted Risks (`verification-2`), 3 mockup findings about preserved existing app controls outside scope, and 2 transient load timeouts passing in `verifier-5`, `full-run.sh`, and isolated reruns; `full-run.sh` passed (`viewer-browser` exit 0; 3 pre-existing suite failures confirmed identical on `main` `117ff9e8`).
