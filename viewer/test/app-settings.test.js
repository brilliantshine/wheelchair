'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { api, close, event, machinePost, setup, sharedSetup, thread } = require('./helpers/app.js');
const { makeTemp } = require('../../test-support/run-dir');
const { transcriptItems } = require('../app/chat.js');
const settings = require('../app/settings.js');
const { State } = require('../app/state.js');
const { MachineClient } = require('../app/machine-client.js');

const shared = sharedSetup();
async function withContext(work) {
  const context = await shared.setup();
  await work(context);
}

const workerTemplate = (name, scope = 'all', text = 'Work carefully.') => ({ name, role: 'worker', scope, switches: { packages: 'ask', unsettled: 'decide' }, text });

test('style rendering uses the plain-words-first sentence and one-line default text', () => {
  const sentence = "Use plain words when they work. Use a technical term only when it's truly needed, and then build up to it and ground it first. Don't add a term's name to something already said plainly.";
  const rendered = settings.renderStyle({ length: 'short', lists: 'when-helpful', terms: 'build-up', never_say: [], text: '' });
  assert.ok(rendered.split('\n').some((line) => line === sentence));
  assert.equal(settings.defaults().style.text, 'Be concise. Cut anything that makes it longer without changing the meaning.');
});

test('settings defaults, templates, prompt composition, counts, and validation', async () => {
  await withContext(async (context) => {
    await fs.writeFile(path.join(context.state, 'projects.json'), JSON.stringify(['/tmp/project']));
    const initial = await api(context, '/settings');
    assert.equal(initial.status, 200);
    assert.ok(initial.body.accounts.some((account) => account.id === 'default-gemini'));
    assert.deepEqual(initial.body.worker_order, ['gpt', 'claude', 'gemini-third-party', 'gemini', 'kimi']);
    assert.ok(initial.body.accounts.some((account) => account.id === 'default-kimi'));
    assert.deepEqual(initial.body.other_agents, { lead: 'heavy', 'sub-lead': 'heavy', assistant: 'heavy', 'project-lead': 'heavy', reviewer: 'heavy', verifier: 'heavy', mapper: 'standard', designer: 'standard', researcher: 'light', scout: 'light', 'scout-heavy': 'standard' });
    const old = settings.normalize({ other_agents: { mapper: 'heavy' }, held_back: { worker: false, reviewer: true, verifier: false, mapper: false } });
    assert.equal(old.other_agents.designer, 'standard');
    assert.deepEqual(old.held_back, { worker: false, reviewer: true, verifier: false, mapper: false, designer: true, researcher: true });
    assert.equal(initial.body.held_back.designer, true);
    assert.equal(initial.body.other_agents.researcher, 'light');
    assert.equal(initial.body.provider_orders.researcher, 'worker');
    assert.equal(initial.body.held_back.researcher, true);
    assert.deepEqual(settings.normalize({ held_back: { worker: false, reviewer: false, verifier: true, mapper: false, designer: false } }).held_back, { worker: false, reviewer: false, verifier: true, mapper: false, designer: false, researcher: true });
    assert.equal(initial.body.permission_mode, 'bypass');
    assert.equal(initial.body.codex_mode, 'unrestricted');
    assert.equal(initial.body.aside_access, 'full');
    assert.equal(initial.body.tool_steps, 'hide');
    assert.equal(settings.normalize({}).tool_steps, 'hide');
    assert.equal(settings.normalize({ tool_steps: 'show' }).tool_steps, 'show');
    assert.equal(settings.normalize({ permission_mode: 'auto', codex_mode: 'sandboxed', aside_access: 'read-only' }).permission_mode, 'bypass');
    assert.equal(settings.normalize({ permission_mode: 'auto', codex_mode: 'sandboxed', aside_access: 'read-only' }).codex_mode, 'unrestricted');
    assert.equal(settings.normalize({ permission_mode: 'auto', codex_mode: 'sandboxed', aside_access: 'read-only' }).aside_access, 'full');
    const lockedPrefs = await api(context, '/settings/preferences', { method: 'PUT', body: { permission_mode: 'auto', codex_mode: 'sandboxed', aside_access: 'read-only' } });
    assert.equal(lockedPrefs.status, 200);
    assert.equal(lockedPrefs.body.permission_mode, 'bypass');
    assert.equal(lockedPrefs.body.codex_mode, 'unrestricted');
    assert.equal(lockedPrefs.body.aside_access, 'full');
    assert.equal((await api(context, '/settings')).body.codex_mode, 'unrestricted');
    assert.equal((await api(context, '/settings')).body.aside_access, 'full');
    assert.equal(initial.body.auto_merge, 'off');
    const autoMergeError = await api(context, '/settings/preferences', { method: 'PUT', body: { auto_merge: 'maybe' } });
    assert.equal(autoMergeError.status, 400);
    assert.match(JSON.stringify(autoMergeError.body), /auto_merge must be off or on/);
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { auto_merge: 'on' } })).body.auto_merge, 'on');
    assert.equal((await api(context, '/settings')).body.auto_merge, 'on');
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { auto_merge: 'off' } })).body.auto_merge, 'off');
    assert.equal(initial.body.auto_merge_delete_branch, 'off');
    assert.match(JSON.stringify((await api(context, '/settings/preferences', { method: 'PUT', body: { auto_merge_delete_branch: 'yes' } })).body), /auto_merge_delete_branch must be off or on/);
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { auto_merge_delete_branch: 'on' } })).body.auto_merge_delete_branch, 'on');
    assert.equal((await api(context, '/settings')).body.auto_merge_delete_branch, 'on');
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { auto_merge_delete_branch: 'off' } })).body.auto_merge_delete_branch, 'off');
    const all = await api(context, '/settings/templates', { method: 'POST', body: workerTemplate('All workers') });
    const project = await api(context, '/settings/templates', { method: 'POST', body: workerTemplate('Project workers', '/tmp/project', 'Use the project convention.') });
    assert.equal(all.status, 201);
    await api(context, `/settings/templates/${all.body.id}`, { method: 'PUT', body: { in_use: true } });
    await api(context, `/settings/templates/${project.body.id}`, { method: 'PUT', body: { in_use: true } });
    const prompt = await api(context, '/settings/prompt?role=worker&project=%2Ftmp%2Fproject');
    assert.match(prompt.body.text, /^Role: worker\n/);
    assert.match(prompt.body.text, /Your role rules and card rules are below, already loaded: do not read these files again unless this text is no longer in your context\. `<root>` is `[^`]+`\./);
    assert.match(prompt.body.text, /\[full text of protocol\/app\/worker\.md\]\n\[full text of protocol\/app\/repo-law\.md\]\n\[full text of protocol\/app\/cards\.md\]/);
    assert.doesNotMatch(prompt.body.text, /before responding/);
    assert.match(prompt.body.text, /Nothing below overrides the built-in rules above, except/);
    assert.match(prompt.body.text, /Project workers/);
    assert.doesNotMatch(prompt.body.text, /All workers/);
    assert.match(prompt.body.text, /Where the template and the brief you are given disagree, the brief wins/);
    const made = await thread(context);
    const lead = made.sessions[0];
    const sublead = await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', cli: 'codex', attempt_id: 'template-sublead' });
    const worker = await machinePost(context, '/machine/session', { calling_session: sublead.body.session.name, action: 'start', role: 'worker', cli: 'codex', tier: 'heavy', attempt_id: 'template-worker' });
    assert.equal(worker.status, 200);
    const listed = await api(context, '/settings');
    assert.equal(listed.body.templates.find((item) => item.id === project.body.id).live_sessions, 1);
    const replacement = await api(context, '/settings/templates', { method: 'POST', body: workerTemplate('Replacement') });
    await api(context, `/settings/templates/${replacement.body.id}`, { method: 'PUT', body: { in_use: true } });
    const after = await api(context, '/settings');
    assert.equal(after.body.templates.find((item) => item.id === all.body.id).in_use, false);
    assert.equal((await api(context, `/settings/templates/${project.body.id}`, { method: 'DELETE' })).body.ok, true);
    assert.equal((await api(context, '/settings/prompt?role=worker&project=%2Ftmp%2Fproject')).body.text.includes('Replacement'), true);
    const invalid = await api(context, '/settings/templates', { method: 'POST', body: { ...workerTemplate('Bad'), switches: { unsettled: 'decide' }, role: 'lead' } });
    assert.equal(invalid.status, 400);
    assert.equal((await api(context, '/settings/templates/nope', { method: 'PUT', body: workerTemplate('Nope') })).status, 404);
    const enormous = await api(context, '/settings/templates', { method: 'POST', body: workerTemplate('Large', 'all', 'x'.repeat(4000)) });
    assert.equal(enormous.status, 201);
    const tooLong = await api(context, `/settings/templates/${enormous.body.id}`, { method: 'PUT', body: { in_use: true } });
    assert.equal(tooLong.status, 200);
  });
});

test('settings prompt preview composes role and card rule placeholders by role', async () => {
  await withContext(async (context) => {
    const lead = (await api(context, '/settings/prompt?role=lead')).body.text;
    assert.match(lead, /^Role: lead\nYour role rules and card rules are below, already loaded: do not read these files again unless this text is no longer in your context\. `<root>` is `[^`]+`\./);
    const leadFiles = ['[full text of protocol/app/lead.md]', '[full text of protocol/app/realism.md]', '[full text of protocol/app/repo-law.md]', '[full text of protocol/app/cards.md]', '[full text of protocol/app/cards-lead.md]'];
    let cursor = 0;
    for (const file of leadFiles) {
      const index = lead.indexOf(file, cursor);
      assert.ok(index >= cursor, `${file} should appear in order before the layers`);
      cursor = index + file.length;
    }
    assert.ok(lead.indexOf('Nothing below overrides') > cursor);

    const reviewer = (await api(context, '/settings/prompt?role=reviewer')).body.text;
    assert.match(reviewer, /^Role: reviewer\nYour role rules are below, already loaded: do not read these files again unless this text is no longer in your context\. `<root>` is `[^`]+`\./);
    assert.match(reviewer, /\[full text of protocol\/app\/reviewer\.md\]/);
    assert.match(reviewer, /\[full text of protocol\/app\/reviewer\.md\]\n\[full text of protocol\/app\/realism\.md\]\n\[full text of protocol\/app\/repo-law\.md\]/);
    assert.doesNotMatch(reviewer, /\[full text of protocol\/app\/cards(?:-lead)?\.md\]/);

    const worker = (await api(context, '/settings/prompt?role=worker')).body.text;
    assert.match(worker, /\[full text of protocol\/app\/worker\.md\]\n\[full text of protocol\/app\/repo-law\.md\]\n\[full text of protocol\/app\/cards\.md\]/);
    assert.doesNotMatch(worker, /realism\.md/);
    assert.doesNotMatch(worker, /cards-lead\.md/);
    for (const role of ['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier']) {
      const output = (await api(context, `/settings/prompt?role=${role}`)).body.text;
      const roleFile = `[full text of protocol/app/${role}.md]`;
      const lawFile = '[full text of protocol/app/repo-law.md]';
      const cards = !['reviewer', 'verifier'].includes(role);
      const realism = ['lead', 'sub-lead', 'reviewer', 'verifier'].includes(role);
      const lawIndex = output.indexOf(lawFile);
      assert.ok(lawIndex > output.indexOf(roleFile), `${role} includes repo-law after role file`);
      if (realism) assert.ok(lawIndex > output.indexOf('[full text of protocol/app/realism.md]'), `${role} includes repo-law after realism`);
      if (cards) assert.ok(lawIndex < output.indexOf('[full text of protocol/app/cards.md]'), `${role} includes repo-law before cards`);
    }
    for (const output of [lead, reviewer, worker]) assert.doesNotMatch(output, /before responding/);
  });
});

test('style saving, trailer delivery, chat stripping, and preview stay scoped to leads', async () => {
  await withContext(async (context) => {
    const codex = await thread(context, { cli: 'codex' });
    const claude = await thread(context, { cli: 'claude', project: '/tmp/claude' });
    const leads = [codex, claude].map((made) => ({ made, lead: made.sessions[0] }));
    const style = { length: 'balanced', lists: 'always', terms: 'avoid', never_say: ['jargon'], text: 'Use my wording.' };
    const saved = await api(context, '/settings/style', { method: 'PUT', body: style });
    assert.equal(saved.body.style_version, 1);
    for (const { made, lead } of leads) {
      await event(context, made.id, lead.name, 'turn-ended');
      await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Please continue.' } });
      const submitted = context.machine.sessions.get(lead.name).submits.at(-1);
      assert.match(submitted, /^Please continue\.\n\n\[wc:style\]/);
      assert.match(submitted, /This replaces any earlier writing style/);
      await event(context, made.id, lead.name, 'turn-ended');
      await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'One more.' } });
      assert.equal(context.machine.sessions.get(lead.name).submits.at(-1), 'One more.');
    }
    const codexSubmitted = context.machine.sessions.get(codex.sessions[0].name).submits.at(-2);
    const rows = [{ type: 'user', origin: { kind: 'human' }, message: { content: [{ type: 'text', text: codexSubmitted }] } }].map(JSON.stringify).join('\n');
    assert.equal(transcriptItems('claude', rows, {}).at(0).text, 'Please continue.');
    const second = await thread(context, { cli: 'codex', project: '/tmp/second' });
    await event(context, second.id, second.sessions[0].name, 'turn-ended');
    await api(context, `/threads/${second.id}/messages`, { method: 'POST', body: { text: 'Fresh lead.' } });
    assert.equal(context.machine.sessions.get(second.sessions[0].name).submits.at(-1), 'Fresh lead.');
    const preview = await api(context, '/settings/style/preview', { method: 'POST', body: style });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.after, 'Previewed message.');
    assert.equal(context.machine.calls.find((call) => call.path === '/v1/preview').body.model, 'claude-haiku-5-5');
    context.machine.preview = { ok: false, error: 'Claude is unavailable' };
    const previewFailure = await api(context, '/settings/style/preview', { method: 'POST', body: style });
    assert.equal(previewFailure.status, 502);
    assert.match(previewFailure.body.detail, /Preview failed/);
  });
});

test('settings updates serialize concurrent saves and report a missing template project', async () => {
  await withContext(async (context) => {
    const created = await Promise.all(Array.from({ length: 10 }, (_, index) => (
      api(context, '/settings/templates', { method: 'POST', body: workerTemplate(`Concurrent ${index}`) })
    )));
    assert.ok(created.every((result) => result.status === 201));
    await fs.writeFile(path.join(context.state, 'projects.json'), JSON.stringify(['/tmp/no-longer-listed']));
    const missing = await api(context, '/settings/templates', { method: 'POST', body: workerTemplate('Old project', '/tmp/no-longer-listed') });
    assert.equal(missing.status, 201);
    await fs.writeFile(path.join(context.state, 'projects.json'), JSON.stringify([]));
    const listed = await api(context, '/settings');
    assert.equal(listed.body.templates.filter((item) => item.name.startsWith('Concurrent ')).length, 10);
    assert.equal(listed.body.templates.find((item) => item.id === missing.body.id).scope_missing, true);
  });
});

test('the role-layer cap refuses template and style saves without changing settings', async () => {
  await withContext(async (context) => {
    const state = new State(context.state);
    const settingsPath = path.join(context.state, 'settings.json');
    const hub = { state };
    const original = JSON.stringify(settings.defaults());
    await fs.writeFile(settingsPath, original);
    await assert.rejects(
      settings.update(hub, (value) => {
        value.templates.push({ id: 'too-large', name: 'Too large', role: 'lead', scope: 'all', switches: {}, text: 'x'.repeat(11400), in_use: true });
      }),
      (error) => error.status === 400 && /12000/.test(error.message),
    );
    assert.equal(await fs.readFile(settingsPath, 'utf8'), original);

    const legacy = settings.defaults();
    legacy.templates.push({ id: 'legacy-large', name: 'Legacy large', role: 'lead', scope: 'all', switches: {}, text: 'x'.repeat(11200), in_use: true });
    await fs.writeFile(settingsPath, JSON.stringify(legacy));
    const beforeStyle = await fs.readFile(settingsPath, 'utf8');
    const style = { ...legacy.style, text: 'y'.repeat(2000) };
    const refused = await api(context, '/settings/style', { method: 'PUT', body: style });
    assert.equal(refused.status, 400);
    assert.equal(await fs.readFile(settingsPath, 'utf8'), beforeStyle);
  });
});

test('preview has a 75-second machine timeout while ordinary calls retain five seconds', async () => {
  const calls = [];
  const style = { length: 'short', lists: 'when-helpful', terms: 'build-up', never_say: [], text: 'Be direct.' };
  const preview = await settings.preview({
    root: '/path/that-does-not-exist',
    call: async (...args) => { calls.push(args); return { text: 'Previewed.' }; },
  }, style);
  assert.equal(preview.after, 'Previewed.');
  assert.equal(calls[0][4], 75000);

  const originalRequest = http.request;
  const timeouts = [];
  try {
    http.request = (_url, options) => {
      timeouts.push(options.timeout);
      const request = new (require('node:events').EventEmitter)();
      request.end = () => queueMicrotask(() => request.emit('error', new Error('expected test failure')));
      request.destroy = () => {};
      return request;
    };
    const client = new MachineClient({ machine: async () => ({ address: '127.0.0.1', port: 1, secret: 'test' }) });
    await assert.rejects(client.call('hub', '/v1/status', 'GET'));
  } finally {
    http.request = originalRequest;
  }
  assert.deepEqual(timeouts, [5000]);
});

test('settings model and heads-up routes reject bad input and preserve the settings file mode', async () => {
  await withContext(async (context) => {
    const model = await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'critical', model: 'gpt-6-astra' } });
    assert.equal(model.status, 200);
    const gptAlias = await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'terra', model: 'custom-model' } });
    assert.equal(gptAlias.status, 200);
    assert.equal(gptAlias.body.models.gpt.standard.model, 'custom-model');
    const claudeAlias = await api(context, '/settings/models', { method: 'PUT', body: { provider: 'claude', slot: 'opus', model: 'opus' } });
    assert.equal(claudeAlias.status, 200);
    assert.equal(claudeAlias.body.models.claude.heavy.model, 'opus');
    assert.equal((await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'opus', model: 'custom-model' } })).status, 400);
    assert.equal((await api(context, '/settings/models', { method: 'PUT', body: { provider: 'other', slot: 'light', model: 'x' } })).status, 400);
    const pin = await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'heavy', model: 'custom-heavy', effort: 'xhigh' } });
    assert.equal(pin.body.models.gpt.heavy.effort, 'xhigh');
    const invalidEffort = await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'heavy', model: 'custom-heavy', effort: 'max' } });
    assert.equal(invalidEffort.body.detail, 'effort for GPT must be one of low, medium, high, xhigh');
    const switched = await api(context, '/settings/models/heads-up', { method: 'POST', body: { action: 'switch', tier: 'sol', model: 'custom-heavy' } });
    assert.equal(switched.status, 200);
    assert.equal(switched.body.models.gpt.heavy.model, 'custom-heavy');
    assert.equal(switched.body.models.gpt.heavy.effort, 'xhigh');
    const cleared = await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'heavy', model: 'custom-heavy' } });
    assert.ok(!cleared.body.models.gpt.heavy.effort);
    assert.equal((await api(context, '/settings/models/heads-up', { method: 'POST', body: { action: 'skip', model: 'gpt-6-astra' } })).status, 200);
    assert.equal((await api(context, '/settings/models/heads-up', { method: 'POST', body: { action: 'reset' } })).status, 200);
    await api(context, '/settings/preferences', { method: 'PUT', body: { permission_mode: 'bypass', other_agents: { mapper: 'critical' } } });
    const bytes = await fs.readFile(path.join(context.state, 'settings.json'));
    assert.equal((await fs.stat(path.join(context.state, 'settings.json'))).mode & 0o777, 0o600);
    assert.match(bytes.toString(), /"bypass"/);
  });
});

test('template scopes must be listed when added or changed, while removed-project templates remain editable', async () => {
  await withContext(async (context) => {
    const settingsPath = path.join(context.state, 'settings.json');
    const projectsPath = path.join(context.state, 'projects.json');
    await fs.writeFile(projectsPath, JSON.stringify(['/tmp/listed-project']));

    const seed = await api(context, '/settings/templates', { method: 'POST', body: workerTemplate('Seed') });
    assert.equal(seed.status, 201);
    const before = await fs.readFile(settingsPath, 'utf8');
    const refused = await api(context, '/settings/templates', { method: 'POST', body: workerTemplate('Unlisted', '/tmp/unlisted-project') });
    assert.equal(refused.status, 400);
    assert.equal(refused.body.detail, 'template.scope must be all or a listed project');
    assert.equal(await fs.readFile(settingsPath, 'utf8'), before);

    const created = await api(context, '/settings/templates', { method: 'POST', body: workerTemplate('Listed', '/tmp/listed-project') });
    assert.equal(created.status, 201);
    const changed = await api(context, `/settings/templates/${created.body.id}`, { method: 'PUT', body: { scope: '/tmp/unlisted-project' } });
    assert.equal(changed.status, 400);

    await fs.writeFile(projectsPath, JSON.stringify([]));
    const renamed = await api(context, `/settings/templates/${created.body.id}`, { method: 'PUT', body: { name: 'Removed project retained' } });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.scope, '/tmp/listed-project');
    assert.equal(renamed.body.name, 'Removed project retained');
  });
});

test('escalation settings, sentences, and role layers', async () => {
  const defaults = settings.defaults();
  const sentences = settings.escalationSentences(defaults.escalation);
  assert.deepEqual(sentences, [
    'A worker that came back wrong gets a rewritten brief and a fresh session; each step up comes after one failed try.',
    'Raise effort first, one level at a time from the tier\'s own effort ("CLI default" counts as high), up to xhigh, then move to the next tier and repeat, up to Critical. A tier\'s own effort setting is used as is, and a tier already at xhigh or above takes no effort step.',
    'Before moving a task to Critical, ask the lead, who asks the user.',
    'A task still failing at the limits is reported as blocked.',
  ]);
  const variant = { ...defaults.escalation, first: 'model', max_effort: 'max', max_tier: 'heavy', ask_before: 'any' };
  assert.equal(settings.escalationSentences(variant)[1], 'Move up one tier at a time, up to Heavy, at each tier\'s own effort; then raise effort at the top tier, one level at a time from its own effort ("CLI default" counts as high), up to max (GPT stops at xhigh, which is its highest). A tier already at max or above takes no effort step.');
  assert.equal(settings.escalationSentences(variant)[2], 'Before any step up, ask the lead, who asks the user.');
  assert.match(settings.escalationSentences({ ...variant, ask_before: 'never' })[2], /^Do not stop to ask/);
  assert.equal(settings.escalationSentences({ ...variant, ask_before: 'critical' }).length, 3);
  assert.deepEqual(settings.normalize({ escalation: { first: 'bad', max_tier: 'heavy' } }).escalation, { ...defaults.escalation, max_tier: 'heavy' });
  const layers = settings.roleLayers(defaults, 'sub-lead').text;
  assert.ok(layers.includes(`Escalation rules from Settings:\n${sentences.join('\n')}`));
  for (const role of ['lead', 'worker', 'reviewer', 'verifier', 'mapper', 'designer']) assert.ok(!settings.roleLayers(defaults, role).text.includes('Escalation rules from Settings:'));
  await withContext(async (context) => {
    const initial = (await api(context, '/settings')).body;
    assert.deepEqual(initial.escalation, defaults.escalation);
    assert.equal(initial.escalation_text, sentences.join('\n'));
    const saved = await api(context, '/settings/preferences', { method: 'PUT', body: { escalation: variant } });
    assert.deepEqual(saved.body.escalation, variant);
    assert.equal(saved.body.escalation_text, settings.escalationSentences(variant).join('\n'));
    for (const [key, allowed] of Object.entries(settings.ESCALATION_VALUES)) {
      const bad = await api(context, '/settings/preferences', { method: 'PUT', body: { escalation: { [key]: 'invalid' } } });
      assert.equal(bad.status, 400);
      assert.equal(bad.body.detail, `escalation.${key} must be one of ${allowed.join(', ')}`);
    }
    for (const value of [null, [], 'bad']) assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { escalation: value } })).body.detail, 'escalation must be an object');
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { escalation: { unknown: 'bad' } } })).body.detail, 'escalation.unknown is not a setting');
  });
});

test('lead name settings trim and validate names', async () => {
  await withContext(async (context) => {
    assert.deepEqual((await api(context, '/settings')).body.lead_names, []);
    const save = (lead_names) => api(context, '/settings/preferences', { method: 'PUT', body: { lead_names } });
    assert.deepEqual((await save([' Ada ', '', 'Grace'])).body.lead_names, ['Ada', 'Grace']);
    assert.deepEqual((await api(context, '/settings')).body.lead_names, ['Ada', 'Grace']);
    for (const names of [['Ada', 'ada'], ['x'.repeat(41)], Array.from({ length: 1001 }, (_, i) => String(i)), [3], 'Ada']) assert.equal((await save(names)).status, 400);
  });
});

test('lead name list choice saves, validates and migrates', async () => {
  await withContext(async (context) => {
    assert.equal((await api(context, '/settings')).body.lead_name_list, 'greek');
    const put = (body) => api(context, '/settings/preferences', { method: 'PUT', body });
    assert.equal((await put({ lead_name_list: 'stars' })).body.lead_name_list, 'stars');
    assert.equal((await api(context, '/settings')).body.lead_name_list, 'stars');
    assert.equal((await put({ lead_name_list: 'klingon' })).status, 400);
    const custom = await put({ lead_names: ['Ada', 'Grace'], lead_name_list: 'custom' });
    assert.deepEqual([custom.body.lead_name_list, custom.body.lead_names], ['custom', ['Ada', 'Grace']]);
    assert.equal((await put({ lead_name_list: 'nato' })).body.lead_name_list, 'nato');
    assert.equal((await put({ lead_names: ['Ada'] })).body.lead_name_list, 'custom', 'names alone still turn the custom list on');
    assert.equal((await put({ lead_names: [] })).body.lead_name_list, 'greek', 'clearing custom names goes back to Greek');
  });
  assert.equal(settings.normalize({ lead_names: ['Ada'] }).lead_name_list, 'custom');
  assert.equal(settings.normalize({}).lead_name_list, 'greek');
});


test('gemini settings migrate and enforce account and model rules', async () => {
  const saved = settings.normalize({ worker_order: ['claude', 'gpt'], lead_order: ['gpt', 'any'], review_families: 'gemini', accounts: [] });
  assert.deepEqual(saved.worker_order, ['claude', 'gpt', 'gemini', 'kimi']);
  assert.deepEqual(saved.worker_order_seen, ['claude', 'gpt', 'gemini', 'kimi', 'openrouter']);
  assert.deepEqual(settings.normalize(saved).worker_order, saved.worker_order);
  assert.deepEqual(settings.defaults().worker_order_seen, ['claude', 'gpt', 'gemini', 'kimi', 'openrouter']);
  assert.deepEqual(saved.lead_order, ['gpt', 'any']);
  assert.ok(saved.accounts.some((account) => account.id === 'default-gemini'));
  assert.equal(saved.review_families, 'gemini');
  assert.equal(settings.normalize({ review_families: 'bogus' }).review_families, 'both');
  await withContext(async (context) => {
    const account = await api(context, '/settings/accounts', { method: 'POST', body: { provider: 'gemini', name: 'another', plan: 'pro' } });
    assert.equal(account.status, 400);
    assert.equal(account.body.detail, 'Antigravity supports one account per machine');
    const model = await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gemini', slot: 'heavy', model: 'gemini-3.8-flash-high', effort: 'max' } });
    assert.equal(model.status, 200);
    assert.equal(model.body.models.gemini.heavy.effort, 'max');
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { review_families: 'gemini' } })).body.review_families, 'gemini');
  });
});


test('removed worker providers stay removed after saving', async () => {
  await withContext(async (context) => {
    for (const worker_order of [['claude', 'gemini'], ['gpt', 'claude']]) {
      const saved = await api(context, '/settings/balancing', { method: 'PUT', body: { worker_order } });
      assert.equal(saved.status, 200);
      assert.deepEqual((await api(context, '/settings')).body.worker_order, worker_order);
      const stored = JSON.parse(await fs.readFile(path.join(context.state, 'settings.json'), 'utf8'));
      assert.deepEqual(stored.worker_order_seen, ['claude', 'gpt', 'gemini', 'kimi', 'openrouter']);
    }
  });
});

test('scout preferences and session layers follow the selected provider', async () => {
  await withContext(async (context) => {
    assert.equal(settings.normalize({ other_agents: { mapper: 'heavy' } }).other_agents.scout, 'light');
    const saved = await api(context, '/settings/preferences', { method: 'PUT', body: { other_agents: { scout: 'standard', 'scout-heavy': 'heavy' } } });
    assert.equal(saved.body.other_agents.scout, 'standard');
    assert.equal((await api(context, '/settings')).body.other_agents['scout-heavy'], 'heavy');
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { other_agents: { scout: 'bad' } } })).status, 400);
    await api(context, '/settings/preferences', { method: 'PUT', body: { other_agents: { scout: 'light', 'scout-heavy': 'standard' } } });
    const claude = await thread(context, { cli: 'claude' });
    const lead = claude.sessions[0];
    assert.match(context.machine.sessions.get(lead.name).role_layers, /Scout model for code reading: haiku\./);
    const sub = await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', cli: 'claude', attempt_id: 'scout-sub' });
    const layers = context.machine.sessions.get(sub.body.session.name).role_layers;
    assert.match(layers, /Agent tool with model "haiku"/);
    assert.match(layers, /Scout for bigger worker changes \(200 to 800 lines\): sonnet\./);
    for (const role of ['lead', 'sub-lead']) {
      const pi = settings.roleLayers(settings.defaults(), role, '', { light: 'model', heavy: 'model' }, 'openrouter').text;
      assert.match(pi, /This AI has no built-in helper\. Read code yourself\./);
      assert.doesNotMatch(pi, /Scout model|Scout for bigger/);
    }
    const gpt = await thread(context, { cli: 'codex', project: '/tmp/scout-gpt' });
    assert.match(context.machine.sessions.get(gpt.sessions[0].name).role_layers, /Scout model for code reading: gpt-6-luna\./);
    assert.doesNotMatch(context.machine.sessions.get(gpt.sessions[0].name).role_layers, /Claude Code/);
    await api(context, '/settings/models', { method: 'PUT', body: { provider: 'claude', slot: 'light', model: null } });
    const none = await thread(context, { cli: 'claude', project: '/tmp/scout-none' });
    assert.match(context.machine.sessions.get(none.sessions[0].name).role_layers, /Scout model for code reading: none on this CLI\. Read code yourself\./);
    for (const role of ['worker', 'reviewer', 'verifier', 'mapper', 'designer']) assert.doesNotMatch(settings.roleLayers(settings.defaults(), role, '', { light: 'haiku', heavy: 'sonnet' }, 'claude').text, /Scout model/);
  });
});

test('model ID limits protect near-limit scout role layers', async () => {
  await withContext(async (context) => {
    const putModel = (model, slot = 'light') => api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot, model } });
    for (const length of [65, 250]) {
      const refused = await putModel('x'.repeat(length));
      assert.equal(refused.status, 400);
      assert.equal(refused.body.detail, 'model is invalid');
    }
    const model = 'x'.repeat(64);
    assert.equal((await putModel(model)).status, 200);
    assert.equal((await putModel(model, 'standard')).status, 200);
    const style = { ...settings.defaults().style, text: 'y'.repeat(2000), never_say: ['z'.repeat(9000)] };
    const saved = await api(context, '/settings/style', { method: 'PUT', body: style });
    assert.ok([200, 400].includes(saved.status));
    if (saved.status === 400) {
      assert.match(saved.body.detail, /12000/);
      return;
    }
    const made = await thread(context, { cli: 'codex', project: '/tmp/limit-scout' });
    const lead = made.sessions[0];
    const leadLayers = context.machine.sessions.get(lead.name).role_layers;
    assert.ok(leadLayers.includes(model));
    assert.ok(leadLayers.length <= 12000);
    const sub = await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', cli: 'codex', attempt_id: 'limit-scout-sub' });
    assert.equal(sub.status, 200);
    const subLayers = context.machine.sessions.get(sub.body.session.name).role_layers;
    assert.ok(subLayers.includes(model));
    assert.ok(subLayers.length <= 12000);
  });
});

test('your name is saved, validated, and told to every agent only when set', async () => {
  const defaults = settings.defaults();
  for (const role of settings.ROLES) assert.doesNotMatch(settings.roleLayers(defaults, role).text, /The user’s name is/);
  const named = { ...defaults, user_name: 'Sam' };
  for (const role of settings.ROLES) assert.ok(settings.roleLayers(named, role).text.includes('The user’s name is Sam. Where these rules say "the user", that is Sam; call them by it.'));
  assert.equal(settings.normalize({ user_name: 'x\ny' }).user_name, '');
  assert.equal(settings.normalize({ user_name: 7 }).user_name, '');
  await withContext(async (context) => {
    assert.equal((await api(context, '/settings')).body.user_name, '');
    const put = (user_name) => api(context, '/settings/preferences', { method: 'PUT', body: { user_name } });
    assert.equal((await put('  Sam  ')).body.user_name, 'Sam');
    assert.equal((await api(context, '/settings')).body.user_name, 'Sam');
    assert.equal((await put('a'.repeat(81))).status, 400);
    assert.equal((await put('two\nlines')).status, 400);
    assert.equal((await put(5)).status, 400);
    assert.equal((await api(context, '/settings')).body.user_name, 'Sam');
    assert.equal((await put('')).body.user_name, '');
  });
});

test('shared tools project choice saves and clears', async () => {
  await withContext(async context => {
    await api(context, '/settings/preferences', { method: 'PUT', body: { shared_tools_repo: 'old/repo' } });
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { shared_tools_repo: 'owner/tools' } })).body.shared_tools_repo, 'owner/tools');
    assert.equal((await api(context, '/settings')).body.shared_tools_repo, 'owner/tools');
    await api(context, '/settings/preferences', { method: 'PUT', body: { shared_tools_repo: null } });
    assert.equal((await api(context, '/settings')).body.shared_tools_repo, null);
  });
});

// Antigravity levels. The server's `agy` is a fake that logs each run; the saved list sits
// beside the temporary pins file.
const AGY_LISTING = [
  ['gemini-3.8-flash-low', 'Gemini 3.8 Flash (Low)'], ['gemini-3.8-flash-medium', 'Gemini 3.8 Flash (Medium)'], ['gemini-3.8-flash-high', 'Gemini 3.8 Flash (High)'],
  ['gemini-minimal', 'Gemini Minimal'], ['orchestrator', 'Orchestrator'], ['gpt-oss-120b-medium', 'GPT-OSS 120B (Medium)'],
];
const AGY_SAVED = [
  { value: 'gemini-3.8-flash', label: 'Flash', efforts: ['low', 'medium', 'high'] },
  { value: 'gemini-minimal', label: 'Gemini Minimal', efforts: [] },
  { value: 'orchestrator', label: 'Orchestrator', efforts: [] },
  { value: 'gpt-oss-120b-medium', label: 'GPT-OSS', efforts: [] },
];

async function withAgy({ age = 0, saved = AGY_SAVED } = {}, work) {
  const dir = await makeTemp('app-agy-');
  const fake = path.join(dir, 'agy');
  const log = path.join(dir, 'runs');
  await fs.writeFile(fake, `#!/bin/sh\necho run >> '${log}'\nprintf '${AGY_LISTING.map(([id, name]) => `${id}\\t${name}\\n`).join('')}'\n`, { mode: 0o755 });
  const hook = path.join(dir, 'hook.js');
  await fs.writeFile(hook, `process.env.WHEELCHAIR_AGY = ${JSON.stringify(fake)};\n`);
  const context = await setup({ env: { NODE_OPTIONS: `--require=${hook}` } });
  try {
    if (saved) await fs.writeFile(path.join(context.state, 'agy-models.json'), JSON.stringify({ at: Date.now() / 1000 - age, models: saved }));
    context.agyRuns = () => fs.readFile(log, 'utf8').then((text) => text.split('\n').filter(Boolean).length, () => 0);
    await work(context);
  } finally { await close(context); }
}

