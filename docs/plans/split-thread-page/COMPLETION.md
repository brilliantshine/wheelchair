---
slug: split-thread-page
date: 2026-12-29
implemented-by: standard (sonnet effort high: T1, T2; gpt-6.1-terra: T3 to T8; gpt-6.1-terra also started T1 and T2)
verified-by:
  - round: 1
    lane: claude opus
    checks: both lanes (FAIL)
  - round: 1
    lane: gpt-6.2-sol
    checks: both lanes (FAIL)
  - round: 2
    lane: claude opus
    checks: both lanes (PASS)
  - round: 2
    lane: gpt-6.2-sol
    checks: both lanes (FAIL, its one gap accepted as a rare path)
---

# Completion Report — Split the thread page script into smaller files

Written for a hostile reviewer: every claim checkable, no claim without evidence.

Comparison commit: `5083936befc89a19a4137e219c7745f2e13da4cb`. Build tip the checks below ran on: `f8cd8461c`, unless a line names another commit. Later commits change only this plan's files.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 entry file, module tags, lint line | this run | `viewer/pages/thread.js:1`, `viewer/pages/thread.html` (31 module tags before `aside.js`), `eslint.config.js:11` | `compare.js` checks 3 and 7; script tag test; code checks |
| S2 30 files and every name in its place | this run | `viewer/pages/thread/*.js` (82 to 450 lines), `manifest.js` | `compare.js` check 1: 652 old statements matched as 636; `split.js` refuses an unassigned or doubly assigned name |
| S3 22 setters, 46 writes | this run | setters in their owner files, e.g. `setData` in `thread/thread-data.js`; table at `viewer/AGENTS.md:250` | `compare.js` check 4 |
| S4 load rules and 25 start calls | this run | `viewer/pages/thread.js:33-57` | `compare.js` checks 2 and 6; `viewer/test/thread-modules.test.js` |
| S5 `renderCard` and 23 card functions | this run | `viewer/pages/thread/cards.js:55`, `cards-progress.js`, `cards-plan.js`, `cards-requests.js`, `cards-finish.js` | `compare.js` check 5 |
| S6 items 1-9, nothing else differs | this run | the same files | `compare.js` check 8 |
| S6 item 10, D12 | this run | `viewer/pages/nav.js:347`, `:387` | `viewer/test/app-popup-loader.spec.js`; voice shortcut test 60 of 60 |
| S7 `split.js`, `manifest.js` | this run | `docs/plans/split-thread-page/` | rerun leaves the tree clean; refusals shown in `reports/T1.md` |
| S7 `compare.js`, by an author who did not see the split script | this run | `docs/plans/split-thread-page/compare.js` | `breakages.js`: 24 deliberate breakages, all caught |
| S8 package-fetch test | this run | `viewer/test/app-packages.spec.js:58` | broken page fails with the new match and passes with the old one (`reports/T3.md`) |
| S8 picker entries | this run | `test-support/test-map.json:27`, `:147` | new case in `test-support/test/pick-tests.test.js`; it fails with the map change undone |
| S8 module test | this run | `viewer/test/thread-modules.test.js` | fails for a wrong import name and a load-time read of another file, also inside an array callback (`reports/T3.md`, `reports/T8.md`) |
| S8 script tags | this run | `viewer/test/app-popup-loader.spec.js:46` | fails for a tag that is missing, commented out, doubled, after `aside.js`, or for a file with no tag (`reports/T8.md`) |
| S8 router | this run | `viewer/AGENTS.md:209-273` | 30 files, 30 rows, 167 changing values, each once under its owner (`reports/T4.md`) |
| S8 comments naming moved code | this run | `viewer/app/peers.js:37`, `viewer/pages/mockup-popup.js:4`, `viewer/pages/thread.css:33`, `:80`, `viewer/pages/aside.js:128`, `viewer/pages/settings.js:892` | read against the owners |
| S8 guide references | this run | `docs/guide/` (12 pages), `docs/plans/split-thread-page/remap-guide.js` | all 181 old `thread.js` references hold exactly their moved lines, and the eight `thread.html` references show the same text as at the base; rerun changes nothing |

## Deviations from plan

- `nav.js` and its test were added to the Spec during the build (D12, S6 item 10), on the lead's decision.
- The script tag check moved from the Node test to a browser test after verification attempt 1, because the viewer declares no HTML parser (S8 and S10 amended).
- T5 (scripts for C1 to C3) and T6 (`breakages.js`) were added to the task table.
- `renderHead` stays at 202 own lines and `drawPrivateSecret` at 135, as D8 says.
- The module test uses `eslint-scope`, which comes with the pinned `eslint` and is not declared by itself in `viewer/package.json`.

## Routers

`viewer/AGENTS.md`: one row per file in `viewer/pages/thread/` with its job and the changing values it owns, the setter table, the load rules, how to add a file, and that shared objects can still be changed in place by any file. The `image-popup` row says `nav.js` waits for the page's scripts. The root router needs no change.

## Validation evidence

