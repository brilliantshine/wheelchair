---
slug: root-cause-fixes
date: 2026-12-23
implemented-by: "standard / gpt-6.1-terra (T1, T2, T3, T4); light / gpt-6-luna (T5, applied by the sub-lead)"
verified-by:
  - round: 1
    lane: claude-opus-5-5 (verifier)
    checks: standard / gpt-6.1-terra, light / gpt-6-luna
  - round: 2
    lane: claude-opus-5-5 (verifier-2)
    checks: standard / gpt-6.1-terra, light / gpt-6-luna, sub-lead remediation
---

# Completion Report — Fixes that find the cause, and builds that are solid

Written for a hostile reviewer: every claim checkable, no claim without evidence.

Line numbers are at the remediation-1 tip (see Remediation rounds); protocol/app/lead.md lines 322–373 moved down by 13 in remediation 1, other files unchanged since `815b9f7aa`.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Owners table: each rule has one owner, others point to it | this run | owners: `protocol/app/realism.md:44`, `protocol/app/lead.md:335`, `protocol/app/verifier.md:43-53`, `protocol/templates/PLAN.md:46`, `protocol/app/lead.md:1261-1265`; pointers: `lead.md:296`, `lead.md:1062`, `lead.md:1369`, `lead.md:1471`, `sub-lead.md:80`, `sub-lead.md:185`, `reviewer.md:35-36`, `verifier.md:51`, `verifier.md:53`, `realism.md:20-21` | sub-lead diff reads (PLAN.md Log, T1/T2 accepted) |
| S1 Fixing the cause section (what counts, cause note with `Cause:`, band-aid, shortcuts 1–4 with exceptions, scope is not quality) | this run | `protocol/app/realism.md:44-63` | `viewer/test/protocol-rules.test.js:556` |
| S1 Always-fixed adds band-aid / named shortcut except approved stopgap | this run | `protocol/app/realism.md:17-21` | `viewer/test/protocol-rules.test.js:561` |
| S2 Too-big causes: When | this run | `protocol/app/lead.md:337-342` | read |
| S2 The choice (two option pairs, `review_stub`, `depends_on_parent`, stub at once, progress retraction, after-done drop, archive `needs` card and sub-lead reply) | this run | `protocol/app/lead.md:344-358` | read |
| S2 Afterwards (precedence incl. restart, Split-style stub recovery, pending steps, after-done settles the press, hold for repair / someone else's PR / build) | this run | `protocol/app/lead.md:360-373`; restart hooks `lead.md:1213`, `lead.md:1679` | Check Once Built #1 below |
| S2 Record (`Stopgap approved:` Log line, `Stopgap:` commit line, later briefs name stopgaps) | this run | `protocol/app/lead.md:375-379`; sub-lead pointer `sub-lead.md:184-185` | `protocol-rules.test.js:570` (`Stopgap:`) |
| S2 Labels, Exemption | this run | `protocol/app/lead.md:381-385` | read |
| S3 cause note on lead fix paths (small fix, after-done, failed-check repair, someone else's PR) | this run | `protocol/app/lead.md:296-297`, `:1062-1064`, `:1369-1371`, `:1471-1473` | read |
| S3 push it as it is → `left_as_is` | this run | `protocol/app/lead.md:1264-1265` (moved by T3 from the Full-only paragraph at Verification levels) | read |
| S3 `Why it broke:` paragraph applying to every `done` | this run | `protocol/app/lead.md:1261-1265`; pointers `:315`, `:1064`, `:1473` | `protocol-rules.test.js:570` |
| S3 Step 4 item 6 Owners list | this run | `protocol/app/lead.md:461-462` | read |
| S4 worker briefs carry Fixing the cause verbatim, Owners list, approved stopgaps | this run | `protocol/app/sub-lead.md:80-81` | `protocol-rules.test.js:574` |
| S4 remediation briefs: cause note first, commit, **Cause** report section | this run | `protocol/app/sub-lead.md:462-464` | read |
| S4 worker review item (4) | this run | `protocol/app/sub-lead.md:238-240` | read |
| S4 sub-lead triage of outside-boundary causes | this run | `protocol/app/sub-lead.md:181-183` | read |
| S4 worker.md: follow cause/shortcut rules, ask on outside cause, remediation **Cause** section; workers still do not read realism.md | this run | `protocol/app/worker.md:47-49`, `:117` | existing `protocol-rules.test.js:90` still passes |
| S5 reviewer mechanics lens: Owners list, two owners, prescribed shortcut | this run | `protocol/app/reviewer.md:33-36` | read |
| S5 verifier audit range | this run | `protocol/app/verifier.md:43-48` | read |
| S5 verifier Full: `GAP: cause`, `GAP: shortcut <n>`, `GAP: owner`, stopgap exemption | this run | `protocol/app/verifier.md:50-54` | `protocol-rules.test.js:566` |
| S5 verifier Quick: full cause judgment, shortcuts/owners only in the diff | this run | `protocol/app/verifier.md:145-146` | read |
| S5 Skip: no checker, cause note still written | this run | no new text needed: Skip starts no verifier (`sub-lead.md`, Finishing and verifying); the cause note is required on every fix path by S1/S3 | read |
| S6 template Owners list ("Owners: none") | this run | `protocol/templates/PLAN.md:46-47` | `protocol-rules.test.js:578` |
| S6 guide: review-and-verification, threads small-fix and planned-build, pull-requests after-done and readiness | this run | `docs/guide/review-and-verification.md:13-23`, `docs/guide/threads.md:140-150`, `docs/guide/pull-requests.md:9-11`, `:61-63` | read against protocol text |
| S6 guide README | this run | unchanged: entries' questions and summaries still describe the answers | read |
| S6 every displaced guide `Source:` line refreshed | this run | 100+ rewrites across `docs/guide/*.md` (T4 report lists them) | sub-lead content-pairing script, below |

## Deviations from plan

- T5 (guide Source-line order) was committed by the sub-lead (`4cf0521a1`, `815b9f7aa`) by running the same tested script the worker ran, because the worker session could not commit (`WHEELCHAIR_SESSION_TOKEN is required`). The worker's uncommitted diff and the sub-lead's commit were compared byte for byte (`diff` of the two `git diff` outputs: identical).
- T3's finished part was merged without a full result after `--replaces` was refused four times; the remaining guide work became T4 (PLAN.md Log).
- Otherwise none.

## Routers

None — this change moved no ownership and no router named a file it touched.

## Validation evidence

Commands run by the sub-lead on `815b9f7aa`:

```
$ npm --prefix viewer test -- test/protocol-rules.test.js
# tests 86
# pass 86
# fail 0

$ bash machine/test/run.sh machine/test/service.test.js
1..165
# tests 165
# pass 165
# fail 0

$ git diff --check origin/main...HEAD
(no output, exit 0)

$ awk 'prev ~ /^Source:/ && $0 ~ /^Source:/ {print FILENAME": "FNR} NF{prev=$0}' docs/guide/*.md
(no output)
```

Test sensitivity (sub-lead, on T3's branch): replacing "special case for one input or state" in realism.md made `not ok 81 - Fixing the cause names all four shortcuts`; restored. The lead test checks only that `Too-big causes` appears in lead.md, as the Spec asks; it also matches the pointers at `lead.md:1213` and `:1679`.

Guide citation check (sub-lead script `/tmp/rcf/check.py`, on T4's branch): every merge-base guide citation into an edited protocol file paired with its HEAD citation by the cited line's text: 130 checked. Differences: `lead.md:314 -> 315` (the cited line itself was rewritten; 315 holds it), `sub-lead.md:441-459 -> 452-472` (range grew by the inserted remediation sentence), and the four rewritten guide paragraphs, which were read by hand.

### Check Once Built

| # | Owner | Result |
|---|-------|--------|
| 1 | T1 (task-owned) and sub-lead read on the integrated build | Holds. Both restart entry points apply Afterwards first (`lead.md:1213`, `lead.md:1679`). No second stub: the stub is found as in Split it off recovery, reused never reposted (`lead.md:360-361`). No replay of "Fix it now": the answer records the press's follow-through as `done` with the stub and restart treats the stub as its linked follow-up (`lead.md:365-368`), and step 10's restart rule skips a press when "a linked follow-up already accepted for that check" exists (`lead.md:1235`). No resume or push of the dropped fix (`lead.md:367-368`); the step 10 "commits past that card's head: carry on" clause is in the same `unless` list, so the linked follow-up suppresses it. New requests accepted afterwards: "Once the drop is done, this is an ordinary done thread and takes new requests normally" (`lead.md:369`). |

### Full run and later checks

Verified commit: `47ac4b2476729c9ac11b8ee6a6cd77f91252b5b0` (verification attempt 2, PASS).

Full run (second run, passing), `bash test-support/full-run.sh /tmp/rcf/fullrun2`, default file-level cache on:

```
commit 47ac4b2476729c9ac11b8ee6a6cd77f91252b5b0
suite viewer-browser exit 0 seconds 0
suite viewer-node exit 0 seconds 109
suite machine exit 0 seconds 70
suite test-support exit 0 seconds 75
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
```

Earlier full run on the same commit (failed, kept for the record):

```
commit 47ac4b2476729c9ac11b8ee6a6cd77f91252b5b0
suite viewer-browser exit 0 seconds 228
suite viewer-node exit 1 seconds 350
suite machine exit 1 seconds 223
suite test-support exit 0 seconds 51
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 20
suite install exit 0 seconds 69
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 1
```

Its failures were `viewer/test/app-planning-remote-single.test.js` and `viewer/test/project-lead.test.js` (both ended at 210.8s, one failing test each), and `machine/test/screen.test.js` (one failing test). The logs keep only each file's tail, so the failing test names were not captured. Run alone on the same commit, all three passed: `node --test machine/test/screen.test.js` gave 47 pass, 0 fail; `npm --prefix viewer test -- test/app-planning-remote-single.test.js test/project-lead.test.js` gave 145 pass, 0 fail. The second full run passed them too. This change touches only Markdown and `viewer/test/protocol-rules.test.js`, so these were not confirmed on main; they are treated as load flakes, and the passing second run is the covering run.

Focused checks on later commits: None (the full run's commit is the verified one; later commits only touch `docs/plans/`).

## Known gaps / residual risks

- The guide's readiness answer says a failed-check repair adds `Why it broke:`; it does not describe the archive hold in detail (it says the thread stops and asks you to archive).

## Remediation rounds

### Remediation 1 (verification attempt 1, verifier claude-opus-5-5, round f22f3d11, on `55b725955`)

Two normal-use placement gaps, no rare paths (`REMEDIATION-1.md`):

1. `docs/guide/review-and-verification.md`: the new cause-check paragraph and its Source sat between the Full/Quick paragraphs and their Source line. Fixed in `42c0f8029` (moved below that Source line).
2. `protocol/app/lead.md`: `#### Too-big causes` sat in the middle of step 1, so the package rule, package press and "Not sure which?" paragraphs fell under it. Fixed in `828964c48` (those paragraphs moved above the heading; the subsection now ends step 1 at lead.md:335–385, before `### 2. Ideation` at :387) with the guide Source citations into the shifted lines renumbered in `b075c74b4`, `2c91533a9`, `bf8845c07` (lead.md:324-344 -> 337-357 three times, 369-372 -> 382-385, 322-334 -> 335-347).

Who made the fix: the sub-lead, at the lead's direction, because remediation workers could not be started: every `wc.js session start --role worker --task R1` was refused by the machine with "repair task refused" (machine/lib/comparison-runtime.js:268) or "machine service does not support guarded build launches" (6 tries over about 5 minutes, with and without `--provider gpt`). Both fixes are line moves done by scripts tested first on a scratch copy (`/tmp/rcf/r1.py`, `/tmp/rcf/r2.py`). Each commit carries a `Cause:` note; `wc.js git commit` keeps only the last `-m`, so `42c0f8029`'s message is its `Cause:` text alone.

Validation after the fixes:

```
$ grep -n "^#### Too-big causes\|^An ask needing several\|^Not sure which\|^### 2. Ideation" protocol/app/lead.md
322:An ask needing several pull requests that each stand on their own is too big for one
332:Not sure which? A few files and nothing parallel is small. Anything that needs a design
335:#### Too-big causes
387:### 2. Ideation
$ awk 'prev ~ /^Source:/ && $0 ~ /^Source:/ {print FILENAME": "FNR} NF{prev=$0}' docs/guide/*.md
(no output)
$ npm --prefix viewer test -- test/protocol-rules.test.js
# pass 86
# fail 0
$ git diff --check origin/main...HEAD
(exit 0)
```
