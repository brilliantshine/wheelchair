# Remediation 2 — voice mode

Verification attempt 2 checked `73078f308d9064fc006bfd21c89da87b95778529` (one verifier, gemini top tier, `--not-provider gpt`). Verdict: FAIL. The three Remediation 1 gaps were confirmed fixed. Two new gaps. Comparison commit `f78ec313b802359f77d90e5558bb699858016c63`; picker base for the next attempt: `73078f308d9064fc006bfd21c89da87b95778529`. The verifier's `machine/test/name-guard.test.js` failure was confirmed already on main by the same test and error (`viewer/pages/settings.js` gemini lookups), so it is not a gap.

## Gaps (verbatim)

GAP: S6 / S9 — Push-to-talk shortcuts using arrow keys or multi-letter numpad keys (`ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `NumpadEnter`, `NumpadAdd`, etc.) are accepted and saved by Settings (`viewer/pages/settings.js:1083-1089`) because `normalizeKey` outputs `'Arrowup'`..`'Arrowright'` and `'NumpadENTER'`/`'NumpadADD'` (`viewer/pages/voice.js:181-187`), but `shortcutMatches` (`viewer/pages/voice.js:980`) and `releasedShortcutPart` (`viewer/pages/voice.js:1027`) compare raw `event.code` (`'ArrowUp'`, `'NumpadEnter'`) directly against `parsed.key` without normalizing `event.code`, so pressing the saved shortcut silently never starts listening — verified in Chromium (`Ctrl+ArrowUp -> saved: 'Ctrl+Arrowup', valid: true, saved: true -> listens: 0`; `Ctrl+NumpadEnter -> saved: 'Ctrl+NumpadENTER' -> listens: 0`; `Alt+ArrowDown -> saved: 'Alt+Arrowdown' -> listens: 0`)

GAP: S7 — Closing the assistant / project-lead pop-up via Close (`×`) or backdrop click while listening (`shut()` in `viewer/pages/assistant-popup.js:1478-1486`) hides `.wc-asst-panel` and the `"Mic on"` sign without stopping the active listening session, leaving `SpeechRecognition` running with no visible `"Mic on"` sign on screen — verified against isolated `viewer/server.js` via `startWorld` (`afterClose: { panelHidden: true, stripOffsetParent: null, rec: [ { starts: 1, stops: 0, aborts: 0 } ] }`)

## Triage

Both must-fix, normal use: choosing an arrow-key shortcut is an ordinary Settings action and fails silently; closing the pop-up mid-dictation is ordinary and leaves the mic on without its sign (S7). No rare paths. Both touch `viewer/pages/voice.js`, so T8 then T9 in sequence. Both briefs keep every line that a guide `Source:` reference cites in place (in-place edits; T9's new function goes after the last cited line), so no guide remap is needed; I prototyped both on a scratch copy (file loads, only the intended lines change, parse results as expected).

## Task T8

### Gap (verbatim from verification attempt 2)

GAP: S6 / S9 — Push-to-talk shortcuts using arrow keys or multi-letter numpad keys (`ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `NumpadEnter`, `NumpadAdd`, etc.) are accepted and saved by Settings (`viewer/pages/settings.js:1083-1089`) because `normalizeKey` outputs `'Arrowup'`..`'Arrowright'` and `'NumpadENTER'`/`'NumpadADD'` (`viewer/pages/voice.js:181-187`), but `shortcutMatches` (`viewer/pages/voice.js:980`) and `releasedShortcutPart` (`viewer/pages/voice.js:1027`) compare raw `event.code` (`'ArrowUp'`, `'NumpadEnter'`) directly against `parsed.key` without normalizing `event.code`, so pressing the saved shortcut silently never starts listening — verified in Chromium (`Ctrl+ArrowUp -> saved: 'Ctrl+Arrowup', valid: true, saved: true -> listens: 0`; `Ctrl+NumpadEnter -> saved: 'Ctrl+NumpadENTER' -> listens: 0`; `Alt+ArrowDown -> saved: 'Alt+Arrowdown' -> listens: 0`)

