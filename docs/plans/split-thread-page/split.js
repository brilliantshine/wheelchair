// Used once for this split; the thread modules own this code now.
'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const repo = path.resolve(__dirname, '../../..');
const modules = process.env.WHEELCHAIR_LINT_MODULES || path.join(repo, 'viewer/node_modules');
const espree = require(path.join(modules, 'espree'));
const eslintScope = require(path.join(modules, 'eslint-scope'));
const manifest = require('./manifest');

// Spec S4: the start functions in call order, each with the first effect it takes and how many.
const STARTS = [
  ['startDelegationBar', 'follows.js', "delegationBarEl.id = 'delegation-bar';", 5],
  ['startSearch', 'navigation.js', 'searchJumps.prepend(searchOpen);', 6],
  ['startOlderButton', 'chat-view.js', "olderButton.addEventListener('click', loadOlder);", 1],
  ['startChatFocus', 'navigation.js', 'window.WCChatFocus = focusChatTarget;', 2],
  ['startDrafts', 'drafts.js', "msgEl.addEventListener('input',", 4],
  ['startPins', 'pins.js', 'try { pinsFolded =', 1],
  ['startColumns', 'layout.js', 'try {', 7],
  ['startFilesToggle', 'files.js', "filesToggle.id = 'files-toggle';", 5],
  ['startHeadMenu', 'head-menu.js', "headEl.addEventListener('pointerdown',", 4],
  ['startFollows', 'follows.js', "followBtn.type = 'button';", 14],
  ['startCopy', 'files.js', "copyEl.id = 'copy';", 4],
  ['startFilesPanel', 'files.js', "filesToggle.addEventListener('click',", 4],
  ['startOverlayKeys', 'mockup-overlay.js', "document.addEventListener('keydown',", 1],
  ['startFilesKeys', 'files.js', "document.addEventListener('keydown',", 1],
  ['startTakeBackNote', 'messages.js', "$('take-back-dismiss').addEventListener", 1],
  ['startPrivateEntry', 'private-entry.js', "window.addEventListener('storage',", 1],
  ['startStickyHeights', 'layout.js', 'syncStickyHeights();', 2],
  ['startSelection', 'chat.js', "document.addEventListener('selectionchange',", 1],
  ['startNoticeMarks', 'layout.js', "window.addEventListener('scroll', markVisibleNotices,", 3],
  ['startReview', 'refresh.js', "for (const decision of ['deny', 'allow'])", 1],
  ['startComposer', 'composer.js', "$('attach').addEventListener", 8],
  ['startVoice', 'voice-replies.js', 'window.WCVoice.attachComposer(', 1],
  ['startJumps', 'layout.js', "decisionJump.addEventListener('click',", 7],
  ['startHelpers', 'lead-status.js', 'try { helpersOpen =', 2],
  ['startPolling', 'refresh.js', 'poll();', 3],
];
// Spec S5: each case of renderCard, in source order, with its function, file and extra inputs.
const CARDS = [
  ['round', 'drawRound', 'cards-progress.js'], ['next_round', 'drawNextRound', 'cards-progress.js', 'off inPinned'],
  ['offer', 'drawOffer', 'cards-plan.js', 'off'], ['idea deferred', 'drawPoints', 'cards-plan.js', 'inPinned'],
  ['question', 'drawQuestion', 'cards-plan.js', 'off inPinned'], ['reach', 'drawReach', 'cards-requests.js', 'off'],
  ['permit', 'drawPermit', 'cards-requests.js', 'off'], ['approval', 'drawApproval', 'cards-plan.js', 'off'],
  ['progress', 'drawProgress', 'cards-progress.js', 'inPinned'], ['needs', 'drawNeeds', 'cards-finish.js'],
  ['merged', 'drawMerged', 'cards-finish.js', 'off'], ['package_done', 'drawPackageDone', 'cards-finish.js'],
  ['done', 'drawDone', 'cards-finish.js'], ['post_verify', 'drawPostVerify', 'cards-finish.js'],
  ['check', 'drawCheck', 'cards-finish.js', 'off'], ['artifact diagram', 'drawArtifact', 'cards.js', 'owner popupFor'],
  ['image', 'drawImage', 'cards.js'], ['file', 'drawFile', 'cards.js'], ['stub', 'drawStub', 'cards.js'],
  ['sudo', 'drawSudo', 'cards-requests.js'], ['command', 'drawCommand', 'cards-requests.js'],
  ['private_secret', 'drawPrivateSecret', 'cards-requests.js'], ['lesson', 'drawLesson', 'cards.js'],
];
// Spec S3: each value written from outside its owner, its setter and the functions that write it.
const SETTERS = {
  data: ['setData', 'installView acceptArchive fetchChat'],
  compactView: ['setCompactView', 'fetchChat'],
  compactBehind: ['setCompactBehind', 'fetchChat'],
  compactLatest: ['setCompactLatest', 'acceptArchive fetchChat fetchChat'],
  navigationToken: ['setNavigationToken', 'focusChatTarget startChatFocus fetchChat fetchChat startJumps'],
  noticeOpening: ['setNoticeOpening', 'render fetchChat'],
  initialHash: ['setInitialHash', 'fetchChat'],
  gallerySelection: ['setGallerySelection', 'focusChatTarget focusChatTarget focusChatTarget focusChatTarget'],
  pending: ['setPending', 'renderChat fetchChat'],
  startError: ['setStartError', 'renderDead'],
  isPersonalAssistant: ['setIsPersonalAssistant', 'render'],
  decisionId: ['setDecisionId', 'render'],
  archiveAsk: ['setArchiveAsk', 'setMenuOpen renderHead renderHead'],
  exportAsk: ['setExportAsk', 'setMenuOpen renderHead renderHead renderHead'],
  archiveFocusHead: ['setArchiveFocusHead', 'renderHead'],
  followsLoadedThread: ['setFollowsLoadedThread', 'renderHead'],
  menuOpen: ['writeMenuOpen', 'acceptArchive'],
  headDirty: ['setHeadDirty', 'renderHead renderHead render'],
  handoffState: ['setHandoffState', 'fetchChat fetchChat fetchChat'],
  handoffKey: ['setHandoffKey', 'fetchChat fetchChat fetchChat'],
  attachments: ['setAttachments', 'applyPlSnapshot'],
  answerFocus: ['setAnswerFocus', 'drawMerged'],
};
// Spec S4: values that need an effect's result, declared empty and assigned where the old declaration stood.
const LATE = { schedules: 'const', isPersonalAssistant: 'let' };
const MOVED_TEST = 'stubEditing && !canEditStub(t)';
const STALE = 'endStaleStubEdit';
const ENTRY_JOB = 'Thread page: loads every feature file, then starts the features in order';
const HTML_TAG = '<script src="/wheelchair/assets/pages/thread.js" defer></script>';
const NEVER_LOCAL = [STALE, ...STARTS.map((s) => s[0]), ...CARDS.map((c) => c[1]), ...Object.values(SETTERS).map((s) => s[0])];

