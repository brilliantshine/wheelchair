'use strict';

// V8 execution-coverage helpers for sound executed-region test caching.
//
// Given NODE_V8_COVERAGE JSON files produced by a passing test run, extracts the exact
// interior byte/char ranges of dead (count === 0 across every process) `{ ... }` function
// and block bodies. On subsequent runs, if a JS dependency's content hash changed,
// `matchesExecutedSkeleton()` proves in O(|file|) time whether every executed byte
// (top-level code, imports, exports, signatures, and every executed function/block) is
// byte-for-byte identical and every edit stays strictly inside balanced dead `{ ... }`
// bodies with valid JS syntax.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { fileURLToPath } = require('node:url');

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete',
  'new', 'else', 'do', 'yield', 'await', 'export', 'default',
]);

function isIdentStart(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$';
}

function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

// Scan forward from a JS template literal starting right after the opening `` ` `` or a `}`
// closing a `${...}` interpolation. Returns the index right after the closing `` ` ``,
// or `{ interp: idx }` when a `${` interpolation begins (idx is right after `{`), or -1 on error.
function scanTemplateChunk(src, startIdx) {
  let i = startIdx;
  const len = src.length;
  while (i < len) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '`') return i + 1;
    if (ch === '$' && src[i + 1] === '{') return { interp: i + 2 };
    i++;
  }
  return -1;
}

// Scan forward past a single- or double-quoted JS string starting at the opening quote.
// Returns the index right after the closing quote, or -1 if unterminated.
function scanQuotedString(src, quoteIdx) {
  const quote = src[quoteIdx];
  let i = quoteIdx + 1;
  const len = src.length;
  while (i < len) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    if (ch === '\n' || ch === '\r') return -1;
    i++;
  }
  return -1;
}

// Scan forward past a JS regex literal starting at the opening `/`.
// Returns the index right after the closing `/` (and any trailing flags), or -1 if invalid.
function scanRegexLiteral(src, slashIdx) {
  let i = slashIdx + 1;
  const len = src.length;
  let inClass = false;
  while (i < len) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '\n' || ch === '\r') return -1;
    if (inClass) {
      if (ch === ']') inClass = false;
      i++;
      continue;
    }
    if (ch === '[') {
      inClass = true;
      i++;
      continue;
    }
    if (ch === '/') {
      i++;
      while (i < len && isIdentPart(src[i])) i++;
      return i;
    }
    i++;
  }
  return -1;
}