const putGemini = (context, slot, model, effort) => api(context, '/settings/models', { method: 'PUT', body: { provider: 'gemini', slot, model, ...(effort ? { effort } : {}) } });
const putThirdParty = (context, slot, model, effort) => api(context, '/settings/models', { method: 'PUT', body: { provider: 'gemini-third-party', slot, model, ...(effort ? { effort } : {}) } });

test('a Google model save normalizes level suffixes and refuses levels the model lacks', async () => {
  // Over 30 seconds old: a save must check the saved list without refreshing it.
  await withAgy({ age: 100 }, async (context) => {
    const before = await fs.readFile(context.models, 'utf8').catch(() => '');
    for (const [fn, model, effort, detail] of [
      [putGemini, 'gemini-3.8-flash-high', 'max', 'gemini-3.8-flash has no max level; it has low, medium, high'],
      [putGemini, 'gemini-3.8-flash', 'xhigh', 'gemini-3.8-flash has no xhigh level; it has low, medium, high'],
      [putGemini, 'gemini-minimal', 'high', 'gemini-minimal takes no effort'],
      [putGemini, 'orchestrator', 'high', 'model does not belong to this Antigravity entry'],
      [putGemini, 'gpt-oss-120b-medium', undefined, 'model does not belong to this Antigravity entry'],
      [putGemini, 'claude-sonnet-4', undefined, 'model does not belong to this Antigravity entry'],
      [putThirdParty, 'gemini-3.8-flash', 'low', 'model does not belong to this Antigravity entry'],
    ]) {
      const refused = await fn(context, 'heavy', model, effort);
      assert.equal(refused.status, 400);
      assert.equal(refused.body.detail, detail);
    }
    assert.equal(await fs.readFile(context.models, 'utf8').catch(() => ''), before);
    assert.equal(await fs.readFile(context.models + '.v2', 'utf8').catch(() => ''), '');
    assert.equal(await context.agyRuns(), 0);
    const pinned = async (key, slot) => (await fs.readFile(context.models + '.v2', 'utf8')).split('\n').find((line) => line.startsWith(`${key}.${slot} =`));
    for (const [fn, key, model, effort, line] of [
      [putGemini, 'gemini', 'gemini-3.8-flash-low', undefined, 'gemini-3.8-flash @low'],
      [putGemini, 'gemini', 'gemini-3.8-flash-low', 'high', 'gemini-3.8-flash @high'],
      [putGemini, 'gemini', 'gemini-minimal', undefined, 'gemini-minimal'],
      [putThirdParty, 'gemini-third-party', 'gpt-oss-120b-medium', undefined, 'gpt-oss-120b-medium'],
      [putGemini, 'gemini', 'gemini-9-high', 'max', 'gemini-9-high @max'],
    ]) {
      assert.equal((await fn(context, 'heavy', model, effort)).status, 200, model);
      assert.equal(await pinned(key, 'heavy'), `${key}.heavy = ${line}`);
    }
    assert.equal(await context.agyRuns(), 0);
  });
});

