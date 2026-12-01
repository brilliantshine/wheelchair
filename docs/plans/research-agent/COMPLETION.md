---
slug: research-agent
date: 2026-12-01
implemented-by: standard / gpt-6.1-terra (T1, T2, T3, T5), standard / claude-sonnet-5-5 (T4)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5), standard / claude-sonnet-5-5 (T4)
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5), standard / claude-sonnet-5-5 (T4)
  - round: 2
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1)
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1)
  - round: 3
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1), standard / gpt-6.2-sol (R2-1)
  - round: 3
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1), standard / gpt-6.2-sol (R2-1)
  - round: 4
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1), standard / gpt-6.2-sol (R2-1, R3-1)
  - round: 4
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1), standard / gpt-6.2-sol (R2-1, R3-1)
  - round: 5
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1), standard / gpt-6.2-sol (R2-1, R3-1, R4-1)
  - round: 5
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1), standard / gpt-6.2-sol (R2-1, R3-1, R4-1)
  - round: 6
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1), standard / gpt-6.2-sol (R2-1, R3-1, R4-1, R5-1)
  - round: 6
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1), standard / gpt-6.2-sol (R2-1, R3-1, R4-1, R5-1)
  - round: 7
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1), standard / gpt-6.2-sol (R2-1, R3-1, R4-1, R5-1, R6-1)
  - round: 7
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1, T2, T3, T5, R1-2), standard / claude-sonnet-5-5 (T4), standard / gpt-6-luna (R1-1), standard / gpt-6.2-sol (R2-1, R3-1, R4-1, R5-1, R6-1)
---

# Completion Report — Dedicated research agent

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Role registration (`SESSION_ROLES`) | this run | `viewer/app/sessions.js:146` | `viewer/test/app-hub.test.js` |
| §1 Start/stop authorization (`ALLOWED_START.lead`, `ALLOWED_START['sub-lead']`, provider/round/effort restrictions) | this run | `viewer/app/sessions.js:150-151`, `viewer/app/balancer.js:72` | `viewer/test/app-hub.test.js`, `viewer/test/app-balancer.test.js` |
| §1 Shared worktree & `shared_tools` dispatch | this run | `viewer/app/sessions.js:467`, `viewer/app/sessions.js:924` | `viewer/test/app-hub.test.js` |
| §1 Transcript-based `deliverReport` & live replacement routing for `researcher` only | this run | `viewer/app/sessions.js:518-566` | `viewer/test/app-hub.test.js` |
| §1 Quiet tracking (`roles`, `reportRole`) | this run | `viewer/app/quiet.js:3-4` | `viewer/test/app-quiet.test.js` |
| §1 Card permissions (`lesson.for` includes `researcher`; researcher cannot post cards) | this run | `viewer/app/card.js:97` | `viewer/test/app-lessons.test.js`, `viewer/test/app-hub.test.js` |
| §2 Role constants (`ROLES`, `ROLE_CARD_FILES`, omitted from `ROLE_REALISM` / `ROLE_REPO_LAW`) | this run | `viewer/app/settings.js:14`, `viewer/app/settings.js:23`, `viewer/app/settings.js:25-26` | `viewer/test/app-settings.test.js` |
| §2 Defaults (`other_agents.researcher: 'light'`, `provider_orders.researcher: 'worker'`, `held_back.researcher: true`) | this run | `viewer/app/settings.js:74` | `viewer/test/app-settings.test.js`, `viewer/test/app-usage.test.js` |
| §2 Validation & `held_back` migration (`validBalancing`, `normalize`) | this run | `viewer/app/settings.js:305-308`, `viewer/app/settings.js:452-455` | `viewer/test/app-settings.test.js`, `viewer/test/app-usage.test.js` |
| §2 Balancer (`slotFor` & `heldBack` independent of `save_for_leads`) | this run | `viewer/app/balancer.js:15-22`, `viewer/app/balancer.js:52-54` | `viewer/test/app-balancer.test.js` |
| §2 Lessons (`lessonBlocks` keeps & `applyLesson` allowed for `lead` and `sub-lead`) | this run | `viewer/app/settings.js:210`, `viewer/app/settings.js:216` | `viewer/test/app-lessons.test.js` |
| §2 Hub API contract (`viewer/app/API.md`) | this run | `viewer/app/API.md:55`, `viewer/app/API.md:121`, `viewer/app/API.md:123`, `viewer/app/API.md:133-134`, `viewer/app/API.md:149`, `viewer/app/API.md:157`, `viewer/app/API.md:159` | Manual contract review |
| §3 Machine prompt assembly (`ROLE_CARDS`, omitted from `ROLE_REALISM` / `ROLE_REPO_LAW`) | this run | `machine/service.js:217-219` | `machine/test/service.test.js` |
| §3 Machine read-only 403 guards (`git`, `screen`, `win` preserving 422 precedence) | this run | `machine/service.js:2118`, `machine/lib/screen.js:264`, `machine/lib/win.js:454` | `machine/test/service.test.js`, `machine/test/screen.test.js`, `machine/test/win.test.js` |
| §3 Machine project tools (`TOOL_ROLES`) | this run | `machine/lib/project-mcp.js:9` | `machine/test/project-mcp.test.js`, `machine/test/service.test.js` |
| §3 Codex read-only terminal (`-s read-only -a never`) with uniform project-tool policy across connectors | this run | `connectors/codex/machine.js:162` | `machine/test/char-lib-argv.test.js`, `machine/test/project-mcp-codex.test.js`, `machine/test/service.test.js` |
| §3 Machine API contract (`machine/API.md`) | this run | `machine/API.md:10`, `machine/API.md:45-47` | Manual contract review |
| §4 Settings UI (Models row `Research`, hold-back `Researchers`, behavior/lessons & `LESSON_PLURAL`) | this run | `viewer/pages/settings.js:47`, `viewer/pages/settings.js:1033`, `viewer/pages/settings.js:1685`, `viewer/pages/settings.js:2719-2720` | `viewer/test/app-settings.spec.js` |
| §4 Agents UI (`RS` abbreviation) | this run | `viewer/pages/agents.js:58` | `viewer/test/app-agents-decks.spec.js` |
| §4 Thread lesson plural (`LESSON_ROLE_PLURAL`) | this run | `viewer/pages/thread.js:3` | Code inspection (`viewer/pages/thread.js:1714`) |
| §5 New role doc `protocol/app/researcher.md` | this run | `protocol/app/researcher.md:1-15` | `viewer/test/protocol-rules.test.js` |
| §5 Protocol updates (`lead.md`, `sub-lead.md`, `cards.md`, `protocol/app/AGENTS.md`) | this run | `protocol/app/lead.md:67,75,79-80,94-95,268-271,1088,1094,1106,1218,1229`, `protocol/app/sub-lead.md:141-142,163,170,172,392`, `protocol/app/cards.md:68,141,200,247`, `protocol/app/AGENTS.md:3,18` | `viewer/test/protocol-rules.test.js` |
| §5 User guide updates & `Source:` citations (`docs/guide/{agents-and-models,settings,projects-and-tools,README}.md`) | this run | `docs/guide/agents-and-models.md:7-11,27`, `docs/guide/settings.md:25-27,45`, `docs/guide/projects-and-tools.md:23,27-29`, `docs/guide/README.md` (verified intact) | Citation & index check script |

