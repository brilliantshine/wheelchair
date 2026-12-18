---
slug: voice-mode
date: 2026-12-17
implemented-by: "T1: standard gpt-6-luna → standard xhigh → heavy gpt-6.1-terra → heavy xhigh (accepted); T2: standard gpt-6-luna → standard xhigh (accepted); T3: standard gpt-6-luna → light gpt-6-luna exact-text (accepted); T4: light gpt-6-luna; sub-lead: claude-opus-5-5"
verified-by:
  - round: 1
    lane: top tier, gemini-3.8-flash-high
    checks: gpt-6-luna / gpt-6.1-terra (T1–T4)
  - round: 2
    lane: top tier, gemini-3.8-flash-high
    checks: gpt-6-luna (T5–T7)
  - round: 3
    lane: top tier, gemini-3.8-flash-high
    checks: gpt-6-luna (T8–T9)
---

# Completion Report — Voice mode

Written for a hostile reviewer: every claim checkable, no claim without evidence.

```yaml
verified-by:
  - round: 1
    lane: top tier, gemini-3.8-flash-high
    checks: gpt-6-luna / gpt-6.1-terra (T1–T4)
  - round: 2
    lane: top tier, gemini-3.8-flash-high
    checks: gpt-6-luna (T5–T7)
  - round: 3
    lane: top tier, gemini-3.8-flash-high
    checks: gpt-6-luna (T8–T9)
```

## Spec coverage