const argv = process.argv.slice(2);
const option = (name) => { const i = argv.indexOf(name); return i < 0 ? null : argv[i + 1]; };
function refuse(message) { console.error(`split.js refused: ${message}`); process.exit(1); }
const base = option('--base');
if (!base) refuse('pass --base <commit>');
const out = path.resolve(option('--out') || repo);
const show = (file) => execFileSync('git', ['show', `${base}:${file}`], { cwd: repo, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const source = show('viewer/pages/thread.js');
const html = show('viewer/pages/thread.html');

const parse = (text, sourceType) => espree.parse(text, { ecmaVersion: 'latest', sourceType, range: true, loc: true, comment: true, tokens: true });
const analyze = (tree, sourceType) => eslintScope.analyze(tree, { ecmaVersion: 2022, sourceType, childVisitorKeys: espree.VisitorKeys, fallback: 'iteration' });
const FUNCTIONS = ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'];
const parents = new WeakMap();
function walk(node, visit) {
  visit(node);
  for (const key of espree.VisitorKeys[node.type] || []) {
    for (const child of [node[key]].flat()) if (child && typeof child.type === 'string') { parents.set(child, node); walk(child, visit); }
  }
}

// ---- the old file ----
let ast;
try { ast = parse(source, 'script'); } catch (error) { refuse(`the old thread.js does not parse at line ${error.lineNumber}: ${error.message}`); }
const wrapper = ast.body.length === 1 && ast.body[0].expression?.callee;
if (!wrapper || wrapper.type !== 'FunctionExpression' || wrapper.params.length || ast.body[0].expression.arguments.length) refuse('thread.js is no longer one (function () { ... })() wrapper');
const body = wrapper.body.body;
if (body[0]?.directive !== 'use strict') refuse("the wrapper no longer starts with 'use strict'");
const manager = analyze(ast, 'script');
const wrapperScope = manager.acquire(wrapper);
const lineStarts = [0];
for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1)) lineStarts.push(i + 1);
function lineOf(offset) {
  let low = 0, high = lineStarts.length - 1;
  while (low < high) { const mid = Math.ceil((low + high) / 2); if (lineStarts[mid] <= offset) low = mid; else high = mid - 1; }
  return low + 1;
}
const text = (node) => source.slice(node.range[0], node.range[1]);
const literals = [];
walk(ast, (node) => {
  const at = `line ${node.loc.start.line}`;
  if (node.type === 'WithStatement') refuse(`with at ${at}`);
  if (node.type === 'Identifier' && node.name === 'eval') refuse(`eval at ${at}`);
  if (node.type === 'TemplateElement' || (node.type === 'Literal' && typeof node.value === 'string')) literals.push(node.range);
  if (node.type === 'ThisExpression') {
    let up = node;
    while (up && !(FUNCTIONS.includes(up.type) && up.type !== 'ArrowFunctionExpression')) up = parents.get(up);
    if (!up || up === wrapper) refuse(`this at the wrapper's level, ${at}`);
  }
});
const wrapperArguments = wrapperScope.set.get('arguments');
if (wrapperArguments?.references.length) refuse(`arguments at the wrapper's level, line ${wrapperArguments.references[0].identifier.loc.start.line}`);
const inLiteral = (offset) => literals.some(([start, end]) => start < offset && offset < end);

