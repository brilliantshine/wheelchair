#!/usr/bin/env python3
"""R2 (remediation 1, gaps 6 and 7). Run once from the repository root."""


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def write(path, text):
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)


def once(text, old, path):
    assert text.count(old) == 1, (path, old, text.count(old))


def sub(path, old, new):
    text = read(path)
    once(text, old, path)
    write(path, text.replace(old, new))


p = 'viewer/app/routes.js'
sub(p, """    const result = await hub.client.passThrough(machine, request.method === 'GET' ? '/v1/branches' : '/v1/branches/create', 'POST', input, 120000);
    return send(response, result.status, request.method === 'GET' && result.status === 200 ? { ...result.body, setting: settings.projectBaseBranchFor(value, project) } : result.body);
""", """    if (request.method === 'POST') {
      const created = await hub.client.passThrough(machine, '/v1/branches/create', 'POST', input, 120000);
      return send(response, created.status, created.body);
    }
    // The picker names the setting even when the list fails, so every answer carries it.
    const setting = settings.projectBaseBranchFor(value, project);
    let result;
    try { result = await hub.client.passThrough(machine, '/v1/branches', 'POST', input, 120000); }
    catch (error) {
      // The body is the server's own for a thrown route error, plus the setting.
      return send(response, error.status || 500, { error: error.status ? 'app-error' : 'internal', detail: error.message || 'App route failed.', setting });
    }
    return send(response, result.status, { ...result.body, setting });
""")

p = 'viewer/pages/branch-picker.js'
sub(p, """    if (!res.ok) throw new Error(data.detail || data.error || data.message || 'http ' + res.status);
""", """    // A refusal keeps the answer: a failed branch list still names the project setting.
    if (!res.ok) throw Object.assign(new Error(data.detail || data.error || data.message || 'http ' + res.status), { data });
""")
sub(p, """    // The setting comes with the list; without the list, the settings still name it.
    async function readSetting() {
      try {
        const saved = (await request('/settings')).project_base_branch || {};
        return Object.hasOwn(saved, project) ? saved[project] : null;
      } catch (_) { return null; }
    }

""", """    // The hub sends the setting with every answer, also when the list could not be read.
""")
sub(p, """        if (!Array.isArray(answer.branches)) answer = null;
      } catch (_) { /* Said below, with Try again. */ }
      if (!answer && useSetting && !fixed) saved = await readSetting();
""", """        saved = answer.setting;
        if (!Array.isArray(answer.branches)) answer = null;
      } catch (error) { saved = error.data?.setting; /* The failure is said below, with Try again. */ }
""")
sub(p, "setting = fixed ? options.fallback : answer ? answer.setting || null : saved;",
    "setting = fixed ? options.fallback : saved || null;")

p = 'viewer/pages/projects.html'
text = read(p)
marks = ['      <section class="proj-verify" aria-labelledby="pr-ci-wait-heading">',
         '      <section class="proj-verify" aria-labelledby="base-branch-heading">',
         '      <div id="project-tools"']
for mark in marks:
    once(text, mark, p)
a, b, c = (text.index(mark) for mark in marks)
assert a < b < c
write(p, text[:a] + text[b:c] + text[a:b] + text[c:])

p = 'viewer/app/API.md'
sub(p, "`{default,branches,setting}`; `setting` is the saved branch or null. The machine is queried each time; unknown projects return 404.",
    "`{default,branches,setting}`; `setting` is the saved branch or null. Every answer for a known project carries `setting`, including a machine error (its status and body, plus `setting`) and a machine that did not answer (500 `{error,detail,setting}`). The machine is queried each time; unknown projects return 404 without it.")

p = 'viewer/test/app-settings.test.js'
sub(p, """    context.machine.branchAnswer = () => ({ status: 503, body: { error: 'unavailable' } });
    assert.deepEqual(await api(context, url), { status: 503, body: { error: 'unavailable' } });
""", """    context.machine.branchAnswer = () => ({ status: 503, body: { error: 'unavailable' } });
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
""")

p = 'viewer/test/app-new-thread.spec.js'
sub(p, "const posted = (page) =>", """// The picker takes the setting from GET /branches alone; this records any read of the settings.
function settingsReads(page) {
  const reads = [];
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/wheelchair/api/settings') reads.push(r.url()); });
  return reads;
}
const posted = (page) =>""")
sub(p, """  await saveSetting('dev');
  await open(page);
  await expect(page.getByText('Other branches couldn’t be loaded. The branch will be checked when you start.')).toBeVisible();
  await expect(startFrom(page)).toHaveText('Project default (dev)');
""", """  await saveSetting('dev');
  const reads = settingsReads(page);
  await open(page);
  await expect(page.getByText('Other branches couldn’t be loaded. The branch will be checked when you start.')).toBeVisible();
  await expect(startFrom(page)).toHaveText('Project default (dev)');
  expect(reads).toEqual([]);
""")
sub(p, """test('Start works while the list is unreadable', async ({ page }) => {
  ctx.machine.branchAnswer = () => ({ status: 502, body: { error: 'ls-remote failed' } });
  await open(page);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
""", """test('Start works while the list is unreadable', async ({ page }) => {
  ctx.machine.branchAnswer = () => ({ status: 502, body: { error: 'ls-remote failed' } });
  await saveSetting('dev');
  const reads = settingsReads(page);
  await open(page);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(startFrom(page)).toHaveText('Project default (dev)');
  expect(reads).toEqual([]);
""")

p = 'viewer/test/app-repo-law.spec.js'
sub(p, "test('single repo saves and reloads',", """test('Projects: the settings sections come in the mockups’ order', async ({ page }) => {
  await mockSettings(page); await open(page);
  await expect(page.locator('#panel-settings > section.proj-verify > h2')).toHaveText(['Verification default', 'Starting branch', 'Repo law file', 'PR checks wait']);
});
test('single repo saves and reloads',""")
