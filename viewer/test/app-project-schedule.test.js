'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../app/project-schedule.js');
const follow = require('../app/project-follow.js');
const publication = require('../app/follow-through-publication.js');
const { WORK_PREDICATES } = require('../app/thread-work.js');

function fixture() {
  let now = Date.parse('2026-12-15T12:00:00Z');
  const records = { lead: { id: 'lead', project_lead: true, machine: 'hub', project: '/p' }, a: { id: 'a', title: 'A', machine: 'hub', project: '/p' }, b: { id: 'b', title: 'B', machine: 'hub', project: '/p' } };
  const dir = require('../../test-support/run-dir.js').makeTempSync('schedule-fixture-');
  const fs = require('node:fs'), path = require('node:path');
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ project_leads: 'on', agy_order_split: true }));
  fs.writeFileSync(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
  const hub = new (require('../app/hub.js').Hub)({ stateDir: dir, now: () => now, codeVersion: '' });
  hub.withThread = async (_, fn) => fn();
  hub.thread = async id => { if (!records[id]) throw Error('missing'); return structuredClone(records[id]); };
  hub.threadSnapshot = async id => records[id] ? structuredClone(records[id]) : null;
  hub.save = async doc => { records[doc.id] = structuredClone(doc); };
  return { hub, records, setNow: value => { now = Date.parse(value); } };
}
const base = { title: 'Report', instruction: 'Check', days: [1,2,3,4,5], date: '2026-12-15', time: '09:00', zone: 'America/New_York' };
const target = id => ({ thread_id: id, target_finish: 'pr_built' });
const err = status => e => e.status === status;

