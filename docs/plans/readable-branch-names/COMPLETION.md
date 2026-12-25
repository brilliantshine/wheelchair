---
slug: readable-branch-names
date: 2026-12-24
implemented-by: standard workers (gpt-6.1-terra, some at xhigh effort; gpt-6-luna for T1), with small fixes by the sub-lead (claude-opus-5-6)
verified-by:
  - round: 1
    lane: gemini-4-neon
    checks: standard workers (gpt)
  - round: 2
    lane: gemini-4-neon
    checks: standard workers (gpt)
  - round: 3
    lane: gemini-4-neon
    checks: standard workers (gpt)
---

# Completion Report — Readable branch names

New threads start on `wc/<id>` as before. The first title card renames the local branch to `wc/<name>/<id>`, and everything that needs the branch then uses the saved name. Existing threads and published branches keep theirs.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 one owner of the format: `idOnly`, `nameFrom`, `named`, `matches`, `identity` | this run | `machine/lib/thread-branch.js:3`, `:7`, `:19`, `:24`, `:31` | Validation 1 and 9 |
| S2 creation unchanged; a named remote branch uses the ID-only folder | this run | `machine/service.js:1761`, `:1778`, `:1784`, `:1841` | Validation 2; `viewer/test/branch-name.test.js:546` |
| S2 the receipt's branch is saved when it matches; `branch_unnamed` only for a fresh ordinary lead | this run | `viewer/app/sessions.js:492-502`, `viewer/app/branch-name.js:15` | `viewer/test/branch-name.test.js:7`, `viewer/test/multi-repo-projects.test.js:605` |
| S3 the first title decides the name, in the title's own save | this run | `viewer/app/branch-name.js:17`, `viewer/app/cards.js:514` | `viewer/test/branch-name.test.js:23`, `:101`, `:249` |
| S3 settling: reply table, 10 seconds, open switch, unsure saved first | this run | `viewer/app/branch-name.js:27` | `viewer/test/branch-name.test.js:37`, `:89`, `:232`, `:240` |
| S3 trigger: after the deciding title, outside its reply | this run | `viewer/app/cards.js:873` | `viewer/test/branch-name.test.js:101`, `:446` |
| S3 trigger: non-lead session start | this run | `viewer/app/sessions.js:1046` | `viewer/test/branch-name.test.js:158`, `:296`, `:446` |
| S3 trigger: lead restart | this run | `viewer/app/threads.js:646` | `viewer/test/branch-name.test.js:206` |
| S3 trigger: automatic lead switch, skipped silently while unsure | this run | `viewer/app/succession.js:195`, `:664`, `:1076` | `viewer/test/app-lead-succession.test.js:1364`, `:1385`, `:1449` |
| S3 trigger: live restart, refused before anything is saved or stopped | this run | `viewer/app/live-restart.js:1989`, `:2064` | `viewer/test/app-live-restart.test.js:3672`, `:3694`, `:3703` |
| S3 trigger: export | this run | `viewer/app/handoff.js:388` | `viewer/test/app-handoff.test.js:1312` |
| S3 trigger: `done` | this run | `viewer/app/hub.js:509-511` | `viewer/test/branch-name.test.js:127`, `:331`, `:371` |
| S3 refusal text while unsure | this run | `viewer/app/branch-name.js:70` | `viewer/test/branch-name.test.js:73` |
| S4 the machine rename: checks, reply by end state, 6 seconds, rename back, records | this run | `machine/lib/branch-rename.js:7`, `machine/service.js:8364` | Validation 2 (`machine/test/service.test.js:3468`, `:3498`, `:3583`) and 3 (`machine/test/multi-repo-workspace.test.js:347`) |
| S5 a live lead keeps its access; ID-only digests unchanged | this run | `machine/lib/native/documents.js:15`, `:44`, `:76`, `machine/lib/native/selection.js:51`, `machine/lib/native/shell.js:15` | Validation 4 (`machine/test/native-runner.test.js:3771`) |
| S6 hub readers use the saved branch | this run | `viewer/app/branch-name.js:6`, `:10`; `viewer/app/handoff.js:130`, `:372`, `:425`; `viewer/app/handoff-ops.js:8`, `:32`; `viewer/app/threads.js:689`; `viewer/app/packages.js:658`; `viewer/app/succession.js:171` | Validation 7 and 9 |
| S6 machine starts: worker from `base`, verifier from `verify_ref` | this run | `machine/service.js:1875`, `:1880` | Validation 3 (`multi-repo starts use named base and ID-only fallback`) |
| S6 `ownsDeferredStub` accepts the saved branch | this run | `viewer/app/cards.js:156` | `viewer/test/app-follow-through-consent.test.js:757` |
| S6 optional `branch` on plan-files, try and handoff | this run | `machine/service.js:119`, `:131`, `:7702`, `:7790`; `machine/lib/try.js:232`, `:275` | Validation 2 and 5; `viewer/test/branch-name.test.js:506`, `:523` |
| S6 handoff files: versions kept, `branch` validated | this run | `viewer/app/handoff.js:29`, `viewer/app/handoff-import.js:49` | `viewer/test/app-handoff.test.js:1284`, `viewer/test/app-handoff-import.test.js:546` |
| S6 an export without a name stays ID-only for good | this run | `viewer/app/handoff.js:432`, `viewer/app/branch-name.js:75` | `viewer/test/app-handoff.test.js:1312` |
| S6 remote plan snapshot, Try route and import send the branch | this run | `viewer/app/remote-plan.js:17`, `:28`; `viewer/app/routes.js:1383`; `viewer/app/handoff-import.js:49` | `viewer/test/app-remote-plan.test.js:252`; `viewer/test/branch-name.test.js:523`, `:546` |
| S6 one bounded merged-parts query per coordinator | this run | `viewer/app/threads.js:1580`, `:1584` | `viewer/test/app-packages.test.js:583`, `viewer/test/app-scan-hot-paths.test.js` |
| S7 agent rules | this run | `protocol/app/lead.md:12-13`, `:288-291`; `protocol/app/sub-lead.md:17`; `protocol/app/project-lead.md:80` | Validation 8 (`viewer/test/protocol-rules.test.js:626`) |
| S7 API docs, routers and guide | this run | `machine/API.md:25-26`, `viewer/app/API.md:108`, `:190`; `machine/AGENTS.md:10-11`; `viewer/AGENTS.md:17`; `docs/guide/threads.md:23` | Read against the code; Validation 8 |
| Edge cases: same title, uncommitted work, restart after naming | this run | `machine/lib/thread-branch.js:19`, `machine/lib/branch-rename.js:7` | `machine/test/service.test.js:3468`; `viewer/test/app-planning-remote-single.test.js:556` |

