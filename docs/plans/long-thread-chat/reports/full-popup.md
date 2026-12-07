# full-popup

Updated viewer/test/app-assistant-popup.spec.js to publish the popup notice via a synthetic source thread and hub write, then verify its persisted seen state on the real compact full page after loading older messages.

## Validation

### npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js -g 'popup keeps a delayed older notice'

```

exit 0


> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-assistant-popup.spec.js -g popup keeps a delayed older notice


Running 2 tests using 2 workers

(node:2664833) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:2664832) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  1 [chromium] › test/app-assistant-popup.spec.js:722:1 › popup keeps a delayed older notice unread until opening reveals it (5.0s)
  ✓  2 [firefox] › test/app-assistant-popup.spec.js:722:1 › popup keeps a delayed older notice unread until opening reveals it (6.4s)

  2 passed (9.3s)
```
### npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js
```
exit 0


Running 70 tests using 2 workers

(node:2671101) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:2671104) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓   1 [chromium] › test/app-assistant-popup.spec.js:43:3 › assistant pop-up › button shows on a project thread page, not on the assistant thread page; off adds nothing (5.7s)
  ✓   2 [firefox] › test/app-assistant-popup.spec.js:43:3 › assistant pop-up › button shows on a project thread page, not on the assistant thread page; off adds nothing (7.4s)
  ✓   3 [chromium] › test/app-assistant-popup.spec.js:61:3 › assistant pop-up › turning off removes an open panel without reloading (3.9s)
  ✓   4 [firefox] › test/app-assistant-popup.spec.js:61:3 › assistant pop-up › turning off removes an open panel without reloading (3.9s)
  ✓   5 [chromium] › test/app-assistant-popup.spec.js:70:3 › assistant pop-up › turning on in an open tab and off and on again restores the button (2.3s)
  ✓   6 [firefox] › test/app-assistant-popup.spec.js:70:3 › assistant pop-up › turning on in an open tab and off and on again restores the button (2.4s)
  ✓   7 [chromium] › test/app-assistant-popup.spec.js:86:3 › assistant pop-up › a new restart context line lights the unread dot (11.9s)
  ✓   9 [chromium] › test/app-assistant-popup.spec.js:104:3 › assistant pop-up › keeps a draft until the first chat response arrives (951ms)
  ✓  10 [chromium] › test/app-assistant-popup.spec.js:144:3 › assistant pop-up › keeps a pending message when earlier transcript text matches (1.1s)
  ✓   8 [firefox] › test/app-assistant-popup.spec.js:86:3 › assistant pop-up › a new restart context line lights the unread dot (12.1s)
  ✓  11 [chromium] › test/app-assistant-popup.spec.js:157:3 › assistant pop-up › renders context, a press, and question consequences and sends an answer (1.4s)
  ✓  12 [firefox] › test/app-assistant-popup.spec.js:104:3 › assistant pop-up › keeps a draft until the first chat response arrives (2.2s)
  ✓  13 [chromium] › test/app-assistant-popup.spec.js:177:3 › assistant pop-up › sign-in needs cards display account punctuation literally (1.4s)
  ✓  15 [chromium] › test/app-assistant-popup.spec.js:195:3 › assistant pop-up › system needs, file, image and lesson cards retain their content and actions (1.4s)
  ✓  14 [firefox] › test/app-assistant-popup.spec.js:144:3 › assistant pop-up › keeps a pending message when earlier transcript text matches (1.9s)
  ✓  16 [chromium] › test/app-assistant-popup.spec.js:230:3 › assistant pop-up › answered, resolved and retracted cards lose amber styling and dim to match the thread page (1.5s)
  ✓  17 [firefox] › test/app-assistant-popup.spec.js:157:3 › assistant pop-up › renders context, a press, and question consequences and sends an answer (2.2s)
  ✓  19 [firefox] › test/app-assistant-popup.spec.js:177:3 › assistant pop-up › sign-in needs cards display account punctuation literally (1.6s)
  ✓  20 [firefox] › test/app-assistant-popup.spec.js:195:3 › assistant pop-up › system needs, file, image and lesson cards retain their content and actions (1.8s)
  ✓  18 [chromium] › test/app-assistant-popup.spec.js:294:7 › assistant pop-up › configuration wait on desktop › shows why the assistant cannot start above the composer, only while it waits on Settings → Models (7.6s)
  ✓  21 [firefox] › test/app-assistant-popup.spec.js:230:3 › assistant pop-up › answered, resolved and retracted cards lose amber styling and dim to match the thread page (3.9s)
  ✓  22 [chromium] › test/app-assistant-popup.spec.js:294:7 › assistant pop-up › configuration wait on phone › shows why the assistant cannot start above the composer, only while it waits on Settings → Models (7.3s)
  ✓  23 [firefox] › test/app-assistant-popup.spec.js:294:7 › assistant pop-up › configuration wait on desktop › shows why the assistant cannot start above the composer, only while it waits on Settings → Models (8.0s)
  ✓  24 [chromium] › test/app-assistant-popup.spec.js:322:3 › assistant pop-up › the configuration wait follows the project lead and Assistant switch (1.9s)
  ✓  26 [chromium] › test/app-assistant-popup.spec.js:347:3 › assistant pop-up › the thread page shows a configuration wait as its own reason (1.4s)
  ✓  25 [firefox] › test/app-assistant-popup.spec.js:294:7 › assistant pop-up › configuration wait on phone › shows why the assistant cannot start above the composer, only while it waits on Settings → Models (8.5s)
  ✓  28 [firefox] › test/app-assistant-popup.spec.js:322:3 › assistant pop-up › the configuration wait follows the project lead and Assistant switch (2.8s)
  ✓  29 [firefox] › test/app-assistant-popup.spec.js:347:3 › assistant pop-up › the thread page shows a configuration wait as its own reason (1.6s)
  ✓  27 [chromium] › test/app-assistant-popup.spec.js:386:5 › assistant pop-up › unread activity › a new tool step lights the assistant dot; old steps, the user's own messages do not; opening clears it (22.0s)
  ✓  31 [chromium] › test/app-assistant-popup.spec.js:408:5 › assistant pop-up › unread activity › a second event in an already-seen folded peer line relights the dot in place and both views clear it (11.4s)
  ✓  30 [firefox] › test/app-assistant-popup.spec.js:386:5 › assistant pop-up › unread activity › a new tool step lights the assistant dot; old steps, the user's own messages do not; opening clears it (22.4s)
  ✓  32 [chromium] › test/app-assistant-popup.spec.js:443:5 › assistant pop-up › unread activity › the dot follows the selected conversation; the project lead ignores tool steps and peers (13.7s)
  ✓  33 [firefox] › test/app-assistant-popup.spec.js:408:5 › assistant pop-up › unread activity › a second event in an already-seen folded peer line relights the dot in place and both views clear it (13.5s)
  ✓  34 [chromium] › test/app-assistant-popup.spec.js:504:7 › assistant pop-up › closed button width › is about 129px wide on the phone (1.4s)
  ✓  36 [chromium] › test/app-assistant-popup.spec.js:504:7 › assistant pop-up › closed button width › is about 129px wide on the desktop (1.5s)
  ✓  37 [chromium] › test/app-assistant-popup.spec.js:528:7 › assistant pop-up › phone › closed button clears the short project composer (1.5s)
  ✓  38 [chromium] › test/app-assistant-popup.spec.js:528:7 › assistant pop-up › phone › closed button clears the long project composer (855ms)
  ✓  39 [chromium] › test/app-assistant-popup.spec.js:537:5 › assistant pop-up › phone › button follows the composer as a short thread grows (3.2s)
  ✓  40 [chromium] › test/app-assistant-popup.spec.js:549:5 › assistant pop-up › phone › opens as a sheet covering nearly the screen, with a close control (823ms)
  ✓  41 [chromium] › test/app-assistant-popup.spec.js:571:5 › assistant pop-up › desktop › opens as a side panel and sends text to the assistant thread (946ms)
  ✓  35 [firefox] › test/app-assistant-popup.spec.js:443:5 › assistant pop-up › unread activity › the dot follows the selected conversation; the project lead ignores tool steps and peers (14.7s)
  ✓  42 [chromium] › test/app-assistant-popup.spec.js:589:5 › assistant pop-up › desktop › shows thinking while the lead is mid-turn and not after (5.0s)
  ✓  43 [firefox] › test/app-assistant-popup.spec.js:504:7 › assistant pop-up › closed button width › is about 129px wide on the phone (1.7s)
  ✓  45 [firefox] › test/app-assistant-popup.spec.js:504:7 › assistant pop-up › closed button width › is about 129px wide on the desktop (1.7s)
  ✓  44 [chromium] › test/app-assistant-popup.spec.js:603:5 › assistant pop-up › desktop › unread dot appears for a newer item and clears on open (3.3s)
  ✓  47 [chromium] › test/app-assistant-popup.spec.js:621:5 › assistant pop-up › desktop › says the assistant is not running and offers Restart (2.1s)
  ✓  46 [firefox] › test/app-assistant-popup.spec.js:528:7 › assistant pop-up › phone › closed button clears the short project composer (3.3s)
  ✓  49 [firefox] › test/app-assistant-popup.spec.js:528:7 › assistant pop-up › phone › closed button clears the long project composer (1.7s)
  ✓  48 [chromium] › test/app-assistant-popup.spec.js:636:1 › poll does not allow a second send while a message is in flight (4.0s)
  ✓  51 [chromium] › test/app-assistant-popup.spec.js:661:1 › sending preserves a different draft typed while the request is in flight (714ms)
  ✓  52 [chromium] › test/app-assistant-popup.spec.js:683:1 › switching to the assistant reveals only the first unread notice (1.0s)
  ✓  50 [firefox] › test/app-assistant-popup.spec.js:537:5 › assistant pop-up › phone › button follows the composer as a short thread grows (3.6s)
  ✓  54 [firefox] › test/app-assistant-popup.spec.js:549:5 › assistant pop-up › phone › opens as a sheet covering nearly the screen, with a close control (1.4s)
  ✓  55 [firefox] › test/app-assistant-popup.spec.js:571:5 › assistant pop-up › desktop › opens as a side panel and sends text to the assistant thread (1.4s)
  ✓  53 [chromium] › test/app-assistant-popup.spec.js:722:1 › popup keeps a delayed older notice unread until opening reveals it (4.0s)
  ✓  57 [chromium] › test/app-assistant-popup.spec.js:762:1 › pop-up renders project-lead attribution, answered card label, and take-back guard (1.0s)
  ✓  58 [chromium] › test/app-assistant-popup.spec.js:805:1 › pop-up shows an accepted queued message once after a reload (3.2s)
  ✓  56 [firefox] › test/app-assistant-popup.spec.js:589:5 › assistant pop-up › desktop › shows thinking while the lead is mid-turn and not after (5.7s)
  ✓  60 [firefox] › test/app-assistant-popup.spec.js:603:5 › assistant pop-up › desktop › unread dot appears for a newer item and clears on open (3.4s)
  ✓  61 [firefox] › test/app-assistant-popup.spec.js:621:5 › assistant pop-up › desktop › says the assistant is not running and offers Restart (2.8s)
  ✓  62 [firefox] › test/app-assistant-popup.spec.js:636:1 › poll does not allow a second send while a message is in flight (3.9s)
  ✓  63 [firefox] › test/app-assistant-popup.spec.js:661:1 › sending preserves a different draft typed while the request is in flight (1.8s)
  ✓  64 [firefox] › test/app-assistant-popup.spec.js:683:1 › switching to the assistant reveals only the first unread notice (3.4s)
  ✓  65 [firefox] › test/app-assistant-popup.spec.js:722:1 › popup keeps a delayed older notice unread until opening reveals it (4.6s)
  ✓  66 [firefox] › test/app-assistant-popup.spec.js:762:1 › pop-up renders project-lead attribution, answered card label, and take-back guard (1.3s)
  ✓  67 [firefox] › test/app-assistant-popup.spec.js:805:1 › pop-up shows an accepted queued message once after a reload (4.0s)
  ✓  59 [chromium] › test/app-assistant-popup.spec.js:831:1 › pop-up uses per-conversation ETag/304, skips unchanged serialization, recovers from errors, and keeps optimistic send (28.3s)
  ✓  69 [chromium] › test/app-assistant-popup.spec.js:994:1 › pop-up clears stale UI and protects against late responses when thread id changes for the same project (14.3s)
  ✓  68 [firefox] › test/app-assistant-popup.spec.js:831:1 › pop-up uses per-conversation ETag/304, skips unchanged serialization, recovers from errors, and keeps optimistic send (28.1s)
  ✓  70 [firefox] › test/app-assistant-popup.spec.js:994:1 › pop-up clears stale UI and protects against late responses when thread id changes for the same project (14.8s)

  70 passed (3.4m)
```

## Choices

- viewer/test/app-assistant-popup.spec.js: Seeded 60 real synthetic assistant history lines after the popup marks the notice seen, ensuring the full page exercises its older-message control.

- viewer/test/app-assistant-popup.spec.js: Used the synthetic source thread ID in the popup link assertion so the same notice is valid on both surfaces.

