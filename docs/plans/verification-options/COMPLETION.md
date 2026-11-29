---
slug: verification-options
date: 2026-11-28
implemented-by: standard (gpt / gpt-6.1-terra: T1, T2, T3, R1; claude / claude-sonnet-5-5: T4, R2)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard (gpt / gpt-6.1-terra, claude / claude-sonnet-5-5)
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: standard (gpt / gpt-6.1-terra, claude / claude-sonnet-5-5)
  - round: 2
    lane: claude / claude-opus-5-5
    checks: standard (gpt / gpt-6.1-terra, claude / claude-sonnet-5-5)
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: standard (gpt / gpt-6.1-terra, claude / claude-sonnet-5-5)
---

# Completion Report — Shorter or skipped verification

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1.1 Canonical values & settings storage (`VERIFICATION_LEVELS`, `projectVerificationFor`, `effectiveVerification`, `project_verification`, canonicalization, `settings.describe`) | this run | `viewer/app/settings.js:57-67`, `viewer/app/settings.js:347`, `viewer/app/settings.js:546`, `viewer/app/settings.js:561` | `viewer/test/app-verification-options.test.js` ("verification settings normalize and resolve overrides", "settings, creation, overrides and chat expose verification state") |
| 1.2 Settings API (`PUT /settings/project-verification`, `GET /new-thread` `project_verification`) | this run | `viewer/app/routes.js:197`, `viewer/app/routes.js:263-271` | `viewer/test/app-verification-options.test.js` ("settings, creation, overrides and chat expose verification state"), `viewer/test/app-verification-options.spec.js` |
| 1.3 Thread record and creation (`emptyThread` `verification: null`, `POST /threads` normal & stub validation) | this run | `viewer/app/threads.js:24`, `viewer/app/threads.js:67-68` | `viewer/test/app-verification-options.test.js`, `viewer/test/app-verification-options.spec.js` |
| 1.4 Updating thread verification override (`PUT /threads/:id/verification`, `views.readStatus` guard, `hub.withThread`, guards, live `lead`/`sub-lead` hidden notice) | this run | `viewer/app/views.js:119`, `viewer/app/routes.js:669-692` | `viewer/test/app-verification-options.test.js` ("thread guards and notices use live sessions and status"), `viewer/test/app-verification-options.spec.js` |
| 1.5 Thread chat view (`GET /threads/:id/chat` fields `verification`, `project_verification`, `effective_verification`, `verification_locked`) | this run | `viewer/app/chat.js:150-156` | `viewer/test/app-verification-options.test.js`, `viewer/test/app-verification-options.spec.js` |
| 1.6 Handoff export/import/validation (omit when null, allow optional valid levels, `op.carried.verification`, apply inside `runLocked`) | this run | `viewer/app/handoff.js:23`, `viewer/app/handoff.js:77`, `viewer/app/handoff-ops.js:16`, `viewer/app/handoff-ops.js:102` | `viewer/test/app-handoff.test.js` ("handoff carries only explicit valid verification overrides"), `viewer/test/app-handoff-ops.test.js` ("cancelled advance keeps existing verification") |
| 2.1–2.2 `wc.js session list` & `sessions.sessionRequest` returning `verification` | this run | `viewer/app/sessions.js:787`, `viewer/app/wc.js:242` | `viewer/test/app-verification-options.test.js` ("session list returns effective verification", "wc session list retains the verification field in compact output") |
| 2.3 Starting instructions (`roleLayers` verification line for `lead`/`sub-lead` at `quick`/`skip`, omitted for `full` and `verifier`) | this run | `viewer/app/sessions.js:373`, `viewer/app/settings.js:235`, `viewer/app/settings.js:260` | `viewer/test/app-verification-options.test.js` ("role layers reach rendered lead and sub-lead prompts only for lighter levels") |
| 3.1 `done` card `verification` field (`'quick' \| 'skip'`, 422 on invalid or combined with `verified: true`, immutable storage, `cards-lead.md` docs) | this run | `viewer/app/card.js:159`, `viewer/app/card.js:222`, `viewer/app/cards.js:118`, `protocol/app/cards-lead.md:136` | `viewer/test/app-done-gate.test.js` ("done verification validates and is retained by the hub"), `viewer/test/protocol-rules.test.js` |
| 3.2 Auto-merge Gate 1 safeguard (`afterCheck` silent return on `currentDone(thread)?.verification` in `'quick' \| 'skip'`) | this run | `viewer/app/auto-merge.js:27-28` | `viewer/test/app-auto-merge.test.js` ("quick and skip done cards stop auto-merge silently") |
| 4.1 Settings -> Threads UI (Verification defaults section, per-project segmented control, `PUT /settings/project-verification`, legend, empty note) | this run | `viewer/pages/settings.js:246`, `viewer/pages/settings.js:1354-1435`, `viewer/pages/settings.css:505` | `viewer/test/app-verification-options.spec.js` (Settings, Threads), `viewer/test/app-settings.spec.js` |
| 4.2 New Thread UI (Verification selector with dynamic `Project default (<Full\|Quick\|Skip>)`, Start & Save for later) | this run | `viewer/pages/new.html:28-36`, `viewer/pages/new.js:71`, `viewer/pages/new.js:166`, `viewer/pages/new.js:260`, `viewer/pages/new.js:294`, `viewer/pages/new.css:11` | `viewer/test/app-verification-options.spec.js` (New thread), `viewer/test/app-new-thread.spec.js` |
| 4.3 Thread page UI (`#head` verification control, amber for Quick/Skip, locked/disabled title, inline error; `.done-status` panel strictly from `card.verification`) | this run | `viewer/pages/thread.js:242-278`, `viewer/pages/thread.js:320-346`, `viewer/pages/thread.js:1400-1425`, `viewer/pages/thread.js:1742`, `viewer/pages/thread.js:1802`, `viewer/pages/thread.css:16`, `viewer/pages/thread.css:187` | `viewer/test/app-verification-options.spec.js` (Thread page), `viewer/test/app-threads.spec.js` |
| 5.1 `protocol/app/lead.md` (Verification levels section, cross-references across all flows, exact-head `done.verification: 'quick'`, Skip `implementing -> done`, Step 10 normal/restart, restart during PR readiness) | this run | `protocol/app/lead.md:143-195`, `protocol/app/lead.md:606` | `viewer/test/protocol-rules.test.js` ("verification levels carry the build outcome across roles", "done and check rules preserve verification evidence") |
| 5.2 `protocol/app/sub-lead.md` (Level-aware completion for `full`/`quick`/`skip`, 1 Quick verifier, Skip leaves `implementing`, restart while `verifying` never switches to `skip`) | this run | `protocol/app/sub-lead.md:33`, `protocol/app/sub-lead.md:228-260` | `viewer/test/protocol-rules.test.js` |
| 5.3 `protocol/app/verifier.md` (`## Quick verification` section before `## Steps only` overriding conflicting parts of `## How to check`) | this run | `protocol/app/verifier.md:84-93` | `viewer/test/protocol-rules.test.js` |
| 5.4 Repo law amendments (`protocol/app/repo-law.md`, `CONTRIBUTING.md`, `AGENTS.md`) | this run | `protocol/app/repo-law.md:24`, `CONTRIBUTING.md:33-38`, `CONTRIBUTING.md:75`, `AGENTS.md:80-82` | `viewer/test/protocol-rules.test.js` ("full-run scope is consistent with repo law") |

