#!/usr/bin/env python3
"""T7: wires viewer/app/base-switch.js into its callers. Run once from the repository root."""


def edit(path, old, new, count=1):
    with open(path, encoding='utf-8') as handle:
        text = handle.read()
    found = text.count(old)
    assert found == count, f'{path}: expected {count} of {old!r}, found {found}'
    with open(path, 'w', encoding='utf-8') as handle:
        handle.write(text.replace(old, new))


SWITCH = "require('./base-switch.js')"

# Round starts wait for a switch; the switch asks the same question without that line.
P = 'viewer/app/round-start.js'
edit(P, "function refusal(hub, thread) {\n", "function refusal(hub, thread, { switching = true } = {}) {\n")
edit(P, "  if (pending(thread)) return 'a new round is starting';\n  if (require('./live-restart.js')",
     "  if (pending(thread)) return 'a new round is starting';\n"
     f"  const held = switching && {SWITCH}.refusal(thread);\n"
     "  if (held) return held;\n"
     "  if (require('./live-restart.js')")

# Automatic merging: none starts while a switch is pending, and a switch sees a run that is under way.
P = 'viewer/app/auto-merge.js'
edit(P, "const multiQueues = new WeakMap();\n",
     "const multiQueues = new WeakMap();\n"
     "const live = new WeakMap();\n"
     "function count(hub, id, change) {\n"
     "  let map = live.get(hub); if (!map) live.set(hub, map = new Map());\n"
     "  map.set(id, (map.get(id) || 0) + change);\n"
     "}\n"
     "const running = (hub, id) => Boolean(live.get(hub)?.get(id));\n")
edit(P, "async function attempt(hub, threadId, checkCardId) {\n", "async function attempt(hub, threadId, checkCardId, state) {\n")
edit(P, "    if (check.steps.some(s => s.agent === 'broken')) return;\n",
     "    if (check.steps.some(s => s.agent === 'broken')) return;\n"
     f"    if ({SWITCH}.pendingAny(thread)) return;\n")
edit(P, "      context = { thread, done, head, url: done.pr_url };\n",
     "      context = { thread, done, head, url: done.pr_url };\n"
     "      state.live = true; count(hub, threadId, 1);\n")
edit(P, "    if ((await settings.load(hub)).auto_merge !== 'on' || currentDone(fresh)?.head !== head) {\n",
     f"    if ((await settings.load(hub)).auto_merge !== 'on' || currentDone(fresh)?.head !== head || {SWITCH}.pendingAny(fresh)) {{\n")
edit(P, "  const promise = attempt(hub, threadId, checkCardId).catch(error => console.error('auto-merge:', error)).finally(() => { runs.delete(promise); allRuns.delete(promise); });\n",
     "  const state = {};\n"
     "  const promise = attempt(hub, threadId, checkCardId, state).catch(error => console.error('auto-merge:', error)).finally(() => { if (state.live) count(hub, threadId, -1); runs.delete(promise); allRuns.delete(promise); });\n")
edit(P, "module.exports = { afterCheck, settled, timing, reconcile };", "module.exports = { afterCheck, settled, timing, reconcile, running };")

P = 'viewer/app/sessions.js'
edit(P, "  if (input.role !== 'lead' && require('./round-start.js').pending(thread)) throw appError(409, 'a new round is starting');\n  if (thread.project_lead) await projectLead.checkCurrent(hub, thread);\n",
     "  if (input.role !== 'lead' && require('./round-start.js').pending(thread)) throw appError(409, 'a new round is starting');\n"
     f"  if (input.role !== 'lead' && {SWITCH}.preparing(thread)) throw appError(409, {SWITCH}.refusal(thread));\n"
     "  if (thread.project_lead) await projectLead.checkCurrent(hub, thread);\n")
edit(P, "        if (target.role !== 'lead' && require('./round-start.js').pending(thread)) continue;\n",
     f"        if (target.role !== 'lead' && (require('./round-start.js').pending(thread) || {SWITCH}.preparing(thread))) continue;\n")
