---
slug: agent-runtime-updates
status: verifying   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# Keep agent programs up to date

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
| 20 | Scope cut: no automatic model switching. Drop GPT following (B3), the Claude default-pin change and migration (B1, B2), and Deferred D1 and D4. Program updates stay. Supersedes Decisions 6, 7, 10, 11, 15, 16, 18 and 19. IDEA.md What, Why, What good looks like and Not doing updated. (card 35d7bacb-8716-9326-b792-fc3a8b3a66a2) | Collin: "all i want is support for the models, auto switching doesn't mean much to me right now"; then "Yes, cut it down". The split offer (card 8340af87) was retracted as moot. | idea-change |
| 21 | No Claude model discovery: new Claude models are picked with "Latest <family>" or by typing the exact name in the tier's Other field, which Settings already supports (`viewer/pages/settings.js:713`). | Both already work once Claude Code is current; a named list entry would need a model source Claude Code doesn't expose. | defaulted |
| 22 | Program updates cover every installable program on every machine: Claude Code, Codex, Antigravity, Kimi Code and Pi (OpenRouter). Collin confirmed he wants all providers. Replaces the model-following half of Decision 4, which Decision 20 dropped. | Collin: "i'd like this for the other providers too". | user |
| 23 | Decision 5's "resolved model line" is superseded by Decision 20: the visible change is the version and update status lines only. No designer still holds. | Round 6: the model line went with the scope cut. | review-round-6 |

## Spec

Program updates only. Nothing switches a model automatically.

```mermaid
flowchart TD
  T[Hub timer, every minute] --> F[Finish any recorded attempt: match job_started_at, or close after 20 min]
  T --> E{Updates switched on?}
  E -- no --> X[Start nothing]
  E -- yes --> P[Each reachable machine x installed provider with a recipe]
  P --> D{Last attempt over 24 h ago, wheelchair-managed, no install running, no busy agent of that provider there?}
  D -- no --> W[Wait for a later tick]
  D -- yes --> S[POST machine install route, save job_started_at]
  S --> M[Machine runs the install recipe]
  M --> L[New session or aside launches of that provider wait up to 45 s]
  M --> R[Result recorded; Settings shows version and status]
```

Machine names: everywhere below, a machine is identified by its canonical configured name. Session and thread records may say `hub`; convert with the same lookup `balancer.machineNameOf` uses (`viewer/app/balancer.js:127`, `hub.state.resolveMachine`) before comparing with `hub.machines()` keys or harness status keys.

### A1. Setting
- New hub setting `agent_updates: { enabled: boolean }`, default `true`, in `viewer/app/settings.js` (load, normalize, describe), saved through the existing `PUT /settings/preferences` route (`viewer/app/routes.js:866`) like `auto_update`. Saving it bumps the existing `settings` revision.
- Settings → AI providers → Harnesses block (`viewer/pages/settings.js`): one switch "Keep agent programs updated", line "Updates each program wheelchair installed, once a day when none of its agents is mid-turn, so new models work when you pick them. Programs installed some other way are left alone." `settings.describe` includes `agent_updates` and `harness_updates` (A4), and `blockSlice('harnesses', d)` includes both, so the block live-refreshes through the existing settings revision poll. When `harness_updates` changes, the page also calls its existing harness status refresh (`refreshStatus`), so the installed-version label matches. When off, nothing new is scheduled; an update already running finishes and is recorded; the manual Install button is unchanged.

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
- The machine harness status already resolves the executable it launches (`machine/lib/harness-install.js:118-124` pattern; status in `machine/service.js:7460`). Add to each provider's status `managed: boolean`: true when the resolved executable's real path is inside the location that provider's recipe installs to. Each connector manifest's `install` block gains `managedPrefix` (Claude: `~/.local/share/claude`; Codex and Pi: `~/.local/lib/node_modules`, the npm `--prefix "$HOME/.local"` target; Antigravity and Kimi: the directory their install script writes, which the worker confirms from the script and records). Unmanaged pairs are recorded `unmanaged: true` and not started. Regenerate `connectors/registry.json` with `node connectors/export.js` after the manifest change.

