'use strict';

const { makeTemp } = require('../../test-support/run-dir');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const { validate } = require('../app/card.js');
const { Hub } = require('../app/hub.js');
const { api, card, close, event, machinePost, setup, thread } = require('./helpers/app.js');
const { startMachine } = require('./helpers/app-machine.js');
const { ROOT, startServer } = require('./helpers/server.js');
const { waitForSubmitted, withContext, createThread } = require('./helpers/app-hub.js');

test('creates an unstarted stub and opens it after a role turn ends', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    const lead = parent.sessions[0];
    const result = await card(context, parent.id, lead.name, {
      kind: 'stub',
      title: 'Follow-up work',
      summary: 'Start with this context.',
      depends_on_parent: false,
    });
    const stubId = result.body.thread_id;
    const before = (await api(context, '/threads')).body.threads.find((item) => item.id === stubId);
    assert.equal(before.lead_name, undefined);
    const opened = await api(context, `/threads/${stubId}/open`, { method: 'POST', body: {} });
    assert.ok(opened.body.lead_name);
    const stubLead = opened.body.sessions[0];
    assert.equal(context.machine.sessions.get(stubLead.name).submits, undefined);
    await event(context, stubId, stubLead.name, 'turn-ended');
    await waitForSubmitted(context, stubLead.name);
    assert.deepEqual(context.machine.sessions.get(stubLead.name).submits, [
      '[wc:context stub] Start with this context.',
    ]);
  });
});

test('stub lead follows lead order instead of inheriting its parent provider', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    assert.equal(parent.provider, 'gpt');
    const result = await card(context, parent.id, parent.sessions[0].name, {
      kind: 'stub', title: 'Follow-up', summary: 'Continue separately.', depends_on_parent: false,
    });
    const hub = new Hub({ stateDir: context.state });
    const stub = await hub.thread(result.body.thread_id);
    assert.equal(stub.provider, undefined);
    assert.equal(stub.sessions.length, 0);
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['claude', 'any'] } });
    const opened = await api(context, `/threads/${stub.id}/open`, { method: 'POST', body: {} });
    assert.equal(opened.body.provider, 'claude');
    assert.equal(opened.body.cli, 'claude');
    assert.equal(opened.body.sessions[0].provider, 'claude');
  });
});

test('waits for a dependent stub until the parent merges', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    const result = await card(context, parent.id, parent.sessions[0].name, {
      kind: 'stub',
      title: 'Dependent work',
      summary: 'Wait for the parent.',
      depends_on_parent: true,
    });
    const opened = await api(context, `/threads/${result.body.thread_id}/open`, {
      method: 'POST',
      body: {},
    });
    assert.equal(opened.body.waiting, true);
    assert.equal(opened.body.thread.sessions.length, 0);
  });
});

test('opens a waiting stub after the 10-minute check finds its parent merged', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    const parentFile = path.join(context.state, 'threads', `${parent.id}.json`);
    const parentState = JSON.parse(await fs.readFile(parentFile, 'utf8'));
    parentState.branch = `wc/${parent.id}`;
    await fs.writeFile(parentFile, `${JSON.stringify(parentState)}\n`);
    const result = await card(context, parent.id, parent.sessions[0].name, {
      kind: 'stub',
      title: 'Waiting work',
      summary: 'Wait until merged.',
      depends_on_parent: true,
    });
    // Not opened: a dependent stub left alone is watched all the same.
    const bin = await makeTemp('wc-gh-');
    const gh = path.join(bin, 'gh');
    // Like the real gh, -C is refused.
    await fs.writeFile(gh, '#!/bin/sh\n[ "$1" = "-C" ] && { echo "unknown shorthand flag: C" >&2; exit 1; }\nprintf \'[{"number":1}]\'\n');
    await fs.chmod(gh, 0o755);
    // gh runs inside the project's clone, so the stub's project must exist.
    const stubFile = path.join(context.state, 'threads', `${result.body.thread_id}.json`);
    const stubState = JSON.parse(await fs.readFile(stubFile, 'utf8'));
    stubState.project = bin;
    await fs.writeFile(stubFile, `${JSON.stringify(stubState)}\n`);
    const previousPath = process.env.PATH;
    process.env.PATH = `${bin}:${previousPath}`;
    const hub = new Hub({ stateDir: context.state });
    try {
      await hub.init();
      await hub.pollWaiting();
    } finally {
      await hub.close();
      process.env.PATH = previousPath;
    }
    const stored = JSON.parse(
      await fs.readFile(path.join(context.state, 'threads', `${result.body.thread_id}.json`), 'utf8'),
    );
    assert.equal(stored.ready, true);
    assert.equal(stored.waiting_on_parent, false);
    const opened = await api(context, `/threads/${result.body.thread_id}/open`, {
      method: 'POST', body: {},
    });
    assert.equal(opened.body.sessions.length, 1);
  });
});

