'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { makeTemp } = require('../../test-support/run-dir');
const { startServer, getGraph, put } = require('./helpers/server');
const { needsLayout } = require('../server');
const { archivedGraph } = require('../app/threads');

function unpositionedGraph() {
  return {
    schema: 1,
    title: 'How a multi-repo thread runs',
    source: 'plan-proposal',
    source_detail: 'Plan overview',
    explanation: 'Shows the steps from workspace creation to merge.',
    nodes: [
      { id: 'create', label: 'Create one workspace per repo', kind: 'step' },
      { id: 'verify', label: 'Verify every repo', kind: 'step' },
      { id: 'merge', label: 'Merge pull requests', kind: 'step' },
    ],
    edges: [
      { id: 'e1', from: 'create', to: 'verify', label: 'primary repo' },
      { id: 'e2', from: 'verify', to: 'merge', label: 'if all ready' },
    ],
  };
}

function distinctPositions(nodes) {
  return new Set(nodes.map((n) => `${n.x},${n.y}`)).size;
}

test('needsLayout detects missing coordinates and stacked nodes without touching laid-out graphs', () => {
  assert.equal(needsLayout({ nodes: [] }), false);
  assert.equal(needsLayout({ nodes: [{ id: 'a' }] }), true);
  assert.equal(needsLayout({ nodes: [{ id: 'a', x: 0, y: 0 }] }), false);
  assert.equal(needsLayout({ nodes: [{ id: 'a', x: 10, y: 20 }, { id: 'b' }] }), true);
  assert.equal(needsLayout({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 0, y: 0 }] }), true);
  assert.equal(needsLayout({ nodes: [{ id: 'a', x: 50, y: 50 }, { id: 'b', x: 50, y: 50 }] }), true);
  assert.equal(needsLayout({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 0, y: 180 }] }), false);
});

test('card.js lays out unpositioned and clumped artifact graphs on disk, and preserves existing positions', async () => {
  const dir = await makeTemp('graph-card-layout-');
  execFileSync('git', ['init', '-q', dir]);
  const artifacts = path.join(dir, 'docs/plans/p/artifacts');
  await fs.mkdir(artifacts, { recursive: true });
  const graphFile = path.join(artifacts, 'flow.json');
  const cardFile = path.join(dir, 'card.json');
  await fs.writeFile(cardFile, JSON.stringify({ kind: 'artifact', plan: 'p', artifact: 'flow', title: 'Flow' }));
  const runCard = () => spawnSync(process.execPath, [path.resolve(__dirname, '../app/card.js'), 'artifact', cardFile], {
    cwd: dir,
    env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: '' },
    encoding: 'utf8',
  });

  // 1. Omitted x/y -> laid out and saved with distinct coordinates.
  await fs.writeFile(graphFile, JSON.stringify(unpositionedGraph(), null, 2));
  let res = runCard();
  assert.match(res.stderr, /WHEELCHAIR_SESSION_TOKEN is required/);
  let saved = JSON.parse(await fs.readFile(graphFile, 'utf8'));
  assert.equal(distinctPositions(saved.nodes), 3);
  const byId = new Map(saved.nodes.map((n) => [n.id, n]));
  assert.ok(byId.get('create').y < byId.get('verify').y);
  assert.ok(byId.get('verify').y < byId.get('merge').y);

  // 2. Custom dragged positions -> preserved untouched on a second card post.
  saved.nodes[0].x = 777;
  saved.nodes[0].y = 888;
  await fs.writeFile(graphFile, JSON.stringify(saved, null, 2));
  res = runCard();
  assert.match(res.stderr, /WHEELCHAIR_SESSION_TOKEN is required/);
  const afterPreserve = JSON.parse(await fs.readFile(graphFile, 'utf8'));
  assert.equal(afterPreserve.nodes[0].x, 777);
  assert.equal(afterPreserve.nodes[0].y, 888);

  // 3. All nodes stacked at (0, 0) -> laid out and separated.
  const stacked = unpositionedGraph();
  for (const node of stacked.nodes) { node.x = 0; node.y = 0; }
  await fs.writeFile(graphFile, JSON.stringify(stacked, null, 2));
  res = runCard();
  assert.match(res.stderr, /WHEELCHAIR_SESSION_TOKEN is required/);
  const afterStacked = JSON.parse(await fs.readFile(graphFile, 'utf8'));
  assert.equal(distinctPositions(afterStacked.nodes), 3);
});