// Find the index of the `}` matching the `{` at `openIdx`, respecting JS comments, strings,
// nested template literals (`...${...}...`), and regex literals.
// Returns -1 if unbalanced or syntactically ambiguous/unterminated.
function findMatchingBrace(src, openIdx) {
  if (openIdx < 0 || openIdx >= src.length || src[openIdx] !== '{') return -1;
  const stack = ['brace'];
  let i = openIdx + 1;
  const len = src.length;
  let prevToken = 'op'; // 'op' | 'val' | 'rbrace'

  while (i < len) {
    const ch = src[i];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v') {
      i++;
      continue;
    }

    // Comments or regex or division
    if (ch === '/') {
      const next = src[i + 1];
      if (next === '/') {
        const nl = src.indexOf('\n', i + 2);
        i = nl === -1 ? len : nl + 1;
        continue;
      }
      if (next === '*') {
        const end = src.indexOf('*/', i + 2);
        if (end === -1) return -1;
        i = end + 2;
        continue;
      }
      if (prevToken === 'op') {
        const end = scanRegexLiteral(src, i);
        if (end === -1) return -1;
        i = end;
        prevToken = 'val';
        continue;
      }
      if (prevToken === 'rbrace') {
        // After a closing `}` (e.g. end of an `if (...) {}` block), `/re/` can start a regex
        // statement; if a regex closes cleanly on this line without looking like division,
        // scan it as regex, otherwise treat `/` as division.
        const end = scanRegexLiteral(src, i);
        if (end !== -1) {
          // Conservative: if we see a valid regex literal right after `}`, prefer ambiguity
          // check — only treat as regex if followed by `.`, `;`, `)`, `,`, `\n`, or EOF.
          const after = src[end];
          if (after === '.' || after === ';' || after === ')' || after === ',' || after === '\n' || after === '\r' || after === undefined) {
            i = end;
            prevToken = 'val';
            continue;
          }
        }
      }
      // Division or `/=`
      i += (next === '=' ? 2 : 1);
      prevToken = 'op';
      continue;
    }

    // Strings
    if (ch === '\'' || ch === '"') {
      const end = scanQuotedString(src, i);
      if (end === -1) return -1;
      i = end;
      prevToken = 'val';
      continue;
    }

    // Template literals
    if (ch === '`') {
      const res = scanTemplateChunk(src, i + 1);
      if (res === -1) return -1;
      if (typeof res === 'number') {
        i = res;
        prevToken = 'val';
      } else {
        stack.push('tmpl');
        i = res.interp;
        prevToken = 'op';
      }
      continue;
    }

    // Braces
    if (ch === '{') {
      stack.push('brace');
      i++;
      prevToken = 'op';
      continue;
    }
    if (ch === '}') {
      if (!stack.length) return -1;
      const top = stack.pop();
      if (top === 'tmpl') {
        const res = scanTemplateChunk(src, i + 1);
        if (res === -1) return -1;
        if (typeof res === 'number') {
          i = res;
          prevToken = 'val';
        } else {
          stack.push('tmpl');
          i = res.interp;
          prevToken = 'op';
        }
        continue;
      }
      if (stack.length === 0) return i;
      i++;
      prevToken = 'rbrace';
      continue;
    }

    // Identifiers and keywords
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < len && isIdentPart(src[j])) j++;
      const word = src.slice(i, j);
      prevToken = REGEX_PRECEDING_KEYWORDS.has(word) ? 'op' : 'val';
      i = j;
      continue;
    }

    // Numbers
    if (ch >= '0' && ch <= '9') {
      let j = i + 1;
      while (j < len && (isIdentPart(src[j]) || src[j] === '.')) j++;
      prevToken = 'val';
      i = j;
      continue;
    }

    // Closing parens/brackets end a value; everything else is an operator/delimiter
    if (ch === ')' || ch === ']') {
      prevToken = 'val';
      i++;
      continue;
    }

    // `++` / `--` keep previous value/op context conservatively; other punctuation is 'op'
    if ((ch === '+' && src[i + 1] === '+') || (ch === '-' && src[i + 1] === '-')) {
      i += 2;
      continue;
    }

    prevToken = 'op';
    i++;
  }

  return -1;
}

