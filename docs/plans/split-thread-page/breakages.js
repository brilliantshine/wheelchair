// Used once for the thread page split.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const repo = path.resolve(__dirname, '../../..');
const espree = require(path.join(process.env.WHEELCHAIR_LINT_MODULES || path.join(repo, 'viewer/node_modules'), 'espree'));
const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const base = option('--base');
const root = path.resolve(option('--root') || repo);
const entry = 'viewer/pages/thread.js';
const html = 'viewer/pages/thread.html';
const dir = 'viewer/pages/thread';
const file = (name) => `${dir}/${name}.js`;

// Every anchor is required to occur exactly once in the original file.
function replace(source, before, after) {
  const parts = source.split(before);
  if (parts.length !== 2) throw new Error(`anchor occurs ${parts.length - 1} times: ${JSON.stringify(before)}`);
  return parts.join(after);
}
const edit = (before, after) => (source) => replace(source, before, after);
const swap = (a, b) => (source) => {
  const marker = '__BREAKAGES_SWAP_MARKER__';
  if (source.includes(marker)) throw new Error('swap marker already present');
  return replace(replace(replace(source, a, marker), b, a), marker, b);
};
const cases = [
  ['swapped start calls', entry, swap('startDelegationBar();', 'startSearch();'), /called after .*S4 has it before/],
  ['dropped start call', entry, edit('startSearch();\n', ''), /startSearch is called 0 times/],
  ['dropped import', entry, edit("import './thread/stub.js';\n", ''), /stub\.js is imported 0 times/],
  ['wrong import file', file('cards'), edit("import { sendAsUser } from './messages.js';", "import { sendAsUser } from './archive.js';"), /sendAsUser is imported from archive\.js, which does not export it/],
  ['changed constant', file('refresh'), edit('const POLL_MS = 2000;', 'const POLL_MS = 2001;'), /POLL_MS: the code differs/],
  ['changed let first value', file('thread-data'), edit('export let data = null;', 'export let data = false;'), /data: the code differs/],
  ['wrong setter argument', file('chat-view'), edit('setData(compactData(compactLatest, view));', 'setData(compactLatest);'), /installView: the code differs/],
  ['setter assigns another value', file('thread-data'), edit('return data = value;', 'return data = null;'), /setData: the code differs/],
  ['wrong card function', file('cards'), edit("case 'round': drawRound(card, box); break;", "case 'round': drawNextRound(card, box); break;"), /renderCard: the code differs/],
  ['dropped card argument', file('cards'), edit('drawNextRound(card, box, off, inPinned);', 'drawNextRound(card, box, off);'), /renderCard: the code differs/],
  ['lost early return', file('cards-progress'), edit("if (!inPinned) { if (!off) box.appendChild(el('span', 'progress-text', 'Saved')); return; }", "if (!inPinned) { if (!off) box.appendChild(el('span', 'progress-text', 'Saved')); }"), /drawNextRound: the code differs/],
  ['second value copy', file('cards'), edit('const formCache = new Map();', 'const formCache = new Map();\nconst data = null;'), /data is declared 2 times/],
  ['top-level effect', file('thread-data'), edit('export let data = null;', 'export let data = null;\nwindow.breakageEffect();'), /statement with an effect at the top level/],
  ['missing HTML tag', html, edit('<script type="module" src="/wheelchair/assets/pages/thread/stub.js"></script>', ''), /differs from the old page beyond the listed tags/],
  ['changed comment', file('thread-data'), edit('// ---- derived thread facts ----', '// ---- changed thread facts ----'), /a comment differs/],
  ['local hides import', file('cards-progress'), edit('export function drawRound(card, box) {', 'export function drawRound(card, box) {\n  const thread = null;'), /local thread newly hides the imported name/],
  ['swapped first values', file('page'), swap('export const tools = window.WHEELCHAIR_TOOLS || [];', 'export const PROVIDER_LABEL = Object.fromEntries(tools.map((t) => [t.provider, t.label]));'), /first values out of order/],
  ['setter returns nothing', file('thread-data'), edit('return data = value;', 'data = value;'), /setData: the code differs/],
  ['load-time read of another file', file('cards'), edit('const formCache = new Map();', 'const formCache = new Map(sendAsUser);'), /cards\.js reads sendAsUser of messages\.js while loading/],
  ['changed deep operator', file('cards-progress'), edit('was.done && was.done.can_do.length', 'was.done || was.done.can_do.length'), /drawRound: the code differs/],
  ['comment moved to another function', file('cards-progress'), (s) => replace(replace(s, '  // The pin says where it stands; the chat keeps a plain record of it.\n', ''), 'export function drawRound(card, box) {', 'export function drawRound(card, box) {\n  // The pin says where it stands; the chat keeps a plain record of it.'), /a comment differs/],
  ['statement moved between starts', file('follows'), (s) => replace(replace(s, "  delegationBarEl.id = 'delegation-bar';\n", ''), 'export function startFollows() {', "export function startFollows() {\n  delegationBarEl.id = 'delegation-bar';"), /startDelegationBar: the code differs/],
  ['swapped card arguments', file('cards'), edit('drawNextRound(card, box, off, inPinned);', 'drawNextRound(card, box, inPinned, off);'), /renderCard: the code differs/],
  ['changed string', file('cards-progress'), edit("'Next round: ' + card.title", "'Next turn: ' + card.title"), /drawNextRound: the code differs/],
];

function run(copy) {
  return spawnSync(process.execPath, [path.join(__dirname, 'compare.js'), '--base', base, '--root', copy], { encoding: 'utf8' });
}
function first(result) {
  return (result.stdout + result.stderr).trim().split('\n')[0] || '(no message)';
}
function main() {
  if (!base || args.some((v, i) => !['--base', '--root'].includes(v) && !['--base', '--root'].includes(args[i - 1])) || (args.includes('--root') && !option('--root'))) throw new Error('usage: breakages.js --base <commit> [--root <dir>]');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'thread-breakages-'));
  const copy = path.join(temp, 'copy');
  const restore = () => {
    fs.rmSync(copy, { recursive: true, force: true });
    for (const name of [entry, html, dir]) {
      const dest = path.join(copy, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.cpSync(path.join(root, name), dest, { recursive: true });
    }
  };
  try {
    restore();
    const clean = run(copy);
    if (clean.status !== 0) throw new Error(`clean split failed (exit ${clean.status}): ${first(clean)}`);
    console.log(`clean split: ${first(clean)}`);
    let failed = false;
    cases.forEach(([label, name, mutate, expected], i) => {
      try {
        restore();
        const target = path.join(copy, name);
        const changed = mutate(fs.readFileSync(target, 'utf8'));
        if (name.endsWith('.js')) espree.parse(changed, { ecmaVersion: 'latest', sourceType: 'module' });
        fs.writeFileSync(target, changed);
        const result = run(copy);
        const output = result.stdout + result.stderr;
        const matched = output.split('\n').some((line) => line.includes(name) && expected.test(line));
        const ok = result.status === 1 && matched;
        if (!ok) failed = true;
        console.log(`${i + 1}. ${label}: ${ok ? 'caught' : 'MISSED'}: ${first(result)}`);
      } catch (error) {
        failed = true;
        console.log(`${i + 1}. ${label}: COULD NOT MAKE: ${error.message}`);
      }
    });
    if (failed) process.exitCode = 1;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
try { main(); } catch (error) { console.error(`breakages failed: ${error.message}`); process.exitCode = 1; }
