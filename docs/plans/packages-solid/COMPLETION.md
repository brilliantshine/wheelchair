---
slug: packages-solid
date: 2026-11-30
implemented-by: "standard / gpt-6.1-terra (T1, T2, T3, T4); light / gpt-6-luna (T1b, T3b); sub-lead claude-opus-5-5 (shared helpers ownedHere and memberLink)"
verified-by:
  - round: 1
    lane: verifier / gemini-4-neon
    checks: standard / gpt-6.1-terra, light / gpt-6-luna
  - round: 2
    lane: verifier / gemini-4-neon
    checks: standard / gpt-6.1-terra, light / gpt-6-luna
---

# Completion Report — Make feature packages solid

Written for a hostile reviewer: every claim checkable, no claim without evidence.

All rows are origin `this run`. Plan has no Prior Work items. Comparison commit: `5da8a1e047a2f2c12109e51ce1b116adeee7e3ce` (merge-base with origin/main).

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 "owned here" helper | this run | `viewer/app/packages.js:12` (`ownedHere`), `:16` (`memberLink`) | used by every test below |
| S1 file format v4; v1–v3 read as before; slug null only with stage `package` | this run | `viewer/app/handoff.js:19-20`, `:25`, `:29`, `:33` (package fields), `:95` (export writes v4) | `app-handoff.test.js` "v4 package exports refresh owned outcomes…"; existing v1–v3 import tests in `app-handoff-import.test.js` |
| S1 coordinator export: package record, outcomes refreshed only from owned members | this run | `viewer/app/handoff.js:97-105` | `app-handoff.test.js` "v4 package exports refresh owned outcomes and preserve away outcomes and member links" |
| S1 member export `package_of` from coordinator here else `package_of_info` | this run | `viewer/app/handoff.js:106`, `viewer/app/packages.js:16-23` | same test (second-hop case) |
| S1 coordinator stopping point `package` | this run | `viewer/app/handoff.js:159` (`stageFor`), `:174` (`exportReason`), `viewer/app/handoff-import.js:43` | `app-handoff-import.test.js` "slugless coordinator import and retry…"; `app-handoff.spec.js` "slugless coordinator exports through the Export button" |
| S1 multi-repo coordinators stay unexportable | this run (unchanged path) | `viewer/app/handoff.js:190` (multi-repo refusal before any stage check) | existing multi-repo export tests in `app-handoff.test.js` |
| S1 slug-less coordinators: hub status refresh, export, import, Undo send no slug; machine status/inspect accept missing slug | this run | `viewer/app/hub.js:371`; `viewer/app/handoff.js:195`; `viewer/app/handoff-ops.js:28`, `:30`, `:98`; `machine/service.js:2373`, `:2408` | `app-handoff.test.js` "slugless coordinator exports…"; `machine/test/service.test.js` (slug-less status/inspect assertions); browser Export-button spec |
| S1 import keeps links in `handoff_op`; create sets fields; v4 advance replaces; v1–v3 advance keeps; repository stored | this run | `viewer/app/handoff-ops.js:16` (`package_fields`), `:103-107` | `app-handoff-import.test.js` "v4 creates package links and advances replace them; v3 preserves them", "slugless coordinator import and retry preserve carried package; cancel preserves existing links" |
| S1 catching up: recompute after import/undo; recompute saves `finished_at` with no lead | this run | `viewer/app/handoff-ops.js:125-134` (`catchUp`), `:138`, `:162`, `:166`; `viewer/app/packages.js:45-53` | `app-handoff-import.test.js` "import of last merged member recomputes its coordinator"; `app-packages.test.js` "roadmap preserves carried outcomes and recompute saves without a lead" |
| S1 imported member's lead context line | this run | `viewer/app/threads.js:212` | `app-packages.test.js` "imported member lead receives package context" |
| S1 roadmap saves keep outcomes | this run | `viewer/app/packages.js:111` | `app-packages.test.js` "roadmap preserves carried outcomes…" |
| S2 item states incl. `away`, `owned` in status listing; needs use merged state | this run | `viewer/app/packages.js:24-35`, `:91` | `app-packages.test.js` "away outcomes and ownership drive prerequisites", "carried merge allows opening a dependent part" |
| S2 member side: events only from owned members | this run | `viewer/app/packages.js:59`, `:61`, `:69` | `app-packages.test.js` "handed-off members and coordinators send no member events" |
| S2 member chip "on another machine", unlinked; sidebar top-level row when no coordinator record | this run | `viewer/pages/thread.js:328`; `viewer/pages/threads.js:92`, `:162` | `app-packages.spec.js` "away packages and collapse survive reload", "member chip waits for coordinator summary before deciding ownership" |
| S2 "On another machine" label in roadmap, sidebar, Agents tree | this run | `viewer/pages/thread.js:1785`; `viewer/pages/threads.js:117-118`; `viewer/pages/agents.js:52` | `app-packages.spec.js` "away packages and collapse survive reload" |
| S2 coordinator actions on away member refused; `package open` membership check | this run | `viewer/app/packages.js:79`, `:119-126` | `app-packages.test.js` "away actions and mismatched member links are refused" |
| S2 merge of away part via `gh pr list --repo`; member export sets coordinator repository | this run | `viewer/app/threads.js:643-660`; `viewer/app/handoff.js:251-260` | `app-packages.test.js` "away merge polling records and announces the last part; unknown repository skips gh"; `app-handoff.test.js` "slugless coordinator exports and member export records repository on coordinator", "member export resolves before a held coordinator lock…" |
| S2 archiving a coordinator: away members never block | this run | `viewer/app/threads.js:271` | `app-packages.test.js` "coordinator archive ignores away parts and stamps archive time" |
| S3 collapsed package groups in `localStorage` | this run | `viewer/pages/threads.js:21-22`, `:105-108` | `app-packages.spec.js` "away packages and collapse survive reload" |
| S4 `buildAgents` keeps archived coordinators with lead record, `archived: true` | this run | `viewer/app/agents.js:71`, `:135` | `app-agents.test.js` "archived packages with leads remain in the agents payload" |
| S4 `archived_at` set on archive, cleared on unarchive | this run | `viewer/app/threads.js:321`, `:298`, `:316`; `viewer/app/handoff-ops.js:114` | `app-packages.test.js` "coordinator archive ignores away parts and stamps archive time" |
| S4 Agents page "Archived packages (N)" section, order, read-only, Archived tag, double-click, `?lead=` | this run | `viewer/pages/agents.js:6`, `:148-150`, `:162-167`, `:204`, `:222`, `:272` | `app-packages.spec.js` "archived packages are ordered and read only" |
| S5 coordinator.md rules 6, 7, 8 and imported coordinator line | this run | `protocol/app/coordinator.md` rule 6 (:38), rule 7 (:56-62), rule 8 (:63-76, imported line :76) | read by T4 and sub-lead scout; `protocol-rules.test.js` passes (no assertion on this text) |
| S5 lead.md Imported threads stage `package` | this run | `protocol/app/lead.md` Imported threads section, `:1147` | as above |
| S5 machine/API.md slug optional | this run | `machine/API.md:70`, `:72`, `:113` | read |
| S5 guide: handoffs.md, threads.md, agents-and-models.md, README.md | this run | `docs/guide/handoffs.md:7`, `:21`, "What does “On another machine” mean in a package?" section; `docs/guide/threads.md`; `docs/guide/agents-and-models.md`; `docs/guide/README.md` | read |