// ---- manifest ----
const owner = new Map();
for (const [file, item] of Object.entries(manifest)) {
  for (const name of item.names) {
    if (owner.has(name)) refuse(`${name} is assigned twice: ${owner.get(name)} and ${file}`);
    owner.set(name, file);
  }
  for (const name of item.changing) if (!item.names.includes(name)) refuse(`${file} marks ${name} as changing but does not own it`);
  const starts = STARTS.filter((s) => s[1] === file).map((s) => s[0]);
  if (starts.join() !== item.starts.join()) refuse(`${file} lists start functions [${item.starts.join(' ')}], not [${starts.join(' ')}]`);
}
const order = Object.keys(manifest);
for (const [, fn, file] of [...STARTS.map((s) => [null, s[0], s[1]]), ...CARDS]) if (!manifest[file]) refuse(`${fn} belongs to ${file}, which the manifest lacks`);
const declared = new Map();
for (const variable of wrapperScope.variables) {
  if (variable.name === 'arguments' && !variable.defs.length) continue;
  const def = variable.defs[0];
  const statement = def.type === 'FunctionName' ? def.node : def.parent;
  if (!body.includes(statement)) refuse(`${variable.name} at line ${def.name.loc.start.line} is page-wide but not declared by a top-level statement`);
  if (!owner.has(variable.name)) refuse(`${variable.name} at line ${def.name.loc.start.line} is not assigned to a file`);
  if (statement.kind === 'let' && !manifest[owner.get(variable.name)].changing.includes(variable.name)) refuse(`let ${variable.name} is not marked as changing`);
  declared.set(variable.name, statement);
}
for (const [name, file] of owner) if (!declared.has(name)) refuse(`${file} names ${name}, which the old file does not declare`);
for (const name of NEVER_LOCAL) if (declared.has(name)) refuse(`the new function ${name} has the name of an old page-wide value`);

// ---- statements with their comments ----
const comments = ast.comments;
for (const comment of comments) if (comment.range[0] < wrapper.body.range[0] || comment.range[1] > wrapper.body.range[1]) refuse(`comment outside the wrapper, line ${comment.loc.start.line}`);
const trailing = body.map((node, i) => {
  const next = body[i + 1]?.range[0] ?? wrapper.body.range[1];
  return comments.filter((c) => c.range[0] >= node.range[1] && c.range[0] < next && c.loc.start.line === node.loc.end.line);
});
const segments = body.map((node, i) => {
  const previous = i ? trailing[i - 1].at(-1)?.range[1] ?? body[i - 1].range[1] : wrapper.body.range[0] + 1;
  const leading = comments.filter((c) => c.range[0] >= previous && c.range[0] < node.range[0]);
  const start = leading[0]?.range[0] ?? node.range[0];
  return { node, start, end: trailing[i].at(-1)?.range[1] ?? node.range[1], blank: /\n[ \t]*\n/.test(source.slice(previous, start)) };
});
if (segments[0].start !== body[0].range[0] || segments[0].end !== body[0].range[1]) refuse("a comment is attached to 'use strict'");
if (comments.some((c) => c.range[0] >= segments.at(-1).end)) refuse('a comment follows the last statement of the wrapper');

