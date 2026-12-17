---
slug: voice-mode
date: 2026-12-17
implemented-by: "T1: standard gpt-6-luna → standard xhigh → heavy gpt-6.1-terra → heavy xhigh (accepted); T2: standard gpt-6-luna → standard xhigh (accepted); T3: standard gpt-6-luna → light gpt-6-luna exact-text (accepted); T4: light gpt-6-luna; sub-lead: claude-opus-5-5"
verified-by: []
---

# Completion Report — Voice mode

Written for a hostile reviewer: every claim checkable, no claim without evidence.

```yaml
verified-by: []
```

## Spec coverage

All items are `this run`; Prior Work lists nothing pre-existing. Line numbers are at the build tip named in Validation evidence. Tests: `viewer/test/voice.test.js` (Node) and `viewer/test/app-voice.spec.js` (Playwright, Chromium and Firefox, fakes injected with `page.addInitScript`).

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 `WCVoice` module, Node-exported pure helpers | this run | `viewer/pages/voice.js:287`, `voice.js:1417-1438`, `voice.js:1457` | `voice.test.js:4` (require) and all Node tests |
| S1 browser recognition en-US, interim, continuous; `speechSynthesis` | this run | `voice.js:291-304`, `voice.js:373-398` | browser tests drive the fake recognizer through this engine (`app-voice.spec.js:78-91`) |
| S1 engine interface `listen`/`speak` → `{stop, abort}` / `{stop}`, swappable | this run | `voice.js:489-504`, `voice.js:350-371`, `voice.js:403-411` | indirectly by every browser test (fakes behind the browser engine) |
| S1 level meter from recognizer events; no `getUserMedia` | this run | `voice.js:314-325`, `voice.js:345` | no `getUserMedia`: `app-voice.spec.js:390`, `:981`; meter motion: no automated test |
| S1 unsupported: mic shows the note; switch hidden without speech synthesis | this run | `voice.js:774-780`, `voice.js:1076` | `app-voice.spec.js:178` |
| S1 no audio stored; nothing extra sent | this run | send goes only through the composer's existing submit, `thread.js:6947-6949` | review-off send test `app-voice.spec.js:93-112` asserts one `/messages` POST |
| S2 spoken form: drop code, tables, lists, heading markup, URLs, paths, Markdown | this run | `voice.js:17-63` | `voice.test.js:7`, `:12`, `:17`, `:22`, `:27`, `:32` |
| S2 first 1–2 sentences, ≤40 words, "More on screen." when cut/dropped, empty → "New reply. More on screen." | this run | `voice.js:78-93` | `voice.test.js:37`, `:48`, `:55`, `:60`; `app-voice.spec.js:213` |
| S3 no card answered by voice; mics/shortcut fill only their message box | this run | targets are composers only `voice.js:961-971`, `:1219`; no press/click path in `voice.js` | `app-voice.spec.js:279`, `:308`, `:951` (own-words box untouched) |
| S3 card reading goes through `WCVoice` | this run | `voice.js:1453` (`speakCard`), `thread.js:3200-3209`, `assistant-popup.js:966` | `app-voice.spec.js:256` |
| S4 announced kinds and text "A card needs you on screen: <title>" | this run | `voice.js:1440-1448`, `voice.js:589-591` | announcement matrix `app-voice.spec.js:493-518`; `voice.test.js:127-144` |
| S5 thread composer mic, ≥48 px, switch beside it | this run | `thread.js:6938-6945`, `thread.css:616-675` | `app-voice.spec.js:36-47`; capture `:553` |
| S5 pop-up composer mic, same module, no switch; `voice.js` loaded before the pop-up | this run | `assistant-popup.js:114-121` (`showSwitch: false`), `nav.js:357` | `app-voice.spec.js:760`, `:770`, `:782` |
| S5 one controller per page; shortcut target (focused conversation → open pop-up → thread composer; none → nothing) | this run | `voice.js:466-470`, `voice.js:766-772`, `voice.js:980-987` | `app-voice.spec.js:397`, `:806`, `:823`, `:840`, `:863` |
| S6 tap to start/stop; hold ≥400 ms then release stops | this run | `voice.js:1283-1326` (400 ms at `:1296`) | `app-voice.spec.js:61-76` |
| S6 shortcut hold (works in text boxes), <200 ms press does nothing, Esc discards | this run | `voice.js:955-971`, `voice.js:1012-1018`, `voice.js:911-915` | `app-voice.spec.js:78-91`, `:114-125`, `:127-137` |
| S6 live words appended to draft with a space; Mic on / Listening / Cancel listening | this run | `voice.js:862-872`, `voice.js:808-827`, `voice.js:1061-1065` | `app-voice.spec.js:78`, `:101`, `:139-154` |
| S6 review on keeps text; review off sends via the composer's normal send | this run | `voice.js:933-935`, `thread.js:6938-6949`, `assistant-popup.js:118` | `app-voice.spec.js:78-112`; pop-up `:782` |
| S6 nothing heard → "I didn't catch that" 3 s; listening stops speech | this run | `voice.js:927-932`, `voice.js:1384-1386`, `voice.js:773` | `app-voice.spec.js:190-199`; stop-on-listen: no dedicated test |
| S7 recognition only while listening; hidden page stops, keeps text, cancels speech; blur ends only shortcut sessions | this run | `voice.js:879-899`, `voice.js:1036-1044`, `voice.js:916-920` | `app-voice.spec.js:156-166`, `:521-534`, `:986-997` |
| S7 refused / unsupported / other-error notes | this run | `voice.js:774-779`, `voice.js:939-952` | `app-voice.spec.js:168-211` |
| S7 no mic-blocking header; `viewer/server.js` CSP unchanged | this run | `git diff --stat` of the build shows no `viewer/server.js` change | review of diff |
| S8 switch off by default, per browser; pop-up follows `voice-spoken` | this run | `voice.js:6`, `voice.js:1046-1048`, `voice.js:621-623` | `app-voice.spec.js:405-412`, `:727-743` |
| S8 unlocking: priming on switch-on and first gesture; 2 s / refusal → "Tap to turn on spoken replies" | this run | `voice.js:474-485`, `voice.js:512-526`, `voice.js:653-709`, `voice.js:758-764`, `voice.js:1362-1370` | `app-voice.spec.js:339-403` |
| S8 only new lead/assistant replies spoken (S2 form); new question read with lettered choices (no letters for mockup approval) and "Tap a choice on screen."; one at a time | this run | `thread.js:3149-3209`, `assistant-popup.js:845-986`, `assistant-popup.js:1451-1465`, `voice.js:581-619`, `voice.js:648-649` | `app-voice.spec.js:213-235`, `:256-278`, `:434-495`, `:880-949` |
| S8 Stop speaking (also mic and shortcut) stops and clears the queue; survives redraws; never sends | this run | `voice.js:726-742`, `voice.js:1086-1160`, `assistant-popup.js:937-938`, `thread.js:3147-3150` | `app-voice.spec.js:237-254`, `:999-1019`, `:1021-1055` |
| S8 non-refusal speech error skips the item | this run | `voice.js:705-708` | no dedicated test |
| S9 five per-browser keys, defaults, invalid values → defaults, shortcut capture with refusal, voice list, speed 0.75–1.5 | this run | `voice.js:5-11`, `voice.js:105-228`, `settings.js:1041-1131`, `settings.html:17` | `voice.test.js:64-125`; `app-voice.spec.js:643-753` |
| S9 default voice is the browser's English voice (utterance language en-US) | this run (T4) | `voice.js:386` | `app-voice.spec.js:213` test asserts `utterance.lang === 'en-US'` |
| S10 guide pages and router | this run | `docs/guide/threads.md:5-17`, `docs/guide/settings.md:5-9`, `docs/guide/assistant-and-project-lead.md:5-9`, `docs/guide/cards.md:5-9`, `docs/guide/README.md` (4 sections), `viewer/AGENTS.md:132` | Source-line and README-anchor checks below |
| S11 not doing | this run | no card answering, no hands-free, no server/hub/protocol change: build diff touches only `viewer/pages/*`, `viewer/test/*`, `docs/guide/*`, `viewer/AGENTS.md`, `docs/plans/voice-mode/*` and the planning map `docs/maps/voice-browser-surfaces.md` | diff stat below |