test('asks the machine service to archive the thread', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const result = await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    assert.equal(result.status, 200);
    assert.equal(result.body.stopped.length, 1);
    assert.ok(context.machine.calls.some((call) => call.path === '/v1/archive'));
  });
});

async function archivedDocumentContext() {
  const bin = await makeTemp('wc-git-');
  const git = path.join(bin, 'git');
  // The hub's own version check runs `git rev-parse HEAD` too; it gets the real commit.
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  await fs.writeFile(git, `#!/bin/sh\ncase "$*" in *rev-parse*) echo ${head};; *) printf "archived plan\\n";; esac\n`);
  await fs.chmod(git, 0o755);
  const context = await setup({ env: { PATH: `${bin}:${process.env.PATH}` } });
  const made = await thread(context);
  const file = path.join(context.state, 'threads', `${made.id}.json`);
  const stored = JSON.parse(await fs.readFile(file, 'utf8'));
  stored.archived = true;
  stored.branch = `wc/${made.id}`;
  stored.slug = 'example';
  await fs.writeFile(file, `${JSON.stringify(stored)}\n`);
  return { context, made };
}

for (const file of ['MAP.md', 'IDEA.md', 'PLAN.md']) {
  test(`reads archived ${file} with git show from the thread branch`, async () => {
    const { context, made } = await archivedDocumentContext();
    try {
      const result = await api(context, `/threads/${made.id}/doc?file=${file}`);
      assert.equal(result.body.content, 'archived plan\n');
    } finally {
      await close(context);
    }
  });
}

test('refuses archived documents outside MAP, IDEA and PLAN', async () => {
  const { context, made } = await archivedDocumentContext();
  try {
    const result = await api(context, `/threads/${made.id}/doc?file=other.md`);
    assert.equal(result.status, 404);
  } finally {
    await close(context);
  }
});

test('finds a worktree plan slug on thread and chat routes', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const worktree = context.machine.sessions.get(made.sessions[0].name).worktree;
    await fs.mkdir(path.join(worktree, 'docs', 'plans', 'registered-feature'), { recursive: true });
    // A worktree is a git checkout; the thread's plan is the one its branch adds (untracked here).
    require('node:child_process').execFileSync('git', ['init', '-q', worktree]);
    await fs.writeFile(path.join(worktree, 'docs', 'plans', 'registered-feature', 'IDEA.md'), 'idea\n');
    const listed = await api(context, '/threads');
    assert.equal(listed.body.threads.find((item) => item.id === made.id).slug, 'registered-feature');
    const chat = await api(context, `/threads/${made.id}/chat`);
    assert.equal(chat.body.thread.slug, 'registered-feature');
  });
});

test('groups features by the current plan status and lists open needs', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const worktree = context.machine.sessions.get(made.sessions[0].name).worktree;
    const plan = path.join(worktree, 'docs', 'plans', 'example');
    await fs.mkdir(plan, { recursive: true });
    await fs.writeFile(path.join(plan, 'PLAN.md'), 'status: implementing\n');
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    stored.slug = 'example';
    stored.cards.push({ id: 'q1', kind: 'question', question: 'Choose?', answered: false });
    await fs.writeFile(file, `${JSON.stringify(stored)}\n`);
    const result = await api(context, '/features');
    assert.equal(result.body.building[0].id, made.id);
    assert.equal(result.body.needs[0].card_id, 'q1');
  });
});

test('refuses a browser write from the wrong origin', async () => {
  await withContext(async (context) => {
    const response = await fetch(`${context.server.url}/api/threads`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-graph-token': context.server.token,
        origin: 'https://wrong.invalid',
      },
      body: JSON.stringify({ project: '/tmp/project', cli: 'codex' }),
    });
    assert.equal(response.status, 403);
  });
});