// Find the opening `{` of a JS function body spanning [fnStart, fnEnd), skipping parameter
// defaults / destructuring `{}` inside `(...)` or computed method keys `[...]`.
// Returns -1 for expression-body arrow functions or any non-standard shape.
function findFunctionOpenBrace(src, fnStart, fnEnd) {
  if (fnStart < 0 || fnEnd <= fnStart + 1 || fnEnd > src.length) return -1;
  if (src[fnEnd - 1] !== '}') return -1;

  let i = fnStart;
  let parenDepth = 0;
  let bracketDepth = 0;
  let prevToken = 'op';

  while (i < fnEnd - 1) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v') {
      i++;
      continue;
    }
    if (ch === '/') {
      const next = src[i + 1];
      if (next === '/') {
        const nl = src.indexOf('\n', i + 2);
        i = nl === -1 ? fnEnd : nl + 1;
        continue;
      }
      if (next === '*') {
        const end = src.indexOf('*/', i + 2);
        if (end === -1 || end >= fnEnd) return -1;
        i = end + 2;
        continue;
      }
      if (prevToken === 'op') {
        const end = scanRegexLiteral(src, i);
        if (end === -1 || end >= fnEnd) return -1;
        i = end;
        prevToken = 'val';
        continue;
      }
      i++;
      prevToken = 'op';
      continue;
    }
    if (ch === '\'' || ch === '"') {
      const end = scanQuotedString(src, i);
      if (end === -1 || end >= fnEnd) return -1;
      i = end;
      prevToken = 'val';
      continue;
    }
    if (ch === '`') {
      // Skip entire template literal (including nested ${...}) via matching brace helper.
      const res = scanTemplateChunk(src, i + 1);
      if (res === -1) return -1;
      if (typeof res === 'number') {
        i = res;
        prevToken = 'val';
      } else {
        // Rare: template interpolation inside a default parameter; bail conservatively.
        return -1;
      }
      continue;
    }
    if (ch === '(') { parenDepth++; i++; prevToken = 'op'; continue; }
    if (ch === ')') { parenDepth--; if (parenDepth < 0) return -1; i++; prevToken = 'val'; continue; }
    if (ch === '[') { bracketDepth++; i++; prevToken = 'op'; continue; }
    if (ch === ']') { bracketDepth--; if (bracketDepth < 0) return -1; i++; prevToken = 'val'; continue; }

    if (ch === '{') {
      if (parenDepth === 0 && bracketDepth === 0) {
        return findMatchingBrace(src, i) === fnEnd - 1 ? i : -1;
      }
      // Destructuring / default-value object inside `(...)` or `[...]`: jump past it.
      const close = findMatchingBrace(src, i);
      if (close === -1 || close >= fnEnd) return -1;
      i = close + 1;
      prevToken = 'val';
      continue;
    }

    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < fnEnd && isIdentPart(src[j])) j++;
      const word = src.slice(i, j);
      prevToken = REGEX_PRECEDING_KEYWORDS.has(word) ? 'op' : 'val';
      i = j;
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      let j = i + 1;
      while (j < fnEnd && (isIdentPart(src[j]) || src[j] === '.')) j++;
      prevToken = 'val';
      i = j;
      continue;
    }
    prevToken = 'op';
    i++;
  }
  return -1;
}

// Compute disjoint sorted executed intervals [start, end) for one V8 ScriptCoverage entry.
// Every offset whose innermost covering V8 range has count > 0 is included.
function computeExecutedIntervals(functions, srcLen) {
  const bySpan = new Map();
  for (const fn of functions || []) {
    for (const r of fn.ranges || []) {
      const start = Math.max(0, Math.min(srcLen, r.startOffset));
      const end = Math.max(0, Math.min(srcLen, r.endOffset));
      if (end <= start) continue;
      const key = `${start}:${end}`;
      const prev = bySpan.get(key);
      if (!prev || r.count > prev.count) {
        bySpan.set(key, { start, end, count: r.count });
      }
    }
  }
  const ranges = [...bySpan.values()];
  if (!ranges.length) return [];

  // Sort outer-first: start asc, end desc.
  ranges.sort((a, b) => (a.start - b.start) || (b.end - a.end));

  const exec = [];
  const stack = [];
  let pos = 0;

  const emit = (a, b, count) => {
    if (count > 0 && b > a) exec.push([a, b]);
  };

  for (const r of ranges) {
    while (stack.length && stack[stack.length - 1].end <= r.start) {
      const top = stack.pop();
      if (top.end > pos) {
        emit(pos, top.end, top.count);
        pos = top.end;
      }
    }
    if (stack.length && r.start > pos) {
      emit(pos, r.start, stack[stack.length - 1].count);
      pos = r.start;
    }
    if (r.start > pos) pos = r.start;
    // Guard against non-strict nesting from unusual V8 spans: conservatively mark executed.
    if (stack.length && r.end > stack[stack.length - 1].end) {
      if (r.count > 0) emit(r.start, r.end, r.count);
      continue;
    }
    stack.push(r);
  }
  while (stack.length) {
    const top = stack.pop();
    if (top.end > pos) {
      emit(pos, top.end, top.count);
      pos = top.end;
    }
  }

  return mergeIntervals(exec);
}

function mergeIntervals(intervals) {
  if (!intervals.length) return [];
  const sorted = [...intervals].sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  const merged = [sorted[0].slice()];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = merged[merged.length - 1];
    if (cur[0] <= last[1]) {
      if (cur[1] > last[1]) last[1] = cur[1];
    } else {
      merged.push(cur.slice());
    }
  }
  return merged;
}