## Deviations from plan

None.

## Routers

- `protocol/app/AGENTS.md`: Added `researcher.md` to the `protocol/app/` file table (`protocol/app/AGENTS.md:18`) and updated the summary line (`protocol/app/AGENTS.md:3`) so it states that reviewer, verifier and researcher get neither card file. No other router named a file touched or moved ownership.

## Validation evidence

### 1. Targeted hub, settings, balancer, lessons, quiet & protocol rules tests

```text
$ node --test viewer/test/app-settings.test.js viewer/test/app-usage.test.js viewer/test/app-balancer.test.js viewer/test/app-lessons.test.js viewer/test/protocol-rules.test.js viewer/test/app-hub.test.js viewer/test/app-quiet.test.js
...
ℹ tests 333
ℹ suites 0
ℹ pass 333
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 63656.814181
```

### 2. Targeted machine & Codex tests

```text
$ node --test machine/test/project-mcp.test.js machine/test/char-lib-argv.test.js machine/test/project-mcp-codex.test.js machine/test/screen.test.js machine/test/win.test.js machine/test/service.test.js machine/test/name-guard.test.js
...
✔ researcher git and multi-repo Windows guards run before operations (84.608581ms)
✔ Codex researcher receives project tools and read-only terminal in both modes (248.600087ms)
...
﹣ openbox not on PATH keeps today's window handling (27.645281ms) # openbox installed on host
...
ℹ tests 237
ℹ suites 0
ℹ pass 236
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 61418.736938
```

### 3. Targeted Playwright browser tests (Chromium + Firefox)

```text
$ npm --prefix viewer run test:browser -- test/app-settings.spec.js test/app-agents-decks.spec.js
...
  8 skipped
  316 passed (1.3m)
```