test('refuses a machine callback without its secret', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const response = await api(context, '/machine/events', {
      method: 'POST',
      body: { thread_id: made.id, session: made.sessions[0].name, type: 'turn-ended' },
    });
    assert.equal(response.status, 401);
  });
});

test('the chat reads the lead transcript through the machine service', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'claude' });
    context.machine.sessions.get(made.sessions[0].name).transcript = [
      { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'Make it say All done!' } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] } },
    ].map((row) => JSON.stringify(row)).join('\n');
    const result = await api(context, `/threads/${made.id}/chat`);
    assert.deepEqual(result.body.items.map((item) => item.text), ['Make it say All done!', 'Done.']);
  });
});

test('Tool steps: Hide leaves the lead\'s tool calls out of the chat', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'claude' });
    context.machine.sessions.get(made.sessions[0].name).transcript = [
      { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'List the files.' } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'ls' } }] } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Two files.' }] } },
    ].map((row) => JSON.stringify(row)).join('\n');
    const hidden = await api(context, `/threads/${made.id}/chat`);
    assert.deepEqual(hidden.body.items.map((item) => item.type), ['human', 'assistant']);
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { tool_steps: 'blur' } })).status, 400);
    const saved = await api(context, '/settings/preferences', { method: 'PUT', body: { tool_steps: 'show' } });
    assert.equal(saved.body.tool_steps, 'show');
    const shown = await api(context, `/threads/${made.id}/chat`);
    assert.deepEqual(shown.body.items.map((item) => item.type), ['human', 'tool', 'assistant']);
    const hiddenAgain = await api(context, '/settings/preferences', { method: 'PUT', body: { tool_steps: 'hide' } });
    assert.equal(hiddenAgain.body.tool_steps, 'hide');
    assert.deepEqual((await api(context, `/threads/${made.id}/chat`)).body.items.map((item) => item.type), ['human', 'assistant']);
  });
});

test('projects.json records each thread project once and GET /projects lists them', async () => {
  await withContext(async (context) => {
    await thread(context, { project: '/tmp/proj-a' });
    await thread(context, { project: '/tmp/proj-a' });
    await thread(context, { project: '/tmp/proj-b' });
    const result = await api(context, '/projects');
    assert.deepEqual(result.body.projects, ['/tmp/proj-a', '/tmp/proj-b']);
    const stored = JSON.parse(await fs.readFile(path.join(context.state, 'projects.json'), 'utf8'));
    assert.deepEqual(stored, result.body.projects);
  });
});

test('a kept rebase makes a need and leaves the thread open', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    await require('../app/settings.js').update(new Hub({ stateDir: context.state }), s => { s.assistant = 'on'; });
    context.machine.archiveKept = [{ worktree: '/tmp/wc-rebase', reason: 'rebase in progress' }];
    const result = await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    assert.equal(result.status, 200);
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.archived, false);
    const need = stored.cards.find((card) => card.title === 'Rebase needs attention');
    assert.match(need.body, /finish or abort the rebase in \/tmp\/wc-rebase/);
    assert.deepEqual(stored._assistant_notices.map(n => n.text), ['Rebase needs attention']);
  });
});

test('a second archive records the thread after a retained rebase worktree is removed', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    context.machine.archiveKept = [{ worktree: '/tmp/wc-rebase', reason: 'rebase in progress' }];
    await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    context.machine.archiveKept = [];
    const second = await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    assert.equal(second.status, 200);
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.archived, true);
    assert.deepEqual(stored.archive.kept, []);
  });
});

test('Features includes an opened stub but not an unopened one, and needs need no slug', async () => {
  await withContext(async (context) => {
    const opened = await thread(context);
    const worktree = context.machine.sessions.get(opened.sessions[0].name).worktree;
    await fs.mkdir(path.join(worktree, 'docs', 'plans', 'opened'), { recursive: true });
    await fs.writeFile(path.join(worktree, 'docs', 'plans', 'opened', 'PLAN.md'), 'status: implementing\n');
    const openedFile = path.join(context.state, 'threads', `${opened.id}.json`);
    const openedState = JSON.parse(await fs.readFile(openedFile, 'utf8'));
    Object.assign(openedState, { stub: true, slug: 'opened', worktree });
    await fs.writeFile(openedFile, JSON.stringify(openedState));
    const unopened = await thread(context);
    const unopenedFile = path.join(context.state, 'threads', `${unopened.id}.json`);
    const unopenedState = JSON.parse(await fs.readFile(unopenedFile, 'utf8'));
    unopenedState.stub = true;
    unopenedState.slug = 'unopened';
    unopenedState.sessions = [];
    unopenedState.cards.push({ id: 'ended', kind: 'needs', title: 'Sessions ended', answered: false });
    await fs.writeFile(unopenedFile, JSON.stringify(unopenedState));
    const result = await api(context, '/features');
    assert.equal(result.body.building.some((feature) => feature.id === opened.id), true);
    assert.equal(result.body.building.some((feature) => feature.id === unopened.id), false);
    assert.equal(result.body.needs.some((need) => need.thread_id === unopened.id && need.card_id === 'ended'), true);
  });
});

