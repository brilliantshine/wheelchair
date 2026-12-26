(function () {
  'use strict';
  // A small Markdown renderer for chat. Agent text is untrusted, so every node is built with
  // createElement and textContent; nothing here ever assigns innerHTML. Supported: paragraphs,
  // headings (as bold lines), **bold**, *italic*, `code`, fenced code blocks, [links](url),
  // bullet and numbered lists, and pipe tables. Anything else stays as literal text.

  let textDocument = null;
  // Set while renderReport runs: links to files on the machine have no page to open.
  let filesAsText = false;
  const dom = () => textDocument || document;

  function el(tag, cls, text) {
    const n = dom().createElement(tag);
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

  function chatHref(href, owner) {
    if (!owner || /^https?:/i.test(href)) return href;
    // Recognize the shape even when it is malformed. Only the hub binds the original path.
    const path = href.replace(/%([0-7][0-9a-f])/gi,
      (_, hex) => String.fromCharCode(parseInt(hex, 16))).split(/[?#]/, 1)[0];
    if (!/\/(?:MAP|IDEA|PLAN)\.md(?::[^/]*)?\/?$/.test(path)) return href;
    const relative = /^(?:\.{1,2}\/+)*docs\/+plans\//.test(path);
    const absolute = path.startsWith('/') && /\/(?:wc|workspaces)\//.test(path)
      && /\/docs\/+plans\//.test(path);
    if (!relative && !absolute) return href;
    return '/wheelchair/app/doc?owner=' + encodeURIComponent(owner) + '&path=' + encodeURIComponent(href);
  }

  // Not a web address, a page of the app, or a plan document the hub can open.
  function isFileLink(href, owner) {
    return !/^https?:/i.test(href) && !href.startsWith('/wheelchair/') && chatHref(href, owner) === href;
  }

  const INLINE_SOURCE = [
    '`([^`\\n]+)`',                                   // 1 code
    '\\*\\*(?=\\S)(.+?)(?<=\\S)\\*\\*',               // 2 bold
    '(?<![*\\w])\\*(?=[^\\s*])([^*\\n]+?)(?<=[^\\s*])\\*(?![*\\w])', // 3 italic
    '(?<![\\w_])_(?=[^\\s_])([^_\\n]+?)(?<=[^\\s_])_(?![\\w_])',      // 4 italic
    '\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\)',            // 5 link text, 6 href
  ].join('|');

  function inline(text, parent, depth, owner) {
    const s = String(text == null ? '' : text);
    const level = depth || 0;
    let last = 0;
    // One regex per call: the recursion below must not share a lastIndex.
    const pattern = new RegExp(INLINE_SOURCE, 'g');
    let m;
    while ((m = pattern.exec(s))) {
      if (m.index > last) parent.appendChild(dom().createTextNode(s.slice(last, m.index)));
      last = m.index + m[0].length;
      if (m[1] !== undefined) {
        parent.appendChild(el('code', '', m[1]));
      } else if (m[2] !== undefined) {
        const b = el('strong'); if (level < 4) inline(m[2], b, level + 1, owner); else b.textContent = m[2];
        parent.appendChild(b);
      } else if (m[3] !== undefined || m[4] !== undefined) {
        const i = el('em'); const body = m[3] !== undefined ? m[3] : m[4];
        if (level < 4) inline(body, i, level + 1, owner); else i.textContent = body;
        parent.appendChild(i);
      } else {
        const href = safeHref(m[6]);
        if (filesAsText && (href === null || isFileLink(href, owner))) {
          // Also a destination that is never linked, such as README.md:5 or C:/repo/file.js.
          if (m[5].replace(/`/g, '') !== m[6]) {
            if (level < 4) inline(m[5], parent, level + 1, owner); else parent.appendChild(dom().createTextNode(m[5]));
            parent.appendChild(dom().createTextNode(' '));
          }
          parent.appendChild(el('code', '', m[6]));
        } else if (href === null) {
          parent.appendChild(dom().createTextNode(m[5]));
        } else {
          const a = el('a');
          a.href = chatHref(href, owner);
          a.rel = 'noopener';
          if (/^https?:/i.test(href)) a.target = '_blank';
          if (level < 4) inline(m[5], a, level + 1, owner); else a.textContent = m[5];
          parent.appendChild(a);
        }
      }
    }
    if (last < s.length) parent.appendChild(dom().createTextNode(s.slice(last)));
    return parent;
  }

  // Lines of one paragraph keep their breaks.
  function lines(text, parent, owner) {
    const parts = text.split('\n');
    parts.forEach((part, i) => {
      if (i) parent.appendChild(dom().createElement('br'));
      inline(part, parent, 0, owner);
    });
    return parent;
  }

  const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
  const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

  function indentWidth(str) {
    let col = 0;
    for (let k = 0; k < str.length; k += 1) {
      if (str[k] === ' ') col += 1;
      else if (str[k] === '\t') col += 4 - (col % 4);
      else break;
    }
    return col;
  }

  function columnAfter(prefix, marker, sep) {
    let col = indentWidth(prefix) + marker.length;
    for (let k = 0; k < sep.length; k += 1) {
      if (sep[k] === ' ') col += 1;
      else if (sep[k] === '\t') col += 4 - (col % 4);
    }
    return col;
  }

  function matchListItem(line) {
    const m = line.match(/^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(.*)$/);
    if (!m) return null;
    return {
      indent: indentWidth(m[1]),
      contentStart: columnAfter(m[1], m[2], m[3]),
      ordered: /^\d/.test(m[2]),
      content: m[4],
    };
  }

  function matchFence(line) {
    const m = line.match(/^([ \t]*)(`{3,}|~{3,})[ \t]*([^\n]*)$/);
    if (!m) return null;
    const ch = m[2][0];
    const info = m[3].trim();
    if (ch === '`' && info.includes('`')) return null;
    return { indent: indentWidth(m[1]), ch, len: m[2].length, lang: info.split(/\s+/)[0] || '' };
  }

  function isTopFence(line) {
    const f = matchFence(line);
    return !!(f && f.indent <= 3);
  }

  function stripIndentCols(line, maxCols) {
    if (!maxCols) return line;
    let col = 0;
    let k = 0;
    while (k < line.length && col < maxCols) {
      if (line[k] === ' ') { col += 1; k += 1; }
      else if (line[k] === '\t') {
        const nextCol = col + (4 - (col % 4));
        if (nextCol > maxCols) return ' '.repeat(nextCol - maxCols) + line.slice(k + 1);
        col = nextCol;
        k += 1;
      } else break;
    }
    return line.slice(k);
  }

  function readFencedCode(rows, startIdx, fence, minIndent) {
    const closeRe = new RegExp('^[ \\t]*' + (fence.ch === '`' ? '`' : '~') + '{' + fence.len + ',}[ \\t]*$');
    const body = [];
    let i = startIdx + 1;
    while (i < rows.length && !closeRe.test(rows[i])) {
      if (minIndent && rows[i].trim() && indentWidth(rows[i]) < minIndent) {
        return { text: body.join('\n'), next: i };
      }
      body.push(stripIndentCols(rows[i], fence.indent));
      i += 1;
    }
    if (i < rows.length) i += 1; // the closing fence, or the end of an unclosed one
    return { text: body.join('\n'), next: i };
  }

  function renderCodeBlock(lang, text) {
    const block = el('div', 'md-code-block');
    const pre = el('pre', 'md-code');
    const code = el('code', '', text);
    if (lang) code.dataset.lang = lang;
    pre.appendChild(code);

    const clipboard = !textDocument && typeof navigator !== 'undefined' && navigator.clipboard;
    if (typeof clipboard?.writeText === 'function') {
      const controls = el('span', 'md-code-controls');
      // Keep the button label out of the message text used to anchor asides.
      const shadow = controls.attachShadow({ mode: 'open' });
      const copy = el('button', '', 'Copy');
      copy.type = 'button';
      copy.setAttribute('part', 'copy');
      copy.setAttribute('aria-live', 'polite');
      let reset;
      copy.addEventListener('click', async () => {
        try {
          await clipboard.writeText(text);
          copy.textContent = 'Copied';
        } catch {
          copy.textContent = 'Copy failed';
        }
        clearTimeout(reset);
        reset = setTimeout(() => { copy.textContent = 'Copy'; }, 2000);
      });
      shadow.appendChild(copy);
      block.appendChild(controls);
    }
    block.appendChild(pre);
    return block;
  }

  function renderList(rows, startIdx, listIndent, owner) {
    let i = startIdx;
    let ordered = false;
    let sawFirst = false;
    let list = null;

    while (i < rows.length) {
      if (!rows[i].trim()) {
        let j = i;
        while (j < rows.length && !rows[j].trim()) j += 1;
        if (j >= rows.length) { i = j; break; }
        const peek = matchListItem(rows[j]);
        if (!peek || peek.indent < listIndent || peek.indent > listIndent || (sawFirst && peek.ordered !== ordered)) {
          i = j;
          break;
        }
        i = j;
        continue;
      }

      const info = matchListItem(rows[i]);
      if (!info || info.indent !== listIndent) break;
      if (sawFirst && info.ordered !== ordered) break;
      if (!sawFirst) {
        ordered = info.ordered;
        sawFirst = true;
        list = el(ordered ? 'ol' : 'ul', 'md-list');
      }

      const li = list.appendChild(el('li'));
      const parts = [{ type: 'text', lines: [info.content] }];
      i += 1;

      while (i < rows.length) {
        if (!rows[i].trim()) {
          let j = i;
          while (j < rows.length && !rows[j].trim()) j += 1;
          if (j >= rows.length) { i = j; break; }
          const peek = matchListItem(rows[j]);
          if (peek && peek.indent > listIndent) { i = j; continue; }
          if (!peek && indentWidth(rows[j]) >= info.contentStart) { i = j; continue; }
          break;
        }
        const inner = matchListItem(rows[i]);
        if (inner && inner.indent > listIndent) {
          const nested = renderList(rows, i, inner.indent, owner);
          parts.push({ type: 'node', node: nested.list });
          i = nested.next;
          continue;
        }
        if (inner) break;
        const innerFence = matchFence(rows[i]);
        if (innerFence && innerFence.indent >= info.contentStart) {
          const code = readFencedCode(rows, i, innerFence, info.contentStart);
          parts.push({ type: 'code', lang: innerFence.lang, text: code.text });
          i = code.next;
          continue;
        }
        if (indentWidth(rows[i]) > listIndent && !innerFence) {
          const last = parts[parts.length - 1];
          if (last && last.type === 'text') last.lines.push(rows[i].trim());
          else parts.push({ type: 'text', lines: [rows[i].trim()] });
          i += 1;
          continue;
        }
        break;
      }

      for (const part of parts) {
        if (part.type === 'code') li.appendChild(renderCodeBlock(part.lang, part.text));
        else if (part.type === 'node') li.appendChild(part.node);
        else lines(part.lines.join('\n'), li, owner);
      }
    }

    return { list, next: i };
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

  function render(text, parent, owner) {
    const rows = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    let i = 0;
    while (i < rows.length) {
      const row = rows[i];
      if (!row.trim()) { i += 1; continue; }

      const fence = matchFence(row);
      if (fence && fence.indent <= 3) {
        const code = readFencedCode(rows, i, fence, 0);
        parent.appendChild(renderCodeBlock(fence.lang, code.text));
        i = code.next;
        continue;
      }

      const item = matchListItem(row);
      if (item) {
        const res = renderList(rows, i, item.indent, owner);
        if (res.list) parent.appendChild(res.list);
        i = res.next;
        continue;
      }

      if (startsTable(rows, i)) {
        const wrap = el('div', 'md-table');
        const table = wrap.appendChild(el('table'));
        const head = cells(row);
        const tr = table.appendChild(el('thead')).appendChild(el('tr'));
        for (const c of head) inline(c, tr.appendChild(el('th')), 0, owner);
        const body = table.appendChild(el('tbody'));
        i += 2;
        while (i < rows.length && rows[i].trim() && rows[i].includes('|')) {
          const r = body.appendChild(el('tr'));
          const vals = cells(rows[i]);
          head.forEach((_, k) => inline(vals[k] || '', r.appendChild(el('td')), 0, owner));
          i += 1;
        }
        parent.appendChild(wrap);
        continue;
      }

      const heading = row.match(HEADING);
      if (heading) {
        const p = el('p', 'md-head');
        const strong = el('strong');
        inline(heading[1], strong, 0, owner);
        p.appendChild(strong);
        parent.appendChild(p);
        i += 1;
        continue;
      }

      const para = [];
      while (i < rows.length && rows[i].trim() && !isTopFence(rows[i]) && !matchListItem(rows[i]) && !HEADING.test(rows[i]) && !startsTable(rows, i)) {
        para.push(rows[i]);
        i += 1;
      }
      parent.appendChild(lines(para.join('\n'), el('p'), owner));
    }
    return parent;
  }

  // An agent's report: as chat, but a link to a file shows its label and path as text.
  function renderReport(text, parent, owner) {
    filesAsText = true;
    try { return render(text, parent, owner); } finally { filesAsText = false; }
  }

  // Reuse the rendering traversal with a minimal tree, so matching sees precisely the
  // same inline interpretation and code bodies without link destinations or controls.
  function text(raw) {
    function node(tag, value) {
      return {
        tag, value: value || '', children: [], dataset: {},
        set textContent(value) { this.value = String(value); this.children = []; },
        appendChild(child) { this.children.push(child); return child; },
      };
    }
    const tree = node('root');
    const previous = textDocument;
    textDocument = { createElement: (tag) => node(tag), createTextNode: (value) => node('#text', value) };
    try { render(raw, tree); } finally { textDocument = previous; }
    const blocks = new Set(['p', 'ul', 'ol', 'li', 'pre', 'table', 'thead', 'tbody', 'tr', 'div']);
    function read(n) {
      if (n.tag === 'br') return '\n';
      if (!n.children.length) return n.value;
      let result = '';
      for (const child of n.children) {
        const part = read(child);
        if (result && part && (blocks.has(child.tag) || (n.tag === 'tr' && ['th', 'td'].includes(child.tag)))) result += n.tag === 'tr' ? '\t' : '\n';
        result += part;
      }
      return result;
    }
    return read(tree);
  }

  const api = { render, renderReport, text, inline: (text, parent, owner) => inline(text, parent, 0, owner), safeHref };
  if (typeof window !== 'undefined') window.WCMarkdown = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