test('1. next time: once, daily, weekdays and selected days respect the first date', () => {
  const after = Date.parse('2026-12-15T12:00:00Z');
  assert.equal(s.nextAt({ ...base, days: null }, after), '2026-12-15T14:00:00.000Z');
  assert.equal(s.nextAt({ ...base, date: '2026-12-18', days: [0,1,2,3,4,5,6] }, after), '2026-12-18T14:00:00.000Z');
  assert.equal(s.nextAt({ ...base, date: '2026-12-19' }, after), '2026-12-21T14:00:00.000Z');
  assert.equal(s.nextAt({ ...base, days: [4] }, after), '2026-12-17T14:00:00.000Z');
});
test('2. DST gap advances and repeated hour fires only at its first instant', () => {
  assert.equal(s.nextAt({ ...base, date: '2026-03-08', time: '02:30', days: null }, Date.parse('2026-03-08T00:00Z')), '2026-03-08T07:00:00.000Z');
  const repeat = { ...base, date: '2026-11-01', time: '01:30', days: [0] };
  assert.equal(s.nextAt(repeat, Date.parse('2026-11-01T00:00Z')), '2026-11-01T05:30:00.000Z');
  assert.equal(s.nextAt(repeat, Date.parse('2026-11-01T05:30Z')), '2026-11-08T06:30:00.000Z');
});
test('3. another zone and unknown zone', async () => {
  const { hub } = fixture();
  assert.equal((await s.create(hub, 'lead', { ...base, zone: 'Asia/Tokyo', time: '23:00' })).schedule.next_at, '2026-12-15T14:00:00.000Z');
  await assert.rejects(s.create(hub, 'lead', { ...base, zone: 'Not/AZone' }), err(400));
});
test('4. overdue wording and identical time edits preserve the due instant', async () => {
  const { hub, setNow } = fixture();
  let row = (await s.create(hub, 'lead', base)).schedule; const due = row.next_at;
  setNow('2026-12-16T15:00:00Z');
  row = (await s.change(hub, 'lead', row.schedule_id, { revision: row.revision, title: 'Updated' })).schedule; assert.equal(row.next_at, due);
  row = (await s.change(hub, 'lead', row.schedule_id, { revision: row.revision, days: base.days, date: base.date, time: base.time, zone: base.zone })).schedule; assert.equal(row.next_at, due);
  row = (await s.change(hub, 'lead', row.schedule_id, { revision: row.revision, time: '11:00' })).schedule; assert.equal(row.next_at, '2026-12-16T16:00:00.000Z');
});
test('5. one-off past is rejected at create and time change', async () => {
  const { hub } = fixture(); await assert.rejects(s.create(hub, 'lead', { ...base, days: null, date: '2026-12-14' }), err(400));
  const row = (await s.create(hub, 'lead', base)).schedule;
  await assert.rejects(s.change(hub, 'lead', row.schedule_id, { revision: row.revision, days: null, date: '2026-12-14' }), err(400));
});
test('6. repeat to once uses next local date and repeat date edits persist', async () => {
  const { hub } = fixture(); let row = (await s.create(hub, 'lead', { ...base, days: [4] })).schedule;
  row = (await s.change(hub, 'lead', row.schedule_id, { revision: row.revision, days: null })).schedule; assert.equal(row.date, '2026-12-17');
  row = (await s.change(hub, 'lead', row.schedule_id, { revision: row.revision, days: [4], date: '2026-12-24' })).schedule; assert.equal(row.date, '2026-12-24');
});
test('7. stale revision returns current row and saves nothing', async () => {
  const { hub, records } = fixture(); let row = (await s.create(hub, 'lead', base)).schedule;
  const old = row.revision; row = (await s.change(hub, 'lead', row.schedule_id, { revision: old, title: 'New' })).schedule;
  const before = structuredClone(records.lead);
  await assert.rejects(s.change(hub, 'lead', row.schedule_id, { revision: old, title: 'Stale' }), e => e.status === 409 && e.schedule.title === 'New'); assert.deepEqual(records.lead, before);
});
test('8. input validation and active schedule cap', async () => {
  const { hub, records } = fixture();
  for (const patch of [{ extra: 1 }, { title: '' }, { title: 'x'.repeat(81) }, { title: 'x\ny' }, { instruction: 'x'.repeat(2001) }, { threads: Array(6).fill(target('a')) }, { threads: [target('a'), target('a')] }, { threads: [{ thread_id: 'a', target_finish: 'bad' }] }, { instruction: '-----BEGIN PRIVATE KEY-----\nabc' }]) await assert.rejects(s.create(hub, 'lead', { ...base, ...patch }), err(400));
  records.a.archived = true; await assert.rejects(s.create(hub, 'lead', { ...base, threads: [target('a')] }), err(400)); records.a.archived = false;
  records.a.assistant = true; await assert.rejects(s.create(hub, 'lead', { ...base, threads: [target('a')] }), err(400)); records.a.assistant = false;
  records.a.project = '/other'; await assert.rejects(s.create(hub, 'lead', { ...base, threads: [target('a')] }), err(400));
  for (let i = 0; i < 20; i++) await s.create(hub, 'lead', base);
  await assert.rejects(s.create(hub, 'lead', base), err(400));
});
test('9. stale saves preserve cancelled, new and run records and private projections omit them', () => {
  const stale = { id: 'lead', project_lead: true, _project_schedules: { cancelled: { status: 'active' } } };
  const current = { id: 'lead', project_lead: true, _project_schedules: { cancelled: { status: 'cancelled' }, new: { status: 'active' } }, _project_schedule_runs: { run: { state: 'running' } } };
  follow.deriveSourceFacts(current, stale, Date.parse('2026-12-15'));
  assert.deepEqual(stale._project_schedules, current._project_schedules);
  assert.deepEqual(stale._project_schedule_runs, current._project_schedule_runs);
  for (const key of ['_project_schedules', '_project_schedule_runs', '_project_stopped_threads']) { assert.ok(follow.PRIVATE_KEYS.includes(key)); assert.ok(publication.PRIVATE_KEYS.includes(key)); }
});
test('10. stop marks survive edits and resume or clear', async () => {
  const { hub, records } = fixture(); let row = (await s.create(hub, 'lead', { ...base, threads: [target('a')] })).schedule;
  assert.equal(s.markStoppedInPlace(records.lead, 'a', '2026-12-15T12:00:00Z'), true);
  row = (await s.change(hub, 'lead', row.schedule_id, { revision: row.revision, threads: [target('a'), target('b')] })).schedule; assert.ok(row.threads[0].stopped_at);
  row = (await s.change(hub, 'lead', row.schedule_id, { revision: row.revision, resume: ['a'] })).schedule; assert.equal(row.threads[0].stopped_at, null);
  s.markStoppedInPlace(records.lead, 'a', 'now'); assert.equal(s.clearStoppedInPlace(records.lead, 'a'), true); assert.equal(s.stoppedAt(records.lead, 'a'), null); assert.equal(s.clearStoppedInPlace(records.lead, 'a'), false);
});
test('15. cancel requires all handoffs and stops only its own in one save', async () => {
  const { hub, records } = fixture(); const row = (await s.create(hub, 'lead', { ...base, threads: [target('a')] })).schedule;
  records.lead._project_delegations = { a: { delegation_id: 'd1', thread_id: 'a', status: 'active', schedule_id: row.schedule_id }, b: { delegation_id: 'd2', thread_id: 'b', status: 'active', schedule_id: 'other' } };
  records.lead._project_schedule_runs = { r: { run_id: 'r', schedule_id: row.schedule_id, state: 'running', cancelled_at: null } };
  const before = structuredClone(records.lead); await assert.rejects(s.cancel(hub, 'lead', row.schedule_id), e => e.status === 409 && e.handoffs[0].delegation_id === 'd1'); assert.deepEqual(records.lead, before);
  let saves = 0; const save = hub.save; hub.save = async d => { saves++; await save(d); };
  assert.equal((await s.cancel(hub, 'lead', row.schedule_id, { handoffs: ['d1'] })).stopped_handoffs.length, 1); assert.equal(saves, 1);
  assert.equal(records.lead._project_schedule_runs.r.cancelled_at, '2026-12-15T12:00:00.000Z');
  assert.equal(records.lead._project_delegations.a.end_reason, 'schedule_cancelled'); assert.equal(records.lead._project_delegations.b.status, 'active'); assert.equal(s.stoppedAt(records.lead, 'a'), null);
  assert.equal((await s.cancel(hub, 'lead', row.schedule_id)).already_cancelled, true);
});
test('13. pruning keeps the last hundred settled runs and unsettled runs', () => {
  const dest = { _project_schedules: { old: { status: 'finished', updated_at: '2026-01-01' }, active: { status: 'active', updated_at: '2026-01-01' } }, _project_schedule_runs: {} };
  for (let i = 0; i < 102; i++) dest._project_schedule_runs[i] = { run_id: String(i), state: 'settled', settled_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() };
  dest._project_schedule_runs.live = { run_id: 'live', state: 'running' }; s.pruneInPlace(dest, Date.parse('2026-12-15'));
  assert.equal(Object.keys(dest._project_schedule_runs).length, 101); assert.ok(dest._project_schedule_runs.live); assert.equal(dest._project_schedules.old, undefined); assert.ok(dest._project_schedules.active);
});
test('14. work bucket tracks active next times, unsettled runs and ended schedules', () => {
  const dest = { project_lead: true, _project_schedules: { x: { status: 'active', next_at: '2026-12-15' } } };
  assert.ok(WORK_PREDICATES.project_schedule(dest)); dest._project_schedules.x.next_at = null; assert.equal(WORK_PREDICATES.project_schedule(dest), false);
  dest._project_schedule_runs = { r: { state: 'sending' } }; assert.ok(WORK_PREDICATES.project_schedule(dest)); dest._project_schedule_runs.r.state = 'settled'; assert.equal(WORK_PREDICATES.project_schedule(dest), false);
  dest._project_schedules.x.status = 'finished'; assert.ok(WORK_PREDICATES.project_schedule(dest), 'an ended schedule still has to be removed');
});
test('R9 2. a run line keeps its own time zone when the schedule changes zone or is removed', async () => {
  const { hub, records, setNow } = fixture();
  let row = (await s.create(hub, 'lead', { ...base, days: null, date: '2026-12-16', time: '09:00', zone: 'Asia/Kathmandu' })).schedule;
  const at = Date.parse('2026-12-16T03:15:00Z'), iso = new Date(at).toISOString();
  const run = s.reserveInPlace(records.lead, { submitId: 'submit', session: 'lead', nowMs: at });
  s.acceptedInPlace(records.lead, run.run_id, iso);
  const line = () => s.runLines(records.lead, at)[0].detail;
  assert.equal(line(), 'Today at 9:00 AM');
  setNow(iso);
  row = (await s.change(hub, 'lead', row.schedule_id, { revision: row.revision, zone: 'Pacific/Marquesas', date: '2026-12-17' })).schedule;
  assert.equal(line(), 'Today at 9:00 AM');
  await s.cancel(hub, 'lead', row.schedule_id); s.settleInPlace(records.lead, run.run_id, 'finished', iso);
  assert.equal(s.pruneInPlace(records.lead, at + 31 * 86400000), true); assert.equal(s.getSchedule(records.lead, row.schedule_id), null);
  assert.equal(line(), 'Today at 9:00 AM, cancelled');
});
test('R9 3. create and change refuse the same bad thread rows', async () => {
  const { hub, records } = fixture();
  const row = (await s.create(hub, 'lead', { ...base, threads: [target('a')] })).schedule, before = structuredClone(records.lead);
  for (const bad of [null, 'a', { ...target('a'), stopped_at: null }, { ...target('a'), title: 'A' }, { target_finish: 'pr_built' }]) {
    await assert.rejects(s.create(hub, 'lead', { ...base, threads: [bad] }), err(400));
    await assert.rejects(s.change(hub, 'lead', row.schedule_id, { revision: row.revision, threads: [bad] }), err(400));
  }
  assert.deepEqual(records.lead, before);
});
test('15. an unopened saved idea can be named', async () => {
  const { hub, records } = fixture(); records.a.sessions = []; records.a.stub = true;
  assert.equal((await s.create(hub, 'lead', { ...base, threads: [target('a')] })).schedule.threads[0].thread_id, 'a');
});