## Check Once Built

| # | Result | Evidence |
|---|--------|----------|
| 1 | Pass | `viewer/test/branch-name.test.js:446` (child and export, two threads): real hub, machine, card route and Git; a proxy holds the real rename reply |
| 2 | Pass | `viewer/test/branch-name.test.js:506` (discovery), `:523` (Try), `:546` (export imported through a second hub and machine) |
| 3 | Pass | `viewer/test/branch-name.test.js:371`: the real rename happens, its reply is dropped, `done` corrects the branch first |
| 4 | Pass | `viewer/test/app-planning-remote-single.test.js:556` (codex case): real multi-repo rename, then a native lead restart that takes a turn |
| 5 | Pass, up to the new lead existing on the machine | `viewer/test/app-planning-remote-multi.test.js:168`: real rename, lost reply, automatic switch. Account, usage and lead-input readings are fake, and a fake terminal never reports the new lead ready, so its promotion is not exercised there. Promotion is covered with a fake machine in `viewer/test/app-lead-succession.test.js` |

Row 4 found a product bug: the rename route refused every multi-repo thread because it required an absolute project path where the hub sends `multi:<id>`. Fixed in `machine/lib/branch-rename.js:7-14`; `machine/test/multi-repo-workspace.test.js:347` now sends the real value and fails without the fix.

## Deviations from plan

- The rename logic lives in `machine/lib/branch-rename.js`, called by the route in `machine/service.js`. The Spec names the handler in `service.js` as owner; the route is still the only caller.
- A lead that exits while its branch is unconfirmed gets the usual "Sessions ended" card with Restart, instead of an automatic restart (`viewer/app/succession.js:664`). Marking recovery open first would block settling for good.
- `done` takes the thread lock before the pull request check only when a name is waiting (`viewer/app/hub.js:509`), so other threads behave as before.
- Choices the workers made are in PLAN.md's Log.

## Routers

- `machine/AGENTS.md`: rows for `lib/thread-branch.js` (owner of the format) and `lib/branch-rename.js` (the checked rename).
- `viewer/AGENTS.md`: a row for `app/branch-name.js` (decides and settles the name, keeps its state private).
- `docs/guide/`: 169 of 1,458 `Source:` line references moved by script to the same line of text; five more were re-pointed by hand because the cited line itself changed.

## Validation evidence

Run by the sub-lead on `b016e2b5097da1d33faaf6b4d5abc7770002cdbf`. Numbers 1-9 are the Spec's Validation items; `cob45` is Check Once Built 4 and 5; `switch` is the lead switch and live restart suites.