// ---- anchors: renderCard's cases, the moved statement of render ----
const edits = [];
const edit = (start, end, replacement, origin = lineOf(start)) => edits.push({ start, end, text: replacement, origin });
function only(list, what) {
  if (list.length !== 1) refuse(`expected exactly one ${what}, found ${list.length}`);
  return list[0];
}
const functionNamed = (name) => only(body.filter((n) => n.type === 'FunctionDeclaration' && n.id.name === name), `function ${name}`);
const renderCard = functionNamed('renderCard');
const picker = only(renderCard.body.body.filter((n) => n.type === 'SwitchStatement' && text(n.discriminant) === 'card.kind'), 'switch (card.kind) in renderCard');
const groups = [];
let labels = [];
for (const item of picker.cases) {
  labels.push(item);
  if (!item.consequent.length) continue;
  groups.push({ labels, consequent: item.consequent });
  labels = [];
}
const fallback = groups.pop();
if (fallback.labels.length !== 1 || fallback.labels[0].test !== null) refuse('renderCard no longer ends with its default case');
const found = groups.map((g) => g.labels.map((c) => c.test?.value).join(' '));
if (found.join() !== CARDS.map((c) => c[0]).join()) refuse(`renderCard's cases changed: ${found.join(', ')}`);
const renderCardScope = manager.acquire(renderCard);
const within = (node, range) => node.range[0] >= range[0] && node.range[1] <= range[1];
const draws = groups.map((group, i) => {
  const [kinds, fn, file, extra = ''] = CARDS[i];
  const block = group.consequent[0];
  if (group.consequent.length !== 1 || block.type !== 'BlockStatement' || block.body.at(-1)?.type !== 'BreakStatement') refuse(`case ${kinds} is no longer one block ending in break`);
  const inside = manager.scopes.flatMap((s) => s.references).filter((r) => within(r.identifier, block.range) && r.resolved?.scope === renderCardScope
    && !within(r.resolved.defs[0].name, block.range));
  if (inside.some((r) => r.isWrite() && !r.init)) refuse(`case ${kinds} writes a local of renderCard`);
  const used = [...new Set(inside.map((r) => r.identifier.name))].filter((name) => name !== 'card' && name !== 'box').sort();
  const extras = extra.split(' ').filter(Boolean);
  if (used.join() !== [...extras].sort().join()) refuse(`case ${kinds} reads [${used.join(' ')}] from renderCard, not [${extra}]`);
  const open = source.indexOf('\n', block.range[0]) + 1;
  const close = lineStarts[block.loc.end.line - 1];
  if (source.slice(block.range[0] + 1, open).trim() || source.slice(close, block.range[1] - 1).trim()) refuse(`case ${kinds}: the braces of its block no longer end and start their lines`);
  const leaving = [];
  walk(block, (node) => {
    let up = node;
    const crosses = (stop) => { while ((up = parents.get(up)) && up !== block) if (stop.test(up.type)) return false; return true; };
    if (node.type === 'ReturnStatement' && crosses(/Function/)) refuse(`case ${kinds} returns from renderCard at line ${node.loc.start.line}`);
    if (node.type === 'ContinueStatement' && crosses(/Function|^For|While/)) refuse(`case ${kinds} continues outside its block at line ${node.loc.start.line}`);
    if (node.type !== 'BreakStatement') return;
    if (node.label) refuse(`case ${kinds} has a labelled break at line ${node.loc.start.line}`);
    if (crosses(/Function|^For|While|SwitchStatement/)) leaving.push(node);
  });
  const last = block.body.at(-1);
  for (const node of leaving) {
    if (node !== last) { edit(node.range[0], node.range[1], 'return;'); continue; }
    // Drop the final break, with its line when it has one to itself.
    const line = lineStarts[node.loc.start.line - 1];
    const end = source.indexOf('\n', node.range[1]);
    const alone = !source.slice(line, node.range[0]).trim() && !source.slice(node.range[1], end).trim();
    edit(alone ? line - 1 : node.range[0], alone ? end : node.range[1], '');
  }
  const args = ['card', 'box', ...extras];
  edit(block.range[0], block.range[1], `${fn}(${args.join(', ')}); break;`, null);
  return { fn, file, args, block, start: open, end: close - 1 };
});

const render = functionNamed('render');
const stale = [];
walk(render, (node) => { if (node.type === 'IfStatement' && text(node.test) === MOVED_TEST) stale.push(node); });
const moved = only(stale, `if (${MOVED_TEST}) in render`);
const renderScope = manager.acquire(render);
const movedRefs = manager.scopes.flatMap((s) => s.references).filter((r) => within(r.identifier, moved.range) && r.resolved?.scope === renderScope);
if (movedRefs.some((r) => r.identifier.name !== 't' || r.isWrite())) refuse('the moved statement of render uses more than t');
walk(moved, (node) => { if (/^(Return|Break|Continue)Statement$/.test(node.type)) refuse(`the moved statement of render leaves it at line ${node.loc.start.line}`); });
edit(moved.range[0], moved.range[1], `${STALE}(t);`, null);
for (const name of ['card', 'box', 'off', 'inPinned', 'owner', 'popupFor', 't', 'value']) if (declared.has(name)) refuse(`the new parameter ${name} hides a page-wide value`);

