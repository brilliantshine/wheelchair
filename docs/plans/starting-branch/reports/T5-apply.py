#!/usr/bin/env python3
"""Wires machine/lib/base-switch.js into files too large to retype. Run from the repository root."""
import pathlib

changes = {}


def replace(path, old, new):
    text = changes.get(path) or pathlib.Path(path).read_text(encoding='utf-8')
    count = text.count(old)
    assert count == 1, f'{path}: expected one match, found {count}: {old[:80]!r}'
    changes[path] = text.replace(old, new)


SERVICE = 'machine/service.js'
ROUND = "require('./lib/thread-round').pending(this, input.thread_id)) throw Object.assign(new Error('a new round is starting'), { status: 409 });\n"
HELD = "require('./lib/base-switch').preparing(this, input.thread_id)) throw Object.assign(new Error('a base switch is under way'), { status: 409 });\n"

# Only the lead starts until phase 1 of a switch is complete.
replace(SERVICE,
        "    if (input.role !== 'lead' && " + ROUND + "    const comparison = this.comparisonInput(input);\n",
        "    if (input.role !== 'lead' && " + ROUND + "    if (input.role !== 'lead' && " + HELD + "    const comparison = this.comparisonInput(input);\n")
replace(SERVICE,
        "      if (input.role !== 'lead' && " + ROUND + "      if (this.startingNames.has(name)) {\n",
        "      if (input.role !== 'lead' && " + ROUND + "      if (input.role !== 'lead' && " + HELD + "      if (this.startingNames.has(name)) {\n")

# No push or pull request while a switch is pending.
replace(SERVICE,
        "      this.threadGitOperations.set(session.thread_id, (this.threadGitOperations.get(session.thread_id) || 0) + 1);\n",
        "      if (['push', 'pr'].includes(input.operation) && require('./lib/base-switch').pending(this, session.thread_id)) throw Object.assign(new Error('a base switch is pending'), { status: 409 });\n"
        "      this.threadGitOperations.set(session.thread_id, (this.threadGitOperations.get(session.thread_id) || 0) + 1);\n")

replace(SERVICE,
        "      if (request.method === 'POST' && url.pathname === '/v1/thread-round') { await this.authorize(request, 'hub'); return send(response, 200, await require('./lib/thread-round').startRound(this, await bodyOf(request), { command, commandAsync })); }\n",
        "      if (request.method === 'POST' && url.pathname === '/v1/thread-round') { await this.authorize(request, 'hub'); const input = await bodyOf(request); return send(response, 200, await require('./lib/base-switch').guardRound(this, input, () => require('./lib/thread-round').startRound(this, input, { command, commandAsync }))); }\n"
        "      if (request.method === 'POST' && url.pathname === '/v1/base-switch') { await this.authorize(request, 'hub'); return send(response, 200, await require('./lib/base-switch').run(this, await bodyOf(request), { commandAsync, gitIdentityArgs })); }\n")

API = 'machine/API.md'
ROW = "| `POST /v1/thread-round` | hub |"
replace(API, ROW,
        "| `POST /v1/base-switch` | hub | `{operation, thread_id, action, alias?, project, from_base, to_base, commit?, offline_ok?}` moves a thread's own change to another base, one repository at a time; `operation` is the hub's id for the switch and `alias` names the member of a multi-repo thread. `start` and `continue` reply `{outcome:\"moved\", before, tip, remote_tip, commits:[{sha, subject}], nothing_to_replay?}`, `{outcome:\"conflicts\", files, remote_tip}`, `{outcome:\"contained\", new_work, ref}` (the new base already has the change; the thread is restored) or `{outcome:\"refused\", code, reason}`. `remote_tip` is the thread branch's tip on GitHub, read once, or null. `continue` stages the resolution and refuses leftover markers (`conflict_markers`, with `files`). `push` sends `commit` with a lease on that `remote_tip` and replies `{outcome:\"pushed\"}`, `{outcome:\"not_pushed\", remote:\"old\"|\"other\"|\"unreadable\", reason}` or a refusal. `abort` keeps the present tip and uncommitted edits at `refs/wheelchair/base-switch/<thread>/<operation>/after`, restores the old branch and base, and replies `{outcome:\"aborted\", new_work, ref}` (`ref` null when nothing had been recorded); it is refused once GitHub has the moved branch, and `offline_ok:true` skips GitHub when no push was tried. `clear` replies `{outcome:\"cleared\"}`. `status` replies `{outcome:\"status\", step, pending, ...}` with what the saved step and git show. Refusal codes: `hidden`, `same_base`, `base_missing`, `unreachable`, `round_pending`, `archiving`, `live_session`, `git_busy`, `workspace`, `operation_in_progress`, `uncommitted`, `remote_ahead`, `replay_failed`, `conflict_markers`, `not_moved`, `not_tip`, `not_pending`, `pending`, `pushed`. Each step is saved first, so repeating a request joins the running one or resumes. While a switch is pending, `push` and `pr` are refused for every session of the thread and round starts are refused (409); only the lead may start until phase 1 is complete. Malformed input is 400. |\n"
        + ROW)

replace('machine/AGENTS.md',
        "| `lib/thread-round.js` |",
        "| `lib/base-switch.js` | Journaled Git half of switching a running thread to another base: replay, conflicts, push, abort and the pending mark. Tests in `test/base-switch.test.js`. |\n| `lib/thread-round.js` |")

for path, text in changes.items():
    pathlib.Path(path).write_text(text, encoding='utf-8')
print('applied', len(changes), 'files')
