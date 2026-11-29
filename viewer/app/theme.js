'use strict';
const { atomicWrite } = require('./state.js');
const DEFAULT = Object.freeze({ mode: 'dark', preset: 'default', accent: null, custom: Object.freeze([]), revision: 0 });
const MODES = ['system', 'light', 'dark'];
const PRESETS = ['default', 'midnight', 'forest', 'amber', 'rose', 'slate'];
const MAX_CUSTOM_THEMES = 24;
const CUSTOM_ID_RE = /^custom-[a-z0-9][a-z0-9-]{0,24}$/;
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const keysAre = (value, keys) => plain(value) && Object.keys(value).sort().join(',') === keys;
function validBase(raw, uppercase = false) {
  return plain(raw) && MODES.includes(raw.mode) && typeof raw.preset === 'string' &&
    (raw.accent === null || (typeof raw.accent === 'string' && (uppercase ? /^#[0-9a-fA-F]{6}$/ : /^#[0-9a-f]{6}$/).test(raw.accent))) &&
    Number.isSafeInteger(raw.revision) && raw.revision >= 0;
}
function normalizeCustom(custom, forPut = false) {
  if (!Array.isArray(custom) || custom.length > MAX_CUSTOM_THEMES) return null;
  const ids = new Set(), result = [];
  for (const item of custom) {
    if (!keysAre(item, 'dark,id,light,name') || typeof item.id !== 'string' || !CUSTOM_ID_RE.test(item.id) || ids.has(item.id) ||
        typeof item.name !== 'string' || /[\u0000-\u001f\u007f]/.test(item.name)) return null;
    const name = forPut ? item.name.trim() : item.name;
    if (name.length < 1 || name.length > 40 || name !== name.trim()) return null;
    const entry = { id: item.id, name };
    for (const side of ['dark', 'light']) {
      const palette = item[side];
      if (!keysAre(palette, 'accent,bg,ink,line,panel')) return null;
      entry[side] = {};
      for (const key of ['accent', 'bg', 'ink', 'line', 'panel']) {
        const value = palette[key];
        if (typeof value !== 'string' || !(forPut ? /^#[0-9a-fA-F]{6}$/ : /^#[0-9a-f]{6}$/).test(value)) return null;
        entry[side][key] = value.toLowerCase();
      }
    }
    ids.add(item.id); result.push(entry);
  }
  return result;
}
function normalizeTheme(raw) {
  const fallback = () => ({ ...DEFAULT, custom: [] });
  if (!validBase(raw)) return fallback();
  const custom = normalizeCustom(raw.custom === undefined ? [] : raw.custom);
  if (!custom) return fallback();
  let preset = raw.preset;
  if (!PRESETS.includes(preset) && !custom.some(item => item.id === preset)) {
    if (!CUSTOM_ID_RE.test(preset)) return fallback();
    preset = 'default';
  }
  return { mode: raw.mode, preset, accent: raw.accent, custom, revision: raw.revision };
}
async function readBody(request, response) {
  const tooLarge = () => { request.pause(); response.setHeader('Connection', 'close'); response.once('finish', () => request.destroy()); return Object.assign(new Error('Request body too large'), { status: 413 }); };
  const length = request.headers['content-length'];
  if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > 32768)) throw tooLarge();
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0, done = false;
    request.on('data', chunk => { if (done) return; size += chunk.length; if (size > 32768) { done = true; reject(tooLarge()); } else chunks.push(chunk); });
    request.once('end', () => { if (!done) resolve(Buffer.concat(chunks)); });
    request.once('aborted', () => { if (!done) { done = true; reject(Object.assign(new Error('Interrupted request'), { status: 400 })); } });
    request.once('error', reject);
  });
}
async function handle(hub, request, response, url, bits, send) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (bits.length !== 2) return send(response, 404, { error: 'Route not found' });
  if (!['GET', 'PUT'].includes(request.method)) return send(response, 405, { error: 'Method not allowed' });
  if (request.method === 'GET') {
    try { return send(response, 200, normalizeTheme((await hub.state.settings(null))?.theme)); }
    catch { return send(response, 500, { error: 'Could not read settings.json' }); }
  }
  if ([...url.searchParams].length) return send(response, 400, { error: 'Invalid parameters' });
  let body;
  try { body = JSON.parse((await readBody(request, response)).toString('utf8')); }
  catch (error) { return send(response, error.status || 400, { error: error.status ? error.message : 'Invalid JSON' }); }
  const bodyKeys = plain(body) ? Object.keys(body).sort().join(',') : '';
  const hasCustom = bodyKeys === 'accent,custom,mode,preset,revision';
  if (!validBase(body, true) || (!hasCustom && bodyKeys !== 'accent,mode,preset,revision')) return send(response, 400, { error: 'Invalid theme metadata' });
  const custom = hasCustom ? normalizeCustom(body.custom, true) : null;
  if (hasCustom && (!custom || (!PRESETS.includes(body.preset) && !custom.some(item => item.id === body.preset)))) return send(response, 400, { error: 'Invalid theme metadata' });
  body = { ...body, accent: body.accent?.toLowerCase() ?? null };

  return hub.state.queued(hub.state.settingsPath, async () => {
    let raw;
    try { raw = await hub.state.settings(null); }
    catch { return send(response, 500, { error: 'Could not read settings.json' }); }
    const settings = require('./settings.js').normalize(raw), current = settings.theme;
    const nextCustom = hasCustom ? custom : current.custom;
    if (!PRESETS.includes(body.preset) && !nextCustom.some(item => item.id === body.preset)) return send(response, 400, { error: 'Invalid theme metadata' });
    if (body.revision !== current.revision) return send(response, 409, { error: 'Theme changed elsewhere', ...current });
    if (body.mode === current.mode && body.preset === current.preset && body.accent === current.accent && JSON.stringify(nextCustom) === JSON.stringify(current.custom)) return send(response, 200, current);
    if (current.revision === Number.MAX_SAFE_INTEGER) return send(response, 400, { error: 'Revision limit reached' });
    settings.theme = { mode: body.mode, preset: body.preset, accent: body.accent, custom: nextCustom, revision: current.revision + 1 };
    try { await atomicWrite(hub.state.settingsPath, `${JSON.stringify(settings, null, 2)}\n`); }
    catch { return send(response, 500, { error: 'Could not write settings.json' }); }
    return send(response, 200, settings.theme);
  });
}
module.exports = { DEFAULT, MODES, PRESETS, MAX_CUSTOM_THEMES, CUSTOM_ID_RE, normalizeTheme, handle };