test('stub commits persist and reach the opened lead context', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    const result = await card(context, parent.id, parent.sessions[0].name, {
      kind: 'stub', title: 'Carry commit', summary: 'Pick up the partial fix.', depends_on_parent: false, commits: ['1234567'],
    });
    const child = await (new Hub({ stateDir: context.state })).thread(result.body.thread_id);
    assert.deepEqual(child.commits, ['1234567']);
    const opened = await api(context, `/threads/${child.id}/open`, { method: 'POST', body: {} });
    const lead = opened.body.sessions[0];
    await event(context, child.id, lead.name, 'turn-ended');
    await waitForSubmitted(context, lead.name);
    assert.match(context.machine.sessions.get(lead.name).submits[0], /commits to cherry-pick: 1234567/);
  });
});

test('the real viewer keeps its boot commit when its clone moves before the first app request', async () => {
  const clone = await makeTemp('wheelchair-viewer-version-');
  execFileSync('git', ['clone', '--quiet', '--no-local', ROOT, clone]);
  // The test worktree has uncommitted implementation changes; give the temporary clone the
  // running server and hub sources while retaining its own independent Git HEAD.
  await fs.copyFile(path.join(ROOT, 'viewer', 'server.js'), path.join(clone, 'viewer', 'server.js'));
  await fs.copyFile(path.join(ROOT, 'viewer', 'app', 'hub.js'), path.join(clone, 'viewer', 'app', 'hub.js'));
  await fs.copyFile(path.join(ROOT, 'viewer', 'app', 'sessions.js'), path.join(clone, 'viewer', 'app', 'sessions.js'));
  await fs.copyFile(path.join(ROOT, 'viewer', 'app', 'lead-input.js'), path.join(clone, 'viewer', 'app', 'lead-input.js'));
  await fs.mkdir(path.join(clone, 'machine', 'lib'), { recursive: true });
  await fs.copyFile(path.join(ROOT, 'machine', 'lib', 'hook-timing.js'), path.join(clone, 'machine', 'lib', 'hook-timing.js'));
  const machine = await startMachine();
  const state = await makeTemp('wheelchair-viewer-state-');
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));
  const server = await startServer({ stateDir: state, cwd: clone });
  try {
    await fs.writeFile(path.join(clone, 'boot-version-test.txt'), 'new head\n');
    execFileSync('git', ['-C', clone, 'config', 'user.email', 'test@example.com']);
    execFileSync('git', ['-C', clone, 'config', 'user.name', 'Viewer test']);
    execFileSync('git', ['-C', clone, 'add', 'boot-version-test.txt']);
    execFileSync('git', ['-C', clone, 'commit', '--quiet', '-m', 'move HEAD after server boot']);
    machine.status.version = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const firstAppRequest = await api({ server }, '/threads', {
      method: 'POST', body: { project: clone, cli: 'codex' },
    });
    assert.equal(firstAppRequest.status, 409);
    assert.match(firstAppRequest.body.detail, /out of date/);
  } finally {
    await server.stop();
    await machine.stop();
  }
});

