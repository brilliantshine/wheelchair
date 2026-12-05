'use strict';

require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const { resolvable } = require('../app/card');

const url = 'https://github.com/owner/repo/pull/1';
const done = (pr_url = url) => ({ kind: 'done', pr_url });
const record = (id, cards = [done()]) => ({ id, project: '/tmp/project', machine: 'hub', sessions: [], cards, pinned: {}, queues: {}, asides: [], archived: false });

async function fixture(script) {
  const dir = await makeTemp('merged-');
  const bin = path.join(dir, 'bin');
  await fs.mkdir(bin);
  const log = path.join(dir, 'calls');
  const gate = path.join(dir, 'gate');
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\nprintf '%s\\n' "$3" >> '${log}'\n${script}\n` , { mode: 0o755 });
  const old = process.env.PATH;
  process.env.PATH = `${bin}:${old}`;
  const hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: '' });
  await hub.state.init();
  return { hub, dir, log, gate, restore: () => { process.env.PATH = old; } };
}
async function calls(f) { return (await fs.readFile(f.log, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean); }
async function waitForCall(f) {
  for (let i = 0; i < 200; i++) {
    if ((await calls(f)).length) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('gh did not start');
}
const slow = (gate) => `while [ ! -f '${gate}' ]; do sleep 0.02; done\nprintf '{"state":"MERGED"}'`;

// Each test restores PATH; tests within this file run serially.
test('MERGED posts exactly one card and marker; a second poll posts nothing', async () => {
  const f = await fixture('printf \'{"state":"MERGED"}\'');
  try {
    await f.hub.save(record('one'));
    await f.hub.pollMerged();
    let t = await f.hub.thread('one');
    assert.equal(t.merge_noticed_url, url);
    assert.ok(!Number.isNaN(Date.parse(t.merge_noticed_at)));
    assert.deepEqual(t.cards.filter((c) => c.kind === 'merged').map((c) => [c.title, c.pr_url, c.system]), [['Pull request merged', url, true]]);
    await f.hub.pollMerged();
    t = await f.hub.thread('one');
    assert.equal(t.cards.filter((c) => c.kind === 'merged').length, 1);
    assert.equal((await calls(f)).length, 1);
  } finally { f.restore(); }
});

test('overlapping sweeps return immediately and call gh once per thread', async () => {
  const f = await fixture('');
  try {
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), `#!/bin/sh\nprintf '%s\\n' "$3" >> '${f.log}'\n${slow(f.gate)}\n`, { mode: 0o755 });
    await f.hub.save(record('one'));
    const first = f.hub.pollMerged();
    await waitForCall(f);
    await f.hub.pollMerged();
    assert.equal((await calls(f)).length, 1);
    await fs.writeFile(f.gate, '');
    await first;
  } finally { await fs.writeFile(f.gate, ''); f.restore(); }
});

test('archiving during gh leaves no merged card', async () => {
  const f = await fixture('');
  try {
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), `#!/bin/sh\nprintf '%s\\n' "$3" >> '${f.log}'\n${slow(f.gate)}\n`, { mode: 0o755 });
    await f.hub.save(record('one'));
    const poll = f.hub.pollMerged();
    await waitForCall(f);
    f.hub.call = async () => ({ kept: [], uploads_removed: true });
    await f.hub.archive('one');
    await fs.writeFile(f.gate, '');
    await poll;
    assert.equal((await f.hub.thread('one')).cards.filter((c) => c.kind === 'merged').length, 0);
  } finally { await fs.writeFile(f.gate, ''); f.restore(); }
});

test('init resolves while gh is still running', async () => {
  const f = await fixture('');
  try {
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), `#!/bin/sh\nprintf '%s\\n' "$3" >> '${f.log}'\n${slow(f.gate)}\n`, { mode: 0o755 });
    await f.hub.save(record('one'));
    await f.hub.init();
    await waitForCall(f);
    assert.ok(f.hub.mergePolling);
    const poll = f.hub.mergePolling;
    await fs.writeFile(f.gate, '');
    await poll;
  } finally { await fs.writeFile(f.gate, ''); f.restore(); }
});

