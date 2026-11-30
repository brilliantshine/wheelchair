---
slug: multi-repo-projects
date: 2026-11-30
implemented-by: standard (gpt-6.1-terra: T1a, T1b, T2, T3, T4; claude-sonnet-5-5: T5)
verified-by:
  - round: 1
    lane: top (claude / claude-opus-5-5)
    checks: standard (gpt-6.1-terra, claude-sonnet-5-5)
  - round: 1
    lane: top (gpt / gpt-6.2-sol)
    checks: standard (gpt-6.1-terra, claude-sonnet-5-5)
  - round: 2
    lane: top (claude / claude-opus-5-5)
    checks: standard (gpt-6.1-terra, claude-sonnet-5-5)
  - round: 2
    lane: top (gpt / gpt-6.2-sol)
    checks: standard (gpt-6.1-terra, claude-sonnet-5-5)
  - round: 3
    lane: top (claude / claude-opus-5-5)
    checks: standard (gpt-6.1-terra, claude-sonnet-5-5)
  - round: 3
    lane: top (gpt / gpt-6.2-sol)
    checks: standard (gpt-6.1-terra, claude-sonnet-5-5)
  - round: 4
    lane: top (claude / claude-opus-5-5)
    checks: standard (gpt-6.1-terra, claude-sonnet-5-5)
  - round: 4
    lane: top (gpt / gpt-6.2-sol)
    checks: standard (gpt-6.1-terra, claude-sonnet-5-5)
  - round: 5
    lane: top (claude / claude-opus-5-5)
    checks: standard (gpt-6.1-terra, claude-sonnet-5-5)
  - round: 5
    lane: top (gpt / gpt-6.2-sol)
    checks: standard (gpt-6.1-terra, claude-sonnet-5-5)
---

