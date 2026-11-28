(function () {
  'use strict';
  // A small Markdown renderer for chat. Agent text is untrusted, so every node is built with
  // createElement and textContent; nothing here ever assigns innerHTML. Supported: paragraphs,
  // headings (as bold lines), **bold**, *italic*, `code`, fenced code blocks, [links](url),
  // bullet and numbered lists, and pipe tables. Anything else stays as literal text.

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  // Only http(s) and relative links become anchors. A scheme-less string is relative, but control
  // characters are stripped by the URL parser (java<tab>script:), and a backslash can turn into
  // a slash, so neither is allowed through.
  function safeHref(url) {
    const u = String(url);
    // eslint-disable-next-line no-control-regex
    if (/[\u0000- \u007f\\]/.test(u)) return null;
    if (/^https?:\/\/[^/]/i.test(u)) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return null;
    if (u.startsWith('//')) return null;
    return u;
  }

  const INLINE_SOURCE = [
    '`([^`\\n]+)`',                                   // 1 code
    '\\*\\*(?=\\S)(.+?)(?<=\\S)\\*\\*',               // 2 bold
    '(?<![*\\w])\\*(?=[^\\s*])([^*\\n]+?)(?<=[^\\s*])\\*(?![*\\w])', // 3 italic
    '(?<![\\w_])_(?=[^\\s_])([^_\\n]+?)(?<=[^\\s_])_(?![\\w_])',      // 4 italic
    '\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\)',            // 5 link text, 6 href
  ].join('|');

  function inline(text, parent, depth) {
    const s = String(text == null ? '' : text);
    const level = depth || 0;
    let last = 0;
    // One regex per call: the recursion below must not share a lastIndex.
    const pattern = new RegExp(INLINE_SOURCE, 'g');
    let m;
    while ((m = pattern.exec(s))) {
      if (m.index > last) parent.appendChild(document.createTextNode(s.slice(last, m.index)));
      last = m.index + m[0].length;
      if (m[1] !== undefined) {
        parent.appendChild(el('code', '', m[1]));
      } else if (m[2] !== undefined) {
        const b = el('strong'); if (level < 4) inline(m[2], b, level + 1); else b.textContent = m[2];
        parent.appendChild(b);
      } else if (m[3] !== undefined || m[4] !== undefined) {
        const i = el('em'); const body = m[3] !== undefined ? m[3] : m[4];
        if (level < 4) inline(body, i, level + 1); else i.textContent = body;
        parent.appendChild(i);
      } else {
        const href = safeHref(m[6]);
        if (href === null) {
          parent.appendChild(document.createTextNode(m[5]));
        } else {
          const a = el('a');
          a.href = href;
          a.rel = 'noopener';
          if (/^https?:/i.test(href)) a.target = '_blank';
          if (level < 4) inline(m[5], a, level + 1); else a.textContent = m[5];
          parent.appendChild(a);
        }
      }
    }
    if (last < s.length) parent.appendChild(document.createTextNode(s.slice(last)));
    return parent;
  }

  // Lines of one paragraph keep their breaks.
  function lines(text, parent) {
    const parts = text.split('\n');
    parts.forEach((part, i) => {
      if (i) parent.appendChild(document.createElement('br'));
      inline(part, parent);
    });
    return parent;
  }

  const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
  const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
  const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

  function matchFence(line) {
    const m = line.match(/^([ \t]*)(`{3,}|~{3,})[ \t]*([^\n]*)$/);
    if (!m) return null;
    const ch = m[2][0];
    const info = m[3].trim();
    if (ch === '`' && info.includes('`')) return null;
    return { prefix: m[1], indent: m[1].length, ch, len: m[2].length, lang: info.split(/\s+/)[0] || '' };
  }

  function isTopFence(line) {
    const f = matchFence(line);
    return !!(f && f.indent <= 3);
  }

  function stripIndent(line, prefix) {
    if (!prefix) return line;
    let k = 0;
    while (k < prefix.length && k < line.length && (line[k] === ' ' || line[k] === '\t')) k += 1;
    return line.slice(k);
  }

  function readFencedCode(rows, startIdx, fence) {
    const closeRe = new RegExp('^[ \\t]*' + (fence.ch === '`' ? '`' : '~') + '{' + fence.len + ',}[ \\t]*$');
    const body = [];
    let i = startIdx + 1;
    while (i < rows.length && !closeRe.test(rows[i])) {
      body.push(stripIndent(rows[i], fence.prefix));
      i += 1;
    }
    if (i < rows.length) i += 1; // the closing fence, or the end of an unclosed one
    return { text: body.join('\n'), next: i };
  }

  function renderCodeBlock(lang, text) {
    const pre = el('pre', 'md-code');
    const code = el('code', '', text);
    if (lang) code.dataset.lang = lang;
    pre.appendChild(code);
    return pre;
  }

  // A table is a row with a pipe followed by a separator row (|---|---|).
  function startsTable(rows, i) {
    return rows[i].includes('|') && i + 1 < rows.length && TABLE_RULE.test(rows[i + 1]);
  }

  function cells(row) {
    let t = row.trim();
    if (t.startsWith('|')) t = t.slice(1);
    if (t.endsWith('|')) t = t.slice(0, -1);
    return t.split('|').map((c) => c.trim());
  }

  function render(text, parent) {
    const rows = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    let i = 0;
    while (i < rows.length) {
      const row = rows[i];
      if (!row.trim()) { i += 1; continue; }

      const fence = matchFence(row);
      if (fence && fence.indent <= 3) {
        const code = readFencedCode(rows, i, fence);
        parent.appendChild(renderCodeBlock(fence.lang, code.text));
        i = code.next;
        continue;
      }

      const item = row.match(ITEM);
      if (item) {
        const ordered = /\d/.test(item[2]);
        const listIndent = item[1].length;
        const list = el(ordered ? 'ol' : 'ul', 'md-list');
        const entries = [];
        while (i < rows.length) {
          if (!rows[i].trim()) {
            let j = i;
            while (j < rows.length && !rows[j].trim()) j += 1;
            if (j >= rows.length) break;
            const peekItem = rows[j].match(ITEM);
            if (peekItem && /\d/.test(peekItem[2]) === ordered) {
              i = j;
              continue;
            }
            if (entries.length && !peekItem && /^[ \t]+\S/.test(rows[j])) {
              const indent = rows[j].match(/^([ \t]*)/)[1].length;
              if (indent > listIndent) { i = j; continue; }
            }
            break;
          }
          const next = rows[i].match(ITEM);
          if (next && /\d/.test(next[2]) === ordered) {
            entries.push({ li: list.appendChild(el('li')), parts: [{ type: 'text', lines: [next[3]] }] });
            i += 1;
          } else if (entries.length && /^[ \t]+\S/.test(rows[i]) && !next) {
            const innerFence = matchFence(rows[i]);
            if (innerFence && innerFence.indent > listIndent) {
              const code = readFencedCode(rows, i, innerFence);
              entries[entries.length - 1].parts.push({ type: 'code', lang: innerFence.lang, text: code.text });
              i = code.next;
            } else {
              const parts = entries[entries.length - 1].parts;
              const last = parts[parts.length - 1];
              if (last && last.type === 'text') last.lines.push(rows[i].trim());
              else parts.push({ type: 'text', lines: [rows[i].trim()] });
              i += 1;
            }
          } else break;
        }
        for (const entry of entries) {
          for (const part of entry.parts) {
            if (part.type === 'code') entry.li.appendChild(renderCodeBlock(part.lang, part.text));
            else lines(part.lines.join('\n'), entry.li);
          }
        }
        parent.appendChild(list);
        continue;
      }

      if (startsTable(rows, i)) {
        const wrap = el('div', 'md-table');
        const table = wrap.appendChild(el('table'));
        const head = cells(row);
        const tr = table.appendChild(el('thead')).appendChild(el('tr'));
        for (const c of head) inline(c, tr.appendChild(el('th')));
        const body = table.appendChild(el('tbody'));
        i += 2;
        while (i < rows.length && rows[i].trim() && rows[i].includes('|')) {
          const r = body.appendChild(el('tr'));
          const vals = cells(rows[i]);
          head.forEach((_, k) => inline(vals[k] || '', r.appendChild(el('td'))));
          i += 1;
        }
        parent.appendChild(wrap);
        continue;
      }

      const heading = row.match(HEADING);
      if (heading) {
        const p = el('p', 'md-head');
        const strong = el('strong');
        inline(heading[1], strong);
        p.appendChild(strong);
        parent.appendChild(p);
        i += 1;
        continue;
      }

      const para = [];
      while (i < rows.length && rows[i].trim() && !isTopFence(rows[i]) && !ITEM.test(rows[i]) && !HEADING.test(rows[i]) && !startsTable(rows, i)) {
        para.push(rows[i]);
        i += 1;
      }
      parent.appendChild(lines(para.join('\n'), el('p')));
    }
    return parent;
  }

  const api = { render, inline: (text, parent) => inline(text, parent, 0), safeHref };
  if (typeof window !== 'undefined') window.WCMarkdown = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