test('OPEN, CLOSED and failing gh leave threads unchanged and do not throw', async () => {
  const f = await fixture('case "$3" in */1) printf \'{"state":"OPEN"}\';; */2) printf \'{"state":"CLOSED"}\';; *) exit 1;; esac');
  try {
    for (let n = 1; n <= 3; n++) await f.hub.save(record(`t${n}`, [done(`https://github.com/owner/repo/pull/${n}`)]));
    await f.hub.pollMerged();
    assert.equal((await calls(f)).length, 3);
    for (let n = 1; n <= 3; n++) assert.equal((await f.hub.thread(`t${n}`)).cards.length, 1);
  } finally { f.restore(); }
});

test('archived and invalid URLs are not checked; newest unreplaced done URL wins', async () => {
  const f = await fixture('printf \'{"state":"MERGED"}\'');
  try {
    const archived = record('archived'); archived.archived = true;
    await f.hub.save(archived);
    await f.hub.save(record('invalid', [done('https://example.com/pull/2')]));
    const newest = 'https://github.com/owner/repo/pull/3';
    await f.hub.save(record('newest', [done(url), done(newest), { ...done('https://github.com/owner/repo/pull/4'), replaced: true }, { ...done('https://github.com/owner/repo/pull/5'), retracted_at: '2026-01-01' }]));
    await f.hub.pollMerged();
    assert.deepEqual(await calls(f), [newest]);
    assert.equal((await f.hub.thread('newest')).merge_noticed_url, newest);
  } finally { f.restore(); }
});

test('merged needs attention until keep resolves without a live lead', async () => {
  const f = await fixture('printf \'{"state":"MERGED"}\'');
  try {
    await f.hub.save(record('one'));
    await f.hub.pollMerged();
    const card = (await f.hub.thread('one')).cards.find((c) => c.kind === 'merged');
    assert.equal((await f.hub.features()).needs.length, 0);
    await assert.rejects(f.hub.press('one', card.id, { action: 'other' }), { status: 400, message: 'a merged card takes keep' });
    assert.deepEqual(await f.hub.press('one', card.id, { action: 'keep' }), { queued: false });
    const t = await f.hub.thread('one');
    assert.equal(t.cards.find((c) => c.id === card.id).resolved_note, 'Kept');
    assert.equal((await f.hub.features()).needs.length, 0);
    await assert.rejects(f.hub.press('one', card.id, { action: 'keep' }), { status: 422, message: 'card is already answered' });
    assert.equal(resolvable(t, card.id).ok, false);
  } finally { f.restore(); }
});

test('successful archive resolves merged cards; failed archive leaves them open', async () => {
  const f = await fixture('printf \'{"state":"MERGED"}\'');
  try {
    await f.hub.save(record('success')); await f.hub.save(record('failure'));
    await f.hub.pollMerged();
    f.hub.call = async (_machine, _route, _method, body) => body.thread_id === 'success' ? { kept: [], uploads_removed: true } : { kept: [{ reason: 'rebase in progress', worktree: '/tmp/work' }] };
    await f.hub.archive('success'); await f.hub.archive('failure');
    const success = await f.hub.thread('success'); const failure = await f.hub.thread('failure');
    assert.equal(success.cards.find((c) => c.kind === 'merged').resolved_note, 'Archived');
    assert.equal(failure.archived, false);
    assert.equal(failure.cards.find((c) => c.kind === 'merged').answered, false);
  } finally { f.restore(); }
});

test('card.js refuses merged from a session', async () => {
  const dir = await makeTemp('merged-card-');
  const file = path.join(dir, 'card.json');
  await fs.writeFile(file, JSON.stringify({ kind: 'merged', title: 'Pull request merged', pr_url: url }));
  const result = spawnSync(process.execPath, [path.join(__dirname, '../app/card.js'), 'merged', file], { encoding: 'utf8', env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: 'test' } });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /unknown card kind/);
});

test('trigger queues one follow-up and close waits for both sweeps', async () => {
  const f = await fixture('');
  const threads = require('../app/threads'); const original = threads.pollMerged;
  let releases = [], count = 0, active = 0, maxActive = 0;
  threads.pollMerged = async () => { count++; active++; maxActive = Math.max(maxActive, active); await new Promise(resolve => releases.push(resolve)); active--; };
  try {
    const first = f.hub.pollMerged();
    const second = f.hub.triggerMergePoll(); assert.equal(f.hub.triggerMergePoll(), second);
    let closed = false; const closing = f.hub.close().then(() => { closed = true; });
    releases.shift()();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(count, 2); assert.equal(maxActive, 1); assert.equal(closed, false);
    releases.shift()(); await Promise.all([first, second, closing]);
    assert.equal(closed, true); assert.equal(count, 2);
  } finally { threads.pollMerged = original; for (const release of releases) release(); f.restore(); }
});