test('F1-F6: edits preserve archived rows, report changed agreements, normalize days and read snapshots', async () => {
  const { hub, records, setNow } = fixture();
  await assert.rejects(s.create(hub, 'lead', { ...base, instruction: '  ' }), err(400));
  let row = (await s.create(hub, 'lead', { ...base, days: [5, 1], threads: [target('a')] })).schedule;
  assert.deepEqual(row.days, [1, 5]);
  records.lead._project_delegations = { d: { delegation_id: 'd', thread_id: 'a', status: 'active', schedule_id: row.schedule_id, ...row.threads[0] } };
  records.a.archived = true;
  setNow('2026-12-22T15:00:00Z');
  const due = row.next_at;
  let result = await s.change(hub, 'lead', row.schedule_id, { revision: row.revision, instruction: 'New wording', days: [5, 1] });
  assert.equal(result.schedule.next_at, due); assert.deepEqual(result.handoffs, []);
  assert.equal(result.schedule.threads[0].title, 'A');
  row = result.schedule;
  result = await s.change(hub, 'lead', row.schedule_id, { revision: row.revision, threads: [] });
  assert.deepEqual(result.handoffs.map(x => x.delegation_id), ['d']);
  assert.equal(s.localLabel('2026-12-16T14:00:00Z', 'America/New_York'), 'Wed, Dec 16, 9:00 AM');
});

test('run message gives the active agreement terms and says when Collin stopped a thread', () => {
  const { formatScheduleText } = require('../app/project-follow-delivery.js');
  const run = { submit_id: 'submit', schedule_id: 'sched', title: 'Title', due_at: '2026-12-15T12:00:00Z', instruction: 'Instruction', threads: [
    { thread_id: 'a', target_finish: 'pr_built', boundary_note: 'schedule boundary' },
    { thread_id: 'b', target_finish: 'pr_built', boundary_note: 'old boundary' },
  ] };
  const dest = { _project_stopped_threads: { b: 'now' }, _project_schedules: { sched: { threads: [{ thread_id: 'a' }, { thread_id: 'b' }] } }, _project_delegations: { a: { delegation_id: 'd', thread_id: 'a', status: 'active', target_finish: 'plan_ready', target_finish_label: 'Plan ready', boundary_note: 'chat boundary' } } };
  const text = formatScheduleText(run, dest);
  assert.match(text, /Thread a: finish Plan ready; boundary chat boundary; existing handoff d/);
  assert.match(text, /Thread b: stopped; needs Collin's agreement again/);
  assert.doesNotMatch(text, /schedule boundary|old boundary/);
});
