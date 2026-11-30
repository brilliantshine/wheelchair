---
slug: wheelchair-guide
date: 2026-11-30
implemented-by: "standard (gpt-6.1-terra; T1 attempt 3 and T6 at effort xhigh), light (gpt-6-luna) for T7; sub-lead claude-opus-5-5"
verified-by:
  - round: 1
    lane: verifier gemini-4-neon (Antigravity)
    checks: standard gpt-6.1-terra / light gpt-6-luna
---

# Completion Report — A quick-answer guide to wheelchair

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

All rows are `this run`; the plan has no Prior Work.

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 New directory `docs/guide/` | this run | `docs/guide/` (17 files) | Validation 1–3 below |
| S1 Index `docs/guide/README.md`: intro paragraph, topics as headings, one linked line per question | this run | `docs/guide/README.md:1-3` intro; topic headings from `docs/guide/README.md:5` | index check below (every answer listed, nothing else) |
| S1 One page per topic (15 starting topics) | this run | threads `docs/guide/threads.md:1`; plan modes `docs/guide/plan-modes.md:1`; review and verification `docs/guide/review-and-verification.md:1`; cards `docs/guide/cards.md:1`; agents, providers, accounts, models `docs/guide/agents-and-models.md:1`; projects, tools and keys `docs/guide/projects-and-tools.md:1`; multi-repo `docs/guide/multi-repo.md:1`; stubs `docs/guide/stubs.md:1`; pull requests, checks, auto-merge `docs/guide/pull-requests.md:1`; handoffs `docs/guide/handoffs.md:1`; assistant and project lead `docs/guide/assistant-and-project-lead.md:1`; asides, diagrams, mockups `docs/guide/asides-diagrams-mockups.md:1`; sudo `docs/guide/sudo.md:1`; machines and Windows `docs/guide/machines.md:1`; settings and appearance `docs/guide/settings.md:1` | answer counts below |
| S1 `recipes.md` with the nine named goals | this run | `docs/guide/recipes.md:5`, `:11`, `:17`, `:23`, `:29`, `:35`, `:41`, `:47`, `:53` | Validation 1–3 |
| S1 Inline links only | this run | all `docs/guide/*.md` | link check below |
| S1 Each answer: `###` question, yes/no/partly or direct answer, `Source:` line with `path:line` | this run | every `###` section in the 16 answer pages | sources check below; reviewed per task (Log in PLAN.md) |
| S1 README "What a feature leaves behind" moved to threads page | this run | `docs/guide/threads.md:33` | Validation 6 |
| S1 README "Pictures" moved, with image path `../viewer.png` | this run | `docs/guide/asides-diagrams-mockups.md:23`, image at `:27` | link check (resolves `docs/viewer.png`) |
| S1 Handoff answer says multi-repo threads cannot be exported | this run | `docs/guide/handoffs.md:7` (Source cites `viewer/app/handoff.js:159`) | reading |
| S1 Moved README content: "Handing off a thread", "Finding your way", "Project MCP tools" | this run | `docs/guide/handoffs.md`; `docs/guide/threads.md:23`; `docs/guide/projects-and-tools.md:17` | Validation 6 |
| S2 Pointer in `lead.md` | this run | `protocol/app/lead.md:19` | Validation 5 |
| S2 Pointer in `assistant.md` | this run | `protocol/app/assistant.md:20` | Validation 5 |
| S2 Pointer in `project-lead.md`, with the settings caveat | this run | `protocol/app/project-lead.md:35` (next bullet, `:36`, is the Settings redirect) | Validation 5 |
| S3 README links to the guide near its top | this run | `README.md:22` | link resolves (`docs/guide/README.md` exists) |
| S3 README keeps setup and onboarding sections | this run | `README.md` headings: Using the app, First time, On macOS, On Windows, Windows bridge, Doing a piece of work, Install, The viewer, Layout, Dependencies | `grep -n '^#' README.md` |
| S3 Five how-to sections replaced by one sentence and a guide link | this run | `README.md:132`, `:136`, `:140`, `:144`, `:148` | Validation 6 |
| S3 One pull request per changed repository | this run | `README.md:11`, `README.md:105` | reading |
| S3 "You merge it" corrected; points to the pull requests page | this run | `README.md:124-126` | reading |
| S3 Root `AGENTS.md` `docs/` row mentions the guide | this run | `AGENTS.md:32` | reading |
| S4 `CONTRIBUTING.md` Editing conventions upkeep rule | this run | `CONTRIBUTING.md:43` | reading |
| S4 `CONTRIBUTING.md` Sources of truth lists `docs/guide/` | this run | `CONTRIBUTING.md:17` | reading |
| S4 No other edit to `lead.md` | this run | `git diff 68226670..HEAD -- protocol/app/lead.md` shows only the `:19` paragraph | diff |
| Non-goals: no app page, no staleness check, no guide for other roles, no code docs | this run | no files outside `docs/guide/`, the three role files, `README.md`, `AGENTS.md`, `CONTRIBUTING.md` and `docs/plans/wheelchair-guide/` changed | `git diff --stat 68226670..HEAD` |