## Deviations from plan

- **sudo and command announcements are state-gated** (`voice.js:1445-1446`): sudo is announced only while `waiting`, command only while `waiting` or `starting`. S4 lists the kinds without a state. Reason: S4's text is "A card needs you on screen", and a finished sudo or command card no longer needs the user. T1's logged choice; the guide says so (`docs/guide/cards.md`).
- **`needs` "lead-posted" read as `system !== true`** (`voice.js:1443`): app-posted needs cards carry `system: true`.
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

Not yet run: the full run starts after the verifiers pass (`Full run: by the starter`).

## Check Once Built (sub-lead-owned)

C1–C3 need a real iPhone (Safari) and a real Android phone (Chrome) over the Tailscale HTTPS address. No agent can stage those devices, so they are **checks for the user**, not gaps. The fake-engine browser tests cover the same flows (C1: `app-voice.spec.js:61-91`; C2: `:213-235`, `:339-403`; C3: `:256-278`).

| # | Check | Result |
|---|---|---|
| C1 | Tap the mic and speak; words fill the box live and stay for review | for the user on real phones |
| C2 | Spoken replies on: a new lead reply is spoken in short form (at most one "Tap to turn on spoken replies" tap per page load) | for the user on real phones |
| C3 | Spoken replies on: a new question card is read aloud with its choices | for the user on real phones |

## Known gaps / residual risks

- Real-device speech (C1–C3) is untested by agents; Android Chrome's `continuous` recognition is known to repeat results on some versions, which could duplicate words in the box.
- The S2 path rule drops tokens with a dot and a word-like extension; a decimal such as "3.5" can be dropped from the spoken form (the screen is unchanged).
- The Stop speaking row lives inside chat DOM that the pages redraw; it is re-attached after every pop-up `draw()` and thread `renderChat()` and falls back to the composer, tested in both pages.
- The level meter's motion and the starting-to-listen-stops-speech path have no dedicated browser test (code at the lines cited above).

## Remediation rounds

None yet.