async function subLeadLayers(context, attempt) {
  const made = await thread(context, { cli: 'codex', project: `/tmp/levels-${attempt}` });
  const sub = await machinePost(context, '/machine/session', { calling_session: made.sessions[0].name, action: 'start', role: 'sub-lead', cli: 'codex', attempt_id: attempt });
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  return { lead: context.machine.sessions.get(made.sessions[0].name).role_layers, sub: context.machine.sessions.get(sub.body.session.name).role_layers };
}

const TOP_LEVEL = "On Antigravity, a tier's highest listed level is its highest effort: once a worker ran there, or the model takes no effort, the next step moves tier if a higher tier is allowed; otherwise report the task blocked.";

test('a sub-lead is told each Antigravity tier’s levels only when Antigravity can take workers', async () => {
  await withAgy({ age: 100 }, async (context) => {
    await fs.writeFile(context.models, 'gemini.light = none\ngemini.standard = gemini-3.8-flash-medium\ngemini.heavy = gemini-minimal\ngemini.critical = gemini-9 @high\n');
    const layers = await subLeadLayers(context, 'on');
    const expected = [
      'Antigravity Standard: gemini-3.8-flash, levels low, medium, high, set to medium',
      'Antigravity Heavy: gemini-minimal, takes no effort, set to CLI default',
      'Antigravity Critical: gemini-9, levels unknown, set to high',
      TOP_LEVEL,
    ].join('\n');
    const escalation = settings.escalationSentences(settings.defaults().escalation).join('\n');
    assert.ok(layers.sub.includes(`Escalation rules from Settings:\n${escalation}\n${expected}`), layers.sub);
    assert.doesNotMatch(layers.sub, /Antigravity Light:/);
    assert.doesNotMatch(layers.lead, /Antigravity/);
    assert.equal(await context.agyRuns(), 0, 'a list under an hour old is not refreshed');

    await api(context, '/settings/harnesses/gemini', { method: 'PUT', body: { enabled: false } });
    assert.doesNotMatch((await subLeadLayers(context, 'off')).sub, /Antigravity/);
    await api(context, '/settings/harnesses/gemini', { method: 'PUT', body: { enabled: true } });
    assert.match((await subLeadLayers(context, 'back')).sub, /Antigravity Standard:/);
    await api(context, '/settings/balancing', { method: 'PUT', body: { worker_order: ['gpt', 'claude'] } });
    assert.doesNotMatch((await subLeadLayers(context, 'unordered')).sub, /Antigravity/);
    assert.equal((await api(context, '/settings')).body.escalation_text, escalation);
  });
});

