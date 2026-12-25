#!/usr/bin/env python3
"""T4 source changes. Run from the repository root; every old text must occur exactly once."""
import pathlib


def rep(path, old, new):
    p = pathlib.Path(path)
    s = p.read_text()
    assert s.count(old) == 1, (path, old[:90], s.count(old))
    p.write_text(s.replace(old, new))


# ---- Stage A: the machine cuts from the base the hub sends --------------------------------------
F = 'machine/lib/thread-round.js'
rep(F, r'''      || !input.heads || typeof input.heads !== 'object' || Array.isArray(input.heads)
''', r'''      || !input.heads || typeof input.heads !== 'object' || Array.isArray(input.heads)
      || !(input.bases === undefined || (input.bases && typeof input.bases === 'object' && !Array.isArray(input.bases)
        && Object.values(input.bases).every(base => typeof base === 'string' && base && !base.startsWith('-'))))
''')
rep(F, r'''      for (const m of members) {
        if (!journal.members[m.alias]) {
          const fetched = await remote(m.path, 'fetch', 'origin');
          if (!fetched.ok) return refuse('fetch failed');
          const defaultBranch = await service.defaultBranch(m.path);
          const base = git(m.worktree, 'rev-parse', '--verify', `refs/remotes/origin/${defaultBranch}^{commit}`);
          if (!base.ok) return refuse('default branch unavailable');
''', r'''      // Every base is fetched by name before any member moves, so all the missing ones are named together.
      const missing = [], gone = [];
      for (const m of members) {
        if (journal.members[m.alias]) continue;
        const fetched = await remote(m.path, 'fetch', 'origin');
        if (!fetched.ok) return refuse('fetch failed');
        if (!input.bases?.[m.alias]) continue;
        const problem = await service.baseProblem(m.path, input.bases[m.alias], input.multi_repo ? m.alias : undefined);
        if (!problem) continue;
        if (problem.code !== 'base_missing') return refuse(problem.message);
        missing.push(m.alias); gone.push(problem.message);
      }
      if (missing.length) {
        // Nothing of this try is recorded yet; what an earlier try saved stays known.
        if (fresh) journal.members = previous;
        return { ...refuse(gone.join(' ')), code: 'base_missing', missing };
      }
      for (const m of members) {
        if (!journal.members[m.alias]) {
          const named = input.bases?.[m.alias];
          const baseBranch = named || await service.defaultBranch(m.path);
          const base = git(m.worktree, 'rev-parse', '--verify', `refs/remotes/origin/${baseBranch}^{commit}`);
          if (!base.ok) return refuse(named ? 'base branch unavailable' : 'default branch unavailable');
''')
rep(F, r'''      for (const repo of Object.values(lead.repos || {})) repo.branch = input.to;
      await service.persistSessions();''', r'''      for (const repo of Object.values(lead.repos || {})) repo.branch = input.to;
      for (const m of members) {
        const base = input.bases?.[m.alias];
        if (!base) continue;
        if (!lead.repos) { lead.default_branch = base; continue; }
        lead.repos[m.alias].default_branch = base;
        for (const saved of lead.multi_repo?.repos || []) {
          if (saved.alias !== m.alias) continue;
          saved.default_branch = base;
          if (saved.base_branch) saved.base_branch = base;
        }
        if (m.alias === input.multi_repo?.primary) lead.default_branch = base;
      }
      await service.persistSessions();''')

# ---- Stage A: the hub resolves, saves and sends the bases ----------------------------------------
F = 'viewer/app/round-start.js'
rep(F, r'''  return status?.thread_rounds === 1 ? answer : { ok: false, reason: 'this machine needs updating', facts: null };''',
    r'''  // An older machine would ignore the bases and cut from the repository default.
  const current = status?.thread_rounds === 1 && !(await require('./ready.js').outOfDate(hub, status));
  return current ? answer : { ok: false, reason: 'this machine needs updating', facts: null };''')