All items are `this run`; Prior Work lists nothing pre-existing. Line numbers are at the Remediation 2 tip (see Remediation rounds); the Validation evidence section keeps the attempt-1 runs as they were. Tests: `viewer/test/voice.test.js` (Node) and `viewer/test/app-voice.spec.js` (Playwright, Chromium and Firefox, fakes injected with `page.addInitScript`).

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 `WCVoice` module, Node-exported pure helpers | this run | `viewer/pages/voice.js:292`, `voice.js:1422-1443`, `voice.js:1466` | `voice.test.js:4` (require) and all Node tests |
| S1 browser recognition en-US, interim, continuous; `speechSynthesis` | this run | `voice.js:296-309`, `voice.js:378-403` | browser tests drive the fake recognizer through this engine (`app-voice.spec.js:78-91`) |
| S1 engine interface `listen`/`speak` → `{stop, abort}` / `{stop}`, swappable | this run | `voice.js:494-509`, `voice.js:355-376`, `voice.js:408-416` | indirectly by every browser test (fakes behind the browser engine) |
| S1 level meter from recognizer events; no `getUserMedia` | this run | `voice.js:319-330`, `voice.js:350` | no `getUserMedia`: `app-voice.spec.js:406`, `:1030`; meter motion: no automated test |
| S1 unsupported: mic shows the note; switch hidden without speech synthesis | this run | `voice.js:779-785`, `voice.js:1081` | `app-voice.spec.js:194` |
| S1 no audio stored; nothing extra sent | this run | send goes only through the composer's existing submit, `thread.js:6947-6949` | review-off send test `app-voice.spec.js:109-128` asserts one `/messages` POST |
| S2 spoken form: drop code, tables, lists, heading markup, URLs, paths, Markdown | this run | `voice.js:17-69` | `voice.test.js:7`, `:12`, `:17`, `:34`, `:39`, `:44`, `voice.test.js:22` (headings on every line), `:26` (file names before punctuation) |
| S2 first 1–2 sentences, ≤40 words, "More on screen." when cut/dropped, empty → "New reply. More on screen." | this run | `voice.js:83-98` | `voice.test.js:49`, `:60`, `:67`, `:72`; `app-voice.spec.js:229`, `voice.test.js:30` (decimals kept) |
| S3 no card answered by voice; mics/shortcut fill only their message box | this run | targets are composers only `voice.js:966-976`, `:1224`; no press/click path in `voice.js` | `app-voice.spec.js:295`, `:324`, `:1000` (own-words box untouched) |
| S3 card reading goes through `WCVoice` | this run | `voice.js:1458` (`speakCard`), `thread.js:3200-3209`, `assistant-popup.js:966` | `app-voice.spec.js:272` |
| S4 announced kinds and text "A card needs you on screen: <title>" | this run | `voice.js:1445-1453`, `voice.js:594-596` | announcement matrix `app-voice.spec.js:509-534`; `voice.test.js:149-166` |
| S5 thread composer mic, ≥48 px, switch beside it | this run | `thread.js:6938-6945`, `thread.css:616-675` | `app-voice.spec.js:36-47`; capture `:569` |
| S5 pop-up composer mic, same module, no switch; `voice.js` loaded before the pop-up | this run | `assistant-popup.js:114-121` (`showSwitch: false`), `nav.js:357` | `app-voice.spec.js:776`, `:786`, `:831` |
| S5 one controller per page; shortcut target (focused conversation → open pop-up → thread composer; none → nothing) | this run | `voice.js:471-475`, `voice.js:771-777`, `voice.js:985-992` | `app-voice.spec.js:413`, `:855`, `:872`, `:889`, `:912` |
| S6 tap to start/stop; hold ≥400 ms then release stops | this run | `voice.js:1288-1331` (400 ms at `:1301`) | `app-voice.spec.js:61-76` |
| S6 shortcut hold (works in text boxes), <200 ms press does nothing, Esc discards | this run | `voice.js:960-976`, `voice.js:1017-1023`, `voice.js:916-920`, key names matched by event code `voice.js:182`, `:186`, `:980`, `:1027` | `app-voice.spec.js:78-91`, `:130-141`, `:143-153`; pop-up Esc keeps the pop-up open `app-voice.spec.js:798`; arrow-key shortcut `app-voice.spec.js:93` |
| S6 live words appended to draft with a space; Mic on / Listening / Cancel listening | this run | `voice.js:867-877`, `voice.js:813-832`, `voice.js:1066-1070` | `app-voice.spec.js:78`, `:117`, `:155-170` |
| S6 review on keeps text; review off sends via the composer's normal send | this run | `voice.js:938-940`, `thread.js:6938-6949`, `assistant-popup.js:118` | `app-voice.spec.js:78-128`; pop-up `:831` |
| S6 nothing heard → "I didn't catch that" 3 s; listening stops speech | this run | `voice.js:932-937`, `voice.js:1389-1391`, `voice.js:778` | `app-voice.spec.js:206-215`; stop-on-listen: no dedicated test |
| S7 recognition only while listening; hidden page stops, keeps text, cancels speech; blur ends only shortcut sessions; closing the pop-up stops listening and keeps the words | this run | `voice.js:884-904`, `voice.js:1041-1049`, `voice.js:921-925`, `voice.js:1415`, `voice.js:1462-1464`, `assistant-popup.js:1485` | `app-voice.spec.js:172-182`, `:537-550`, `:1035-1046`, `app-voice.spec.js:813` |
| S7 refused / unsupported / other-error notes | this run | `voice.js:779-784`, `voice.js:944-957` | `app-voice.spec.js:184-227` |
| S7 no mic-blocking header; `viewer/server.js` CSP unchanged | this run | `git diff --stat` of the build shows no `viewer/server.js` change | review of diff |
| S8 switch off by default, per browser; pop-up follows `voice-spoken` | this run | `voice.js:6`, `voice.js:1051-1053`, `voice.js:626-628` | `app-voice.spec.js:421-428`, `:743-759` |
| S8 unlocking: priming on switch-on and first gesture; 2 s / refusal → "Tap to turn on spoken replies" | this run | `voice.js:479-490`, `voice.js:517-531`, `voice.js:658-714`, `voice.js:763-769`, `voice.js:1367-1375` | `app-voice.spec.js:355-419` |
| S8 only new lead/assistant replies spoken (S2 form); new question read with lettered choices (no letters for mockup approval) and "Tap a choice on screen."; one at a time | this run | `thread.js:3149-3209`, `assistant-popup.js:845-986`, `assistant-popup.js:1451-1465`, `voice.js:586-624`, `voice.js:653-654` | `app-voice.spec.js:229-251`, `:272-294`, `:450-511`, `:929-998` |
| S8 Stop speaking (also mic and shortcut) stops and clears the queue; survives redraws; never sends | this run | `voice.js:731-747`, `voice.js:1091-1165`, `assistant-popup.js:937-938`, `thread.js:3147-3150` | `app-voice.spec.js:253-270`, `:1048-1068`, `:1070-1104` |
| S8 non-refusal speech error skips the item | this run | `voice.js:710-713` | no dedicated test |
| S9 five per-browser keys, defaults, invalid values → defaults, shortcut capture with refusal, voice list, speed 0.75–1.5 | this run | `voice.js:5-11`, `voice.js:110-233`, `settings.js:1041-1131`, `settings.html:17` | `voice.test.js:76-147`; `app-voice.spec.js:659-769`; arrow and numpad shortcuts `voice.test.js:131` |
| S9 default voice is the browser's English voice (utterance language en-US) | this run (T4) | `voice.js:391` | `app-voice.spec.js:229` test asserts `utterance.lang === 'en-US'` |
| S10 guide pages and router | this run | `docs/guide/threads.md:5-17`, `docs/guide/settings.md:5-9`, `docs/guide/assistant-and-project-lead.md:5-9`, `docs/guide/cards.md:5-9`, `docs/guide/README.md` (4 sections), `viewer/AGENTS.md:132` | Source-line and README-anchor checks below |
| S11 not doing | this run | no card answering, no hands-free, no server/hub/protocol change: build diff touches only `viewer/pages/*`, `viewer/test/*`, `docs/guide/*`, `viewer/AGENTS.md`, `docs/plans/voice-mode/*` and the planning map `docs/maps/voice-browser-surfaces.md` | diff stat below |