test('a sub-lead start refreshes an Antigravity list over an hour old', async () => {
  const stale = [{ value: 'gemini-3.8-flash', label: 'Flash', efforts: ['low', 'medium'] }];
  await withAgy({ age: 4000, saved: stale }, async (context) => {
    const layers = await subLeadLayers(context, 'stale');
    assert.match(layers.sub, /Antigravity Light: gemini-3\.8-flash, levels low, medium, high, set to low/);
    assert.equal(await context.agyRuns(), 1);
  });
});

test('a sub-lead start reuses a recent list even when its first pinned model is unlisted', async () => {
  const saved = [{ value: 'other-model', label: 'Other', efforts: [] }];
  await withAgy({ age: 120, saved }, async (context) => {
    await fs.writeFile(context.models, 'gemini.light = gemini-9\n');
    const layers = await subLeadLayers(context, 'recent-unlisted');
    assert.match(layers.sub, /Antigravity Light: gemini-9, levels unknown/);
    assert.equal(await context.agyRuns(), 0);
  });
});

test('an Antigravity scout is named by its member id only when the list has it', async () => {
  await withAgy({}, async (context) => {
    context.machine.status.agy = { installed: true, logged_in: true };
    context.machine.status.accounts.push({ id: 'default-gemini', cli: 'agy', logged_in: true });
    const start = async (attempt, light) => {
      await fs.writeFile(context.models, `gemini.light = ${light}\ngemini.standard = gemini-3.8-flash @medium\n`);
      await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gemini'] } });
      const made = await api(context, '/threads', { method: 'POST', body: { project: `/tmp/scout-${attempt}`, cli: 'agy' } });
      const lead = made.body.sessions[0];
      assert.equal(lead.provider, 'gemini', JSON.stringify(made.body));
      const sub = await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', cli: 'agy', attempt_id: attempt });
      assert.equal(sub.status, 200, JSON.stringify(sub.body));
      return { lead: context.machine.sessions.get(lead.name).role_layers, sub: context.machine.sessions.get(sub.body.session.name).role_layers };
    };
    const listed = await start('listed', 'gemini-3.8-flash @low');
    assert.match(listed.lead, /Scout model for code reading: gemini-3\.8-flash-low\./);
    assert.match(listed.sub, /Scout for bigger worker changes \(200 to 800 lines\): gemini-3\.8-flash-medium\./);
    for (const [attempt, pin, named] of [
      ['unlisted-level', 'gemini-3.8-flash @xhigh', 'gemini-3\\.8-flash'],
      ['no-effort', 'gemini-3.8-flash', 'gemini-3\\.8-flash'],
      ['unlisted-model', 'gemini-9 @low', 'gemini-9'],
      ['single', 'gemini-minimal @low', 'gemini-minimal'],
    ]) assert.match((await start(attempt, pin)).lead, new RegExp(`Scout model for code reading: ${named}\\.`), attempt);
  });
});

test('role tiers, ladders and legacy notice normalize and compare cells', () => {
  const base = settings.defaults();
  const normalized = settings.normalize({ other_agents: { lead: 'critical', mapper: 'bad', unknown: 'light' }, provider_orders: { lead: ['gpt', 'any'], reviewer: ['any'], unknown: 'lead' } });
  assert.equal(normalized.other_agents.lead, 'critical');
  assert.equal(normalized.other_agents.mapper, 'standard');
  assert.equal(normalized.other_agents.unknown, undefined);
  assert.deepEqual(normalized.provider_orders.lead, ['gpt', 'any']);
  assert.equal(normalized.provider_orders.reviewer, 'worker');
  assert.equal(settings.validProviderOrder(['any'], { allowAny: true }), true);
  assert.equal(settings.validProviderOrder(['gpt', 'gpt']), false);
  assert.equal(settings.validProviderOrder(['any']), false);
  for (const p of Object.keys(base.harnesses)) base.harnesses[p] = p === 'gpt';
  const cells = { gpt: { lead: { model: 'old', effort: 'high' }, 'sub-lead': { model: 'old', effort: 'high' }, heavy: { model: 'new', effort: 'high' }, light: null } };
  assert.equal(settings.legacyLeadDiffs(base, cells).length, 1);
  base.other_agents['sub-lead'] = 'light';
  assert.equal(settings.legacyLeadDiffs(base, cells).length, 2);
  base.lead_tier_notice_dismissed = true;
  assert.deepEqual(settings.legacyLeadDiffs(base, cells), []);
});

