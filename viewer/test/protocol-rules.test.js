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

test('visible chat roles explain how to link to a known thread’s plan documents', () => {
  const idSources = {
    lead: ['Wheelchair branch `<branch>`', '`thread` field', '`wc.js session leads`'],
    assistant: ['`wc.js assistant threads`', '`wc.js assistant thread <id>`', '`threads[].id`', 'top-level `id`'],
    'project-lead': ['`wc.js project-lead threads`', '`wc.js project-lead thread <id>`', '`threads[].id`', 'top-level `id`'],
  };
  for (const [role, sources] of Object.entries(idSources)) {
    const chat = read(role).split(/^## (?:How you talk to the user|Talking and acting)$/m)[1]?.split(/^## /m)[0];
    const guidance = chat?.match(/^- For links to a thread's.*(?:\n {2}[^\n]+)*/m)?.[0].replace(/\s+/g, ' ');
    assert.ok(guidance, role);
    for (const phrase of [
      'IDEA.md, MAP.md or PLAN.md',
      '/wheelchair/app/doc?thread=<thread-id>&file=<name>',
      'URL-encode both query values separately',
      'intended thread is unknown, refer to its Documents panel (**Files → Project documents**) in prose',
      ...sources,
    ]) {
      assert.ok(guidance.includes(phrase), `${role} should include ${phrase}`);
    }
  }
});

const roles = ['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier', 'researcher'];
const leadKinds = ['issue', 'offer', 'idea', 'deferred', 'question', 'approval', 'needs', 'resolve', 'post_verify', 'done', 'package_done', 'check', 'merged', 'round', 'next_round', 'artifact', 'file', 'stub', 'sudo', 'command', 'private_secret', 'reach', 'permit', 'linear_create', 'retract', 'disposition', 'title'];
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

test('project-lead follow actions and [wc:follow-update <id>] marker are documented', () => {
  const cards = read('cards');
  const projectLead = read('project-lead');
  assert.ok(cards.includes('`[wc:follow-update <id>]`'));
  assert.ok(projectLead.includes('`[wc:follow-update <id>]`'));
  for (const action of ['`follow <thread>`', '`unfollow <thread>`', '`follows`', '`follow-history [<thread>]`']) {
    assert.ok(projectLead.includes(action), `missing action ${action}`);
  }
  assert.match(projectLead, /informational only/i);
  assert.match(projectLead, /never call state-changing actions/i);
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

test('lead.md enforces the eight-round review cap, reservation state, and re-entry rules', () => {
  const lead = read('lead');
  assert.match(lead, /at\s+most\s+\*\*eight\*\*\s+distinct\s+numbered\s+plan-review\s+rounds\s+\(1\s+through\s+8\)/);
  assert.match(lead, /Never\s+reset\s+round\s+numbers/);
  assert.match(lead, /\*\*Input:\*\*\s+<Spec\s+revision>/);
  assert.match(lead, /\*\*State:\*\*\s+reserved/);
  assert.match(lead, /\*\*Outcome:\*\*\s+clean/);
  assert.match(lead, /\*\*Outcome:\*\*\s+unclean/);
  assert.match(lead, /\*\*State:\*\*\s+abandoned/);
  assert.match(lead, /Completed\s+or\s+abandoned\s+rounds\s+cannot\s+be\s+reopened/);
  assert.match(lead, /(?:Check\s+the\s+cap\s+before\s+allocating\s+a\s+round\s+on\s+every\s+path|apply\s+the\s+cap\s+path\s+before\s+any\s+reviewer\s+starts\s+from\s+every\s+path)/);
  assert.match(lead, /never\s+open\s+a\s+ninth\s+round/);
  assert.match(lead, /three\s+triaged\s+rounds\s+since\s+the\s+user's\s+last\s+decision/);
  assert.match(lead, /cap\s+path\s+takes\s+precedence\s+over\s+any\s+soft\s+check-in/);
  assert.match(lead, /proceed\s+to\s+normal\s+approval\s+\(even\s+at\s+round\s+8\)/);
  assert.match(lead, /proven started, unfinished legacy round below eight/);
  assert.match(lead, /preserve any outstanding split `question`, soft check-in `needs`, or design `question`/);
  assert.match(lead, /from the `answered` flag alone/);
  assert.match(lead, /durable card-linked decision record for\s+`<card id>` is already committed, ignore the replay/);
  assert.match(lead, /reconcile any legacy card issued before those records existed/);
  assert.match(lead, /Reuse its card and linked child if found/);
});

test('lead.md and reviewer.md scope later rounds to the last completed review without a whole-Spec pass', () => {
  const lead = read('lead');
  const reviewer = read('reviewer');
  for (const text of [lead, reviewer]) {
    assert.ok(!text.includes('whole-Spec coherence pass'));
    assert.match(text, /saved\s+before\/after\s+Spec\s+reference\s+or\s+an\s+explicit\s+diff/);
    assert.match(text, /changes\s+in\s+abandoned\s+briefs\s+and\s+edits\s+made\s+after\s+approval/);
    assert.match(text, /(?:no\s+pass|do\s+not\s+run\s+a\s+pass)\s+over\s+unrelated\s+settled\s+sections/);
    assert.match(text, /standing\s+duty\s+to\s+surface[\s\S]*?concrete\s+always-fixed\s+problems/);
  }
  assert.match(lead, /If\s+no\s+round\s+has\s+genuinely\s+completed,\s+the\s+next\s+available\s+round\s+is\s+still\s+the\s+initial\s+whole-Spec\s+review/);
  assert.match(reviewer, /whole\s+Spec\s+\(before\s+any\s+round\s+has\s+completed,\s+including\s+round\s+1\)/);
});

test('capped approval, Check Once Built handoff, and Skip build checks stay aligned across roles', () => {
  const lead = read('lead');
  const realism = read('realism');
  const sub = read('sub-lead');
  assert.match(lead, /option\s+to\s+move\s+to\s+build\s+is\s+unavailable/);
  assert.match(lead, /(?:option\s+label\s+\*\*Move\s+to\s+build\*\*|\*\*Move\s+to\s+build\*\*\s+as\s+one\s+option\s+label)/);
  assert.match(lead, /open\s+implementation\s+checks\s+go\s+to\s+Check\s+Once\s+Built/);
  assert.match(lead, /Start\s+building\s+still\s+needs\s+the\s+Ready\s+check\s+and\s+a\s+separate\s+press/);
  assert.match(lead, /Use\s+this\s+cap\s+choice\s+only\s+for\s+a\s+path\s+that\s+would\s+otherwise\s+require\s+an\s+additional\s+review\s+round/);
  assert.match(lead, /retire\s+the\s+stale\s+candidate/);
  assert.match(lead, /Build\s+accepted:\s+approval\s+<card\s+id>/);
  assert.match(lead, /recover and reuse that current card/);
  assert.match(lead, /The `answered` marker by itself does not accept/);
  assert.match(realism, /scenario\s+and\s+observable\s+expected\s+outcome\s+drawn\s+from\s+the\s+Spec/);
  assert.match(realism, /validated\s+by\s+an\s+assigned\s+task\s+or\s+the\s+sub-lead\s+during\s+the\s+build/);
  assert.match(sub, /\*\*Task-owned\*\*:/);
  assert.match(sub, /\*\*Sub-lead-owned\*\*:/);
  assert.match(sub, /confirm or complete decomposition for\s+all approved Spec first/);
  assert.match(sub, /confirm\s+task-owned\s+`Check Once Built`\s+evidence\s+and\s+run\s+each\s+applicable\s+check\s+you\s+own\s+on\s+the\s+integrated\s+build/);
  assert.match(sub, /For\s+`skip`,\s+once\s+tasks\s+finish\s+and\s+the\s+task\s+and\s+integrated\s+build\s+checks\s+pass/);
  assert.match(sub, /For\s+`quick`,\s+once\s+tasks\s+finish\s+and\s+the\s+task\s+and\s+integrated\s+build\s+checks\s+pass/);
  assert.match(sub, /When\s+every\s+task\s+is\s+done\s+and\s+the\s+task\s+and\s+integrated\s+build\s+checks\s+have\s+passed/);
});

test('PLAN.md template aligns review round state, baseline diffing, and Check Once Built ownership', () => {
  const plan = fs.readFileSync(path.join(root, 'protocol/templates/PLAN.md'), 'utf8');
  assert.match(plan, /At\s+most\s+eight\s+numbered\s+review\s+rounds\s+per\s+round\s+of\s+work/);
  assert.match(plan, /\*\*Input:\*\*\s+`<spec-revision>`\.\s+\*\*State:\*\*\s+reserved\./);
  assert.match(plan, /\*\*Outcome:\*\*\s+clean/);
  assert.match(plan, /\*\*Outcome:\*\*\s+unclean/);
  assert.match(plan, /\*\*State:\*\*\s+abandoned/);
  assert.match(plan, /list\s+what\s+changed\s+since\s+the\s+last\s+completed\s+round's\s+Input/);
  assert.match(plan, /\*\*Changed\s+since\s+Round\s+N-1:\*\*\s+n\/a\s+\(initial\s+whole-Spec\s+review\)/);
  assert.match(plan, /Applicable\s+rows\s+are\s+validated\s+by\s+the\s+assigned\s+task\s+or\s+by\s+the\s+sub-lead\s+on\s+the\s+integrated\s+build/);
});

test('lead consent policy covers refusal, the card box, inspection and workflow entry', () => {
  const text = read('lead');
  const start = text.indexOf('## Following through');
  const section = text.slice(start, text.indexOf('## What you may start and stop'));
  assert.ok(start >= 0);
  assert.ok(paragraphHas(section, 'regular chat', 'Honor the outcome', 'Leave it', 'after restart'));
  assert.ok(paragraphHas(section, 'exact consent', 'affirmative option', 'consent: none'));
  assert.ok(paragraphHas(section, 'Before starting', 'regular chat', 'clearly separate direct request', 'question'));
  assert.ok(paragraphHas(section, 'separate card for each new request', 'fresh card'));
  assert.ok(paragraphHas(read('cards-lead'), 'exact notification', 'affirmative consent-card choice', 'separate direct request'));
  assert.ok(paragraphHas(section, 'Before any effect', 'inspect', 'outcome: working', 'outcome: done'));
  assert.ok(paragraphHas(section, 'authorizes nothing', 'queued messages'));
  assert.match(text, /Give each round of work at most \*\*eight\*\*/);
  assert.match(text, /`MERGED`: offer the choice in \*\*Rounds of work\*\*/);
  assert.match(read('cards-lead'), /`round` \| `\{option, when, title, work, summary, list\?, base\?\}`/);
});


test('scoped follow-up guidance binds short choices and typed answers to saved scope', () => {
  const lead = read('lead');
  const cards = read('cards-lead');
  assert.ok(paragraphHas(lead, '`open`', '`repeat`', '`add`', 'stable ID', 'ambiguous'));
  assert.ok(paragraphHas(lead, 'trusted private record', 'unconditional acceptance', 'exact receipt', 'plan or fix'));
  assert.ok(paragraphHas(cards, 'one or two short sentences', 'Older agents', 'inline', 'match'));
  assert.ok(paragraphHas(cards, 'fresh child', 'repeat', 'add', 'exact text', 'distinct option'));
});

test('mockup manifest and publication rules agree across role and card contracts', () => {
  const designer = read('designer');
  const lead = read('lead');
  const cards = read('cards');
  const cardsLead = read('cards-lead');
  for (const text of [designer, cards]) {
    assert.match(text, /manifest/);
    assert.match(text, /\{artifact, title, width, height\}/);
    assert.match(text, /\{card\}/);
  }
  for (const text of [lead, cardsLead]) {
    assert.match(text, /publish-mockups <result-card-id>/);
    assert.match(text, /recover-mockups <json-file>/);
    assert.match(text, /could not confirm acceptance/);
  }
  assert.match(cards, /1–50 ordered entries/);
  assert.match(lead, /unpublished_mockup_results/);
  assert.match(lead, /accepted_publications/);
  assert.match(cardsLead, /Earlier mockups/);
});

const section = (text, heading) => {
  const start = text.indexOf(`\n${heading}\n`);
  assert.ok(start >= 0, heading);
  const rest = text.slice(start + heading.length + 2);
  const end = rest.search(/^##+ /m);
  return end < 0 ? rest : rest.slice(0, end);
};

test('lead hands off planning on a committed input and ends the turn', () => {
  const text = section(read('lead'), '### Handing long planning work to a sub-lead');
  assert.match(text, /--role sub-lead --tier top --purpose planning \\\n\s+--input-commit <full-sha> --brief-file <path> --attempt <id> --title "<title>"/);
  assert.match(text, /end your turn/);
  assert.match(text, /`planning`\s+or\s+`ready-for-review`/);
});

test('lead supersedes a corrected draft and adopts a current one in one turn', () => {
  const text = section(read('lead'), '### Handing long planning work to a sub-lead');
  assert.match(text, /Record\s+a\s+correction[\s\S]*?session planning-supersede <name>[\s\S]*?Never\s+apply\s+a\s+superseded\s+draft/);
  assert.match(text, /`session stop`\s+keeps\s+the\s+result\s+usable/);
  assert.match(text, /session planning-result <id>/);
  assert.match(text, /at\s+most\s+this\s+one\s+turn/);
  assert.match(text, /check\s+source\s+evidence/);
  assert.match(text, /in\s+your\s+own\s+words/);
  assert.match(text, /stays\s+usable\s+after[\s\S]*?plain\s+`session stop`[\s\S]*?superseded/);
  assert.match(text, /session planning-close <id> --as adopted/);
  assert.match(text, /--as set-aside/);
});

test('approval waits for the sub-lead slot and the build starts fresh', () => {
  const lead = read('lead');
  assert.match(section(lead, '### 6. Approval and the Ready check'), /no\s+planning\s+sub-lead\s+is\s+live\s+or\s+still\s+starting/);
  assert.match(section(lead, '### 7. Start building'), /fresh\s+sub-lead[\s\S]*?no\s+`--purpose`/);
  assert.match(lead, /means\s+a\s+sub-lead\s+started\s+without\s+`--purpose planning`/);
  assert.match(read('sub-lead'), /planning\s+session,\s+its\s+result\s+or\s+its\s+stop\s+is\s+never\s+an\s+earlier\s+build/);
});

test('a replacement lead recovers planning metadata and adopts after inherited input', () => {
  const text = section(read('lead'), '## Restarting what died');
  assert.match(text, /adopt\s+no\s+draft/);
  assert.match(text, /restart\s+a\s+dead\s+build\s+sub-lead[\s\S]*?dead\s+planning\s+sub-lead\s+goes\s+through/);
  assert.match(text, /after\s+the\s+restart\s+context\s+and\s+the\s+last\s+inherited\s+message\s+or\s+card\s+answer/);
});

test('planning result contract is private and bounded', () => {
  const text = section(read('cards'), '### `result`');
  for (const phrase of ['`task: planning`', '24 KiB as UTF-8', '`commit` and `commits` are not allowed', 'wc.js session planning-result <id>', 'never appear in the thread']) {
    assert.ok(text.includes(phrase), phrase);
  }
  const role = read('planning-sub-lead');
  const finishing = role.slice(role.indexOf('\n## Finishing\n'));
  assert.match(finishing, /exactly\s+one\s+`result`\s+card[\s\S]*?`task: planning`\s+variant[\s\S]*?`cards\.md`/);
  assert.match(finishing, /design\s+evidence/);
  assert.match(finishing, /what\s+stopped\s+you/);
  assert.doesNotMatch(role, /```json|KiB|`summary`|`report`|`commits?`|`outcome`/);
});

test('full-run coverage has one definition and no blanket plan-file exemption', () => {
  const law = read('repo-law');
  assert.match(law, /^## Full-run coverage$/m);
  assert.match(law, /picker selects nothing for X\.\.Y/);
  for (const role of ['lead', 'sub-lead', 'verifier']) {
    const text = read(role);
    assert.match(text, /Full-run\s+coverage/, role);
    assert.doesNotMatch(text, /picker\s+selects\s+nothing\s+for\s+X\.\.Y/, role);
    assert.doesNotMatch(text, /(?:plan-file\s+commits|COMPLETION\.md-only\s+commit)\s+stays?\s+covered/, role);
  }
});

test('the reuse query is opted into in AGENTS.md as the shared rule runs it', () => {
  const section = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8').split('## Test picker and full run')[1].split('\n## ')[0];
  assert.match(section, /node test-support\/pick-tests\.js --reuse --base <tested commit> --head <candidate> --json/);
  assert.match(read('repo-law'), /node test-support\/pick-tests\.js --reuse --base <T> --head <candidate> --json/);
  const template = fs.readFileSync(path.join(root, 'protocol/templates/COMPLETION.md'), 'utf8');
  assert.match(template, /`summary\.txt`, pasted unedited/);
  assert.match(template, /\| Tested commit \| Candidate commit \| Command \| Result/);
});

test('a later edit that selects any focused command invalidates all earlier focused results', () => {
  // Commands group test files: A+B passing earlier must not survive a delta that selects only A.
  const coverage = read('repo-law').split('## Full-run coverage')[1];
  assert.match(coverage, /earlier commit C counts for the candidate only when the\s+query from C to the candidate is eligible and selects no focused command at all\./);
  assert.match(coverage, /run every command the query from T to the candidate lists, on the exact final tip/);
  assert.doesNotMatch(coverage, /does\s+not\s+list\s+that\s+command/);
  assert.match(read('lead'), /verifier on the final tip with every command the query from the tested commit lists/);
});

test('verifier may run a focused whole suite and cannot pass without it', () => {
  const verifier = read('verifier');
  assert.match(verifier, /whole suite not named by a Spec validation command, a retry brief or the\s+brief's `Focused commands`/);
  assert.match(verifier, /If you cannot run one,\s+the verdict is `BLOCKED`, never `PASS`/);
});

test('planned build gates the final tip and limits publication recovery to before done', () => {
  const lead = read('lead');
  assert.match(lead, /commit it, pass the \*\*Final-tip gate\*\* below, push/);
  assert.match(lead, /every changed member's final tip passes its gate\s+before the first push in any member/);
  const restart = lead.split("**Restart before the build's `done`.**")[1].split('In two-part mode')[0];
  assert.match(restart, /no `done` card for it was accepted/);
  assert.match(restart, /Every changed member has a PR:[\s\S]*?Push nothing and open no PR/);
  assert.match(restart, /PR set incomplete:\*\*[\s\S]*?Publish no pending member/);
  // Step 8 and partial-set recovery point at each other; the return pointer must not loop.
  assert.match(lead, /On a restart of a `full` planned build[^\n]*When step 8 sends you to this section or to partial-set recovery[^\n]*do not go back to it\./);
  assert.doesNotMatch(lead, /For a planned build before its accepted `done`, start with/);
  assert.match(lead, /naming each member without a PR and any `CLOSED` PR; leave the unpublished members unpublished/);
  assert.match(lead, /approved fix \(step 9\) that has not reached any member's remote resumes in step 9[\s\S]*?including in a member the fix first touches/);
});

test('both restart entry points send only a Full saved build to first publication', () => {
  const dispatcher = read('lead').split('\n\n')
    .filter((p) => /\(step 8\)[\s\S]*an approved fix resumes/.test(p));
  assert.equal(dispatcher.length, 1);
  const text = dispatcher[0].replace(/\s+/g, ' ');
  assert.match(text, /^A `full` planned build with committed `status: done` \(read PLAN\.md from `HEAD`\), its saved active build result and no accepted `done` takes \*\*Restart before the build's `done`\*\* \(step 8\)\./);
  assert.match(text, /With `quick`, `skip` or no saved `full` result, use ordinary readiness \(\*\*Making the pull request mergeable\*\*\)\./);
  assert.match(text, /After an accepted `done`, an approved fix resumes there\./);
  const entry = read('lead').split('\n')
    .filter((line) => line.includes('this paragraph is also the **partial-set recovery**'));
  assert.equal(entry.length, 1);
  assert.ok(entry[0].startsWith("On a restart of a `full` planned build with committed `status: done`, its saved active build result and no accepted `done`, take **Restart before the build's `done`** (step 8) first. With no saved result, carry on here with ordinary readiness. When step 8 sends you"));
});

test('mockup replies, exact agreement and reopen are specified once across the lead, designer and card rules', () => {
  const lead = read('lead'), designer = read('designer'), cardsLead = read('cards-lead');
  const mockups = section(lead, '## Mockups');
  // One revision: public caption, canonical user-row target, verbatim forwarding, no private result text.
  for (const text of [mockups, cardsLead]) { assert.match(text, /--caption/); assert.match(text, /--reply-to/); }
  assert.match(mockups, /wc\.js session history/); assert.match(mockups, /publish without `--reply-to`/); assert.match(mockups, /verbatim/);
  assert.match(mockups, /never put private designer result text in the caption or notes/);
  assert.match(designer, /private to the lead/); assert.match(designer, /public caption and per-screen notes/);
  // Agreement: exact set question, Decision plus Spec table, press/typed/chat evidence, no reply, then stop the designer.
  assert.match(mockups, /`question` card with `mockups`/); assert.match(mockups, /recover-mockups` for the proposed set first/);
  assert.match(mockups, /agree-mockups <question-card-id> --decision/); assert.match(mockups, /after a Swap press/);
  assert.match(mockups, /naming the agreed files and the question and group ids/); assert.match(mockups, /Spec's "Mockups" table/);
  assert.match(cardsLead, /agree-mockups <question-card-id> --decision <text> \[--chat-message <id>\]/); assert.match(cardsLead, /adds no reply/);
  assert.match(cardsLead, /A withdrawn or superseded question, or one answered another way, is refused/);
  // Reopen: restore the agreed set before briefing; the first revision is compared with it.
  assert.match(mockups, /restore-mockups <question-card-id>/); assert.match(mockups, /compared with that set/);
  assert.match(cardsLead, /restore-mockups <question-card-id>/);
  // Handed-off baseline, exact files for the Decision and Spec, and supersession.
  assert.match(cardsLead, /restore-baseline <agreed-version-id> \[--group <group-id>\]/); assert.match(mockups, /restore-baseline <agreed-version-id>/);
  assert.match(mockups, /ordered `files`/); assert.match(cardsLead, /"files"/); assert.match(cardsLead, /even if it is later withdrawn/); assert.match(cardsLead, /record it in the Decision before `agree-mockups`/); assert.match(mockups, /record the Decision first/); assert.match(mockups, /Confirm that the agreement receipt/);
  // Ready and Start building are untouched: neither the agreement text nor the card rules mention them as effects.
  assert.doesNotMatch(section(cardsLead, '#### Mockup publication and recovery'), /Start building|Ready/);
  assert.match(cardsLead, /Start building is enabled only when\s+`ready\.ok` is\s*true/);
  assert.match(mockups, /Planning rules apply: no approval card exists or is posted while\s*planning/);
});

test('Fixing the cause names all four shortcuts', () => {
  const text = read('realism').split('## Fixing the cause')[1].replace(/\s+/g, ' ');
  for (const rule of ['rule or decision written in a second place', 'logic placed in a caller instead of the owner', 'special case for one input or state', 'retry, sleep, broad catch, default or fallback that hides a failure']) assert.ok(text.includes(rule), rule);
});

test('always fixed includes band-aids and shortcuts with the approved stopgap exception', () => {
  const text = read('realism').split('**Always fixed, however rare**')[1].split('- **Unsure**')[0].replace(/\s+/g, ' ');
  for (const rule of ['band-aid', 'named shortcut', 'stopgap the user approved']) assert.ok(text.includes(rule), rule);
});

test('verifier reports cause, shortcut and owner gaps', () => {
  for (const gap of ['GAP: cause', 'GAP: shortcut', 'GAP: owner']) assert.ok(read('verifier').includes(gap));
});

test('lead covers cause summaries, stopgaps and too-big causes', () => {
  for (const rule of ['Why it broke:', 'Stopgap:', 'Too-big causes']) assert.ok(read('lead').includes(rule));
});

test('worker briefs carry Fixing the cause', () => {
  assert.match(read('sub-lead'), /worker brief carries the text of `realism\.md`, Fixing the cause/);
});

test('plan template names the Owners list', () => {
  assert.match(fs.readFileSync(path.join(root, 'protocol/templates/PLAN.md'), 'utf8'), /\*\*Owners\*\* list/);
});

test('mapping traces changed state and records untraced dependencies', () => {
  const mapper = read('mapper');
  assert.match(mapper, /extend\s+the\s+flow\s+to\s+every\s+reader\s+that\s+consumes\s+the\s+changed\s+state\s+and\s+every\s+gate\s+that\s+can\s+reject\s+or\s+misread\s+it/);
  assert.match(mapper, /List\s+a\s+dependency\s+you\s+did\s+not\s+trace\s+under\s+Not\s+checked/);
});

test('MAP template places reader and unchecked prompts in their sections', () => {
  const map = fs.readFileSync(path.join(root, 'protocol/templates/MAP.md'), 'utf8');
  const flow = map.split('## What happens')[1]?.split('\n## ')[0];
  const unchecked = map.split('## Not checked')[1]?.split('\n## ')[0];
  assert.match(flow, /include\s+each\s+reader\s+of\s+that\s+state\s+and\s+each\s+gate\s+that\s+can\s+reject\s+or\s+misread\s+it/);
  assert.match(unchecked, /Name\s+each\s+reader\s+or\s+gate\s+of\s+changed\s+state\s+that\s+was\s+not\s+traced/);
});

test('planning resolves unchecked dependencies before review and on revision', () => {
  const planning = read('lead').split('### 4. Planning')[1]?.split('\n### ')[0];
  assert.match(planning, /check\s+MAP\.md's\s+Not\s+checked\s+section\s+against\s+the\s+Spec[\s\S]*?trace\s+it,\s+remove\s+the\s+dependency,\s+or\s+record\s+a\s+resolution\s+with\s+its\s+evidence[\s\S]*?missing\s+design\s+fact\s+stays\s+an\s+Open\s+Question[\s\S]*?Repeat\s+this\s+check\s+when\s+a\s+later\s+revision[\s\S]*?Set\s+`status: ready-for-review`/);
});

test('mechanics review checks handoffs and default-on automation', () => {
  const mechanics = read('reviewer').split('**Mechanics lens.**')[1]?.split('- **Intent lens')[0];
  assert.match(mechanics, /Flag\s+a\s+handoff\s+with\s+neither\s+a\s+qualifying\s+test\s+nor\s+an\s+eligible\s+Check\s+Once\s+Built\s+row\s+\(`realism\.md`\),\s+including\s+one\s+Validation\s+never\s+mentions/);
  assert.match(mechanics, /default-on\s+background\s+automation[\s\S]*?missing\s+compatibility\s+evidence\s+or\s+a\s+missing\s+failure\s+and\s+recovery\s+path[\s\S]*?design\s+finding/);
});

test('check once built limits deferred handoff evidence', () => {
  const realism = read('realism').split('**Check once built**')[1]?.split('\n- **')[0];
  assert.match(realism, /Evidence\s+for\s+a\s+handoff\s+between\s+components\s+may\s+wait\s+here\s+only\s+when\s+the\s+Spec\s+already\s+settles\s+the\s+behavior\s+and\s+the\s+proof\s+genuinely\s+needs\s+the\s+build/);
});

test('testing standard covers failed allocations and overlapping payloads', () => {
  const standard = fs.readFileSync(path.join(root, 'protocol/testing.md'), 'utf8').split('### Coverage for risky changes')[1]?.split('\n### ')[0];
  assert.match(standard, /inject\s+a\s+failure\s+after\s+the\s+allocation[\s\S]*?cleaned\s+up\s+or\s+safely\s+retained\s+for\s+retry[\s\S]*?state\s+which\s+existed\s+before\s+is\s+preserved[\s\S]*?retry\s+succeeds\s+through\s+the\s+same\s+path[\s\S]*?sibling\s+paths/);
  assert.match(standard, /at\s+least\s+two\s+overlapping\s+payloads,\s+each\s+larger\s+than\s+64\s+KiB[\s\S]*?route\s+that\s+bounds\s+message\s+size[\s\S]*?both\s+calls\s+in\s+flight\s+through\s+the\s+real\s+boundary[\s\S]*?real\s+transport[\s\S]*?complete\s+delivery\s+and\s+continued\s+usability/);
});

test('worker and verifier point risky test judgments to the standard', () => {
  for (const role of ['worker', 'verifier']) {
    const text = read(role);
    assert.match(text, /fallible\s+allocation,\s+raises\s+a\s+payload\s+limit,\s+or\s+adds\s+concurrency\s+over\s+a\s+stream,\s+pipe\s+or\s+socket[\s\S]*?`<root>\/protocol\/testing\.md`,\s+Coverage\s+for\s+risky\s+changes/);
    assert.doesNotMatch(text, /64\s+KiB/);
  }
});

test('thread branch rules use the current branch and name stub branches', () => {
  const lead = read('lead');
  const sub = read('sub-lead');
  assert.match(lead, /`<branch>` is the output of `git branch --show-current` in the thread's checkout, read immediately before use/);
  assert.match(lead, /`wc\/<thread-id>` or `wc\/<name>\/<thread-id>`, with the thread ID as its last segment/);
  assert.match(lead, /On your first turn, post a `title` card/);
  assert.match(lead, /stub's lead reposts the stub's title when it still fits/);
  assert.equal((lead.match(/wc\/<thread-id>/g) || []).length, 1);
  assert.doesNotMatch(sub, /wc\/<thread-id>/);
  assert.match(sub, /`<branch>` \(the output of `git branch --show-current`/);
  assert.ok(read('project-lead').includes("git branch -r --list 'origin/wc/<id>' 'origin/wc/*/<id>'"));
  assert.ok(read('project-lead').includes('<printed-branch>:docs/plans/<slug>/PLAN.md'));
});

test('lead.md says what a publish refused after a switch or a round allows', () => {
  const section = read('lead').match(/^## Switching the base branch\n([\s\S]*?)(?=^## )/m)[1];
  for (const part of ['`--finish` or `wc.js git push`), `wc.js git pr` or a handoff is refused', 'by a switch or by a new round', 'committed only with that side\'s exact contents and mode', 'Never publish such a file yourself',
    'only the lead posts a `command` card', 'everyone who can see the repository will see it', 'While a switch is pending, finish it first',
    'run `--abort`, do the other changes again on the old base without the named file', 'never pick, merge or revert that commit back whole', 'after a finished switch or a round, stop and ask the user',
    'An undone switch leaves its protection on', 'stay protected as after a finished switch', 'takes only listed options spelled in full',
    'abort, stay on the old base and ask the user', 'have the work redone with the file at another path',
    'holds that path with exactly the contents and mode that commit adds', 'abort the switch, push the edit and switch again',
    'otherwise, or with no switch pending, ask the user',
    'push only as `wc.js git push -u origin HEAD:<branch>` (add `--repo <alias>` with several repositories)', 'any other push needs a `command` card for the user',
    'refused before it starts when the thread\'s unpublished commits add such a file: ask the user about the named file',
    'Tell the user which file is in which folder, never commit it',
    'would put other contents or another mode at such a path than `HEAD` has and an unpublished commit of what it brings added the file: ask the user about the named file',
    'Name the commits to pick or revert', 'sends the checked-out branch by its full name, and is refused while no branch is checked out']) assert.ok(section.includes(part), part);
  assert.doesNotMatch(section, /by name/);
});

test('the switch rules say what an undone switch does with private files and whole folders', () => {
  const text = file => require('node:fs').readFileSync(require('node:path').join(__dirname, '../..', file), 'utf8').replace(/\s+/g, ' ');
  for (const part of ['copies private files written during the switch outside git and names them: those still in the checkout, and those now only in the copy',
    'bring the other work back from the ref the answer names', 'a new file there is left out of a folder commit and named']) assert.ok(text('protocol/app/lead.md').includes(part), part);
  for (const part of ['`copies.in_checkout`', '`check_failed`', 'A folder a rule names is one entry also when it holds tracked files']) assert.ok(text('machine/API.md').includes(part), part);
  for (const part of ['Private files written during the switch are not put in the backup', 'also stays in the checkout', 'is left out of commits and named']) assert.ok(text('docs/guide/threads.md').includes(part), part);
});

test('thread base rules name command syntax and define the base once', () => {
  const lead = read('lead');
  assert.equal((lead.match(/The thread's base branch is/g) || []).length, 1);
  for (const part of ['--base <branch>', '--base <alias>:<branch>', '`wheelchair_round`', '`base` as an array', 'switch-base --continue', 'switch-base --abort', 'switch-base --finish <commit>', 'session create-branch']) assert.ok(lead.includes(part), part);
  for (const role of ['mapper', 'sub-lead', 'verifier', 'repo-law']) assert.ok(!read(role).includes('default branch'), role);
  for (const role of ['assistant', 'project-lead']) assert.ok(read(role).includes('[--base <branch>]'), role);
  assert.ok(read('cards-lead').includes('list?, base?'));
});

test('the Archive rules say protected files are copied out of git and not put back', () => {
  const text = file => require('node:fs').readFileSync(require('node:path').join(__dirname, '../..', file), 'utf8').replace(/\s+/g, ' ');
  const lead = text('protocol/app/lead.md');
  for (const part of ['Archive does not commit a file that is protected after a change of base: it copies it to a private folder outside git.',
    'A reopened thread does not get it back by itself: tell the user which file is in which folder, and never commit it.',
    'Archive likewise copies a protected file out of git instead of committing it']) assert.ok(lead.includes(part), part);
  const api = text('machine/API.md');
  for (const part of ['`copies: [{folder, files}]`, one entry per checkout', '`copies` names the protected files copied outside git instead of committed']) assert.ok(api.includes(part), part);
  assert.ok(text('docs/guide/threads.md').includes("A file protected after a change of base is not committed: it is copied to a private folder in Wheelchair's own state"));
});

test('lead may stop any helper under the recovery rule', () => {
  const lead = read('lead');
  assert.ok(lead.includes('You may stop any helper in this thread. Stop one you did not start only when the app says it is stuck or its starter is not responding; its starter then replaces it. If the starter is the stuck one, stop that and start a new one.'));
  assert.doesNotMatch(lead, /You may stop only sessions your role started/);
});

test('lead and sub-lead follow the stuck notice recovery rule', () => {
  const rule = "On `[wc:from app] <name> is stuck`: stop it if you agree, otherwise leave it; the app stops it after 5 minutes without activity. Once it has ended, settle its recovery items, then replace it by its role's restart rule. Never resend a message the app is holding. Never tell the user an agent is stuck.";
  for (const role of ['lead', 'sub-lead']) assert.ok(read(role).includes(rule), role);
});

test('app card rules name current cards and retire Sessions ended', () => {
  for (const role of ['cards', 'cards-lead']) {
    const text = read(role);
    for (const card of ['Permission needed', 'sign-in', 'Restart lead']) assert.ok(text.includes(card), `${role}: ${card}`);
  }
  for (const file of fs.readdirSync(path.join(root, 'protocol/app')).filter(name => name.endsWith('.md'))) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, 'protocol/app', file), 'utf8'), /Sessions ended/, file);
  }
});
