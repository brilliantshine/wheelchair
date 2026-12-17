'use strict';
const path = require('node:path');

// This parser accepts data only after the caller has selected the authoritative report.
const MAX_BYTES = 128 * 1024;
const MAX_ENTRIES = 100;
const BEGIN = '<!-- wheelchair:comparison start -->';
const END = '<!-- wheelchair:comparison end -->';
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const text = (value, max = 256) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);

const opaqueId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const REFUSED_MOCKUP = 'invalid mockup reference';
const dimension = value => Number.isInteger(value) && value >= 200 && value <= 2560;

function parseMockup(value) {
  if (!plain(value)) return undefined;
  const keys = ['member_id', 'artifact', 'graph', 'unavailable'].filter(key => Object.hasOwn(value, key));
  if (keys.length !== 1) return undefined;
  const [key] = keys;
  const allowed = key === 'artifact' || key === 'graph' ? [key, 'width', 'height'] : [key];
  if (Object.keys(value).some(field => !allowed.includes(field))) return undefined;
  if (key === 'unavailable') return text(value.unavailable, 512) ? { unavailable: value.unavailable === REFUSED_MOCKUP ? REFUSED_MOCKUP : 'mockup unavailable' } : undefined;
  if (key === 'member_id') return opaqueId(value.member_id) ? { member_id: value.member_id } : undefined;
  const name = value[key];
  if (typeof name !== 'string' || !/^(?:(?:docs\/plans\/[A-Za-z0-9][A-Za-z0-9._-]*\/)?(?:artifacts|graphs)\/)?[A-Za-z0-9][A-Za-z0-9._-]{0,511}$/.test(name) || name.includes('..') || !dimension(value.width) || !dimension(value.height)) return undefined;
  return { [key]: value[key], width: value.width, height: value.height };
}

function parseObservations(value) {
  if (!Array.isArray(value) || value.length > 100) return undefined;
  const seen = new Set();
  const observations = [];
  for (const observation of value) {
    if (!plain(observation)) continue;
    const type = observation.type ?? observation.kind;
    const id = observation.id ?? observation.gap_id;
    if (!['gap', 'difference', 'match'].includes(type)) continue;
    if (type === 'gap' && !opaqueId(id)) continue;
    const key = type === 'gap' ? `gap:${id}` : type;
    if (seen.has(key)) continue;
    seen.add(key);
    observations.push(type === 'gap' ? { type, id } : { type });
  }
  return observations.length ? observations : undefined;
}

function parseAttachment(value) {
  if (!plain(value) || value.version !== 1 || !Array.isArray(value.entries) || value.entries.length > MAX_ENTRIES || Buffer.byteLength(JSON.stringify(value)) > MAX_BYTES) throw new Error('invalid comparison attachment');
  const seen = new Set();
  return { version: 1, entries: value.entries.map(raw => {
    if (!plain(raw) || !text(raw.id, 128) || seen.has(raw.id) || !text(raw.screen) || !plain(raw.screenshot)) throw new Error('invalid comparison entry');
    seen.add(raw.id);
    const shot = raw.screenshot;
    if (text(shot.path, 4096) === text(shot.unavailable, 512)) throw new Error('invalid screenshot');
    const entry = { id: raw.id, screen: raw.screen, screenshot: text(shot.path, 4096) ? { path: shot.path } : { unavailable: shot.unavailable } };
    for (const field of ['device', 'state']) if (text(raw[field])) entry[field] = raw[field];
    const mockup = parseMockup(raw.mockup);
    if (mockup) entry.mockup = mockup;
    else if (Object.hasOwn(raw, 'mockup')) entry.mockup = { unavailable: REFUSED_MOCKUP };
    // A rendered mockup name can identify an agreed member, never a file to open.
    if (!mockup && plain(raw.mockup) && Object.keys(raw.mockup).length === 1 && text(raw.mockup.path, 4096)) {
      const hint = /^([A-Za-z0-9][A-Za-z0-9._-]{0,127})\.(?:png|jpe?g|webp)$/i.exec(path.basename(raw.mockup.path));
      if (hint && !hint[1].includes('..')) entry.mockup_hint = hint[1];
    }
    const observations = parseObservations(raw.observations);
    if (observations) entry.observations = observations;
    return entry;
  }) };
}