# Completion Report — Native multi-repo projects

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Data shape `multi_repo_projects` in `settings.json`, synthetic key `"multi:<id>"`, `normalizeProjectPath`, `knownProjects` filtering historical `"multi:*"` and including active groups | this run | `viewer/app/multi-repo.js:1-37`, `viewer/app/settings.js:67,380,453-455,500-504,600-616`, `viewer/app/state.js:48` | `node --test viewer/test/app-settings.test.js` (32/32 pass) |
| §1 Machine validation (`validate-multi`: `.git`, unique `git-common-dir` realpath, GitHub `origin_slug`, unique slug, alias rules) and folder scan (`scan-folder`) | this run | `machine/lib/multi-repo.js:1-88`, `machine/lib/projects.js:739`, `machine/service.js:2478-2481` | `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js` (18/18 pass) |
| §1 Hub CRUD + scan routes (`/wheelchair/api/multi-repo-projects`, `/scan`), snapshots, `previous` folder filtering, Settings `projectLabel` & render signature | this run | `viewer/app/routes.js:120-149,194,323,376,450,703,724`, `viewer/pages/settings.js` | `node --test viewer/test/multi-repo-projects.test.js viewer/test/app-settings.test.js`, `npm --prefix viewer run test:browser -- app-multi-repo.spec.js app-settings.spec.js` |
| §1 Multi-repo thread creation & `thread.multi_repo` snapshot insulation | this run | `viewer/app/threads.js:27-80` | `node --test viewer/test/multi-repo-projects.test.js` |
| §2 Machine workspace layout (`<stateDir>/workspaces/<thread-id>/`, `-w<n>`, `-<sessionName>`), startup rollback & retry safety, adoption, restarts, worker replacement `created_worktree` transfer, live account switch, `WHEELCHAIR_PRIMARY_WORKTREE` | this run | `machine/service.js:658,750-806,925-975,1028-1042`, `viewer/app/sessions.js:270-332,405-410,449,502-507,720` | `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js` |
| §2 Git write boundary (`--repo <alias>`, single-repo refusal, multi-repo required, `worktree-remove` workspace-wide), file/image path boundary, `wc.js diff size` aggregate band & absolute-path scout loop | this run | `machine/service.js:448-449,1915-1955`, `viewer/app/wc.js:50-74,150-186` | `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js`, `node --test viewer/test/app-settings.test.js` |
| §2 Verifier cleanup (normal & fatal stop) and archive sweep & session retention | this run | `machine/service.js:1281-1286,1557-1563,1621-1668` | `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js` |
| §2 Primary-repo routing: plan discovery, `readStatus`, live/remote/archived document & diagram/mockup reads, hub & lead startup plan registration, `card.js` `WHEELCHAIR_PRIMARY_WORKTREE`, viewer URLs | this run | `viewer/app/views.js:40-41,66,105-131`, `viewer/app/documents.js:15-48`, `viewer/app/remote-plan.js:16`, `viewer/app/cards.js:155-175`, `viewer/app/card.js:325-328`, `viewer/app/hub.js:91-95`, `viewer/app/threads.js:297-368`, `machine/service.js:69-108`, `viewer/pages/thread.js`, `viewer/pages/diagram.js`, `viewer/pages/picture.js` | `node --test viewer/test/multi-repo-projects.test.js`, `npm --prefix viewer run test:browser -- app-multi-repo.spec.js` |
| §3 Multi-PR `done` card, composite `head`, `result.commits` delivery, parallel 20 s PR gate + `changed-repos` + in-queue deadline & identical-payload replay | this run | `viewer/app/card.js:156-202,381`, `viewer/app/cards.js:135-140,234-240,335`, `viewer/app/hub.js:234-285` | `node --test viewer/test/multi-repo-projects.test.js` |
| §3 Ordered auto-merge (per-thread queue, pre-queue `started` persistence, strict preflight, pre-merged handling, sequential merge with `auto_merge` & `latest.head` re-checks, error/`unknown` re-query, newly-merged-only branch delete, hub startup reconciliation without auto-resume) | this run | `viewer/app/auto-merge.js:13,40-194`, `viewer/app/hub.js:97` | `node --test viewer/test/multi-repo-projects.test.js` |
| §3 `donePr`/`donePrs` helpers, `pollMerged` lock re-check & `merged.prs`, `chat.js`, `project-lead-actions.js` `outsideUrls`, `peers.js`, multi-repo `createStub` & `pollWaiting`, `permit` 422 refusal & multi-repo branch-ownership check | this run | `viewer/app/handoff.js:111-125,156`, `viewer/app/threads.js:434-440,578-620`, `viewer/app/chat.js:156-160`, `viewer/app/project-lead-actions.js:18-59`, `viewer/app/peers.js:59-64`, `viewer/app/cards.js:20-59,226` | `node --test viewer/test/multi-repo-projects.test.js viewer/test/app-permit.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-merged.test.js viewer/test/project-lead.test.js` (130/130 pass) |
| §4 Multi-repo Project Lead sparse clones, `refresh` reconciliation, deleted-group refusal & `stop_pending` durability | this run | `machine/lib/project-lead.js:78-106`, `machine/service.js:660,888,925,949,991,2559`, `viewer/app/project-lead.js`, `viewer/app/project-lead-actions.js:18-25`, `viewer/app/routes.js:139` | `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js`, `node --test viewer/test/multi-repo-projects.test.js viewer/test/project-lead.test.js` |
| §4 Primary-only project tools & keys, `threadWorktree` detection, skipped-secondary-repo notices, generated filtered Claude `--mcp-config`, stdio `cwd` wrappers (Claude, Codex, Agy), `wc.js tool` routing, Settings tab primary-only view | this run | `machine/service.js:829-833,885,1058-1185,2706-2750`, `connectors/claude/machine.js:75-86`, `connectors/codex/machine.js:49-92,166`, `connectors/agy/machine.js:105`, `viewer/pages/project-tools.js` | `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js machine/test/name-guard.test.js machine/test/project-mcp-agy.test.js machine/test/project-tools-state.test.js` (34/34 pass) |
| §4 Single-repo-only refusals: Try 422, Handoff 422, Windows bridge 422 & `Runs on Windows` skip; Assistant & Peers multi-repo support | this run | `machine/lib/try.js:109`, `machine/service.js:2591,2709,1129,1181`, `machine/lib/win.js:118,126,134,142,150`, `viewer/app/routes.js:866,914`, `viewer/app/handoff.js:159`, `viewer/app/assistant-actions.js:36-42`, `viewer/app/peers.js:59-64` | `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js`, `node --test viewer/test/multi-repo-projects.test.js` |
| §5 UI across Projects, New thread, Threads, Thread, Settings, Project tools, Diagram, Picture (plus Agents & Assistant popup name display) matching all 3 agreed mockups | this run | `viewer/pages/{projects.html,projects.js,new.js,threads.js,thread.js,settings.js,project-tools.js,diagram.js,picture.js,assistant-popup.js,app.css}`, `viewer/app/agents.js:134` | `npm --prefix viewer run test:browser -- app-multi-repo.spec.js browser.spec.js app-settings.spec.js`, 3 mockup-compared screenshots |
| §6 Multi-PR `pr-wait.py` and canonical `protocol/app/` updates (single-source placement in `cards.md` vs `cards-lead.md`, all role docs) | this run | `viewer/app/pr-wait.py`, `protocol/app/{cards,cards-lead,lead,sub-lead,worker,reviewer,verifier,mapper,designer,project-lead,repo-law}.md` | `node --test viewer/test/pr-wait.test.js viewer/test/protocol-rules.test.js` (64/64 pass) |