### 4. User guide `Source:` citations and `docs/guide/README.md` index check

```text
docs/guide/agents-and-models.md: 46 cited lines verified
docs/guide/settings.md: 50 cited lines verified
docs/guide/projects-and-tools.md: 40 cited lines verified
Index heading check complete.
```

## Known gaps / residual risks

- Project tools invoked by a researcher (`.mcp.json` servers, folder tools, or keyed scripts via `/v1/agent/tools/run`) are not OS-sandboxed read-only (Accepted Risk, Round 2 — uniform project-tool trust model across tool-enabled roles, with read-only behavior governed by `protocol/app/researcher.md`, Codex `-s read-only -a never`, and machine HTTP 403 guards on `git`, `screen`, and `win`).
- Rare path: a researcher finishes in the window after its `sub-lead` dies and before the replacement `sub-lead` starts, leaving its report queued on the dead sub-lead (Accepted Risk, Round 3 — `result` card is persisted on `thread.cards`).
- `viewer/pages/thread.js` `LESSON_ROLE_PLURAL.researcher` has no dedicated Playwright browser spec; verified by code inspection against `viewer/pages/thread.js:3,1714`.

## Remediation rounds

### Remediation 1

Attempt 1 verifiers checked `becd3651ec2ce0a16b50e1412a2a81139794562b`: Claude (`claude-opus-5-5`) reported `VERDICT: PASS`; GPT (`gpt-6.2-sol`) reported `VERDICT: FAIL` with 3 gaps:

1. **Rare path (`connectors/codex/hub.js:47` empty Codex turn after earlier interrupted turn):** Judged a rare path under `realism.md` and recorded in `PLAN.md` Accepted Risks (`verification-1`).
2. **R1-1 (`protocol/app/lead.md:1106`, `protocol/app/sub-lead.md:172`):** Scoped restart instructions so each replacement role waits for and stops only still-live researchers started by its own dead role (zero line shift). Re-ran `node --test viewer/test/protocol-rules.test.js` → 56 pass, 0 fail.
3. **R1-2 (`docs/guide/*.md` — `CONTRIBUTING.md:43`):** Updated all branch-shifted `Source:` line references across 12 affected guide files (`asides-diagrams-mockups.md`, `assistant-and-project-lead.md`, `handoffs.md`, `multi-repo.md`, `plan-modes.md`, `pull-requests.md`, `recipes.md`, `review-and-verification.md`, `settings.md`, `stubs.md`, `sudo.md`, `threads.md`). Verified 0 out-of-bounds citations, 0 remaining branch shifts, and 0 broken `docs/guide/README.md` heading links.

### Remediation 2

Attempt 2 verifiers checked `91e1ccce2e00ae0bc574dfc5907063df9a0d9d93`. Both Claude (`claude-opus-5-5`) and GPT (`gpt-6.2-sol`) passed all Spec checks and R1-1, and flagged 3 remaining shifted `viewer/pages/settings.js` citations in two T5-edited guide files (`CONTRIBUTING.md:43`, `CONTRIBUTING.md:52`):

1. **R2-1 (`docs/guide/settings.md`, `docs/guide/agents-and-models.md`):**
   - `docs/guide/settings.md:21`: added `viewer/pages/settings.js:1350` (`Applies to builds started afterwards.`) alongside `1346`–`1349`.
   - `docs/guide/settings.md:39`: updated `viewer/pages/settings.js:1969` → `1970` (Lessons learned hint).
   - `docs/guide/agents-and-models.md:15`: updated `viewer/pages/settings.js:3245` → `3246` (**Leave it out** button).
   - Verified across all 17 `docs/guide/*.md` files (561 citations) comparing `7b9a01e8..HEAD`: 0 out-of-bounds citations, 0 retained unshifted citations, 0 broken `docs/guide/README.md` heading links.

### Remediation 3

Attempt 3 verifiers checked `6fb8cbfa55e96daf61d059ff455534d5dbbe69c5`. GPT (`gpt-6.2-sol`) reported `VERDICT: PASS`; Claude (`claude-opus-5-5`) passed all Spec, R1, and R2 checks and flagged one dropped citation in `docs/guide/settings.md:21` (`CONTRIBUTING.md:52`):

1. **R3-1 (`docs/guide/settings.md:21`):** Restored `viewer/pages/settings.js:1289`, `1314`, and `1331` alongside `26`–`29` and `1346`–`1350` so "Set models and role tiers under **Models**" is directly cited. Verified across all 17 `docs/guide/*.md` files (563 citations) comparing `7b9a01e8..HEAD`: 0 out-of-bounds citations, 0 retained unshifted citations, 0 broken `docs/guide/README.md` heading links.