test('uploads and files stream through the hub and enforce admission', async () => {
  await withContext(async (context) => {
    const made = await thread(context); const base = `${context.server.url}/api/threads/${made.id}`;
    const headers = { 'x-graph-token': context.server.token, origin: new URL(base).origin, 'content-type': 'image/png' };
    const uploaded = await fetch(`${base}/uploads?name=a.png`, { method: 'POST', headers, body: Buffer.from('picture') });
    assert.equal(uploaded.status, 201); assert.equal((await uploaded.json()).path, `/fake/uploads/${made.id}/1-a.png`);
    const file = await fetch(`${base}/files/1-a.png?token=${context.server.token}`);
    assert.equal(file.status, 200); assert.equal(file.headers.get('content-type'), 'image/png'); assert.equal(file.headers.get('x-content-type-options'), 'nosniff'); assert.equal(await file.text(), 'picture');
    assert.equal((await api(context, `/threads/${made.id}/files/bad`)).status, 400);
    const http = require('node:http');
    const raw = (extra) => new Promise((resolve, reject) => {
      const req = http.request(`${base}/uploads?name=a`, { method: 'POST', headers: { ...headers, ...extra } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', reject); req.end();
    });
    assert.equal(await raw({ 'transfer-encoding': 'chunked' }), 413);
    assert.equal(await raw({ 'content-length': String(25 * 1024 * 1024 + 1) }), 413);
    const hub = new Hub({ stateDir: context.state }); const saved = await hub.thread(made.id); saved.sessions[0].live = false; await hub.save(saved);
    assert.equal((await fetch(`${base}/uploads?name=a`, { method: 'POST', headers, body: 'x' })).status, 409);
    saved.archived = true; saved.sessions[0].live = true; await hub.save(saved);
    assert.equal((await fetch(`${base}/uploads?name=a`, { method: 'POST', headers, body: 'x' })).status, 409);
  });
});

test('a machine reset during an upload returns 409', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    context.machine.resetUpload = true;
    const base = `${context.server.url}/api/threads/${made.id}/uploads?name=a`;
    const http = require('node:http');
    const result = await new Promise((resolve, reject) => {
      const req = http.request(base, { method: 'POST', headers: {
        'x-graph-token': context.server.token, origin: new URL(base).origin, 'content-length': '100',
      } }, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
      });
      req.on('error', reject);
      req.write('partial');
    });
    assert.deepEqual(result, { status: 409, body: { error: 'upload cancelled by the machine' } });
  });
});

test('archive keeps thread open on upload removal failure and archives after success', async () => {
  await withContext(async (context) => {
    const made = await thread(context); context.machine.uploadsRemoved = false;
    await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    const hub = new Hub({ stateDir: context.state }); const saved = await hub.thread(made.id);
    assert.equal(saved.archived, false);
    const need = saved.cards.find((item) => item.title === 'Uploads could not be removed');
    assert.equal(need.system, true); assert.match(need.body, new RegExp(made.id)); assert.match(need.body, /permission denied/);
    context.machine.uploadsRemoved = true;
    await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    assert.equal((await hub.thread(made.id)).archived, true);
  });
});

test('archived HTML route sends the static sandbox headers', async () => {
  const routes = require('../app/routes.js'); const threads = require('../app/threads.js');
  const original = threads.archivedHtml;
  threads.archivedHtml = async (_hub, id, file) => { assert.equal(id, '123'); assert.equal(file, 'picture.html'); return '<p>Archived</p>'; };
  try {
    const response = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } };
    await routes.handle({ thread: async () => ({ id: '123' }), threadSnapshot: async () => ({ id: '123' }) }, { method: 'GET' }, response, new URL('http://local/wheelchair/api/threads/123/diagram-html?file=picture.html'), false);
    assert.equal(response.status, 200); assert.equal(response.body, '<p>Archived</p>');
    assert.equal(response.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['content-security-policy'], "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox");
    await routes.handle({ thread: async () => ({ id: '123' }), threadSnapshot: async () => ({ id: '123' }) }, { method: 'GET' }, response, new URL('http://local/wheelchair/api/threads/123/diagram-html?file=picture.html&download=1'), false);
    assert.equal(response.headers['content-disposition'], 'attachment; filename="picture.html"');
    assert.match(response.body.toString(), /^<meta charset="utf-8">/);
  } finally { threads.archivedHtml = original; }
});