## Deviations from plan

- **sudo and command announcements are state-gated** (`voice.js:1450-1451`): sudo is announced only while `waiting`, command only while `waiting` or `starting`. S4 lists the kinds without a state. Reason: S4's text is "A card needs you on screen", and a finished sudo or command card no longer needs the user. T1's logged choice; the guide says so (`docs/guide/cards.md`).
- **`needs` "lead-posted" read as `system !== true`** (`voice.js:1448`): app-posted needs cards carry `system: true`.
- **Settings Voice and Speed are two rows**; the mockup groups them in one. S9 lists them separately.
- **Speed control**: a select with four presets (0.75×, 1×, 1.25×, 1.5×) plus the stored value when it is another in-range number; any 0.75–1.5 value is accepted from storage.
- **The Settings page's own Spoken replies row does not prime speech** (only the composer switch and the first gesture on a page with speech do). Settings never speaks, and the first tap on a thread page primes.

## Routers

- `viewer/AGENTS.md`: new row for `pages/voice.js` (what it owns and who loads it). The `assistant-popup.js` row stays true (it still owns the pop-up; voice controls come from `voice.js`).
- No other router names a file this change touched in a way that became untrue.

## Validation evidence

Build tip: code at `e4cb890b897de9e986ff9f137bdea5eeafa2cbe5` (T4), merged into `wc/f818032e3681` at `1b3b74eaf`; later commits on the branch change only `docs/plans/voice-mode/`. Comparison commit (merge-base with `main`): `f78ec313b802359f77d90e5558bb699858016c63`.

Run by the sub-lead (not copied from worker reports):

`npm --prefix viewer test -- test/voice.test.js` on `e4cb890b8` (T4 branch, same code as the build tip):

```text
# pass 19
# fail 0
```

`npm --prefix viewer run test:browser -- test/app-voice.spec.js` on `e4cb890b8` (Chromium and Firefox; the 4 skips are the two screenshot-capture tests, gated on `VOICE_SHOTS_DIR`):

```text
  4 skipped
  122 passed (2.3m)
```

Existing specs (Spec Validation list plus the pop-up, assistant and Settings specs), on `a9478fdce` (T2 tip). Since then the code changed only by T4's one line in `voice.js:386` and its test assertion; the voice spec above covers that line:

`npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js test/app-assistant.spec.js test/app-assistant-phone.spec.js test/app-private-secret-card.spec.js test/app-settings.spec.js test/app-settings-hold.spec.js test/app-send-now.spec.js test/app-threads.spec.js test/app-chat-stability.spec.js`

```text
  2 skipped
  797 passed (14.3m)
```

Guide checks on the build tip (every `Source:` reference in the four voice answers resolves inside its file; every `docs/guide/README.md` anchor resolves to a heading):

```text
all Source lines resolve
all README anchors resolve
```

Each guide reference was also checked line by line against the code by a review helper after T3 and after T4's line shift (PLAN.md Log).

`viewer/server.js` is unchanged since the comparison commit (`git diff --stat f78ec313b HEAD -- viewer/server.js` is empty).

Screenshots at 390×844 / 1280×800, compared with the agreed mockups and published as comparisons (checkpoints `voice-T1-accept`, `voice-T2-accept`): thread composer ready (phone, desktop), listening, speaking, question reading, mic unavailable, pop-up composer, Settings Voice rows.

### Full run and later checks

- Full run 1 on the verified commit, `summary.txt` unedited:

```text
commit 0f1f2388f685a007e31f0e4f677d56eafc6284dc
suite viewer-browser exit 1 seconds 2727
suite viewer-node exit 124 seconds 907
suite machine exit 124 seconds 1212
suite test-support exit 1 seconds 307
suite sensitivity exit 0 seconds 17
suite codex exit 0 seconds 64
suite install exit 0 seconds 212
suite sudo-helper exit 0 seconds 11
suite secret-helper exit 0 seconds 37
```

- Full run 2 on the same commit (re-run after run 1 to rule out a one-off), `summary.txt` unedited:

```text
commit 0f1f2388f685a007e31f0e4f677d56eafc6284dc
suite viewer-browser exit 1 seconds 2703
suite viewer-node exit 124 seconds 902
suite machine exit 124 seconds 1213
suite test-support exit 1 seconds 312
suite sensitivity exit 0 seconds 13
suite codex exit 0 seconds 54
suite install exit 0 seconds 211
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 36
```

- Same runner on the comparison commit (`main` merge-base), in a scratch clone, `summary.txt` unedited:

```text
commit f78ec313b802359f77d90e5558bb699858016c63
suite viewer-browser exit 1 seconds 2660
suite viewer-node exit 124 seconds 902
suite machine exit 124 seconds 1212
suite test-support exit 1 seconds 305
suite sensitivity exit 0 seconds 21
suite codex exit 0 seconds 63
suite install exit 0 seconds 132
suite sudo-helper exit 0 seconds 11
suite secret-helper exit 0 seconds 36
```

The same four suites fail on the comparison commit with the same exits: `viewer-node` and `machine` hit their supervisor timeouts (900 s and 1200 s), `test-support` fails the same four `full-run.test.js` "summary and exit" cases, and `viewer-browser` fails timing-sensitive tests. The load average was about 22 on 12 cores during each run, and the runs themselves cause it.

Run 1's 34 failing tests, compared one by one with the comparison-commit run (same test file and name):

- 26 also fail on the comparison commit. Among them: `browser.spec.js:2158` (both browsers, 120 s timeout), `app-mockups.spec.js:1276` (Firefox, both sizes), `app-chat-stability.spec.js:1030`, `app-project-board.spec.js:416`, `char-hook.test.js:146` (same error `bridge_started_at must precede delayed payload end`), `folder-tools-launch.test.js`, `name-guard.test.js:143` (same gemini lookup lines in `settings.js`, as attempts 2 and 3 confirmed), `server-lines.test.js:127`, `service.test.js:262/424/4722`, `app-follow-through-consent.test.js:687`, `app-follow-up-repeat.test.js:305`, `app-follow-up-scope.test.js:164`, the four `full-run.test.js` cases, and both suite timeouts.
- 8 fail only on the branch run:
  - `background-network.spec.js:219` (Chromium): confirmed on the comparison commit with the same assertion (`background-network.spec.js:233`, `Expected: true, Received: false`) by repeating the test 40× with 12 workers in the scratch clone (2 of 40 failed). The branch shows the same 1-in-40 rate.
  - `app-project-board.spec.js:405` (Firefox): passes 200 of 200 on both the branch and the comparison commit under the same stress. It fails only inside a full run. The comparison-commit full run failed two other tests in the same "lane visibility" / board group (`:416`, `:289`). Not confirmed on main by the same test.
  - `pi-turns.test.js:140`, `screen.test.js:181`, `service.test.js:4722` (one variant), `service.test.js:5571`, `app-codex-missed-turn-end.test.js:846`, `app-comparison-publication-integration.test.js:664`: the branch changes nothing under `machine/`, `test-support/`, `viewer/app/`, `viewer/server.js`, or any test besides `app-voice.spec.js`, `voice.test.js` and `firefox-specs.js` (`git diff --stat f78ec313b 0f1f2388f` over those paths is empty). These tests ran the same code as on main, inside suites that time out on main too. Not confirmed on main by the same test.

Run 2 shows the same pattern, with a different set of timing failures (15 branch-only, all in unchanged code or in the same board, mockups and views specs).

