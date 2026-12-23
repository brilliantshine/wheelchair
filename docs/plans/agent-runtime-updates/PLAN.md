---
slug: agent-runtime-updates
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# Keep agent programs and their models current

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

(none)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is two-part. | Chosen on the mode card. | user |
| 2 | Automatic program updates are on by default, with an off switch in Settings. | Collin asked for automatic updates; the off switch is in IDEA's What good looks like. | defaulted |
| 3 | Wheelchair runs the updates itself on each machine (using each connector's existing install recipe), instead of turning on Claude Code's own updater. | One mechanism for every program, and it can wait until no agent of that program is mid-turn on that machine. | defaulted |
| 4 | Program updates cover every installable program (Claude Code, Codex, Antigravity, Kimi Code, Pi). "Follow the newest model" covers Claude and GPT in this thread. | Those are the families Collin named; others already have discovery and can follow later. | defaulted |
| 5 | No designer: the visible change is a version, last-update time and resolved model line in existing Settings rows. | Trivial visible part. | defaulted |
| 6 | Claude tiers default to the family names (`haiku`, `sonnet`, `opus`, `fable`, shown as "Latest <family>"). Existing Claude pins that equal the old built-in default for that tier move to the family name, keeping their effort; pins Collin chose himself stay. | Card 613c40ec: "Yes, switch them". | user |
| 7 | GPT tiers follow minor releases only: a "latest" GPT pin names a major version and family (`gpt-6.x-sol`) and resolves to the newest listed model with that major and family. A newer major shows as a heads-up. Existing GPT pins equal to the old built-in default move to the latest form for their own major; others stay. | Card a2578983: "Minor bumps only". Migration rule mirrors Decision 6. | user |
| 8 | Each program is updated at most once a day per machine by re-running its install recipe, which fetches the newest release. No separate "is there a newer version" check. | The recipes already install latest; a daily run meets "within a day or so" and needs no per-program version API. | defaulted |
| 9 | While a program is updating on a machine, new agents of that program on that machine wait and start when it finishes. Agents already running keep the version they started with. | A start during an npm reinstall can fail; a short wait is invisible in normal use. | defaulted |
| 10 | Showing the actual model behind a Claude "Latest" tier moves to Deferred. GPT shows it because wheelchair picks it. | Claude resolves the family name inside Claude Code; reading it back needs transcript parsing and is not needed for the model to be used. | defaulted |

## Spec

Two parts: **A. program updates** and **B. tiers that follow the newest model**.

### A1. Setting
- New hub setting `agent_updates: { enabled: boolean }`, default `true`, in `viewer/app/settings.js` (load/save/describe, same pattern as `auto_update`). Saving it bumps the `harnesses` settings revision.
- Settings → AI providers → Harnesses block (`viewer/pages/settings.js`, harness rows near `:3221`): one switch "Keep agent programs updated", line "Updates each installed program once a day, when none of its agents is mid-turn." When off, nothing is scheduled; the manual Install button is unchanged.

### A2. Daily update per machine and program
- New module `viewer/app/harness-update.js` owns scheduling and state. `hub.js` adds `harnessUpdate.tick(hub)` to the existing 60-second `waitTimer` list (`viewer/app/hub.js:198`).
- Each tick, when `agent_updates.enabled`: for every reachable machine and every provider that is switched on and **installed** on that machine (the harness status in `viewer/app/harnesses.js` reports it found), start an update if all hold:
  1. no update attempt for that pair finished or started in the last 24 hours;
  2. no install job for that pair is running (machine install GET state is not `running`);
  3. the pair is **idle**: no session on that machine with that provider is busy, and no aside with that provider on that machine is active. "Busy" is the existing per-session predicate in `viewer/app/auto-update.js:5`, extracted unchanged into an exported `sessionBusy(session)` and `asideBusy(aside)` used by both `activeTurns` and this module. A session's machine is `session.machine || thread.machine`; an aside with no recorded machine counts on the thread's machine.
- Start = the existing hub-to-machine install route (`POST machines/<machine>/harnesses/<provider>/install`, `viewer/app/routes.js:304` → `machine/service.js:8092`). No new machine endpoint. Programs not installed are never installed by this.
- Before starting, record the installed version (from harness status) as `version_before`. Poll the install GET each tick until not `running`; then record `finished_at`, `ok` (install state `succeeded`), `version_after` from a fresh harness status, and on failure the `explanation` or last output line as `error`.
- State lives in a hub state file `harness-updates.json` beside other hub state, keyed `<machine>/<provider>`: `{ last_attempt_at, finished_at, ok, version_before, version_after, error }`. Write atomically. Unknown or unreadable file = empty.
- A failed update keeps whatever the recipe left (recipes install over the old version) and retries after 24 hours. An unreachable machine is skipped that tick.

### A3. Holding new agents during an update
- While `harness-update.js` reports `updating(machine, provider)` true (attempt started, job not yet finished), a new session start for that machine and provider goes to the existing waiting state with reason "Waiting for <program label> to finish updating", and is retried by the existing `sessions.retryWaiting` loop. The check sits in the session start path in `viewer/app/sessions.js` where a pending start picks its machine. Running sessions and asides are not touched.

### A4. What Settings shows
- Each installed program row per machine shows: installed version (already shown), plus one of "Updated <relative time> (<before> → <after>)", "Checked <relative time>, already current" (before = after), "Last update failed <relative time>: <error>", "Updating…", or "Waiting for <n> agent(s) to finish". Data comes from `harness-update.js` via `harnesses.describe`.

### B1. Claude follows the newest model
- `connectors/claude/manifest.js` Claude `models.pins` (then regenerate `connectors/registry.json` with `node connectors/export.js`): light `haiku`, standard `sonnet`, heavy `opus`, critical `fable`, lead `opus` (efforts unchanged: none set by default). These already appear as "Latest <family>" options and are passed verbatim as `--model` (`connectors/claude/machine.js:386`).
- `codex/model.sh` must keep treating `haiku`/`sonnet`/`opus` as values when they appear on the right of a pin line (they are `slotAliases` only on the command line). Validate with a test that `model.sh claude heavy` prints `opus` for a pin `claude.heavy = opus`.

### B2. GPT follows minor releases
- A GPT pin value of the form `gpt-<major>.x-<family>` (e.g. `gpt-6.x-sol`) means "newest listed GPT model with that major and family". `codex/model.sh gpt <slot>` (the command `sessions.resolveModel` runs, `viewer/app/sessions.js:183`) prints the resolved exact name: from `visible_models(cache)` (`codex/model.sh`, Codex's `models_cache.json`), take models matching `^gpt-<major>(\.\d+)*-<family>$`, pick the newest by the existing `newer_first`. If none match (no cache, or none listed), print `gpt-<major>-<family>`.
- `model.sh show --json` and Settings model options include, for every family present in discovery, a choice "Latest <Family> <major>.x" with value `gpt-<major>.x-<family>`, using the newest major listed for that family. Settings shows a latest pin as "Latest Sol 6.x · now gpt-6.2-sol" using the resolved name.
- Heads-up (`codex/model.sh:524`): for a `.x` pin, raise "newer" only when a model of that family with a **higher major** exists, pointing to `gpt-<newmajor>.x-<family>`. Exact pins keep today's behavior.
- GPT defaults in `connectors/codex/manifest.js` (then `node connectors/export.js`): light `gpt-6.x-luna`, standard `gpt-6.x-terra`, heavy `gpt-6.x-sol`, critical `gpt-6.x-astra`, lead `gpt-6.x-sol`.

### B3. One-time pin migration
- `codex/model.sh migrate` (called from `install.sh` right after its existing `model.sh init`, `install.sh:168`) rewrites, under the existing pins lock and atomic write, each line of `~/.wheelchair/models` whose value equals the **previous** built-in default for that provider and slot (sub-lead compares against the previous lead default), keeping any `@effort`:
  - Claude: `claude-haiku-5-5`→`haiku`, `claude-sonnet-5-5`→`sonnet`, `claude-opus-5-5`→`opus`, `claude-fable-5-2`→`fable`.
  - GPT: previous defaults `gpt-6-luna`, `gpt-5.6-terra`, `gpt-6.1-sol`, `gpt-6-astra`, lead `gpt-6.1-sol` → `gpt-<same major>.x-<family>`.
  - Then append `# migrated: latest-models` so it never runs twice. Other lines, `skip =` lines and comments are kept byte-for-byte.

### Owners
- Program update schedule, idle rule use and update state: `viewer/app/harness-update.js`; callers `hub.js` timer, `sessions.js` start hold, `harnesses.js` describe.
- Per-session busy predicate: `viewer/app/auto-update.js` (`sessionBusy`, `asideBusy`); callers `auto-update.js activeTurns`, `harness-update.js`.
- `agent_updates` setting: `viewer/app/settings.js`; callers `harness-update.js`, Settings page.
- GPT latest resolution, options and heads-up, pin migration: `codex/model.sh`; callers `sessions.resolveModel`, `settings.js` model options, `install.sh`.
- Default pins: the connector manifests; `connectors/registry.json` is generated from them by `node connectors/export.js`.

### Not in this thread
- Programs that are not installed are never installed automatically.
- No rollback to an older program version.
- Kimi, Antigravity and OpenRouter model following.

### Validation
- `npm --prefix viewer test -- test/app-auto-update.test.js` — `activeTurns` unchanged after extracting `sessionBusy`/`asideBusy`.
- `npm --prefix viewer test -- test/app-harnesses.test.js` — extend: daily scheduling (fake clock), skips when a same-provider session on that machine is busy, runs when a busy session is on another machine or another provider, skips when switched off or not installed, records before/after/error, 24-hour retry after failure, state file round-trip.
- `npm --prefix viewer test -- test/app-settings.test.js` — `agent_updates` default true, save and revision bump.
- A session-start test in the existing test file that covers `sessions.retryWaiting` covering the hold: start while updating → waiting with the reason; released after the job finishes.
- `bash codex/test/run.sh` — extend: `.x` resolution (newest minor, ignores higher major, fallback with no cache), heads-up for higher major only, family names as pin values, migration (each old default rewritten, effort kept, custom pins untouched, marker prevents a second run).
- `npm --prefix viewer test -- test/model-options.test.js` — GPT "Latest <Family> <major>.x" options.
- `npm --prefix viewer run test:browser -- test/app-harnesses.spec.js` — the switch and each status line render.
- `bash install/test/run.sh` — install calls `model.sh migrate`.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| D1 | Show the actual Claude model behind a "Latest" tier in Settings | Claude still uses the newest model; this is visibility only | planning | Read the model from Claude session transcripts (connectors/claude) and report it per tier; Decision 10 |
| D2 | Roll back a program update that breaks agent starts | Recipes install the vendor's current release, which is normally fine; a bad release is rare and fixed by the vendor | planning | Keep the previous version (Claude keeps old versions in ~/.local/share/claude/versions; npm needs a pinned reinstall) and revert after repeated launch failures |
| D3 | Smarter retry after a failed update (back off, notify after repeated failures) | A daily retry already recovers transient network failures | planning | Settings already shows the failure; a needs item after N failures |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** intent (claude); mechanics (other family); cross-family: yes.

**Input:** `268b498bced5fee833da8daedd094864e2991103` (Spec as committed). **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