test('restart preserves the queued stub input and all card kinds', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    const stub = (await card(context, parent.id, parent.sessions[0].name, {
      kind: 'stub', title: 'Follow-up', summary: 'Summary only', depends_on_parent: false, commits: ['1234567'],
    })).body;
    const made = (await api(context, `/threads/${stub.thread_id}/open`, { method: 'POST', body: {} })).body;
    const oldLead = made.sessions[0];
    const a = (await card(context, made.id, oldLead.name, { kind: 'deferred', mode: 'two-part', bullets: [] })).body;
    const b = (await card(context, made.id, oldLead.name, { kind: 'deferred', mode: 'two-part', bullets: [] })).body;
    const hub = new Hub({ stateDir: context.state });
    context.machine.sessions.get(oldLead.name).running = false;
    await hub.init();
    try {
      await hub.pollDead();
      const restarted = await api(context, `/threads/${made.id}/restart`, { method: 'POST', body: {} });
      const after = await hub.thread(made.id);
      const queue = after.sessions.find((s) => s.name === restarted.body.name).queue;
      const message = queue.find((m) => m.restart_context).text;
      const state = JSON.parse(message.replace(/^\[wc:context restart] Thread state:\n/, ''));
      assert.equal(state.stub_history, 'Summary only');
      assert.equal(state.first_message_unsent, true);
      assert.equal(state.stub_summary, undefined);
      assert.equal(queue.find((entry) => entry.follow?.kind === 'first').follow.text, 'Summary only');
      assert.equal(state.card_kinds[a.id], 'deferred');
      assert.equal(state.card_kinds[b.id], 'deferred');
      assert.doesNotMatch(message, /commits|cherry-pick/i);
    } finally { await hub.close(); }
  });
});

test('stub additions validate and append only to unopened candidates', async () => {
  const base = { kind: 'stub', title: 'New work', summary: 'More detail', depends_on_parent: false };
  const targetId = 'a'.repeat(12);
  for (const value of [{ ...base, adds_to: targetId, depends_on_parent: true }, { ...base, adds_to: targetId, commits: [] }]) assert.equal(validate('stub', value).reason, "an addition can't depend on this thread's unmerged work; post your own stub");
  for (const value of [{ ...base, duplicate: false }, { ...base, adds_to: 'ABC' }, { ...base, adds_to: targetId, duplicate: 'yes' }]) assert.equal(validate('stub', value).ok, false);
  await withContext(async context => {
    const parent = await thread(context);
    const lead = parent.sessions[0].name;
    const created = await card(context, parent.id, lead, { ...base, title: 'Target', summary: 'Original context' });
    const id = created.body.thread_id;
    const hub = new Hub({ stateDir: context.state });
    const beforeCount = (await hub.state.allThreads()).length;
    const parentName = parent.title || parent.slug || parent.project.split('/').filter(Boolean).at(-1) || parent.id;
    const date = new Date().toISOString().slice(0, 10);
    for (const duplicate of [false, true]) {
      const result = await card(context, parent.id, lead, { ...base, adds_to: id, duplicate });
      assert.equal(result.status, 202); assert.equal(result.body.thread_id, id); assert.equal(result.body.target_title, 'Target');
    }
    assert.equal((await hub.thread(id)).context, `Original context\n\nAdded from "${parentName}" (${date}): More detail\n\nAlso came up in "${parentName}" (${date}): More detail`);
    const deliveryId = 'duplicate-note-retry';
    const payload = { thread_id: parent.id, session: lead, ...base, adds_to: id, duplicate: true, summary: 'Retry detail', delivery_id: deliveryId };
    const first = await machinePost(context, '/machine/cards', payload);
    const replay = await machinePost(context, '/machine/cards', payload);
    assert.equal(first.status, 202);
    assert.equal(replay.status, 200);
    assert.deepEqual(replay.body, { ok: true, duplicate: true, id: deliveryId });
    assert.equal((await hub.thread(id)).context, `Original context\n\nAdded from "${parentName}" (${date}): More detail\n\nAlso came up in "${parentName}" (${date}): More detail\n\nAlso came up in "${parentName}" (${date}): Retry detail`);
    assert.equal((await hub.state.allThreads()).length, beforeCount);
    for (const invalid of [{ ...base, adds_to: id, depends_on_parent: true }, { ...base, adds_to: id, commits: [] }, { ...base, duplicate: true }]) assert.equal((await card(context, parent.id, lead, invalid)).status, 422);
    const targetFile = path.join(context.state, 'threads', `${id}.json`);
    for (const [change, reason] of [[{ project: '/elsewhere' }, 'no such stub'], [{ archived: true }, 'that stub is archived, handed off or finished'], [{ sessions: [{ role: 'lead' }] }, 'that stub has started; post your own stub']]) {
      const target = await hub.thread(id); const original = structuredClone(target);
      Object.assign(target, change); await fs.writeFile(targetFile, JSON.stringify(target));
      const count = (await hub.thread(parent.id)).cards.length;
      const result = await card(context, parent.id, lead, { ...base, adds_to: id });
      assert.equal(result.status, 422); assert.equal(result.body.detail, reason);
      assert.equal((await hub.thread(id)).context, original.context); assert.equal((await hub.thread(parent.id)).cards.length, count);
      await fs.writeFile(targetFile, JSON.stringify(original));
    }
  });
});