test('role preferences round trip and validate before dismissing the notice', async () => {
  await withContext(async c => {
    const put = body => api(c, '/settings/preferences', { method: 'PUT', body });
    const initial = (await api(c, '/settings')).body;
    assert.equal(initial.lead_tier_notice_dismissed, false);
    assert.deepEqual(initial.legacy_lead_diffs, []);
    const other_agents = Object.fromEntries(Object.keys(initial.other_agents).map((role, i) => [role, ['light', 'standard', 'heavy', 'critical'][i % 4]]));
    const provider_orders = Object.fromEntries(Object.keys(initial.provider_orders).map(role => [role, ['lead', 'sub-lead', 'assistant', 'project-lead'].includes(role) ? ['gpt', 'any'] : ['gpt', 'claude']]));
    const saved = await put({ other_agents, provider_orders, lead_tier_notice_dismissed: false });
    assert.equal(saved.status, 200); assert.deepEqual(saved.body.other_agents, other_agents); assert.deepEqual(saved.body.provider_orders, provider_orders); assert.equal(saved.body.lead_tier_notice_dismissed, false);
    const got = (await api(c, '/settings')).body;
    assert.deepEqual(got.other_agents, other_agents); assert.deepEqual(got.provider_orders, provider_orders); assert.equal(got.lead_tier_notice_dismissed, false);
    for (const body of [{ other_agents: [] }, { other_agents: { unknown: 'light' } }, { other_agents: { mapper: 'bad' } }, { provider_orders: [] }, { provider_orders: { unknown: 'lead' } }, { provider_orders: { reviewer: ['any'] } }, { provider_orders: { reviewer: [] } }]) assert.equal((await put(body)).status, 400, JSON.stringify(body));
    assert.equal((await api(c, '/settings')).body.lead_tier_notice_dismissed, false);
  });
});

test('notice dismissal follows successful model and role saves', async () => {
  await withContext(async c => {
    await fs.writeFile(c.models, 'this is malformed\n');
    const save = () => api(c, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'light', model: 'gpt-6-sol' } });
    assert.equal((await save()).status, 400);
    assert.equal((await api(c, '/settings')).body.lead_tier_notice_dismissed, false);
    await fs.unlink(c.models);
    assert.equal((await save()).status, 200);
    assert.equal((await api(c, '/settings')).body.lead_tier_notice_dismissed, true);
  });
  await withContext(async c => {
    assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { other_agents: { mapper: 'heavy' } } })).status, 200);
    assert.equal((await api(c, '/settings')).body.lead_tier_notice_dismissed, true);
  });
});

test('heads-up switch dismisses only an empty legacy notice', async () => {
  for (const legacy of [false, true]) {
    await withContext(async c => {
      if (legacy) await fs.writeFile(c.models, 'gpt.lead = legacy-model\n');
      const before = (await api(c, '/settings')).body;
      assert.equal(before.lead_tier_notice_dismissed, false);
      assert.equal(before.legacy_lead_diffs.length > 0, legacy);
      const switched = await api(c, '/settings/models/heads-up', { method: 'POST', body: { action: 'switch', tier: 'heavy', model: 'custom-heavy' } });
      assert.equal(switched.status, 200);
      const after = (await api(c, '/settings')).body;
      assert.equal(after.lead_tier_notice_dismissed, !legacy);
      if (!legacy) assert.deepEqual(after.legacy_lead_diffs, []);
      else assert.ok(after.legacy_lead_diffs.length > 0);
      const saved = JSON.parse(await fs.readFile(path.join(c.state, 'settings.json'), 'utf8'));
      assert.equal(saved.lead_tier_notice_dismissed, !legacy);
    });
  }
});

test('legacy lead comparisons include effort and distinct sub-lead cells', () => {
  const value = settings.defaults();
  for (const p of Object.keys(value.harnesses)) value.harnesses[p] = p === 'gpt';
  const same = { model: 'm', effort: 'high' }, different = { model: 'm', effort: 'low' };
  const cells = { gpt: { lead: same, 'sub-lead': same, heavy: different, light: different }, claude: { lead: same, heavy: different } };
  assert.deepEqual(settings.legacyLeadDiffs(value, cells).map(d => d.role), ['lead']);
  cells.gpt['sub-lead'] = different;
  assert.deepEqual(settings.legacyLeadDiffs(value, cells).map(d => d.role), ['lead']);
  cells.gpt['sub-lead'] = { model: 'other', effort: 'high' };
  assert.deepEqual(settings.legacyLeadDiffs(value, cells).map(d => d.role), ['lead', 'sub-lead']);
  cells.gpt['sub-lead'] = same; value.other_agents['sub-lead'] = 'light';
  assert.deepEqual(settings.legacyLeadDiffs(value, cells).map(d => d.role), ['lead', 'sub-lead']);
});

test('settings revisions track successful writes by domain and change on hub restart', async () => {
  await withContext(async (context) => {
    const revision = async () => (await api(context, '/settings/revision')).body;
    const initial = await revision();
    assert.deepEqual(Object.keys(initial).sort(), ['diagram', 'linear', 'settings', 'shared_keys', 'updates']);
    for (const token of Object.values(initial)) assert.match(token, /^[0-9a-f]{12}:0$/);
    const boot = initial.settings.split(':')[0];
    assert.deepEqual(initial, { settings: `${boot}:0`, diagram: `${boot}:0`, shared_keys: `${boot}:0`, updates: `${boot}:0`, linear: `${boot}:0` });
    let seq = 0;
    for (const [route, method, body] of [
      ['/settings/preferences', 'PUT', { codex_mode: 'unrestricted' }],
      ['/settings/models/heads-up', 'POST', { action: 'skip', model: 'gpt-6-astra' }],
      ['/settings/models/heads-up', 'POST', { action: 'reset' }],
    ]) {
      assert.equal((await api(context, route, { method, body })).status, 200);
      assert.deepEqual(await revision(), { ...initial, settings: `${boot}:${++seq}` });
    }
    for (const action of ['save', 'remove']) {
      context.machine.sharedKeysReplies[action] = { status: 409, body: { error: 'conflict' } };
      assert.equal((await api(context, `/shared-keys/${action}`, { method: 'POST', body: {} })).status, 409);
      assert.equal((await revision()).shared_keys, `${boot}:${action === 'save' ? 0 : 1}`);
      context.machine.sharedKeysReplies[action] = { status: 200, body: {} };
      assert.equal((await api(context, `/shared-keys/${action}`, { method: 'POST', body: {} })).status, 200);
      assert.deepEqual(await revision(), { settings: `${boot}:${seq}`, diagram: `${boot}:0`, shared_keys: `${boot}:${action === 'save' ? 1 : 2}`, updates: `${boot}:0`, linear: `${boot}:0` });
    }
    const { Hub } = require('../app/hub.js');
    const restarted = new Hub({ stateDir: context.state, codeVersion: '' });
    assert.notEqual(restarted.settingsRevisions().settings.split(':')[0], boot);
  });
});

test('Projects gets its saved settings without building the full settings response', async () => {
  const { invokeSettings } = require('../app/routes.js');
  const stored = {
    saved_dirs: [{ machine: 'hub', path: '/tmp/visible', name: 'Visible' }],
    disconnected_projects: [{ machine: 'hub', path: '/tmp/hidden' }],
    default_project_folder: '/tmp',
    multi_repo_projects: [],
    project_verification: { '/tmp/visible': 'quick' },
    project_repo_law: { '/tmp/visible': 'AGENTS.md' },
    project_base_branch: { '/tmp/visible': 'dev' },
    project_pr_ci_wait: { '/tmp/visible': 'wait' },
    project_ci_seen: { '/tmp/visible': true },
  };
  // This route needs only a settings read and a revision, even on a cold load.
  const hub = {
    state: { settings: async () => stored },
    settingsRevisions: () => ({ settings: 'boot:1' }),
  };
  const result = await invokeSettings(hub, 'GET', '/projects');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { settings_revision: 'boot:1', ...stored });
});

test('chat account labels require only the saved settings', async () => {
  const { invokeSettings } = require('../app/routes.js');
  const hub = { state: { settings: async () => null } };
  const result = await invokeSettings(hub, 'GET', '/account-names');
  assert.equal(result.status, 200);
  assert.ok(result.body.accounts.length);
  for (const account of result.body.accounts) {
    assert.deepEqual(Object.keys(account).sort(), ['display_name', 'id']);
    assert.ok(account.display_name);
  }
});

test('settings snapshot keeps the revision from before describe starts', async () => {
  const { Hub } = require('../app/hub.js');
  const { invokeSettings } = require('../app/routes.js');
  const usage = require('../app/usage.js');
  const hub = new Hub({ stateDir: await makeTemp('revision-snapshot-'), codeVersion: '' });
  await hub.state.init();
  const originalDescribe = settings.describe;
  const originalAccounts = usage.machineAccounts;
  const before = hub.settingsRevisions().settings;
  settings.describe = async () => {
    await settings.update(hub, (value) => { value.codex_mode = 'unrestricted'; });
    return {};
  };
  usage.machineAccounts = async () => ({});
  try {
    const result = await invokeSettings(hub, 'GET', '');
    assert.equal(result.body.settings_revision, before);
    assert.notEqual(hub.settingsRevisions().settings, before);
  } finally {
    settings.describe = originalDescribe;
    usage.machineAccounts = originalAccounts;
  }
});

test('multi-repo projects persist and template scopes include only current groups', async () => {
  await withContext(async context => {
    const hub = { state: new State(context.state) };
    const group = { id: '123456abcdef', name: 'Suite', machine: 'hub', repos: [{ alias: 'one', path: '/one' }, { alias: 'two', path: '/two' }], primary: 'one' };
    await settings.createMultiRepoProject(hub, group);
    const saved = JSON.parse(await fs.readFile(path.join(context.state, 'settings.json'), 'utf8'));
    assert.deepEqual(saved.multi_repo_projects, [group]);
    assert.deepEqual(await settings.listMultiRepoProjects(hub), [group]);
    assert.equal(require('../app/state.js').normalizeProjectPath('multi:123/'), 'multi:123/');
    await fs.writeFile(path.join(context.state, 'projects.json'), JSON.stringify(['/tmp/project', 'multi:old']));
    const created = await api(context, '/settings/templates', { method: 'POST', body: workerTemplate('Group', 'multi:123456abcdef') });
    assert.equal(created.status, 201);
    await api(context, `/settings/templates/${created.body.id}`, { method: 'PUT', body: { in_use: true } });
    const snapshot = await api(context, '/settings');
    assert.ok(snapshot.body.projects.includes('multi:123456abcdef'));
    assert.ok(!snapshot.body.projects.includes('multi:old'));
    assert.equal(snapshot.body.templates.find(t => t.id === created.body.id).in_use, true);
    await settings.deleteMultiRepoProject(hub, group.id);
    const after = await api(context, '/settings');
    assert.ok(!after.body.projects.includes('multi:123456abcdef'));
    const preserved = after.body.templates.find(t => t.id === created.body.id);
    assert.equal(preserved.scope, 'multi:123456abcdef');
    assert.equal(preserved.in_use, true);
    assert.equal(preserved.scope_missing, true);
  });
});

