---
slug: thread-11075c7c41de
date: 2026-12-23
implemented-by: "top (guarded build launch), claude-opus-5-5: T1, T1b, T2, T3; sub-lead (claude-opus-5-5): machine/service.js:8809 allowlist line and enabling the read-only relay test"
verified-by: []
---

# Completion Report — Fix native project-lead tools

Written for a hostile reviewer: every claim checkable, no claim without evidence.
Comparison commit (merge-base with origin/main): `3fffafc3365caa8c00986da6c9c7173a1315a2f0`.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Native project-lead `thread` returns a compact overview through the authenticated project-lead route; machine-selected variant, ordinary callers unchanged | this run | `machine/lib/native/special.js:55` (own description), `:145` (sends `thread-overview`); `viewer/app/project-lead-actions.js:259`, `:333`, `:342` | `machine/test/project-lead-delegation.test.js:838`; `viewer/test/app-project-lead-parity.test.js:1438` (CLI `thread` unchanged) |
| CLI `thread <id>` and assistant reads keep their contracts | this run (refactor only) | `viewer/app/assistant-actions.js:84` `threadRow`, `:101` `threadDetail` (moved code), thread branch unchanged in output | `app-project-lead-parity.test.js:1438`; existing suites `project-lead.test.js`, `app-chat.test.js` |
| Prioritize identity, status, waiting card IDs/summaries, lead status, verified unopened-stub context and attachments; bounded projection with omission/clipping markers; link to full thread; < 512 KiB well-formed UTF-8, clipped at character boundaries | this run | `viewer/app/project-lead-overview.js:7-21` (limits, 450 KiB), `:28` `clipChars`, `:40` `clipBytes`, `:134-232` `overview` incl. byte guard `:220` | tests 1, 5, 6 at `app-project-lead-parity.test.js:1221`, `:1327`, `:1344` |
| Up to 30 recent items only from an existing bounded, already-parsed public chat projection, validated within budget; no full collection, no cold reads, no new cache | this run | `project-lead-overview.js:71` `cachedEntry` (exact keys: compact latest gzip/identity, then plain gzip/identity, via `viewer/app/chat-cache.js:427` `chatCacheKey`, also used by `conditionalChat` at `:448`), `:84` `decodeBody`, `:93-131` `cachedHistory` (existing `validateCachedEntry` raced against 3 s budget via `within` `:49`) | tests 2, 3, 4, 11, 12, 13, 14 (`:1250`, `:1266`, `:1312`, `:1469`, `:1483`, `:1495`, `:1508`) |
| Mark history partial or unavailable; a fresh read includes details once a safe projection exists; page link not presented as complete history | this run | `project-lead-overview.js:67` (`unavailable` with reason `not-loaded`/`stale`/`timed-out`), `:131` (`complete`/`partial`, `source`), `note` field in `overview` | tests 3, 15 (`:1266`, `:1521`) |
| Preserve existing eligibility of pre-import messages; project scope and sanitization on every call including cached data | this run | `cachedHistory` applies cutoff only with `policy.filterImported` and `policy.cleanChat` per item; `overview` calls `policy.target` and `policy.include` | tests 7, 10 (`:1371`, `:1457`) |
| Follow-update scope for the overview equals `thread` | this run | `viewer/app/project-lead-actions.js:259`; `machine/service.js:8809` (read-only allowlist) | `app-project-lead-parity.test.js:1396`; `machine/test/project-lead-delegation.test.js:913`, `:945` |
| Native escalation surface exposes only question, needs, resolve, retract; others rejected locally; machine-derived identity | this run | `machine/lib/native/tools.js:14`, `:65-66`, `:89` (project-lead list), `:281` (local kind guard), `:462-468` (validate, delivery_id, route `cards`) | `project-lead-delegation.test.js:756`, `:771` |
| Confirmed close returns target and outcome; queued/unconfirmed never claim closed; duplicate returns already-recorded with target and delivery id | this run | `machine/lib/native/tools.js:584-594` `projectLeadCardResult`, `:703` | `project-lead-delegation.test.js:785` |
| Delegated follow update posts visible question/needs; later turn closes; read-only/quiet/out-of-scope denials kept | this run (tool) / pre-existing (admission) | native tool above; admission `machine/service.js` cards route project-lead branch (~`:8597-8611`), `viewer/app/cards.js:292-326` | `project-lead-delegation.test.js:876` |
| Six actions discovered and forwarded through scoped dispatch | pre-existing (declarations, `78e4ad997`); this run (dispatch tests) | `machine/lib/native/special.js:60-84` | `project-lead-delegation.test.js:854` |
| Compare machine revision and fresh tool listing with affected session; record builds and results; recovery handoff | this run (sub-lead check, no code) | — | "Live tool-list check" below |
| Update project-lead tool contract and guide entry | this run | `protocol/app/project-lead.md:105`, `:109`; `docs/guide/assistant-and-project-lead.md:77`, `:79`, `:117`; `docs/guide/projects-and-tools.md:53` | cited lines checked by sub-lead; line counts unchanged |

## Deviations from plan

- New tests live in `viewer/test/app-project-lead-parity.test.js` (all overview tests) and `machine/test/project-lead-delegation.test.js` (all native tool, relay and six-action tests), not spread across `project-lead.test.js`, `app-project-delegation.test.js` and `native-runner.test.js`. Workers' whole-file edit tool cannot safely rewrite those large files; the lead approved the placement. The existing native-runner parity test is unchanged and passes.
- Recent history is available only when a thread page read (or another compact-latest or plain chat read) of this thread has completed since the last thread change without pending sends, and its cache entry is still valid within the 3 s budget. Otherwise `history.status: 'unavailable'` with a reason. This is the Spec's "existing safe projection" rule; the overview never warms the cache itself.
- T3 corrected two older guide citations of the blank `protocol/app/project-lead.md:110` to `:111`.

