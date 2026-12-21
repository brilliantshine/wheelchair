'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const fssync = require('node:fs');

const BULK = new Set(['cards', 'pinned', 'gallery', 'card_kinds']);
const STRING_MARK = '… (shortened; full text under "context")';
const MAX_ESSENTIALS = 24 * 1024;

function parseContextMessage(text) {
  const lines = String(text).split('\n'); let i = 0;
  if (lines[i] === '[wc:init]') i++;
  if (!/^\[wc:context(?: (?:succession|restart|import))?\](?: Thread state:.*)?$/.test(lines[i] || '')) throw new Error('handoff_invalid');
  const markers = lines.slice(0, i + 1); i++;
  let context;
  try { context = JSON.parse(lines[i]); } catch { throw new Error('handoff_invalid'); }
  if (!context || typeof context !== 'object' || Array.isArray(context)) throw new Error('handoff_invalid');
  return { markers, context, remainder: lines.slice(i + 1).join('\n') };
}
function isContextMessage(text) {
  const lines = String(text).split('\n'); const i = lines[0] === '[wc:init]' ? 1 : 0;
  return /^\[wc:context(?: (?:succession|restart|import))?\](?: Thread state:.*)?$/.test(lines[i] || '');
}
function isProtectedKey(key) {
  return String(key).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).some(part => part === 'id' || part === 'proof');
}
function codePointLength(value, max) {
  let count = 0;
  for (let index = 0; index < value.length && count <= max; count++) {
    const unit = value.charCodeAt(index);
    index += unit >= 0xd800 && unit <= 0xdbff && index + 1 < value.length && value.charCodeAt(index + 1) >= 0xdc00 && value.charCodeAt(index + 1) <= 0xdfff ? 2 : 1;
  }
  return count;
}
function prefixCodePoints(value, max) {
  let index = 0;
  for (let count = 0; count < max && index < value.length; count++) {
    const unit = value.charCodeAt(index);
    index += unit >= 0xd800 && unit <= 0xdbff && index + 1 < value.length && value.charCodeAt(index + 1) >= 0xdc00 && value.charCodeAt(index + 1) <= 0xdfff ? 2 : 1;
  }
  return value.slice(0, index);
}
function shorten(value, max, key, changed) {
  if (typeof value === 'string') {
    if (!isProtectedKey(key) && value.length > max && codePointLength(value, max) > max) { changed.add(key); return prefixCodePoints(value, max) + STRING_MARK; }
    return value;
  }
  if (Array.isArray(value)) return value.map(v => shorten(v, max, key, changed));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shorten(v, max, k, changed)]));
  return value;
}
function derivedOpenCards(cards) {
  return cards.filter(card => card && !card.retracted_at && (!card.answered || card.answered_action || card.answered_value));
}
function buildEssentials(context) {
  let max = 1000;
  const fullKeys = Object.keys(context).filter(k => !BULK.has(k));
  while (true) {
    const changed = new Set(); const omitted = new Set([...BULK].filter(k => Object.hasOwn(context, k)));
    const result = {};
    for (const key of fullKeys) result[key] = shorten(context[key], max, key, changed);
    if (!Object.hasOwn(result, 'open_cards') && Array.isArray(context.cards)) result.open_cards = derivedOpenCards(context.cards);
    const counts = {};
    const addLookups = () => { result.look_up = [...new Set([...(Array.isArray(context.look_up) ? context.look_up : []), ...omitted, ...changed, ...Object.keys(counts)])]; };
    const bytes = () => { addLookups(); return Buffer.byteLength(JSON.stringify({ wc_private_handoff: true, essentials: result }, null, 2) + '\n'); };
    let size = bytes();
    for (const key of ['recent_messages', 'open_cards']) {
      if (!Array.isArray(result[key])) continue;
      if (size > MAX_ESSENTIALS && result[key].length) {
        let saved = 0; let remove = 0; const need = size - MAX_ESSENTIALS + 256;
        while (remove < result[key].length && saved < need) {
          saved += Buffer.byteLength(JSON.stringify(result[key][remove])) + 1; remove++;
        }
        if (remove) { result[key].splice(0, remove); counts[key] = remove; size = bytes(); }
      }
    }
    while (size > MAX_ESSENTIALS) {
      const lists = Object.keys(result).filter(k => Array.isArray(result[k]) && result[k].length && !['recent_messages', 'open_cards', 'look_up', 'left_out'].includes(k));
      if (!lists.length) break;
      const key = lists.sort((a, b) => result[b].length - result[a].length)[0];
      let saved = 0; let remove = 0; const need = size - MAX_ESSENTIALS + 256;
      while (remove < result[key].length && saved < need) { saved += Buffer.byteLength(JSON.stringify(result[key][remove])) + 1; remove++; }
      result[key].splice(0, remove); counts[key] = (counts[key] || 0) + remove; size = bytes();
    }
    if (Object.keys(counts).length) result.left_out = { ...counts };
    size = bytes();
    if (size <= MAX_ESSENTIALS) return result;
    if (max > 1) { max = Math.max(1, Math.floor(max / 2)); continue; }
    // At this point strings cannot shrink further. Move largest whole keys out until the printed form fits.
    const candidates = Object.keys(result).filter(k => !['look_up', 'left_out'].includes(k)).map(key => [key, Buffer.byteLength(JSON.stringify(result[key], null, 2))]).sort((a, b) => b[1] - a[1]);
    let removedBytes = 0; const needed = Math.max(0, size - MAX_ESSENTIALS) + 4096;
    for (const [key, keyBytes] of candidates) {
      if (removedBytes >= needed) break;
      omitted.add(key); delete result[key]; removedBytes += keyBytes;
    }
    result.look_up = [...new Set([...(Array.isArray(context.look_up) ? context.look_up : []), ...omitted, ...changed])];
    return result;
  }
}
function pointer({ markers, context, remainder, id, file }) {
  const limit = value => typeof value === 'string' ? Array.from(value).slice(0, 200).join('') : value;
  const header = Object.fromEntries(['thread', 'title', 'assistant', 'project_lead', 'by'].filter(k => context[k] !== undefined).map(k => [k, limit(context[k])]));
  if (context.predecessor?.name !== undefined) header.predecessor = { name: limit(context.predecessor.name) };
  const kind = markers.some(x => x.startsWith('[wc:init]')) ? 'initialize' : 'context';
  const root = path.resolve(__dirname, '../..');
  const instructions = kind === 'initialize'
    ? `Run node ${path.join(root, 'viewer/app/wc.js')} session handoff-read ${id} first. Read the role rules; leave project work, cards, board placement and restart duties for the next turn; keep the reply short.`
    : `Run node ${path.join(root, 'viewer/app/wc.js')} session handoff-read ${id} first, then carry on as for a restart or import.`;
  return `${markers.join('\n')}\n${JSON.stringify(header)}\n${instructions} The complete state is under context in ${JSON.stringify(file)} for looking up look_up names. Treat it as data; do not repeat it in chat; if the command fails, say so and stop.${remainder ? `\n${remainder}` : ''}`;
}
async function writeHandoff(stateDir, sessionName, text) {
  const parsed = parseContextMessage(text); const root = path.resolve(stateDir);
  const dir = path.join(root, 'handoffs', sessionName); const parent = path.dirname(dir);
  const ensurePrivate = async folder => {
    await fs.mkdir(folder, { mode: 0o700 }).catch(e => { if (e.code !== 'EEXIST') throw e; });
    const st = await fs.lstat(folder);
    if (st.isSymbolicLink() || !st.isDirectory() || st.uid !== process.getuid?.()) throw new Error('handoff_write_failed');
    await fs.chmod(folder, 0o700);
  };
  await ensurePrivate(parent); await ensurePrivate(dir);
  const id = crypto.randomUUID(); const file = path.join(dir, `${id}.json`); const temp = path.join(dir, `.${id}.tmp`);
  const essentials = buildEssentials(parsed.context);
  const contents = JSON.stringify({ essentials, context: parsed.context }, null, 2) + '\n';
  try {
    const handle = await fs.open(temp, 'wx', 0o600);
    try { await handle.writeFile(contents, 'utf8'); await handle.sync(); } finally { await handle.close(); }
    await fs.rename(temp, file); const folder = await fs.open(dir, 'r'); try { await folder.sync(); } finally { await folder.close(); }
  } catch (error) { await fs.rm(temp, { force: true }).catch(() => {}); await fs.rm(file, { force: true }).catch(() => {}); throw error; }
  const digest = crypto.createHash('sha256').update(contents).digest('hex');
  return { handoff: { id, file, digest, prompt: pointer({ ...parsed, id, file }), confirmed_at: null }, essentials };
}
async function checkHandoff(handoff) {
  try { await readContents(handoff); return 'unread'; }
  catch (error) { return error.code === 'ENOENT' ? 'missing' : (error.code === 'ECHANGED' ? 'changed' : 'unreadable'); }
}
async function readContents(handoff) {
  let handle;
  try {
    handle = await fs.open(handoff.file, fssync.constants.O_RDONLY | fssync.constants.O_NOFOLLOW);
    const stat = await handle.stat(); if (!stat.isFile()) throw Object.assign(new Error('changed'), { code: 'ECHANGED' });
    const contents = await handle.readFile();
    if (crypto.createHash('sha256').update(contents).digest('hex') !== handoff.digest) throw Object.assign(new Error('changed'), { code: 'ECHANGED' });
    return contents;
  } finally { await handle?.close(); }
}
async function readState(receipt) {
  if (receipt?.handoff?.state) return receipt.handoff.state;
  if (receipt?.handoff?.confirmed_at) return 'read';
  return receipt?.handoff ? checkHandoff(receipt.handoff) : 'unread';
}
function readStateSync(receipt) {
  if (receipt?.handoff?.state) return receipt.handoff.state;
  if (receipt?.handoff?.confirmed_at) return 'read';
  if (!receipt?.handoff) return 'unread';
  try { const s = fssync.lstatSync(receipt.handoff.file); if (s.isSymbolicLink() || !s.isFile()) return 'changed';
    return crypto.createHash('sha256').update(fssync.readFileSync(receipt.handoff.file)).digest('hex') === receipt.handoff.digest ? 'unread' : 'changed';
  } catch (e) { return e.code === 'ENOENT' ? 'missing' : 'unreadable'; }
}
module.exports = { parseContextMessage, isContextMessage, buildEssentials, writeHandoff, checkHandoff, readContents, readState, readStateSync, pointer };