### A3. Holding new launches during an update
- In `machine/service.js`, the handlers that launch a CLI for a new session (`POST /v1/sessions` and `/v1/native/sessions`, `:8271`) and for an aside turn (the aside-turn start route) check `harnessInstall.state(<provider>)` (`machine/lib/harness-install.js:14`) before launching. While it is `running`, they poll once a second, for at most 45 seconds, then launch as usual. The hub's aside-turn dispatch (`viewer/app/asides.js:323`) passes a 60-second timeout to `hub.call`, like session starts, so the wait does not mark the machine offline. This covers every hub path (new starts, fallback provider choices, live restarts, succession, replays, asides) and manual installs. No hub-side hold.
- New turns typed into an already running agent are not held: that program is already loaded in memory and a reinstall does not affect it.

### A4. What Settings shows
- Each installed program row per machine always shows its installed version (today `harnessRow` shows it only when not signed in; show it in both cases, e.g. "Signed in · 2.1.348").
- Below it, one of: "Updated <relative time> (<before> → <after>)", "Checked <relative time>, already current" (ok and before = after), "Last update failed <relative time>: <error>", "Updating…", "Waiting for its agents to finish" (enabled, due, not idle), or "Installed outside wheelchair; update it yourself" (unmanaged). Data comes from `harness-update.js` through `settings.describe`, as `harness_updates`.

### B. Docs and routers
- `docs/guide/agents-and-models.md`: that wheelchair keeps the programs current, and how to switch to a new model per provider: Claude by "Latest <family>" or its exact name in Other; GPT, Kimi and OpenRouter from the listed models or Other; Antigravity only from models its catalog lists (a program update alone is not enough there). `docs/guide/settings.md`: the new switch and status lines. `docs/guide/README.md`: update the matching index entries.
- `viewer/AGENTS.md`: row for `app/harness-update.js`. (`codex/model.sh` is unchanged.)

### Owners
- Program update schedule, idle rule use and update state: `viewer/app/harness-update.js`; callers `hub.js` timer, `settings.describe`.
- Launch wait during an install: `machine/service.js` start handlers, using `harness-install.state`.
- Per-session busy predicate: `viewer/app/auto-update.js` (`sessionBusy`, `asideBusy`); callers `activeTurns`, `harness-update.js`.
- Managed check: machine harness status (`machine/service.js`), from manifest `install.managedPrefix`.
- `agent_updates` setting: `viewer/app/settings.js`; callers `harness-update.js`, Settings page.

### Not in this thread
- Programs that are not installed are never installed automatically.
- No rollback to an older program version.
- Any automatic model switching; model lists and default pins are unchanged.

### Validation
- `npm --prefix viewer test -- test/app-auto-update.test.js` — `activeTurns` unchanged after extracting `sessionBusy`/`asideBusy`.
- `npm --prefix viewer test -- test/app-harnesses.test.js` — extend: daily start (fake clock); skipped when a same-provider session on that machine is busy, including a session recorded as `hub` on the hub's configured machine; runs when the busy session is on another machine or provider; skipped when switched off, not installed, `recipe` false or unmanaged; finishing recorded after the setting is turned off and after a reload of the state file; a GET result with a different `started_at` is not taken as this attempt; a refused POST records a failure; any attempt unfinished after 20 minutes is closed as failed, also with no `job_started_at`; 24-hour retry.
- `npm --prefix viewer test -- test/app-settings.test.js` — `agent_updates` default true, saved via preferences, `settings` revision bump.
- `bash machine/test/run.sh` — extend the existing harness status and session-start tests: `managed` flag; install POST reply carries `started_at`; a session start and an aside turn for a provider whose install job is running wait until it ends, and launch after 45 s if it does not.
- `node connectors/export.js --check` — registry matches the manifests.
- `npm --prefix viewer run test:browser -- test/app-harnesses.spec.js` — the switch, the always-shown version and each status line render.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| D2 | Roll back a program update that breaks agent starts | Recipes install the vendor's current release, which is normally fine; a bad release is rare and fixed by the vendor | planning | Keep the previous version (Claude keeps old versions in ~/.local/share/claude/versions; npm needs a pinned reinstall) and revert after repeated launch failures |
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

