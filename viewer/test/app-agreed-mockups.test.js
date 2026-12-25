'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseAgreed, normalizeSet } = require('../app/agreed-mockups');
const fs = require('node:fs');
const path = require('node:path');
const fixtures = Object.fromEntries(['easy-tools','theme-options','edit-thread-stub','project-lead','personal-assistant','mockup-gallery'].map(slug => [slug, fs.readFileSync(path.join(__dirname, '../../docs/plans', slug, 'PLAN.md'), 'utf8')]));

const entry = (slug, dir, name, title, width, height) => ({path:`docs/plans/${slug}/${dir}/${name}.html`,title,width,height});
const expected = {
'easy-tools': [['mockup-tools-mixed-phone','Tools page, folder tools with mixed statuses (the "needs key" status is not built here, S4)',390,844],['mockup-tools-empty-phone','Tools page, no folder tools yet',390,844],['mockup-tools-mixed-desktop','Tools page, mixed statuses, wide screen (same layout, wider frame)',1280,900],['mockup-shared-none-phone','Settings, Shared tools, none chosen',390,844],['mockup-shared-chosen-phone','Settings, Shared tools, project chosen (its Shared keys part is not built here, S4)',390,844]],
 'theme-options': [['mockup-theme-settings-desktop','Settings → You with Theme controls above Background (dark mode, desktop)',1280,900],['mockup-theme-settings-phone','Settings → You with Theme controls stacked (dark mode, phone)',390,844],['mockup-theme-thread-light','Thread page in Light mode with emerald custom accent (desktop)',1280,900]],
 'edit-thread-stub': [['mockup-desktop-view','Thread page unopened stub card in view mode with `Edit` next to `Open and start` and attachments in a muted paragraph',1280,800],['mockup-desktop-edit','Thread page unopened stub card in inline edit mode with `Title`, `Text`, kept-attachments note, `Save`, and `Cancel`',1280,800],['mockup-phone-edit','Thread page unopened stub card in inline edit mode on phone',390,844]],
 'project-lead': [['threads','Threads list: assistant pinned above all; a project lead row pinned per project (not started, and with preview + needs you)'],['thread','Project lead thread answering where things stand'],['popup-lead','Pop-up on a project thread page, project lead selected'],['popup-assistant','Same pop-up switched to the assistant'],['settings','Settings with the Project leads switch (off)']].flatMap(([n,t])=>[[`mockup-${n}-phone`,t,390,844],[`mockup-${n}-desktop`,t,1280,800]]),
 'personal-assistant': [['threads','Threads list with the assistant row pinned above the projects, showing "needs you" and a last-message preview'],['thread','The assistant thread page: a status summary grouped by project, and a "started a thread" reply with a link'],['popup','Pop-up open over another page: near full-screen sheet on phone, side panel on desktop'],['closed','Pop-up closed: floating button with an unread dot'],['thinking','Pop-up while the assistant is working ("thinking…")']].flatMap(([n,t])=>[[`mockup-${n}-phone`,t,390,844],[`mockup-${n}-desktop`,t,1280,800]]),
 'mockup-gallery': [['mockup-phone','Phone thread with the inline gallery and Mockups shortcut',390,844],['mockup-desktop','Desktop thread with version history open',1280,900]]
};
for (const slug of Object.keys(fixtures)) test(`fixture ${slug}`, () => assert.deepEqual(parseAgreed(fixtures[slug],slug), {set:expected[slug].map(x=>entry(slug, slug==='edit-thread-stub'||slug==='mockup-gallery'?'artifacts':'graphs', ...x))}));
const doc = (line, extra='') => `### Mockups\nAgreed. ${extra}\n\n| Path | Screen | Size |\n|---|---|---|\n| ${line} | A screen | 390x844 |`;
test('path forms resolve equally',()=> { const forms=['graphs/a.html','docs/plans/demo/graphs/a.html','a']; const sets=forms.map(x=>parseAgreed(doc(x,'All under `docs/plans/demo/graphs/`.'),'demo')); assert.deepEqual(sets,[{set:[entry('demo','graphs','a','A screen',390,844)]},{set:[entry('demo','graphs','a','A screen',390,844)]},{set:[entry('demo','graphs','a','A screen',390,844)]}]); });
test('brace expansion and limit',()=> { assert.deepEqual(parseAgreed(doc('graphs/a-{phone,desktop}.html'),'demo').set.map(x=>x.path),['docs/plans/demo/graphs/a-phone.html','docs/plans/demo/graphs/a-desktop.html']); assert.equal(parseAgreed(doc(`graphs/a-{${Array.from({length:51},(_,i)=>i).join(',')}}.html`),'demo').ambiguous,true); });
test('outside paths named in agreement are ambiguous',()=> { for(const p of ['docs/plans/other/graphs/a.html','docs/plans/demo/elsewhere/a.html']) { assert.equal(parseAgreed(doc(p),'demo').ambiguous,true); assert.equal(parseAgreed('## Decision Log\n| Approved '+p+' |\n'+doc('graphs/a.html'),'demo').ambiguous,true); } });
test('no explicit agreement',()=>assert.deepEqual(parseAgreed(doc('graphs/a.html').replace('Agreed.','Proposed.'),'demo'),{none:true}));
test('agreement names an unlisted file',()=>assert.equal(parseAgreed('## Decision Log\n| 1 | Approved graphs/b.html |\n'+doc('graphs/a.html').replace('Agreed.','Proposed.'),'demo').ambiguous,true));
test('bounded size and adversarial input',()=>{ assert.equal(parseAgreed('x'.repeat(1048577),'demo').ambiguous,true); const start=Date.now(); parseAgreed('### Mockups\n'+ '|'.repeat(200000),'demo'); assert.ok(Date.now()-start<1000); });
test('normalize table and bullets equally',()=>{const a=parseAgreed(doc('graphs/a.html'),'demo'); const b=parseAgreed('### Mockups\nAgreed.\n- `graphs/a.html` — A screen (390x844)','demo'); assert.deepEqual(normalizeSet(a.set),normalizeSet(b.set)); assert.deepEqual(normalizeSet(a.set),[['docs/plans/demo/graphs/a.html','A screen',390,844]]);});

