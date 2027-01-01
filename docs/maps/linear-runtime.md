# Linear service runtime

Checked against `24a96ece3787e70570c41249634d66054c91eb62`. See [Linear onboarding map](../plans/linear-onboarding/MAP.md) for the board and project-lead consumers.

```text
project identity → current workspace → project-bound handle → paged reads or durable writes
                                                     → workspace change watcher
```

The hub initializes one service; each workspace has its own sign-in, client, queue and change watcher (`viewer/app/hub.js:80`, `viewer/app/linear/index.js:22`, `viewer/app/linear/workspace.js:18`). `forProject({machine, project})` derives a workspace from the saved mapping and checks that mapping on every handle operation (`viewer/app/linear/index.js:85`). Changing workspace settles unfinished old writes; a sent or uncertain write can have `may_exist` (`viewer/app/linear/projects.js:48`, `viewer/app/linear/writes.js:132`). Sign-out clears project choices and eventually removes tokens, with recovery for interrupted cleanup (`viewer/app/linear/signin.js:102`, `:119`).

The public handle offers identity, status, issues, comments, people, teams, projects, project teams, labels, workflow states and writes; lists expose cursors, and issues support constrained identifier/title search rather than full-text search (`viewer/app/linear/index.js:89`, `viewer/app/linear/reads.js:7`, `:40`, `:123`). The viewer query does not read person admin status (`viewer/app/linear/reads.js:8`). OAuth asks for `read,write` with consent; returned scope is stored and refreshed, but only checked for string validity (`viewer/app/linear/attempts.js:63`, `:129`, `viewer/app/linear/signin.js:8`, `:69`).

The queue permits create/update issue and comment only. Its stable key is scoped to project and signed-in owner, existing keys return the original ID, and settled receipts expire after 30 days (`viewer/app/linear/writes.js:9`, `:12`, `:150`). Create IDs and entries are persisted before sending; restart turns sending into uncertain and reconciliation reads the target before retrying (`viewer/app/linear/writes.js:99`, `:162`, `:273`, `:305`). A workspace sends serially with per-issue order and limited parent dependencies, not a bulk transaction or arbitrary dependency graph (`viewer/app/linear/writes.js:222`, `:230`). Prefix handlers receive settled receipts; delivery is saved after successful handler return (`viewer/app/linear/index.js:111`, `viewer/app/linear/writes.js:180`). Extending to another resource requires validation, input/output conversion, durable identity and lookup/reconciliation changes, not merely adding a mutation (`viewer/app/linear/writes.js:17`, `:262`, `:295`, `viewer/app/linear/reads.js:158`).

The client limits each workspace to four concurrent requests and honors Retry-After; it does not track a remaining budget (`viewer/app/linear/client.js:69`, `:83`). Errors include offline, busy, not-allowed, not-found, invalid, ended and workspace-changed (`viewer/app/linear/client.js:3`, `:32`). Retries and workspace holds are persisted with backoff (`viewer/app/linear/writes.js:123`, `:343`).

Watchers are registered by project/name and persist cursors, seen keys and pending issue/comment changes. They baseline then poll with overlap and deduplication; handlers receive a current guard and failures retry (`viewer/app/linear/index.js:95`, `viewer/app/linear/changes.js:33`, `:122`, `:158`, `:216`). They do not subscribe to changes in labels, teams, projects or states.

Not checked: real Linear API behavior, permissions or credentials; full source history of unrelated consumers.
