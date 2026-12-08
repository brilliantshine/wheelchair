'use strict';

const fail = reason => ({ ambiguous: true, reason });
const normalizeSet = set => set.map(({ path, title, width, height }) => [path, title, width, height]);

// Expand literal brace alternatives without invoking a shell or evaluating a pattern.
function expand(value) {
  let values = [value];
  for (;;) {
    const next = [];
    let changed = false;
    for (const v of values) {
      const start = v.indexOf('{');
      if (start < 0) { next.push(v); continue; }
      const end = v.indexOf('}', start + 1);
      if (end < 0 || v.slice(start + 1, end).includes('{')) return null;
      const alternatives = v.slice(start + 1, end).split(',');
      if (alternatives.length < 2 || alternatives.some(a => !/^[\w.-]+$/.test(a))) return null;
      for (const a of alternatives) {
        next.push(v.slice(0, start) + a + v.slice(end + 1));
        if (next.length > 50) return null;
      }
      changed = true;
    }
    values = next;
    if (!changed) return values;
  }
}

function section(text, name) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(line => new RegExp(`^#{1,6}\\s+${name}\\s*$`, 'i').test(line));
  if (start < 0) return '';
  const level = lines[start].match(/^#+/)[0].length;
  let end = start + 1;
  while (end < lines.length) {
    const heading = lines[end].match(/^(#{1,6})\s/);
    if (heading && heading[1].length <= level) break;
    end++;
  }
  return lines.slice(start + 1, end).join('\n');
}

function dimensions(text) {
  const m = text.match(/\b(\d{3,4})\s*(?:×|x|by)\s*(\d{3,4})\b/i);
  if (!m) return null;
  const w = Number(m[1]), h = Number(m[2]);
  return w >= 200 && w <= 2560 && h >= 200 && h <= 2560 ? [w, h] : null;
}

function parseAgreed(markdown, slug) {
  if (typeof markdown !== 'string' || Buffer.byteLength(markdown, 'utf8') > 1048576) return fail('The plan exceeds the input limit.');
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(slug || '')) return fail('The plan slug is invalid.');
  const mockups = section(markdown, 'Mockups');
  const decisions = section(markdown, 'Decision Log');
  const agreement = line => /\b(?:agreed|approved)\b/i.test(line) && !/\b(?:not|isn't|isnt|never|pending|no\s+longer)\s+(?:(?:been|yet)\s+)?(?:agreed|approved|approval)\b/i.test(line);
  const agreedHere = mockups.split('\n').some(agreement);
  const decisionLines = decisions.split('\n').filter(agreement);
  if (!agreedHere && !decisionLines.length) return { none: true };
  const sharedMatch = mockups.match(/docs\/plans\/[A-Za-z0-9_-]+\/(?:graphs|artifacts)\//);
  const shared = sharedMatch && sharedMatch[0];
  const variantSizes = {};
  for (const line of [mockups.replace(/\n/g, ' ')]) {
    const m = line.match(/(?:each\s+)?`?-?(phone|desktop)`?\s+(?:file\s+)?(?:is\s+)?(\d{3,4}\s*(?:×|x|by)\s*\d{3,4})/ig) || [];
    for (const part of m) { const variant = part.match(/phone|desktop/i)[0].toLowerCase(); variantSizes[variant] = dimensions(part); }
  }
  function canonical(token) {
    token = token.replace(/`/g, '').trim();
    if (!token.endsWith('.html')) token += '.html';
    if (!token.includes('/')) token = (shared || '') + token;
    else if (/^(?:graphs|artifacts)\//.test(token)) token = `docs/plans/${slug}/` + token;
    const prefix = `docs/plans/${slug}/`;
    if (!token.startsWith(prefix)) return null;
    const rest = token.slice(prefix.length);
    return !rest.includes('..') && /^(?:graphs|artifacts)\/[A-Za-z0-9][A-Za-z0-9._-]*\.html$/.test(rest) ? token : null;
  }
  const entries = [];
  for (const line of mockups.split('\n')) {
    let file, title, size;
    const trimmed = line.trimStart();
    if (trimmed.startsWith('|')) {
      const cells = trimmed.split('|').slice(1, -1).map(s => s.trim());
      if (!cells.length || /^(?:path|file(?: pair)?|[-: ]+)$/i.test(cells[0])) continue;
      [file, title] = cells; size = dimensions(cells.slice(2).join(' '));
      if (!file || !title) {
        if (/\.html\b|\//i.test(line) || dimensions(line)) return fail('A listed mockup has an invalid path, title, or dimensions.');
        continue;
      }
    } else if (/^[-*+]\s/.test(trimmed)) {
      const body = trimmed.slice(1).trimStart();
      const separator = body.search(/\s[—–-]\s/);
      if (separator < 0) {
        if (/\.html\b|\//i.test(body) || dimensions(body)) return fail('A listed mockup has an invalid path, title, or dimensions.');
        continue;
      }
      file = body.slice(0, separator).trim();
      title = body.slice(separator + 3).trim();
      size = dimensions(title);
      const paren = title.lastIndexOf('(');
      if (paren >= 0 && /^\(`?\d{3,4}\s*(?:×|x|by)\s*\d{3,4}`?\)\s*$/i.test(title.slice(paren))) title = title.slice(0, paren).trim();
    } else continue;
    file = file.replace(/`/g, '');
    if (!/\.html\b|\//i.test(file) && !shared) {
      if (size || dimensions(line)) return fail('A listed mockup has an invalid path, title, or dimensions.');
      continue;
    }
    const files = expand(file);
    if (!files) return fail('The mockup list has an invalid or oversized expansion.');
    for (const item of files) {
      const path = canonical(item);
      if (!path && item.includes('/') && !item.includes('..') && !item.startsWith(`docs/plans/${slug}/graphs/`) && !item.startsWith(`docs/plans/${slug}/artifacts/`) && !/^(?:graphs|artifacts)\//.test(item)) continue;
      const variant = item.match(/-(phone|desktop)(?:\.html)?$/i);
      const d = size || (variant && variantSizes[variant[1].toLowerCase()]);
      if (!path || !title || !d) return fail('A listed mockup has an invalid path, title, or dimensions.');
      entries.push({path, title, width:d[0], height:d[1]});
      if (entries.length > 50) return fail('The mockup set exceeds 50 entries.');
    }
  }
  if (!entries.length) return fail('The agreed mockup list is missing or incomplete.');
  if (new Set(entries.map(e => e.path)).size !== entries.length) return fail('The agreed mockup list contains duplicate paths.');
  {
    // Only names in agreement lines are evidence; the list supplies order and metadata.
    const named = [];
    for (const line of decisionLines) {
      const tokens = line.match(/(?:docs\/plans\/[A-Za-z0-9_-]+\/|(?:graphs|artifacts)\/)[A-Za-z0-9_.,{}\/-]+|mockup-[A-Za-z0-9_.,{}-]+/g) || [];
      for (const raw of tokens) {
        let end = raw.length;
        while (end && (raw[end - 1] === '.' || raw[end - 1] === ',')) end--;
        const token = raw.slice(0, end);
        const expanded = expand(token);
        if (!expanded) return fail('The agreement has an invalid or oversized expansion.');
        for (const value of expanded) {
          if (!value.includes('/') && !value.endsWith('.html') && /\b(?:each|both)\b/i.test(line) && /\bphone\b/i.test(line) && /\bdesktop\b/i.test(line)) {
            named.push(value + '-phone', value + '-desktop');
          } else named.push(value);
        }
      }
    }
    if (!named.length && !agreedHere) return { none: true };
    const matches = new Set();
    for (const name of named) {
      const exact = canonical(name);
      const basename = name.split('/').pop().replace(/\.html$/, '');
      const found = entries.filter(e => exact ? e.path === exact : !name.includes('/') && e.path.split('/').pop().replace(/\.html$/, '') === basename);
      if (found.length !== 1) return fail('The agreement names a mockup outside the listed set.');
      matches.add(found[0].path);
    }
    if (!agreedHere && matches.size !== entries.length) return fail('The agreement does not identify the complete mockup list.');
  }
  return {set: entries};
}
module.exports = {parseAgreed, normalizeSet};