rep(F, r'''async function begin(hub, thread, { id, title, work, list, next }) {''', r'''async function begin(hub, thread, { id, title, work, list, next, named }) {''')
rep(F, r'''  const n = rounds.number(thread) + 1;
  thread._round_start = { id, n, from: savedBranch(thread), to: roundName(title, n, thread.id), title, work,
    slug: thread.slug || null, facts, ''', r'''  const n = rounds.number(thread) + 1;
  // Saved with the start: each member's effective base, or the one named for it.
  const bases = { ...rounds.basesOf(thread), ...named };
  thread._round_start = { id, n, from: savedBranch(thread), to: roundName(title, n, thread.id), title, work,
    slug: thread.slug || null, facts, ...(Object.keys(bases).length ? { bases } : {}),
    ...(named && Object.keys(named).length ? { named } : {}), ''')
rep(F, r'''  const tips = Object.fromEntries(receipt.members.map(m => [m.alias, m.tip]));''', r'''  // Before the thread's base changes: rounds finished without one keep the old base.
  rounds.keepBases(thread);
  const tips = Object.fromEntries(receipt.members.map(m => [m.alias, m.tip]));''')
rep(F, r'''  if (thread.round?.receipt) entry.receipt = thread.round.receipt;
''', r'''  if (thread.round?.receipt) entry.receipt = thread.round.receipt;
  if (thread.round?.start_bases) entry.start_bases = thread.round.start_bases;
  const members = thread.multi_repo?.repos || [thread];
  for (const member of members) {
    const alias = thread.multi_repo ? member.alias : 'primary';
    const base = start.bases?.[alias];
    if (!base) continue;
    member.default_branch = base;
    if (start.named?.[alias]) member.base_branch = base;
  }
  if (thread.multi_repo) {
    const primary = members.find(repo => repo.alias === thread.multi_repo.primary);
    if (primary?.default_branch) thread.default_branch = primary.default_branch;
  }
''')
rep(F, r'''  thread.round = { n: start.n, card: card.id, started_at: card.at, decision: start.id, title: start.title, work: start.work, receipt };''',
    r'''  thread.round = { n: start.n, card: card.id, started_at: card.at, decision: start.id, title: start.title, work: start.work, receipt,
    ...(start.bases ? { start_bases: start.bases } : {}) };''')
rep(F, r'''    for (const repo of Object.values(session.repos || {})) if (repo.branch === start.from) repo.branch = start.to;
  }''', r'''    for (const repo of Object.values(session.repos || {})) if (repo.branch === start.from) repo.branch = start.to;
    if (!thread.multi_repo && start.bases?.primary && session.default_branch) session.default_branch = start.bases.primary;
    for (const [alias, repo] of Object.entries(session.repos || {})) if (start.bases?.[alias] && repo.default_branch) repo.default_branch = start.bases[alias];
  }''')
rep(F, r'''    await begin(hub, thread, { id: record.id, title: scope.title, work: scope.work, list: scope.list,
''', r'''    await begin(hub, thread, { id: record.id, title: scope.title, work: scope.work, list: scope.list, named: scope.named,
''')
rep(F, r'''  if (snapshot.multi_repo) body.multi_repo =''', r'''  if (start.bases) body.bases = start.bases;
  if (snapshot.multi_repo) body.multi_repo =''')
rep(F, r'''    if (reply?.outcome === 'refused') {
      delete thread._round_start;
''', r'''    if (reply?.outcome === 'refused') {
      // A base reported missing may be replaced when this decision is tried again.
      const record = reply.missing?.length && findRecord(thread, start.id);
      if (record) record.round_missing = [...new Set([...(record.round_missing || []), ...reply.missing])];
      delete thread._round_start;
''')

# ---- Stage B: a base in the offered round scope --------------------------------------------------
rep(F, r'''function saveNext(thread, { title, work, summary, list }, at = new Date().toISOString()) {''',
    r'''function saveNext(thread, { title, work, summary, list, base }, at = new Date().toISOString()) {''')
