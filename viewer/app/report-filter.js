'use strict';

const guard = require('../pages/credential-guard');
const { isIP } = require('node:net');
const SLOT = '\uE000';
const SECRET = '[filtered secret]';
const MARKERS = /\[(?:filtered (?:secret|email|link|path|address|name|line: it may hold a saved key)|too long, left out)\]/g;
const values = x => Array.isArray(x) ? [...new Set(x.filter(v => typeof v === 'string' && v.length))].sort ( (a,b) => b.length-a.length) : [];
const escape = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const finished = value => ({ value });

function filterText(text, known = {}) {
  known = known && typeof known === 'object' ? known : {};
  let work = text.replaceAll(SLOT, '\uFFFD');
  let kept = [];
  // Rebuild the ordered entries alongside the string, including entries absorbed by a match.
  function replace(re, decide) {
    let output = '', entries = [], position = 0, entry = 0;
    function copy(s) {
      output += s;
      for (let i = s.indexOf(SLOT); i >= 0; i = s.indexOf(SLOT, i + 1)) entries.push(kept[entry++]);
    }
    for (const m of work.matchAll(re)) {
      if (m.index < position) continue;
      copy(work.slice(position, m.index));
      const result = decide(m);
      const length = result?.consumed ?? m[0].length;
      if (result == null) copy(m[0]);
      else {
        const absorbed = [];
        for (const c of work.slice(m.index, m.index + length)) if (c === SLOT) absorbed.push(kept[entry++]);
        if (typeof result === 'string') {
          output += result;
          let n = 0;
          for (const c of result) if (c === SLOT) entries.push(absorbed[n++]);
        } else {
          let n = 0;
          output += SLOT;
          entries.push(result.value.replaceAll(SLOT, () => absorbed[n++]));
        }
      }
      position = m.index + length;
    }
    copy(work.slice(position));
    work = output; kept = entries;
  }
  replace(MARKERS, m => finished(m[0]));
  replace(/<wheelchair>\/[^\s"'<>]*/g, m => finished(m[0]));
  for (const secret of values(known.secrets)) replace(new RegExp(escape(secret), 'g'), () => finished(SECRET));
  work = guard.stripCredentials(work);
  replace(/\[credential removed\]/g, () => finished(SECRET));
  // Both headers and keywords use the same value boundaries; headers consume a
  // whole unquoted line, while ordinary values end at whitespace.
  function secretValue(m, header) {
    const prefix = m[0];
    const rest = m.input.slice(m.index + prefix.length);
    let end = 0, opening = '', closing = '';
    const quoted = rest.match(/^(\\*)(["'])/);
    if (quoted) {
      opening = quoted[0];
      const slashCount = quoted[1].length;
      let i = opening.length;
      while (i < rest.length && rest[i] !== '\n' && rest[i] !== '\r') {
        let count = 0;
        while (rest[i + count] === '\\') count++;
        if (rest[i + count] === quoted[2] && (slashCount ? count === slashCount : count % 2 === 0)) {
          end = i + count + 1; closing = rest.slice(i, end); break;
        }
        i += count + 1;
      }
      if (!end) end = i;
    } else if (rest[0] === '[') {
      const match = rest.match(/^\[[^\r\n\]]*\]?/);
      end = match ? match[0].length : 0;
    } else {
      end = (rest.match(header ? /^[^\r\n]*/ : m[1] ? /^[^,}\]\s]*/ : /^\S*/) || [''])[0].length;
    }
    const value = rest.slice(opening.length, end - closing.length);
    if (!value || value === SLOT) return null;
    return { value: prefix + opening + SECRET + closing, consumed: prefix.length + end };
  }
  replace(/(?:set-cookie|authorization|cookie)(\\*["'])?[ \t]*[=:][ \t]*/gi, m => secretValue(m, true));
  replace(/(?:token|secret|password|passwd|api[_-]?key)(\\*["'])?[ \t]*[=:][ \t]*/gi, m => secretValue(m, false));
  const commits = new Set(values(known.commits));
  replace(/[0-9a-fA-F]{32,}/g, m => commits.has(m[0]) ? null : finished(SECRET));
  replace(/[A-Za-z0-9_-]{32,}/g, m => !commits.has(m[0]) && /[a-z]/.test(m[0]) && /[A-Z]/.test(m[0]) && /\d/.test(m[0]) && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(m[0]) ? finished(SECRET) : null);
  replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,63}\b/g, () => finished('[filtered email]'));
  const origins = values(known.origins).map(origin => { try { return new URL(origin).host.toLowerCase(); } catch { return ''; } });
  replace(/[a-z][a-z0-9+.-]{0,63}:\/\/[^\s<>"']+/gi, m => {
    let raw = m[0], suffix = '';
    while (/[),.;]$/.test(raw)) { suffix = raw.slice(-1) + suffix; raw = raw.slice(0, -1); }
    try {
      const url = new URL(raw);
      if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase()) || origins.includes(url.host.toLowerCase())) {
        const [, pathname, tail] = raw.match(/^[^:]+:\/\/[^/?#]*([^?#]*)(.*)$/);
        const loc = tail.match(/(:\d+){1,2}$/);
        return (pathname || '/') + (loc ? loc[0] : '') + suffix;
      }
    } catch { /* A malformed link is still private. */ }
    return finished('[filtered link]' + suffix);
  });
  const dirs = ['viewer', 'machine', 'connectors', 'protocol', 'install', 'sensitivity', 'codex'];
  const folders = list => values(list).filter(base => /[^\\/]/.test(base.replace(/^[A-Za-z]:/, '')));
  for (const base of folders(known.installs)) {
    const re = new RegExp(escape(base.replace(/[\\/]$/, '')) + '[\\\\/](?:' + dirs.join('|') + ')[\\\\/][^\\s"\'<>]*', 'g');
    replace(re, m => finished('<wheelchair>/' + m[0].slice(base.replace(/[\\/]$/, '').length + 1).replaceAll('\\', '/')));
  }
  for (const base of folders([...values(known.projects), ...values(known.homes)])) {
    replace(new RegExp(escape(base) + '[^\\s"\'<>]*', 'g'), () => finished('[filtered path]'));
  }
  replace(/\/wheelchair\/assets\/[^\s"'<>?#]*(?:[?#][^\s"'<>]*)?/g, m => finished(m[0].split(/[?#]/)[0]));
  replace(/(?:\/wheelchair\/|\/v1\/)[^\s"'<>?#]*(?:[?#][^\s"'<>]*)?/g, m => m[0].split(/[?#]/)[0]);
  replace(/(?<![\p{L}\p{N}._~\/\\-])(?:[A-Za-z]:[\\/]|\\\\|~\/|\/(?!wheelchair\/|v1\/))(?:[^\s"'<>:?#]+[\\/])+[^\s"'<>:?#]*/gu, () => finished('[filtered path]'));
  replace(/(?<![\p{L}\p{N}._~\/\\-])[A-Za-z]:[\\/][^\s"'<>:?#]+/gu, () => finished('[filtered path]'));
  replace(/(?:(?<![\p{L}\p{N}._~\/\\-])~\/|\/(?:home|Users)\/)[^\s"'<>:?#]+/gu, () => finished('[filtered path]'));
  replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, m => {
    if (/(?:Chrome|Chromium|HeadlessChrome|CriOS|Edg|OPR|Safari|Version|Firefox|FxiOS)\/$/.test(m.input.slice(Math.max(0, m.index - 32), m.index))) return null;
    const parts = m[0].split('.').map(Number);
    if (parts.some(n => n > 255) || parts[0] === 127 || m[0] === '0.0.0.0') return null;
    return finished('[filtered address]');
  });
  replace(/(?<![a-zA-Z0-9])(?:\[[a-fA-F0-9:]{2,45}(?:%[a-zA-Z0-9_.-]{1,32})?\]|[a-fA-F0-9:]{2,45}(?:%[a-zA-Z0-9_.-]{1,32})?(?![a-zA-Z0-9:]))/g, m => {
    let address = m[0].replace(/^\[/, '').replace(/\]$/, '').split('%')[0];
    let suffix = '';
    if (isIP(address) !== 6 && address.endsWith(':') && !m[0].startsWith('[')) {
      address = address.slice(0, -1);
      suffix = ':';
    }
    if (isIP(address) !== 6) return null;
    if (new URL('http://[' + address + ']/').hostname === '[::1]') return null;
    return finished('[filtered address]' + suffix);
  });
  replace(/(?<![a-zA-Z0-9.-])(?:[a-zA-Z0-9-]{1,63}\.){1,127}(?:ts\.net|local)(?![a-zA-Z0-9_-]|\.[a-zA-Z0-9-])/gi, () => finished('[filtered address]'));
  replace(/<wheelchair>\/[^\s"'<>]*/g, m => finished(m[0]));
  const never = new Set(['wheelchair','viewer','machine','hub','lead','worker','main','default','root']);
  const person = typeof known.person === 'string' ? [known.person, ...known.person.split(/\s+/)] : [];
  const people = values([...person, ...values(known.usernames)]).filter(v => v.length >= 2 && v.toLowerCase() !== 'root');
  const names = values(known.names).filter(v => v.length >= 3 && !never.has(v.toLowerCase()) && !/^default-[a-z0-9_-]+$/i.test(v));
  const nameGroups = [];
  for (const name of values([...people, ...names])) {
    const anywhere = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(name);
    if (nameGroups.at(-1)?.anywhere !== anywhere) nameGroups.push({ anywhere, forms: [] });
    const encoded = encodeURIComponent(name.toWellFormed());
    const allBytes = [...Buffer.from(name)].map(byte => '%' + byte.toString(16).padStart(2, '0')).join('');
    nameGroups.at(-1).forms.push(...new Set([name, encoded, allBytes].map(escape)));
  }
  if (nameGroups.length) {
    const pattern = nameGroups.map(({ anywhere, forms }) => {
      const alternatives = '(?:' + forms.join('|') + ')';
      return anywhere ? alternatives : '(?<![\\p{L}\\p{N}])' + alternatives + '(?![\\p{L}\\p{N}])';
    }).join('|');
    replace(new RegExp(pattern, 'giu'), () => finished('[filtered name]'));
  }
  let i = 0;
  return work.replaceAll(SLOT, () => kept[i++]);
}
module.exports = { filterText };