edit(P, "    if (item.role !== 'lead' && threads.some(t => t.id === item.thread && require('./round-start.js').pending(t))) continue;\n",
     f"    if (item.role !== 'lead' && threads.some(t => t.id === item.thread && (require('./round-start.js').pending(t) || {SWITCH}.preparing(t)))) continue;\n")
edit(P, "  if (['start', 'stop', 'planning-close', 'planning-supersede'].includes(payload.action) && require('./succession.js').gateClosed(caller)) throw appError(409, 'Lead initialization is still gated: finish the context-only turn first.');\n",
     "  if (['start', 'stop', 'planning-close', 'planning-supersede', 'switch-base', 'create-branch'].includes(payload.action) && require('./succession.js').gateClosed(caller)) throw appError(409, 'Lead initialization is still gated: finish the context-only turn first.');\n"
     f"  if (['switch-base', 'create-branch'].includes(payload.action)) return {SWITCH}.request(hub, thread, caller, payload);\n")
edit(P, "    return { ...require('./threads.js').baseBranchField(thread), post_verify, sessions: listed,",
     f"    return {{ ...require('./threads.js').baseBranchField(thread), ...{SWITCH}.contextField(thread), post_verify, sessions: listed,")

edit('viewer/app/cards.js',
     "    if (['command', 'sudo'].includes(payload.kind) && require('./round-start.js').pending(thread)) throw appError(409, 'a new round is starting');\n",
     "    if (['command', 'sudo'].includes(payload.kind) && require('./round-start.js').pending(thread)) throw appError(409, 'a new round is starting');\n"
     f"    if (payload.kind === 'done' && {SWITCH}.pendingAny(thread)) throw appError(409, {SWITCH}.refusal(thread));\n")

edit('viewer/app/handoff.js',
     "function exportReason(hub, thread, status, { pressed = false } = {}) {\n  if (require('./round-start.js').pending(thread)) return 'a new round is starting';\n",
     "function exportReason(hub, thread, status, { pressed = false } = {}) {\n  if (require('./round-start.js').pending(thread)) return 'a new round is starting';\n"
     f"  if ({SWITCH}.pendingAny(thread)) return {SWITCH}.refusal(thread);\n")

edit('viewer/app/threads.js', "    ...baseBranchField(thread),\n",
     f"    ...baseBranchField(thread),\n    ...{SWITCH}.contextField(thread),\n")

# The pending switch is private.
edit('viewer/app/chat.js', "  delete publicThread._round_start;\n",
     "  delete publicThread._round_start;\n  delete publicThread._base_switch;\n  delete publicThread._base_switch_last;\n")
edit('viewer/app/routes.js', "      delete thread._round_start;\n",
     "      delete thread._round_start;\n      delete thread._base_switch;\n      delete thread._base_switch_last;\n")

P = 'viewer/app/hub.js'
# A switch takes the thread lock itself, only around what it saves: never across the machine.
edit(P, "    return this.withThread(thread.id, () => sessions.sessionRequest(this, payload));\n",
     "    if (['switch-base', 'create-branch'].includes(payload.action)) return sessions.sessionRequest(this, payload);\n"
     "    return this.withThread(thread.id, () => sessions.sessionRequest(this, payload));\n")
edit(P, "    await require('./round-start.js').settleForArchive(this, id);\n",
     "    await require('./round-start.js').settleForArchive(this, id);\n"
     f"    await {SWITCH}.settleForArchive(this, id);\n")

P = 'viewer/app/archive-confirmed.js'
edit(P, "    await roundStart.settleForArchive(hub, id);\n",
     f"    await roundStart.settleForArchive(hub, id);\n    await {SWITCH}.settleForArchive(hub, id);\n")
edit(P, "      if (roundStart.pending(thread)) throw appError(409, 'a new round is starting');\n",
     "      if (roundStart.pending(thread)) throw appError(409, 'a new round is starting');\n"
     f"      if ({SWITCH}.pendingAny(thread)) throw appError(409, {SWITCH}.refusal(thread));\n")

P = 'viewer/app/wc.js'
edit(P, "  if (!['start', 'stop', 'list', 'leads',",
     "  if (operation === 'switch-base' || operation === 'create-branch') return baseRequest(operation, tail);\n"
     "  if (!['start', 'stop', 'list', 'leads',")
