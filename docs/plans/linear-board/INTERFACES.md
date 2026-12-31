# Shapes the build tasks share

Settled by the sub-lead so tasks can run side by side. PLAN.md wins wherever the two differ. Section numbers are PLAN.md's.

## Values

- **Owner**: `null` (nobody) or `{ id, name, me }`.
- **Seen**: `{ assignee_id, state_id, label_ids }`, exactly as the `issue.seen` last received. `label_ids` holds only labels that match a category.
- **Lane map**: `{ active, up_next, backlog, someday }`, each a state id or `null` for "Not matched".
- **Fields** in problems, `/retry` and `/dismiss`: `owner`, `lane`, `category`, `take-on`, `create`. A `take-on` conflict also has `about` (`owner`, `lane` or `category`): what had changed.
- **Problem**: `{ field, kind, name }`. `kind` is `conflict`, `refused`, or `taken` (the owner changed from me to someone else after starting, section 9 end; `field` is `owner`). `name` is the owner Linear shows now, or `null` for nobody. The server never sends sentences for these; the page words them from section 11. For `taken`, Take it back is `POST /assign` to me and Dismiss is `POST /dismiss` with `owner`.

## `GET /boards`, when On

As section 5, plus:
- `linear` also carries `me: { id, name }`.
- `issue.assignee` is an Owner. An issue being created has `identifier: null`, `url: null`, `status: 'creating'`.
- An item whose creation Linear refused has no `issue` and has `create_failed: { id, title, description, team_id }`. `POST /dismiss` with that `id` and field `create` clears it, and so does linking or creating again.
- `missing_label_in` on a group is a list of team names, `[]` when nothing is missing; `missing_everywhere: true` when every team in use lacks it.

## `/wheelchair/api/linear-board`

`machine` and `project` are query fields on GET and body fields otherwise.

| Route | Request | Answer |
|---|---|---|
| `GET /settings` | optional `read=1`: also start a full read. The settings page sends it once when its Linear section opens | `{ available, on, rev, state, followed, teams }`. `available`: a workspace is connected. `state`: `ok`, `offline` or `ended`. `followed` (not `follow`: every hub response drops that key as private): `null` or `{ kind: 'team' \| 'project', id, name }`. `teams`: `[{ id, name, key, states: [{ id, name, type, position }], lanes: <lane map> }]` for the followed choice |
| `PUT /settings` | `{ rev, on, follow: null \| { kind, id }, lanes?: { <team id>: <lane map> } }` | the same as GET. 409 when `rev` is old |
| `GET /choices` | | `{ teams: [{ id, name, key }], projects: [{ id, name }] }`, all pages |
| `GET /issues?text=` | | `{ items: [{ id, identifier, title, url, assignee, status, linked_to }], more }`; `linked_to` is `null` or `{ thread_id, title }`; open ones first |
| `GET /issues/<id>` | | `{ item: <the board's issue card>, description }` |
| `GET /people?issue=` | | `{ items: [{ id, name, me }] }`, all pages |
| `POST /link` | `{ thread, issue }` | `{ ok: true }` |
| `POST /create` | `{ thread, title, description, team_id? }`; `team_id` is required when there are several teams | `{ ok: true }` |
| `POST /unlink` | `{ thread }` | `{ ok: true }` |
| `POST /assign` | `{ issue, assignee_id, seen? }`; `assignee_id` may be `null` | `{ ok: true }` |
| `POST /retry`, `/dismiss` | `{ issue, field }` | `{ ok: true }` |

Errors use the app's usual body: `error`, and `detail` in plain words. When Linear cannot be reached for a read that needs it, 503 with `error: 'linear-offline'`; when the sign-in ended, 409 with `error: 'linear-ended'`.

## Start and open (section 9)

`POST /threads` takes `linear: { issue_id, seen }`; `POST /threads/<id>/open` takes `linear: { seen }`.
- 409 `{ error: 'issue-unavailable', reason, detail }`; `reason` is `moved`, `finished`, `deleted` or `linked`, and `detail` says it in plain words.
- 409 `{ error: 'owner-changed', owner, seen, identifier }`; `owner` is an Owner and `seen` is the whole fresh Seen to send back for Take it anyway.

`GET /threads/<id>` carries `issue`, as on the board, when the thread is linked and the board is On.
