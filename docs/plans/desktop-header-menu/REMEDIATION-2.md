# Remediation 2 — Desktop header menu

Verified candidate b27f2c0df94817a0067a1e238dda0e59bb5d96e9. The Spec browser command passed 769 tests in Chromium and Firefox with four existing skips. All three previous gaps and Check Once Built row 1 passed.

## Verifier gap

GAP: Spec §3 — Rare path: When a wide Verification or Group save finishes between mouse-down and mouse-up on ⋯, the redraw replaces the pressed toggle and the menu stays open. Reproduced with real saves in Chromium and Firefox. The redraw guard covers buttons and links inside the menu. — [Code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-366fb96a39bc-verifier-2/viewer/pages/thread.js:869) · [Chromium log](/tmp/wc-1000/f2e066504453/wc-scratch-329D31/toggle-pointer-chromium.log:2) · [Firefox log](/tmp/wc-1000/f2e066504453/wc-scratch-329D31/toggle-pointer-firefox.log:2)

Clicking ⋯ to close the menu while a save finishes is an ordinary action. The agreed pointer-down redraw deferral applies to that button.

## Worker brief

Plan desktop-header-menu, remediation 2, task T8. Lead wc-366fb96a39bc-lead-4.
Own viewer/pages/thread.js, viewer/test/app-chat-stability.spec.js and reports/T8.md. Fix the surviving boundary of the save redraw issue: the same wide pointer guard that protects Archive, other buttons and links in #head-menu must also recognize #head-menu-toggle. The menu itself matches mockup-c-1280-menu-open.html (1280×800) when open. The closed toggle matches mockup-c-1280-closed-v2.html (1280×800). Extend the existing closest selector and adjust the nearby comments. Keep phone behavior and the timing of picker disable/refocus unchanged. Preserve line count in thread.js where the simple selector/comment replacements naturally do so. Keep the Archive cases, and reuse the held-save mechanism for two more readably written regression cases where Verification or Group resolves during a trusted mouse press on ⋯. Assert menu stays closed after the click and the saved value is still applied. Prove the new cases fail on b27f2c0df and pass after the fix in Chromium and Firefox.
Validation: npm --prefix viewer run test:browser -- app-chat-stability.spec.js ; npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js --grep 'verification save|group (change|save)|redraw|Archive confirmation' . Paste validation outputs. If the same gate fails twice, stop and report rather than iterating.
List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.
