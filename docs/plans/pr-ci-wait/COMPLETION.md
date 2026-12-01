---
slug: pr-ci-wait
date: 2026-12-01
implemented-by: standard / gpt-6.1-terra (T1–T5; sub-lead: gemini-4-neon)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra
---

# Completion Report — Skip the 5-minute PR wait on repos without CI

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1.1 Settings storage (`PR_CI_WAIT_MODES`, `projectPrCiWaitFor`, `projectCiSeenFor`, `recordProjectCiSeen`, `defaults`, `normalize`, `describe`) | this run | `viewer/app/settings.js:58-66`, `:84`, `:391-392`, `:533-539`, `:643` | `viewer/test/app-pr-ci-wait.test.js` (tests 1–3) |
| S1.2 HTTP route (`PUT /settings/project-pr-ci-wait`, `GET /settings`) | this run | `viewer/app/routes.js:438-448` | `viewer/test/app-pr-ci-wait.test.js` (test 4) |
| S1.3 API documentation (`GET /settings`, `PUT /settings/project-pr-ci-wait`, `POST /machine/session` list) | this run | `viewer/app/API.md:50`, `:55`, `:154` | `viewer/test/app-pr-ci-wait.test.js` & scout diff review |
| S2.1 Done gate check enforcement & identity-qualified `has_checks` (`judgePr`, `checkPr`) | this run | `viewer/app/pr-gate.js:14-47` | `viewer/test/app-done-gate.test.js`, `viewer/test/app-auto-merge.test.js`, `viewer/test/app-pr-ci-wait.test.js` |
| S2.2 Auto-learn CI observation on refused `done` cards (`acceptCard`) | this run | `viewer/app/hub.js:270-278` | `viewer/test/app-pr-ci-wait.test.js` (S2 cases 4–6) |
| S2.3 Auto-learn CI observation during `pollMerged` with `Promise.allSettled` | this run | `viewer/app/threads.js:640-650` | `viewer/test/app-pr-ci-wait.test.js` (S2 cases 7–8), `viewer/test/multi-repo-projects.test.js` |
| S3.1 Session delivery (`POST /machine/session` `list` `pr_ci_wait` single & multi-repo) | this run | `viewer/app/sessions.js:885-896` | `viewer/test/app-pr-ci-wait.test.js` (tests 4–6) |
| S3.2 Compact CLI delivery (`wc.js session list` `pr_ci_wait`) | this run | `viewer/app/wc.js:279` | `viewer/test/app-pr-ci-wait.test.js` (test 7) |
| S4.1–S4.3 Foreground PR poller (`--no-checks-wait`, `--repo-dir`, `--ci-seen`, `--ci-seen-repos`, `has_workflow_files`, `needs_empty_wait`, `CLEAN`/`HAS_HOOKS`/`BLOCKED` check enforcement, `MERGED` exempt) | this run | `viewer/app/pr-wait.py:4-57`, `:100-104`, `:135-141` | `viewer/test/pr-wait.test.js` (23 tests) |
| S5.1 Projects page HTML (`#pr-ci-wait-heading`, `#pr-ci-wait-modes`, `#pr-ci-wait-status`, `#pr-ci-wait-seen`, `#pr-ci-wait-shared`) | this run | `viewer/pages/projects.html:100-121` | `viewer/test/app-pr-ci-wait.spec.js`, `viewer/test/app-verification-options.spec.js` |
| S5.2 Projects page JS (`prCiWait`, `ciSeen`, `inFlightProjectWrites`, `savedPrCiWait`, `renderPrCiWait`, `savePrCiWait`) | this run | `viewer/pages/projects.js:46-47`, `:493`, `:530`, `:549`, `:569-625`, `:800`, `:905`, `:992` | `viewer/test/app-pr-ci-wait.spec.js`, `viewer/test/app-verification-options.spec.js` |
| S6.1 Lead protocol (`protocol/app/lead.md`) | this run | `protocol/app/lead.md:759-790` | `viewer/test/protocol-rules.test.js` (56 tests) |
| S6.2 User guide (`docs/guide/pull-requests.md`, `docs/guide/projects-and-tools.md`, `docs/guide/README.md` check, shifted `Source:` refs across `docs/guide/`) | this run | `docs/guide/pull-requests.md:7-15`, `docs/guide/projects-and-tools.md:13-15`, plus remapped `Source:` refs in `asides-diagrams-mockups.md`, `handoffs.md`, `recipes.md`, `settings.md`, `stubs.md`, `sudo.md`, `threads.md` | `docs/plans/pr-ci-wait/reports/T5.md` (`difflib` remap from merge-base `e921e46380b2ab9906a34735e7a40a68d0ee7792`) |
| S7.1 Unit, route, session, CLI & auto-learn tests (`viewer/test/app-pr-ci-wait.test.js`) | this run | `viewer/test/app-pr-ci-wait.test.js:1-120` | `node --test viewer/test/app-pr-ci-wait.test.js` |
| S7.2 Playwright browser tests (`viewer/test/app-pr-ci-wait.spec.js`) | this run | `viewer/test/app-pr-ci-wait.spec.js:1-78` | `npm --prefix viewer run test:browser -- test/app-pr-ci-wait.spec.js test/app-verification-options.spec.js` |
| S7.3 Poller tests (`viewer/test/pr-wait.test.js`) | this run | `viewer/test/pr-wait.test.js:83-181` | `node --test viewer/test/pr-wait.test.js` |
| S7.4 Done gate tests (`viewer/test/app-done-gate.test.js`) | this run | `viewer/test/app-done-gate.test.js:18-24` | `node --test viewer/test/app-done-gate.test.js` |