### Round 6 — 2026-12-23

**Lanes:** intent (claude / claude-opus-5-5); mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `6d1315a0dfb88b8f6a92960902fdf3bc50d75dd4`. **Outcome:** clean.

**Changed since Round 5:** `git diff 902bf9f563286f30d67fbba9c9f87fab9d6b25c3 6d1315a0dfb88b8f6a92960902fdf3bc50d75dd4 -- docs/plans/agent-runtime-updates/`. Summary: scope cut (Decision 20, idea-change): IDEA.md rewritten to program updates only, no automatic model switching; Spec B1–B3 removed (no Claude default change or migration, no GPT follow); A1 switch wording; B docs; Owners, Not in this thread and Validation trimmed; Deferred D1 and D4 removed; Decisions 21–22. Round 5's per-tier follow rework is gone with B3.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Decision 5 still names a resolved model line | upheld | Decision 23 |
| intent | minor | Decisions 21/22 out of order | upheld | Reordered |
| mechanics | minor | Registry regeneration lost with the cut | upheld | A2a and Validation |
| mechanics | minor | Same as intent row 1 | upheld | Decision 23 |
| mechanics | minor | Switch copy omits the managed rule | upheld | A1 line |
| mechanics | minor | Model-switch docs not provider-specific | upheld | B docs |
| mechanics | minor | Guide index update made conditional | upheld | B docs |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Machine: install POST returns started_at, manifest managedPrefix + `managed` status flag (A2 reply, A2a) | machine/service.js (install route, harness status), machine/lib/harness-install.js, machine/API.md, machine tests, connectors/*/manifest.js install block, connectors/contract.js, connectors/registry.json | standard (gpt / gpt-6.1-terra) | wc-41e2110e3239-worker-3 | `bash machine/test/run.sh`; `node connectors/export.js --check` | done |
| T2 | Hub groundwork: agent_updates setting, sessionBusy/asideBusy, usage managed pass-through, aside 60 s timeout (A1 hub, A3 aside) | viewer/app/{settings,auto-update,asides,usage,routes}.js (scoped), viewer/test/app-{auto-update,settings}.test.js + usage/aside test files | standard (gpt / gpt-6.1-terra) | wc-41e2110e3239-worker-4 | `npm --prefix viewer test -- test/app-auto-update.test.js test/app-settings.test.js` | done |
| T3 | Settings page switch, always-shown version and status lines; guide docs (A1 page, A4, B) — after T4 | viewer/pages/settings.js, viewer/test/app-harnesses.spec.js, docs/guide/{agents-and-models,settings,README}.md | standard (gpt / gpt-6.1-terra) | wc-41e2110e3239-worker-10 | `npm --prefix viewer run test:browser -- test/app-harnesses.spec.js` | done |
| T4 | Hub scheduler harness-update.js: daily start, finishing, state, describe data (A2, A4 data) — after T2 | viewer/app/harness-update.js, hub.js waitTimer line, settings.js describe, viewer/AGENTS.md row, viewer/test/app-harnesses.test.js | standard (gpt / gpt-6.1-terra) | wc-41e2110e3239-worker-8 | `npm --prefix viewer test -- test/app-harnesses.test.js` | done |
| T5 | Machine launch wait up to 45 s while that provider installs (A3) — after T1 | machine/service.js session-start and aside-turn handlers, their machine tests | standard (gpt / gpt-6.1-terra) | wc-41e2110e3239-worker-9 | `bash machine/test/run.sh` | done |
| T6 | Remediation 1 G1: app-settings.spec.js asserts the old harness state label | viewer/test/app-settings.spec.js | standard (gpt / gpt-6.1-terra) | sub-lead | `npm --prefix viewer run test:browser -- test/app-settings.spec.js` | done |

## Log

- Settled (round 5, Decision 20): split offer for B3 "GPT follows minor releases" (upheld majors in rounds 3, 4 and 5; no other part in round 5). Proposed child: "GPT tiers follow new minor models", depends on this thread, carries B3, Decisions 11, 15, 16, 18, 19 and Deferred D4. Card: 8340af87-ca3e-0d06-4f93-3b82fd4a14cd, retracted as moot after the scope cut.

- Round 3 unclean: third unclean round since Collin's last decision; soft check-in pending before round 4. Needs card: d4a64c1e-f1d9-0fea-e89c-cb25fcb5495f.
- 2026-12-23 — Build started. Decomposed into T1 (machine), T2 (hub), T3 (page + docs, after T2). Check Once Built: none. T2 brief settles a `waiting` state field and a derived `status` per entry for the page.
- 2026-12-23 — T1 and T2 first attempts (worker, worker-2, gpt-6.1-terra) returned no changes; worker-2 said it judged the task too large and stopped. Rewritten briefs, same tier: T1 split into T1 (managed, started_at) + T5 (launch wait); T2 split into T2 (setting, busy predicate, pass-throughs) + T4 (scheduler). Briefs now forbid stopping early for budget.
- 2026-12-23 — T2 accepted (band: scout; no scout model available, read by the sub-lead): commit 1caf4df23, 113/113 in app-auto-update, app-settings, app-harnesses, app-asides re-run by the sub-lead.
- 2026-12-23 — worker didn't report its choices; I listed 3.
- 2026-12-23 — Choice: T2, viewer/app/routes.js preferences route: agent_updates validated like auto_update (only `enabled`, boolean, else 400 "invalid agent_updates") and echoed in the PUT reply.
- 2026-12-23 — Choice: T2, viewer/app/auto-update.js: sessionBusy/asideBusy wrap the original condition in Boolean() so they return true/false.
- 2026-12-23 — Choice: T2, tests: managed pass-through and aside timeout tests added to existing app-harnesses and app-asides tests rather than new tests.
- 2026-12-23 — T4 attempt 1 (worker-5, c468c5a22) sent back, same tier, rewritten brief: harness-update.js copied balancer.machineNameOf instead of calling it (named shortcut 1); the 20-minute close ran before the job match, so a finished job seen late was recorded as lost; split Antigravity provider keys were not mapped to the physical provider; no aside busy test; mutation checks incomplete. Replacing on the same branch was refused ("required native launch unavailable", worker-6/7), so attempt 2 (worker-8) restores c468c5a22's files and applies the fixes.
- 2026-12-23 — T1 accepted (band: scout; no scout model available, read by the sub-lead): commit fad970478; sub-lead re-ran `bash machine/test/run.sh` (exit 0), `node connectors/export.js --check` (exit 0), harness-install + connectors-contract (20/20).
- 2026-12-23 — Choice: T1, machine/service.js: `managed` is added at the status publication step (`managedStatus`), not inside `cliStatus`, to keep internal status shapes.
- 2026-12-23 — Choice: T1, machine/service.js managedStatus: resolves the executable with `command -v <binary>`, falling back to `install.fallbackPath` for `fallback` lookup, mirroring harness-install's post-install lookup rather than sharing it.
- 2026-12-23 — Choice: T1, connectors/agy/manifest.js: managedPrefix `~/.local/bin` (installer's TARGET_DIR); connectors/kimi/manifest.js: `~/.kimi-code` (installer default KIMI_INSTALL_DIR; an env override is not followed).
- 2026-12-23 — Choice: T1, machine/test/harness-install.test.js: managed covered via the existing isolated service fixture with a symlink into the prefix and a regular executable outside it.
- 2026-12-23 — T4 accepted (band: scout; no scout model available, read by the sub-lead): commits f23f7dc9d + 0b9b66e51 (merged in c6408123d). Worker did not run per-test mutation checks; the sub-lead ran 11 mutations of harness-update.js (busy, canonical machine, split provider, job match, 24 h, finish order, managed, enabled, recipe, 20-min deadline, refused POST) and each failed at least one named test; restored; 130/130 in app-harnesses, app-settings, app-auto-update, app-asides.
- 2026-12-23 — worker didn't report its choices; I listed 4.
- 2026-12-23 — Choice: T4, viewer/app/harness-update.js: ticks run inside `hub.state.queued` on the state file; describe and each tick re-read the file.
- 2026-12-23 — Choice: T4, viewer/app/harness-update.js: finishing records the machine's `finished_at` when present rather than the hub's tick time.
- 2026-12-23 — Choice: T4, viewer/app/harness-update.js: `unmanaged` is recorded only when the pair is otherwise due and eligible, and cleared when the machine later reports managed.
- 2026-12-23 — Choice: T4, tests: scenarios grouped into parameterised tests driven by `hub.state.now` and a fake `hub.client.passThrough`.
- 2026-12-23 — T5 accepted (band: scout; no scout model available, read by the sub-lead): commit 65b9d4432; sub-lead re-ran `bash machine/test/run.sh` (1979 pass, 0 fail). Aside wait keys on the body's `provider`, which is the physical provider (machine/lib/aside-turns.js uses connectors.byProvider on it).
- 2026-12-23 — Choice: T5, machine/service.js: test-only wait limit is the constructor option `installWaitLimitMs` (ms).
- 2026-12-23 — Choice: T5, machine/service.js: the session wait resolves the provider via `connectors.manifest(input.cli).provider`; the last poll sleeps only until the deadline.
- 2026-12-23 — T3 accepted (band: scout; no scout model available, read by the sub-lead): commit 26af1e1a8; sub-lead re-ran `npm --prefix viewer run test:browser -- test/app-harnesses.spec.js` (40 passed). Status-line tests seed the real `harness-updates.json` and the switch saves through the real preferences route; harness status rows still use the spec's existing page.route stub.
- 2026-12-23 — Choice: T3, viewer/pages/settings.js: the version follows a middle dot on signed-out installed rows too ("Installed · 0.9.0").
- 2026-12-23 — Choice: T3, viewer/test/app-harnesses.spec.js: status-line tests use an invalid `finished_at` so the relative time renders as a stable "never".
- 2026-12-23 — Choice: T3, viewer/test/app-harnesses.spec.js: version assertions folded into the existing five-rows test; the six status lines are one parameterised test.
- 2026-12-23 — Choice: T3, viewer/pages/settings.js: the update status line renders only for installed rows; the switch is a row-line above the machine picker in the Harnesses block.
- 2026-12-23 — All tasks done; integrated Spec validation passed on 717cb9a5e (COMPLETION.md). Status verifying.
- 2026-12-23 — Verification attempt 1 PASS (gemini-4-neon, no gaps). Full run on fdfae59f7 failed: viewer-browser (app-settings.spec.js:1285 expects the pre-T3 label "Installed 1") and machine (folder-tools-run.test.js, 1 fail, not reproduced in 3 reruns). REMEDIATION-1.md: G1 → T6; G2 carried as a retry command.
- 2026-12-23 — T6 done by the sub-lead because the repair worker start was refused ("repair task refused", 4 attempts incl. after fixing the Lane cell); lead approved option (b). Commit b8b1a40be (test-only, Cause in message); `npm --prefix viewer run test:browser -- test/app-settings.spec.js` 140 passed, 1 skipped.
- 2026-12-23 — Verification attempt 2: first verifier (verifier-2) BLOCKED by its check environment (no Playwright, single-commit checkout, machine-suite call limit); replaced in the same slot with a brief naming those limits (verifier-3): PASS on 02794c76d, no gaps, no rare paths. Full run on 02794c76d passed (all suites exit 0); G2 did not recur.
