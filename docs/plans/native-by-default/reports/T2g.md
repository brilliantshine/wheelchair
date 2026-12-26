# T2g: silent, stuck-at-startup, ended and failed agents report to the stall ladder

Worker-17 wrote most of the code and came back before updating the tests; the sub-lead finished both.

## What changed

- `viewer/app/quiet.js`: the third quiet step reports `quiet` instead of posting a card; `revive` starts an agent again when its starter messages it or it starts a helper; a `startup` stall clears on the next pass once the startup hold is gone, whatever removed it; a `turn_failed` notice carries the error text.
- `viewer/app/sessions.js`: `stuck` reports `startup`; a lead that ends reports `ended`; a helper's first failed turn gets one carry-on from the app, and the second is reported. Pinned comparison verifiers, sign-in and context failures and planning helpers go straight to the starter and are reported. `native_limit` tells the starter only (T3b owns limits).
- `viewer/app/agents.js`: old stuck-agent cards never label a helper.
- Gone: `quiet_card`, `quiet_failed`, `_watchdog_rearmed`.

## Tests

| # | Test | File |
|---|---|---|
| 1 | 3 third quiet turn reports a stall without a card and a result clears it | app-quiet |
| 2 | starter message resets a reported silent agent; starter message before warning | app-quiet |
| 3 | as 1 | app-quiet |
| 4 | a session stuck at startup is reported without a card and ready clears it; 14 due check survives needs hold | app-hub, app-quiet |
| 5 | a lead that dies is reported without a card; confirmed fatal stops (restart hold) | app-hub, app-kimi-hub |
| 6 | a stalled helper ends only on its exact stopped roster row; ended workers send a private notice | app-queue-watchdog, app-kimi-hub |
| 7, 8, 9 | a good turn end renews the one carry-on; a failed native turn gets one carry-on; native Antigravity refusal | app-restart-routing, app-quiet, app-native-pilot |
| 10 | the reason-independent `stopStalled` tests | app-quiet |
| 11 | a permission card names the reason only when open | app-thread-helpers |

## Documentation for T5

A helper's first failed turn is not told to its starter; the app asks it to carry on once. No card says an agent stopped without reporting, is stuck at startup or has ended.

## Choices

- `revive` in `quiet.js` holds the one rule for starting a silent agent again.
- The startup stall clears in the pass, not at each place that drops `needs_open`.
- The stuck notice for a failed turn quotes the error, because the starter no longer gets a separate message with it.