test('archive reads local and remote plan status before removing worktrees', async () => {
  const f = await fixture('');
  try {
    const worktree = path.join(f.dir, 'work');
    await fs.mkdir(path.join(worktree, 'docs/plans/feature'), { recursive: true });
    await fs.writeFile(path.join(worktree, 'docs/plans/feature/PLAN.md'), 'status: verifying\n');
    const local = { ...record('local'), slug: 'feature', worktree, last_status: 'planning' };
    const remote = { ...record('remote'), machine: 'other', slug: 'feature', last_status: 'planning' };
    await f.hub.save(local); await f.hub.save(remote);
    f.hub.client.call = async (_machine, route) => { assert.equal(route, '/v1/plan-files'); return { content: 'status: implementing\n' }; };
    f.hub.call = async (_machine, route, _method, body) => {
      assert.equal(route, '/v1/archive');
      assert.equal((await f.hub.thread(body.thread_id)).last_status, body.thread_id === 'local' ? 'verifying' : 'implementing');
      return { kept: [], uploads_removed: true };
    };
    await f.hub.archive('local'); await f.hub.archive('remote');
  } finally { f.restore(); }
});

test('same URL and head replacement discards an in-flight completion result', async () => {
  const head = 'a'.repeat(40), f = await fixture('');
  try {
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), `#!/bin/sh\nprintf '%s\\n' "$3" >> '${f.log}'\nwhile [ ! -f '${f.gate}' ]; do sleep 0.02; done\nprintf '{"state":"MERGED","headRefOid":"${head}"}'\n`, { mode: 0o755 });
    await require('../app/settings').update(f.hub, s => { s.assistant = 'on'; });
    await f.hub.save(record('one', [{ ...done(), id: 'old', head }]));
    const poll = f.hub.pollMerged(); await waitForCall(f);
    await f.hub.withThread('one', async () => {
      const t = await f.hub.thread('one');
      const previous = require('../app/completion-merges').canonical(t);
      t._completion_pending = [previous]; t.cards.push({ ...done(), id: 'new', head }); await f.hub.save(t);
    });
    await fs.writeFile(f.gate, ''); await poll;
    const t = await f.hub.thread('one');
    assert.equal(t.merge_noticed_url, undefined); assert.equal(t.cards.filter(c => c.kind === 'merged').length, 0);
    assert.equal(t._completion_evidence['done:old'].merged, true);
    assert.equal(t._completion_evidence['done:new'], undefined);
    assert.deepEqual(t._assistant_notices.filter(n => n.text.includes('merged')).map(n => n.text), ['Pull request merged for earlier work (owner/repo#1) · Done now']);
  } finally { await fs.writeFile(f.gate, ''); f.restore(); }
});

test('missing observed head retries before recording a completion card', async () => {
  const head = 'a'.repeat(40), f = await fixture('printf \'{"state":"MERGED"}\'');
  try {
    await f.hub.save(record('one', [{ ...done(), id: 'one', head }]));
    await f.hub.pollMerged(); let t = await f.hub.thread('one');
    assert.equal(t.merge_noticed_url, url); assert.equal(t.cards.some(c => c.kind === 'merged'), false);
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), `#!/bin/sh\nprintf '{"state":"MERGED","headRefOid":"${head}"}'\n`, { mode: 0o755 });
    await f.hub.pollMerged(); t = await f.hub.thread('one');
    assert.equal(t.cards.filter(c => c.kind === 'merged').length, 1);
  } finally { f.restore(); }
});

test('saved all-merged gate proof handles raw marker and package callback while GitHub is unavailable', async () => {
  const head = 'a'.repeat(40), f = await fixture('exit 1');
  const packages = require('../app/packages'), original = packages.memberEvent;
  let callbacks = 0; packages.memberEvent = async () => { callbacks++; };
  try {
    const t = record('one', [{ ...done(), id: 'one', head }]);
    const completion = require('../app/completion-merges'), snap = completion.canonical(t);
    completion.record(t, snap, [{ pr_url: url, state: 'MERGED', head }]);
    await f.hub.save(t); await f.hub.pollMerged(); await f.hub.pollMerged();
    const saved = await f.hub.thread('one');
    assert.equal(saved.merge_noticed_url, url); assert.equal(callbacks, 1);
    assert.equal(saved.cards.filter(c => c.kind === 'merged').length, 1);
    assert.equal(saved._completion_sweeps[snap.identity].merged, true);
  } finally { packages.memberEvent = original; f.restore(); }
});