// Binary search: does [s, e) overlap any interval in sorted disjoint `intervals`?
function overlapsAny(intervals, s, e) {
  let lo = 0;
  let hi = intervals.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const iv = intervals[mid];
    if (iv[1] <= s) lo = mid + 1;
    else if (iv[0] >= e) hi = mid - 1;
    else return true;
  }
  return false;
}

// Given a file's source and all V8 ScriptCoverage function arrays recorded across every
// process during a passing test run, return sorted disjoint outermost dead `{ ... }` body
// interiors: `[bodyStart, bodyEnd]` for dead functions, or `[bodyStart, bodyEnd, 1]` for
// dead non-function `{ ... }` statement blocks (which require a `var`-hoisting guard).
function extractDeadRanges(src, scriptFunctionLists) {
  const srcLen = src.length;
  if (!srcLen || !scriptFunctionLists || !scriptFunctionLists.length) return [];

  const allExecRaw = [];
  const deadFnCandidates = new Map();
  const deadBlockCandidates = new Map();

  for (const functions of scriptFunctionLists) {
    const exec = computeExecutedIntervals(functions, srcLen);
    for (const iv of exec) allExecRaw.push(iv);

    for (const fn of functions || []) {
      const r0 = fn.ranges && fn.ranges[0];
      if (!r0) continue;
      // Never mask top-level script wrapper.
      if (r0.startOffset === 0 && r0.endOffset === srcLen) continue;

      if (r0.count === 0) {
        const key = `${r0.startOffset}:${r0.endOffset}`;
        if (!deadFnCandidates.has(key)) deadFnCandidates.set(key, [r0.startOffset, r0.endOffset]);
      } else {
        for (let i = 1; i < fn.ranges.length; i++) {
          const r = fn.ranges[i];
          if (r.count !== 0) continue;
          const key = `${r.startOffset}:${r.endOffset}`;
          if (!deadBlockCandidates.has(key)) deadBlockCandidates.set(key, [r.startOffset, r.endOffset]);
        }
      }
    }
  }

  const allExec = mergeIntervals(allExecRaw);
  const verified = [];

  for (const [fnStart, fnEnd] of deadFnCandidates.values()) {
    const openBrace = findFunctionOpenBrace(src, fnStart, fnEnd);
    if (openBrace === -1) continue;
    const s = openBrace + 1;
    const e = fnEnd - 1;
    if (e <= s) continue;
    if (overlapsAny(allExec, s, e)) continue;
    verified.push([s, e, 0]);
  }

  for (const [bStart, bEnd] of deadBlockCandidates.values()) {
    let sIdx = Math.max(0, bStart);
    let eIdx = Math.min(srcLen, bEnd) - 1;
    while (sIdx < eIdx && /\s/.test(src[sIdx])) sIdx++;
    while (eIdx > sIdx && /\s/.test(src[eIdx])) eIdx--;
    if (src[sIdx] !== '{' || src[eIdx] !== '}') continue;
    if (findMatchingBrace(src, sIdx) !== eIdx) continue;
    const s = sIdx + 1;
    const e = eIdx;
    if (e <= s) continue;
    if (overlapsAny(allExec, s, e)) continue;
    verified.push([s, e, 1]);
  }

  if (!verified.length) return [];

  // Keep only outermost non-overlapping dead bodies (prefer function ranges over block ranges on tie).
  verified.sort((a, b) => (a[0] - b[0]) || (b[1] - a[1]) || (a[2] - b[2]));
  const result = [];
  let maxEnd = -1;
  for (const item of verified) {
    if (item[0] < maxEnd) continue;
    result.push(item[2] ? [item[0], item[1], 1] : [item[0], item[1]]);
    maxEnd = item[1];
  }
  return result;
}

