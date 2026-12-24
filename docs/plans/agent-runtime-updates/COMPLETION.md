---
slug: agent-runtime-updates
date: 2026-12-23
implemented-by: "standard (gpt / gpt-6.1-terra) for T1–T5; sub-lead claude-opus-5-5"
verified-by:
  - round: 1
    lane: verifier (gemini / gemini-4-neon)
    checks: standard (gpt / gpt-6.1-terra)
  - round: 2
    lane: verifier (gemini / gemini-4-neon)
    checks: standard (gpt / gpt-6.1-terra); T6 by the sub-lead (claude-opus-5-5)
---

# Completion Report — Keep agent programs up to date

Written for a hostile reviewer: every claim checkable, no claim without evidence.

Build tip at writing: `717cb9a5ec133d6dcd360c274e83fed707ff21e8`. Check Once Built: none in the plan. Prior Work: none (no `pre-existing` items).

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Machine names canonicalised before comparing | this run | `viewer/app/harness-update.js:22` (`machineNameOf`, exported at `viewer/app/balancer.js:457`), used at `:25-26` | `viewer/test/app-harnesses.test.js:406` ("busy hub alias") |
| A1 `agent_updates` setting, default true, normalize | this run | `viewer/app/settings.js:109`, `:397` | `viewer/test/app-settings.test.js:1234` |
| A1 saved via `PUT /settings/preferences`, bumps `settings` revision | this run | `viewer/app/routes.js:879-883`, reply `:987` | `viewer/test/app-settings.test.js:1234` |
| A1 `describe` includes `agent_updates` and `harness_updates` | this run | `viewer/app/settings.js:876` | `viewer/test/app-settings.test.js:1234`, `:1248` |
| A1 Settings switch and its line | this run | `viewer/pages/settings.js:3363-3370` | `viewer/test/app-harnesses.spec.js:70` |
| A1 `blockSlice('harnesses')` includes both; `refreshStatus` on `harness_updates` change | this run | `viewer/pages/settings.js:254`, `:187` | covered indirectly by spec `:92` (status lines render from the settings payload) |
| A2 `harness-update.js` owns schedule and state; `tick` on the 60 s waitTimer | this run | `viewer/app/harness-update.js:17`; `viewer/app/hub.js:198` | `viewer/test/app-harnesses.test.js:403` |
| A2 finishing every tick regardless of setting; `job_started_at` match | this run | `viewer/app/harness-update.js:30-40` | `app-harnesses.test.js:414` (after switch off and state reload), `:417` (different `started_at` ignored) |
| A2 20-minute close, with or without `job_started_at`; real result preferred when matched | this run | `viewer/app/harness-update.js:38` | `app-harnesses.test.js:417`, `:426` |
| A2 starting conditions: enabled, reachable, switched on, installed, `recipe: true`, 24 h, not running, managed, idle | this run | `viewer/app/harness-update.js:45-53` | `app-harnesses.test.js:406` (4 busy cases), `:410` (disabled, uninstalled, no recipe, unmanaged), `:420` (24 h), `:429` (busy aside), `:432` (Antigravity split key) |
| A2 `sessionBusy` / `asideBusy` extracted unchanged, `activeTurns` uses them | this run | `viewer/app/auto-update.js:5-9`, `:20-21` | `viewer/test/app-auto-update.test.js:124` and the existing activeTurns tests |
| A2 start: record before POST, refused POST failure, save `job_started_at` | this run | `viewer/app/harness-update.js:54-56` | `app-harnesses.test.js:403`, `:420` |
| A2 install POST reply carries `started_at`; `machine/API.md` | this run | `machine/lib/harness-install.js:50`; `machine/service.js:8126-8128`; `machine/API.md:60` | `machine/test/harness-install.test.js` (install routes test, `started_at` equality) |
| A2 state file `harness-updates.json`, atomic write, unreadable = empty; revision bumps | this run | `viewer/app/harness-update.js:9-12`, `:28-29` | `app-harnesses.test.js:414`, `app-settings.test.js:1248` |
| A2a manifest `install.managedPrefix`; contract; registry regenerated | this run | `connectors/{claude,codex,agy,kimi,pi}/manifest.js` install block; `connectors/contract.js:101`; `connectors/registry.json` | `node connectors/export.js --check`; `machine/test/connectors-contract.test.js` |
| A2a `managed` in machine harness status | this run | `machine/service.js:7540`, `:7572-7585` | `machine/test/harness-install.test.js:31-39` (symlink into prefix true; executable outside false; missing false) |
| A2a hub passes `managed` through | this run | `viewer/app/usage.js:870` | `viewer/test/app-harnesses.test.js` (managed true/false/missing loop in the cached-status test) |
| A3 machine launch wait (sessions, native sessions, aside turns), 1 s poll, 45 s limit | this run | `machine/service.js:551-559`, `:8253`, `:8308` | `machine/test/service.test.js:3358` |
| A3 hub aside dispatch 60 s timeout | this run | `viewer/app/asides.js:323` | `viewer/test/app-asides.test.js` (routes test asserts `timeout === 60000`) |
| A4 version always shown | this run | `viewer/pages/settings.js:3283` | `viewer/test/app-harnesses.spec.js` five-rows test ("Signed in · 2.1.0") |
| A4 status lines (updated, current, failed, updating, waiting, unmanaged) | this run | `viewer/app/harness-update.js:13-15` (status), `viewer/pages/settings.js:3284-3292`, `:3342` | `viewer/test/app-harnesses.spec.js:92` (six cases) |
| B docs: agents-and-models, settings, README index | this run | `docs/guide/agents-and-models.md:105-109`, `docs/guide/settings.md:71-77`, `docs/guide/README.md:68`, `:201` | read by the sub-lead |
| B `viewer/AGENTS.md` row | this run | `viewer/AGENTS.md:58` | read by the sub-lead |

