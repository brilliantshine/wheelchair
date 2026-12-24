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
      const result = decide(m, kept[entry]);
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
          entries.push({
            value: result.value.replaceAll(SLOT, () => absorbed[n++].value),
            alreadyFiltered: result.alreadyFiltered,
          });
        }
      }
      position = m.index + length;
    }
    copy(work.slice(position));
    work = output; kept = entries;
  }
  replace(MARKERS, m => ({ value: m[0], alreadyFiltered: true }));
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
  const quoteContinuations = new Map();
  function quotedEnd(text, start, opening) {
    const slashes = opening.lastIndexOf('\\') + 1;
    const delimiter = opening.slice(slashes);
    const multiline = delimiter.length === 3 || delimiter === '`';
    let continuations = quoteContinuations.get(opening);
    let i = start + opening.length;
    let end = 0;
    const crossed = [];
    while (i < text.length) {
      let count = 0;
      while (text[i + count] === '\\') count++;
      if ((slashes ? count === slashes : count % 2 === 0) && text.startsWith(delimiter, i + count)) {
        end = i + count + delimiter.length;
        break;
      }
      i += count;
      if (text[i] === '\n' || text[i] === '\r') {
        if (!multiline && count % 2 === 0) break;
        i += text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1;
        // Any read that crosses this break resumes in the same quote state.
        if (continuations?.has(i)) {
          end = continuations.get(i);
          break;
        }
        crossed.push(i);
      } else if (i < text.length) {
        i++;
      }
    }
    if (crossed.length) {
      continuations ??= new Map();
      for (const position of crossed) continuations.set(position, end);
      quoteContinuations.set(opening, continuations);
    }
    return end
      ? { end, closing: opening }
      : { end: lineEnd(text, start + opening.length), closing: '' };
  }

  const quoteAt = /"""|'''|\\*["'\x60]/y;
  const pythonQuoteAt = /[ubr](?=["'])/iy;
  const typeAt = /(?:[A-Za-z_$][\w$]*(?:\(\d+\))?|\[Object: null prototype\])[ \t]+(?=[{[])/y;
  const nextLineAt = /(?:\r\n|[\r\n])([ \t]+)/y;
  const wrappedValueAt = /[\\'"\x60{[<]|[ubr]["']/iy;
  const bufferAt = /<Buffer\b[^>\r\n]*(?:>|(?=[\r\n]|$))/y;
  const lineAt = /[^\r\n]*/y;
  const indentAt = /[ \t]*/y;
  function matchAt(pattern, input, start) {
    pattern.lastIndex = start;
    return pattern.exec(input);
  }

  function lineEnd(input, start) {
    return start + matchAt(lineAt, input, start)[0].length;
  }

  function keyIndent(input, keyStart) {
    let keyLine = keyStart;
    while (keyLine && input[keyLine - 1] !== '\n' && input[keyLine - 1] !== '\r') keyLine--;
    return matchAt(indentAt, input, keyLine)[0].length;
  }

  // Remember nested results so unclosed values on consecutive lines don't
  // repeatedly scan the same suffix looking for their closing brackets.
  const bracketEnds = new Map();
  function bracketEnd(input, start) {
    const pending = [start];
    let cursor = start + 1;
    while (pending.length && cursor < input.length) {
      const char = input[cursor];
      if (char === "'" || char === '"' || char === '`' || char === '\\') {
        const quote = matchAt(quoteAt, input, cursor);
        if (quote) {
          cursor = quotedEnd(input, cursor, quote[0]).end;
          continue;
        }
        while (input[cursor] === '\\') cursor++;
        continue;
      }
      if (char === '[' || char === '{') {
        if (bracketEnds.has(cursor)) {
          const end = bracketEnds.get(cursor);
          if (!end) break;
          cursor = end;
          continue;
        }
        pending.push(cursor);
      } else if (char === ']' || char === '}') {
        if (char !== (input[pending.at(-1)] === '[' ? ']' : '}')) break;
        bracketEnds.set(pending.pop(), cursor + 1);
      }
      cursor++;
    }
    for (const unclosed of pending) bracketEnds.set(unclosed, 0);
    return bracketEnds.get(start);
  }

  function secretValue(m, nextEntry) {
    const input = m.input;
    const prefixEnd = m.index + m[0].length;
    let indent;
    function indentedLine(start) {
      const line = matchAt(nextLineAt, input, start);
      if (!line) return 0;
      indent ??= keyIndent(input, m.index);
      return line[1].length > indent ? start + line[0].length : 0;
    }
    let start = prefixEnd;
    const wrapped = indentedLine(start);
    if (wrapped && matchAt(wrappedValueAt, input, wrapped)) start = wrapped;

    // A marker from the input is a complete value. A newly detected secret
    // may still be part of a larger value that needs filtering.
    if (input[start] === SLOT && nextEntry?.alreadyFiltered) return null;

    const python = matchAt(pythonQuoteAt, input, start)?.[0] ?? '';
    const opening = matchAt(quoteAt, input, start + python.length)?.[0] ?? '';
    let valueStart = start, end, closing = '';
    if (opening) {
      ({ end, closing } = quotedEnd(input, start + python.length, opening));
      valueStart += python.length + opening.length;
    } else {
      const type = matchAt(typeAt, input, start)?.[0] ?? '';
      const bracket = start + type.length;
      const header = /cookie|authorization/i.test(m[1]);
      const plain = m[2] ? /[^,}\]\s]*/y : header ? lineAt : /\S*/y;
      if (input[bracket] === '[' || input[bracket] === '{') {
        end = bracketEnds.has(bracket) ? bracketEnds.get(bracket) : bracketEnd(input, bracket);
        if (!end) {
          end = lineEnd(input, start);
          for (let next; (next = indentedLine(end));) end = lineEnd(input, next);
        } else if (!type && !m[2] && /^\[[\w.-]+\]$/.test(input.slice(bracket, end))) {
          // Preserve shell words with attached suffixes and unquoted cookie
          // pairs following a bracketed word.
          const suffix = header ? /[ \t]+[^=\s;]+=/y : /[^\s,;}\])]/y;
          const shellWord = start === prefixEnd && m[0].trimEnd().endsWith('=') && !m[0].trimEnd().endsWith(':=');
          if ((header || shellWord) && matchAt(suffix, input, end)) end += matchAt(plain, input, end)[0].length;
        }
      } else {
        const buffer = matchAt(bufferAt, input, start);
        if (buffer) end = start + buffer[0].length;
        else {
          if (start !== prefixEnd) return null;
          end = start + matchAt(plain, input, start)[0].length;
        }
      }
    }
    const value = input.slice(valueStart, end - closing.length);
    if (!value || value === SLOT) return null;
    return { value: input.slice(m.index, valueStart) + SECRET + closing, consumed: end - m.index };
  }
  replace(/(set-cookie|authorization|cookie|token|secret|password|passwd|api[_-]?key)(\\*["'\x60])?[ \t]*(?:=>|={1,3}|:=|:)[ \t]*/gi, secretValue);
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
  const parentPart = /(?:^|[\\/])\.\.(?=[\\/:?#]|$)/;
  function exemptPath(path, rendered, privateByDefault = false) {
    if (parentPart.test(path) || (privateByDefault && !rendered)) return finished('[filtered path]');
    return rendered ? finished(rendered) : null;
  }
  const installBases = ['<wheelchair>', ...folders(known.installs)].map(base => base.replace(/[\\/]$/, ''));
  const codePath = new RegExp('^(?:' + dirs.join('|') + ')[\\\\/]');
  for (const base of installBases) {
    const re = new RegExp(escape(base) + '[\\\\/][^\\s"\'<>]*', 'g');
    replace(re, m => {
      const path = m[0].slice(base.length + 1);
      const rendered = codePath.test(path) ? '<wheelchair>/' + path.replaceAll('\\', '/') : null;
      return exemptPath(path, rendered, base === '<wheelchair>');
    });
  }
  for (const base of folders([...values(known.projects), ...values(known.homes)])) {
    replace(new RegExp(escape(base) + '[^\\s"\'<>]*', 'g'), () => finished('[filtered path]'));
  }
  const pathStart = /(?<![\p{L}\p{N}._~\/\\-])/u.source;
  replace(/(?<![\p{L}\p{N}])[A-Za-z]:[\\/][^\s"'<>:?#]+/gu, () => finished('[filtered path]'));
  replace(new RegExp(pathStart + /\/wheelchair\/assets\/[^\s"'<>?#]*(?:[?#][^\s"'<>]*)?/.source, 'gu'), m => {
    const path = m[0].split(/[?#]/)[0];
    return exemptPath(path, path);
  });
  replace(/(?:\/wheelchair\/|\/v1\/)[^\s"'<>?#]*(?:[?#][^\s"'<>]*)?/g, m => m[0].split(/[?#]/)[0]);
  replace(new RegExp(pathStart + /(?:\\\\|~\/|\/(?!wheelchair\/|v1\/))(?:[^\s"'<>:?#]+[\\/])+[^\s"'<>:?#]*/.source, 'gu'), () => finished('[filtered path]'));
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
  return work.replaceAll(SLOT, () => kept[i++].value);
}
module.exports = { filterText };
