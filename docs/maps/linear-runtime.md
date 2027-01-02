# Linear service runtime

Checked against: `dd3d427cbc46686ad6ccddab3a0798de1ff63bb4` (`origin/main`; worktree HEAD `3aa8a8ff61e2dba3bfdffcf381bd66d591f37cd4`).
Files covered: `viewer/app/linear/index.js`, `viewer/app/linear/client.js`, `viewer/app/linear/reads.js`, `viewer/app/linear/writes.js`, `viewer/app/linear/resources.js`, `viewer/app/linear/changes.js`, `viewer/app/linear/projects.js`, `viewer/app/linear/attempts.js`.

```text
project identity -> current workspace -> project-bound handle -> paged reads or durable writes
                                                             -> workspace change watcher
```

The hub initializes one service; each workspace has its own sign-in, client, queue and change watcher (`viewer/app/hub.js:80`, `viewer/app/linear/index.js:15-35`). `forProject({machine, project})` derives a workspace from the saved mapping keyed by `settings.projectKey(canonicalMachine, path)` (`viewer/app/linear/projects.js:17`, `:38`) and checks that mapping on every handle operation (`viewer/app/linear/index.js:86-98`). Changing workspace settles unfinished old writes; a sent or uncertain write can have `may_exist` (`viewer/app/linear/writes.js:132`). Sign-out clears project choices and removes tokens.

The public handle offers `identity`, `status`, `resource`, `issue`, `issues`, `comment`, `comments`, `people`, `teams`, `projects`, `projectTeams`, `labels`, `workflowStates`, `findById`, `findExisting`, `role`, `activeIssueCount`, and `writes` (`viewer/app/linear/index.js:90-97`). Lists expose cursors; `issues` supports constrained identifier/title search (`viewer/app/linear/reads.js:40-62`). OAuth asks for `read,write` with `prompt: 'consent'`; returned scope is stored and refreshed as a string without parsing individual scopes (`viewer/app/linear/attempts.js:63`, `:129`). No file upload or attachment queries/mutations exist in `viewer/app/linear/`.

The queue (`viewer/app/linear/writes.js`) permits `createIssue`, `updateIssue`, `createComment`, `updateComment`, plus generic resources defined in `viewer/app/linear/resources.js` (`createLabel`, `createTeam`, `createWorkflowState`, `createProject`). Keys are scoped to `(project, owner)` with 30-day settled receipt retention (`viewer/app/linear/writes.js:12`, `:150`). Entries support optional `owner`, `by_user` (omitting `AGENT_LINE` on `createIssue`), `id` (durable UUID), and `expect` guarded updates (`viewer/app/linear/writes.js:7-9`, `:20-35`, `:74-86`). Create IDs and entries are persisted before sending; restart turns `sending` into `uncertain` and `reconcile` reads the target before retrying (`viewer/app/linear/writes.js:109`, `:262-286`). Prefix handlers receive settled receipts; delivery is saved after successful handler return (`viewer/app/linear/index.js:118`, `viewer/app/linear/writes.js:180`). Extending to file upload and issue attachments requires non-JSON PUT/download transport, validation, durable identity, and lookup/reconciliation in `client.js`, `reads.js`, and `writes.js`.

The client limits each workspace to four concurrent requests, honors `Retry-After`, uses `redirect: 'manual'`, and treats HTTP 3xx as `linear-error`, 429 as `busy`, and 5xx as `offline` (`viewer/app/linear/client.js:72`, `:83-90`, `:111-114`). It only supports JSON/GraphQL responses (`viewer/app/linear/client.js:115-128`).

Watchers are registered by project/name and persist cursors, seen keys (`kind:id:updated_at`), and pending issue/comment changes (`viewer/app/linear/changes.js:11`, `:156`, `:209`). They baseline then poll every 60s with a 120s overlap window and deduplication; handlers receive a `current()` guard and failures retry (`viewer/app/linear/changes.js:167-225`). They do not subscribe to attachments, labels, teams, projects, or states.

Not checked: real Linear API behavior, permissions, upload hosts, or credentials; internals of `signin.js`, `workspace.js`, and `upgrade.js`.