```text
1 exit 0 # pass 3 # fail 0 
2 exit 0 # pass 170 # fail 0 
3 exit 0 # pass 21 # fail 0 
4 exit 0 # pass 132 # fail 0 
5 exit 0 # pass 40 # fail 0 
6 exit 0 # pass 26 # fail 0 
7 exit 0 # pass 317 # fail 0 
8 exit 0 # pass 94 # fail 0 
cob45 exit 0 # pass 25 # fail 0 
switch exit 0 # pass 181 # fail 0 
9 grep exit 1 (1 = nothing printed)
```

Validation 10: `node test-support/pick-tests.js --base b3540242671b38c65677952500e25091d4c6177c` selects every suite, because the build edits `test-support/test-map.json`. The verifier runs what it prints.

Also run on earlier commits of this branch: 849 tests in the chat, polling, restart, switch, handoff, native and session suites, all passing, after T11 merged.

### Full run and later checks

- Full run 1, on `9ca1656d604eed50d61544e2a4092572a5a104cd`: **failed** (see Remediation 2). Four files failed: `viewer/test/app-hub-delivery.test.js` (caused by this build, fixed), and `machine/test/service-live-restart.test.js`, `machine/test/switch-http.test.js` and `viewer/test/app-diagrams-uploads.spec.js`, which passed when run alone.
- Full run 2, on `7304488a0d22d5231ac7ba9834094ca38e799787`, after verification 3 passed on it: **passed**, every suite exit 0, no failures to confirm on main. It used the runner's default test cache, so files whose inputs had not changed since an earlier pass were not run again: viewer-browser ran 5 of 83, viewer-node 32 of 211, machine 3 of 136, test-support 2 of 10, and the other five suites were cached passes. All four files that failed in full run 1 were run again and passed. The whole `summary.txt`:

```
commit 7304488a0d22d5231ac7ba9834094ca38e799787
suite viewer-browser exit 0 seconds 157
suite viewer-node exit 0 seconds 119
suite machine exit 0 seconds 12
suite test-support exit 0 seconds 51
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 1
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
```

Focused checks on later commits: None.

## Known gaps / residual risks

- The two entries in PLAN.md's Accepted Risks.
- After a rename, saved records of a stopped sub-lead carry the new branch name while its native build binding was made with the old one. The Spec leaves `build.js` unchanged because a rename is refused while a child is live.

## Remediation rounds

### Remediation 1

Verification 1 (gemini-4-neon, on `eb63f210ddf011b2cbd8580eeedd696d431970eb`) found one gap: the lead switch's plan status request left out the saved named branch, so the machine looked up `wc/<id>` on GitHub. The plan status itself was still right, because it is read from the checkout.

Fixed in `viewer/app/succession.js:171`; tested by `viewer/test/app-lead-succession.test.js:1171`, which fails without the change. No other `status`, `known`, plan-files or Try request leaves the branch out. On `d50c2d689a9f05a81e6cf79eb5fb153b673b8dd1`: the lead switch and live restart suites pass, 182 of 182.

### Remediation 2

Verification 2 (gemini-4-neon, on `9ca1656d604eed50d61544e2a4092572a5a104cd`) passed with no gaps. The full run on that commit then found one: a worker started to replace a dead one was launched on the thread's branch instead of the dead worker's own, because `startSession` replaced every branch value of a non-lead start.

Fixed in `viewer/app/sessions.js:1051` and `:1055`: only a value that is the thread's own branch is refreshed. Tested by `viewer/test/app-hub-delivery.test.js:579` (unchanged) and `viewer/test/branch-name.test.js:328`, which fails without the change. On `32cae43ef2614a89ac45c350e5526fc7f8845565`: hub delivery, branch name, lead switch and live restart suites pass, 282 of 282; `service-live-restart` and `switch-http` pass, 60 of 60.

The other three failures do not go through code this build changed. Under load (12 runs of each machine file per commit), `switch-http.test.js` failed once on the comparison commit `b3540242671b38c65677952500e25091d4c6177c` and once here, each time in a different test from the full run's. That shows the file is unsteady under load; it does not confirm the full run's own failures on the comparison commit. `app-diagrams-uploads.spec.js` passed 3 of 3 alone here.

Verification 3 (gemini-4-neon, on `7304488a0d22d5231ac7ba9834094ca38e799787`) passed with no gaps. It could not run the browser retry file or three `bwrap` tests in its sandbox; full run 2 ran the browser file, and the three `bwrap` tests pass outside the sandbox (Validation 4).
