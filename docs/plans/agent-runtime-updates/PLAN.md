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
| 11 | GPT follows minor releases by updating the exact pin itself: when discovery lists a newer model in the same family and the same major as a GPT tier's current model, wheelchair sets that tier to it (effort kept). No new pin syntax, no launch-time resolution, no GPT pin migration. A newer major stays a heads-up. Supersedes the `gpt-<major>.x-<family>` form and GPT migration in Decision 7; the behavior Collin chose on card a2578983 is unchanged. | Round 1 found the `.x` form broke heads-up parsing, needed guessed fallbacks and a separate defaults/migration story. Updating the exact pin reuses existing discovery and `set`, and Settings already shows the exact model. | review-round-1 |
| 12 | The Claude migration edits the active pins file (`models.v2`) and records that it ran in a separate stamp file, never a comment in the pins file. Only `claude.*` lines are touched. | Round 1: `init` makes `.v2` authoritative and `rendered()` drops comments. | review-round-1 |
| 13 | Automatic program updates only touch a program the machine launches from wheelchair's own install location for it; others are left alone and Settings says so. | Round 1: updating a second copy while agents keep launching the old one would report success falsely. | review-round-1 |
| 14 | The launch hold moves to the machine: its session-start and aside-turn handlers wait (up to 45 seconds) while that provider's install job is running, then launch as usual. No hub-side hold. Replaces A3's per-path hub holds. | Round 2 found more hub launch paths (succession, fallback provider choice, replays); every launch reaches the machine's start handlers, so one wait there covers all of them and manual installs too. 45 s keeps inside the hub's 60 s start timeout. | review-round-2 |
| 15 | GPT following only moves a tier that is on the newest same-major model seen at the previous follow run (or every tier on the very first run). A tier Collin sets to an older model by hand stays there; setting it back to the newest resumes following. Supersedes the "every tier" wording of Decision 11. | Round 2: following must not undo a tier Collin deliberately held back; matches Claude's "pins you chose stay" (Decision 6) while keeping the card a2578983 example (gpt-6.1-sol → gpt-6.2-sol on first run). | review-round-2 |
| 16 | A GPT tier counts as held back only when its model is older than the newest non-skipped model recorded at the last run; a tier at or past it follows. Refines Decision 15. | Round 3: equality broke when the shipped default was newer than the cache, when the switch was off for a while, or when a skipped model was recorded. | review-round-3 |
| 17 | Soft check-in after round 3: Collin chose Keep going (card d4a64c1e-f1d9-0fea-e89c-cb25fcb5495f), round 3. Run round 4; soft check-in interval resets. | Collin's answer. | user |
| 18 | The recorded newest per family and major never goes down: each run records the newer of the existing entry and the newest non-skipped listed model. | Round 4: lowering it after a skip could release a tier Collin held back. | review-round-4 |
| 19 | GPT holdback is tracked per tier, not by a recorded newest model. Each tier remembers the model `follow` last left it on and whether it is held. A tier Collin changes by hand to something other than the newest eligible model is held; changing it by hand to the newest eligible model resumes following. Skips only decide which models are eligible. Supersedes the state rules of Decisions 15, 16 and 18; the user-facing promise of Decision 15 is unchanged. | Rounds 2–5 kept finding cases where a family-wide high-water mark misread a tier's intent. Per-tier memory answers "did Collin change this tier himself?" directly. | review-round-5 |

## Spec

Two parts: **A. program updates** and **B. tiers that follow the newest model**.

Machine names: everywhere below, a machine is identified by its canonical configured name. Session and thread records may say `hub`; convert with the same lookup `balancer.machineNameOf` uses (`viewer/app/balancer.js:127`, `hub.state.resolveMachine`) before comparing with `hub.machines()` keys or harness status keys.

### A1. Setting
- New hub setting `agent_updates: { enabled: boolean }`, default `true`, in `viewer/app/settings.js` (load, normalize, describe), saved through the existing `PUT /settings/preferences` route (`viewer/app/routes.js:866`) like `auto_update`. Saving it bumps the existing `settings` revision.
- Settings → AI providers → Harnesses block (`viewer/pages/settings.js`): one switch "Keep agent programs and GPT models updated", line "Updates each installed program once a day when none of its agents is mid-turn, and moves GPT tiers to new minor versions. Claude tiers set to Latest use the newest model the installed Claude Code knows, so turning this off also stops them moving to new Claude models." `settings.describe` includes `agent_updates` and `harness_updates` (A4), and `blockSlice('harnesses', d)` includes both, so the block live-refreshes through the existing settings revision poll. When `harness_updates` changes, the page also calls its existing harness status refresh (`refreshStatus`), so the installed-version label matches. When off, nothing new is scheduled; an update already running finishes and is recorded; the manual Install button is unchanged.

