'use strict';
const rounds = require('../../app/rounds.js');
const completion = require('../../app/completion-merges.js');
const start = '2026-01-01T00:00:00.000Z';
const end = '2026-01-02T00:00:00.000Z';
const id = 'abcdef123456';
const oldBranch = `wc/first/${id}`;
const newBranch = `wc/second-round-r2/${id}`;
const head = 'a'.repeat(40);
const otherHead = 'b'.repeat(40);
function beforeRound2({ multiRepo = false, imported = false, targetPr = false } = {}) {
  const prs = [{ ...(multiRepo ? { repo: 'primary' } : {}), pr_url: 'https://github.com/example/repo/pull/1', head }, ...(multiRepo ? [{ repo: 'other', pr_url: 'https://github.com/example/other/pull/2', head: otherHead }] : [])];
  let tick = 0;
  const time = () => new Date(Date.parse(start) + ++tick * 1000).toISOString();
  const session = (name, role, live, purpose) => ({ name, role, started_by: 'lead', ...(purpose ? { purpose } : {}), status: live ? 'ready' : 'stopped', live, branch: oldBranch, worktree: `/worktrees/${name}`, created_at: time() });
  const sessions = [session('lead', 'lead', true)];
  // Helpers start after the approval, as buildHandoff requires.
  const startHelpers = () => { sessions.push(session('sub', 'sub-lead', false), { ...session('worker', 'worker', false), started_by: 'sub' }); return []; };
  const card = (id, kind, extra = {}) => { const at = time(); return { id, kind, session: 'lead', at, created_at: at, answered: false, system: false, ...extra }; };
  const pv = multiRepo ? { commits: { primary: head, other: otherHead } } : { head };
  const cards = [
    card('offer', 'offer', { summary: 'Plan the work', answered: true, answered_action: 'plan' }),
    card('idea', 'idea', { bullets: [{ id: 'i1', text: 'Build it' }] }),
    card('deferred', 'deferred', { mode: 'two-part', bullets: [{ id: 'd1', text: 'Later' }], locked: true }),
    card('approval', 'approval', { objections: [], ready: { ok: true, missing: [] }, answered: true, answered_action: 'start-building' }),
    ...startHelpers(),
    card('result', 'result', { session: 'sub', task: 'build', outcome: 'done', summary: 'Built', report: 'report.md', commit: head }),
    card('progress', 'progress', { stage: 'build', done: 1, total: 1, machines: [], choice_waiting: false }),
    card('mockup', 'artifact', { format: 'mockup', plan: 'first', artifact: 'screen', title: 'Screen', width: 390, height: 844 }),
    card('question', 'question', { fits: 'The design', question: 'Approve?', options: [{ id: 'approve', label: 'Approve', consequence: 'Agree' }, { id: 'swap', label: 'Change', consequence: 'Revise' }], leaning: 'approve', why: 'Ready', answered: true, answered_action: 'picked', answered_value: 'Approve', mockups: { group_id: 'ga-1', retry_key: 'approval-1', mode: 'version', version_id: 'gv-1', current_at: 'gv-1', approve: 'approve', swap: 'swap', members: [{ id: 'mockup', version_id: 'gv-1' }], proposed_at: start, request: { version: 'gv-1', key: 'approval-1', approve: 'approve', swap: 'swap' }, files: [] } }),
    card('post', 'post_verify', { ...pv, state: 'finished', answered: true }),
    card('done', 'done', { title: 'Shipped', can_do: ['Use it'], left_as_is: [], ...(multiRepo ? { prs } : prs[0]), post_verify_card: 'post', post_verify_state: 'finished' }),
    card('check', 'check', { head, update: 'Checked', steps: [{ where: 'app', do: 'Open it', see: 'It works', agent: 'matched' }] }),
    card('merged', 'merged', { pr_url: prs[0].pr_url, ...(multiRepo ? { prs } : {}), completion_identity: 'done:done', system: true }),
  ];
  const t = { id, title: 'First round', slug: 'first', branch: oldBranch, target_pr: targetPr ? { url: prs[0].pr_url, number: 1, head_branch: 'someone/fix' } : null, created_at: start, last_status: 'merged', local_run_id: 'run-1', cards, pinned: {}, sessions, merge_noticed_url: prs[0].pr_url, merge_noticed_at: cards.at(-1).at, ...(imported ? { imported: { at: '2025-12-31T00:00:00.000Z', stage: 'done', pr_url: prs[0].pr_url } } : {}), gallery: { current: 'gv-1', versions: [{ id: 'gv-1', label: null, origin: 'publication', result_id: 'result', members: ['mockup'], created_at: cards[6].at, prev_version_id: null, baseline: 'initial', delta: { added: ['mockup'], removed: [], reordered: false, order: ['mockup'] }, reply_id: 'gr-1', publication_meta: { caption: null, reply_to: null, notes: {} } }], publications: { result: 'gv-1' }, recoveries: {}, warning: null, seq: 1, replies: [{ id: 'gr-1', version_id: 'gv-1', result_id: 'result', accepted_at: cards[6].at, seq: 1, kind: 'initial', caption: null, reply_to: null, notes: {} }], agreements: { question: { question_id: 'question', group_id: 'ga-1', version_id: 'gv-1', decision: null, evidence: { type: 'press', message_id: null }, at: cards[7].at, promoted: false } } } };
  completion.record(t, completion.canonical(t), prs.map(p => ({ pr_url: p.pr_url, head: p.head, state: 'MERGED' })));
  return t;
}
function finishedRound(options = {}) {
  const t = beforeRound2(options);
  const prs = t._completion_evidence['done:done'].snapshot.prs;
  const tips = options.multiRepo ? { primary: head, other: otherHead } : { primary: head };
  // The round's start closes what round 1 left open.
  require('../../app/cards.js').resolveCard(t.cards.find(c => c.kind === 'merged'), 'round', 'A new round started');
  t.rounds = [rounds.freeze(t, { title: 'First round', done_card: 'done', prs, tips, ended_at: end })];
  t.cards.push({ id: 'round-2', kind: 'round', n: 2, title: 'Second round', work: 'plan', session: null, at: end, created_at: end, answered: false, system: true });
  t.round = { n: 2, card: 'round-2', started_at: end, title: 'Second round', work: 'plan', decision: 'decision' };
  t.slug = null; t.branch = newBranch; t.target_pr = null; t.last_status = null; t.local_run_id = 'run-2'; t.gallery.current = null; t.pinned = {};
  t.sessions[0].branch = newBranch; t.sessions[0].local_run_id = 'run-2';
  return t;
}
// Puts a fixture's facts on a thread the app made, keeping that thread's own live lead.
function onto(thread, fixture) {
  const lead = thread.sessions[0], keep = { id: thread.id, machine: thread.machine, project: thread.project, worktree: thread.worktree, title: thread.title };
  const own = (item) => ({ ...item, ...(item.session === 'lead' ? { session: lead.name } : {}) });
  Object.assign(thread, fixture, keep, {
    sessions: [{ ...lead, branch: fixture.branch }, ...fixture.sessions.slice(1).map((s) => ({ ...s, ...(s.started_by === 'lead' ? { started_by: lead.name } : {}) }))],
    cards: fixture.cards.map(own),
    ...(fixture.rounds ? { rounds: fixture.rounds } : {}),
  });
}
module.exports = { finishedRound, beforeRound2, onto };
