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

Line references are to the tree after Remediation 1 (`3141803fb` and later plan-only commits).

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Native project-lead `thread` returns a compact overview through the authenticated project-lead route; machine-selected variant, ordinary callers unchanged | this run | `machine/lib/native/special.js:55` (own description), `:145` (sends `thread-overview`); `viewer/app/project-lead-actions.js:131-135` (read path), `:264`, `:338`, `:347` | `machine/test/project-lead-delegation.test.js:895`; `viewer/test/app-project-lead-parity.test.js:1452` (CLI `thread` unchanged) |
| CLI `thread <id>` and assistant reads keep their contracts | this run (refactor only) | `viewer/app/assistant-actions.js:84` `threadRow`, `:101` `threadDetail` (moved code); thread branch output unchanged | `viewer/test/app-project-lead-parity.test.js:1452`; existing suites `project-lead.test.js`, `app-chat.test.js` |
| Prioritize identity, status, waiting card IDs/summaries, lead status, verified unopened-stub context and attachments; bounded projection with omission/clipping markers; link to full thread; < 512 KiB well-formed UTF-8 clipped at character boundaries | this run | `viewer/app/project-lead-overview.js:7-21` (limits, 450 KiB), `:28` `clipChars`, `:40` `clipBytes`, `:174` `overview`, peer history `:245-251` (newest 10, text clipped to 500, `omitted.peer_log`), byte guard `:267-297` | `viewer/test/app-project-lead-parity.test.js:1228`, `:1341`, `:1358`, `:1676`, `:1696`, `:1713` (tests 1, 5, 6, 21-23) |
| Bounded time: status lookups share one budget (also inside `listThreads`); the read does not queue behind the project action fence | this run (Remediation 1) | `viewer/app/project-lead-overview.js:174` onward (`raceStatus`); `viewer/app/routes.js:1200-1202` (`options.currentStatus`); `viewer/app/project-lead-actions.js:131-135` | `viewer/test/app-project-lead-parity.test.js:1548`, `:1573` (tests 16, 17) |
| Up to 30 recent items only from an existing bounded, already-parsed public chat projection, proved current in memory; no full collection, cold transcript or sent-spill read, no new cache | this run | `viewer/app/project-lead-overview.js:73` `cachedEntries` (exact keys: compact latest gzip/identity, then plain gzip/identity; the first entry that passes every proof is used (Remediation 2), via `viewer/app/chat-cache.js:429` `chatCacheKey`, also used by `conditionalChat`), `:87` `decodeBody`, `:101` `checkEntry`, `:128-170` `cachedHistory` (expiry, snapshot identity and the existing `isDynamicProofCurrent`, `viewer/app/chat-cache.js:317`) | `viewer/test/app-project-lead-parity.test.js:1260`, `:1276`, `:1326`, `:1483`, `:1497`, `:1509`, `:1522`, `:1596`, `:1620`, `:1640` (tests 2, 3, 4, 11-14, 18, 19, 20) |
| Mark history partial or unavailable; a fresh read includes details once a safe projection exists; page link not presented as complete history | this run | `viewer/app/project-lead-overview.js:69` (`unavailable` with `not-loaded`/`stale`/`timed-out`), `:128-170` (`complete`/`partial`, `source`; a live lead gives `partial` with `reason: 'as-of'` and `as_of`, `:159-170` (Remediation 3; `as_of` from `provedAt` since Remediation 5); no passing entry gives `timed-out`, `stale` or `not-loaded`), `note` field in `overview` | `viewer/test/app-project-lead-parity.test.js:1276`, `:1535`, `:1640`, `:1743`, `:1763`, `:1777`, `:1804` (tests 3, 15, 20, 24-27) |
| Preserve existing eligibility of pre-import messages; project scope and sanitization on every call including cached data | this run | `cachedHistory` applies the cutoff only with `policy.filterImported` and `policy.cleanChat` per item; `overview` calls `policy.target` and `policy.include` | `viewer/test/app-project-lead-parity.test.js:1385`, `:1471` (tests 7, 10) |
| Follow-update scope for the overview equals `thread` | this run | `viewer/app/project-lead-actions.js:264`; `machine/service.js:8809` (read-only allowlist) | `viewer/test/app-project-lead-parity.test.js:1410`; `machine/test/project-lead-delegation.test.js:976`, `:1008` |
| Native escalation surface exposes only question, needs, resolve, retract; others rejected locally; machine-derived identity | this run | `machine/lib/native/tools.js:14`, `:65-66`, `:89` (project-lead list), `:281` (local kind guard), `:462-468` (validate, delivery_id, route `cards`) | `machine/test/project-lead-delegation.test.js:756`, `:771` |
| Confirmed close returns target and outcome; queued/unconfirmed never claim closed; duplicate returns already-recorded with target and delivery id; hub failure or timeout returns unconfirmed, not a tool error | this run (+ Remediation 1) | `machine/lib/native/tools.js:584` `projectLeadCardResult`, `:600` `projectLeadCardDelivery`, `:621`, `:720` | `machine/test/project-lead-delegation.test.js:785`, `:838`, `:876`, `:889` |
| Delegated follow update posts visible question/needs; later turn closes; read-only/quiet/out-of-scope denials kept | this run (tool) / pre-existing (admission) | native tool above; admission in `machine/service.js` cards route project-lead branch (about `:8597-8611`), `viewer/app/cards.js:292-326` | `machine/test/project-lead-delegation.test.js:933` |
| Six actions discovered and forwarded through scoped dispatch | pre-existing (declarations, `78e4ad997`); this run (dispatch tests) | `machine/lib/native/special.js:60-84` | `machine/test/project-lead-delegation.test.js:911` |
| Compare machine revision and fresh tool listing with affected session; record builds and results; recovery handoff | this run (sub-lead check, no code) | — | "Live tool-list check" below |
| Update project-lead tool contract, guide entry and index | this run | `protocol/app/project-lead.md:105`, `:109`; `docs/guide/assistant-and-project-lead.md:77`, `:79`, `:117`; `docs/guide/projects-and-tools.md:53`; `docs/guide/README.md:92`, `:96` | cited lines checked by sub-lead; line counts unchanged |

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
| 1 | T1/T1b (task-owned), re-proven after Remediation 1 | Pass. `thread-overview 3` (`viewer/test/app-project-lead-parity.test.js:1276`) goes through `projectLeadActions.dispatch` (the authenticated route's function). With the transcript route stalled, it returns waiting card IDs and `history.status: 'unavailable'` within 5 s and makes zero transcript calls. Then the real `GET .../chat?compact=1` route with `accept-encoding: gzip` completes, and a fresh overview contains the recent messages with `history: {status: 'complete', source: 'compact'}`. With the transcript route stalled again, the warm cached page is still used from memory with no transcript request. Test 16 (`:1548`) holds the plan-status lookup and test 17 (`:1573`) holds the project action fence; both still return waiting IDs and the history marker inside the injected budgets. The default budgets (3 s history plus 2 s status) leave margin under the 10 s native deadline. |

### Live tool-list check (read-only, 2026-12-23 about 02:20 PST)

- `wheelchair-machine.service` active since 2026-12-23 01:08:08 PST (PID 2630829, `/home/collin/projects/personal/wheelchair/machine/service.js`). The canonical reflog shows HEAD moved to `3fffafc33` at 01:08:08 (`pull --ff-only`). The service reports `version` as `git rev-parse HEAD` at start (`machine/service.js:637`). `3fffafc33` contains parity commit `78e4ad997` (2026-12-19 02:17).
- Canonical `machine/lib/native/` has no file changed since 01:15:25 (`find -newermt` empty); the canonical worktree is clean apart from `docs/plans/model-pins/graphs/run.json`.
- Live native project-lead session: runner PID 2637354 (child of the machine service), `agy acp` 2637361, tool client 2637404, started 01:15:26 with a `project-lead` handle. Its MCP `tools/list` is computed from `available('project-lead')` at client start (`machine/lib/native/tool-client.js:9-10`) from those same files.
- Fresh listing: `tool-client.js` with `{"mode":"project-lead"}`, `initialize` + `tools/list` → 45 tools, including `wheelchair_project_lead_board_group`, `_board_move`, `_save_idea`, `_memory_save`, `_memory_correct`, `_edit_stub`. Dispatch of all six is covered by `project-lead-delegation.test.js:854`.
- Not observable: Antigravity's own loaded tool list inside that session, and the session that originally reported the missing tools (it may predate the 01:08 service restart).
- Conclusion: no evidence of a stale service or session at check time, so the existing implementation is kept. Nothing was restarted.
- Conditional recovery (only if a project lead still lacks a tool; every step that restarts a service or session needs Collin's authorization first): (1) check that the canonical clone is at or after `78e4ad997` (`git -C /home/collin/projects/personal/wheelchair merge-base --is-ancestor 78e4ad997 HEAD`); (2) if it is behind, and with authorization, update it with `git pull --ff-only` and run `./install.sh` from the canonical clone. On a systemd machine the installer itself restarts the viewer and machine services (`install.sh:477-481`), so no separate restart is needed. If the clone is current but the service started before it was updated, with authorization restart the machine service with `systemctl --user restart wheelchair-machine`; (3) with authorization, restart that running project lead so it gets a fresh tool client: press **Restart** in that project lead's chat popup, or select it on **Agents** and press **Restart lead**, then **Confirm restart** (`docs/guide/agents-and-models.md:13-15`). **Restart lead** on a thread page applies only to a lead that has already stopped; (4) check again by asking the project lead to list its tools, or by running the fresh-listing command above and comparing. After this build merges and installs, step (3) is also needed before a running native project lead sees `wheelchair_card` and the overview `thread`.

### Full run and later checks

Verification attempt 6 (verifier `wc-11075c7c41de-verifier-6`, gpt) passed on `a63d514b74c9f09ec9a98ff4d11a873cb4b84ae4`. The full run tested `f7a417ddf9223e6a75e61ccc6dda2b870e509821`, which differs from it only by one PLAN.md Log line.

The first full run, `bash test-support/full-run.sh <scratch>/fullrun-f7a417ddf`, had `machine exit 1`. Three machine files failed under parallel load: `machine/test/service.test.js`, `machine/test/screen.test.js` and `machine/test/switch-http.test.js`. This branch changes none of them; its only machine-side change in their area is one allowlist line in `machine/service.js`. Rerun alone with `bash machine/test/run.sh` on those three files, they gave exit 0, 227 passed and 0 failed.

The full run was then repeated on the same commit (cached passing files were reused):

```
$ bash test-support/full-run.sh <scratch>/fullrun2-f7a417ddf
commit f7a417ddf9223e6a75e61ccc6dda2b870e509821
suite viewer-browser exit 0 seconds 0
suite viewer-node exit 0 seconds 11
suite machine exit 0 seconds 56
suite test-support exit 0 seconds 43
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 1
```

In the first run of this commit, `viewer-browser` (653 s), `viewer-node` (263 s) and `test-support` (62 s) all exited 0. Every later commit on this branch changes only `docs/plans/`.

## Known gaps / residual risks

- Recent history in the overview depends on an existing valid page cache entry; a cold or changed thread reports `unavailable` until a page read completes. This follows the Spec.
- The overview's cache check is in memory only (expiry, snapshot identity, `isDynamicProofCurrent`); it never reads transcripts or the sent spill, so a parsed transcript evicted from hub memory makes history `unavailable` (`stale`) until the next page read.
- A running native project lead keeps its old tool list until restarted.

## Remediation rounds

### Remediation 1 (verification attempt 1, FAIL, 7 gaps; see REMEDIATION-1.md)

| Gap | Fix | Commit(s) |
|-----|-----|-----------|
| 1. Overview missed the deadline behind `listThreads`' status lookup and the action fence | `listThreads` takes `options.currentStatus`; the overview passes a status lookup raced against one shared budget; `thread-overview` skips the action fence and still goes through admission (R1a) | 172ac414f, 67a37fcbe, 13a8fa4a9 (merged in 8551a0f2f) |
| 2. Cache validation could start cold transcript or sent-spill reads | Validation is in memory only: expiry, snapshot identity and `isDynamicProofCurrent`; `validateCachedEntry` is no longer called (R1a) | 172ac414f, a25ab0487 |
| 3. An unconfirmed close showed as a generic tool error | Project-lead card 5xx, deadline, oversize or unreadable answers return `{ok:false, status:'unconfirmed', card, delivery_id}`; a session abort still throws (R1b) | 1334ba3e6 (merged in 31434e319) |
| 4. Guide implied the thread page has the complete history | Guide wording names the import limit (R1c) | 67e20c19a (merged in 9c160b3df) |
| 5. Recovery steps put authorization after the installer | Authorization precedes every restart step; the installer's own restarts are cited (`install.sh:477-481`) | cd8c9d694, 2b7f6e302 |
| 6. Guide index not updated | Two "Includes ..." notes in `docs/guide/README.md:92`, `:96` (R1c) | 67e20c19a |
| 7. Slow tests: multi-megabyte stress input and real timeout wait | Unicode fixture under 1 MB that still trips the byte guard; the real default-budget wait is replaced by constant assertions (R1a) | cba2919bd |

Guide `Source:` references shifted by R1a were remapped with a difflib line map from `31434e319` and spot-checked (`docs/guide/threads.md`, `stubs.md`, `projects-and-tools.md`, `agents-and-models.md`, `assistant-and-project-lead.md`).

Validation on `3141803fb` (code identical to `cba2919bd`):

```
$ npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js   (at cba2919bd)
exit 0
# tests 315
# pass 315
# fail 0

$ node --test machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js   (at 3141803fb)
# tests 117
# pass 117
# fail 0
```

Break-it checks, from the R1a and R1b reports: removing the `listThreads` status option fails test 16; restoring the fence fails test 17; ignoring `isDynamicProofCurrent` fails test 18; restoring `validateCachedEntry` fails tests 3 and 18 (the verifier's `/transcript?tail=1` request); R1b's three breaks each fail their intended tests.

### Remediation 2 (verification attempt 2, FAIL, 4 gaps; see REMEDIATION-2.md)

| Gap | Fix | Commit(s) |
|-----|-----|-----------|
| 1. A stale compact entry hid a fresh plain entry | The overview tries all four exact keys in order and uses the first that passes every in-memory proof. The proofs share one history budget. If none passes, it reports `timed-out`, `stale` or `not-loaded` (R2a) | 8a4622c9e (merged in dc22c6c14), tests dae7e58e2 |
| 2. `peer_log` dropped with no omission marker | The overview carries the cleaned row's `peer_log`: newest 10 entries, text clipped to 500 code points, `omitted.peer_log`, `clipped` naming `peer_log.text`. The byte guard drops peer entries after queued texts and before non-waiting cards (R2a) | 8a4622c9e, dae7e58e2 |
| 3. Native tool description promised "full detail" from the url | The description points to `wc.js project-lead thread <id>` for full detail; the url opens the thread page with the history available there | bae7b89d1, cc6ce4adc |
| 4. Recovery steps named the wrong restart control | **Restart** in the popup or Agents **Restart lead**, then **Confirm restart** | 2ce56401d |

The R2a tests were applied from the worker's patch: its 121 appended lines were read in full, and the resulting sha256 `b2a656076303b39ff0f9758930f9750ec59edf80b933f6a15a9760b105af8007` matched. The guide Source line now reads `project-lead-overview.js:100-157` (73b9f4e8e).

```
$ npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js   (at dae7e58e2)
exit 0
# tests 320
# pass 320
# fail 0

$ node --test machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js   (at cc6ce4adc)
# tests 117
# pass 117
# fail 0
```

Break-it checks, from the R2a report: stopping at the first existing entry fails test 19. Giving each proof the full budget fails test 20 (2007 ms against 1000 ms), and so does reporting `not-loaded` when entries existed. Omitting, mis-slicing, not clipping, or reading uncleaned `peer_log` fails tests 21 and 22. Dropping cards before peer history, or the newest peer entry first, fails test 23.

### Remediation 3 (verification attempt 3, FAIL, 2 gaps; see REMEDIATION-3.md)

| Gap | Outcome | Commit(s) |
|-----|---------|-----------|
| 1. Admission waits on the calling lead's own thread lock before the overview budgets start | Rare path, recorded in PLAN.md Accepted Risks #1 (round `verification-3`). Every native project-lead action had this wait before this change; the verifier produced it by holding the lock by hand | cd95e200a |
| 2. Cached history labelled `complete` while a live transcript may have advanced | When the thread has a live lead, cached history is `{status:'partial', source, reason:'as-of', as_of}`. `as_of` is the oldest `lastRead` among the live leads' transcript store entries, and is left out when any is missing. The byte guard keeps both fields, and an ended lead still gives `complete`. No machine call is added, since a freshness probe would reread the changed transcript in full (`machine/service.js:6216-6226`). The protocol (`protocol/app/project-lead.md:105`) and the guide (`docs/guide/assistant-and-project-lead.md:77`) say the messages may be behind (R3a) | 75fcc961a, 57beda2f5, 69d2f778b (merged in bfa0846c5), tests 490e86f8a |

The R3a test patch (10 assertions updated, tests 24-27 added) was read in full; `git apply --check` was clean, and the resulting sha256 `66e520498d4b9acea64d02ac13ae02a78d8f127551c8b70393524fd4e7d70ce4` matched. The guide index (`docs/guide/README.md:92`) already names the quick thread read.

```
$ npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js   (at 490e86f8a)
exit 0
# tests 324
# pass 324
# fail 0
```

Break-it checks, from the R3a report:

- Disabling the live-lead branch fails 11 tests: 3, 10-12, 14, 15, 18, 19, 24, 26 and 27.
- Setting `as_of` to the call time fails the same 11.
- Counting ended leads as live fails test 25.
- Dropping `reason` and `as_of` in the byte guard fails test 27.

### Remediation 4 (verification attempt 4, FAIL, 2 gaps; see REMEDIATION-4.md)

| Gap | Outcome | Commit(s) |
|-----|---------|-----------|
| 1. Plan-slug discovery in `listThreads` can delay the overview | Rare path (a hung local git or filesystem), recorded in PLAN.md Accepted Risks #2, round `verification-4`; the lead agreed | 6cb221100 |
| 2. The history proof's delegation lookup rescanned every thread record | The lead ruled it must-fix. `listThreads` passes its raw scanned rows to `options.onPollingThreads` (`viewer/app/routes.js:1169-1172`). The overview keeps them (`viewer/app/project-lead-overview.js:188-193`) and passes them through `isDynamicProofCurrent`'s new `options.pollingThreads` (`viewer/app/chat-cache.js:315-321`) to `publicForTarget(hub, id, { threads })` (`viewer/app/project-delegation.js:481-490`). Candidate project leads are still re-read fresh, and the delegation key comparison is unchanged. Without rows, history is `unavailable`/`not-loaded` (`viewer/app/project-lead-overview.js:128-129`). Existing callers are unchanged (R4a) | 4dcbad9a3, f85c1469a (merged in 6ee6d8446), plus the worker's patches applied by the sub-lead |

The worker's patches for `routes.js`, `chat-cache.js` and both test files were read in full. Each passed `git apply --check`, and the resulting sha256 matched the worker's (`b6131846…`, `31cebc07…`, `fca1773e…`, `06d9f0be…`). Guide `Source:` lines shifted by R4a were remapped with a difflib line map from `eef671178` (threads.md, stubs.md, projects-and-tools.md, agents-and-models.md, assistant-and-project-lead.md).

Tests:

- `viewer/test/app-project-lead-parity.test.js:1851` (28): with 20 unrelated threads, the proof makes 0 scans and 0 polling-file reads. Before the fix it made 1 scan and 23 reads.
- `:1870` (29): a delegation added, updated or stopped after caching gives `stale`.
- `:1896` (30): a project-lead row with no polling facts is still re-read, and only project-lead rows are re-read.
- `viewer/test/app-project-delegation.test.js:2343` (31): with rows passed in, the result matches the scanning lookup and makes no scan.

```
$ npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js   (after the R4a patches)
exit 0
# tests 328
# pass 328
# fail 0
```

Break-it checks, from the R4a report:

- If `publicForTarget` ignores the given rows, tests 28 and 31 fail (the probe counts 1 scan and 23 file reads).
- If the proof skips the delegation key when rows are given, test 29 fails.
- If candidates with missing facts are skipped, test 30 fails.

### Remediation 5 (verification attempt 5, FAIL, 2 gaps; see REMEDIATION-5.md)

| Gap | Outcome | Commit(s) |
|-----|---------|-----------|
| 1. A failed transcript refresh advanced `as_of` | This is the second fix attempt for the REMEDIATION-3 gap. Transcript store entries now carry `provedAt`, which is set only when a machine reply confirmed the entry: the unchanged reply, a tail reply with an equal end, a tail append, an older-end reply, or a full parse (`viewer/app/chat.js:270-273`, `:287-297`, `:320`, `:347`). Fallbacks, the no-gen empty receipt and the ended-session shortcut never set it. `as_of` is the oldest `provedAt` among the live leads' entries (`viewer/app/project-lead-overview.js:159-170`). `lastRead` (eviction) is unchanged (R5a) | db62cf0e3, ce119a07d (merged in 18e7ba918), tests applied from the worker's patches |
| 2. Decompression and parsing run outside the history timer | Rare path, recorded in PLAN.md Accepted Risks #3 (round `verification-5`) | e5980ed98 |

The R5a test patches were read in full and applied. The resulting sha256 values matched the worker's: `494751553ea9…2859` for `app-chat.test.js` and `7d0de4c1996b…c327` for `app-project-lead-parity.test.js`. Guide `Source:` lines shifted by R5a were remapped with a difflib line map.

Tests:

- `viewer/test/app-project-lead-parity.test.js:1931` (32, the verifier's probe): a failed refresh five seconds later keeps the same items and the same `as_of`.
- `:1950` (33): a later confirmed unchanged read advances `as_of`, and so does a confirmed read after an appended line.
- `viewer/test/app-chat.test.js:639`: `provedAt` advances on an unchanged reply. A failed read advances `lastRead` only.
- The `asOfHistory` helper now reads `provedAt`.

```
$ npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js   (after the R5a patches)
exit 0
# tests 331
# pass 331
# fail 0
```

Break-it checks, from the R5a report:

- The overview reading `lastRead` makes tests 26, 32 and 33 fail.
- Dropping `provedAt` from the unchanged branch makes test 33 and the app-chat case fail.
- Setting `provedAt` in the trailing fallback makes tests 32, 33 and the app-chat case fail.