### A2. Daily update per machine and program
- New module `viewer/app/harness-update.js` owns scheduling and state. `hub.js` adds `harnessUpdate.tick(hub)` to the existing 60-second `waitTimer` list (`viewer/app/hub.js:198`).
- **Finishing runs every tick, whatever the setting.** For each recorded attempt without `finished_at`: GET the machine install state; it belongs to this attempt only when the attempt has a saved, non-null `job_started_at` and the state's `started_at` equals it. When it belongs and is not `running`, record `finished_at`, `ok` (install state `succeeded`), `version_after` from fresh harness status, and on failure `error` (the install `explanation`, else its last output line). Any attempt still unfinished 20 minutes after `last_attempt_at` (the install job itself stops at 15) is closed with `ok: false`, `error: "Lost track of the update; it will be tried again tomorrow"`, whether or not the machine answers or `job_started_at` was saved. This also resumes after a hub restart, since state is on disk.
- **Starting**, only when `agent_updates.enabled`: for every reachable machine and every provider that is switched on, reported `installed`, and has `recipe: true` in harness status (`viewer/app/usage.js:870`), start an update if all hold:
  1. no attempt for that pair started in the last 24 hours;
  2. no install job for that pair is `running`;
  3. the program is wheelchair-managed on that machine (A2a);
  4. the pair is **idle**: no session whose canonical machine is that machine and whose provider is that provider is busy, and no such aside is active. "Busy" is the existing per-session predicate in `viewer/app/auto-update.js:5`, extracted unchanged into exported `sessionBusy(session)` and `asideBusy(aside)`, which `activeTurns` then uses. A session's machine is `session.machine || thread.machine`; an aside with no machine counts on the thread's machine.
- Start = the existing hub-to-machine install route (`POST machines/<machine>/harnesses/<provider>/install`, `viewer/app/routes.js:304` → `machine/service.js:8092`). Record `last_attempt_at` and `version_before` before posting. If the POST is refused or fails, record the attempt finished at once with `ok: false`, `error: "Couldn't start the update: <reason>"`. If it is accepted, record the `started_at` the machine returns in the POST reply as `job_started_at` (the machine install route, `machine/service.js:8099`, adds the job's `started_at` to its 202 reply; update the route's documented response in `machine/API.md` to match). Each start and each finish bumps the `settings` revision. No new machine endpoint. Programs not installed are never installed by this.
- State: hub state file `harness-updates.json` beside other hub state, keyed `<canonical machine>/<provider>`: `{ last_attempt_at, job_started_at, finished_at, ok, version_before, version_after, error, unmanaged }`. Written atomically; unreadable = empty.
- A failed update keeps whatever the recipe left and is retried after 24 hours. An unreachable machine is skipped that tick.

### A2a. Wheelchair-managed check
- The machine harness status already resolves the executable it launches (`machine/lib/harness-install.js:118-124` pattern; status in `machine/service.js:7460`). Add to each provider's status `managed: boolean`: true when the resolved executable's real path is inside the location that provider's recipe installs to. Each connector manifest's `install` block gains `managedPrefix` (Claude: `~/.local/share/claude`; Codex and Pi: `~/.local/lib/node_modules`, the npm `--prefix "$HOME/.local"` target; Antigravity and Kimi: the directory their install script writes, which the worker confirms from the script and records). Unmanaged pairs are recorded `unmanaged: true` and not started.

### A3. Holding new launches during an update
- In `machine/service.js`, the handlers that launch a CLI for a new session (`POST /v1/sessions` and `/v1/native/sessions`, `:8271`) and for an aside turn (the aside-turn start route) check `harnessInstall.state(<provider>)` (`machine/lib/harness-install.js:14`) before launching. While it is `running`, they poll once a second, for at most 45 seconds, then launch as usual. The hub's aside-turn dispatch (`viewer/app/asides.js:323`) passes a 60-second timeout to `hub.call`, like session starts, so the wait does not mark the machine offline. This covers every hub path (new starts, fallback provider choices, live restarts, succession, replays, asides) and manual installs. No hub-side hold.
- New turns typed into an already running agent are not held: that program is already loaded in memory and a reinstall does not affect it.

