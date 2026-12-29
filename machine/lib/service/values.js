'use strict';
const path = require('node:path');
const os = require('node:os');


function stripAnsi(text) {
  return typeof text === 'string'
    ? text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g, '')
    : text;
}
const listWords = items => items.slice(0, -1).join(', ') + ' or ' + items.at(-1);
function threadName(id) { if (typeof id !== 'string' || !/^[A-Za-z0-9._-]+$/.test(id) || id.includes('..')) die('invalid thread id'); return id; }
function uploadName(name) {
  const clean = String(name || '').replace(/[^A-Za-z0-9._-]/g, '-').replace(/^\.+/, '');
  const match = /^(.*)(\.[^.]{1,10})$/.exec(clean);
  const ext = match ? match[2] : '';
  const stem = (match ? match[1] : clean).slice(0, 100 - ext.length) || 'file';
  return stem + ext;
}
const validSlug = (slug) => typeof slug === 'string' && /^[a-z0-9][a-z0-9._-]{0,79}$/.test(slug) && slug !== '.' && slug !== '..';
const storedName = name => typeof name === 'string' && /^[0-9]+-[A-Za-z0-9._-]+$/.test(name);

// A refusal of the request itself: 400, so the hub and agents report it rather than retry.
function die(message) { throw Object.assign(new Error(message), { status: 400 }); }
function safeName(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(value) || value.includes('..')) die(`invalid ${label}`);
  return value;
}
function accountDir(dir, id) {
  if (dir === null || dir === undefined) return null;
  if (typeof dir !== 'string' || !dir.startsWith('~/')) die('invalid account dir');
  const expanded = path.resolve(os.homedir(), dir.slice(2));
  const base = path.join(os.homedir(), '.wheelchair', 'accounts');
  const name = path.basename(expanded);
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name) || dir !== `~/.wheelchair/accounts/${name}` || expanded !== path.join(base, name) || (id && id !== name)) die('invalid account dir');
  return expanded;
}
function json(value) { return JSON.stringify(value); }
function shellQuote(value) { return `'${String(value).replace(/'/g, `'\\''`)}'`; }
module.exports = { die, json, listWords, stripAnsi, shellQuote, threadName, safeName, validSlug, storedName, uploadName, accountDir };
