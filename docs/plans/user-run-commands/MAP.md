# Map: user-run commands

Checked against: `4d190c5ebf4abc6872209a86c75e6f48400d8109` (origin/main). Detailed flow and source references: [user-command surfaces](../../maps/user-command-surfaces.md).

```text
lead -> validated card -> machine registration -> hub waiting card -> user action
                                      -> runner -> status and output -> lead press
```

The sudo path already carries command, explanation, decline, discussion, state and output through the helper, machine, hub and thread (`viewer/app/card.js:79-92`; `machine/lib/sudo.js:50-55,86-112`; `viewer/app/cards.js:373-406`; `viewer/pages/thread.js:1660-1706`). Its runner is root-only, noninteractive and has closed stdin (`sudo-helper/helper.py:195-196`); a user-level runner would need its own execution and authorization design. Retract cancels only waiting requests, and the hub records the result only after cancellation confirms it (`viewer/app/cards.js:203-215`).

The existing session terminal sends input to the agent's actual tmux pane, not a separate command process, and does not provide a command exit result (`viewer/pages/agents.js:32-34`; `viewer/app/routes.js:1107-1139`; `machine/service.js:1683-1692`). Permission and startup system needs cards link to that terminal and hold queued delivery until cleared (`viewer/app/sessions.js:599,815-835`; `viewer/pages/thread.js:1448-1457`). An interactive path therefore needs explicit process and result handling; whether and how to approve risky commands remains a design decision.

Needs you currently excludes sudo from its explicit card-kind list, so copying the card without updating that collector would also omit the new waiting request (`viewer/app/views.js:145-155`; `viewer/pages/nav.js:113-122`). The detailed map identifies protocol, guide, tests and the existing stale guide source references.

Not checked: helper installation internals, individual test assertions, all provider-specific permission detection, or other command execution facilities.