## Deviations from plan

- Added `docs/plans/multi-repo-projects/artifacts/multi-repo-flow.json` layout coordinates (`595e63ea`) because the committed plan graph had stacked `0,0` coordinates failing `browser.spec.js`'s arrow-crossing guard.
- Also updated `viewer/app/agents.js:134` and `viewer/pages/assistant-popup.js:314` so raw `"multi:<id>"` never leaks on the Agents page or popup lesson cards.
- Extended `machine/service.js` `POST /v1/plan-files` (`44d48419`) to accept validated `artifacts/*.json|html` and `graphs/*.json|html` reads with `origin/wc/<thread_id>` fallback so remote archived multi-repo diagrams and mockups work through the existing machine route.

## Routers

- `viewer/AGENTS.md`: added `app/multi-repo.js` helper module row and noted in the `pages/` row that `projects.html`/`projects.js` load `new.js` for the shared multi-repo project create/edit sheet.
- `machine/AGENTS.md`: added `lib/multi-repo.js` helper module row for multi-repo validation, discovery, workspace helpers, and changed-repo inspection.

## Validation evidence

- T1a + T1b (`bash machine/test/run.sh machine/test/multi-repo-workspace.test.js machine/test/name-guard.test.js machine/test/project-mcp-agy.test.js machine/test/project-tools-state.test.js`): **34/34 passed** (exit 0).
- T2 (`node --test viewer/test/pr-wait.test.js viewer/test/protocol-rules.test.js`): **64/64 passed** (exit 0).
- T3 + T4 (`node --test viewer/test/multi-repo-projects.test.js viewer/test/app-permit.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-merged.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js`): **130/130 passed** (exit 0).
- T5 (`npm --prefix viewer run test:browser -- app-multi-repo.spec.js browser.spec.js app-settings.spec.js`): 348 passed before `multi-repo-flow.json` fix; after fixing `multi-repo-flow.json`, `browser.spec.js -g "no drawn arrow"` passed **2/2** (Chromium + Firefox, exit 0).

### Full pre-push run (`bash test-support/full-run.sh /tmp/wc-full-run-8dde1d84ec1a-2`)

```text
commit b5476755e17ade9516b9fe42c814b2e5e016f875
suite viewer-browser exit 0 seconds 625
suite viewer-node exit 0 seconds 151
suite machine exit 0 seconds 189
suite test-support exit 0 seconds 41
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 22
suite install exit 0 seconds 53
suite sudo-helper exit 0 seconds 9
```

## Known gaps / residual risks