## Deviations from plan

- Export of a member stamps the coordinator's `package.repository` best effort, queued on the coordinator's lock after the member's lock is released (not awaited), so a member export cannot deadlock against `package open` (T1b).
- `exportReason` skips the merged-card and closed-PR refusals for coordinators (they have no PR of their own).
- Machine `status`/`inspect` without a slug return `idea_status: null`, `plan_status: null`, `map_committed: false` ("empty" in the Spec).
- The member chip shows plain "Part of <title>" until the package summaries load, then decides between link and "on another machine"; a failed summaries request is retried at the next poll silently (T3b).
- The pollMerged away check covers coordinators owned here and not archived (Spec: "each coordinator here").
- Guide citations for code built in this run name files/functions; a verifier should check they point at the right places.

## Routers

None — this change moved no ownership and no router named a file it touched in a way that became false.

## Validation evidence

Run on the integrated branch at `7083375a`.

`node --test viewer/test/app-handoff.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-packages.test.js viewer/test/app-agents.test.js viewer/test/protocol-rules.test.js` — exit 0:

```text
# tests 209
# pass 209
# fail 0
```

`npm --prefix viewer run test:browser -- app-packages.spec.js app-threads.spec.js app-handoff.spec.js` — exit 0:

```text
  202 passed (2.5m)
```

`bash machine/test/run.sh` — exit 0:

```text
# tests 1057
# pass 1055
# fail 0
# skipped 2
```