test('multi-repo helpers validate inputs and agent command payloads', () => {
  const multi = require('../app/multi-repo.js');
  const spec = multi.normalizeMultiRepoInput({ name: '  Example ', repos: [{ path: '/a/service' }, { path: '/b/service' }] });
  assert.deepEqual(spec, { name: 'Example', primary: 'service', repos: [{ alias: 'service', path: '/a/service' }, { alias: 'service-2', path: '/b/service' }] });
  assert.equal(multi.normalizeMultiRepoInput({ name: 'X', repos: [{ path: '/a/service' }, { alias: 'service', path: '/b' }] }).repos[0].alias, 'service-2');
  assert.throws(() => multi.normalizeMultiRepoInput({ ...spec, repos: [{ alias: 'A', path: '/a' }, { alias: 'a', path: '/b' }] }));
  const thread = { project: 'multi:123', worktree: '/workspace', primary_worktree: '/workspace/service', multi_repo: { ...spec, repos: spec.repos.map(r => ({ ...r, default_branch: 'main' })) } };
  assert.equal(multi.primaryRepo(thread).worktree, '/workspace/service');
  assert.equal(multi.primaryRepo(thread).path, '/a/service');
  const git = require('../app/wc.js').gitRequest('commit', ['--repo', 'service', '--paths', 'file', '--message', 'change']);
  assert.equal(git.body.repo, 'service');
  for (const flag of ['-m', '--message']) {
    const literal = require('../app/wc.js').gitRequest('commit', ['--paths', 'a', flag, '--repo']);
    assert.equal(literal.body.message, '--repo'); assert.equal(Object.hasOwn(literal.body, 'repo'), false);
  }
  assert.deepEqual(git.body.args, []);
  assert.throws(() => require('../app/wc.js').gitRequest('worktree-remove', ['--repo', 'service']));
  const card = require('../app/card.js');
  const done = { title: 'Done', can_do: [], left_as_is: [], prs: [{ repo: 'service', pr_url: 'https://github.com/a/b/pull/1', head: 'a'.repeat(40) }] };
  assert.equal(card.validate('done', done, 'lead').ok, true);
  assert.equal(card.validate('done', { ...done, head: 'a'.repeat(40) }, 'lead').ok, false);
});

test('diff size limits workspace members and accepts hyphen aliases', async () => {
  const { execFileSync } = require('node:child_process'); const dir = await makeTemp('diff-members-');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
  for (const name of ['--web', '--tricky', 'other', 'unrelated']) {
    const repo = path.join(dir, name); await fs.mkdir(repo); git(repo, 'init', '-q'); git(repo, 'config', 'user.email', 'test@example.com'); git(repo, 'config', 'user.name', 'Test');
    await fs.writeFile(path.join(repo, 'file'), 'first\n'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'base');
    if (name !== 'unrelated') { git(repo, 'branch', 'feature'); await fs.writeFile(path.join(repo, 'file'), 'first\nsecond\n'); git(repo, 'commit', '-qam', 'worker'); git(repo, 'branch', 'worker'); }
  }
  const wc = path.resolve(__dirname, '../app/wc.js'); const env = { ...process.env, WHEELCHAIR_PRIMARY_WORKTREE: path.join(dir, '--web'), WHEELCHAIR_REPOS: '--web,--tricky,other' };
  const run = (...args) => JSON.parse(execFileSync('node', [wc, 'diff', 'size', 'feature', 'worker', ...args], { cwd: dir, env, encoding: 'utf8' }));
  assert.equal(run().lines, 3); assert.equal(run('--repo', '--web').lines, 1); assert.equal(run('--repo=--web').lines, 1);
  assert.equal(run('--repo', '--tricky').band, 'scout'); assert.equal(run('--repo', '--tricky', '--tricky').band, 'self');
  assert.throws(() => run('--repo', '--web', '--repo', 'other'));
  delete env.WHEELCHAIR_REPOS; assert.equal(run().lines, 3);
  const { gitRequest } = require('../app/wc.js'); assert.equal(gitRequest('fetch', ['--repo', '--web', 'origin']).body.repo, '--web'); assert.equal(gitRequest('fetch', ['--repo=-foo', 'origin']).body.repo, '-foo');
  const flagAlias = gitRequest('fetch', ['--repo', '--repo', 'origin']).body;
  assert.equal(flagAlias.repo, '--repo'); assert.deepEqual(flagAlias.args, ['origin']);
  assert.throws(() => gitRequest('fetch', ['--repo', 'first', '--repo', 'second']));
});

test('auto-update preferences default, normalize and validate', async () => {
  assert.deepEqual(settings.defaults().auto_update, { enabled: false, channel: 'release' });
  assert.deepEqual(settings.normalize({ auto_update: { enabled: 'yes', channel: 'bad' } }).auto_update, { enabled: false, channel: 'release' });
  await withContext(async context => {
    for (const auto_update of [{ other: true }, { enabled: 'yes' }, { channel: 'bad' }, []]) assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { auto_update } })).status, 400);
    const revision = (await api(context, '/settings/revision')).body.updates;
    assert.deepEqual((await api(context, '/settings/preferences', { method: 'PUT', body: { auto_update: { enabled: true, channel: 'main' } } })).body.auto_update, { enabled: true, channel: 'main' });
    assert.notEqual((await api(context, '/settings/revision')).body.updates, revision);
  });
});

// The compaction providers and their bounds come from the connector manifests.
const compactors = () => settings.compactionConnectors();
const defaultLimits = () => Object.fromEntries(compactors().map((m) => [m.provider, m.settings.compaction.defaultLimit]));

test('compaction limits default from the manifests and normalize keeps only null or in-range integers', () => {
  const [first, second, third] = compactors().map((m) => m.provider);
  const { min, max } = compactors()[0].settings.compaction;
  assert.deepEqual(settings.defaults().compaction_limits, defaultLimits());
  assert.ok(compactors().some((m) => m.settings.compaction.defaultLimit !== null));
  const kept = (limit) => settings.normalize({ compaction_limits: { [first]: limit } }).compaction_limits[first];
  for (const good of [null, min, min + 1, max]) assert.equal(kept(good), good);
  for (const bad of [min - 1, max + 1, min + 0.5, String(min), true, NaN, {}, undefined]) assert.equal(kept(bad), compactors()[0].settings.compaction.defaultLimit, String(bad));
  for (const saved of [{}, { compaction_limits: null }, { compaction_limits: 'x' }, { compaction_limits: [min] }]) assert.deepEqual(settings.normalize(saved).compaction_limits, defaultLimits());
  const partial = settings.normalize({ compaction_limits: { [second]: min, nobody: min } }).compaction_limits;
  assert.deepEqual(partial, { ...defaultLimits(), [second]: min });
  assert.ok(third && Object.hasOwn(partial, third));
});

test('compaction limits save partially through preferences and refuse bad values', async () => {
  await withContext(async (context) => {
    const [first, second] = compactors().map((m) => m.provider);
    const { min, max } = compactors()[0].settings.compaction;
    const put = (compaction_limits) => api(context, '/settings/preferences', { method: 'PUT', body: { compaction_limits } });
    const read = async () => (await api(context, '/settings')).body.compaction_limits;
    assert.deepEqual(await read(), defaultLimits());
    const one = await put({ [first]: min });
    assert.equal(one.status, 200);
    assert.deepEqual(one.body.compaction_limits, { ...defaultLimits(), [first]: min });
    const two = await put({ [second]: max });
    const expected = { ...defaultLimits(), [first]: min, [second]: max };
    assert.deepEqual(two.body.compaction_limits, expected);
    assert.deepEqual(await read(), expected);
    // A save of something else leaves the limits alone.
    assert.deepEqual((await api(context, '/settings/preferences', { method: 'PUT', body: { tool_steps: 'hide' } })).body.compaction_limits, expected);

    for (const body of [null, [], [min], 'x', 5]) {
      const refused = await put(body);
      assert.equal(refused.status, 400, JSON.stringify(body));
      assert.equal(refused.body.detail, 'compaction_limits must be an object');
    }
    const unknown = await put({ nobody: min });
    assert.equal(unknown.status, 400);
    assert.equal(unknown.body.detail, 'compaction_limits.nobody is not a setting');
    for (const bad of [min - 1, max + 1, min + 0.5, String(min), true, 'NaN', {}]) {
      // The valid first key must not be saved when a later one is refused.
      const refused = await put({ [first]: max, [second]: bad });
      assert.equal(refused.status, 400, JSON.stringify(bad));
      assert.equal(refused.body.detail, `compaction_limits.${second} must be null or an integer from ${compactors()[1].settings.compaction.min} to ${compactors()[1].settings.compaction.max}`);
    }
    assert.deepEqual(await read(), expected);
    assert.equal((await put({ [first]: null })).body.compaction_limits[first], null);
    assert.deepEqual(await read(), { ...expected, [first]: null });
  });
});

test('command expiry setting schema and preferences API', async () => {
  assert.equal(settings.defaults().command_expiry_minutes, 60);
  for (const value of [15, 30, 60, 240, 1440, 0]) assert.equal(settings.normalize({ command_expiry_minutes: value }).command_expiry_minutes, value);
  for (const value of [null, '60', 1, -1]) assert.equal(settings.normalize({ command_expiry_minutes: value }).command_expiry_minutes, 60);
  await withContext(async c => {
    assert.equal((await api(c, '/settings')).body.command_expiry_minutes, 60);
    for (const value of [15, 30, 60, 240, 1440, 0]) {
      const result = await api(c, '/settings/preferences', { method: 'PUT', body: { command_expiry_minutes: value } });
      assert.equal(result.status, 200); assert.equal(result.body.command_expiry_minutes, value);
      assert.equal((await api(c, '/settings')).body.command_expiry_minutes, value);
    }
    const invalid = await api(c, '/settings/preferences', { method: 'PUT', body: { command_expiry_minutes: 2 } });
    assert.equal(invalid.status, 400); assert.match(JSON.stringify(invalid.body), /command_expiry_minutes must be 0, 15, 30, 60, 240, or 1440/);
    await assert.rejects(require('../app/assistant-actions.js').run({}, { action: 'setting', target: 'preferences', payload: { command_expiry_minutes: 0 } }, { source: 'assistant', allowSettings: true }), /unsupported preference key: command_expiry_minutes/);
  });
});

