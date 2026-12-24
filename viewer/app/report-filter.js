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

// The one list of names whose value is a secret. A bare PWD is the working
// folder, so pwd counts only after a prefix.
const secretName = '(' + ['set-cookie', 'authorization', 'cookie', 'token',
  'secret(?:[ _-]?(?:access[ _-]?)?key(?:[_-]?base)?)?', '(?:private|access|api)[ _-]?key',
  'password', 'passwd', 'passphrase', 'requirepass', '(?<=[a-z0-9])(?:[_-]pwd|_pass|_key)', '_auth'].join('|') + ')';
const emphasis = /(?:\*{1,3}|_{1,3})/.source;
// Names and values also come as list items ('--token', 'x') and as "is `x`" in chat.
const secretSign = '(?:(?:=>|={1,3}|:=|:|：|＝)(' + emphasis + ')?' + /[ \t]*/.source
  + '|' + /(?<=["'\x60]),(?:\s|\\+[nrt]){0,64}(?=\\*["'])/.source
  + '|' + /(?<=[ \t])is(?::[ \t]*|[ \t]+(?=["'\x60]))/.source + ')';
const secretField = new RegExp(secretName + emphasis + '?' + /(?:(\\*["'\x60])\]?)?/.source + emphasis + '?' + /[ \t]*/.source + secretSign, 'gi');
// Markdown code after a label: on the same line, or on a line below it that can
// sit in a quoted reply. Line breaks can be written out, as in a JSON log.
const lineBreak = /(?:\r?\n|(?:\\{1,8}r)?\\{1,8}n)/.source;
const quotePrefix = /[ \t]*(?:>[ \t]*)*/.source;
const codeStartAt = new RegExp('(?:[ \\t]*(?:' + lineBreak + quotePrefix + '){1,3}(?=\x60|~{3})|(?=\x60{2}|~{3}))', 'y');
const quotePrefixAt = new RegExp(quotePrefix, 'y');
const codeRunAt = /\x60+|~+/y;
const secretFlag = new RegExp(/(?<![\w-])--[\w-]{0,64}?/.source + secretName.replace(/\)$/, '|pass)')
  + /(?:[ \t]+|[ \t]*(?:\r?\n|(?:\\{1,8}r)?\\{1,8}n)[ \t]*-[ \t]+)(?![-<(|&;>\s])/.source, 'gi');
const secretCell = new RegExp('^[\\w .*`"-]*?' + secretName + '[*_`"\\s]*$', 'i');
const commandLogins = [
  /((?<![\w-])(?:-u|--user|--proxy-user)(?:[ \t]+|=|["'],[ \t]*)[^\s:"'/]{1,64}:)(?!\d+(?:[\s"']|$))[^\s"']+/g,
  /((?<![\w-])(?:-u|--user|--proxy-user)(?:[ \t]+|=|["'],[ \t]*)["'][^\s:"'/]{1,64}:)(?!\d+["'])[^"'\r\n]+/g,
  /(\bmysql\w*\b[^\r\n]{0,200}?[ \t]-p["']?)[^\s"']+/g,
  /((?<![^\s"'=])[^\s"'/:@=]{1,64}:)[^\s"'@]{1,128}(?=@(?:tcp|unix)\()/g,
  /(\bsshpass[ \t]+-p[ \t]*["']?)[^\s"']+/g,
];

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

// A table names a secret in the cell before it, or at the top of its column.
function tableSecrets(text, add) {
  const lineBreak = /\r?\n|(?:\\{1,8}r)?\\{1,8}n|$/g;
  const isSeparator = line => line.includes('-') && /^[\s|:+-]+$/.test(line);
  const named = cell => cell.length < 100 && cell.trim().split(/\s+/).length <= 4 && secretCell.test(cell) && !/_key\W*$/.test(cell);
  let columns = null, previous = null;
  function row({ start, line }, header) {
    let position = start, wasName = false;
    line.split('|').forEach((cell, index) => {
      const value = cell.trim();
      if (value && !header && (wasName || columns?.has(index))) {
        const from = position + cell.indexOf(value);
        add(from, from + value.length);
      }
      wasName = line.trimStart().startsWith('|') && !columns?.size && named(cell);
      position += cell.length + 1;
    });
  }
  for (let start = 0; start <= text.length;) {
    lineBreak.lastIndex = start;
    const end = lineBreak.exec(text);
    const line = text.slice(start, end.index);
    if (previous && isSeparator(line) && !columns) {
      columns = new Set(previous.line.split('|').flatMap((cell, index) => named(cell) ? [index] : []));
    } else {
      if (previous) row(previous, false);
      if (!line.includes('|') && !isSeparator(line)) columns = null;
    }
    previous = line.includes('|') && !isSeparator(line) ? { start, line } : null;
    if (previous && columns) { row(previous, false); previous = null; }
    start = end.index + (end[0].length || 1);
  }
  if (previous) row(previous, false);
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

  // Every start inside one unbroken word ends at the same place.
  const words = new Map();
  function wordEnd(pattern, input, start) {
    const known = words.get(pattern);
    if (known && known.start <= start && start <= known.end) return known.end;
    const end = start + matchAt(pattern, input, start)[0].length;
    words.set(pattern, { start, end });
    return end;
  }

  // In a list the name must be a whole item: 'Cookie', not "bad token".
  function wholeItem(input, nameStart) {
    let start = nameStart;
    while (nameStart - start < 64 && /[\w.-]/.test(input[start - 1] ?? '')) start--;
    return /["'\x60]/.test(input[start - 1] ?? '');
  }

  // The whole pair can be quoted, as in "DB_PASSWORD=two words".
  function quotedPairEnd(input, nameStart, start) {
    let quote = nameStart;
    while (nameStart - quote < 64 && /[\w.-]/.test(input[quote - 1] ?? '')) quote--;
    if (!/["'\x60]/.test(input[quote - 1] ?? '')) return 0;
    let opening = quote - 1;
    while (input[opening - 1] === '\\') opening--;
    const { end, closing } = quotedEnd(input, opening, input.slice(opening, quote));
    return closing && end - closing.length > start && !/[\r\n]/.test(input.slice(start, end)) ? end - closing.length : 0;
  }

  // A search that found nothing finds nothing from any later start either.
  const exhausted = new Map();
  function search(source, input, start) {
    if (exhausted.get(source) <= start) return null;
    const pattern = new RegExp(source, 'g');
    pattern.lastIndex = start;
    const found = pattern.exec(input);
    if (!found) exhausted.set(source, start);
    return found;
  }

  // Inline code closes with an equal run of backticks. A fence is a run of three
  // or more, then the rest of its line, closed by a line with a run at least as long.
  // Null leaves the text to the other readers.
  function codeValue(input, start, prefixAt) {
    const run = matchAt(codeRunAt, input, start)[0];
    let from = start + run.length, to;
    // Already filtered: nothing to remove, and nothing for the other readers.
    if (markerStarts.has(from)) return [from, from, from];
    // Only three or more can open a fence; a shorter run can span lines.
    const fenced = run.length > 2;
    const inline = run[0] === '\x60' && (search('(?<!\x60)' + run + '(?!\x60)', input, from) ?? search(run, input, from));
    const oneLine = inline && !(fenced && new RegExp(lineBreak).test(input.slice(from, inline.index)));
    const opened = fenced && !oneLine && search(lineBreak, input, from);
    if (oneLine) {
      to = inline.index;
      // A password can hold a backtick itself, so a word right after it belongs to the value.
      if (wordCharacter.test(input[to + run.length] ?? '')) to += matchAt(bareFieldAt, input, to)[0].length;
    } else if (opened) {
      const fence = run + run[0] + '*';
      const closingLine = search(lineBreak + quotePrefix + fence, input, opened.index);
      const closing = closingLine ?? search(fence, input, opened.index);
      const content = opened.index + opened[0].length;
      // Without a closing line, text on the opening line can be the value as well.
      if (closingLine || !input.slice(from, opened.index).trim()) from = content;
      to = closing ? Math.max(from, closing.index) : lineEnd(input, content);
    } else if (run.length === 1) {
      to = lineEnd(input, from);
    } else return null;
    from = Math.min(to, from + matchAt(prefixAt, input, from)[0].length);
    if (markerStarts.has(from)) return [from, from, from];
    const value = input.slice(from, to).trimEnd().replace(/(?:\\{1,8}[rn])+$/, '');
    return value ? [from, from + value.length, to] : null;
  }

  function secretValue(m, flag) {
    const input = m.input;
    let prefixEnd = m.index + m[0].length;
    if (!flag && m[3]) {
      // Emphasis after the sign closes a bold label; otherwise it is the value.
      const before = input.slice(Math.max(0, m.index - 80), m.index);
      const label = before.slice(before.lastIndexOf('\n') + 1);
      if (!label.includes(m[3])) prefixEnd = m.index + m[0].trimEnd().length - m[3].length;
    }
    let indent;
    function indentedLine(start) {
      const line = matchAt(nextLineAt, input, start);
      if (!line) return 0;
      indent ??= keyIndent(input, m.index);
      return line[1].length > indent ? start + line[0].length : 0;
    }
    let start = prefixEnd;
    const code = !flag && matchAt(codeStartAt, input, start);
    const coded = code && codeValue(input, start + code[0].length, code[0].includes('>') ? quotePrefixAt : indentAt);
    if (coded) return coded;
    const wrapped = indentedLine(start);
    if (wrapped && matchAt(wrappedValueAt, input, wrapped)) start = wrapped;

    if (markerStarts.has(start)) return null;

    const python = matchAt(pythonQuoteAt, input, start)?.[0] ?? '';
    const opening = matchAt(quoteAt, input, start + python.length)?.[0] ?? '';
    const header = !flag && /cookie|authorization/i.test(m[1]);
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
          const pairEnd = !header && !m[2] && !flag && quotedPairEnd(input, m.index, start);
          end = pairEnd || (header ? start + matchAt(plain, input, start)[0].length : wordEnd(plain, input, start));
          // Another field can follow inside the same unbroken word.
          if (!header) return end > start ? [start, end, start] : null;
        }
      }
    }
    const valueEnd = end - closing.length;
    return valueEnd > valueStart ? [valueStart, valueEnd, end] : null;
  }

  for (const pattern of [secretField, secretFlag]) {
    pattern.lastIndex = 0;
    for (let match; (match = pattern.exec(text));) {
      // Only an environment name such as STRIPE_KEY; cache_key is ordinary text.
      const list = pattern === secretField && /^[^=:]*,/.test(match[0]);
      const value = (/^_key$/i.test(match[1]) && match[1] !== '_KEY') || (list && !wholeItem(text, match.index))
        ? null : secretValue(match, pattern === secretFlag);
      if (!value || (list && /^\\*["'\x60]?[ \t]*:/.test(text.slice(value[2], value[2] + 40)))) {
        pattern.lastIndex = match.index + match[1].length;
        continue;
      }
      const [start, end, resume] = value;
      ranges.push([start, end]);
      pattern.lastIndex = Math.max(resume, match.index + match[0].length);
    }
  }
  for (const pattern of commandLogins) {
    for (const match of text.matchAll(pattern)) ranges.push([match.index + match[1].length, match.index + match[0].length]);
  }
  tableSecrets(text, (start, end) => ranges.push([start, end]));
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