- Accepted Risks recorded in `PLAN.md` (10 rare-path items from review rounds 2–15) remain as accepted.
- Single-repo Try, Handoff, `permit`, and Windows bridge remain single-repo-only by design (Decisions #11, #13, #14; Spec §7).

## Remediation rounds

### Remediation 1 (after Verification Attempt 1 on `4b4a7fa5`)

Attempt 1 verifiers: `claude / claude-opus-5-5` reported `PASS`; `gpt / gpt-6.2-sol` reported `FAIL` with 12 gaps (3 recorded in `PLAN.md` Accepted Risks under `verification-1`; 9 fixed across R1 and R2).

- **R1 (`gpt / gpt-6.1-terra`, `09648dee`, `band: scout`):**
  1. `viewer/app/auto-merge.js`: verify remote head branch ref still points to `entry.head` before deleting branch on multi-PR merge.
  2. `viewer/app/threads.js`: clear `worktree: null` on inherited `multi_repo.repos` entries in `createStub` so unopened stubs do not inherit parent's checkout/plan.
  3. `machine/service.js` + `viewer/app/wc.js`: pass `WHEELCHAIR_REPOS` in `launchEnv` and scope `wc.js diff size` to member repos (skipping unrelated sibling git repos).
  4. `viewer/app/wc.js`: accept `--repo <alias>` with leading `-` and `--repo=<alias>` in `gitRequest` and `diffSize`.
  5. `viewer/app/pr-wait.py`: bound each `gh pr view` lookup with a per-call timeout (`WC_PR_WAIT_CALL_TIMEOUT` overrideable) so a stalled lookup cannot starve later PRs.
  6. `protocol/app/lead.md`: distinguish single-repo vs multi-repo in Step 10 ("Check it yourself") `COMMITS:` and restart revision instructions.
  7. `viewer/app/threads.js` + `viewer/app/chat.js`: persist and expose `pr_states` (scoped to `done.head`) on partial manual merges in `pollMerged`.
  - Validated: `node --test viewer/test/multi-repo-projects.test.js viewer/test/pr-wait.test.js viewer/test/protocol-rules.test.js viewer/test/app-settings.test.js` (134/134 pass), `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js` (18/18 pass).
- **R2 (`claude / claude-sonnet-5-5`, `927c12b5`, `band: scout`):**
  7 (UI). `viewer/pages/thread.js`: read `thread.pr_states` alongside `merged` cards and auto-merge records so manually merged PRs show `Merged` and the next shows `Ready`.
  8. `viewer/pages/new.js` (+ `viewer/pages/app.css` cleanup): removed duplicate `×` removal button from Create/Edit multi-repo sheet rows (matching `mockup-create-multi-repo-modal.html`).
  9. `viewer/test/firefox-specs.js`: added `'app-multi-repo.spec.js'` per `CONTRIBUTING.md:95`.
  - Validated: `npm --prefix viewer run test:browser -- app-multi-repo.spec.js` (22/22 pass across Chromium and Firefox).

### Remediation 2 (after Verification Attempt 2 on `a8f10157`)

Attempt 2 verifiers (`claude / claude-opus-5-5` and `gpt / gpt-6.2-sol`) confirmed all Remediation 1 fixes (Gaps 1–6, 8, 9) and surfaced 3 remaining gaps (plus 2 items recorded in `PLAN.md` Accepted Risks under `verification-2`):

- **R3 (`gpt / gpt-6.1-terra`, `1d574ef8`, `band: scout`):**
  - `viewer/app/wc.js`: fixed `--repo` parsing (`takeRepo`) so flag-named aliases (`--repo`, `--tricky`) are consumed as values without being re-parsed as flags while duplicate `--repo` flags remain rejected.
  - Validated: `node --test viewer/test/app-settings.test.js` (33/33 pass).
- **R4 (`claude / claude-sonnet-5-5`, `66478b66`, `band: scout`):**
  - `viewer/test/app-multi-repo.spec.js`: set `pr_states_head = done.head` in the manual-merge test so the hub exposes `pr_states`.
  - `viewer/pages/thread.js`: render `CLOSED` PRs as `N · Closed` / `"Closed on GitHub"` and include `pr_states` in card/chat redraw signatures.
  - Validated: `npm --prefix viewer run test:browser -- app-multi-repo.spec.js` (24/24 pass across Chromium and Firefox).

### Remediation 3 (after Verification Attempt 3 on `073f1e10`)

Attempt 3 verifiers: `claude / claude-opus-5-5` reported `PASS` (364/364 browser + all node/machine/protocol suites); `gpt / gpt-6.2-sol` reported 3 new actionable gaps (plus 3 items recorded in `PLAN.md` Accepted Risks under `verification-3`):

- **R5 (`gpt / gpt-6.1-terra`, `e049eff7`, `band: scout`):**
  - `viewer/app/sessions.js`: skip `adoptLeadReceipt` for `thread.project_lead` and omit `default_branch` from project-lead start payloads so multi-repo project-lead restarts pass `machine/service.js` validation.
  - `viewer/app/cards.js`: match multi-repo `origin_slug` + branch across all machines in `permitConflict` while keeping local `path` matching same-machine.
  - `viewer/app/wc.js`: skip `-m`/`--message` values in `takeRepo` so literal `--repo` commit messages are preserved.
  - `protocol/app/verifier.md`: specify `git -C <primary> rev-parse HEAD` for the first `COMMIT:` line on multi-repo threads.
  - Validated: `node --test viewer/test/multi-repo-projects.test.js viewer/test/app-permit.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js viewer/test/protocol-rules.test.js` (160/160 pass).

### Remediation 4 (after full-run failure on `0d7fef48`)

- Full run (`bash test-support/full-run.sh`) on `0d7fef48` passed 7/8 suites (`viewer-browser`, `machine`, `test-support`, `sensitivity`, `codex`, `install`, `sudo-helper`) and failed 1 test in `viewer-node`: `viewer/test/app-done-gate.test.js:49` expected `/invalid or missing field: head/` when `done` omits `head` on a single-repo card.
- Fixed `viewer/app/card.js:230` to return `'invalid or missing field: pr_url'` / `'invalid or missing field: head'` when `card.prs === undefined`, keeping `'provide either pr_url and head or prs'` when `prs` is combined with `pr_url`/`head`.
- Validated: `node --test viewer/test/app-done-gate.test.js viewer/test/multi-repo-projects.test.js viewer/test/app-settings.test.js`.