rep(F, r'''  const card = addCard(thread, { kind: 'next_round', title, work, summary, ...(list ? { list } : {}) }, { system: true });''',
    r'''  const scope = { title, work, summary, ...(list ? { list } : {}), ...(base ? { base } : {}) };
  const card = addCard(thread, { kind: 'next_round', ...scope }, { system: true });''')
rep(F, r'''  thread.next_round = { card: card.id, title, work, summary, ...(list ? { list } : {}) };''',
    r'''  thread.next_round = { card: card.id, ...scope };''')
rep(F, r'''    const { card, title, work, summary, list } = next;''', r'''    const { card, title, work, summary, list, base } = next;''')
rep(F, r'''      { followThrough: { card_id: card, choice: 'round', round: { source: 'next_round', card, title, work, summary, ...(list ? { list } : {}) } },''',
    r'''      { followThrough: { card_id: card, choice: 'round', round: { source: 'next_round', card, title, work, summary, ...(list ? { list } : {}), ...(base ? { base } : {}) } },''')
rep(F, r'''...(next.list ? { list: next.list } : {}), state, reason, removable: !pending(thread) });''',
    r'''...(next.list ? { list: next.list } : {}), ...(next.base ? { base: next.base } : {}), state, reason, removable: !pending(thread) });''')

F = 'viewer/app/follow-through-consent.js'
rep(F, r'''function roundDecision(thread, session, input) {''', r'''// The bases this command names, `{alias: branch}`. A frozen one is replaced only for a member whose
// base was just refused as missing; a start under way or done is repeated only with its own.
function roundBases(thread, record, begun, frozen, base) {
  const { parseBases } = require('./threads.js');
  const asked = Object.entries(parseBases(thread, base));
  if (begun) {
    const saved = begun === thread._round_start ? begun.bases : begun.start_bases;
    if (asked.some(([alias, branch]) => saved?.[alias] !== branch)) throw appError(422, 'that decision already began a different round scope');
    return {};
  }
  if (!frozen) return Object.fromEntries(asked);
  const fixed = parseBases(thread, frozen.base);
  if (asked.some(([alias, branch]) => fixed[alias] !== branch && !record.round_missing?.includes(alias))) throw appError(422, 'that decision approved a different round scope');
  return { ...fixed, ...Object.fromEntries(asked) };
}

function roundDecision(thread, session, input) {''')
rep(F, r'''  return { record, scope: { title: source === 'merged' ? input.title : frozen.title,''', r'''  const named = roundBases(thread, record, begun, source === 'merged' ? null : frozen, input.base);
  return { record, scope: { ...(Object.keys(named).length ? { named } : {}), title: source === 'merged' ? input.title : frozen.title,''')
rep(F, r'''      ? { operation: 'round', when: scope.when, title: scope.title, work: scope.work, summary: scope.summary, ...(scope.list === undefined ? {} : { list: scope.list }) }''',
    r'''      ? { operation: 'round', when: scope.when, title: scope.title, work: scope.work, summary: scope.summary, ...(scope.list === undefined ? {} : { list: scope.list }), ...(scope.base ? { base: scope.base } : {}) }''')
rep(F, r'''  const command = `${prefix} --title ${quote(title)} --work ${quote(scope.work)}${scope.list ? ` --list ${quote(scope.list)}` : ''}`;''',
    r'''  const bases = (scope.base || []).map(base => ` --base ${quote(base)}`).join('');
  const command = `${prefix} --title ${quote(title)} --work ${quote(scope.work)}${scope.list ? ` --list ${quote(scope.list)}` : ''}${bases}`;''')
rep(F, r'''Round scope (JSON data): ${encodeFollowData({ title: scope.title, work: scope.work })}`;''',
    r'''Round scope (JSON data): ${encodeFollowData({ title: scope.title, work: scope.work, ...(scope.base ? { base: scope.base } : {}) })}`;''')