## Deviations from plan

- Settings heading uses the agreed mockup's `"Verification defaults"` rather than Spec 4.1 prose's `"Project verification defaults"`.
- Added `app-verification-options.spec.js` to `viewer/test/firefox-specs.js` per `AGENTS.md` because the spec tests horizontal scroll containment (`noSideScroll`).
- Existing app elements outside the verification-options mockups are preserved to keep existing suites green: New Thread uses a native `<select>` (rather than the mockup's static inline `.options` preview) and stacked full-width phone action buttons (`viewer/test/app-new-thread.spec.js:29`); the thread header keeps existing PR/terminal/Agents/Export/Archive buttons, and the `done` card keeps its existing seal, "What you can do now", and green "Review pull request" button (`viewer/test/app-threads.spec.js`).

## Routers

- `AGENTS.md`: updated `## Test picker and full run` (per Spec 5.4) to state that the pre-push full-run requirement applies to `full` verification threads (`quick` and `skip` threads do not run it). No directory ownership moved.

## Validation evidence

### Targeted Node unit tests

Command:
```bash
node --test viewer/test/app-verification-options.test.js viewer/test/app-settings.test.js viewer/test/app-new-thread.test.js viewer/test/app-auto-merge.test.js viewer/test/app-handoff.test.js viewer/test/app-handoff-ops.test.js viewer/test/app-done-gate.test.js viewer/test/protocol-rules.test.js
```

Result (exit 0):
```text
ℹ tests 170
ℹ suites 0
ℹ pass 170
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 18440.178379
```

### Targeted Playwright browser tests (4 specs, Chromium + Firefox)

Command (on T4 branch before adding `app-verification-options.spec.js` to `firefox-specs.js`):
```bash
npm --prefix viewer run test:browser -- test/app-verification-options.spec.js test/app-settings.spec.js test/app-new-thread.spec.js test/app-threads.spec.js
```

Result (exit 0):
```text
  4 skipped
  427 passed (6.5m)
```

Command (after adding `app-verification-options.spec.js` to `viewer/test/firefox-specs.js`, running in both Chromium and Firefox):
```bash
npm --prefix viewer run test:browser -- test/app-verification-options.spec.js
```

Result (exit 0):
```text
  4 skipped
  34 passed (29.3s)
```
(The 4 skips are the opt-in `WC_SCREENSHOTS` mockup capture tests; all 8 screenshots were captured and posted as `image` cards with mockup comparisons.)

## Known gaps / residual risks

- Accepted Risks recorded in `docs/plans/verification-options/PLAN.md` (6 rare paths from review rounds 2–5, plus 2 rare paths from `verification-1` and `verification-2`).

### Full run (`bash test-support/full-run.sh`) on verified commit `50a31748`

`summary.txt`:
```text
commit 50a31748eed3a27bc932a988486812386fcc7174
suite viewer-browser exit 0 seconds 509
suite viewer-node exit 1 seconds 111
suite machine exit 1 seconds 124
suite test-support exit 0 seconds 28
suite sensitivity exit 0 seconds 7
suite codex exit 0 seconds 29
suite install exit 0 seconds 81
suite sudo-helper exit 1 seconds 9
```

Pre-existing failures confirmed identical (same test, same error) at comparison commit `117ff9e85eab58e071758ad48e7beb97e91d6266` (`main`):
- `viewer-node`: `viewer/test/app-slug.test.js:44` ("a plan directory committed on the thread branch is found against its upstream") and `:66` ("a file committed into an existing plan directory does not claim that plan") — `AssertionError: [] !== ['new-thing']` (confirmed identical at `117ff9e8`).
- `machine`: `machine/test/aside-turns.test.js:153` ("Pi asides validate, fork, resume, settle and redact" — `'failed' !== 'ok'`), `machine/test/harness-install.test.js:13` ("detached install routes persist through service restart and validate" — `1 !== 22`), `machine/test/kimi.test.js:166` ("new login clears previous result and uses exact target" — `Error: Kimi Code is not installed`) (all 3 confirmed identical at `117ff9e8`).
- `sudo-helper`: `python3 -m unittest discover -s sudo-helper/test` passed 9/9; `bash sudo-helper/test/install-test.sh` exited 1 with no output (confirmed identical exit 1 at `117ff9e8`).

## Remediation rounds

### Remediation 1 (after Verification Pass 1 on `fa0fe52a`)

- **Pass 1 verifiers:** `claude / claude-opus-5-5` (`VERDICT: PASS`); `gpt / gpt-6.2-sol` (`VERDICT: FAIL`).
- **Accepted rare path:** Quick-to-Skip override saved during the brief window between sub-lead reading `session list` and committing `status: verifying` recorded in `PLAN.md` Accepted Risks (`verification-1`).
- **R1 (`gpt / gpt-6.1-terra`):** Excluded hidden `source: 'app'` notices from `chat.queued` (`viewer/app/chat.js:171`) and added regression test in `viewer/test/app-verification-options.test.js:82`. Validation: `node --test viewer/test/app-verification-options.test.js viewer/test/app-chat.test.js` (exit 0, 35/35 pass).
- **R2 (`claude / claude-sonnet-5-5`):**
  - Guarded `poll()` in `viewer/pages/thread.js:1802` against overwriting optimistic verification state while `verifySaving` is true, with Playwright test (`viewer/test/app-verification-options.spec.js:206`).
  - Fixed `viewer/test/app-spot-comment.spec.js:63:1` far-corner regression in Chromium and Firefox by keeping phone `.meta` on one swipeable line and tightening phone header row gap (`viewer/pages/thread.css:260,265`).
  - Moved Settings -> Threads "Verification defaults" directly after Tool steps (`viewer/pages/settings.js:1426`) so it appears on entry matching `mockup-settings-*.html`.
  - Validation: `npm --prefix viewer run test:browser -- test/app-spot-comment.spec.js test/app-verification-options.spec.js` (exit 0, 76 passed, 4 opt-in screenshot skips).