### A4. What Settings shows
- Each installed program row per machine always shows its installed version (today `harnessRow` shows it only when not signed in; show it in both cases, e.g. "Signed in · 2.1.348").
- Below it, one of: "Updated <relative time> (<before> → <after>)", "Checked <relative time>, already current" (ok and before = after), "Last update failed <relative time>: <error>", "Updating…", "Waiting for its agents to finish" (enabled, due, not idle), or "Installed outside wheelchair; update it yourself" (unmanaged). Data comes from `harness-update.js` through `settings.describe`, as `harness_updates`.

### B1. Claude follows the newest model
- `connectors/claude/manifest.js` `models.pins`: light `haiku`, standard `sonnet`, heavy `opus`, critical `fable`, lead `opus`; then regenerate `connectors/registry.json` with `node connectors/export.js`. These already appear as "Latest <family>" options and are passed verbatim as `--model` (`connectors/claude/machine.js:386`).
- `codex/model.sh` keeps treating `haiku`/`sonnet`/`opus` as model values on the right of a pin line (they are `slotAliases` only as command arguments). Test: `claude.heavy = opus` → `model.sh claude heavy` prints `opus`.

### B2. One-time Claude pin migration
- New `codex/model.sh migrate`, called from `install.sh` right after `model.sh init` (`install.sh:168`). Under the existing pins lock it reads the active pins (`models.v2`, which `init` guarantees) and, for each `claude.<slot>` entry whose model equals the previous built-in default for that slot (sub-lead compares with the previous lead default), sets the family name, keeping effort: `claude-haiku-5-5`→`haiku`, `claude-sonnet-5-5`→`sonnet`, `claude-opus-5-5`→`opus`, `claude-fable-5-2`→`fable`. Writes through the existing `rendered`/`atomic_write`. Other providers' lines (including `gemini-third-party`) are untouched.
- It then writes the stamp file `<pins path>.migrated-latest` and does nothing when that file exists.

### B3. GPT follows minor releases
- New `codex/model.sh follow` command. It reads, decides and writes inside one `write()` pins lock (`codex/model.sh:594`), so a concurrent `set` or `skip` is never undone. It uses the existing GPT discovery (`visible_models`, `newer_first`, `model_parts`) and a state file `<pins path>.follow.json`: `{ "<slot>": { "last": "<model follow last saw on this slot>", "held": boolean } }`.
  - Slots: the GPT work tiers and lead, plus sub-lead only when it has its own entry (an inherited sub-lead keeps inheriting). Skip `none` and any model not shaped `gpt-<version>-<family>`.
  - For each slot, take its current model (explicit or default) and the **newest eligible** model: the newest listed, non-skipped model with the same family and major as the current model (or the current model itself if none is newer).
  - Held or not: with no state entry for the slot, it is following (`held: false`). If the current model differs from `last`, Collin changed it by hand: `held` becomes true unless the current model is the newest eligible one. If it equals `last`, `held` keeps its saved value.
  - If not held and the newest eligible model is newer than the current one, set the slot to it, keeping effort. A moved default slot becomes an explicit pin.
  - Save `last` as the slot's model after this run. Print one line per change.
  - A higher major is never applied; the existing heads-up still reports it.