test('status reads cache archived branches and never read remote worktrees', async () => {
  const views = require('../app/views.js');
  const dir = await makeTemp('status-branch-');
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'config', 'user.email', 'test@example.com']);
  execFileSync('git', ['-C', dir, 'config', 'user.name', 'Test']);
  await fs.mkdir(path.join(dir, 'docs/plans/example'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/plans/example/PLAN.md'), 'status: verifying\n');
  execFileSync('git', ['-C', dir, 'add', '.']);
  execFileSync('git', ['-C', dir, 'commit', '-qm', 'plan']);
  const base = { id: 'a', archived: true, branch: 'HEAD', slug: 'example', project: dir };
  assert.equal(await views.readStatus(base), 'verifying');
  assert.equal(await views.readStatus({ ...base, multi_repo: { primary: 'one', repos: [{ alias: 'one', path: dir }, { alias: 'two', path: '/missing' }] } }), 'verifying');
  let record = { ...base, slug: 'missing' }, saves = 0;
  const hub = { withThread: async (id, fn) => fn(), thread: async () => record, save: async () => { saves++; } };
  assert.equal(await views.currentStatus(hub, Object.freeze({ ...record })), null);
  assert.equal(record.last_status, '');
  assert.equal(await views.currentStatus(hub, Object.freeze({ ...record })), null);
  assert.equal(saves, 1);
  assert.equal(await views.readStatus({ ...base, worktree: '/missing', last_status: 'planning' }, { isRemote: true }), 'planning');
});