rep(F, r'''  if (card.round) require('./round-start.js').assertList(thread, card.round.list);
''', r'''  if (card.round) require('./round-start.js').assertList(thread, card.round.list);
  if (card.round?.base) {
    require('./threads.js').parseBases(thread, card.round.base);
    // The card shows the base with its round option, on every page and in every copy of the text.
    const option = card.options.find(item => item.id === card.round.option);
    option.consequence = `${option.consequence} Starts from ${card.round.base.map(base => `\`${base}\``).join(', ')}.`;
  }
''')
rep(F, r'''round: {option, when, title, work, summary, list?}. Carry it out with wc.js round start --record ID --proof PROOF --title TITLE --work fix|plan [--list CARD] (or wheelchair_round)''',
    r'''round: {option, when, title, work, summary, list?, base?}. Carry it out with wc.js round start --record ID --proof PROOF --title TITLE --work fix|plan [--list CARD] [--base BRANCH] (or wheelchair_round)''')

F = 'viewer/app/card.js'
rep(F, r'''['option', 'when', 'title', 'work', 'summary', 'list'].includes(k))''', r'''['option', 'when', 'title', 'work', 'summary', 'list', 'base'].includes(k))''')
rep(F, r'''  && ['fix', 'plan'].includes(v.work) && text(v.summary) && optionalText(v.list));''',
    r'''  && ['fix', 'plan'].includes(v.work) && text(v.summary) && optionalText(v.list) && optionalBases(v.base));''')
rep(F, r'''const roundScope = v =>''', r'''const optionalBases = v => v === undefined || (Array.isArray(v) && v.length > 0 && v.every(line));
const roundScope = v =>''')
rep(F, r'''  next_round: { title: text, work: v => ['fix', 'plan'].includes(v), summary: text, list: optionalText },''',
    r'''  next_round: { title: text, work: v => ['fix', 'plan'].includes(v), summary: text, list: optionalText, base: optionalBases },''')

F = 'viewer/app/wc.js'
rep(F, r'''--work fix|plan [--list <card id>]';''', r'''--work fix|plan [--list <card id>] [--base <branch>|<alias>:<branch>]...';''')
rep(F, r'''    if (!['--record', '--proof', '--title', '--work', '--list'].includes(flag) || !value || value.startsWith('--') || Object.hasOwn(body, flag.slice(2))) throw new Error(usage);
    body[flag.slice(2)] = value;''', r'''    const repeats = flag === '--base';
    if (!['--record', '--proof', '--title', '--work', '--list', '--base'].includes(flag) || !value || value.startsWith('--') || (!repeats && Object.hasOwn(body, flag.slice(2)))) throw new Error(usage);
    if (repeats) (body.base ||= []).push(value);
    else body[flag.slice(2)] = value;''')

# ---- Stage C: native agents see and send bases ---------------------------------------------------
F = 'machine/lib/native/tools.js'
rep(F, r'''      { record: string, proof: string, title: string, work: { ...string, enum: ['fix', 'plan'] }, list: string },''',
    r'''      { record: string, proof: string, title: string, work: { ...string, enum: ['fix', 'plan'] }, list: string,
        base: { type: 'array', items: string } },''')
rep(F, r'''    if (body.action === 'list') return JSON.stringify({ sessions: value.sessions.map(sessionInfo),
''', r'''    if (body.action === 'list') return JSON.stringify({ sessions: value.sessions.map(sessionInfo),
      ...(value.base_branch ? { base_branch: value.base_branch } : {}),
''')

F = 'machine/lib/native/special.js'
rep(F, r'''      { machine: string, project: string, message: string, title: string }, ['machine', 'project', 'message']],''',
    r'''      { machine: string, project: string, message: string, title: string, base: ids }, ['machine', 'project', 'message']],''')
rep(F, r'''      { message: string, title: string, verification: string, group: string }, ['message']],''',
    r'''      { message: string, title: string, verification: string, group: string, base: ids }, ['message']],''')
rep(F, r'''      { message: string, title: string, lane: string, group: string, verification: string }, ['message']],''',
    r'''      { message: string, title: string, lane: string, group: string, verification: string, base: ids }, ['message']],''')
print('T4 source changes applied')