test('unavailable headless poll preserves historical merged attribution', async () => {
  const f = await fixture('exit 1');
  try {
    const t = record('one', [{ ...done(), id: 'one' }, { kind: 'merged', pr_url: url }]);
    await f.hub.save(t); await f.hub.pollMerged();
    const saved = await f.hub.thread('one');
    assert.equal(require('../app/completion-merges').isMerged(saved), true);
    assert.equal(saved._completion_evidence, undefined);
  } finally { f.restore(); }
});

test('malformed sibling response preserves earlier pending merged observation', async () => {
  const head = 'a'.repeat(40), other = 'https://github.com/owner/repo/pull/2';
  const f = await fixture(`case "$3" in */1) printf '{"state":"MERGED","headRefOid":"${head}"}';; *) printf 'null';; esac`);
  try {
    const completion = require('../app/completion-merges');
    const t = record('one', [{ ...done(), id: 'old', head }]);
    t._completion_pending = [completion.canonical(t)]; t.cards.push({ ...done(other), id: 'new', head });
    await f.hub.save(t); await f.hub.pollMerged();
    const saved = await f.hub.thread('one');
    assert.equal(saved._completion_evidence['done:old'].merged, true);
    assert.equal(saved._completion_pending.length, 0);
    assert.equal(saved._completion_evidence['done:new'], undefined);
  } finally { f.restore(); }
});


test('legacy watcher fallbacks keep their source effects separate', async () => {
  const head = 'a'.repeat(40), f = await fixture(`printf '{"state":"MERGED","headRefOid":"${head}"}'`);
  try {
    await require('../app/settings').update(f.hub, s => { s.assistant = 'on'; });
    const legacy = record('legacy', []); legacy.imported = { at: '2026-01-01T00:00:00Z', pr_url: url };
    await f.hub.save(legacy);
    const newer = record('newer', [
      { ...done(), id: 'old', head, created_at: '2026-01-02T00:00:00Z' },
      { ...done('bad-url'), id: 'bad', head, created_at: '2026-01-03T00:00:00Z' },
      { kind: 'needs', id: 'need', auto_merge: true, auto_merge_head: head },
      { kind: 'progress', id: 'progress', stage: 'build', created_at: '2026-01-04T00:00:00Z' },
    ]);
    newer.pinned.progress = newer.cards[3]; await f.hub.save(newer);
    await f.hub.pollMerged(); await f.hub.pollMerged();
    const a = await f.hub.thread('legacy'), b = await f.hub.thread('newer');
    assert.equal(a.cards.filter(c => c.kind === 'merged').length, 1);
    assert.equal(a.merge_noticed_url, url);
    assert.equal(b.cards.filter(c => c.kind === 'merged').length, 1);
    assert.equal(b.cards.find(c => c.kind === 'merged').completion_identity, 'done:old');
    assert.equal(b.merge_noticed_url, url); assert.equal(b.cards.find(c => c.id === 'need').answered, undefined);
    assert.equal(b.pinned.progress.id, 'progress'); assert.equal(b._completion_evidence?.['done:bad'], undefined);
    assert.deepEqual(b._assistant_notices.filter(n => n.text.includes('merged')), []);
  } finally { f.restore(); }
});

test('Done import resolves only headless needs after its boundary and announces the merge', async () => {
  const f = await fixture(`printf '{"state":"MERGED"}'`);
  try {
    await require('../app/settings').update(f.hub, s => { s.assistant = 'on'; });
    const t = record('import', [
      { kind: 'needs', id: 'before', auto_merge: true, created_at: '2026-01-01T00:00:00Z' },
      { kind: 'needs', id: 'after', auto_merge: true, created_at: '2026-01-03T00:00:00Z' },
    ]); t.imported = { stage: 'done', at: '2026-01-02T00:00:00Z', pr_url: url };
    await f.hub.save(t); await f.hub.pollMerged();
    const saved = await f.hub.thread('import');
    assert.equal(saved.cards.find(c => c.id === 'before').answered, undefined);
    assert.equal(saved.cards.find(c => c.id === 'after').answered, true);
    assert.deepEqual(saved._assistant_notices.map(n => n.text), ['Pull request merged']);
  } finally { f.restore(); }
});

