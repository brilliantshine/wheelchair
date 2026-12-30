---
slug: linear-workspaces
date: 2026-12-30
implemented-by: standard and standard/high workers (gpt-6.1-terra); sub-lead claude
verified-by:
  - round: 1
    lane: gemini-4-neon
    checks: gpt-6.1-terra
---

# Completion Report — Linear sign-in per project

Service paths are under `viewer/app/linear/`, page paths under `viewer/pages/`, test paths under `viewer/test/`. Base: `b577a37f645132c019ac5d74e81276fc0acbb0d7`. Built and checked at `00a9a2811`.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| Mockups: the seven project screens at 390x844 and the connected one at 1280x800 | this run | `project-linear.js:47` draw, `:37` register form, `:59` choose and change, `:66` stop, `:69` connected and ended; `project-linear.css`; `projects.html:110` | Eleven captures published beside their mockups with T5; phone width in `project-linear.spec.js:46`, `:232` |
| Mockups: list (390x844, 1280x800) and sign-out confirmation | this run | `linear-settings.js:47` list, `:29` row, `:41` confirmation | Same captures; `linear-settings.spec.js:22`, `:144` |
| First plan's PKCE and return handling | pre-existing, moved this run | `attempts.js:40` start, `:67` returned, `:97` complete | `linear-signin.test.js`, `linear-client.test.js:171` |
| First plan's secrets kept out of outputs | pre-existing, extended this run | `index.js:100`; `viewer/app/problem-report.js:178` | `linear-privacy.test.js`, `problem-report.test.js` |
| First plan's renewal, write rules, limits | pre-existing, one per workspace this run | `signin.js:54` renew; `writes.js`; `client.js` | `linear-signin`, `linear-writes`, `linear-client` tests |
| 1. `Linear` is the only entrance; one `Workspace` per sign-in, nothing shared | this run | `index.js:14`, `:33`; `workspace.js:14-25` | `linear-isolation.test.js:60`, `:81`, `:101` |
| 1. State files, 0700 folders, 0600 files | this run | `projects.js:41`; `workspace.js:26`; `registration.js:47`; `signin.js:24`; `writes.js:86` | `linear-workspaces.test.js:11`; `linear-upgrade.test.js:19` |
| 1. Workspace id as folder name only when safe, else `start-again` | this run | `workspace.js:9-13`; `attempts.js:109` | `linear-signin.test.js:732` (replaced or expired return); `linear-upgrade.test.js:84` (stored file). A live return with an unsafe ID is by code read only |
| 1. Unreadable file affects only its workspace | this run | `signin.js:35`; `workspace.js:35-39` | `linear-workspaces.test.js:272`, `:284` |
| 1. Unreadable `projects.json`: nothing sent or dropped, choosing starts a new file | this run | `projects.js:13-23`, `:67`; `writes.js:102`, `:258` | `linear-workspaces.test.js:194`, `:331` |
| 2. One key function; hub's machine is always `hub`; multi-repo id must be on its own machine | this run | `projects.js:28-39` | `linear-workspaces.test.js:177`; `linear-isolation.test.js:284` |
| 2. Admission like other project settings | this run | `projects.js:40` | `linear-workspaces.test.js:177` |
| 2. `from` and waiting count; 409 with current values; save, then drop | this run | `projects.js:48-74`; 409 body `routes.js:60-66` | `linear-workspaces.test.js:11`, `:310`; `linear-hub.test.js:173`, `:265` |
| 2. Dropped posts settle once as `workspace-changed`, `may_exist` only if `sending` or `uncertain` | this run | `writes.js:95`, delivered `:141`, read `:134` | `linear-isolation.test.js:422`, `:175`; `linear-writes.test.js` |
| 2. A late answer changes nothing; the key stays used; a landed create does not fail later posts | this run | `writes.js:113-121`, `:95`; `client.js:109` | `linear-isolation.test.js:116`, `:175` |
| 2. Drop interrupted by a stop is finished at the next start, before any choice or send | this run | `index.js:30`, `:45-46`; `projects.js:52`; `writes.js:174` | `linear-workspaces.test.js:94`, `:156` |
| 2. Check immediately before `fetch`, first try and after a 401 | this run | `client.js:109`; `writes.js:258` | `linear-isolation.test.js:116`, `:150`; `linear-client.test.js:453` |
| 2. Same workspace changes nothing | this run | `projects.js:61-66` | `linear-workspaces.test.js:11` |
| 2. Disconnect keeps the choice | this run | `index.js:56` marks it disconnected | `linear-isolation.test.js:383` |
| 2. Multi-repo delete removes the choice first | this run | `viewer/app/routes.js:298`; `projects.js:93` | `linear-isolation.test.js:284`; `multi-repo-projects.test.js`; `project-linear.spec.js:194` |
| 3. New sign-in saves `setup` first; reconnect uses the workspace's own ID | this run | `attempts.js:46-57`; `projects.js:75` | `linear-signin.test.js:348`, `:393`, `:518`; `project-linear.spec.js:19`, `:70`, `:436` |
| 3. Outcome table, all four rows | this run | `attempts.js:104-146` | `linear-signin.test.js:278`, `:311`, `:419`; `project-linear.spec.js:157`, `:166` |
| 3. `choose-again`; disconnected or deleted project ends in main Settings | this run | `attempts.js:138-143`, `:85` | `linear-signin.test.js:322`, `:377`; `project-linear.spec.js:178` |
| 3. Sign-out against open attempts | this run | `attempts.js:34-39`, `:107`, `:117` | `linear-isolation.test.js:256`; `linear-signin.test.js:334`, `:590`, `:622`, `:532` |
| 3. Notices per place; wording | this run | `attempts.js:24-33`, `:92`; `linear-common.js:16-28` | `project-linear.spec.js:141` |
| 3. `next` built by the hub, only two page paths accepted | this run | `attempts.js:12-13`, `:85`; `linear-return.js:7-18` | `linear-settings.spec.js:183` |
| 3. Remembered client IDs, and "From before the update" | this run | `index.js:72-73`; `project-linear.js:41` | `project-linear.spec.js:106` |
| 3. Changed address per workspace, "I added it" | this run | `registration.js:43`, `:70`; `linear-settings.js:42` | `linear-settings.spec.js:125` |
| 4. Sign-out: names every project, 409 on new ones, choices cleared first, revoke, drop, delete last | this run | `signin.js:101-128`; `projects.js:89` | `linear-workspaces.test.js:71`; `linear-settings.spec.js:31`, `:144`; `linear-signin.test.js:102` |
| 4. Restart finishes sign-out | this run | `workspace.js:53`; `signin.js:118` | `linear-signin.test.js:128`, `:188`; `linear-workspaces.test.js:136` |
| 4. Queue order; no Linear request under the projects or writes queue | this run | `signin.js:103`, `:123` revoke outside both; `attempts.js:116`; `projects.js:51-72` | `linear-isolation.test.js:238`; `linear-workspaces.test.js:244` |
| 5. `forProject` handle, checked before each call | this run | `index.js:85-94` | `linear-workspaces.test.js:48` |
| 5. Write owner includes the project | this run | `writes.js:120`, `:128` | `linear-writes.test.js` |
| 5. `onSettled` across workspaces, also after sign-out and restart | this run | `index.js:95`; `writes.js:141-154` | `linear-isolation.test.js:315`, `:350`; `linear-workspaces.test.js:227` |
| 5. `workspaces()` without tokens; `secretsToRedact()` for all | this run | `index.js:60`, `:100` | `linear-privacy.test.js`; `linear-workspaces.test.js:48` |
| 5. Old install-wide calls removed | this run | absent from `index.js` | code read |
| 6. Independent ticks; `close` waits; 30 s spacing per workspace | this run | `index.js:101-107`; `workspace.js:40-60` | `linear-isolation.test.js:101`; `linear-workspaces.test.js:244` |
| 6. One `linear` revision | this run | `index.js:76-84` | `linear-workspaces.test.js:349`; `linear-hub.test.js:199`, `:323` |
| 7. Eight routes, exact bodies, 404, 409, named fields | this run | `routes.js:19-69` | `linear-hub.test.js:132`, `:151`, `:286`; `linear-privacy.test.js:70` |
| 7. Project section mounted with project tools, refreshed by revision, draft and focus kept | this run | `projects.js:1086`, `:1246`; `project-linear.js:10`, `:47-88` | `project-linear.spec.js:46`, `:213`, `:255` |
| 7. Workspace list page, no new sign-in there | this run | `linear-settings.js:47-57` | `linear-settings.spec.js:22` |
| 7. Shared words in one file | this run | `linear-common.js` | code read |
| 7. `projects.js` and `routes.js` do not grow | this run | 1,412 to 1,371 lines (`project-overflow.js` moved out); `routes.js` stays 2,153 | `code-checks.js` |
| Decision 17. Unknown return shows one line once | this run | `linear-return.js:28`; `linear-settings.js:51`, `:61` | `linear-settings.spec.js:59` |
| 8. Upgrade, steps 1 to 3, repeated cleanup | this run | `upgrade.js:24`, `:43`, `:61`; `index.js:23`; `attempts.js:135` | `linear-upgrade.test.js`; `linear-workspaces.test.js:294`; `linear-isolation.test.js:445` |
| 9. Extra line in the `unfinished` notice of a new sign-in | this run | `linear-common.js:20` | `project-linear.spec.js:141` |
| 10. Documents | this run | `docs/guide/linear.md`, `docs/guide/README.md:248`, `viewer/app/API.md:408`, `viewer/AGENTS.md:166`, `test-support/test-map.json:2` | Reference check: 1,666 `Source:` references and 236 links, 0 failures |
| 11. Owners | this run | Each rule sits in its named file | code read at each merge |
| 12. Fake with several workspaces | this run | `helpers/linear.js` | `linear-fake.test.js:7` |

