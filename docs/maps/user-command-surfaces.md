# Map: user command and terminal surfaces

Checked against: `4d190c5ebf4abc6872209a86c75e6f48400d8109` (origin/main)
Files covered: `viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/threads.js`, `viewer/app/sessions.js`, `viewer/app/views.js`, `viewer/app/agents.js`, `viewer/app/routes.js`, `viewer/pages/thread.js`, `viewer/pages/nav.js`, `viewer/pages/agents.js`, `viewer/pages/term-view.js`, `viewer/pages/terminal.js`, `machine/service.js`, `machine/lib/sudo.js`, `sudo-helper/helper.py`, `sudo-helper/static/page.js`, `protocol/app/cards-lead.md`, `protocol/app/cards.md`, `protocol/app/lead.md`, `protocol/app/worker.md`, `protocol/app/sub-lead.md`, `docs/guide/sudo.md`, `CONTRIBUTING.md`, `AGENTS.md`.

## Sudo request

```text
lead card -> CLI validation -> machine registers helper request -> hub stores waiting card
user opens helper -> password and confirmation -> root shell -> output and exit
helper status -> machine poll and retry -> hub state -> lead press message
waiting card -> decline or retract -> helper cancel -> declined
```

The lead supplies `command`, `does`, `why`; command is nonempty, at most 4096 UTF-8 bytes and has no NUL. The machine-only schema additionally requires the helper's request ID, HTTPS URL and editable paths; validation rejects unknown fields and restricts sudo to leads (`viewer/app/card.js:55,79-92,217-232`). The machine registers before spooling and relaying the card, and reports a missing helper as 503 (`machine/service.js:2928-2935,2955-2966`). The hub validates machine-posted cards, stores the waiting state and indexes request ID to card (`viewer/app/cards.js:119-137,247-250,317-323`).

Registration calls the root helper's intake socket and persists the machine's request tracking with mode 600; accepted cards are polled, and state changes are sent with machine-secret authentication and retried until acknowledged (`machine/lib/sudo.js:15-25,32-55,57-59,86-112`; `machine/service.js:3039-3040`). The helper keeps requests in memory, expires waiting requests, and exposes separate intake and page sockets (`sudo-helper/helper.py:91-103,327-348`). The helper page displays command and editable-file warnings, asks for a password and a second Run confirmation (`sudo-helper/static/page.js:11-25,32-53`). It checks password and sudo policy before setting running; it executes `/bin/sh -c` as root with stdin closed, merged output, restricted environment and a timeout, retaining the first and last 32 KiB and returning exit and truncation (`sudo-helper/helper.py:111-113,150-185,195-234`). This runner cannot interact with a TTY (`sudo-helper/helper.py:195-196`).

The thread shows the command, explanation and waiting controls Open to run, Decline and Talk about it, then displays running or terminal outcome (`viewer/pages/thread.js:1660-1706`). Talk queues a message without closing; decline calls cancellation and applies the returned state (`viewer/app/threads.js:390-412`). Retract is accepted only while waiting and only after helper cancellation confirms declined; cancellation during password checking prevents the later run, while a running request is not cancelled (`viewer/app/cards.js:203-215`; `sudo-helper/helper.py:150-162,175-185,316-322`). Hub state transitions are monotonic and the first terminal state queues one `[card id]` message to the current live lead, or a fallback lead, including output after `sudo ran: exit <n>` (`viewer/app/cards.js:373-406,410-431`).

A waiting sudo card is **not counted** by the shared Needs you collector: its explicit kind list omits sudo (`viewer/app/views.js:145-155`). The navigation count uses that collector's features response, and Agents uses it to mark the lead needs-you (`viewer/app/views.js:38-52`; `viewer/pages/nav.js:113-122`; `viewer/app/agents.js:84,121,131`). Handoff separately blocks on waiting or running sudo (`viewer/app/handoff.js:103`).

## Holds and terminals

```text
startup timeout or permission prompt -> machine event -> system needs card -> session terminal
Agents selection -> Open terminal -> pane polling and optional typing -> same session tmux pane
```

After 30 seconds without startup readiness, the machine emits stuck; it detects permission prompts in ready session panes and clears them when the input screen returns (`machine/service.js:1402-1420,1427-1448,1458-1465`). The hub sets `needs_open` and, for permissions, `permission_open`, creates a session-linked system needs card, and clears it on ready/prompt-cleared/permission-cleared or a permission-held turn ending (`viewer/app/sessions.js:815-835`). Held sessions block delivery (`viewer/app/sessions.js:599`). A live held card cannot be dismissed; the thread links directly to the named session terminal (`viewer/app/card.js:281-282`; `viewer/app/threads.js:577`; `viewer/pages/thread.js:1441-1457`).

Agents shows Open terminal for a live selected session and mounts the reusable view against its session endpoint; a standalone terminal can be popped out (`viewer/pages/agents.js:32-37,270`). The view polls pane content and, when Typing is enabled, sends keystrokes to that same session; the hub forwards to the machine and the machine sends tmux keys (`viewer/pages/term-view.js:73-79,92-110,137-148`; `viewer/app/routes.js:1107-1139`; `machine/service.js:1683-1692,2865-2878`). This is the agent's existing pane, not an independently launched command terminal; using it for a command would need a design for launch, exit capture and interaction with the agent (`viewer/pages/agents.js:32-34`; `machine/service.js:1683-1692`).

## Contracts and validation

The lead-only sudo fields and outcomes are in `protocol/app/cards-lead.md:285-320`; the kinds and press forms are in `protocol/app/cards.md:61,239`. Root-specific constraints and outcome handling are in `protocol/app/lead.md:985-997`, `protocol/app/worker.md:33`, `protocol/app/sub-lead.md:149`; user-facing documentation is `docs/guide/sudo.md:1-27`. The guide's Source line numbers for the lead and card sections are stale against these current files (`docs/guide/sudo.md:9,15,27`; `protocol/app/lead.md:985`; `protocol/app/cards-lead.md:285`). Guide changes also require considering the guide index (`CONTRIBUTING.md:43-44`).

Relevant suites are `bash machine/test/run.sh`, `python3 -m unittest discover -s sudo-helper/test`, `bash sudo-helper/test/install-test.sh`, `node --test viewer/test/*.test.js` and `npm --prefix viewer run test:browser`; protocol documents have no full document suite. Use the test picker for targeted coverage and the full run under the stated thread policy; never use a manually started default viewer, and use installer fixtures in this worktree (`AGENTS.md:65-100`; `CONTRIBUTING.md:75-101`; `protocol/AGENTS.md:35-39`). Specific existing tests include `viewer/test/app-sudo.test.js`, `viewer/test/app-sudo.spec.js`, `viewer/test/app-needs.spec.js`, `viewer/test/app-views.spec.js` and `sudo-helper/test/test_helper.py`.

Not checked: helper installation internals and Tailscale configuration, individual test assertions, every authentication middleware detail, all provider-specific permission detection, or other command execution facilities.
