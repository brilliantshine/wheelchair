# Verification 1 remediation

Checked commit `1038e20a3ccc39b494c83f0a8c70aa0cf2931ee3`. Comparison commit `7875a831261fefd03280ca3910ee531ab16d00a8`. GPT / gpt-6.2-sol reported FAIL and Gemini / claude-opus-5-5 reported PASS. Both ran the required validation and all nine Check Once Built cases. Their approved-preview comparison roster was checkpointed.

## Verifier gaps

GAP: [legacy-condition] A saved legacy choice hides “Only after the migration has been approved” inside the collapsed disclosure. The Spec requires conditions that affect the choice to stay visible. The isolated browser check failed on the checked commit and passed on `7875a831261fefd03280ca3910ee531ab16d00a8`. `viewer/app/follow-through-consent.js:219`, `viewer/pages/thread.js:1812`. [Checked log](/tmp/wc-1000/116566f997fd/wc-scratch-ZmJtQe/legacy-checked.log) · [Comparison log](/tmp/wc-1000/116566f997fd/wc-scratch-ZmJtQe/legacy-base.log)
GAP: [phone-closed] The closed phone card uses charcoal panels and a smaller, disabled **Send answer** control in the empty state. The approved preview uses navy panels and a blue **Send** button. [Capture pair](/tmp/wc-1000/116566f997fd/wc-scratch-ZmJtQe/pair-phone-split-closed.png)
GAP: [phone-open] The expanded phone disclosure has 8 px more top padding above the scope title and uses the app’s charcoal palette. The title and exact brief are present. `viewer/pages/thread.css:1170`, `viewer/pages/thread.css:1176`. [Capture pair](/tmp/wc-1000/116566f997fd/wc-scratch-ZmJtQe/pair-phone-split-open.png)
GAP: [desktop-confirmation] The answered card is 428 px wide in the current three-pane layout. The approved card is 920 px wide. The disabled options are dimmer in the build, changing the visibility and wrapping of the choice text. The picked label and collapsed disclosure are present. [Capture pair](/tmp/wc-1000/116566f997fd/wc-scratch-ZmJtQe/pair-desktop-confirmation.png)

## Triage

- **legacy-condition** requires a fix. The saved condition affects choosing and the new projection hid it.
- **phone-open** requires the scope body spacing to match the approved open preview. The extra 8 px is inside the new disclosure.
- **phone-closed** records current app styling around the approved behavior. The paused empty answer control retains the existing disabled semantics, label and theme tokens. The approved choice order, text and closed disclosure match.
- **desktop-confirmation** records existing page chrome and answered-control styling. The feature has ownership of the choice and details inside the app's conversation pane. The approved answered state, choice order and separate scope control match without altering other question states or the surrounding pane layout.

## R1-1 · Keep conditions in the visible legacy choice

Own `viewer/app/follow-through-consent.js` and the legacy checks in `viewer/test/app-follow-up-scope.test.js`. Preserve the saved consequence inline when shortening it would hide “Only after…”, related explicit timing gates, or conditional approval. Preserve ordinary clear legacy prose disclosure, pending choices and display-only semantics. Reproduce the verifier's wording in the regression test alongside the existing cases. Validate with `npm --prefix viewer test -- test/app-follow-up-scope.test.js`.

## R1-2 · Match the open disclosure spacing

Own the scope body padding in `viewer/pages/thread.css` and `viewer/pages/assistant-popup.css`. Remove the extra top padding above the scope contents to match the approved open preview. Keep the existing theme, keyboard focus, wrapping, disabled state, and surrounding page. Validate with `npm --prefix viewer run test:browser -- app-threads.spec.js app-assistant-popup.spec.js --grep 'follow-up scope disclosure|scoped disclosure survives' --workers=4`.


## Results

- R1-1 retains the full legacy option whenever its disclosed portion contains a timing or approval gate. The new regression failed on the old code and passed along with 18 other Node cases after the fix.
- R1-2 removed the 8 px of extra top padding inside both disclosure bodies. The focused run passed 14 Chromium and Firefox cases.
- The comparison worker launch for R1-1 returned hub unavailable on two requests with the same attempt ID. The session list showed no worker for that attempt. The sub-lead completed both narrow tasks locally.