## Deviations from plan

- In `viewer/test/app-verification-options.spec.js:55,300`, existing unscoped `.proj-legend` and `.proj-verify` locators matched both the Verification section and the new PR checks wait `<section class="proj-verify">`. Scoped those two locators to `section[aria-labelledby="verification-heading"]` so the existing browser suite passes cleanly.
- No other deviations from the Spec.

## Routers

None — this change moved no ownership and no router (`AGENTS.md`) named a file it touched in a way that became false.

## Validation evidence

All targeted Validation commands from `PLAN.md` were run and passed (details in `docs/plans/pr-ci-wait/reports/T1.md` through `T5.md`):

1. `node --test viewer/test/app-pr-ci-wait.test.js viewer/test/app-verification-options.test.js`: **exit 0** (11/11 passed in T1; expanded to 10 tests in `app-pr-ci-wait.test.js` in T3)
2. `node --test viewer/test/app-done-gate.test.js viewer/test/app-auto-merge.test.js viewer/test/multi-repo-projects.test.js viewer/test/app-pr-ci-wait.test.js`: **exit 0** (71/71 passed)
3. `node --test viewer/test/pr-wait.test.js`: **exit 0** (23/23 passed)
4. `npm --prefix viewer run test:browser -- test/app-pr-ci-wait.spec.js test/app-verification-options.spec.js`: **exit 0** (45 passed, 4 optional screenshot tests skipped across Chromium and Firefox)
5. `node --test viewer/test/protocol-rules.test.js`: **exit 0** (56/56 passed)
6. `node --test machine/test/name-guard.test.js`: **exit 0** (2/2 passed)

### Pre-push full run (`bash test-support/full-run.sh`, commit `a47dbe631195c7df723354a93767b4e9445c010c`)

```text
commit a47dbe631195c7df723354a93767b4e9445c010c
suite viewer-browser exit 1 seconds 639
suite viewer-node exit 0 seconds 139
suite machine exit 0 seconds 178
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 18
suite install exit 0 seconds 50
suite sudo-helper exit 0 seconds 9
```

**`viewer-browser` failures confirmed already on main (comparison commit `e921e46380b2ab9906a34735e7a40a68d0ee7792`):**
7 of 8 suites exited 0; in `viewer-browser` (2233 passed, 43 skipped, 3 failed), all 3 failing tests were re-run in a clean detached clone at `e921e46380b2ab9906a34735e7a40a68d0ee7792` and failed with the exact same errors:
1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — `Test timeout of 30000ms exceeded.` / `Error: page.unrouteAll: Target page, context or browser has been closed` at `app-asides.spec.js:87:15`.
2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — `Error: locator.click: Test timeout of 30000ms exceeded.` / `<nav class="col-list" aria-label="Threads">…</nav> intercepts pointer events` at `app-hidden-tabs.spec.js:94:57`.
3. `[chromium] › test/app-threads.spec.js:840:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — `Expected pattern: /You picked Not quite/`, `Received string: " Answered"` at `app-threads.spec.js:849:51`.

## Known gaps / residual risks

- As documented in `PLAN.md` Edge cases, on a repo without `.github/workflows/` that uses external CI, PR #1 learning is best-effort timing (captured by refused `done` or 60-second `pollMerged` while the thread remains in the polling set); if external CI only appears after the thread is archived or already merged, the user can set the project to `Wait 5 min` on the Projects page.

## Remediation rounds

(None.)