## Deviations from plan

- `linear-workspaces.test.js` was split: side-by-side, switching and route cases are in `linear-isolation.test.js`, file-level upgrade cases in `linear-upgrade.test.js`, exchange cases in `linear-signin.test.js`.
- `linear-common.js:12` recognises the "Sign-in has not ended" refusal by its fixed text, because the route gives it no separate code.
- Workspaces are listed by name, so the order differs from the mockups' sample.
- `signin.json` can briefly hold a `cleaning_owner` mark (`attempts.js:129-132`). It stops sending until another person's leftover posts are dropped, also across a restart.

All other choices the workers made are `Choice:` lines in the PLAN.md Log.

## Routers

- `viewer/AGENTS.md`: rows for the new service files, pages and tests.
- `test-support/test-map.json`: rows for the new pages and fixtures.

No other router named a file that moved.

## Validation evidence

Run by the sub-lead on `00a9a2811`:

```text
npm --prefix viewer test -- <all linear-*.test.js> problem-report app-remove-project multi-repo-projects
# tests 370   # pass 370   # fail 0

npm --prefix viewer run test:browser -- test/project-linear.spec.js test/linear-settings.spec.js
  50 passed (44.5s)

node test-support/code-checks.js
code checks: passed        (size warnings only; pyflakes is not installed, so it was skipped)
```