### Ownership boundary (only these files)

- `viewer/pages/voice.js` — only the four lines named below. **Edit each line in place: the file's line count must not change** (guide pages cite line numbers in this file).
- `viewer/test/voice.test.js`, `viewer/test/app-voice.spec.js` — new tests only; do not change existing tests.
- your report `docs/plans/voice-mode/reports/T8.md`

### Exact changes in `viewer/pages/voice.js`

1. In `normalizeKey`, replace
   `      return 'Numpad' + raw.slice(6).toUpperCase();`
   with
   `      return 'Numpad' + raw.charAt(6).toUpperCase() + raw.slice(7).toLowerCase();`
2. In `normalizeKey`, replace
   `      return 'Arrow' + raw.slice(5).toLowerCase();`
   with
   `      return 'Arrow' + raw.charAt(5).toUpperCase() + raw.slice(6).toLowerCase();`
3. In `shortcutMatches`, replace
   `    if (!parsed || event.code !== parsed.key || isModifierCode(event.code)) return false;`
   with
   `    if (!parsed || normalizeKey(event.code) !== parsed.key || isModifierCode(event.code)) return false;`
4. In `releasedShortcutPart`, replace
   `    if (event.code === shortcut.key) return true;`
   with
   `    if (normalizeKey(event.code) === shortcut.key) return true;`

Stored values saved before this fix (`Ctrl+Arrowup`, `Ctrl+NumpadENTER`) parse to the same key as the new form, so no migration is needed.

### Tests

`viewer/test/voice.test.js` — add:

```js
test('arrow and numpad shortcuts parse to their event codes', () => {
  assert.equal(voice.parseShortcut('Ctrl+ArrowUp').key, 'ArrowUp');
  assert.equal(voice.parseShortcut('Ctrl+Arrowup').key, 'ArrowUp');
  assert.equal(voice.parseShortcut('Ctrl+NumpadEnter').key, 'NumpadEnter');
  assert.equal(voice.parseShortcut('Ctrl+NumpadENTER').key, 'NumpadEnter');
  assert.equal(voice.parseShortcut('Ctrl+Numpad5').key, 'Numpad5');
  assert.equal(voice.shortcutFromEvent({ code: 'ArrowUp', key: 'ArrowUp', ctrlKey: true }), 'Ctrl+ArrowUp');
  assert.equal(voice.shortcutFromEvent({ code: 'NumpadEnter', key: 'Enter', ctrlKey: true }), 'Ctrl+NumpadEnter');
});
```

`viewer/test/app-voice.spec.js` — add one browser test named `an arrow-key push-to-talk shortcut starts and stops listening`, modelled on the existing shortcut-hold test near the top of the file (same thread fixture and helpers, e.g. `setStorage`, `openThread`, `recognitionCount`, `emitPartial`): store `voice-shortcut` = `Ctrl+ArrowUp` before the page loads (as other tests store settings), focus `#msg`, `page.keyboard.down('Control')`, `page.keyboard.down('ArrowUp')`, expect one recognition and the listening strip visible, emit a partial `arrow words` and expect `#msg` to hold it, then `page.keyboard.up('ArrowUp')`, `page.keyboard.up('Control')` and expect the listening strip hidden.

### Validation (paste output in your report)

```bash
wc -l viewer/pages/voice.js            # must equal the count before your edit (git show HEAD:viewer/pages/voice.js | wc -l)
npm --prefix viewer test -- test/voice.test.js
npm --prefix viewer run test:browser -- test/app-voice.spec.js
git diff --stat
```

If the same gate fails twice, stop and report rather than iterating.

### Closing

Write `docs/plans/voice-mode/reports/T8.md` with the pasted output, commit each file with `wc.js git commit` (one path per call), then send your `result` card with `commit` set to the full 40-character commit id (`git rev-parse HEAD`), never a short id. Send the result as soon as the commits are done; do not end your turn without it.