## Deviations from plan

- State entries carry one extra field, `waiting`, written by `tick` when every start condition holds except idle; `describe` derives a `status` field from the entry. Both were settled in the T2/T4 briefs so the page renders without re-deriving the schedule rules (Log, 2026-12-23).
- Kimi's `managedPrefix` is the installer's default `~/.kimi-code`; an install made with `KIMI_INSTALL_DIR` set elsewhere reads as unmanaged.
- Antigravity's `managedPrefix` is `~/.local/bin` (the installer's `TARGET_DIR`), so any `agy` executable placed directly there counts as managed.

## Routers

- `viewer/AGENTS.md`: new row for `app/harness-update.js` (scheduled agent program updates, idle checks and update state).
- No other router named a file whose ownership moved.

## Validation evidence

All run by the sub-lead on the integrated build `717cb9a5ec133d6dcd360c274e83fed707ff21e8`:

```
$ node connectors/export.js --check
exit 0

$ npm --prefix viewer test -- test/app-auto-update.test.js test/app-harnesses.test.js test/app-settings.test.js test/app-asides.test.js
# tests 130
# pass 130
# fail 0
exit 0

$ bash machine/test/run.sh
# tests 1981
# pass 1979
# fail 0
# skipped 2
exit 0

$ npm --prefix viewer run test:browser -- test/app-harnesses.spec.js
  40 passed (1.1m)
exit 0
```

Mutation check of `viewer/app/harness-update.js` (sub-lead, on the T4 branch, restored after): each of 11 deliberate breaks (busy check, machine canonicalisation, split-provider mapping, job match, 24 h, finish-before-deadline order, managed, enabled, recipe, 20-minute deadline, refused POST) failed at least one named test in `viewer/test/app-harnesses.test.js`.

### Full run and later checks

Attempt 1's full run on `fdfae59f7` failed (see Remediation 1). Passing full run, on the verified commit `02794c76d` after verification attempt 2 passed (`summary.txt`, unedited):

```
commit 02794c76d57a2913bd74ef02d9c903f3105610a2
suite viewer-browser exit 0 seconds 98
suite viewer-node exit 0 seconds 13
suite machine exit 0 seconds 9
suite test-support exit 0 seconds 51
suite sensitivity exit 0 seconds 1
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
```

No failures to confirm on main. Focused checks on later commits: None (the full run's commit is the verified one).

## Known gaps / residual risks

- Accepted Risk (plan): a launch during an install lasting over 45 s proceeds and may fail to start.
- `managedStatus` (`machine/service.js:7572`) runs `command -v` once per CLI on each status poll.
- The status-line browser tests use an invalid `finished_at`, so the relative-time text asserted is "never"; real timestamps go through the same `ago()` helper used by the wheelchair-update section.

## Remediation rounds

### Remediation 1

Full run on `fdfae59f7` failed (REMEDIATION-1.md). G1: `viewer/test/app-settings.spec.js` asserted the pre-A4 harness label; fixed by the sub-lead in `b8b1a40be` (the repair worker start was refused), updating `:1285`, `:1295`, `:1312`, `:1314`, `:1319`.

```
$ npm --prefix viewer run test:browser -- test/app-settings.spec.js
  1 skipped
  140 passed (1.3m)
exit 0
```

G2: `machine/test/folder-tools-run.test.js` failed once in the full run; on `fdfae59f7` it passed alone twice (32/32) and in a whole `bash machine/test/run.sh` rerun (exit 0). Carried as a retry command for attempt 2.

