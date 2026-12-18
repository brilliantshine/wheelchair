# Remediation 5 — fourth full run

Failed commit: 7c3a12126b43509c04cef772c20283f62c060ffe. No verifier ran on it.

## Gap

`viewer/test/browser.spec.js:2158`, Chromium, "no drawn arrow's line passes through either box it connects, over every committed graph": hit its 120-second limit. It never failed on main, in 52 repeated runs and main's own full run. The run's other three failures also happen on main; COMPLETION.md lists them.

Retry command: `npm --prefix viewer run test:browser -- test/browser.spec.js --project=chromium -g "no drawn arrow's line passes"`

## Cause

The test starts and stops 86 viewers in turn. Run alone, it took 1.8 to 2.0 minutes on this branch and 1.0 to 1.1 on main.

- On main, a viewer told to stop while a request is open can stay up, because the page's one-second polling keeps using that connection. The test helper kills it after 1.5 seconds.
- This branch checked for scheduled work at every startup, even with nothing scheduled. That shifted the timing by a few milliseconds and made the slow stop more common.

| Code | Slow stops |
|---|---|
| main f78ec313b | 58 of 344 |
| this branch, 7c3a12126 | 137 of 344 |
| this branch with the fix | 58 of 344 |

## Task

### R5: no startup check when nothing is scheduled

`viewer/app/hub.js` runs the startup check only when the `project_schedule` index has an entry. The 15-second timer and the check on switching Project leads on are unchanged.

Test, in `viewer/test/app-project-schedule-delivery.test.js`: `R5 1. a starting hub checks scheduled work by itself, and only when there is some`. It fails if the check always runs and if it never runs.

The slow stop itself is on main and is not changed here.

Task id: R5.