## Deviations from plan

- README's intro and step 2 say "one pull request per changed repository" rather than naming multi-repo projects (`README.md:11`, `:105`). This meets S3's intent with fewer words.
- CONTRIBUTING's upkeep bullet says "how to approach something" rather than "how they would go about something" (`CONTRIBUTING.md:43`). Same meaning.
- One known citation is off by a line: `docs/guide/pull-requests.md:9` cites `protocol/app/lead.md:757` and `:767` for the 30-minute readiness window, which is stated at `:758` (`:757` sits beside it).

## Routers

`AGENTS.md:32`: the `docs/` row now names `docs/guide/` as the user guide. No ownership moved.

## Validation evidence

Spec Validation 1 (links), 2 (sources) and the index check from Validation 3, run on HEAD from the worktree root:

```text
links exit 0
sources exit 0
index exit 0
```

Answer counts per page (`grep -c '^### ' docs/guide/*.md`):

```text
docs/guide/agents-and-models.md:5
docs/guide/review-and-verification.md:4
docs/guide/asides-diagrams-mockups.md:5
docs/guide/assistant-and-project-lead.md:5
docs/guide/settings.md:8
docs/guide/cards.md:7
docs/guide/handoffs.md:6
docs/guide/plan-modes.md:5
docs/guide/multi-repo.md:4
docs/guide/sudo.md:4
docs/guide/stubs.md:4
docs/guide/threads.md:6
docs/guide/machines.md:5
docs/guide/recipes.md:9
docs/guide/README.md:0
docs/guide/pull-requests.md:7
docs/guide/projects-and-tools.md:6
```

Validation 4–6 are reading checks for the verifier. Every task was read against its brief and source by a scout before merge. Accepted findings and send-backs are in PLAN.md's Log.

## Known gaps / residual risks

- `Source:` line numbers drift as cited files change (Accepted Risk in PLAN.md). The sources check only proves that each line exists.
- Scouts read every Source line on the first passes. Citations were corrected over several rounds (T1 three attempts, T2 and T3 two each, then T6 across all pages). A few neighbouring-line citations may remain.
- `docs/maps/auto-update-runtime.md:19` and `docs/maps/settings-page.md:191` cite README line numbers that moved when README was shortened. Maps are historical evidence, outside this change.

## Lanes

| Task | Lane | Attempts |
|---|---|---|
| T1 thread lifecycle pages | Standard gpt-6.1-terra (Claude asked, none free) | 3; the third at effort xhigh |
| T2 app, agents and settings pages | Standard gpt-6.1-terra | 2 |
| T3 projects, tools and side-feature pages | Standard gpt-6.1-terra | 2 |
| T4 role pointers, README, AGENTS.md, CONTRIBUTING.md | Standard gpt-6.1-terra | 1 |
| T5 index and recipes | Standard gpt-6.1-terra | 1 |
| T6 citation pass over all topic pages | Standard gpt-6.1-terra, effort xhigh | 1 |
| T7 recipes openings and citations | Light gpt-6-luna | 1 |

## Verification

Attempt 1 on `e29e89f1`: PASS. One verifier, on Antigravity (gemini-4-neon), was chosen because every builder ran on GPT. Validation 1 and 2 exit 0. Index: 90 links match 90 answer headings. 16 answers sampled across all 16 answer pages, with every Source line opened; all matched. Validation 5 and 6 confirmed. No gaps, so no rare paths accepted.

Full run: not run by the sub-lead. The lead's starting note assigns the pre-push full run to the lead. The picker (`node test-support/pick-tests.js --base 6388cdf1e9bcff6ff04d22aa256328ea439405a7`) selects the whole suites for this change.

## Remediation rounds

None.
