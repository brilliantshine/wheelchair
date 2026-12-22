# Remediation 4 — full-run-time-limits

Verification attempt 4 checked `09459398b`: both verifiers PASS. The starter's full run then ran on `2b9986048` (`09459398b` plus one PLAN.md Log line):

```text
commit 2b9986048763f08975c905fe08c3ced749f02ea6
suite viewer-browser exit 1 seconds 2165
suite viewer-node exit 1 seconds 503
suite machine exit 1 seconds 642
suite test-support exit 0 seconds 211
suite sensitivity exit 0 seconds 8
suite codex exit 0 seconds 23
suite install exit 0 seconds 119
suite sudo-helper exit 0 seconds 11
secret-helper exit 0 seconds 36
```

Every suite is under 75% of its limit (viewer-browser 60%, viewer-node 56%, machine 54%, test-support 35%, others ≤ 20%).

Failures confirmed on the base `63d567e95` (same tests, same errors): viewer-node app-comparison-publication-integration 4-7, app-planning-approval S1, app-planning-experience S4, app-planning-remote-single (16) — per `wc/ddcc3cfa3989:docs/plans/lead-start-handoff-file/COMPLETION.md:135-138`; machine comparison-launch (3), folder-tools-launch (3), planning-sub-lead native drafter — same source `:102`; browser `app-settings.spec.js:781` (both browsers; `Aside access` radiogroup not visible, run at base by the sub-lead) and `background-settings-surfaces.spec.js:124` desktop and phone (both browsers; `.catview > .block[data-block="permission"] > .models > section` not found, run at base by the sub-lead in a scratch copy).

Failures not on the base (pass alone on this commit, so S4 load-only failures; must-fix under sub-lead rules — a non-baseline full-run failure is never deferred):

```text
GAP: full run — machine/test/service-archive-and-journal.test.js:1006 'journal relay admits at most two threads, rotates fairly and gives a freed slot to the next thread at once' failed at :1015: hub.calls ids ['b1','a1'], expected ['a1','b1']. Passes alone.
GAP: full run — viewer/test/browser.spec.js:2158 "no drawn arrow's line passes through either box it connects, over every committed graph": Test timeout of 120000ms exceeded, chromium and firefox. Takes 1.8 min alone (chromium), passes alone.
GAP: full run — viewer/test/app-mockups.spec.js:1276 [firefox] 'Check once built on the real chat, desktop › the stored reply renders and, from an older row, ...': row top moved 40.4 px, expected <= 1 (:1305).
GAP: full run — viewer/test/app-project-board.spec.js:416 [firefox] 'lane visibility › stale board refresh cannot clobber concurrent lane saves': .board-card count 0, expected 2 within 5 s.
```

Tasks follow in the brief format. Approach questions for the journal relay order and the arrow-check timeout went to the lead.