// ---- pieces: every run of old text, the file it goes to, and what holds it ----
const pieces = [];
const effects = [];
segments.slice(1).forEach((segment, index) => {
  const { node, start, end } = segment;
  const i = index + 1;
  if (node.type !== 'FunctionDeclaration' && node.type !== 'VariableDeclaration') { effects.push({ ...segment, i }); return; }
  const names = node.type === 'FunctionDeclaration' ? [node.id.name] : node.declarations.map((d) => d.id.name);
  if (node.type === 'VariableDeclaration' && node.declarations.some((d) => d.id.type !== 'Identifier')) refuse(`destructuring at line ${node.loc.start.line}`);
  const late = names.find((name) => name in LATE);
  if (late) {
    const d = node.declarations[0];
    if (names.length !== 1 || node.kind !== LATE[late] || d.init?.type !== 'CallExpression') refuse(`${late} is no longer one ${LATE[late]} set from a call`);
    pieces.push({ file: owner.get(late), kind: 'decl', names, i, blank: segment.blank, synthetic: `let ${late};`, origin: node.loc.start.line, caller: late });
    edit(node.range[0], d.id.range[0], '');
    effects.push({ ...segment, i });
    return;
  }
  const exclude = node === renderCard ? draws.map((d) => d.block.range) : node === render ? [moved.range] : [];
  const files = [...new Set(names.map((name) => owner.get(name)))];
  if (files.length === 1) { pieces.push({ file: files[0], kind: 'decl', names, i, start, end, blank: segment.blank, exclude, at: node.range[0], caller: names[0] }); return; }
  // One statement for two files: one statement per file, names in the old order.
  if (start !== node.range[0] || end !== node.range[1]) refuse(`line ${node.loc.start.line} splits a statement that has comments`);
  for (const file of files) {
    const mine = node.declarations.filter((d) => owner.get(d.id.name) === file);
    pieces.push({ file, kind: 'decl', names: mine.map((d) => d.id.name), i, blank: segment.blank, declarators: mine, keyword: node.kind, caller: mine[0].id.name });
  }
});
let next = 0;
for (const [fn, file, anchor, count] of STARTS) {
  const run = effects.slice(next, next + count);
  const code = (e) => source.slice(e.node.range[0], e.node.range[1]);
  if (run.length !== count || !code(run[0]).startsWith(anchor)) refuse(`effect at a file's top level: no start function takes line ${run[0]?.node.loc.start.line} (${run[0] && code(run[0]).split('\n')[0]}); ${fn} expects ${count} effects from "${anchor}"`);
  for (const e of run) pieces.push({ file, kind: 'start', fn, i: e.i, start: e.start, end: e.end, blank: e.blank, caller: fn });
  next += count;
}
if (next !== effects.length) refuse(`effect at a file's top level: no start function takes line ${effects[next].node.loc.start.line}`);
for (const d of draws) pieces.push({ file: d.file, kind: 'draw', draw: d, start: d.start, end: d.end, caller: d.fn });
pieces.push({ file: owner.get('canEditStub'), kind: 'stale', start: moved.range[0], end: moved.range[1], caller: STALE });