test('viewer GET /graph lays out unpositioned disk files and supports dragging via PUT /view', async () => {
  const dir = await makeTemp('graph-get-layout-');
  const file = path.join(dir, 'docs/plans/p/artifacts/unpositioned.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(unpositionedGraph(), null, 2));
  const srv = await startServer({ open: file });
  try {
    const { hash, graph } = await getGraph(srv, file);
    assert.equal(distinctPositions(graph.nodes), 3);
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    assert.ok(byId.get('create').y < byId.get('verify').y);
    assert.ok(byId.get('verify').y < byId.get('merge').y);

    // Drag one node and persist through PUT /view.
    graph.nodes[0].x = 420;
    graph.nodes[0].y = 510;
    const putRes = await put(srv, '/view', graph, hash, file);
    assert.equal(putRes.status, 200);

    const reread = await getGraph(srv, file);
    assert.equal(reread.graph.nodes[0].x, 420);
    assert.equal(reread.graph.nodes[0].y, 510);
  } finally {
    await srv.stop();
  }
});

test('archivedGraph lays out unpositioned graphs, preserves positioned ones, and leaves forms untouched', async () => {
  const repo = await makeTemp('archived-graph-layout-');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], {
    env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 't@example.com' },
  });
  git('init', '-q', '-b', 'wc/test');
  const artifacts = path.join(repo, 'docs/plans/p/artifacts');
  await fs.mkdir(artifacts, { recursive: true });
  await fs.writeFile(path.join(artifacts, 'clumped.json'), JSON.stringify(unpositionedGraph()));
  const positioned = unpositionedGraph();
  positioned.nodes[0].x = 11; positioned.nodes[0].y = 22;
  positioned.nodes[1].x = 33; positioned.nodes[1].y = 44;
  positioned.nodes[2].x = 55; positioned.nodes[2].y = 66;
  await fs.writeFile(path.join(artifacts, 'positioned.json'), JSON.stringify(positioned));
  const form = { form: 'timeline', explanation: 'Steps.', events: [{ when: 'Now', label: 'Start' }] };
  await fs.writeFile(path.join(artifacts, 'timeline.json'), JSON.stringify(form));
  const formWithExtra = { ...form, schema: 1, nodes: [{ id: 'n1', label: 'x' }] };
  await fs.writeFile(path.join(artifacts, 'timeline-extra.json'), JSON.stringify(formWithExtra));
  git('add', '.');
  git('commit', '-q', '-m', 'add artifacts');

  const hub = {
    thread: async () => ({ archived: true, branch: 'wc/test', slug: 'p', project: repo }),
  };

  const clumped = await archivedGraph(hub, 't1', 'clumped.json', 'artifacts');
  assert.equal(distinctPositions(clumped.nodes), 3);

  const kept = await archivedGraph(hub, 't1', 'positioned.json', 'artifacts');
  assert.equal(kept.nodes[0].x, 11);
  assert.equal(kept.nodes[0].y, 22);

  const formOut = await archivedGraph(hub, 't1', 'timeline.json', 'artifacts');
  assert.deepEqual(formOut, form);

  const formExtraOut = await archivedGraph(hub, 't1', 'timeline-extra.json', 'artifacts');
  assert.deepEqual(formExtraOut, formWithExtra);
});

test('card.js refuses graph paths outside docs/plans/<plan>/(artifacts|graphs) and symlinks without modifying targets', async () => {
  const dir = await makeTemp('graph-card-boundary-');
  execFileSync('git', ['init', '-q', dir]);
  const artifacts = path.join(dir, 'docs/plans/p/artifacts');
  await fs.mkdir(artifacts, { recursive: true });
  const outside = path.join(dir, 'outside.json');
  const rawOutside = JSON.stringify(unpositionedGraph());
  await fs.writeFile(outside, rawOutside);
  await fs.symlink(outside, path.join(artifacts, 'linked.json'));

  const cardFile = path.join(dir, 'card.json');
  const runCard = async (kind, card) => {
    await fs.writeFile(cardFile, JSON.stringify({ kind, ...card }));
    return spawnSync(process.execPath, [path.resolve(__dirname, '../app/card.js'), kind, cardFile], {
      cwd: dir,
      env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: '' },
      encoding: 'utf8',
    });
  };

  // Symlink escaping docs/plans/<plan>/artifacts is refused without touching target.
  const symRes = await runCard('artifact', { plan: 'p', artifact: 'linked', title: 'Linked' });
  assert.notEqual(symRes.status, 0);
  assert.match(symRes.stderr, /outside docs\/plans/);
  assert.equal(await fs.readFile(outside, 'utf8'), rawOutside);

  // Path traversal via legacy diagram graph field is refused without touching target.
  const travRes = await runCard('diagram', { plan: 'p', graph: '../../../../outside', title: 'Traversal' });
  assert.notEqual(travRes.status, 0);
  assert.match(travRes.stderr, /outside docs\/plans/);
  assert.equal(await fs.readFile(outside, 'utf8'), rawOutside);
});