edit(P, "function assistantRequest(operation, tail, projectLead = false) {\n",
     """function baseRequest(operation, tail) {
  const { repo, rest } = takeRepo(tail, 'invalid --repo');
  const usage = operation === 'create-branch' ? 'usage: wc.js session create-branch <name> [--from <branch>] [--repo <alias>]'
    : 'usage: wc.js session switch-base <branch>|--continue|--abort|--finish <commit> [--repo <alias>]';
  const word = value => typeof value === 'string' && value && !value.startsWith('-');
  const body = { action: operation, ...(repo === undefined ? {} : { repo }) };
  const [first, second, third] = rest;
  if (operation === 'create-branch' && word(first) && (rest.length === 1 || (rest.length === 3 && second === '--from' && word(third)))) {
    return { path: '/session', body: { ...body, name: first, ...(third ? { from: third } : {}) } };
  }
  if (operation === 'switch-base') {
    if (rest.length === 1 && word(first)) return { path: '/session', body: { ...body, branch: first } };
    if (rest.length === 1 && ['--continue', '--abort'].includes(first)) return { path: '/session', body: { ...body, step: first.slice(2) } };
    if (rest.length === 2 && first === '--finish' && word(second)) return { path: '/session', body: { ...body, step: 'finish', commit: second } };
  }
  throw new Error(usage);
}

function assistantRequest(operation, tail, projectLead = false) {
""")
edit(P, "comparison_mode: response.comparison_mode, base_branch: response.base_branch }",
     "comparison_mode: response.comparison_mode, base_branch: response.base_branch, base_switch: response.base_switch }")
edit(P, "session <start|stop|list|recovery|leads [--all-projects]>", "session <start|stop|list|recovery|switch-base|create-branch|leads [--all-projects]>")

edit('viewer/app/API.md', "## Starting branch in thread responses\n",
     """## Switching a running thread's base

Machine-authenticated `POST /api/machine/session` accepts `action: switch-base` and
`action: create-branch` from the thread's live lead only (`wc.js session switch-base`,
`create-branch`). `switch-base` takes exactly one of `branch`, or `step` `continue`,
`abort` or `finish` (with the full `commit`); both actions take `repo`, the member alias
of a multi-repository thread. `create-branch` takes `name` and optional `from` and uses
the machine route behind `POST /branches`.

The reply is `{ok, outcome, message}`; `outcome` is `moved`, `conflicts` (with `files`),
`contained`, `aborted`, `finished`, `created`, `refused` or `unanswered` (the machine did
not answer; the same command resumes). While a switch is pending, round starts, handoff
export, `done` cards, automatic merging and, until phase 1 is complete, helper starts are
refused. `session list` and the restart context carry `base_switch`: `[{repo?, from, to,
step, next, abort}]`. Archive settles pending switches first and answers 409 while GitHub
or the machine cannot be read. Public thread responses omit the saved switch.

## Starting branch in thread responses
""")

# Two design rules the numbered tests do not reach.
with open('viewer/test/app-base-switch.test.js', 'a', encoding='utf-8') as handle:
    handle.write("""
test('a base that already has the change drops the mark, and a repeated command joins the running one', { timeout: 90000 }, async t => {
  const f = await world(t);
  fs.writeFileSync(path.join(f.repos.main, 'mine'), 'mine\\n');
  gitIn(f.repos.main, 'add', '.'); gitIn(f.repos.main, 'commit', '-qm', 'same'); gitIn(f.repos.main, 'push', '-q', 'origin', 'main');
  let starts = 0;
  const real = f.hub.call.bind(f.hub);
  f.hub.call = async (...args) => { if (args[3]?.action === 'start') starts++; return real(...args); };
  const [first, second] = await Promise.all([f.to('main'), f.to('main')]);
  assert.equal(starts, 1);
  assert.deepEqual(second, first);
  assert.equal(first.outcome, 'contained', first.message);
  assert.equal(f.git('rev-parse', 'HEAD'), f.heads.main);
  assert.equal((await f.read())._base_switch, undefined);
  await basesAre(f, 'dev');
});
""")