Run earlier, on the T5 merge: `linear-settings`, `project-linear`, `app-repo-law`, `background-settings-surfaces` and `app-views` browser specs, 171 passed, 23 skipped, 0 failed.

The sub-lead broke the service three ways in a scratch copy (ticks one after another, no drop at start, a disconnected project losing its workspace). Each made its test fail.

### Check Once Built

All rows passed on `00a9a2811` in the runs above.

| # | Result | Evidence |
|---|---|---|
| 1 | pass | `linear-isolation.test.js:383` disconnecting a folder keeps its waiting post and restores its workspace on re-add |
| 2 | pass | `linear-isolation.test.js:315` early subscriber receives same-key results across projects and workspaces, including after restart |
| 3 | pass | `project-linear.spec.js:81` both pages check their workspaces and leaving project Settings stops its checks |
| 4 | pass | `project-linear.spec.js:106` client ID saved before the update is offered until it is used |
| 5 | pass | `project-linear.spec.js:194` through the page; `linear-isolation.test.js:284` choice gone from disk through the route |
| 6 | pass | `linear-isolation.test.js:350` a result settled during sign-out is delivered after sign-out and hub restart |
| 7 | pass | `linear-isolation.test.js:284` real routes reject a foreign machine |
| 8 | pass | `linear-isolation.test.js:218` an uncertain lookup waiting for a client slot is dropped once without another post |
| 9 | pass | `linear-isolation.test.js:175` a landed create remains possibly present after delivery, restart, and a return with a comment |