test('F1 decision names unlisted file even with section agreement',()=>assert.equal(parseAgreed('## Decision Log\n| Approved graphs/b.html |\n'+doc('graphs/a.html'),'demo').ambiguous,true));
test('F2 excludes unlisted outside paths but rejects named ones',()=>{ for(const p of ['docs/plans/other/graphs/b.html','docs/plans/demo/elsewhere/b.html']) { const d=doc('graphs/a.html')+`\n| ${p} | Outside | 390x844 |`; assert.equal(parseAgreed(d,'demo').set.length,1); assert.equal(parseAgreed('## Decision Log\n| Approved '+p+' |\n'+d,'demo').ambiguous,true); } });
test('F3 incomplete list items are ambiguous',()=>{ for(const row of ['| graphs/b.html | Missing size | |','| graphs/b.html | | 390x844 |','| no file | Screen | 390x844 |','- graphs/b.html — Missing size','- graphs/b.html','- Screen (390x844)']) assert.equal(parseAgreed(doc('graphs/a.html')+'\n'+row,'demo').ambiguous,true,row); });
test('F4 negated agreement does not count',()=>{ for(const phrase of ['not approved','not agreed','not yet agreed','not yet approved','no longer agreed','no longer approved',"isn't agreed",'unapproved','pending approval']) assert.deepEqual(parseAgreed(doc('graphs/a.html').replace('Agreed.',phrase),'demo'),{none:true},phrase); });
test('F5 generic stems and phone desktop pair',()=>{ const text='## Decision Log\n| Approved mockup-one, mockup-two, each in phone and desktop files |\n### Mockups\nAll under `docs/plans/demo/graphs/`; each `-phone` file is 390x844 and each `-desktop` file 1280x800.\n| File pair | Screen |\n|---|---|\n| mockup-one-{phone,desktop}.html | One |\n| mockup-two-{phone,desktop}.html | Two |'; assert.equal(parseAgreed(text,'demo').set.length,4); });
test('F6 names containing double dots are rejected',()=>assert.equal(parseAgreed(doc('graphs/a..b.html'),'demo').ambiguous,true));
test('F7 adversarial list inputs finish promptly',()=>{ for(const line of ['- graphs/a.html — Title '+ ' '.repeat(200000)+'x', '- '+ '{'.repeat(200000), '|'.repeat(200000)]) { const start=Date.now(); parseAgreed('### Mockups\nAgreed.\n'+line,'demo'); assert.ok(Date.now()-start<1000); } });
test('F8 fixtures read complete plan files',()=>{ assert.equal(fixtures['mockup-gallery'], fs.readFileSync(path.join(__dirname, '../../docs/plans/mockup-gallery/PLAN.md'), 'utf8')); assert.ok(fixtures['mockup-gallery'].includes('## Check Once Built')); });

test('Decision Log trims long punctuation runs promptly', () => {
  const input = '# Mockups\nAgreed.\n- graphs/a.html — A (800 x 600)\n# Decision Log\nAgreed graphs/' + '.'.repeat(200000) + 'x';
  const start = Date.now();
  parseAgreed(input, 'demo');
  assert.ok(Date.now() - start < 1000);
});

test('finished round mockup reads its frozen primary tip', async () => {
  const t = require('./helpers/finished-round').finishedRound();
  t.project = '/repo'; t.machine = 'remote'; t.slug = 'second';
  let request;
  const hub = { state: { machines: async () => ({}), resolveMachine: async (_registry, name) => name }, client: { call: async (_machine, _route, _method, input) => { request = input; return { content: 'old round' }; } } };
  const result = await require('../app/mockup-files').resolveMember(hub, t, 'mockup');
  assert.equal(result.content, 'old round');
  assert.equal(request.slug, 'first');
  assert.equal(request.source, 'commit');
  assert.equal(request.commit, t.rounds[0].tips.primary);
});

test('finished round mockup opens from its frozen commit when the new checkout lacks it', async () => {
  const { execFileSync } = require('node:child_process');
  const repo = require('../../test-support/run-dir.js').makeTempSync('round-mockup-');
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim();
  const t = require('./helpers/finished-round').finishedRound();
  const dir = path.join(repo, 'docs/plans', t.rounds[0].slug, 'artifacts');
  const card = t.cards.find(c => c.id === 'mockup');
  git('init', '-q');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${card.artifact}.html`), 'old round');
  git('add', '-A'); git('commit', '-qm', 'round 1');
  t.rounds[0].tips.primary = git('rev-parse', 'HEAD');
  git('rm', '-qr', 'docs'); git('commit', '-qm', 'gone');
  t.project = repo; t.worktree = repo; t.machine = 'local'; t.slug = 'second';
  const hub = { state: { machines: async () => ({}), resolveMachine: async () => 'local' } };
  const result = await require('../app/mockup-files').resolveMember(hub, t, 'mockup');
  assert.equal(result.content, 'old round');
});