- Full run 3 on the verified commit (2026-12-18, at the user's request, scratch clone at `0f1f2388f`, load 0.25 on 12 cores at the start), `summary.txt` unedited:

```text
commit 0f1f2388f685a007e31f0e4f677d56eafc6284dc
suite viewer-browser exit 1 seconds 2775
suite viewer-node exit 124 seconds 902
suite machine exit 124 seconds 1214
suite test-support exit 1 seconds 313
suite sensitivity exit 0 seconds 14
suite codex exit 0 seconds 58
suite install exit 0 seconds 230
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 36
```

Run 3 fails the same four suites. 8 of its failing tests did not fail in the comparison-commit full run, so the full-run gate is **not met**: `app-project-board.spec.js:410` (Chromium) and `:384` (Firefox), `pi-turns.test.js:140` (two variants), `service.test.js:4887`, `supervised-run.test.js:588`, `app-follow-through-r19-check.test.js:159` ("multi-repo head change") and `app-hub.test.js:1177`. All 8 pass on `0f1f2388f` when their files run outside a full run.

The viewer-node timeout cuts that suite off, so no full run reached `voice.test.js` or the other files after the cutoff. Separate checks, which are not full runs, cover them. All ran in scratch clones:

- Every viewer-node and machine test file on `0f1f2388f`, one file per process (354 files): 351 pass, including `voice.test.js`. The other 3 fail the same way on `f78ec313b`:
  - `machine/test/folder-tools-launch.test.js`: the same three tests (`:483` twice, `:508`), `'starting'` instead of `'ready'`.
  - `machine/test/name-guard.test.js:143`: the same two gemini lines in `settings.js`.
  - `viewer/test/server-reset.test.js`: hangs until killed at 890 s, because it spawns `viewer/server.js` relative to the working directory and `npm --prefix viewer test` starts in `viewer/`. From the repo root it passes 5 of 5 on both commits.
- `test-support` alone: 115 pass, 0 fail, on both commits.
- `app-project-board`, `background-network`, `app-chat-stability`, `app-project-tools` and `app-views` browser specs, 4 workers: 533 pass, 0 fail, on both commits.
- `app-mockups.spec.js:1276` and `:1055`: pass on both commits.
- `browser.spec.js:2158`: sits at its 120 s limit. Times out in both browsers on `0f1f2388f`; on `f78ec313b` it timed out in Firefox and passed in Chromium at 2.0 min, and timed out in both browsers in that commit's full run.
- `app-voice.spec.js` in full run 3: 128 pass, 0 fail (Chromium and Firefox).

Focused checks on later commits, which are not full runs: None. The commits after `0f1f2388f` touch only `docs/plans/voice-mode/`.

## Check Once Built (sub-lead-owned)

C1–C3 need a real iPhone (Safari) and a real Android phone (Chrome) over the Tailscale HTTPS address. No agent can stage those devices, so they are **checks for the user**, not gaps. The fake-engine browser tests cover the same flows (C1: `app-voice.spec.js:61-91`; C2: `:213-235`, `:339-403`; C3: `:256-278`).

| # | Check | Result |
|---|---|---|
| C1 | Tap the mic and speak; words fill the box live and stay for review | for the user on real phones |
| C2 | Spoken replies on: a new lead reply is spoken in short form (at most one "Tap to turn on spoken replies" tap per page load) | for the user on real phones |
| C3 | Spoken replies on: a new question card is read aloud with its choices | for the user on real phones |

## Known gaps / residual risks

- Real-device speech (C1–C3) is untested by agents; Android Chrome's `continuous` recognition is known to repeat results on some versions, which could duplicate words in the box.
- The S2 path rule drops tokens with a dot and a word-like extension; a decimal such as "3.5" can be dropped from the spoken form (the screen is unchanged). Fixed in Remediation 1: extensions must start with a letter, so decimals are kept, and sentences split only at sentence ends (`voice.test.js:30`).
- The Stop speaking row lives inside chat DOM that the pages redraw; it is re-attached after every pop-up `draw()` and thread `renderChat()` and falls back to the composer, tested in both pages.
- The level meter's motion and the starting-to-listen-stops-speech path have no dedicated browser test (code at the lines cited above).

- Accepted rare path (verification 3, PLAN.md Accepted Risks): if the pop-up is destroyed rather than closed while listening (assistant turned off in another tab, its thread deleted, or a project switch with the assistant off mid-dictation), recognition keeps running without the "Mic on" sign. The browser's own mic indicator still shows.

## Remediation rounds

### Remediation 1

Verification attempt 1 (gemini top tier) checked `b984cf8f05a2227542564758708806b0be076330`: FAIL, 3 gaps, all must-fix, no rare paths (`REMEDIATION-1.md`).

| Gap | Task | Fix | Validated by |
|---|---|---|---|
| S2 heading markup after the first line; file names before punctuation | T5 (light, gpt-6-luna) | headings stripped per line and read as their own sentence; path rule allows trailing punctuation and needs a letter-led extension; no space before punctuation; sentences split only at sentence ends (`viewer/pages/voice.js:13-74`) | `voice.test.js:22`, `:26`, `:30` |
| S6 Esc while listening also closed the pop-up | T6 (light, gpt-6-luna) | the pop-up ignores an Escape that voice already handled (`viewer/pages/assistant-popup.js:1491`) | `app-voice.spec.js:782` |
| Repo law: guide `Source:` references shifted by this change | T7 (light, gpt-6-luna) | 230 references in 14 `docs/guide/` files remapped through `git diff -U0` from the commit where each was last true; only line numbers changed | sub-lead check below |

Run by the sub-lead on `51802a6846de4f4521227e0c4eb80bb4189bfce1` (all three merged; later commits touch only `docs/plans/voice-mode/`):

`npm --prefix viewer test -- test/voice.test.js`

```text
# pass 22
# fail 0
```

`npm --prefix viewer run test:browser -- test/app-voice.spec.js test/app-assistant-popup.spec.js`

```text
  4 skipped
  232 passed (5.5m)
```

Guide checks (every `Source:` reference in the voice answers resolves; every README anchor resolves):

```text
all Source lines resolve
all README anchors resolve
```

T7 endpoint check: for every guide `Source:` line T7 changed, each referenced line's text at the new number equals its text at the commit where the reference was last true (`f78ec313b` for existing answers, `b984cf8f0` for the voice answers): `939 endpoints in changed Source lines checked, 0 differ`.

Spec coverage line numbers above were moved from `b984cf8f0` to this tip through the same diff mapping (76 references, none inside a changed hunk).

### Remediation 2

Verification attempt 2 (gemini top tier) checked `73078f308d9064fc006bfd21c89da87b95778529`: FAIL. It confirmed the three Remediation 1 gaps fixed and found two new gaps, both must-fix, no rare paths (`REMEDIATION-2.md`). Its `machine/test/name-guard.test.js` failure was confirmed on the comparison commit with the same test and error (not a gap).

| Gap | Task | Fix | Validated by |
|---|---|---|---|
| S6/S9 arrow and numpad shortcuts saved but never matched | T8 (light, gpt-6-luna) | key names use the event-code spelling (`ArrowUp`, `NumpadEnter`) and matching normalizes `event.code` (`viewer/pages/voice.js:182`, `:186`, `:980`, `:1027`); old stored values still parse | `voice.test.js:131`, `app-voice.spec.js:93` |
| S7 closing the pop-up left recognition running without the Mic on sign | T9 (light, gpt-6-luna) | `WCVoice.refresh()` stops a listening session whose composer is no longer open, keeping the words and sending nothing (`viewer/pages/voice.js:1415`, `:1462-1464`); `shut()` calls it (`viewer/pages/assistant-popup.js:1485`) | `app-voice.spec.js:813` |

Both fixes edit lines in place or add code after the last line a guide answer cites. Guide check, mapping every `docs/guide/` `Source:` reference from `73078f308` to this tip: `0 remapped, 0 need review, 0 missing, 0 differ`.

Run by the sub-lead on the T9 branch tip `d7c93a53d09629cbcfacf68364c8c66c50853436` (same code as `f4d398164a307a51c083037a51aebf398b8145fe`, where T8 and T9 are merged; later commits touch only `docs/plans/voice-mode/`):

`npm --prefix viewer test -- test/voice.test.js`

```text
# pass 23
# fail 0
```

`npm --prefix viewer run test:browser -- test/app-voice.spec.js test/app-assistant-popup.spec.js`

```text
  4 skipped
  236 passed (5.5m)
```

On `f4d398164a307a51c083037a51aebf398b8145fe` (T8 changed key parsing that Settings shortcut capture also uses): `npm --prefix viewer run test:browser -- test/app-settings.spec.js`

```text
  2 skipped
  248 passed (3.1m)
```

### Verification attempt 3

The gemini top-tier verifier checked `0f1f2388f685a007e31f0e4f677d56eafc6284dc` and confirmed both Remediation 2 gaps fixed. Its one GAP was marked "Rare path" (pop-up destroyed while listening). I judged it rare under `protocol/app/realism.md` and recorded it in Accepted Risks. With the merged gap list empty, attempt 3 passed. Full-run evidence is under Validation evidence.
