'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const read = role => fs.readFileSync(path.join(root, 'protocol/app', `${role}.md`), 'utf8');
const paragraphHas = (text, ...words) => text.split(/\n\s*\n/).some(p => words.every(word => p.includes(word)));

for (const role of ['worker', 'mapper', 'designer', 'sub-lead', 'lead', 'coordinator', 'cards']) {
  test(`${role} permits its own commands`, () => {
    assert.ok(read(role).includes('own `wc.js` and `card.js`'));
  });
}
for (const role of ['worker', 'mapper', 'designer', 'sub-lead']) {
  test(`${role} reports conflicts instead of stopping silently`, () => {
    assert.ok(paragraphHas(read(role), 'blocked', 'silently'));
  });
}
for (const role of ['reviewer', 'verifier', 'researcher']) {
  test(`${role} reports obstacles instead of stopping silently`, () => {
    assert.ok(paragraphHas(read(role), 'report', 'silently'));
  });
}
for (const role of ['worker', 'mapper', 'designer', 'sub-lead', 'reviewer', 'verifier', 'researcher']) {
  test(`${role} waits for background work in the foreground`, () => {
    assert.ok(paragraphHas(read(role), 'background', 'foreground'));
  });
}

const roles = ['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier', 'researcher'];
const leadKinds = ['offer', 'idea', 'deferred', 'question', 'approval', 'needs', 'resolve', 'post_verify', 'done', 'package_done', 'check', 'merged', 'artifact', 'file', 'stub', 'sudo', 'command', 'private_secret', 'reach', 'permit', 'retract', 'title'];
const sharedKinds = ['progress', 'image', 'message', 'result', 'lesson'];
const sections = text => [...text.matchAll(/^### `([^`]+)`$/gm)].map(match => match[1]);

test('each schema kind has one card section, in its intended file', () => {
  const shared = sections(read('cards'));
  const lead = sections(read('cards-lead'));
  const { fields, legacyKinds, roles: cardRoles } = require('../app/card.js');
  for (const kind of legacyKinds) {
    assert.ok(Object.hasOwn(fields, kind), `${kind} fields`);
    assert.ok(Object.hasOwn(cardRoles, kind), `${kind} roles`);
  }
  for (const kind of Object.keys(fields)) {
    if (legacyKinds.has(kind)) continue;
    assert.equal([...shared, ...lead].filter(item => item === kind).length, 1, kind);
  }
  assert.deepEqual([...shared].sort(), [...sharedKinds].sort());
  assert.deepEqual([...lead].sort(), [...leadKinds].sort());
});

for (const role of [...roles, 'cards']) {
  test(`${role} has no obsolete read pointer`, () => {
    assert.ok(!read(role).includes('beside this file, first'));
  });
}
for (const role of roles) {
  test(`${role} has the direct pointer fallback`, () => {
    const text = read(role);
    const fallback = text.split('\n').find(line => line.startsWith(`If you opened \`protocol/app/${role}.md\` itself by its path`));
    assert.ok(fallback && fallback.includes(`/protocol/app/${role}.md`) && fallback.includes('dropped'));
    assert.equal(fallback.includes('`repo-law.md`'), role !== 'researcher');
    assert.equal(fallback.includes('read `cards.md`'), !['reviewer', 'verifier', 'researcher'].includes(role));
    if (role === 'researcher') assert.ok(!fallback.includes('`cards.md`'));
    assert.equal(fallback.includes('`cards-lead.md`'), role === 'lead');
    assert.equal(fallback.includes('`realism.md`'), ['lead', 'sub-lead', 'reviewer', 'verifier'].includes(role));
  });
}

test('repo law paths are ordered and kept in one file', () => {
  const text = read('repo-law');
  const paths = ['`CONTRIBUTING.md`', '`.github/CONTRIBUTING.md`', '`docs/CONTRIBUTING.md`'];
  const positions = paths.map(name => text.indexOf(name));
  assert.ok(positions[0] >= 0 && positions[0] < positions[1] && positions[1] < positions[2]);
  for (const file of fs.readdirSync(path.join(root, 'protocol/app'))) {
    if (file !== 'repo-law.md' && file.endsWith('.md')) assert.ok(!fs.readFileSync(path.join(root, 'protocol/app', file), 'utf8').includes('.github/CONTRIBUTING.md'), file);
  }
});
test('verifier reports repo law gaps from the merge-base', () => {
  assert.ok(read('verifier').includes('GAP: repo law '));
  assert.ok(read('verifier').includes('merge-base'));
});
test('repo law breaks are always fixed and asides do not read it', () => {
  const always = read('realism').split('\n\n').find(p => p.includes('**Always fixed, however rare**'));
  assert.ok(always && always.includes('repo law'));
  assert.ok(!read('aside').includes('CONTRIBUTING.md'));
});

test('sub-lead uses the binding sizing command and no-scout fallback', () => {
  const text = read('sub-lead');
  assert.ok(text.includes('wc.js diff size'));
  assert.ok(text.includes('--tricky'));
  assert.match(text, /with no scout model may read a `scout`-band diff itself/);
});
test('sub-lead briefs say role rules are in starting instructions', () => {
  const text = read('sub-lead');
  assert.ok(text.includes('starting instructions, so a brief never tells it to read its role file'));
  assert.ok(text.includes('starting instructions, so the brief never tells it to read its role file'));
});
for (const role of ['worker', 'verifier']) {
  test(`${role} preserves suite exit status`, () => {
    assert.ok(read(role).includes('echo "exit $?"'));
    assert.ok(!read(role).includes('| tail'));
  });
}

test('lead finishing steps point to mergeability before done', () => {
  const text = read('lead');
  assert.ok(text.includes('## Making the pull request mergeable'));
  for (const step of [1, 8, 9]) {
    const section = text.match(new RegExp(`^### ${step}\\. [^\\n]*\\n([\\s\\S]*?)(?=^### |^## |(?![\\s\\S]))`, 'm'));
    assert.ok(section, `step ${step}`);
    assert.ok(section[1].includes('Making the pull request mergeable'), `step ${step}`);
  }
});
test('done card table lists the pushed head', () => {
  const section = read('cards-lead').split('### `done`')[1].split('### `merged`')[0];
  assert.match(section, /^\| `head` \| string \| yes \|/m);
});

test('lead.md has the Other leads on this machine section, as a standing rule', () => {
  const text = read('lead');
  const match = text.match(/^## Other leads on this machine\n([\s\S]*?)(?=^## )/m);
  assert.ok(match, 'section present');
  for (const phrase of ['lead-chat', 'Decision Log', 'PLAN.md of lead-chat', 'Decision ']) {
    assert.ok(!match[1].includes(phrase), phrase);
  }
});

test('lead.md Overlap questions covers any project, earlier chat, finished check and re-ask', () => {
  const m = read('lead').match(/^## Overlap questions\n([\s\S]*?)(?=^## )/m);
  assert.ok(m, 'section present');
  assert.ok(!m[1].includes('This project only'));
  for (const phrase of [
    'apply to a thread in any project',
    'earlier user message (before or after PLAN.md was created)',
    'using its output only for this finished check',
    'whether or not it still counts as an overlap',
    'whether that thread was doing it then',
  ]) assert.ok(m[1].includes(phrase), phrase);
});

test('lead.md Restarting what died resolves an unrecorded chat answer', () => {
  const m = read('lead').match(/^## Restarting what died\n([\s\S]*?)(?=^## |$(?![\s\S]))/m);
  assert.ok(m, 'section present');
  assert.ok(m[1].includes('resolved from the latest such message'));
});

test('sub-lead posts screenshots as image cards', () => {
  const text = read('sub-lead');
  assert.match(text, /except `image` cards/);
  assert.match(text, /post one `image` card per screenshot/);
  assert.ok(!text.includes('pass them on to the lead'));
});

test('verification levels carry the build outcome across roles', () => {
  const lead = read('lead');
  const sub = read('sub-lead');
  const verifier = read('verifier');
  for (const text of [lead, sub, verifier]) assert.ok(text.includes('Quick verification'));
  for (const phrase of ['Quick verification passed', 'Verification skipped']) {
    assert.ok(lead.includes(phrase));
    assert.ok(sub.includes(phrase));
  }
  assert.match(sub, /`implementing` -> `done` directly/);
  assert.match(sub, /never switch to `skip`/);
  assert.match(verifier, /overrides the\s+conflicting parts of How to check/);
  assert.match(verifier, /`COMMIT:` \/ `VERDICT:` \/ `GAP:`/);
  assert.ok(verifier.includes('`git -C <primary> rev-parse HEAD`'));
  assert.match(verifier, /closing `COMMITS:` line still\s+covers every member repo/);
});

test('done and check rules preserve verification evidence', () => {
  const lead = read('lead');
  const cards = read('cards-lead').split('### `done`')[1].split('### `check`')[0];
  for (const phrase of ['<that commit> <done head>', 'no surviving gap', 'fast-forward', 'latest repair cycle']) {
    assert.ok(lead.includes(phrase), phrase);
  }
  assert.match(lead, /For `quick` or `skip`, do not post `post_verify`/);
  assert.match(lead, /`done.post_verify_state` of `skipped`/);
  assert.match(lead, /resuming PR readiness before `done` with no passing check result/);
  assert.match(cards, /Cannot be combined with `verified: true`/);
  assert.match(cards, /including after a PR readiness fast-forward/);
});

test('full-run scope is consistent with repo law', () => {
  for (const text of [read('repo-law'), fs.readFileSync(path.join(root, 'CONTRIBUTING.md'), 'utf8'), fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8')]) {
    assert.match(text, /pre-push full.run[^\n]*`full` verification threads/);
    assert.match(text, /`quick` and `skip` threads do not run/);
  }
});

test('full run follows passing verifiers and retries prior failures', () => {
  const lead = read('lead');
  const sub = read('sub-lead');
  const verifier = read('verifier');
  for (const phrase of ['alongside the verifier', 'start the full run alongside it']) assert.ok(!lead.includes(phrase), phrase);
  assert.ok(!sub.includes('same commit now, in the background'));
  assert.match(lead, /full run on the exact commit after the verifier passes/);
  assert.match(sub, /do not start the full run while\s+verifiers are running[\s\S]*?start it only in step 4\s+after verifiers pass/);
  assert.match(sub, /4\. \*\*PASS\*\*[\s\S]*?start the full-run command/);
  assert.match(verifier, /starter runs the full run on the same commit after verifiers pass/);
  assert.match(verifier, /failing test\s+file\(s\) or suite command the starter's brief explicitly names from a prior failed check/);
});

test('consultation prompts require private single-call files and scoped information', () => {
  for (const role of ['assistant', 'project-lead']) {
    const text = read(role);
    assert.match(text, /WC_PROJECT_LEAD_CONSULTATION/);
    assert.match(text, /umask 077/);
    assert.match(text, /mktemp/);
    assert.match(text, /trap 'rm -f/);
    assert.match(text, /one tool call/);
  }
  assert.match(read('assistant'), /separate question per project/);
  assert.match(read('project-lead'), /request for information only/);
});

test('project-lead attribution marker and labels are documented across lead, cards and project-lead', () => {
  const lead = read('lead');
  const cards = read('cards');
  const projectLead = read('project-lead');
  assert.ok(lead.includes('`[wc:project-lead]`'));
  assert.ok(cards.includes('`[wc:project-lead]`'));
  assert.ok(cards.includes('From your project lead'));
  assert.ok(cards.includes('Your project lead: <press>'));
  assert.ok(projectLead.includes('From your project lead'));
  assert.ok(projectLead.includes('Your project lead: <press>'));
  assert.ok(projectLead.includes('by your project lead'));
});

test('package_done, coordinator and lead rules cover finish identity, restart retries and settled check withdrawal', () => {
  const cardsLead = read('cards-lead');
  const pkgDone = cardsLead.split('### `package_done`')[1].split('### `done`')[0];
  assert.match(pkgDone, /^\| `finished_at` \| string \| yes \|/m);
  assert.match(pkgDone, /relays `package_done` synchronously/);
  const postVerify = cardsLead.split('### `post_verify`')[1].split('### `resolve`')[0];
  assert.match(postVerify, /package-member exception for settled cards/);
  const retract = cardsLead.split('### `retract`')[1].split('### `title`')[0];
  assert.match(retract, /settled \(`finished` or `skipped`\)\s+`post_verify` card/);
  assert.match(retract, /`post_verify` card may be retracted on a package member/);
  const coord = read('coordinator');
  assert.match(coord, /already-linked \(admitted\)/);
  assert.match(coord, /current completion evidence/);
  assert.match(coord, /carrying that `finished_at`/);
  assert.match(coord, /becomes eligible/);
  const lead = read('lead');
  assert.match(lead, /newer\s+settled `post_verify` card for reopened work/);
  assert.match(lead, /For a package member,\s+also retract any settled/);
  assert.match(lead, /for a package member, follow the settled-check withdrawal rule in step 10/);
  assert.match(lead, /For a package member, also follow\s+the settled-check withdrawal rule in step 10/);
  assert.match(lead, /unbound\s+to any accepted `done`/);
});