List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

## Task T9

### Gap (verbatim from verification attempt 2)

GAP: S7 — Closing the assistant / project-lead pop-up via Close (`×`) or backdrop click while listening (`shut()` in `viewer/pages/assistant-popup.js:1478-1486`) hides `.wc-asst-panel` and the `"Mic on"` sign without stopping the active listening session, leaving `SpeechRecognition` running with no visible `"Mic on"` sign on screen — verified against isolated `viewer/server.js` via `startWorld` (`afterClose: { panelHidden: true, stripOffsetParent: null, rec: [ { starts: 1, stops: 0, aborts: 0 } ] }`)

Spec S7: recognition runs only while listening, always with the visible "Mic on" sign. Closing the pop-up must stop listening the way a hidden page does: the words so far stay in the pop-up's box and nothing is sent, even with review off.

### Ownership boundary (only these places)

- `viewer/pages/voice.js` — the body line of `updateComposerControlsPublic` (edit in place) and one new function added directly after `speakCard`, before `globalScope.WCVoice = api;`. Nothing else. **No line before `speakCard`'s closing brace may move** (guide pages cite those line numbers).
- `viewer/pages/assistant-popup.js` — the last line of `shut()`, edited in place. **The file's line count must not change** (guide pages cite lines after `shut()`).
- `viewer/test/app-voice.spec.js` — one new test.
- your report `docs/plans/voice-mode/reports/T9.md`

### Exact changes

1. `viewer/pages/voice.js`, in `updateComposerControlsPublic`, replace
   `    if (controller) refreshComposerControls(controller);`
   with
   `    if (controller) { stopClosedListening(controller); refreshComposerControls(controller); }`
2. `viewer/pages/voice.js`, directly after the closing `}` of `speakCard`, insert:
   ```js

     function stopClosedListening(state) {
       if (state.listening && !isRegisteredOpen(state.listening.registration)) stopListening('hidden');
     }
   ```
   (`stopListening('hidden')` already keeps the words and sends nothing, as for a hidden page.)
3. `viewer/pages/assistant-popup.js`, in `shut()`, replace
   `    startPolling(); button.focus();`
   with
   `    startPolling(); button.focus(); if (window.WCVoice) window.WCVoice.refresh();`
   (`shut()` already sets `isOpen = false` on the line above, so the pop-up's registration reports closed.)

### Test

`viewer/test/app-voice.spec.js` — add, directly after `Esc while listening in the popup discards the words and keeps the popup open`, a test named `closing the popup while listening stops the mic and keeps the words`, using the same helpers: open the pop-up; store `voice-review` = `0` (so a wrong send would show); click `.wc-asst-panel .voice-mic`; `emitPartial(page, 'keep these')`; click the pop-up's Close button (the `×` in the panel header); expect `.wc-asst-panel` hidden; expect the fake recognizer to have been stopped or aborted (read `window.__voiceFake` as the existing tests do for recognition state); expect `countRequests(page, '/messages')` to be 0; reopen the pop-up and expect its input to hold `keep these` and `.wc-asst-panel .voice-listening` hidden.

### Validation (paste output in your report)

```bash
git show HEAD:viewer/pages/assistant-popup.js | wc -l; wc -l viewer/pages/assistant-popup.js     # equal
git diff -U0 HEAD -- viewer/pages/voice.js | grep '^@@'      # only two hunks: the in-place line and the insertion after speakCard
npm --prefix viewer run test:browser -- test/app-voice.spec.js test/app-assistant-popup.spec.js
git diff --stat
```

If the same gate fails twice, stop and report rather than iterating.

### Closing

Write `docs/plans/voice-mode/reports/T9.md` with the pasted output, commit each file with `wc.js git commit` (one path per call), then send your `result` card with `commit` set to the full 40-character commit id (`git rev-parse HEAD`), never a short id. Send the result as soon as the commits are done; do not end your turn without it.

List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