// Recognize only an unambiguous whole screenshot list or an explicit empty list.
// All other historical layouts remain on the journal's bounded intake hold.
function parseLegacyScreenshots(report) {
  const lines = report.split(/\r?\n/);
  const single = lines.filter(line => /^screenshots?:\s*(?:`[^`]+`|none|no screenshots?)[.]?\s*$/i.test(line.trim()));
  if (single.length === 1 && !lines.some(line => /^#{1,6}\s+screenshots?\s*$/i.test(line.trim()) || /^screenshots?:\s*$/i.test(line.trim()))) {
    const match = /^screenshots?:\s*`([^`]+)`[.]?\s*$/i.exec(single[0].trim());
    if (!match) return { version: 1, entries: [] };
    if (!path.isAbsolute(match[1]) || /[\x00-\x1f\x7f]/.test(match[1])) return null;
    return { version: 1, entries: [{ id: 'legacy-1', screen: 'Screen 1', screenshot: { path: match[1] } }] };
  }
  if (single.length) return null;
  const headings = lines.map((line, i) => /^#{1,6}\s+screenshots?\s*$/i.test(line.trim()) || /^screenshots?:\s*$/i.test(line.trim()) ? i : -1).filter(i => i >= 0);
  if (headings.length !== 1) return null;
  const items = [];
  for (let i = headings[0] + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (/^#{1,6}\s/.test(line)) break;
    if (/^(?:none|no screenshots?)[.]?$/i.test(line) && !items.length) { items.push(null); continue; }
    const m = /^[-*] `([^`\r\n]+)`$/.exec(line);
    if (!m || items.includes(null) || !path.isAbsolute(m[1]) || /[\x00-\x1f\x7f]/.test(m[1]) || items.length >= 100) return null;
    items.push(m[1]);
  }
  if (!items.length || (items.includes(null) && items.length !== 1)) return null;
  return { version: 1, entries: items[0] === null ? [] : items.map((file, i) => ({ id: `legacy-${i + 1}`, screen: `Screen ${i + 1}`, screenshot: { path: file } })) };
}
function parseReport(report) {
  if (typeof report !== 'string') throw new Error('invalid report');
  const first = report.indexOf(BEGIN);
  if (first < 0) {
    if (report.includes(END)) throw new Error('invalid comparison section');
    return parseLegacyScreenshots(report);
  }
  const end = report.indexOf(END, first + BEGIN.length);
  if (end < 0 || report.indexOf(BEGIN, first + BEGIN.length) >= 0 || report.indexOf(END) !== end || report.indexOf(END, end + END.length) >= 0) throw new Error('invalid comparison section');
  const body = report.slice(first + BEGIN.length, end).trim();
  if (Buffer.byteLength(body) > MAX_BYTES) throw new Error('comparison section too large');
  const parsed = parseAttachment(JSON.parse(body));
  const prose = report.slice(0, first) + '\n' + report.slice(end + END.length);
  const gapIds = new Set([...prose.matchAll(/^GAP:[ \t]*\[([^\]\r\n]+)\]/gm)].map(match => match[1]));
  for (const entry of parsed.entries) {
    if (!entry.observations) continue;
    const observations = entry.observations.filter(o => o.type !== 'gap' || gapIds.has(o.id));
    if (observations.length) entry.observations = observations;
    else delete entry.observations;
  }
  return parsed;
}

module.exports = { parseLegacyScreenshots, parseAttachment, parseReport, parseMockup, BEGIN, END, MAX_BYTES, MAX_ENTRIES };
