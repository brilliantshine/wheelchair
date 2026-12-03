---
slug: post-verify-card
date: 2026-12-02
implemented-by: "light / gpt-6-luna (T1); standard / gpt-6.1-terra (T2, T2b, T3, T4, T5)"
verified-by:
  - round: 1
    lane: "claude / claude-opus-5-5"
    checks: "gpt / gpt-6-luna, gpt-6.1-terra"
  - round: 2
    lane: "claude / claude-opus-5-5"
    checks: "gpt / gpt-6-luna, gpt-6.1-terra"
---

# Completion Report — Post-verification card with Skip

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1.1 `post_verify` schema & role validation (`head` or `commits`, reject caller `state`, lead-only) | this run | `viewer/app/card.js:24,50,99,247` | `viewer/test/app-post-verify.test.js` (test 1) |
| §1.2 Synchronous relay for `post_verify` and `resolve` in machine service | this run | `machine/service.js:2977-2991` | `machine/test/service.test.js` (`post_verify` and `resolve` no-spool + exact relay tests) |
| §1.3 Hub acceptance (`head`/`commits` repo-mode checks, full member alias check, duplicate running refusal, `state: 'running'`, non-singleton) | this run | `viewer/app/cards.js:78,155-165` | `viewer/test/app-post-verify.test.js` (test 2) |
| §1.3 `done` gate blocking active `post_verify` (fast-fail before `pr-gate.js` + authoritative check in `withThread`) and stamping `post_verify_card`/`post_verify_state` on `done` | this run | `viewer/app/hub.js:245`, `viewer/app/cards.js:167-170` | `viewer/test/app-post-verify.test.js` (tests 3, 5, 7) |
| §1.3 `resolve` on `post_verify` (`running` → `finished`, already-answered refusal) | this run | `viewer/app/card.js:306-310`, `viewer/app/cards.js:111` | `viewer/test/app-post-verify.test.js` (tests 5, 10) |
| §1.3 `retract` on `post_verify` (retractable list + error text, unblocks `done`, answered refusal) | this run | `viewer/app/card.js:317-321` | `viewer/test/app-post-verify.test.js` (test 6) |
| §1.4 `--post-verify <card-id>` CLI flag, `session list` `post_verify` + `post_verify_card`, `startSession`/`retryWaiting` validation & persistence | this run | `viewer/app/wc.js:105`, `viewer/app/sessions.js:338-345,364,438,899-904,929` | `viewer/test/app-post-verify.test.js` (test 4, integration 1) |
| §1.5 Pressing Skip (`threads.press` archive guard, `skip` validation, atomic `skipped` + `post_verify_cancel_pending` + waiting stop + `sessions.enqueue` without machine HTTP, dead-lead support) | this run | `viewer/app/threads.js:601-618` | `viewer/test/app-post-verify.test.js` (tests 7, 8, 10, integration 2) |
| §1.5 Deferred `Hub.press` `setImmediate` delivery + `cancelPostVerifySessions` (`withThread` + `stopManagedSession`, clearing `post_verify_cancel_pending`/`unanswered_start`, `pollDead` retry) | this run | `viewer/app/hub.js:321-332`, `viewer/app/sessions.js:1042-1058` | `viewer/test/app-post-verify.test.js` (test 7, integration 2) |
| §1.5 `archive()` retracts open running `post_verify` card | this run | `viewer/app/threads.js:425` | `viewer/test/app-post-verify.test.js` (integration 3) |
| §2.1 Thread status (`Verifying`, `working: true` without suppressing `collectNeeds`) | this run | `viewer/app/status.js:22-29,93` | `viewer/test/app-post-verify.test.js` (tests 9 & 11) |
| §2.2 Handoff export blocked while `post_verify` is running | this run | `viewer/app/handoff.js:130` | `viewer/test/app-post-verify.test.js` (tests 9 & 11) |
| §2.3 Auto-merge unchanged (does not fire when post-verification was skipped with no `check` card) | pre-existing (verified) | `viewer/app/auto-merge.js:27-31`, `viewer/app/cards.js:400` | `viewer/test/app-post-verify.test.js` (integration 4) |
| §3 Thread UI (`post_verify` running/skipped/finished/withdrawn rendering, `sigs`, explicit `press()` in-flight & poll/error cleanup, CSS theme variables matching agreed mockups) | this run | `viewer/pages/thread.js:1104,1414-1428,1921-1937,2377,2456`, `viewer/pages/thread.css:663-672` | `viewer/test/app-post-verify.spec.js` (mobile 390×844 & desktop 1024×768) |
| §4.1 Card specs (`cards.md`, `cards-lead.md`) | this run | `protocol/app/cards.md:54,230`, `protocol/app/cards-lead.md:196-220,223-242,273-290` | `viewer/test/protocol-rules.test.js` (56/56 pass) |
| §4.2 Lead protocol (`lead.md` order, head binding, lost-reply recovery, retries, Skip, normal completion, PR refusal, Quick/Skip unchanged, PR closed/superseded, restart recovery) | this run | `protocol/app/lead.md:642-735` | `viewer/test/protocol-rules.test.js` (56/56 pass) |
| §4.3 User guide updates (`docs/guide/`), `README.md` index entry, `Source:` line-number remap, and `API.md` | this run | `docs/guide/review-and-verification.md`, `docs/guide/README.md`, `docs/guide/cards.md`, `docs/guide/pull-requests.md`, `viewer/app/API.md:28,33`, plus shifted `Source:` citations across `docs/guide/*.md` | Source/README verification script (817 source refs, 108 links, 0 errors) |
| §4.4 Protocol test (`leadKinds`) | this run | `viewer/test/protocol-rules.test.js:34,181-182` | `viewer/test/protocol-rules.test.js` (56/56 pass) |