test('locked status reads update a mutable record from a frozen snapshot', async () => {
  const views = require('../app/views.js');
  const dir = await makeTemp('status-lock-');
  await fs.mkdir(path.join(dir, 'docs/plans/example'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/plans/example/PLAN.md'), 'status: verifying\n');
  const record = { id: 'a', slug: 'example', worktree: dir, last_status: 'planning' };
  let saves = 0;
  const hub = { thread: async () => record, save: async () => { saves++; } };
  assert.equal(await views.readStatusLocked(hub, Object.freeze({ ...record })), 'verifying');
  assert.equal(record.last_status, 'verifying'); assert.equal(saves, 1);
});

test('chat refreshes changed status and hides progress superseded by done', async () => {
  await withContext(async context => {
    const made = await thread(context);
    const worktree = await makeTemp('chat-plan-');
    await fs.mkdir(path.join(worktree, 'docs/plans/example'), { recursive: true });
    await fs.writeFile(path.join(worktree, 'docs/plans/example/PLAN.md'), 'status: verifying\n');
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const data = JSON.parse(await fs.readFile(file));
    const progress = { id: 'old-progress', kind: 'progress', created_at: '2020-01-01T00:00:00Z' };
    data.slug = 'example'; data.worktree = worktree; data.last_status = 'planning';
    data.cards.push(progress, { id: 'done', kind: 'done', created_at: '2021-01-01T00:00:00Z' });
    data.pinned.progress = progress;
    await fs.writeFile(file, JSON.stringify(data));
    const chat = (await api(context, `/threads/${made.id}/chat`)).body;
    assert.equal(chat.thread.status.key, 'done');
    assert.equal(chat.thread.status.plan_status, 'verifying');
    assert.equal(chat.pinned.some(c => c.kind === 'progress'), false);
    assert.equal(JSON.parse(await fs.readFile(file)).last_status, 'verifying');
  });
});

test('remote status reads use cached status without touching the local worktree', async () => {
  const views = require('../app/views.js');
  const thread = Object.freeze({ id: 'remote', machine: 'other', slug: 'example', worktree: '/not-local', last_status: 'verifying' });
  const hub = { state: { machines: async () => ({}), resolveMachine: async () => null }, withThread: () => { throw new Error('remote status should not lock'); } };
  const original = fs.readFile;
  fs.readFile = async () => { throw new Error('local read'); };
  try {
    assert.equal(await views.readStatus(thread, { isRemote: true }), 'verifying');
    assert.equal(await views.currentStatus(hub, thread), 'verifying');
    assert.equal(await views.readStatusLocked(hub, thread), 'verifying');
  } finally { fs.readFile = original; }
});

test('verification on remote thread uses cached status instead of local plan', async () => {
  await withContext(async context => {
    const made = await thread(context), file = path.join(context.state, 'threads', `${made.id}.json`);
    const t = JSON.parse(await fs.readFile(file, 'utf8'));
    const worktree = path.join(context.state, 'remote-worktree');
    await fs.mkdir(path.join(worktree, 'docs/plans/feature'), { recursive: true });
    await fs.writeFile(path.join(worktree, 'docs/plans/feature/PLAN.md'), 'status: verifying\n');
    Object.assign(t, { machine: 'remote', slug: 'feature', worktree, last_status: 'planning' });
    await fs.writeFile(file, JSON.stringify(t));
    const result = await api(context, `/threads/${made.id}/verification`, { method: 'PUT', body: { verification: 'quick' } });
    assert.equal(result.status, 200);
  });
});

test('shownPins hides stale progress and keeps newer progress on merged threads', async () => {
  await withContext(async context => {
    const made = await createThread(context), file = path.join(context.state, 'threads', `${made.id}.json`);
    const t = JSON.parse(await fs.readFile(file, 'utf8'));
    const stale = { kind: 'progress', id: 'stale', stage: 'build', created_at: '2026-01-01' };
    const newer = { ...stale, id: 'newer', created_at: '2026-01-04' };
    const url = 'https://github.com/o/r/pull/1';
    t.cards.push(stale, { kind: 'done', pr_url: url, created_at: '2026-01-02' }, { kind: 'merged', pr_url: url, created_at: '2026-01-03' });
    t.pinned.progress = stale;
    await fs.writeFile(file, JSON.stringify(t));
    let chat = await api(context, `/threads/${made.id}/chat`);
    assert.ok(!chat.body.pinned.some(c => c.kind === 'progress'));

    t.cards.push(newer);
    t.pinned.progress = newer;
    const { addCard } = require('../app/cards.js');
    addCard(t, { kind: 'merged', title: 'Merged', pr_url: url }, { system: true });
    assert.equal(t.pinned.progress, newer);
    await fs.writeFile(file, JSON.stringify(t));
    chat = await api(context, `/threads/${made.id}/chat`);
    assert.deepEqual(chat.body.pinned.filter(c => c.kind === 'progress').map(c => c.id), ['newer']);
  });
});

test('machine board requires a live ordinary lead and respects explicit placement', async () => {
  await withContext(async context => {
    const made = await thread(context), lead = made.sessions[0];
    const post = (action, calling_session = lead.name, group) => machinePost(context, '/machine/board', { action, calling_session, group });
    assert.deepEqual(await post('bad'), { status: 400, body: { error: 'unsupported board action' } });
    assert.deepEqual(await post('groups', 'unknown'), { status: 403, body: { error: 'only a thread lead may do that' } });
    const group = (await api(context, '/boards/groups', { method: 'POST', body: { project: made.project, name: 'Topic' } })).body.group;
    assert.deepEqual((await post('groups')).body, { ok: true, groups: [group], group: null, group_explicit: false, can_auto_place: true });
    assert.equal((await post('place', lead.name, 'Topic')).body.placed, true);
    assert.equal((await post('place', lead.name, 'Topic')).body.reason, 'already-set');
    await api(context, `/boards/items/${made.id}`, { method: 'PUT', body: { project: made.project, group: null } });
    assert.equal((await post('place', lead.name, 'Topic')).body.reason, 'already-set');
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const mutate = async fn => { const t = JSON.parse(await fs.readFile(file, 'utf8')); fn(t); await fs.writeFile(file, JSON.stringify(t)); };
    for (const change of [t => { t.sessions[0].role = 'worker'; }, t => { t.sessions[0].live = false; }, t => { t.archived = true; }, t => { t.assistant = true; }]) {
      await mutate(t => { t.sessions[0].role = 'lead'; t.sessions[0].live = true; t.archived = false; delete t.assistant; change(t); });
      assert.deepEqual(await post('groups'), { status: 403, body: { error: 'only a thread lead may do that' } });
    }
  });
});