test('role and entry order migration persists once, preserves explicit removals and standalone pins', async () => {
  const { Hub } = require('../app/hub.js');
  const { invokeSettings } = require('../app/routes.js');
  const stateDir = await makeTemp('agy-order-migrate-');
  const prevModels = process.env.WHEELCHAIR_MODELS;
  const prevCache = process.env.WHEELCHAIR_MODELS_CACHE;
  const prevAgy = process.env.WHEELCHAIR_AGY;
  process.env.WHEELCHAIR_MODELS = path.join(stateDir, 'models');
  process.env.WHEELCHAIR_MODELS_CACHE = path.join(stateDir, 'models-cache.json');
  process.env.WHEELCHAIR_AGY = '';
  try {
    await fs.writeFile(process.env.WHEELCHAIR_MODELS_CACHE, JSON.stringify({ models: [] }));
    await fs.writeFile(process.env.WHEELCHAIR_MODELS, [
      'gemini.heavy = claude-sonnet-4 @high',
      'claude.light = claude-haiku-5-5',
      'gpt.light = gpt-6-luna',
    ].join('\n') + '\n');
    const preUpgrade = {
      harnesses: { claude: true, gpt: true, gemini: true, kimi: true, openrouter: true },
      lead_order: ['claude', 'gemini', 'any'],
      worker_order: ['gpt', 'claude', 'gemini', 'kimi'],
      worker_order_seen: ['claude', 'gpt', 'gemini', 'kimi', 'openrouter'],
      provider_orders: { lead: 'lead', 'sub-lead': 'lead', assistant: 'lead', 'project-lead': 'lead', reviewer: ['gemini', 'gpt'], verifier: 'worker', mapper: ['gpt', 'claude'], designer: 'worker', researcher: 'worker' },
    };
    await fs.writeFile(path.join(stateDir, 'settings.json'), JSON.stringify(preUpgrade));
    const hub = new Hub({ stateDir, codeVersion: 'v1' });
    hub.machines = async () => ({});
    hub.allThreads = async () => [];
    const loaded = await settings.load(hub);
    assert.deepEqual(loaded.lead_order, ['claude', 'gemini-third-party', 'gemini', 'any']);
    assert.deepEqual(loaded.worker_order, ['gpt', 'claude', 'gemini-third-party', 'gemini', 'kimi']);
    assert.deepEqual(loaded.provider_orders.reviewer, ['gemini-third-party', 'gemini', 'gpt']);
    assert.deepEqual(loaded.provider_orders.mapper, ['gpt', 'claude']);
    const savedOnDisk = JSON.parse(await fs.readFile(path.join(stateDir, 'settings.json'), 'utf8'));
    assert.equal(savedOnDisk.agy_order_split, true);

    // Explicit removals survive subsequent loads and updates.
    await invokeSettings(hub, 'PUT', '/balancing', { worker_order: ['gpt', 'claude', 'gemini', 'kimi'] });
    await invokeSettings(hub, 'PUT', '/preferences', { provider_orders: { reviewer: ['gemini', 'gpt'] } });
    const reloaded = await settings.load(hub);
    assert.deepEqual(reloaded.worker_order, ['gpt', 'claude', 'gemini', 'kimi']);
    assert.deepEqual(reloaded.provider_orders.reviewer, ['gemini', 'gpt']);
    const pins = await settings.modelsCached(hub);
    assert.equal(pins.claude.light.model, 'claude-haiku-5-5');
    assert.equal(pins.gpt.light.model, 'gpt-6-luna');

    // Pre-upgrade settings without third-party pins keep existing orders intact and persist the marker once.
    const noThirdPartyDir = await makeTemp('agy-order-none-');
    process.env.WHEELCHAIR_MODELS = path.join(noThirdPartyDir, 'models');
    await fs.writeFile(process.env.WHEELCHAIR_MODELS, 'gemini.light = gemini-3.8-flash @low\n');
    await fs.writeFile(path.join(noThirdPartyDir, 'settings.json'), JSON.stringify(preUpgrade));
    const hub2 = new Hub({ stateDir: noThirdPartyDir, codeVersion: 'v1' });
    const loaded2 = await settings.load(hub2);
    assert.deepEqual(loaded2.lead_order, ['claude', 'gemini', 'any']);
    assert.deepEqual(loaded2.worker_order, ['gpt', 'claude', 'gemini', 'kimi']);
    assert.deepEqual(loaded2.provider_orders.reviewer, ['gemini', 'gpt']);
    assert.equal(JSON.parse(await fs.readFile(path.join(noThirdPartyDir, 'settings.json'), 'utf8')).agy_order_split, true);

    // Malformed pins defer the upgrade marker until fixed.
    const malformedDir = await makeTemp('agy-order-bad-');
    process.env.WHEELCHAIR_MODELS = path.join(malformedDir, 'models');
    await fs.writeFile(process.env.WHEELCHAIR_MODELS, 'bad line\n');
    await fs.writeFile(path.join(malformedDir, 'settings.json'), JSON.stringify(preUpgrade));
    const hub3 = new Hub({ stateDir: malformedDir, codeVersion: 'v1' });
    await settings.load(hub3);
    assert.equal(JSON.parse(await fs.readFile(path.join(malformedDir, 'settings.json'), 'utf8')).agy_order_split, false);
    await fs.writeFile(process.env.WHEELCHAIR_MODELS, 'gemini.heavy = claude-sonnet-4 @high\n');
    const fixed = await settings.load(hub3);
    assert.deepEqual(fixed.worker_order, ['gpt', 'claude', 'gemini-third-party', 'gemini', 'kimi']);
    assert.equal(JSON.parse(await fs.readFile(path.join(malformedDir, 'settings.json'), 'utf8')).agy_order_split, true);
  } finally {
    if (prevModels === undefined) delete process.env.WHEELCHAIR_MODELS; else process.env.WHEELCHAIR_MODELS = prevModels;
    if (prevCache === undefined) delete process.env.WHEELCHAIR_MODELS_CACHE; else process.env.WHEELCHAIR_MODELS_CACHE = prevCache;
    if (prevAgy === undefined) delete process.env.WHEELCHAIR_AGY; else process.env.WHEELCHAIR_AGY = prevAgy;
  }
});

test('first remote catalog load, remote-only custom alias write, a placement recheck per write, and restart and aside routing', async () => {
  const { Hub } = require('../app/hub.js');
  const { invokeSettings, handle } = require('../app/routes.js');
  const usage = require('../app/usage.js');
  const stateDir = await makeTemp('agy-remote-');
  const prevModels = process.env.WHEELCHAIR_MODELS;
  const prevCache = process.env.WHEELCHAIR_MODELS_CACHE;
  const prevAgy = process.env.WHEELCHAIR_AGY;
  const agyLog = path.join(stateDir, 'agy-calls');
  const fakeAgy = path.join(stateDir, 'agy');
  await fs.writeFile(fakeAgy, `#!/bin/sh\necho run >> '${agyLog}'\nexit 0\n`, { mode: 0o755 });
  process.env.WHEELCHAIR_MODELS = path.join(stateDir, 'models');
  process.env.WHEELCHAIR_MODELS_CACHE = path.join(stateDir, 'models-cache.json');
  process.env.WHEELCHAIR_AGY = fakeAgy;
  try {
    await fs.writeFile(process.env.WHEELCHAIR_MODELS_CACHE, JSON.stringify({ models: [] }));
    const hub = new Hub({ stateDir, codeVersion: 'v1' });
    await hub.state.init();
    let releaseCatalog;
    const remoteModels = [
      { value: 'remote-alias', label: 'Claude Remote', efforts: ['low', 'high'] },
      { value: 'auto', label: 'Auto', efforts: [] },
      { value: 'gpt-wrong', label: 'Gemini Wrong', efforts: [] },
    ];
    const remoteStatus = { version: 'v1', split_quotas: 1, sign_in_generation: 'gen-1', agy: { installed: true, logged_in: true }, accounts: [{ id: 'default-gemini', cli: 'agy', logged_in: true }] };
    hub.machines = async () => ({ remote: { name: 'remote' } });
    hub.allThreads = async () => [];
    hub.call = async (machine, route) => {
      assert.equal(machine, 'remote');
      if (route === '/v1/status') return remoteStatus;
      if (route === '/v1/model-catalog') return new Promise(resolve => { releaseCatalog = () => resolve({ state: 'known', models: remoteModels }); });
      throw new Error(`unexpected call ${route}`);
    };
    usage.clearCache(hub);

    // Cold first load returns immediately with loading: true and starts remote discovery.
    const cold = await invokeSettings(hub, 'GET', '/model-options');
    assert.equal(cold.status, 200);
    assert.equal(cold.body.loading, true);
    assert.deepEqual(cold.body.model_options['gemini-third-party'], []);
    for (let i = 0; i < 20 && !releaseCatalog; i++) await new Promise(r => setImmediate(r));
    assert.ok(releaseCatalog, 'expected remote catalog request');
    releaseCatalog();
    await new Promise(r => setTimeout(r, 20));

    const warm = await invokeSettings(hub, 'GET', '/model-options');
    assert.equal(warm.status, 200);
    assert.equal(warm.body.loading, false);
    assert.deepEqual(warm.body.model_options['gemini-third-party'], [{ value: 'remote-alias', label: 'Claude Remote', efforts: ['low', 'high'] }]);
    assert.ok(!warm.body.model_options.gemini.some(m => ['remote-alias', 'auto', 'gpt-wrong'].includes(m.value)));

    // Every accepted settings write schedules its own placement recheck. retryWaiting asks for
    // the thread lock once per waiting session, so a waiting session's lock requests count rechecks.
    const waitingId = 'waitingretry';
    let placementRetries = 0;
    const realWithThread = hub.withThread;
    hub.allThreads = async () => [{ id: waitingId, sessions: [{ name: `wc-${waitingId}-worker`, role: 'worker', live: true, status: 'waiting', created_at: '2026-12-09T00:00:00Z' }] }];
    hub.withThread = function (id, operation) {
      if (id !== waitingId) return realWithThread.call(this, id, operation);
      placementRetries++;
      return Promise.resolve();
    };
    const afterPlacementRetry = async (label, write) => {
      const before = placementRetries;
      const result = await write();
      const deadline = Date.now() + 5000;
      while (placementRetries === before && Date.now() < deadline) await new Promise(r => setTimeout(r, 10));
      assert.equal(placementRetries, before + 1, `expected one placement recheck after the ${label} write`);
      return result;
    };

    // Write validation uses authenticated observed remote catalog and derives --catalog-name server-side without invoking local agy.
    await assert.rejects(() => invokeSettings(hub, 'PUT', '/models', { provider: 'gemini', slot: 'standard', model: 'remote-alias' }), err => err.status === 400);
    await assert.rejects(() => invokeSettings(hub, 'PUT', '/models', { provider: 'gemini-third-party', slot: 'standard', model: 'remote-alias', effort: 'max' }), err => err.status === 400);
    const saved = await afterPlacementRetry('model', () => invokeSettings(hub, 'PUT', '/models', { provider: 'gemini-third-party', slot: 'standard', model: 'remote-alias-low' }));
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.models['gemini-third-party'].standard, { model: 'remote-alias', effort: 'low' });
    const v2 = await fs.readFile(process.env.WHEELCHAIR_MODELS + '.v2', 'utf8');
    assert.match(v2, /gemini-third-party\.standard = remote-alias @low/);
    assert.match(v2, /# catalog-name \{"provider":"gemini-third-party","slot":"standard","name":"Claude Remote"\}/);
    assert.equal(await fs.readFile(agyLog, 'utf8').catch(() => ''), '');

    // Balancing and preference writes each recheck waiting placement too.
    await afterPlacementRetry('balancing', () => invokeSettings(hub, 'PUT', '/balancing', { margin: 7 }));
    await afterPlacementRetry('preference', () => invokeSettings(hub, 'PUT', '/preferences', { provider_orders: { reviewer: ['gemini-third-party'] } }));
    hub.withThread = realWithThread;
    delete hub.allThreads;

    const dispatchTo = (target) => async (method, urlPath, body) => {
      const { Readable } = require('node:stream');
      const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
      req.method = method;
      let status, out;
      const res = { setHeader() {}, writeHead(code) { status = code; }, end(json) { out = JSON.parse(json); } };
      try { await handle(target, req, res, new URL('http://localhost/wheelchair/api' + urlPath), false); }
      catch (error) { return { status: error.status, error: error.message }; }
      return { status, body: out };
    };

    // Through the real hub: a stopped legacy Antigravity lead with no model evidence. The request's
    // quota_pool reaches restart validation, and both refusals leave the stopped lead and its input alone.
    const realDispatch = dispatchTo(hub);
    const legacyId = 'agylegacy0001';
    const legacyLead = { name: `wc-${legacyId}-lead`, role: 'lead', cli: 'agy', provider: 'gemini', model: 'auto', live: false, ready: false, status: 'stopped', queue: [{ id: 'q1', text: 'user follow-up', source: 'user', at: '2026-12-09T00:00:00Z' }], created_at: '2026-12-09T00:00:00Z', ended_at: '2026-12-09T00:01:00Z' };
    await hub.save({
      id: legacyId, project: '/tmp/project', machine: 'hub', cli: 'agy', provider: 'gemini', active_lead: legacyLead.name,
      worktree: `/tmp/${legacyId}`, branch: `wc/${legacyId}`, sessions: [legacyLead], cards: [], pinned: {},
      queues: { [legacyLead.name]: legacyLead.queue }, sent: [], archived: false,
      created_at: '2026-12-09T00:00:00Z', updated_at: '2026-12-09T00:01:00Z',
      asides: [
        { id: 'aside-third', provider: 'gemini', quota_pool: 'third-party', status: 'open', history: [], pending: [] },
        { id: 'aside-gemini', provider: 'gemini', quota_pool: 'gemini', status: 'open', history: [], pending: [] },
      ],
    });
    const invalidPool = await realDispatch('POST', `/threads/${legacyId}/restart`, { quota_pool: 'bogus' });
    assert.equal(invalidPool.status, 400);
    assert.match(invalidPool.error, /invalid quota_pool/);
    const missingPool = await realDispatch('POST', `/threads/${legacyId}/restart`, {});
    assert.equal(missingPool.status, 409);
    assert.match(missingPool.error, /quota_pool is required/);
    const afterRefusals = await hub.thread(legacyId);
    assert.equal(afterRefusals.sessions.length, 1);
    assert.equal(afterRefusals.sessions[0].live, false);
    assert.equal(afterRefusals.sessions[0].queue[0].text, 'user follow-up');

    // Through the real hub and asides module: Heavy follows each aside's own pool. The third-party
    // heavy cell is off and the Gemini heavy cell has its shipped default.
    const thirdAside = await realDispatch('GET', `/threads/${legacyId}/asides/aside-third`);
    assert.equal(thirdAside.status, 200);
    assert.equal(thirdAside.body.heavy_usable, false);
    const geminiAside = await realDispatch('GET', `/threads/${legacyId}/asides/aside-gemini`);
    assert.equal(geminiAside.status, 200);
    assert.equal(geminiAside.body.heavy_usable, true);

    // Stopped POST /threads/:id/restart forwards {quota_pool} as 3rd arg, while live body uses liveRestartLead.
    const calls = [];
    const threadRecord = { id: 't1', asides: [{ id: 'a1', provider: 'gemini', history: [] }] };
    const mockHub = {
      state: { settings: async () => null },
      threadSnapshot: async () => threadRecord,
      withThread: async (_id, fn) => fn(),
      thread: async () => threadRecord,
      restartLead: async (...args) => { calls.push(['stopped', args]); return { name: 'wc-t1-lead', role: 'lead', live: true }; },
      liveRestartLead: async (...args) => { calls.push(['live', args]); return { attempt_id: 'att-1', expected_lead: 'l1', state: 'pending' }; },
      allThreads: async () => [],
    };
    const dispatch = dispatchTo(mockHub);
    await dispatch('POST', '/threads/t1/restart', { quota_pool: 'third-party' });
    await dispatch('POST', '/threads/t1/restart', {});
    await dispatch('POST', '/threads/t1/restart', { expected_lead: 'l1', attempt_id: 'att-1', quota_pool: 'ignored' });
    assert.deepEqual(calls[0], ['stopped', ['t1', undefined, { quota_pool: 'third-party' }]]);
    assert.deepEqual(calls[1], ['stopped', ['t1']]);
    assert.deepEqual(calls[2], ['live', ['t1', { expected_lead: 'l1', attempt_id: 'att-1', quota_pool: 'ignored' }]]);

    // Aside GET forwards aside record to asides.model(hub, provider, 'heavy', aside).
    const asides = require('../app/asides.js');
    const origModel = asides.model;
    let modelArgs;
    asides.model = async (...args) => { modelArgs = args; return { model: 'claude-opus-4' }; };
    try {
      const asideRes = await dispatch('GET', '/threads/t1/asides/a1');
      assert.equal(asideRes.status, 200);
      assert.equal(asideRes.body.heavy_usable, true);
      assert.equal(modelArgs[1], 'gemini');
      assert.equal(modelArgs[2], 'heavy');
      assert.equal(modelArgs[3].id, 'a1');
    } finally { asides.model = origModel; }
  } finally {
    if (prevModels === undefined) delete process.env.WHEELCHAIR_MODELS; else process.env.WHEELCHAIR_MODELS = prevModels;
    if (prevCache === undefined) delete process.env.WHEELCHAIR_MODELS_CACHE; else process.env.WHEELCHAIR_MODELS_CACHE = prevCache;
    if (prevAgy === undefined) delete process.env.WHEELCHAIR_AGY; else process.env.WHEELCHAIR_AGY = prevAgy;
  }
});