### Remediation 4

Attempt 4 verifiers checked `98150981d17a2fa25c24bee15d70d9afa82e93ea`. GPT (`gpt-6.2-sol`) reported `VERDICT: PASS`; Claude (`claude-opus-5-5`) passed all Spec, R1, R2, and R3 checks and flagged one dropped citation in `docs/guide/projects-and-tools.md:23` (`CONTRIBUTING.md:52`):

1. **R4-1 (`docs/guide/projects-and-tools.md:23`):** Restored `connectors/agy/machine.js:162` and `166` alongside `138`, `143`, `148` so "Antigravity receives a private per-agent configuration file" is directly cited. Verified across all 17 `docs/guide/*.md` files (565 citations) comparing `7b9a01e8..HEAD`: 0 out-of-bounds citations, 0 retained unshifted citations, 0 broken `docs/guide/README.md` heading links.

### Remediation 5

Attempt 5 verifiers (`claude / claude-opus-5-5` and `gpt / gpt-6.2-sol`) both reported `VERDICT: PASS` on `f5fc28a01a00bbbf1c34936b8dff4b4990a1fa5f`. The subsequent pre-push `bash test-support/full-run.sh` surfaced one non-baseline failure in `viewer-node` (`viewer/test/app-lessons-history.test.js:92`):

1. **R5-1 (`viewer/test/app-lessons-history.test.js:92`):** Replaced hardcoded `waiting: 84` (7 roles × 12) with `waiting: arrivals.length` (96 for the 8 roles in `s.ROLES` after adding `researcher`). Re-ran `node --test viewer/test/app-lessons-history.test.js` → 20 pass, 0 fail.

### Remediation 6

Attempt 6 verifiers checked `190e086d4520a566698ba73232efe53a7c666b8a`. Claude (`claude-opus-5-5`) reported `VERDICT: PASS`; GPT (`gpt-6.2-sol`) passed R5-1 (`app-lessons-history.test.js`: 20/20) and all Spec checks and flagged one dropped T5 citation (`viewer/app/agents.js:71,74` in `docs/guide/agents-and-models.md:39`, `CONTRIBUTING.md:52`):

1. **R6-1 (`docs/guide/agents-and-models.md`, `docs/guide/settings.md`, `docs/guide/projects-and-tools.md`):** Restored `viewer/app/agents.js:71,74` along with all remaining valid supporting citations dropped from `7b9a01e8` in T5 (16 citations total, mapped to `HEAD` line numbers). Verified across all 17 `docs/guide/*.md` files comparing `7b9a01e8..HEAD`: 0 out-of-bounds citations, 0 retained unshifted citations, 0 broken `docs/guide/README.md` heading links.

## Pre-push full test run

Attempt 7 verifiers (`claude / claude-opus-5-5` and `gpt / gpt-6.2-sol`) both reported `VERDICT: PASS` on `a8ee4554e98cc86546f191fe29f7b1830cf431e4`.

`bash test-support/full-run.sh` summary (`summary.txt`):

```text
commit a8ee4554e98cc86546f191fe29f7b1830cf431e4
suite viewer-browser exit 1 seconds 650
suite viewer-node exit 0 seconds 186
suite machine exit 0 seconds 188
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 20
suite install exit 0 seconds 50
suite sudo-helper exit 0 seconds 9
```

### `viewer-browser` failures (2 baseline-confirmed on `main`, 1 transient rerun pass)

1. **`test/app-asides.spec.js:51:1` (`archiving makes all aside controls read-only and hides creation controls`)** and **`test/app-hidden-tabs.spec.js:79:1` (`an aside poll pauses while hidden, and a closed aside is not polled on show`):** Confirmed already failing on `origin/main` at comparison commit `7b9a01e818d46163fe7336e9ae1d6c5e9fbdd426` with the exact same error (`30000ms` timeout, `<nav class="col-list" aria-label="Threads">…</nav> intercepts pointer events`). Neither spec nor aside layout code was modified on this branch.
2. **`test/background-network.spec.js:218:1` (`failed late save cannot affect a new section visit`):** Untouched on this branch (`git diff 7b9a01e8..HEAD` empty for background code and spec); re-ran `npm --prefix viewer run test:browser -- test/background-network.spec.js` on `a8ee4554e98cc86546f191fe29f7b1830cf431e4` → `10 passed (5.5s)`, exit `0`.