// ---- page-wide names each piece uses, the setters and the imports ----
const refs = manager.scopes.flatMap((s) => s.references).filter((r) => r.resolved?.scope === wrapperScope && !r.init);
const uses = new Map(order.map((file) => [file, new Set()]));
const writers = new Map();
const newOwner = new Map([[STALE, owner.get('canEditStub')], ...draws.map((d) => [d.fn, d.file])]);
const piecesRefs = (piece) => {
  if (piece.declarators) return refs.filter((r) => piece.declarators.some((d) => within(r.identifier, d.range)));
  if (piece.synthetic) return [];
  return refs.filter((r) => r.identifier.range[0] >= piece.start && r.identifier.range[1] <= piece.end
    && !(piece.exclude || []).some((range) => within(r.identifier, range)));
};
for (const piece of pieces) {
  for (const ref of piecesRefs(piece)) {
    const name = ref.identifier.name, home = owner.get(name);
    if (home === piece.file) continue;
    if (!ref.isWrite()) { uses.get(piece.file).add(name); continue; }
    const setter = SETTERS[name]?.[0];
    const node = ref.identifier, parent = parents.get(node);
    const where = `${name} (owned by ${home}) at line ${node.loc.start.line} in ${piece.file}`;
    if (!setter) refuse(`write to ${where}, which has no setter`);
    if (parent.type === 'AssignmentExpression' && parent.operator === '=' && parent.left === node) {
      const value = ast.tokens[ast.tokens.findIndex((t) => t.value === '=' && t.range[0] >= node.range[1]) + 1];
      if (source.slice(node.range[0], value.range[0]).includes('\n') || comments.some((c) => c.range[0] >= node.range[0] && c.range[0] < value.range[0])) refuse(`write to ${where} is broken across lines or has a comment`);
      edit(parent.range[0], value.range[0], `${setter}(`);
      edit(parent.range[1], parent.range[1], ')');
    } else if (parent.type === 'UpdateExpression' && parent.operator === '++' && (parent.prefix || parents.get(parent).type === 'ExpressionStatement')) {
      // setX returns the new value, which is what ++x gives; x++ only where its value is unused.
      edit(parent.range[0], parent.range[1], `${setter}(${name} + 1)`);
      uses.get(piece.file).add(name);
    } else refuse(`write to ${where} is not x = value, ++x or a bare x++`);
    uses.get(piece.file).add(setter);
    newOwner.set(setter, home);
    if (!writers.has(name)) writers.set(name, []);
    writers.get(name).push(piece.caller);
  }
}
const sorted = (list) => [...list].sort().join(' ');
for (const [name, [setter, callers]] of Object.entries(SETTERS)) {
  const actual = sorted(writers.get(name) || []), expected = sorted(callers.split(' '));
  if (actual !== expected) refuse(`${setter} is written from [${actual}], not the Spec's [${expected}]`);
}
for (const d of draws) if (d.file !== owner.get('renderCard')) uses.get(owner.get('renderCard')).add(d.fn);
if (newOwner.get(STALE) !== owner.get('render')) uses.get(owner.get('render')).add(STALE);
const homeOf = (name) => owner.get(name) ?? newOwner.get(name);
const exported = new Set([...uses.values()].flatMap((set) => [...set]));
for (const piece of pieces) {
  if (piece.kind !== 'decl' || !piece.names.some((name) => exported.has(name))) continue;
  piece.exported = true;
  if (!piece.synthetic && !piece.declarators) edit(piece.at, piece.at, 'export ', null);
}
edits.sort((a, b) => a.start - b.start || a.end - b.end);

