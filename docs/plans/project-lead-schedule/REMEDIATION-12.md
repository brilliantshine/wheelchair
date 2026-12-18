# Remediation 12 — verification attempt 12

Checked commit: 84ec459ac57a5cc1f8204b85804e0cb9346da9c9. Verifier: wc-f26576802262-verifier-13. It replaced wc-f26576802262-verifier-12, whose launch never finished. Verdict: FAIL, three gaps. The verifier agreed that the twelfth full run, on 3bbfc71f3, passes under the full-run rule, including test 20 of `codex-missed-turn-end.test.js`. It also agreed with D22 and the R11 1 test, with C1 to C3 and with the four mockups.

## Gaps, as reported

> GAP: S1 / R11 privacy — Normal authenticated API use. Press **Stop** on a handoff, then request `GET /wheelchair/api/threads` without `?view=list`. The full response exposes `_project_stopped_threads`, including thread IDs and Stop timestamps. The route passes the full record through the comparison sanitizer, which retained the field in my probe. [Full thread list](viewer/app/routes.js:1225) · [Sanitizer](viewer/app/chat-comparisons.js:64)

> GAP: S8 / R11 custom repeat — Normal use. Open **Change** on a Tuesday/Thursday repeat, choose **Every day**, switch tabs, then return. The focus refresh redraws the selector from the draft days and removes **Tuesday, Thursday**. My probe confirmed the option disappeared and saving sent all seven days. R11 2 covers reselecting before a redraw. [Repeat selector](viewer/pages/project-schedule.js:327) · [Focus refresh](viewer/pages/project-schedule.js:501)

> GAP: S8 / D6 time zones — Normal use when the viewing device differs from the hub. Open **Scheduled** on an Eastern-time device with a Pacific-time hub. The list compares each row's zone to the hub's zone, so it adds an Eastern label to a schedule in the device's own zone and omits the Pacific label from a Pacific row, relying on the panel heading. R11 3 uses the same zone for hub and device. [Row formatting](viewer/pages/project-schedule.js:53) · [Hub zone in the response](viewer/app/project-schedule.js:209)

## Judgment

| Gap | Judgment |
|---|---|
| The full thread list shows the Stop map | Not a gap in the built route. The verifier ran the comparison sanitizer by itself. The route sends every response through `serializeChatJson` (`viewer/app/chat-cache.js:37`). That drops every key in `PRIVATE_CHAT_KEYS`, and `_project_stopped_threads` is one of them since R11. The new test R12 1 sends both `GET /wheelchair/api/threads` and `?view=list` through `routes.handle` after a Stop. Neither body contains the key. The test passes on the old code too, so it records current behaviour. It does not fix anything |
| A focus redraw loses the custom repeat | Must fix, normal use. Saving runs the schedule on days Collin did not choose |
| Rows name their zone against the hub, not the device | Must fix, normal use. D6 says a row names its zone when it differs from the viewer's |

Two gaps go to remediation. Neither is the same gap as an earlier round. R11 fixed reselection with no redraw, and R11 3 compared two names for one zone.

## Task

### R12: the custom repeat survives a redraw, and rows name their zone against the device

1. The Change form keeps a custom repeat's days on the draft (`customDays`). Choosing another repeat, then redrawing the list, still offers the custom days, and saving them sends those days.
2. A row in the list names its zone whenever that zone differs from the device's zone. It no longer compares with the hub's zone. The panel heading still names the hub zone.

Tests, the R12 2 and R12 3 tests seen to fail on the old code:

1. `R12 1`, inside `R11 1` in `viewer/test/app-project-delegation.test.js`: the full and list thread routes never show `_project_stopped_threads`.
2. `R12 2. a redraw while another repeat is chosen keeps the custom days`, in `viewer/test/app-project-schedule.spec.js`.
3. `R12 3. rows name their zone against the device, not the hub`, in the same file. The device is in New York and the hub is in Los Angeles.

The `mixed zones` test now reads the device's zone in the same way.

Task id: R12.