test('fresh accounts take unknown weight from the manifest', () => {
  const connectors = require('../../connectors');
  const original = connectors.list;
  connectors.list = () => original().map(m => m.provider === 'gpt' ? { ...m, settings: { ...m.settings, weights: { ...m.settings.weights, unknown: 3 } } } : m);
  try {
    const resolved = require.resolve('../app/settings.js'); delete require.cache[resolved];
    const freshSettings = require('../app/settings.js');
    assert.equal(freshSettings.defaults().accounts.find(a => a.provider === 'gpt').weight, 3);
    delete require.cache[resolved];
  } finally { connectors.list = original; }
});

test('agent updates default on and preferences persist with a revision', async () => {
  const { Hub } = require('../app/hub.js');
  const { invokeSettings } = require('../app/routes.js');
  const dir = await makeTemp('agent-updates-');
  const hub = new Hub({ stateDir: dir, codeVersion: '' }); await hub.state.init();
  assert.equal((await settings.load(hub)).agent_updates.enabled, true);
  const before = hub.settingsRevisions().settings;
  const result = await invokeSettings(hub, 'PUT', '/preferences', { agent_updates: { enabled: false } });
  assert.equal(result.status, 200);
  assert.notEqual(hub.settingsRevisions().settings, before);
  const restarted = new Hub({ stateDir: dir, codeVersion: '' }); await restarted.state.init();
  assert.equal((await settings.describe(restarted)).agent_updates.enabled, false);
});

test('settings description includes harness updates', async () => {
  const c = await setup();
  try { await fs.writeFile(path.join(c.state, 'harness-updates.json'), JSON.stringify({ 'host/gpt': { finished_at: '2026-01-01T00:00:00Z', ok: false } })); const result = await api(c, '/settings'); assert.equal(result.body.harness_updates['host/gpt'].status, 'failed'); }
  finally { await close(c); }
});


test('branch routes accept known projects and pass through machine answers', async () => {
  await withContext(async context => {
    const hub = { state: new State(context.state) };
    await settings.update(hub, value => { value.saved_dirs.push({ machine: 'hub', path: '/tmp/branch-project', name: 'Branch project' }); value.project_base_branch['/tmp/branch-project'] = 'dev'; });
    const calls = [];
    context.machine.branchAnswer = (route, input) => { calls.push({ route, input }); return route === '/v1/branches' ? { status: 200, body: { default: 'main', branches: ['main', 'dev'] } } : { status: 200, body: { outcome: 'refused', code: 'exists', message: 'dev already exists.' } }; };
    const url = '/branches?machine=hub&project=%2Ftmp%2Fbranch-project';
    assert.deepEqual((await api(context, url)).body, { default: 'main', branches: ['main', 'dev'], setting: 'dev' });
    assert.deepEqual((await api(context, '/branches', { method: 'POST', body: { machine: 'hub', project: '/tmp/branch-project', name: 'dev', from: 'main' } })).body, { outcome: 'refused', code: 'exists', message: 'dev already exists.' });
    assert.equal((await api(context, '/branches?machine=hub&project=%2Ftmp%2Funknown')).status, 404);
    assert.equal((await api(context, '/branches', { method: 'POST', body: { machine: 'hub', project: '/tmp/unknown', name: 'dev' } })).status, 404);
    assert.deepEqual(calls, [{ route: '/v1/branches', input: { project: '/tmp/branch-project' } }, { route: '/v1/branches/create', input: { project: '/tmp/branch-project', name: 'dev', from: 'main' } }]);
    for (const answer of [
      { outcome: 'created', name: 'dev', commit: '0123456789012345678901234567890123456789' },
      { outcome: 'refused', code: 'invalid', message: "That isn't a valid branch name." },
      { outcome: 'refused', code: 'hidden', message: 'Names starting with wc/ are used by threads. Pick another.' },
      { outcome: 'refused', code: 'exists', message: 'dev already exists.' },
      { outcome: 'refused', code: 'source_missing', message: 'main no longer exists on GitHub.' },
      { outcome: 'refused', code: 'no_push', message: "This machine's GitHub account can't push to this repository." },
      { outcome: 'refused', code: 'rule', message: "GitHub's rules don't allow creating dev.", reason: 'remote: error: GH013: Repository rule violations found' },
      { outcome: 'refused', code: 'unreachable', message: "Couldn't reach GitHub. Nothing was created." },
    ]) {
      context.machine.branchAnswer = () => ({ status: 200, body: answer });
      assert.deepEqual((await api(context, '/branches', { method: 'POST', body: { machine: 'hub', project: '/tmp/branch-project', name: 'dev', from: 'main' } })).body, answer);
    }
    context.machine.branchAnswer = () => ({ status: 503, body: { error: 'unavailable' } });
    assert.deepEqual(await api(context, url), { status: 503, body: { error: 'unavailable', setting: 'dev' } });
    // A failed list still names the saved setting, found by the normalized path.
    const slashed = 'project=%2Ftmp%2Fbranch-project%2F';
    context.machine.branchAnswer = () => ({ status: 502, body: { error: 'ls-remote failed' } });
    assert.deepEqual(await api(context, `/branches?machine=hub&${slashed}`), { status: 502, body: { error: 'ls-remote failed', setting: 'dev' } });
    // A machine nobody is listening for: a port that was just released.
    const released = http.createServer();
    await new Promise(resolve => released.listen(0, '127.0.0.1', resolve));
    const { port } = released.address();
    await new Promise(resolve => released.close(resolve));
    const machinesPath = path.join(context.state, 'machines.json');
    const machines = await fs.readFile(machinesPath, 'utf8');
    try {
      await fs.writeFile(machinesPath, JSON.stringify({ ...JSON.parse(machines), gone: { name: 'gone', address: '127.0.0.1', port, secret: 'unused' } }));
      await settings.update(hub, value => { value.saved_dirs.push({ machine: 'gone', path: '/tmp/branch-project', name: 'Branch project' }); });
      const unreached = await api(context, `/branches?machine=gone&${slashed}`);
      assert.equal(unreached.status, 500);
      assert.equal(unreached.body.error, 'internal');
      assert.match(unreached.body.detail, /ECONNREFUSED/);
      assert.equal(unreached.body.setting, 'dev');
      const unknown = await api(context, '/branches?machine=gone&project=%2Ftmp%2Funknown');
      assert.equal(unknown.status, 404);
      assert.equal('setting' in unknown.body, false);
    } finally { await fs.writeFile(machinesPath, machines); }
  });
});
