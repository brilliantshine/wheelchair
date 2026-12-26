// The Markdown renderer shared by the old plan document page (viewer/doc.js) and the app's
// document page (viewer/pages/doc.js). Browser script; under Node it exports only the parser,
// for viewer/test/markdown.test.js.
(function () {
  'use strict';

  // ---- Markdown parsing -------------------------------------------------------
  //
  // A small hand-rolled parser covering exactly what the workflow's documents use:
  // YAML-ish frontmatter, ATX headings, paragraphs, bullet/numbered lists (nested
  // by indentation), GitHub-style pipe tables, fenced and inline code, bold,
  // italic and links. Document text reaches the DOM through textContent; the one
  // innerHTML is a Mermaid drawing, which the vendored library sanitizes (see "diagrams").

  function isBlank(line) {
    return line.trim() === '';
  }

  function indentWidth(str) {
    let col = 0;
    for (let k = 0; k < str.length; k++) {
      const ch = str.charAt(k);
      if (ch === ' ') col++;
      else if (ch === '\t') col += 4 - (col % 4);
      else break;
    }
    return col;
  }

  function leadingSpaces(line) {
    return indentWidth(line);
  }

  function columnAfter(prefix, marker, sep) {
    let col = indentWidth(prefix) + marker.length;
    for (let k = 0; k < sep.length; k++) {
      if (sep.charAt(k) === ' ') col++;
      else if (sep.charAt(k) === '\t') col += 4 - (col % 4);
    }
    return col;
  }

  function matchListItem(line) {
    const m = line.match(/^([ \t]*)([-*+]|\d+[.)])([ \t]+)(.*)$/);
    if (!m) return null;
    const indent = indentWidth(m[1]);
    const contentStart = columnAfter(m[1], m[2], m[3]);
    return { indent: indent, ordered: /^\d/.test(m[2]), content: m[4], contentStart: contentStart };
  }

  function isFence(line) {
    const m = line.match(/^([ \t]*)(`{3,}|~{3,})(.*)$/);
    if (!m) return null;
    if (m[2].charAt(0) === '`' && m[3].indexOf('`') !== -1) return null;
    return m;
  }

  function stripIndentCols(line, maxCols) {
    if (!maxCols) return line;
    let col = 0;
    let n = 0;
    while (n < line.length && col < maxCols) {
      const ch = line.charAt(n);
      if (ch === ' ') { col++; n++; }
      else if (ch === '\t') {
        const nextCol = col + (4 - (col % 4));
        if (nextCol > maxCols) return ' '.repeat(nextCol - maxCols) + line.slice(n + 1);
        col = nextCol;
        n++;
      } else break;
    }
    return line.slice(n);
  }

  function readFencedCode(lines, startIdx, fence, minIndent) {
    const fenceIndent = indentWidth(fence[1]);
    const fenceChar = fence[2].charAt(0);
    const fenceLen = fence[2].length;
    const lang = fence[3].trim();
    const closeRe = new RegExp('^[ \\t]*' + (fenceChar === '`' ? '`' : '~') + '{' + fenceLen + ',}[ \\t]*$');
    const codeLines = [];
    let i = startIdx + 1;
    while (i < lines.length && !closeRe.test(lines[i])) {
      if (minIndent && !isBlank(lines[i]) && leadingSpaces(lines[i]) < minIndent) {
        return { node: { type: 'code', lang: lang, text: codeLines.join('\n') }, next: i };
      }
      codeLines.push(stripIndentCols(lines[i], fenceIndent));
      i++;
    }
    if (i < lines.length) i++; // consume closing fence
    return { node: { type: 'code', lang: lang, text: codeLines.join('\n') }, next: i };
  }

  function isTableSeparator(line) {
    const trimmed = line.trim();
    if (!trimmed) return false;
    return /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test(trimmed) && trimmed.indexOf('-') !== -1;
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.charAt(0) === '|') trimmed = trimmed.slice(1);
    if (trimmed.charAt(trimmed.length - 1) === '|') trimmed = trimmed.slice(0, -1);
    return trimmed.split('|').map(function (c) { return c.trim(); });
  }

  function parseList(lines, startIdx, indent) {
    const items = [];
    let ordered = false;
    let sawFirst = false;
    let i = startIdx;

    while (i < lines.length) {
      if (isBlank(lines[i])) {
        let j = i;
        while (j < lines.length && isBlank(lines[j])) j++;
        if (j >= lines.length) { i = j; break; }
        const peek = matchListItem(lines[j]);
        // A blank line followed by a different marker type (bullet vs. numbered)
        // starts a new list, not a continuation of this one.
        if (!peek || peek.indent < indent || (sawFirst && peek.ordered !== ordered)) { i = j; break; }
        i = j;
        continue;
      }

      const info = matchListItem(lines[i]);
      if (!info || info.indent < indent) break;
      if (info.indent > indent) break; // consumed by a nested call instead
      if (sawFirst && info.ordered !== ordered) break; // marker type changed: new list

      if (!sawFirst) { ordered = info.ordered; sawFirst = true; }

      let text = info.content.trim();
      i++;
      const children = [];

      while (i < lines.length) {
        if (isBlank(lines[i])) {
          let j = i;
          while (j < lines.length && isBlank(lines[j])) j++;
          if (j >= lines.length) { i = j; break; }
          const peek = matchListItem(lines[j]);
          if (peek && peek.indent > indent) { i = j; continue; }
          if (!peek && leadingSpaces(lines[j]) >= info.contentStart) { i = j; continue; }
          break;
        }
        const inner = matchListItem(lines[i]);
        if (inner && inner.indent > indent) {
          const res = parseList(lines, i, inner.indent);
          children.push(res.node);
          i = res.next;
          continue;
        }
        const fence = isFence(lines[i]);
        if (fence && indentWidth(fence[1]) >= info.contentStart) {
          const res = readFencedCode(lines, i, fence, info.contentStart);
          children.push(res.node);
          i = res.next;
          continue;
        }
        if (!inner && !fence && leadingSpaces(lines[i]) > indent) {
          if (children.length) {
            const paraLines = [];
            while (i < lines.length && !isBlank(lines[i]) && leadingSpaces(lines[i]) > indent &&
                   !matchListItem(lines[i]) && !isFence(lines[i])) {
              paraLines.push(lines[i].trim());
              i++;
            }
            children.push({ type: 'paragraph', text: paraLines.join(' ') });
          } else {
            text += ' ' + lines[i].trim();
            i++;
          }
          continue;
        }
        break;
      }

      items.push({ text: text, children: children });
    }

    return { node: { type: 'list', ordered: ordered, items: items }, next: i };
  }

  function parseBlocks(lines) {
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      if (isBlank(lines[i])) { i++; continue; }
      const line = lines[i];

      const fence = isFence(line);
      if (fence) {
        const res = readFencedCode(lines, i, fence, 0);
        blocks.push(res.node);
        i = res.next;
        continue;
      }

      const heading = line.match(/^(#{1,6})[ \t]+(.*)$/);
      if (heading) {
        blocks.push({ type: 'heading', level: heading[1].length, text: heading[2].replace(/\s+#+\s*$/, '') });
        i++;
        continue;
      }

      if (line.indexOf('|') !== -1 && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const header = splitTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && !isBlank(lines[i]) && lines[i].indexOf('|') !== -1) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        blocks.push({ type: 'table', header: header, rows: rows });
        continue;
      }

      const listInfo = matchListItem(line);
      if (listInfo) {
        const res = parseList(lines, i, listInfo.indent);
        blocks.push(res.node);
        i = res.next;
        continue;
      }

      const paraLines = [];
      while (i < lines.length && !isBlank(lines[i]) && !isFence(lines[i]) &&
             !/^#{1,6}[ \t]+/.test(lines[i]) && !matchListItem(lines[i]) &&
             !(lines[i].indexOf('|') !== -1 && i + 1 < lines.length && isTableSeparator(lines[i + 1]))) {
        paraLines.push(lines[i].trim());
        i++;
      }
      blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
    }

    return blocks;
  }

  function parseFrontmatter(lines) {
    if (lines[0] !== '---') return { frontmatter: null, bodyStart: 0 };
    let end = -1;
    for (let j = 1; j < lines.length; j++) {
      if (lines[j] === '---') { end = j; break; }
    }
    if (end === -1) return { frontmatter: null, bodyStart: 0 };
    const pairs = [];
    for (let j = 1; j < end; j++) {
      const line = lines[j];
      if (isBlank(line)) continue;
      const m = line.match(/^([^\s:][^:]*):[ \t]?(.*)$/);
      if (!m) continue;
      let value = m[2];
      value = value.replace(/\s+#.*$/, '').trim();
      pairs.push([m[1].trim(), value]);
    }
    return { frontmatter: pairs, bodyStart: end + 1 };
  }

  function parseMarkdown(raw) {
    const lines = raw.replace(/\r\n/g, '\n').split('\n');
    const fm = parseFrontmatter(lines);
    const bodyLines = lines.slice(fm.bodyStart);
    const blocks = parseBlocks(bodyLines);
    return { frontmatter: fm.frontmatter, blocks: blocks };
  }

  // ---- inline rendering ---------------------------------------------------------

  const INLINE_RE = /`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_|\[([^\]]*)\]\(([^)]*)\)/g;

  function appendLink(container, linkText, href, ctx) {
    const resolved = ctx.resolveLink(href);
    if (!resolved) {
      container.appendChild(document.createTextNode(linkText));
      return;
    }
    const a = document.createElement('a');
    a.href = resolved.href;
    if (resolved.external) a.setAttribute('rel', 'noopener noreferrer');
    if (resolved.newTab) a.setAttribute('target', '_blank');
    a.textContent = linkText;
    container.appendChild(a);
  }

  function renderInline(text, container, ctx) {
    INLINE_RE.lastIndex = 0;
    let lastIndex = 0;
    let m;
    while ((m = INLINE_RE.exec(text)) !== null) {
      if (m.index > lastIndex) container.appendChild(document.createTextNode(text.slice(lastIndex, m.index)));
      if (m[1] !== undefined) {
        const code = document.createElement('code');
        code.textContent = m[1];
        container.appendChild(code);
      } else if (m[2] !== undefined || m[3] !== undefined) {
        const strong = document.createElement('strong');
        strong.textContent = m[2] !== undefined ? m[2] : m[3];
        container.appendChild(strong);
      } else if (m[4] !== undefined || m[5] !== undefined) {
        const em = document.createElement('em');
        em.textContent = m[4] !== undefined ? m[4] : m[5];
        container.appendChild(em);
      } else if (m[6] !== undefined) {
        appendLink(container, m[6], m[7], ctx);
      }
      lastIndex = INLINE_RE.lastIndex;
      if (m[0].length === 0) INLINE_RE.lastIndex++; // guard against zero-length matches
    }
    if (lastIndex < text.length) container.appendChild(document.createTextNode(text.slice(lastIndex)));
  }

  // ---- block rendering ---------------------------------------------------------

  function renderListItems(items, list, ctx) {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const li = document.createElement('li');
      renderInline(item.text, li, ctx);
      for (let j = 0; j < item.children.length; j++) renderBlock(item.children[j], li, ctx);
      list.appendChild(li);
    }
  }

  function renderBlock(block, container, ctx) {
    if (block.type === 'heading') {
      const h = document.createElement('h' + Math.min(Math.max(block.level, 1), 6));
      renderInline(block.text, h, ctx);
      container.appendChild(h);
    } else if (block.type === 'paragraph') {
      if (!block.text.trim()) return;
      const p = document.createElement('p');
      renderInline(block.text, p, ctx);
      container.appendChild(p);
    } else if (block.type === 'code') {
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      if (block.lang) code.setAttribute('data-lang', block.lang);
      code.textContent = block.text;
      pre.appendChild(code);
      container.appendChild(pre);
      if (block.lang.toLowerCase() === 'mermaid') ctx.diagrams.push({ source: block.text, pre: pre, figure: null });
    } else if (block.type === 'list') {
      const list = document.createElement(block.ordered ? 'ol' : 'ul');
      renderListItems(block.items, list, ctx);
      container.appendChild(list);
    } else if (block.type === 'table') {
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      const table = document.createElement('table');
      const thead = document.createElement('thead');
      const headRow = document.createElement('tr');
      for (let i = 0; i < block.header.length; i++) {
        const th = document.createElement('th');
        renderInline(block.header[i], th, ctx);
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);
      table.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (let r = 0; r < block.rows.length; r++) {
        const tr = document.createElement('tr');
        const row = block.rows[r];
        for (let c = 0; c < row.length; c++) {
          const td = document.createElement('td');
          renderInline(row[c], td, ctx);
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      wrap.appendChild(table);
      container.appendChild(wrap);
    }
  }

  // ---- diagrams -------------------------------------------------------------------
  //
  // A ```mermaid block is first rendered as its source, then replaced by the drawing. The source
  // stays when the library cannot load or cannot read the diagram.

  // `v` is viewer/vendor/mermaid/VERSION; the server lets browsers keep a versioned vendor file.
  const MERMAID_URL = '/wheelchair/assets/vendor/mermaid/mermaid.min.js?v=12.4.1';
  // A drawing wider than the page shrinks to this share of its size, then scrolls sideways.
  const MIN_SCALE = 0.7;
  let mermaidReady = null;
  let drawn = [];
  let diagramCount = 0;

  function loadMermaid() {
    if (!mermaidReady) {
      mermaidReady = new Promise(function (resolve, reject) {
        const script = document.createElement('script');
        script.src = MERMAID_URL;
        script.onload = function () { resolve(window.mermaid); };
        script.onerror = function () { script.remove(); mermaidReady = null; reject(new Error('Could not load the diagram library')); };
        document.head.appendChild(script);
      });
    }
    return mermaidReady;
  }

  function diagramConfig() {
    const style = getComputedStyle(document.documentElement);
    const color = function (name) { return style.getPropertyValue(name).trim(); };
    return {
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      // SVG text: HTML labels would pick up the page's own #content rules after being measured.
      htmlLabels: false,
      theme: 'base',
      look: 'classic', // flat boxes, like the rest of the app
      themeVariables: {
        darkMode: style.colorScheme.indexOf('dark') !== -1,
        fontFamily: getComputedStyle(document.body).fontFamily,
        fontSize: '14px',
        background: color('--bg'),
        primaryColor: color('--panel-2'),
        primaryTextColor: color('--ink'),
        primaryBorderColor: color('--accent'),
        secondaryColor: color('--panel'),
        tertiaryColor: color('--panel'),
        lineColor: color('--dim'),
        textColor: color('--ink'),
        edgeLabelBackground: color('--bg')
      }
    };
  }

  async function drawDiagram(mermaid, diagram) {
    let svg;
    try {
      svg = (await mermaid.render('md-diagram-' + (++diagramCount), diagram.source)).svg;
    } catch (e) { return; } // unreadable diagram: its source stays on the page
    const figure = document.createElement('div');
    figure.className = 'diagram-wrap';
    // Styled here, not in a stylesheet: the pages that share this renderer do not share one.
    figure.style.cssText = 'overflow-x: auto; max-width: 100%; margin: .8em 0';
    figure.innerHTML = svg; // sanitized by mermaid under securityLevel 'strict'
    const links = figure.querySelectorAll('a');
    for (let i = 0; i < links.length; i++) {
      const href = links[i].getAttribute('href') || links[i].getAttribute('xlink:href') || '';
      if (!/^https?:\/\//i.test(href)) { links[i].removeAttribute('href'); links[i].removeAttribute('xlink:href'); }
      else { links[i].setAttribute('target', '_blank'); links[i].setAttribute('rel', 'noopener noreferrer'); }
    }
    const el = figure.querySelector('svg');
    const width = el.viewBox.baseVal && el.viewBox.baseVal.width;
    el.style.display = 'block';
    el.style.margin = '0 auto';
    if (width) { el.style.width = '100%'; el.style.maxWidth = width + 'px'; el.style.minWidth = Math.round(width * MIN_SCALE) + 'px'; }
    (diagram.figure || diagram.pre).replaceWith(figure);
    diagram.figure = figure;
  }

  async function drawDiagrams(diagrams) {
    let mermaid;
    try {
      mermaid = await loadMermaid();
      // Labels are measured while drawing, so the page's font has to be there first.
      await document.fonts.load('14px ' + getComputedStyle(document.body).fontFamily);
    } catch (e) { if (!mermaid) return; }
    mermaid.initialize(diagramConfig());
    for (let i = 0; i < diagrams.length; i++) await drawDiagram(mermaid, diagrams[i]);
  }

  // One batch at a time, so a theme change cannot recolor half of a batch still being drawn.
  let drawing = Promise.resolve();
  function queueDiagrams(diagrams) {
    drawing = drawing.then(function () { return drawDiagrams(diagrams); })
      .catch(function (e) { console.error('Could not draw the diagrams', e); });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('wc-theme-change', function () {
      drawn = drawn.filter(function (d) { return (d.figure || d.pre).isConnected; });
      if (drawn.length) queueDiagrams(drawn);
    });
  }

  // ---- the one entry point -----------------------------------------------------------
  //
  // renderMarkdown(raw, resolveLink) -> DocumentFragment. `resolveLink(href)` is the page's
  // rule for where a link goes: it returns { href, external, newTab? } for a live link or
  // null to render the text alone. Frontmatter, when present, is the fragment's first child,
  // a div#frontmatter of key/value rows.

  function renderMarkdown(raw, resolveLink) {
    const parsed = parseMarkdown(raw);
    const ctx = { resolveLink: resolveLink || function () { return null; }, diagrams: [] };
    const out = document.createDocumentFragment();

    if (parsed.frontmatter && parsed.frontmatter.length) {
      const front = document.createElement('div');
      front.id = 'frontmatter';
      for (let i = 0; i < parsed.frontmatter.length; i++) {
        const row = document.createElement('div');
        row.className = 'row';
        const key = document.createElement('span');
        key.className = 'key';
        key.textContent = parsed.frontmatter[i][0];
        const val = document.createElement('span');
        val.textContent = parsed.frontmatter[i][1];
        row.appendChild(key);
        row.appendChild(val);
        front.appendChild(row);
      }
      out.appendChild(front);
    }

    for (let i = 0; i < parsed.blocks.length; i++) renderBlock(parsed.blocks[i], out, ctx);
    if (ctx.diagrams.length) { drawn = drawn.concat(ctx.diagrams); queueDiagrams(ctx.diagrams); }
    return out;
  }

  if (typeof window !== 'undefined') window.renderMarkdown = renderMarkdown;
  if (typeof module !== 'undefined' && module.exports) module.exports = { parseMarkdown: parseMarkdown };
})();