## Routers

`viewer/AGENTS.md:101`: new row for `app/project-lead-overview.js` (bounded native project-lead thread overview), added by the sub-lead beside `app/project-lead-actions.js`. No ownership moved between directories.

## Validation evidence

Commands run by the sub-lead on the integrated branch (code identical from `cfd78822b` to HEAD, plan-file commits only after).

```
$ node --test machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js
# tests 114
# pass 114
# fail 0

$ npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js
viewer exit 0
ok 60 - thread-overview 3. stalled history returns waiting IDs in time, and the thread page gzip compact read then supplies recent messages
# tests 213
# pass 213
# fail 0

$ node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node --test viewer/test/*.test.js   (at 508302278, same code)
exit 0
# tests 3603
# pass 3603
# fail 0
# cancelled 0

$ bash machine/test/run.sh   (at 508302278, same code)
# tests 1977
# pass 1974
# fail 1
not ok 1243 - focus failure after a new window opens still returns a successful run   (machine/test/screen.test.js:266, "call not logged: xdotool windowfocus")
$ node --test machine/test/screen.test.js
exit 0
# tests 48
# pass 47
# fail 0
# skipped 1
```
`screen.test.js` and the screen code are untouched by this branch (`git diff --name-only 3fffafc33 HEAD` has no screen paths); the failure did not reproduce alone.

Extra check: removing `'thread-overview'` from `machine/service.js:8809` makes `project-lead-delegation.test.js:945` fail (`# pass 0 # fail 1`); restored.

Picker (`node test-support/pick-tests.js --base 3fffafc33`) selects: viewer-node (run above), `npm --prefix viewer run test:browser`, `bash machine/test/run.sh` (run above), `python3 -m unittest discover -s secret-helper/test`, `bash secret-helper/test/install-test.sh`. Browser and secret-helper suites are left to the verifiers and the full run.

### Check Once Built

| # | Owner | Result |
|---|-------|--------|
| 1 | T1/T1b (task-owned) | Pass. `thread-overview 3` (`app-project-lead-parity.test.js:1266`) goes through `projectLeadActions.dispatch` (the authenticated route's function). With the transcript route stalled, it returns waiting card IDs and `history.status: 'unavailable'` within 5 s and makes zero transcript calls; a default-budget run with stalled validation returns `timed-out` in about 3 s (< 10 s). Then the real `GET .../chat?compact=1` route with `accept-encoding: gzip` completes, and a fresh overview contains the recent messages with `history: {status: 'complete', source: 'compact'}`. Passing on HEAD (above). |

### Live tool-list check (read-only, 2026-12-23 about 02:20 PST)

- `wheelchair-machine.service` active since 2026-12-23 01:08:08 PST (PID 2630829, `/home/collin/projects/personal/wheelchair/machine/service.js`). The canonical reflog shows HEAD moved to `3fffafc33` at 01:08:08 (`pull --ff-only`). The service reports `version` as `git rev-parse HEAD` at start (`machine/service.js:637`). `3fffafc33` contains parity commit `78e4ad997` (2026-12-19 02:17).
- Canonical `machine/lib/native/` has no file changed since 01:15:25 (`find -newermt` empty); the canonical worktree is clean apart from `docs/plans/model-pins/graphs/run.json`.
- Live native project-lead session: runner PID 2637354 (child of the machine service), `agy acp` 2637361, tool client 2637404, started 01:15:26 with a `project-lead` handle. Its MCP `tools/list` is computed from `available('project-lead')` at client start (`machine/lib/native/tool-client.js:9-10`) from those same files.
- Fresh listing: `tool-client.js` with `{"mode":"project-lead"}`, `initialize` + `tools/list` → 45 tools, including `wheelchair_project_lead_board_group`, `_board_move`, `_save_idea`, `_memory_save`, `_memory_correct`, `_edit_stub`. Dispatch of all six is covered by `project-lead-delegation.test.js:854`.
- Not observable: Antigravity's own loaded tool list inside that session, and the session that originally reported the missing tools (it may predate the 01:08 service restart).
- Conclusion: no evidence of a stale service or session at check time, so the existing implementation is kept. Nothing was restarted.
- Conditional recovery (only if a project lead still lacks a tool; every step that restarts a service or session needs Collin's authorization first): (1) check that the canonical clone is at or after `78e4ad997` (`git -C /home/collin/projects/personal/wheelchair merge-base --is-ancestor 78e4ad997 HEAD`); (2) if it is behind, and with authorization, update it with `git pull --ff-only` and run `./install.sh` from the canonical clone. On a systemd machine the installer itself restarts the viewer and machine services (`install.sh:477-481`), so no separate restart is needed. If the clone is current but the service started before it was updated, with authorization restart the machine service with `systemctl --user restart wheelchair-machine`; (3) with authorization, restart that project lead's session from its thread (Restart) so it gets a fresh tool client; (4) check again by asking the project lead to list its tools, or by running the fresh-listing command above and comparing. After this build merges and installs, step (3) is also needed before a running native project lead sees `wheelchair_card` and the overview `thread`.

### Full run and later checks

Not yet run; the full run starts after the verifiers pass.

## Known gaps / residual risks

- Recent history in the overview depends on an existing valid page cache entry; a cold or changed thread reports `unavailable` until a page read completes. This follows the Spec.
- `validateCachedEntry` can itself issue conditional transcript reads; the overview stops waiting after 3 s but the abandoned validation keeps running in the background (its rejection is caught).
- A running native project lead keeps its old tool list until restarted.

## Remediation rounds