## Deviations from plan

- `viewer/pages/thread.js` / `viewer/pages/thread.css`: the card container uses `card-post_verify` (automatically assigned from `card-${card.kind}` for all cards, matching `card-package_done`) rather than hyphenated `card-post-verify`; `post-verify-running`, `post-verify-settled`, `post-verify-dot`, and `post-verify-hint` match the Spec verbatim.
- `viewer/test/protocol-rules.test.js:181-182`: updated two pre-existing assertions that matched the superseded post-`done` Check-it-yourself restart wording so they assert the new `post_verify` Quick/Skip and `done.post_verify_state` rules.

## Routers

None — this change moved no ownership and no router (`AGENTS.md`) named a file or responsibility that became false.

## Validation evidence

### 1. Merged targeted Node suites
Command: `node --test viewer/test/protocol-rules.test.js viewer/test/app-check-card.test.js viewer/test/app-done-gate.test.js viewer/test/app-auto-merge.test.js viewer/test/app-post-verify.test.js`

```text
1..103
# tests 103
# suites 0
# pass 103
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3164.430155
```

### 2. Playwright browser suite
Command: `npm --prefix viewer run test:browser -- test/app-post-verify.spec.js test/app-check-card.spec.js`

```text
Running 20 tests using 2 workers
  ✓  20 passed (11.7s)
```

### 3. Machine service suite
Command: `bash machine/test/run.sh` (worker T1) and `node --test machine/test/service.test.js` (sub-lead independent run):

```text
# worker T1 bash machine/test/run.sh: 1111 tests, 1109 pass, 0 fail, 2 skipped (exit 0)
# sub-lead node --test machine/test/service.test.js: 141 tests, 141 pass, 0 fail (exit 0)
```

### 4. User guide `Source:` & `README.md` link verification
Command: `python3 /tmp/t5-verify.py`

```text
Source references checked: 817
README links checked: 108
Errors: 0
```

### 5. Full verification suite (`test-support/full-run.sh` on verified commit `dbc4a786b`)
Command: `bash test-support/full-run.sh /tmp/wc-post-verify-card-45925a41fb9a/full-run-2`

```text
commit dbc4a786b2fd353bce83a6f83fd240ac685064a3
suite viewer-browser exit 1 seconds 711
suite viewer-node exit 0 seconds 148
suite machine exit 0 seconds 186
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 48
suite sudo-helper exit 0 seconds 9
```

All 10 `viewer-browser` failures were reproduced identically (same test, same error) on detached worktrees at comparison commit `8346f6b8f455a3cdf869e2e7cfdb7003343a82cf` (`origin/main`):
- `[chromium] › test/app-asides.spec.js:51:1` (`archiving makes all aside controls read-only and hides creation controls`) — 30000ms timeout at `page.unrouteAll`
- `[chromium] › test/app-hidden-tabs.spec.js:79:1` (`an aside poll pauses while hidden, and a closed aside is not polled on show`) — 30000ms timeout clicking `Aside 1 ·`, intercepted by `<nav class="col-list" aria-label="Threads">`
- `[chromium] › test/app-threads.spec.js:959:5` (`phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error`) — `Expected pattern: /You picked Not quite/, Received string: " Answered"`
- `[chromium]` & `[firefox] › test/background-rendering.spec.js:285:3` (1280px and 390px, 4 tests) — `locator('.v-group') Expected: 8, Received: 9`
- `[firefox] › test/app-accounts.spec.js:617:3`, `625:3`, `632:3` (3 `lead waiting line` tests) — `now + 3 * HOUR` crossed midnight after 9 PM local time (`Received string: "... about Thu 12:00 AM"` vs `/about \d/`)

## Known gaps / residual risks

Accepted risks recorded in `PLAN.md`:
1. Sub-second race where a verifier start request loses its reply before `machine/service.js` registers the session AND Collin presses Skip in that same window (Round 3 accepted risk).
2. Multi-repo omitted (unchanged) repository's default branch advancing between `post_verify` settlement and `done`, followed by a lead restart (Round 3 accepted risk).
3. Pre-existing Quick push-as-is `done` card that omitted `verification`, where the user later switches the completed thread to Full and the lead restarts (Round 3 accepted risk).

## Remediation rounds

### Remediation 1
- **Trigger:** Verification attempt 1 (`claude / claude-opus-5-5`) passed on `6fb4f091f` with 0 gaps, then `bash test-support/full-run.sh` on `6fb4f091f` failed `viewer-node` (`viewer/test/app-hub.test.js:2207`, line 2213) because that pre-existing test asserted the pre-`post_verify` `retractable` error string. (All 7 `viewer-browser` failures in `full-run-1` were reproduced identically on a detached worktree at baseline `8346f6b8f`.)
- **Fix:** Worker R1 (`light / gpt-6-luna`, commit `4559a2c92`) updated `viewer/test/app-hub.test.js:2213` to expect `'only a question, offer, approval, needs, sudo, command, deferred, reach, permit, progress or post_verify card can be retracted'`.
- **Validation:** Worker ran `node --test viewer/test/app-hub.test.js` (131/131 pass, exit 0); sub-lead verified `retract validates targets, removes pins and refuses stale presses` directly (1/1 pass, exit 0). Starting verification attempt 2 with picker base `6fb4f091f` and retry command `node --test viewer/test/app-hub.test.js`.
