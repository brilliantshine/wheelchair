'use strict';

const guard = require('../pages/credential-guard');
const { isIP } = require('node:net');
const SLOT = '\uE000';
const NAME_OR_ADDRESS_SLOT = '\uE001';
const SLOTS = /[\uE000\uE001]/g;
const SECRET = '[filtered secret]';
const MARKERS = /\[(?:filtered (?:secret|email|link|path|address|name|line: it may hold a saved key)|too long, left out)\]/g;
const values = x => Array.isArray(x) ? [...new Set(x.filter(v => typeof v === 'string' && v.length))].sort ( (a,b) => b.length-a.length) : [];
const escape = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const finished = value => ({ value });
// Printed JSON may write a slash as \/, and a shell command a space as "\ ".
const writtenSlash = /\\{0,8}\//.source;
const writtenSpace = /\\{1,8} /.source;
const continued = chars => chars + '*(?:' + writtenSpace + chars + '*)*';
const unspacedScript = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const shortFlag = /(?<![\p{L}\p{N}-])-[A-Za-z]/u.source;
const colorCode = /(?:\x1b|\\(?:x1[bB]|u001[bB]|u\{0?1[bB]\}|033))\[[0-?]*[ -/]*[A-Za-z]/.source;
const shortEscape = /\\[nrtbfv0]/.source;
const writtenCharacter = /\\(?:u(?:[0-9a-fA-F]{4}|\{[0-9a-fA-F]+\})|x[0-9a-fA-F]{2})/.source;
const writtenSeparator = '(?:' + colorCode + '|' + shortEscape + '|' + shortFlag + ')';
const wordCharacter = /[\p{L}\p{N}]/u;
const pathBoundary = /(?<=(?<![\p{L}\p{N}-])-|\.{3}|~~)/u.source;

function decodeWrittenCharacter(written) {
  const kind = written.lastIndexOf('\\') + 1;
  const digits = written[kind + 1] === '{' ? written.slice(kind + 2, -1) : written.slice(kind + 1);
  const code = Number.parseInt(digits, 16);
  return code <= 0x10ffff ? String.fromCodePoint(code) : '';
}

function writtenBoundary(written) {
  const char = decodeWrittenCharacter(written);
  return char !== '' && (!wordCharacter.test(char) || unspacedScript.test(char));
}

function valueStart(previous, { underscore = false, path = false, group = '' } = {}) {
  // An escaped break before a name or address already filtered on an earlier
  // pass cannot open a network path. Secret markers still follow UNC rules.
  const notFinishedValue = path ? /(?!\\\\[nrtbfv0]\uE001)/.source : '';
  // Capture the spelling so the matcher can classify the complete code point.
  return notFinishedValue + '(?:(?<=(?<writtenStart' + group + '>' + writtenCharacter + '))|'
    + previous + '|(?<=' + writtenSeparator + '|' + unspacedScript.source
    + (underscore ? '|_' : '') + ')' + (path ? '|' + pathBoundary : '') + ')';
}

// Machine offsets are validated as UTF-8 boundaries by the caller. Visit each
// endpoint in order, counting UTF-16 units and UTF-8 bytes in the same pass.
function stringRanges(text, byteRanges) {
  if (!byteRanges.length) return [];
  const offsets = [...new Set(byteRanges.flat())].sort((a, b) => a - b);
  const positions = new Map();
  let units = 0, bytes = 0;
  for (const offset of offsets) {
    while (bytes < offset) {
      const point = text.codePointAt(units);
      units += point > 0xffff ? 2 : 1;
      bytes += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
    }
    positions.set(offset, units);
  }
  return byteRanges.map(([start, end]) => [positions.get(start), positions.get(end)]);
}

function replaceSecretRanges(text, ranges, markers) {
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const pieces = [];
  let position = 0, markerIndex = 0;
  for (let index = 0; index < ranges.length; index++) {
    let [start, end] = ranges[index];
    while (ranges[index + 1]?.[0] <= end) end = Math.max(end, ranges[++index][1]);

    // A match can absorb a whole marker (for example, inside a cookie),
    // but its boundaries must never split a marker from the input.
    while (markers[markerIndex]?.[1] <= start) markerIndex++;
    const first = markers[markerIndex];
    if (first && first[0] <= start && end <= first[1]) continue;
    if (first && first[0] < start) start = first[1];
    while (markers[markerIndex]?.[1] <= end) markerIndex++;
    const last = markers[markerIndex];
    if (last && last[0] < end) end = last[0];
    if (start >= end) continue;
    pieces.push(text.slice(position, start), SECRET);
    position = end;
  }
  return pieces.length ? pieces.join('') + text.slice(position) : text;
}

function redactSecrets(text, known, savedRanges) {
  const markers = Array.from(text.matchAll(MARKERS), match => [match.index, match.index + match[0].length]);
  const markerStarts = new Set(markers.map(([start]) => start));
  const ranges = stringRanges(text, savedRanges);
  function find(pattern, accept = () => true) {
    for (const match of text.matchAll(pattern)) {
      if (accept(match[0])) ranges.push([match.index, match.index + match[0].length]);
    }
  }
  for (const secret of values(known.secrets)) find(new RegExp(escape(secret), 'g'));
  const characters = new RegExp(writtenCharacter, 'g');
  const normalize = written => (writtenBoundary(written) ? ' ' : 'a').repeat(written.length);
  const decodedBoundaries = text.replace(characters, normalize);
  ranges.push(...guard.findMatches(decodedBoundaries));
  const separators = new RegExp(writtenSeparator + '|(' + writtenCharacter + ')|' + unspacedScript.source, 'gu');
  const separated = text.replace(separators, (match, written) =>
    written ? normalize(written) : ' '.repeat(match.length));
  if (separated !== decodedBoundaries) ranges.push(...guard.findMatches(separated));
  find(/\[credential removed\]/g);

  const quoteContinuations = new Map();
  const unclosedQuotes = new Map();
  function quotedEnd(text, start, opening) {
    const slashes = opening.lastIndexOf('\\') + 1;
    const spelling = opening.slice(slashes);
    const written = spelling.length > 1 && /^[ux]/.test(spelling);
    const quote = written ? decodeWrittenCharacter(opening) : spelling;
    const delimiter = { '“': '”', '‘': '’' }[quote] ?? quote;
    const newQuote = written || delimiter !== spelling;
    const multiline = delimiter.length === 3 || delimiter === '`';
    let continuations = quoteContinuations.get(opening);
    let i = start + opening.length;
    if (newQuote && unclosedQuotes.get(opening) >= i) {
      return { end: unclosedQuotes.get(opening), closing: '' };
    }
    let closing = '';
    let end = 0;
    const crossed = [];
    while (i < text.length) {
      let count = 0;
      while (text[i + count] === '\\') count++;
      if (slashes ? count === slashes : count % 2 === 0) {
        if (written) {
          const candidate = matchAt(writtenQuoteAt, text, i + count - 1)?.[0];
          if (candidate && decodeWrittenCharacter(candidate) === delimiter) {
            closing = text.slice(i, i + count + candidate.length - 1);
          }
        } else if (text.startsWith(delimiter, i + count)) {
          closing = text.slice(i, i + count + delimiter.length);
        }
        if (closing) {
          end = i + closing.length;
          break;
        }
      }
      i += count;
      if (text[i] === '\n' || text[i] === '\r') {
        if (newQuote || (!multiline && count % 2 === 0)) break;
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
    if (end) return { end, closing: closing || opening };
    end = newQuote ? i : lineEnd(text, start + opening.length);
    if (newQuote) unclosedQuotes.set(opening, end);
    return { end, closing: '' };
  }

  const writtenQuote = /\\(?:u(?:00(?:22|27)|201[cCdD89]|\{0*(?:22|27|201[cCdD89])\})|x(?:22|27))/.source;
  const writtenQuoteAt = new RegExp(writtenQuote, 'y');
  const newQuoteAt = new RegExp('[“‘]|' + /\\*/.source + writtenQuote.replaceAll('[cCdD89]', '[cC8]'), 'y');
  const quoteAt = new RegExp(/"""|'''|\\*["'\x60]/.source + '|' + newQuoteAt.source, 'y');
  const pythonQuoteAt = /[ubr](?=["'])/iy;
  const typeAt = /(?:[A-Za-z_$][\w$]*(?:\(\d+\))?|\[Object: null prototype\])[ \t]+(?=[{[])/y;
  const nextLineAt = /(?:\r\n|[\r\n])([ \t]+)/y;
  const wrappedValueAt = /[\\'"\x60{[<“‘]|[ubr]["']/iy;
  const bufferAt = /<Buffer\b[^>\r\n]*(?:>|(?=[\r\n]|$))/y;
  const lineAt = /[^\r\n]*/y;
  const bareHeaderLiteralAt = /(?:null|true|false|undefined|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(?=[ \t]*(?:[,}\]\r\n]|$))/y;
  const bareQuotedFieldAt = /(?:[^,}\]\s]|[,}\]](?![\s,\]}"'\x60]|\\+["'\x60]|$))*/y;
  const bareFieldAt = /\S*/y;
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
      if (char === "'" || char === '"' || char === '`' || char === '\\' || char === '“' || char === '‘') {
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

  function secretValue(m) {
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

    if (markerStarts.has(start)) return null;

    const python = matchAt(pythonQuoteAt, input, start)?.[0] ?? '';
    const opening = matchAt(quoteAt, input, start + python.length)?.[0] ?? '';
    const header = /cookie|authorization/i.test(m[1]);
    const quoted = opening && quotedEnd(input, start + python.length, opening);
    let valueStart = start, end, closing = '';
    if (quoted && (quoted.closing || header || !matchAt(newQuoteAt, opening, 0))) {
      ({ end, closing } = quoted);
      valueStart += python.length + opening.length;
    } else {
      const type = matchAt(typeAt, input, start)?.[0] ?? '';
      const bracket = start + type.length;
      const literal = header && m[2] && matchAt(bareHeaderLiteralAt, input, start);
      const plain = header ? (literal ? bareHeaderLiteralAt : lineAt) : m[2] ? bareQuotedFieldAt : bareFieldAt;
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
    const valueEnd = end - closing.length;
    return valueEnd > valueStart ? [valueStart, valueEnd, end] : null;
  }

  // A bare PWD is the working folder, so pwd counts only after a prefix.
  const field = /(set-cookie|authorization|cookie|token|secret(?:[_-]?(?:access[_-]?)?key(?:[_-]?base)?)?|private[_-]?key|password|passwd|passphrase|(?<=[a-z0-9])[_-]pwd|api[_-]?key)(\\*["'\x60])?[ \t]*(?:=>|={1,3}|:=|:|：|＝)[ \t]*/gi;
  for (let match; (match = field.exec(text));) {
    const value = secretValue(match);
    if (!value) continue;
    const [start, end, consumedEnd] = value;
    ranges.push([start, end]);
    field.lastIndex = consumedEnd;
  }
  const commits = new Set(values(known.commits));
  find(/[0-9a-fA-F]{32,}/g, value => !commits.has(value));
  find(/[A-Za-z0-9_-]{32,}/g, value =>
    !commits.has(value) && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value)
    && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value));
  return replaceSecretRanges(text, ranges, markers);
}

function filterText(text, known = {}, savedRanges = []) {
  known = known && typeof known === 'object' ? known : {};
  let work = redactSecrets(text, known, savedRanges).replace(SLOTS, '\uFFFD');
  let kept = [];
  // Rebuild the ordered entries alongside the string, including entries absorbed by a match.
  function replace(re, decide) {
    let output = '', entries = [], position = 0, entry = 0;
    function copy(s) {
      output += s;
      for (const _ of s.matchAll(SLOTS)) entries.push(kept[entry++]);
    }
    for (let m; (m = re.exec(work));) {
      // A printed separator can look like a UNC prefix at depth two or greater.
      if (m.groups?.uncEscape && writtenBoundary(m.groups.uncEscape)) {
        re.lastIndex = m.index + (work.codePointAt(m.index) > 0xffff ? 2 : 1);
        continue;
      }
      if (m.groups && Object.entries(m.groups).some(([group, written]) =>
        group !== 'uncEscape' && written && !writtenBoundary(written))) continue;
      copy(work.slice(position, m.index));
      const result = decide(m);
      const length = m[0].length;
      if (result == null) copy(m[0]);
      else {
        const absorbed = [];
        for (const _ of m[0].matchAll(SLOTS)) absorbed.push(kept[entry++]);
        if (typeof result === 'string' || result.text !== undefined) {
          const text = typeof result === 'string' ? result : result.text;
          output += text;
          let n = result.skip ?? 0;
          for (const _ of text.matchAll(SLOTS)) entries.push(absorbed[n++]);
        } else {
          let n = 0;
          output += result.slot ?? SLOT;
          entries.push(result.value.replace(SLOTS, () => absorbed[n++]));
        }
      }
      position = m.index + length;
    }
    copy(work.slice(position));
    work = output; kept = entries;
  }
  replace(MARKERS, m => m[0] === '[filtered name]' || m[0] === '[filtered address]'
    ? { value: m[0], slot: NAME_OR_ADDRESS_SLOT } : finished(m[0]));
  const authority = new RegExp('[a-z][a-z0-9+.-]{0,63}:(?:' + writtenSlash + '){2}[^\\s<>"\'/?#]*', 'i');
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
        return { text: (pathname || '/') + (loc ? loc[0] : '') + suffix, skip: host.split(SLOTS).length - 1 };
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
  const pathStart = valueStart(/(?<![\p{L}\p{N}._~\/\\-])/u.source, { underscore: true, path: true });
  const keptFilename = /[\p{L}\p{N}._@/\uE000\uE001-]*/u.source;
  const location = /(?::\d+(?::\d+)?)?/.source;
  const installBases = ['<wheelchair>', ...folders(known.installs)].map(base => base.replace(/[\\/]$/, ''));
  for (const base of installBases) {
    const windows = base.includes('\\');
    const slash = windows ? /[\\/]/.source : '/';
    const filename = windows ? keptFilename.replace('/','/\\\\') : keptFilename;
    const codePath = '(?:' + dirs.join('|') + ')' + slash + filename + location;
    // A marked path outside a code directory remains private.
    const fallback = base === '<wheelchair>' ? '|' + escape(base) + /[\\/][^\s"'<>]*/.source : '';
    replace(new RegExp(escape(base) + slash + '(' + codePath + ')' + fallback, 'gu'), m =>
      exemptPath(m[1] ?? m[0], m[1] && '<wheelchair>/' + m[1].replaceAll('\\', '/'), true));
  }
  const uncStart = '(?:(?=(?<uncEscape>' + /\\*/.source + writtenCharacter + '))|)' + /\\\\/.source;
  const writtenPathDelimiter = /(?:u(?:201[89cCdD]|00(?:22|27|3[cCeE])|\{0*(?:201[89cCdD]|22|27|3[cCeE])\})|x(?:22|27|3[cCeE]))/.source;
  // A brace or an apostrophe closes a path only when the path does not go on after it.
  const innerCloser = /[}’](?=\.?[\p{L}\p{N}_/-])/u.source;
  const pathDelimiter = /\\{1,8}/.source + writtenPathDelimiter;
  const pathSlash = '(?!' + pathDelimiter + ')' + /[\\/]/.source;
  const pathChars = '(?:(?!' + pathDelimiter + ')(?:' + /[^\s"'<>“”‘’}:?#]/.source + '|' + innerCloser + '))';
  for (const base of folders([...values(known.projects), ...values(known.homes)])) {
    const chars = '(?:(?!' + pathDelimiter + ')(?:' + /[^\s"'<>“”‘’}]/.source + '|' + innerCloser + '))';
    const written = escape(base).replaceAll('/', () => writtenSlash).replaceAll(' ', () => '(?:' + writtenSpace + '| )');
    replace(new RegExp(written + (base.includes('\\') ? chars + '*' : continued(chars)), 'g'), () => finished('[filtered path]'));
  }
  replace(new RegExp(valueStart(/(?<![\p{L}\p{N}])/u.source, { underscore: true, path: true }) + /[A-Za-z]:[\\/]/.source + pathChars + '+', 'gu'), () => finished('[filtered path]'));
  replace(new RegExp(pathStart + '(' + '/wheelchair/assets/' + keptFilename + location + ')' + /(?:[?#][^\s"'<>]*)?/.source, 'gu'),
    m => exemptPath(m.at(-1), m.at(-1)));
  replace(/(?:\/wheelchair\/|\/v1\/)[^\s"'<>?#]*(?:[?#][^\s"'<>]*)?/g, m => m[0].split(/[?#]/)[0]);
  replace(new RegExp(pathStart + uncStart + '(?:' + pathChars + '+' + pathSlash + ')+' + pathChars + '*', 'gu'), () => finished('[filtered path]'));
  replace(new RegExp(pathStart + '(?:~' + writtenSlash + '|' + writtenSlash + '(?!(?:wheelchair|v1)' + writtenSlash + '))' + pathChars + '+(?:' + writtenSpace + pathChars + '*)*' + pathSlash + continued(pathChars), 'gu'), () => finished('[filtered path]'));
  replace(new RegExp('(?:' + pathStart + /~\/|\/(?:home|Users)\//.source + ')' + pathChars + '+', 'gu'), () => finished('[filtered path]'));
  replace(new RegExp(valueStart(/(?<![a-zA-Z0-9])/.source) + /(?:\[[a-fA-F0-9]{0,4}:[a-fA-F0-9:]{0,40}(?:(?:\d{1,3}\.){3}\d{1,3})?(?:%[a-zA-Z0-9_.-]{1,32})?\]|(?=[a-fA-F0-9]|::)[a-fA-F0-9]{0,4}:(?:[a-fA-F0-9:]{0,40}:)?(?:\d{1,3}\.){3}\d{1,3}(?![a-zA-Z0-9])|(?=[a-fA-F0-9]|::)[a-fA-F0-9]{0,4}:[a-fA-F0-9:]{0,40}:?(?:%[a-zA-Z0-9_.-]{1,32})?(?![a-zA-Z0-9:]))/.source, 'gu'), m => {
    let address = m[0].replace(/^\[/, '').replace(/\]$/, '').split('%')[0];
    let suffix = '';
    if (isIP(address) !== 6 && !m[0].startsWith('[')) {
      if (address.endsWith(':')) {
        address = address.slice(0, -1);
        suffix = ':';
      }
      if (isIP(address) !== 6) {
        const port = address.match(/:\d{1,5}$/)?.[0];
        if (port) {
          address = address.slice(0, -port.length);
          suffix = port + suffix;
        }
      }
    }
    // Node's local connection annotation uses the unspecified address and port zero.
    if (isIP(address) !== 6 || (address === '::' && suffix === ':0')) return null;
    if (new URL('http://[' + address + ']/').hostname === '[::1]') return null;
    return finished('[filtered address]' + suffix);
  });
  replace(new RegExp(valueStart(/\b/.source, { underscore: true }) + /(?:\d{1,3}\.){3}\d{1,3}\b/.source, 'gu'), m => {
    if (/(?:Chrome|Chromium|HeadlessChrome|CriOS|Edg|OPR|Safari|Version|Firefox|FxiOS)\/$/.test(m.input.slice(Math.max(0, m.index - 32), m.index))) return null;
    const parts = m[0].split('.').map(Number);
    if (parts.some(n => n > 255) || parts[0] === 127 || m[0] === '0.0.0.0') return null;
    return finished('[filtered address]');
  });
  replace(new RegExp(valueStart(/(?<![a-zA-Z0-9.-])/.source) + /(?:[a-zA-Z0-9-]{1,63}\.){1,127}(?:ts\.net|local)(?![a-zA-Z0-9_-]|\.[a-zA-Z0-9-])/.source, 'giu'), () => finished('[filtered address]'));
  const never = new Set(['wheelchair','viewer','machine','hub','lead','worker','main','default','root']);
  const person = typeof known.person === 'string' ? [known.person, ...known.person.split(/\s+/)] : [];
  const people = values([...person, ...values(known.usernames)]).filter(v => v.length >= 2 && v.toLowerCase() !== 'root');
  const names = values(known.names).filter(v => v.length >= 3 && !never.has(v.toLowerCase()) && !/^default-[a-z0-9_-]+$/i.test(v));
  const nameGroups = [];
  for (const name of values([...people, ...names])) {
    const anywhere = unspacedScript.test(name);
    if (nameGroups.at(-1)?.anywhere !== anywhere) nameGroups.push({ anywhere, forms: [] });
    const encoded = encodeURIComponent(name.toWellFormed());
    const allBytes = [...Buffer.from(name)].map(byte => '%' + byte.toString(16).padStart(2, '0')).join('');
    nameGroups.at(-1).forms.push(...new Set([name, encoded, allBytes].map(escape)));
  }
  if (nameGroups.length) {
    const pattern = nameGroups.map(({ anywhere, forms }, group) => {
      const alternatives = '(?:' + forms.join('|') + ')';
      return anywhere ? alternatives : valueStart(/(?<![\p{L}\p{N}])/u.source, { group }) + alternatives
        + '(?:(?=(?<writtenEnd' + group + '>\\\\*' + writtenCharacter + '))|(?!(?:\\\\*' + writtenCharacter
        + '|[\\p{L}\\p{N}]))|(?=' + unspacedScript.source + '))';
    }).join('|');
    replace(new RegExp(pattern, 'giu'), () => finished('[filtered name]'));
  }
  let i = 0;
  return work.replace(SLOTS, () => kept[i++]);
}
module.exports = { filterText };