test('matching sweep retains newer progress and resolves only its head need', async () => {
  const head = 'a'.repeat(40), f = await fixture(`printf '{"state":"MERGED","headRefOid":"${head}"}'`);
  try {
    await require('../app/settings').update(f.hub, s => { s.assistant = 'on'; });
    const t = record('progress', [
      { ...done(), id: 'done', head, created_at: '2026-01-01T00:00:00Z' },
      { kind: 'needs', id: 'match', auto_merge: true, auto_merge_head: head },
      { kind: 'needs', id: 'other', auto_merge: true, auto_merge_head: 'b'.repeat(40) },
      { kind: 'progress', id: 'progress', stage: 'verify', phase: 'clean', created_at: '2026-01-02T00:00:00Z' },
      { kind: 'post_verify', state: 'running', created_at: '2026-01-03T00:00:00Z' },
    ]); t.pinned.progress = t.cards[3]; await f.hub.save(t); await f.hub.pollMerged();
    const saved = await f.hub.thread('progress');
    assert.equal(saved.pinned.progress.id, 'progress');
    assert.equal(saved.cards.find(c => c.id === 'match').answered, true);
    assert.equal(saved.cards.find(c => c.id === 'other').answered, undefined);
    assert.equal(require('../app/status').resolveThreadStatus(saved).key, 'verifying');
    assert.deepEqual(saved._assistant_notices.map(n => n.text), ['Pull request merged for earlier work (owner/repo#1) · Verifying now']);
  } finally { f.restore(); }
});


test('saved gate proof updates multi-repo display and preserves a single member on the merged card', async () => {
  const head = 'a'.repeat(40), f = await fixture('exit 1');
  try {
    const prs = [{ repo: 'one', pr_url: url, head }];
    const t = record('multi', [{ kind: 'done', id: 'done', prs }]);
    t.multi_repo = { primary: 'one', repos: [{ alias: 'one', path: '/one' }, { alias: 'two', path: '/two' }] };
    const completion = require('../app/completion-merges'), snap = completion.canonical(t);
    completion.record(t, snap, [{ pr_url: url, state: 'MERGED', head }]);
    await f.hub.save(t); await f.hub.pollMerged();
    const saved = await f.hub.thread('multi');
    assert.deepEqual(saved.pr_states, { [url]: 'MERGED' });
    assert.deepEqual(saved.cards.find(c => c.kind === 'merged').prs, prs);
  } finally { f.restore(); }
});


test('stage-less import remains a fallback behind a malformed Done', async () => {
  const f = await fixture(`printf '{"state":"MERGED"}'`);
  try {
    const t = record('legacy-import', [{ kind: 'done', pr_url: '', at: '2026-01-03T00:00:00Z' }]);
    t.imported = { at: '2026-01-01T00:00:00Z', pr_url: url };
    await f.hub.save(t); await f.hub.pollMerged(); await f.hub.pollMerged();
    const saved = await f.hub.thread(t.id);
    assert.equal(saved.merge_noticed_url, url);
    assert.equal(saved.cards.filter(c => c.kind === 'merged').length, 1);
    assert.equal(saved._completion_evidence, undefined);
  } finally { f.restore(); }
});

test('historical system merged primary suppresses raw callback despite a newer marker', async () => {
  const f = await fixture(`printf '{"state":"MERGED"}'`);
  const packages = require('../app/packages'); const original = packages.memberEvent; let callbacks = 0;
  packages.memberEvent = async () => { callbacks++; };
  try {
    const t = record('historical-callback', [{ kind: 'merged', system: true, pr_url: url, at: '2026-01-01T00:00:00Z' }, { ...done(url), at: '2026-01-02T00:00:00Z' }]);
    t.merge_noticed_url = 'https://github.com/owner/repo/pull/2';
    await f.hub.save(t); await f.hub.pollMerged();
    const saved = await f.hub.thread(t.id);
    assert.equal(callbacks, 0);
    assert.equal(saved.merge_noticed_url, url);
    assert.equal(saved.cards.filter(c => c.kind === 'merged').length, 2);
  } finally { packages.memberEvent = original; f.restore(); }
});