- Fresh discovery: the GPT cache path (`codex/model.sh` `paths()`, `viewer/app/settings.js:655`) becomes the most recently modified of `$CODEX_HOME/models_cache.json` (or `~/.codex/models_cache.json`) and `~/.wheelchair/accounts/*/models_cache.json`, so a hub whose Codex runs under account homes still sees new models. One helper in `codex/model.sh` owns this choice; `settings.js` gets the path from it (via `show --json` or a `cache-path` command) instead of computing its own.
- `harness-update.js` runs `model.sh follow` (through `settingsStore.modelCommand`) once an hour when `agent_updates.enabled`, and bumps the `settings` revision when it printed a change. The switch covers program updates and GPT following; Claude "Latest" tiers are resolved by Claude Code, so they reach only the newest model the installed Claude Code knows; with the switch off, Claude Code stops updating and they stop moving (say so in the guide, matching A1's line).

### B4. Docs and routers
- `docs/guide/agents-and-models.md`: how Claude "Latest" tiers and GPT minor following work, and the off switch. Say that setting a GPT tier by hand to an older model keeps it there, that setting it to the newest model makes it follow again, and that skipping a model only stops tiers moving to it. `docs/guide/settings.md`: the new switch and status lines. `docs/guide/README.md`: index line if a new question is answered.
- `viewer/AGENTS.md`: row for `app/harness-update.js`. `codex/AGENTS.md`: `model.sh migrate`, `follow` and the cache-path rule.

### Owners
- Program update schedule, idle rule use and update state: `viewer/app/harness-update.js`; callers `hub.js` timer, `settings.describe`.
- Launch wait during an install: `machine/service.js` start handlers, using `harness-install.state`.
- Per-session busy predicate: `viewer/app/auto-update.js` (`sessionBusy`, `asideBusy`); callers `activeTurns`, `harness-update.js`.
- Managed check: machine harness status (`machine/service.js`), from manifest `install.managedPrefix`.
- `agent_updates` setting: `viewer/app/settings.js`; callers `harness-update.js`, Settings page.
- Claude migration, GPT follow and its state file, GPT cache path: `codex/model.sh`; callers `install.sh`, `harness-update.js`, `settings.js`.
- Default pins: the connector manifests; `connectors/registry.json` generated by `node connectors/export.js`.

### Not in this thread
- Programs that are not installed are never installed automatically.
- No rollback to an older program version.
- Kimi, Antigravity and OpenRouter model following.

### Validation
- `npm --prefix viewer test -- test/app-auto-update.test.js` — `activeTurns` unchanged after extracting `sessionBusy`/`asideBusy`.
- `npm --prefix viewer test -- test/app-harnesses.test.js` — extend: daily start (fake clock); skipped when a same-provider session on that machine is busy, including a session recorded as `hub` on the hub's configured machine; runs when the busy session is on another machine or provider; skipped when switched off, not installed, `recipe` false or unmanaged; finishing recorded after the setting is turned off and after a reload of the state file; a GET result with a different `started_at` is not taken as this attempt; a refused POST records a failure; any attempt unfinished after 20 minutes is closed as failed, also with no `job_started_at`; 24-hour retry.
- `npm --prefix viewer test -- test/app-settings.test.js` — `agent_updates` default true, saved via preferences, `settings` revision bump.
- `bash codex/test/run.sh` — extend: family names as pin values; `migrate` rewrites each old Claude default in `models.v2`, keeps effort and custom pins and `gemini-third-party`, writes the stamp and does nothing on a second run (also after a later `set`); `follow` on first run moves every slot to the newest eligible model, keeps effort, ignores higher majors and skipped models, leaves an inherited sub-lead unset; a slot set by hand to an older model stays there through later runs, also after a skip and a newer release; a slot set by hand to the newest eligible model follows the next release (including after skipping the model it was moved to and choosing the newest remaining one); a slot set by hand while the switch was off is judged the same way when it comes back on; cache path picks the newest of several homes.
- `bash machine/test/run.sh` — extend the existing harness status and session-start tests: `managed` flag; install POST reply carries `started_at`; a session start and an aside turn for a provider whose install job is running wait until it ends, and launch after 45 s if it does not.
- `npm --prefix viewer run test:browser -- test/app-harnesses.spec.js` — the switch, the always-shown version and each status line render.
- `bash install/test/run.sh` — install calls `model.sh migrate` after `init`.
- `node connectors/export.js --check` passes.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| D1 | Show the actual Claude model behind a "Latest" tier in Settings | Claude still uses the newest model; this is visibility only | planning | Read the model from Claude session transcripts (connectors/claude) and report it per tier; Decision 10 |
| D2 | Roll back a program update that breaks agent starts | Recipes install the vendor's current release, which is normally fine; a bad release is rare and fixed by the vendor | planning | Keep the previous version (Claude keeps old versions in ~/.local/share/claude/versions; npm needs a pinned reinstall) and revert after repeated launch failures |
| D4 | GPT minor following when Codex never runs on the hub | The hub's own or account-home Codex caches cover a hub that runs agents; remote-only Codex is uncommon | review-round-1 | Ask machines for their newest models_cache.json and merge |
| D3 | Smarter retry after a failed update (back off, notify after repeated failures) | A daily retry already recovers transient network failures | planning | Settings already shows the failure; a needs item after N failures |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A launch that arrives during an install lasting over 45 seconds proceeds and may fail to start | Needs a slow install and a launch in the same window; the failed start is reported by the existing start-failure handling | review-round-2 |

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** intent (gpt); mechanics (gemini / gemini-4-neon); cross-family: yes.

**Input:** `268b498bced5fee833da8daedd094864e2991103` (Spec as committed). **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | Update hold misses asides and live restarts; idle sessions take new turns | upheld (running sessions part declined: a loaded process is unaffected by reinstall) | A3 covers session starts, asides, live restarts |
| intent | blocking | GPT `.x` no-cache fallback guesses model ids | upheld | Redesigned: GPT follows by updating exact pins (Decision 11); no fallback needed |
| intent | blocking | Migration targets `models`, but `models.v2` is authoritative | upheld | B2 edits `models.v2` (Decision 12) |
| intent | major | Value-match migration may overwrite an explicit pin equal to the old default | declined | Collin approved exactly this rule on card 613c40ec ("Tiers still on the old built-in model move to Latest too"); his entries were copied by `init` from the legacy file, so explicit vs default cannot be told apart |
| intent | major | GPT discovery only reads the hub's `~/.codex` cache | upheld | B3 reads newest cache across `~/.codex` and account homes; remote-only Codex deferred (D4) |
| intent | major | Update can install a second copy while agents launch the old one | upheld | A2a managed check (Decision 13) |
| intent | major | GPT Standard default jumps major 5→6 | upheld | Moot after Decision 11: defaults unchanged, follow stays within the current major |
| intent | minor | Guide docs missing | upheld | B4 |
| mechanics | blocking | Migration has no effect on `models.v2` | upheld | Same as intent row 3 |
| mechanics | major | Comment marker is dropped by `rendered()` | upheld | Stamp file (B2) |
| mechanics | blocking | `.x` defaults crash heads-up parsing; skip does not suppress | upheld | Moot after Decision 11 |
| mechanics | blocking | Machine name `hub` vs configured name not canonicalized | upheld | Machine names rule at top of Spec |
| mechanics | blocking | `harnesses` revision domain does not exist | downgraded to minor | Only affects live refresh of the switch; fixed: use `settings` revision, `blockSlice` includes new data |
| mechanics | major | Version hidden on signed-in rows | upheld | A4 shows version always |
| mechanics | major | In-flight update stuck after restart or toggle off | upheld | A2 finishing runs every tick; 20-minute cutoff |
| mechanics | major | Hold location must precede Codex preflight | upheld | A3 names `preparePlacement` after `balancer.choose` |
| mechanics | major | GPT latest options/data contract unspecified | upheld | Moot after Decision 11 (no new options) |
| mechanics | major | Guide and router updates missing | upheld | B4 |
| mechanics | minor | Ignores `recipe` flag | upheld | A2 requires `recipe: true` |

### Round 2 — 2026-12-23

**Lanes:** intent (claude / claude-opus-5-5); mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `5f61ac2d038d067a14425735a3ed90c6cf65847e`. **Outcome:** unclean.

**Changed since Round 1:** diff `git diff 268b498bced5fee833da8daedd094864e2991103 5f61ac2d038d067a14425735a3ed90c6cf65847e -- docs/plans/agent-runtime-updates/PLAN.md`, Spec section. Summary: machine-name rule added; A1 revision and Settings slice; A2 finishing every tick, 20-minute lost-contact, `recipe` and managed requirements; new A2a managed check; A3 holds for session starts (in `preparePlacement`), asides and live restarts; A4 always shows version and new status lines; B2 Claude migration edits `models.v2` with a stamp file; B3 replaced: GPT follows minor releases by updating exact pins via `model.sh follow`, cache path picks newest of Codex homes; B4 docs and routers; Owners and Validation updated; Decisions 11–13; Deferred D4.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `follow` overrides GPT pins Collin set by hand | upheld | Decision 15: only tiers on the recorded newest move |
| intent | minor | `follow` makes an inherited sub-lead explicit | upheld | B3 skips an inherited sub-lead |
| intent | minor | Switch wording vs Claude Latest following | upheld | A1 line and B3 say what the switch covers |
| mechanics | major | Hold misses succession restarts | upheld | Decision 14: one machine-side wait covers every launch |
| mechanics | major | Hold misses fallback provider choice | upheld | Covered by Decision 14 |
| mechanics | major | Stale install result taken as this attempt | upheld | A2 `job_started_at` match; refused POST recorded as failure |
| mechanics | major | `follow` races a concurrent set/skip | upheld | B3 reads, decides and writes under one lock |
| mechanics | major | Inherited sub-lead written explicit | upheld | Same as intent row 2 |
| mechanics | minor | Harness status not live-refreshed | upheld | A4 data moves to `settings.describe`; starts and finishes bump the settings revision |

### Round 3 — 2026-12-23

**Lanes:** intent (claude / claude-opus-5-5); mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `f04d065ad8f7b0f3bbceea9a0651d80fc753f8c4`. **Outcome:** unclean.

**Changed since Round 2:** `git diff 6fd5aefd6d416ef88c7eed2928fd3179fde44c97 f04d065ad8f7b0f3bbceea9a0651d80fc753f8c4 -- docs/plans/agent-runtime-updates/PLAN.md`. Summary: A1 switch wording and data via `settings.describe`; A2 attempt evidence (`job_started_at`, refused POST, revision bumps); A3 replaced by a machine-side 45-second launch wait in the session-start and aside-turn handlers (Decision 14); A4 data source; B3 `follow` under one lock, state file `<pins>.follow.json`, held-back tiers stay (Decision 15), inherited sub-lead untouched; Owners and Validation updated; new Accepted Risk.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Switch line wrongly says Claude Latest follows when off | upheld | A1 line corrected |
| intent | minor | Equality rule stalls after the switch was off | upheld | Decision 16 (at-or-past rule) |
| intent | minor | State could record a skipped model | upheld | B3 records newest non-skipped |
| mechanics | major | Aside POST has a 5-second timeout | upheld | A3: aside dispatch uses 60 s |
| mechanics | major | Lost `job_started_at` leaves "Updating…" forever | upheld | A2: started_at in POST reply; any attempt unfinished after 20 min closes |
| mechanics | major | Untouched tier newer than the cache treated as held | upheld | Decision 16 |
| mechanics | minor | Version label not refreshed with update status | upheld | A1: refresh harness status when update data changes |

### Round 4 — 2026-12-23

**Lanes:** intent (claude / claude-opus-5-5); mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `b1532bc3c7193d3f5ff0b7ed57df09a1d728be01`. **Outcome:** unclean.

**Changed since Round 3:** `git diff 30434d20cdcf93fb5fb3719a4b9f2782f670ddc6 b1532bc3c7193d3f5ff0b7ed57df09a1d728be01 -- docs/plans/agent-runtime-updates/PLAN.md`. Summary: A1 switch line wording and harness status refresh on update change; A2 `started_at` in the install POST reply, every attempt unfinished after 20 minutes closes as failed; A3 aside dispatch timeout 60 s; B3 at-or-past held-back rule (Decision 16), records newest non-skipped; Validation updated; Decision 17.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | B3 still said Claude Latest follows regardless | upheld | B3 wording matches A1 |
| mechanics | major | Recorded newest can drop after a skip and release a held tier | upheld | Decision 18: entry never goes down |
| mechanics | minor | Null `job_started_at` could match an idle state | upheld | A2 requires a saved non-null value |
| mechanics | minor | Same B3/A1 wording mismatch | upheld | Same as intent row |
| mechanics | minor | `machine/API.md` contract for the new `started_at` | upheld | A2 names the API.md update |

### Round 5 — 2026-12-23

**Lanes:** intent (claude / claude-opus-5-5); mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `529ece4c24fc21458f49bc87e30c03d6a9b9fb39`. **Outcome:** unclean.

**Changed since Round 4:** `git diff e2535370d708e4d88e2ff1dfb9a5b394bbfab289 529ece4c24fc21458f49bc87e30c03d6a9b9fb39 -- docs/plans/agent-runtime-updates/PLAN.md`. Summary: B3 Claude wording matches A1; B3 recorded newest never goes down (Decision 18); A2 attempt match needs a saved non-null `job_started_at`; `machine/API.md` contract update; Validation case for hold-then-skip; new Accepted Risk.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | High-water mark blocks resuming after skip-and-select-newest | upheld | Cut: per-tier held state replaces the family high-water mark (Decision 19) |
| mechanics | minor | Hold-then-skip test can pass with old code | upheld | Validation rewritten for per-tier state |
| intent | minor | Skip after follow moved a tier leaves it stuck; docs silent | upheld | Decision 19 resolves it; B4 guide text says how holding and resuming work |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- Pending review decision (round 5): split offer for B3 "GPT follows minor releases" (upheld majors in rounds 3, 4 and 5; no other part in round 5). Proposed child: "GPT tiers follow new minor models", depends on this thread, carries B3, Decisions 11, 15, 16, 18, 19 and Deferred D4. Card: 8340af87-ca3e-0d06-4f93-3b82fd4a14cd.

- Round 3 unclean: third unclean round since Collin's last decision; soft check-in pending before round 4. Needs card: d4a64c1e-f1d9-0fea-e89c-cb25fcb5495f.