// ---- text ----
// Old text [start, end) with the edits applied and `dedent` spaces removed; each line remembers its old lines.
function copyLines(start, end, dedent, exclude = []) {
  const first = lineStarts[lineOf(start) - 1];
  // A run that starts in the middle of a line takes that line's indentation.
  const lines = [{ text: start === first ? '' : /^[ \t]*/.exec(source.slice(first))[0], old: new Set(), from: first }];
  const add = (value, offset, origin) => {
    value.split('\n').forEach((part, k) => {
      if (k) lines.push({ text: '', old: new Set(), from: offset === null ? null : offset + value.split('\n').slice(0, k).join('\n').length + 1 });
      const line = lines.at(-1);
      line.text += part;
      if (!/\S/.test(part)) return;
      const old = offset === null ? origin : lineOf(offset) + k;
      if (old) line.old.add(old);
    });
  };
  let cursor = start;
  for (const item of edits) {
    if (item.start < cursor || item.end > end) continue;
    // A piece cut out of a larger one takes none of the edits that cut it out.
    if (item.start === start && item.end === end && exclude.length) continue;
    add(source.slice(cursor, item.start), cursor);
    add(item.text, null, item.origin);
    cursor = item.end;
  }
  add(source.slice(cursor, end), cursor);
  for (const line of lines) {
    if (line.from !== null && inLiteral(line.from)) continue;
    if (!line.text.trim()) line.text = '';
    else if (line.text.startsWith(' '.repeat(dedent))) line.text = line.text.slice(dedent);
    else refuse(`line ${[...line.old][0]} is indented less than the ${dedent} spaces to remove`);
  }
  return lines;
}
const fresh = (value, ...old) => ({ text: value, old: new Set(old) });
function block(pieceList, dedent) {
  const lines = [];
  let previous = null;
  for (const piece of pieceList) {
    const own = piece.synthetic ? [fresh(`${piece.exported ? 'export ' : ''}${piece.synthetic}`, piece.origin)]
      : piece.declarators ? [fresh(`${piece.exported ? 'export ' : ''}${piece.keyword} ${piece.declarators.map(text).join(', ')};`,
        ...piece.declarators.map((d) => d.loc.start.line))]
        : copyLines(piece.start, piece.end, dedent);
    const gap = previous && !previous.setters && previous.i === piece.i - 1 && !previous.synthetic && !piece.synthetic
      ? source.slice(previous.end, piece.start) : null;
    if (gap !== null && !gap.includes('\n')) {
      const last = lines.at(-1);
      last.text += gap + own[0].text.trimStart();
      for (const old of own[0].old) last.old.add(old);
      lines.push(...own.slice(1));
    } else {
      if (previous && segments.slice(previous.i + 1, piece.i + 1).some((s) => s.blank)) lines.push(fresh(''));
      lines.push(...own);
    }
    const setters = piece.kind === 'decl' ? piece.names.filter((name) => newOwner.has(SETTERS[name]?.[0])) : [];
    for (const name of setters) lines.push(fresh(`export function ${SETTERS[name][0]}(value) { return ${name} = value; }`));
    previous = { ...piece, setters: setters.length > 0 };
  }
  return lines;
}
const rank = (name) => order.indexOf(homeOf(name)) * 100000 + (declared.has(name) ? body.indexOf(declared.get(name)) : 90000);
function importLines(names, prefix) {
  const from = new Map();
  for (const name of [...names].sort((a, b) => rank(a) - rank(b))) {
    const home = homeOf(name);
    if (!from.has(home)) from.set(home, []);
    from.get(home).push(name);
  }
  return [...from].map(([file, list]) => fresh(`import { ${list.join(', ')} } from '${prefix}${file}';`));
}
const outputs = new Map();
for (const file of order) {
  const mine = pieces.filter((p) => p.file === file);
  const lines = [fresh(`// ${manifest[file].job}`), ...importLines(uses.get(file), './')];
  const sections = [block(mine.filter((p) => p.kind === 'decl'), 2)];
  for (const [fn] of STARTS.filter((s) => s[1] === file)) {
    sections.push([fresh(`export function ${fn}() {`), ...block(mine.filter((p) => p.fn === fn), 0), fresh('}')]);
  }
  for (const { draw: d } of mine.filter((p) => p.kind === 'draw')) {
    const head = `${exported.has(d.fn) ? 'export ' : ''}function ${d.fn}(${d.args.join(', ')}) {`;
    sections.push([fresh(head, d.block.loc.start.line), ...copyLines(d.start, d.end, 6), fresh('}', d.block.loc.end.line)]);
  }
  if (mine.some((p) => p.kind === 'stale')) {
    sections.push([fresh(`${exported.has(STALE) ? 'export ' : ''}function ${STALE}(t) {`), ...copyLines(moved.range[0], moved.range[1], 2, [moved.range]), fresh('}')]);
  }
  for (const section of sections) if (section.length) lines.push(fresh(''), ...section);
  outputs.set(`viewer/pages/thread/${file}`, lines);
}
const startFiles = new Map(STARTS.map(([fn, file]) => [file, []]));
for (const [fn, file] of STARTS) startFiles.get(file).push(fn);
if (order[0] !== 'page.js') refuse('page.js must come first in the manifest');
outputs.set('viewer/pages/thread.js', [fresh(`// ${ENTRY_JOB}`),
  ...order.map((file) => fresh(startFiles.has(file) ? `import { ${startFiles.get(file).join(', ')} } from './thread/${file}';` : `import './thread/${file}';`)),
  fresh(''), ...STARTS.map(([fn]) => fresh(`${fn}();`))]);