Protocol check: T4 rendered `coordinator.md` and `lead.md` and read that the Imported threads stage `package` line sends an imported coordinator to rule 8, which names `[wc:context import]` (report `docs/plans/packages-solid/reports/T4.md`).

## Known gaps / residual risks

- Test gaps the scouts noted: pollMerged skip paths (owned members, items with `merged_url`, archived coordinators, gh errors) are not tested individually; the Agents archived section's exclusion from live/Finished lists, absence at N=0 and `updated_at` fallback are not asserted.
- Unknown ids in `wheelchair.collapsedPackages` are kept in storage (ignored for rendering).
- Away merge checks run one `gh` call per unmerged away item per poll, serially.
- Accepted Risks in PLAN.md stand.

## Remediation rounds

### Remediation 1 — 2026-11-30

Verification attempt 1 (gemini-4-neon) on `fb580f6d` found 2 gaps (REMEDIATION-1.md):

| Gap | Fix | Task / lane | Evidence |
|-----|-----|-------------|----------|
| Sidebar showed "Not started" for a merged or archived part with no record here | `viewer/pages/threads.js:118` adds Merged/Archived after the away case | R1, light / gpt-6-luna | `app-packages.spec.js` "away packages and collapse survive reload" asserts both labels and "2 of 3 done"; fails on the old line |
| Guide `Source:` references shifted by this branch's edits | `docs/guide/*.md` Source lines updated; new package answers given file:line refs | R2, standard / gpt-6.1-terra | report `reports/R2.md`; scout mapped all 173 base refs into changed files through the hunk offsets, and none are stale |

Re-run on `4bbf7b88`:

`node --test …` (the seven Spec files), exit 0:

```text
# tests 209
# pass 209
# fail 0
```

`npm --prefix viewer run test:browser -- app-packages.spec.js app-threads.spec.js app-handoff.spec.js`: first run 201 passed, 1 failed — `app-handoff.spec.js:21` "export reason, confirmation and filename", `desktopLayout.gap` 12.875 > 1 (measured immediately after a viewport resize on an ordinary thread). The same assertion failed transiently in T1's run before any page change (`reports/T1.md:614`). `app-handoff.spec.js` re-run three times alone: 17 passed + 1 failed (same test), 18 passed, 18 passed. Recorded as a layout-timing flake, not touched by this branch's package code; the verifier is asked to check it against the comparison commit.

Pre-existing guide references that already pointed at blank or unrelated lines at the base (e.g. `docs/guide/threads.md:53`, `docs/guide/handoffs.md:45`) were shifted with the code but not rewritten.

### Verification attempt 2 and full run — 2026-11-30

Verification attempt 2 (gemini-4-neon) on `6d24d6ad`: PASS, 0 gaps, 0 rare paths. It also re-ran `app-handoff.spec.js:21` 15 times at the comparison commit: 6 failed on the same `desktopLayout.gap` assertion, so that flake is already on main.

Full run `bash test-support/full-run.sh` on the verified commit, `summary.txt`:

```text
commit 6d24d6ad1224a3b54ff81d5bdeca4f5b88c56963
suite viewer-browser exit 1 seconds 596
suite viewer-node exit 0 seconds 135
suite machine exit 0 seconds 180
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 2
suite codex exit 0 seconds 21
suite install exit 0 seconds 49
suite sudo-helper exit 0 seconds 9
```

`viewer-browser` had 8 failures, 2096 passed. All 8 are already on main. `app-accounts.spec.js`, `app-asides.spec.js` and `app-hidden-tabs.spec.js` were run at the comparison commit `5da8a1e0` (tree from `git archive`, in a scratch git repo with the same `node_modules`). There they fail on the same tests with the same errors (10 failed there, counting the Chromium and Firefox runs of `:640`).

| Failing test (in this full run) | Error, same at `5da8a1e0` |
|---|---|
| `app-accounts.spec.js:617`, `:625`, `:632` › lead waiting line (chromium and firefox) | `toHaveText(/^Waiting for GPT to refill, about \d/)` received "…about Tue 12:49 AM" (the time crossed midnight, so the day name appears) |
| `app-asides.spec.js:51` › archiving makes all aside controls read-only (chromium) | `locator.click` timeout; `page.unrouteAll`: target closed |
| `app-hidden-tabs.spec.js:79` › an aside poll pauses while hidden (chromium) | `locator.click` timeout, `<nav class="col-list">` intercepts pointer events |