// Parse all NODE_V8_COVERAGE JSON files in `covDir` for repo-internal JS files.
// Returns `{ coveredPids: Set<number>, byFile: Map<relPath, Array<functions>> }`.
function readCoverageDir(covDir, repoRoot) {
  const coveredPids = new Set();
  const byFile = new Map();
  let entries;
  try {
    entries = fs.readdirSync(covDir);
  } catch {
    return { coveredPids, byFile };
  }

  let rootReal;
  try { rootReal = fs.realpathSync(repoRoot).replace(/\/+$/, ''); }
  catch { rootReal = path.resolve(repoRoot).replace(/\/+$/, ''); }
  const rootPrefix = rootReal + path.sep;

  for (const name of entries) {
    if (!name.endsWith('.json')) continue;
    const m = /^coverage-(\d+)-/.exec(name);
    if (m) coveredPids.add(Number(m[1]));

    let data;
    try {
      data = JSON.parse(fs.readFileSync(path.join(covDir, name), 'utf8'));
    } catch {
      continue;
    }

    for (const script of data.result || []) {
      if (!script.url || !script.url.startsWith('file://')) continue;
      let abs;
      try { abs = fileURLToPath(script.url); } catch { continue; }
      if (!abs.startsWith(rootPrefix)) continue;
      const rel = path.relative(rootReal, abs).split(path.sep).join('/');
      if (!rel || rel.startsWith('node_modules/') || rel.startsWith('viewer/node_modules/')) continue;
      if (!/\.(?:js|cjs)$/.test(rel)) continue;
      let list = byFile.get(rel);
      if (!list) { list = []; byFile.set(rel, list); }
      list.push(script.functions || []);
    }
  }

  return { coveredPids, byFile };
}

// Verify CJS JavaScript syntax cleanly via vm.Script (strips optional shebang line).
function isValidCjsSyntax(src, filename, syntaxCache) {
  if (syntaxCache && syntaxCache.has(filename)) return syntaxCache.get(filename);
  const code = src.startsWith('#!') ? '//' + src.slice(2) : src;
  let ok = false;
  try {
    new vm.Script(`(function(exports, require, module, __filename, __dirname) {\n${code}\n});`, {
      filename,
    });
    ok = true;
  } catch {
    ok = false;
  }
  if (syntaxCache) syntaxCache.set(filename, ok);
  return ok;
}

// Prove whether `newSrc` keeps EVERY executed segment of `oldSrc` byte-for-byte identical
// and confines all edits strictly inside balanced dead `{ ... }` bodies (`deadRanges`),
// with valid JS syntax and no `var` hoisting from dead statement blocks.
function matchesExecutedSkeleton(oldSrc, newSrc, deadRanges, filename, syntaxCache) {
  if (!deadRanges || !deadRanges.length) return oldSrc === newSrc;
  if (oldSrc === newSrc) return true;

  const firstStart = deadRanges[0][0];
  if (firstStart > newSrc.length) return false;
  if (oldSrc.slice(0, firstStart) !== newSrc.slice(0, firstStart)) return false;

  let pos = firstStart;
  for (let i = 0; i < deadRanges.length; i++) {
    const [oldStart, oldEnd, isBlock] = deadRanges[i];
    if (pos <= 0 || newSrc[pos - 1] !== '{') return false;
    const closeIdx = findMatchingBrace(newSrc, pos - 1);
    if (closeIdx === -1) return false;

    // For dead non-function statement blocks, disallow `var` declarations that could hoist.
    if (isBlock && /\bvar\b/.test(newSrc.slice(pos, closeIdx))) return false;

    const nextStart = i + 1 < deadRanges.length ? deadRanges[i + 1][0] : oldSrc.length;
    const segLen = nextStart - oldEnd;
    if (closeIdx + segLen > newSrc.length) return false;
    if (oldSrc.slice(oldEnd, nextStart) !== newSrc.slice(closeIdx, closeIdx + segLen)) return false;

    pos = closeIdx + segLen;
  }

  if (pos !== newSrc.length) return false;
  return isValidCjsSyntax(newSrc, filename || 'module.js', syntaxCache);
}

module.exports = {
  findMatchingBrace,
  findFunctionOpenBrace,
  computeExecutedIntervals,
  extractDeadRanges,
  readCoverageDir,
  isValidCjsSyntax,
  matchesExecutedSkeleton,
};