### Full run and later checks

Full run of `269da5574ca8c259efc6f1824ce3a17f25d706b8`, with the test cache off (`WHEELCHAIR_NO_CACHE=1`), so every suite really ran:

```text
commit 269da5574ca8c259efc6f1824ce3a17f25d706b8
suite viewer-browser exit 1 seconds 944
suite viewer-node exit 0 seconds 497
suite machine exit 1 seconds 513
suite test-support exit 1 seconds 60
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 36
suite sudo-helper exit 0 seconds 2
suite secret-helper exit 0 seconds 11
suite code-checks exit 0 seconds 28
```

Its five failures are outside Linear. Each was reproduced in a separate clone of the comparison commit `b577a37f645132c019ac5d74e81276fc0acbb0d7`, with the same test and error. The first four needed load: many copies at once.

| Suite | Test | Error, here and on main |
|---|---|---|
| machine | `screen.test.js:266` focus failure after a new window opens still returns a successful run | `call not logged: ... 'windowfocus'` |
| machine | `service.test.js:517` an unconfirmed first message never sends what someone typed while it was pending | actual `starting`, expected `ready` |
| viewer-browser | `app-mockup-split.spec.js:588` legacy image card pictures open the pair and its actions stay separate | `browserContext.waitForEvent: Test timeout of 30000ms exceeded` |
| viewer-browser | `app-needs.spec.js:332` updating a blocked AI waits, fails, and succeeds through the hub | `expect(locator).toContainText(expected) failed`, same received text |
| test-support | `test-cache.test.js:423` cached-run supports external repos | `0 !== 1`; fails whenever `WHEELCHAIR_NO_CACHE=1` is set, passes without it |

An earlier full run of the same commit, with the cache on, passed nine suites and failed `viewer-node` on one of the 36 tests in `app-planning-remote-single.test.js`. The log did not keep that test's name or error, so the cause is not known. The file then passed alone, in four parallel runs here and four on the comparison commit, and in the uncached run above.

Focused checks on later commits: None. Later commits change only this plan's files.

### After the history rewrite

Before publishing, the user had one private address removed from older versions of `PLAN.md`. That rewrote every commit on the branch, so commit ids written before this point in the plan files no longer exist in it. No file outside the plan folder changed. `269da5574` is now `036f991bb`.

Full run of the rewritten tip `2f22ee9d2eafd10f2a19a1af1f25335a2133ab62`, with the test cache on: all ten suites exit 0. Later commits change only this plan's files; the reuse query lists no focused checks.

## Known gaps / residual risks

- Nothing here was run against real Linear; every test uses the fake. The user's two-workspace test of 2026-12-30 (Decision 14) covered Linear's own behaviour, not this code.
- The fake reports a missing item with the code `ENTITY_NOT_FOUND`. Real Linear's code for that was not confirmed; another code would change only the error kind a caller sees when it updates or comments on a deleted item.
- Browser tests inject a 503 with the text "Could not reach the hub." to fail a read. The real routes answer 500 with other words; the page shows whichever text it gets.
- The comparison checkpoints of T3 and T11 were refused because those workers sent more than one result. Neither had screenshots.
- The plan's two Accepted Risks stand.

- One failure in the first full run was never identified (see Full run). The file has no Linear code in it.

## Remediation rounds

None. Verification 1 passed with no gaps.