// ---- the same rules on the result ----
function check() {
  const files = new Map();
  for (const [file, lines] of outputs) {
    const code = lines.map((l) => l.text).join('\n') + '\n';
    let tree;
    try { tree = parse(code, 'module'); } catch (error) { refuse(`${file}:${error.lineNumber} does not parse: ${error.message}`); }
    walk(tree, () => {});
    const names = tree.body.filter((n) => n.type === 'ExportNamedDeclaration').flatMap((n) => n.declaration.declarations?.map((d) => d.id.name) ?? [n.declaration.id.name]);
    files.set(file, { tree, names: new Set(names) });
  }
  for (const [file, { tree }] of files) {
    const entry = file === 'viewer/pages/thread.js';
    const scopes = analyze(tree, 'module');
    const moduleScope = scopes.globalScope.childScopes.find((s) => s.type === 'module');
    const imports = new Map();
    for (const node of tree.body) {
      if (node.type === 'ImportDeclaration') {
        const target = path.posix.join(path.posix.dirname(file), node.source.value);
        if (!files.has(target)) refuse(`${file} imports ${node.source.value}, which is not written`);
        for (const specifier of node.specifiers) {
          const name = specifier.local.name;
          if (specifier.imported?.name !== name || !files.get(target).names.has(name)) refuse(`${file} imports ${name}, which ${target} does not export under that name`);
          imports.set(name, path.posix.basename(target));
        }
      } else if (!(entry ? node.type === 'ExpressionStatement' && node.expression.callee?.type === 'Identifier'
        : /^(ExportNamed|Variable|Function)Declaration$/.test(node.type))) refuse(`effect at a file's top level: ${file}:${node.loc.start.line}`);
    }
    for (const ref of scopes.globalScope.through) {
      const name = ref.identifier.name;
      if (declared.has(name) || NEVER_LOCAL.includes(name)) refuse(`${file}:${ref.identifier.loc.start.line} uses ${name} without an import`);
    }
    const resolved = new Map();
    for (const scope of scopes.scopes) {
      for (const ref of scope.references) if (ref.resolved) resolved.set(ref.identifier, ref.resolved);
      if (scope === moduleScope || scope === scopes.globalScope) continue;
      // Moved code keeps the locals that already hid a page-wide name; only the new names could be newly hidden.
      for (const { name, defs } of scope.variables) {
        if (NEVER_LOCAL.includes(name) && moduleScope.set.has(name)) refuse(`${file}:${defs[0].name.loc.start.line} the local ${name} newly hides an imported name, setter or new function`);
      }
    }
    for (const variable of moduleScope.variables) {
      if (imports.has(variable.name) && variable.references.some((r) => r.isWrite())) refuse(`${file} writes the imported name ${variable.name}`);
    }
    if (entry) continue;
    // Load rules: what runs while the file loads may use another file only if that file is page.js.
    const followed = new Set();
    const load = (node, via) => {
      if (FUNCTIONS.includes(node.type)) {
        const parent = parents.get(node);
        if (parent?.type !== 'CallExpression' && parent?.type !== 'NewExpression') return;
        node = node.body;
      }
      if (node.type === 'Identifier') {
        const variable = resolved.get(node);
        if (variable?.scope !== moduleScope) return;
        const name = variable.name;
        if (imports.has(name)) {
          if (imports.get(name) !== 'page.js') refuse(`load-time read of ${name} from ${imports.get(name)} in ${file}${via}`);
          return;
        }
        const def = variable.defs[0];
        const fn = def.type === 'FunctionName' ? def.node : def.node.init;
        const parent = parents.get(node);
        if ((parent?.type === 'CallExpression' || parent?.type === 'NewExpression') && FUNCTIONS.includes(fn?.type) && !followed.has(fn)) {
          followed.add(fn);
          load(fn.body, ` through ${name}()`);
        }
        return;
      }
      for (const key of espree.VisitorKeys[node.type] || []) for (const child of [node[key]].flat()) if (child?.type) load(child, via);
    };
    for (let node of tree.body) {
      node = node.declaration ?? node;
      if (node.type === 'VariableDeclaration') for (const d of node.declarations) if (d.init) load(d.init, '');
    }
  }
}
check();

// ---- write ----
if (html.split(HTML_TAG).length !== 2) refuse('thread.html no longer has exactly one tag for thread.js');
const tag = (name) => `<script type="module" src="/wheelchair/assets/pages/${name}"></script>`;
const page = html.replace(HTML_TAG, () => [tag('thread.js'), ...order.map((file) => tag(`thread/${file}`))].join('\n'));
const folder = path.join(out, 'viewer/pages/thread');
if (fs.existsSync(folder)) for (const name of fs.readdirSync(folder)) if (!manifest[name]) refuse(`${path.join(folder, name)} is not in the manifest; move it away first`);

const lineMap = {};
const count = source.split('\n').length - 1;
for (let line = 1; line <= count; line++) lineMap[line] = [];
for (const [file, lines] of outputs) lines.forEach((line, i) => { for (const old of line.old) lineMap[old].push({ file, line: i + 1 }); });
const dropped = new Set([1, 2, count]);
for (const d of draws) {
  const last = d.block.body.at(-1);
  dropped.add(last.loc.start.line);
}
for (let line = 1; line <= count; line++) {
  const value = source.slice(lineStarts[line - 1], lineStarts[line]);
  if (value.trim() && !lineMap[line].length && !dropped.has(line)) refuse(`old line ${line} has no place in the new files: ${value.trim()}`);
}

fs.mkdirSync(folder, { recursive: true });
for (const [file, lines] of outputs) fs.writeFileSync(path.join(out, file), lines.map((l) => l.text).join('\n') + '\n');
fs.writeFileSync(path.join(out, 'viewer/pages/thread.html'), page);
if (option('--line-map')) fs.writeFileSync(path.resolve(option('--line-map')), JSON.stringify(lineMap) + '\n');
console.log(`Wrote ${outputs.size} scripts and thread.html under ${out}: ${[...writers.keys()].length} setters, ${[...writers.values()].flat().length} writes through them`);
