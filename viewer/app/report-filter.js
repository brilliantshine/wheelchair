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
        if (typeof result === 'string' || result.text !== undefined) {
          const text = typeof result === 'string' ? result : result.text;
          output += text;
          let n = result.skip ?? 0;
          for (const c of text) if (c === SLOT) entries.push(absorbed[n++]);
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
  // Tag protected entries before the guard rewrites the string. A multiline
  // credential can absorb entries, so rebuild their order from surviving tags.
  if (kept.length) {
    let index = 0;
    work = work.replaceAll(SLOT, () => SLOT + String(index++).replace(/\d/g, digit => String.fromCharCode(0xE001 + Number(digit))) + SLOT);
  }
  work = guard.stripCredentials(work);
  if (kept.length) {
    const surviving = [];
    work = work.replace(/\uE000([\uE001-\uE00A]+)\uE000/g, (_, tag) => {
      const index = Number([...tag].map(digit => digit.charCodeAt(0) - 0xE001).join(''));
      surviving.push(kept[index]);
      return SLOT;
    });
    kept = surviving;
  }
  replace(/\[credential removed\]/g, () => finished(SECRET));
  function quotedEnd(text, start, opening) {
    const slashes = opening.length - 1;
    let i = start + opening.length;
    while (i < text.length && text[i] !== '\n' && text[i] !== '\r') {
      let count = 0;
      while (text[i + count] === '\\') count++;
      if (text[i + count] === opening.at(-1) && (slashes ? count === slashes : count % 2 === 0)) {
        return { end: i + count + 1, closing: text.slice(i, i + count + 1) };
      }
      i += count;
      if (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++;
    }
    return { end: i, closing: '' };
  }

  // JSON supplies its own boundaries. Unquoted plaintext headers take the line.
  function secretValue(m, header) {
    const prefix = m[0];
    const rest = m.input.slice(m.index + prefix.length);
    let end = 0, closing = '';
    const opening = rest.match(/^\\*["']/)?.[0] ?? '';
    if (opening) {
      ({ end, closing } = quotedEnd(rest, 0, opening));
    } else if (m[1] && rest[0] === '[') {
      let depth = 1;
      end = 1;
      const quotes = /\\*["']/y;
      while (end < rest.length && rest[end] !== '\r' && rest[end] !== '\n') {
        quotes.lastIndex = end;
        const quote = quotes.exec(rest);
        if (quote) {
          end = quotedEnd(rest, end, quote[0]).end;
          continue;
        }
        const char = rest[end++];
        if (char === '[') depth++;
        if (char === ']' && --depth === 0) break;
      }
    } else {
      end = rest.match(m[1] ? /^[^,}\]\s]*/ : header ? /^[^\r\n]*/ : /^\S*/)[0].length;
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
  const authority = /[a-z][a-z0-9+.-]{0,63}:\/\/[^\s<>"'/?#]*/i;
  const email = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,63}\b/;
  replace(new RegExp('(' + authority.source + ')|' + email.source, 'gi'), m => m[1] ? null : finished('[filtered email]'));
  const origins = values(known.origins).map(origin => { try { return new URL(origin).host.toLowerCase(); } catch { return ''; } });
  replace(new RegExp(authority.source + /[^\s<>"']*/.source, 'gi'), m => {
    let raw = m[0], suffix = '';
    while (/[),.;]$/.test(raw)) { suffix = raw.slice(-1) + suffix; raw = raw.slice(0, -1); }
    try {
      const url = new URL(raw);
      if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase()) || origins.includes(url.host.toLowerCase())) {
        const host = raw.match(authority)[0];
        const [, pathname, tail] = raw.slice(host.length).match(/^([^?#]*)(.*)$/);
        const loc = tail.match(/(:\d+){1,2}$/);
        return { text: (pathname || '/') + (loc ? loc[0] : '') + suffix, skip: host.split(SLOT).length - 1 };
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
  replace(/(?<![a-zA-Z0-9])(?:\[[a-fA-F0-9]{0,4}:[a-fA-F0-9:]{0,40}(?:(?:\d{1,3}\.){3}\d{1,3})?(?:%[a-zA-Z0-9_.-]{1,32})?\]|[a-fA-F0-9]{0,4}:(?:[a-fA-F0-9:]{0,40}:)?(?:\d{1,3}\.){3}\d{1,3}(?![a-zA-Z0-9])|[a-fA-F0-9]{0,4}:[a-fA-F0-9:]{0,40}(?:%[a-zA-Z0-9_.-]{1,32})?(?![a-zA-Z0-9:]))/g, m => {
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
  replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, m => {
    if (/(?:Chrome|Chromium|HeadlessChrome|CriOS|Edg|OPR|Safari|Version|Firefox|FxiOS)\/$/.test(m.input.slice(Math.max(0, m.index - 32), m.index))) return null;
    const parts = m[0].split('.').map(Number);
    if (parts.some(n => n > 255) || parts[0] === 127 || m[0] === '0.0.0.0') return null;
    return finished('[filtered address]');
  });
  replace(/(?<![a-zA-Z0-9.-])(?:[a-zA-Z0-9-]{1,63}\.){1,127}(?:ts\.net|local)(?![a-zA-Z0-9_-]|\.[a-zA-Z0-9-])/gi, () => finished('[filtered address]'));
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