```text
$ node docs/plans/split-thread-page/split.js --base 5083936be
Wrote 31 scripts and thread.html under <worktree>: 22 setters, 46 writes through them
$ git status --short
(no output)
$ node docs/plans/split-thread-page/compare.js --base 5083936be        # exit 0
Only moved code, apart from S6: 652 old statements matched as 636 in 30 files and the entry file.
22 setters, 46 writes through them; 25 start calls; 23 card functions.
Names read from another file while loading (13): all owned by page.js
Existing hidden names (11)
$ node docs/plans/split-thread-page/breakages.js --base 5083936be      # exit 0, 24 of 24 caught
$ node test-support/code-checks.js --require-all                       # exit 0, pyflakes from a temp folder
warning: viewer/pages/nav.js:1 function anonymous has 155 own lines (previously 153; aim for 100)
warning: viewer/pages/thread/cards-requests.js:163 function drawPrivateSecret has 135 own lines (new function; aim for 100)
warning: viewer/pages/thread/composer.js:228 function addEventListener has 110 own lines (new function; aim for 100)
code checks: passed
$ npm --prefix viewer test -- test/thread-modules.test.js              # 3 pass, 0 fail (2 tests since T8)
$ node --test test-support/test/pick-tests.test.js                     # 32 pass, 0 fail
$ node docs/plans/split-thread-page/remap-guide.js --base 5083936be    # twice; git status clean after each
```

S6 item 10, on the merged split: `app-popup-loader.spec.js --repeat-each=10`, 10 passed; the voice shortcut test `--repeat-each=60 --project=chromium`, 60 passed. The new test fails with the `nav.js` change undone (`reports/T1.md`).

### Every command the picker prints

Run in a disposable clone at `f8cd8461c`, with the shared file-level test cache on.

| Suite | Result |
|---|---|
| viewer-node | First run: 1 file failed, `viewer/test/app-follow-through-http.test.js` (52 of 53), while other checks were running. It then passed alone 3 of 3 (53 of 53). Suite rerun: exit 0, 2 passed, 0 failed, 216 cached |
| viewer-browser | exit 0: 84 files passed, 0 failed, 5 cached (1725 s) |
| machine, test-support, sensitivity, codex, install, sudo-helper, secret-helper | exit 0 each |
| code-checks | exit 0 |

The failing case's name was cut from the runner's output, so its cause is not known. This branch changes one comment in `viewer/app/` (`peers.js:37`) and no other server code.

### Check Once Built

Run at `281d98c5d`. Since then the served page files differ only in comments (`aside.js`, `mockup-popup.js`, `settings.js`, `thread.css`), so the results still apply.

- **C1: pass.** 15 loads each after one warm-up: base median 1448.0 ms, split median 1489.0 ms, 41.0 ms more (limit 100 ms).
- **C2: could not run here.** Playwright's WebKit downloads into a temp folder but does not start: 21 system libraries are missing. The same script passes in Chromium: chat and card visible, draft survived a reload, mockup popup opened, moved and closed, no page error. As the row says, this becomes a step for Collin on an iPhone.
- **C3: pass.** The open page showed a new message after the switch without reloading; a reload requested all 62 scripts the page lists and displayed chat, with no page error.

### Full run and later checks

- Full run, `bash test-support/full-run.sh`, in a disposable clone at the commit it names:

```text
commit 7f9bc384e8c108a2f22fb286782ee7030eceb4ea
suite viewer-browser exit 0 seconds 1
suite viewer-node exit 0 seconds 13
suite machine exit 0 seconds 0
suite test-support exit 0 seconds 52
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 1
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 26
```

  The runner reuses passing results by file content. Here every browser result came from that cache, as did 217 of 218 viewer Node files, 142 of 143 machine files and 10 of 12 test-support files. The browser results were earned earlier in this build: the browser suite ran 84 of its 89 files at `f8cd8461c`.
- Failures: none.

Focused checks on later commits: None. Commits after `7f9bc384e` change only this plan's files.

## Known gaps / residual risks

- Safari's engine is unchecked (C2).
- 28 of the 30 files are in one import loop, as S1 says.
- Deferred 1 (a message when part of the page fails to download) and the accepted risk about an update landing mid-load are unchanged.
- No bugs were noticed in the moved code; nobody reviewed it for bugs.
- One worker left an empty file, `/tmp/wc-gen-placeholder`, outside its temp folder and outside the repository.

## Remediation rounds

### Remediation 1

Attempt 1 checked `49d9aa679`; both verifiers reported FAIL. Gaps and tasks: `REMEDIATION-1.md`.

| Gap | Outcome | Evidence |
|---|---|---|
| G1 guide references to `thread.html` 30 lines out | fixed (T7) | `docs/guide/threads.md:122`, `:128`, `:270`, `:282`, `:318`: comparing each old range at the base with its new range gives the same text for all eight; it failed for all eight before the fix. `remap-guide.js` works the shift out from the two pages; two reruns change nothing |
| G2 regex reading of `thread.html`, commented-out tag counted | fixed (T8) | `viewer/test/app-popup-loader.spec.js:46` reads the live page: 10 of 10 with five repeats; five deliberate breakages fail |
| G3 load-time read inside a `findIndex` callback missed | fixed (T8) | `viewer/test/thread-modules.test.js:13` takes the method names from JavaScript; reads inside `findIndex` and `Array.from` callbacks fail the test |
| G4 split scripts accept an effect inside a first value | accepted as a rare path (lead) | PLAN.md, Accepted Risks |

Lanes: T7 and T8, standard (gpt-6.1-terra).

### Attempt 2

Checked `7f9bc384e`. The Claude verifier reported PASS. The GPT verifier reported FAIL with one gap: the module test misses a load-time read inside an array callback when the method name is in brackets or the read is a default parameter (`viewer/test/thread-modules.test.js:86-89`). The lead accepted it as a rare path (PLAN.md, Accepted Risks, verification-2). No code changed after this attempt.

Both repeated C1 and C3. C1: 25.9 ms and 27.6 ms more than the base. C3: pass. WebKit still could not start (C2).
