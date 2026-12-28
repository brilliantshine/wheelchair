'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { kindOf } = require('./code-scope');
const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
function resolveBase({ root, base, env = process.env }) {
  const resolve = ref => {
    const r = spawnSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return r.status === 0 ? r.stdout.trim() : null;
  };
  if (base) {
    const id = resolve(base);
    if (!id) throw new Error(`invalid base: ${base}`);
    return id;
  }
  if (env.GITHUB_ACTIONS === 'true') return resolve('HEAD^1');
  const ref = resolve('origin/main') ? 'origin/main' : resolve('main') ? 'main' : null;
  if (!ref) return null;
  const r = spawnSync('git', ['merge-base', 'HEAD', ref], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return r.status === 0 ? r.stdout.trim() : null;
}
function readAtBase(root, base, file) {
  if (!base || !file) return null;
  const entries = git(root, ['ls-tree', '-z', '--full-tree', base, '--', `:(literal)${file}`]);
  if (!entries) return null;
  return git(root, ['show', `${base}:${file}`]);
}
function context(root, base) {
  const changes = new Map();
  if (base) {
    const fields = git(root, ['diff', '--name-status', '-z', '-M', base, '--']).split('\0');
    for (let i = 0; i < fields.length && fields[i];) {
      const status = fields[i++], old = fields[i++];
      const renamed = status[0] === 'R';
      const now = renamed ? fields[i++] : old;
      changes.set(now, { old: status[0] === 'A' ? null : old, deleted: status[0] === 'D' });
    }
  }
  const readBase = file => readAtBase(root, base, file);
  const failures = [];
  const readApprovals = (text, label) => {
    const empty = { files: {}, functions: {} };
    if (text === null) return empty;
    try {
      const data = JSON.parse(text);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('expected an object');
      for (const type of ['files', 'functions']) {
        if (!data[type] || typeof data[type] !== 'object' || Array.isArray(data[type])) throw new Error(`${type} must be an object`);
        for (const [key, item] of Object.entries(data[type])) {
          if (!item || !Number.isInteger(item.lines) || item.lines <= 0) throw new Error(`${type}.${key}.lines must be a positive integer`);
          if (typeof item.reason !== 'string') throw new Error(`${type}.${key}.reason must be a string`);
        }
      }
      return data;
    } catch (error) {
      if (!(error instanceof SyntaxError) && error.constructor !== Error) throw error;
      failures.push({ file: 'test-support/size-approvals.json', line: 1, message: `invalid approvals${label}: ${error.message}` });
      return empty;
    }
  };
  const current = readApprovals(fs.existsSync(path.join(root, 'test-support/size-approvals.json')) ? fs.readFileSync(path.join(root, 'test-support/size-approvals.json'), 'utf8') : null, '');
  const previous = readApprovals(readBase('test-support/size-approvals.json'), ` at base ${base}`);
  return { changes, readBase, current, previous, base, failures };
}
const lines = text => text ? (text.match(/\n/g) || []).length + (text.endsWith('\n') ? 0 : 1) : 0;
function approval(ctx, type, key) {
  if (!ctx.base) return null;
  const item = (ctx.current[type] || {})[key], prior = (ctx.previous[type] || {})[key];
  return item && typeof item.reason === 'string' && item.reason.trim() && item.reason !== prior?.reason ? item : null;
}
function emitApprovals(ctx, type, result) {
  for (const key of Object.keys(ctx.current[type] || {})) {
    const item = approval(ctx, type, key);
    if (item) result.warnings.push({ file: type === 'files' ? key : key.split('::')[0], line: 1, message: `approved ${key} up to ${item.lines} lines: ${item.reason}` });
  }
}
function checkFiles({ root, files, base }) {
  const ctx = context(root, base);
  const result = { failures: [...ctx.failures], warnings: [] };
  let count = 0;
  if (!base) result.skipped = 'no base could be resolved';
  for (const entry of files) {
    const file = entry.path, text = fs.readFileSync(path.join(root, file), 'utf8'), size = lines(text);
    if (size <= 500) continue;
    count++;
    const change = ctx.changes.get(file), old = base && change ? ctx.readBase(change.old) : null;
    const oldSize = old === null ? 0 : lines(old);
    if (base && change && size > oldSize) result.warnings.push({ file, line: 1, message: `file has ${size} lines (${old === null ? 'new file' : `previously ${oldSize}`}; aim for 500)` });
    const allow = approval(ctx, 'files', file);
    if (base && change && size > 1000 && size > oldSize && !(allow && size <= allow.lines)) result.failures.push({ file, line: 1, message: `file ${file} has ${size} lines; it may have at most ${Math.max(1000, oldSize, allow?.lines || 0)}; put new code in another file, or move code out first` });
  }
  if (count) result.warnings.unshift({ file: null, line: null, message: `${count} files exceed 500 lines` });
  emitApprovals(ctx, 'files', result);
  return result;
}
function isParseError(error) { return error instanceof SyntaxError && typeof error.lineNumber === 'number'; }
function parseFunctions(text, espree) {
  let ast;
  const options = { ecmaVersion: 'latest', loc: true, range: true, ecmaFeatures: { globalReturn: true }, allowHashBang: true };
  try { ast = espree.parse(text, { ...options, sourceType: 'script' }); }
  catch (scriptError) {
    if (!isParseError(scriptError)) throw scriptError;
    try { ast = espree.parse(text, { ...options, sourceType: 'module' }); }
    catch (moduleError) {
      if (!isParseError(moduleError)) throw moduleError;
      throw (scriptError.index >= moduleError.index ? scriptError : moduleError);
    }
  }
  const functions = [];
  function walk(node, parent, enclosing) {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
    const isFunction = /^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type);
    let current = enclosing;
    if (isFunction) {
      let ownName = node.id?.name;
      if (!ownName && parent?.type === 'VariableDeclarator') ownName = parent.id.name;
      if (!ownName && ['Property', 'MethodDefinition', 'PropertyDefinition'].includes(parent?.type)) ownName = parent.key.name ?? parent.key.value;
      if (!ownName && parent?.type === 'AssignmentExpression') ownName = parent.left.name ?? parent.left.property?.name;
      let passed = null;
      if (!ownName && ['CallExpression', 'NewExpression'].includes(parent?.type)) passed = parent.callee.name ?? parent.callee.property?.name;
      current = { name: String(ownName || passed || 'anonymous'), movable: ownName ? String(ownName) : null, start: node.loc.start.line, end: node.loc.end.line, children: [] };
      if (enclosing) enclosing.children.push(current);
      functions.push(current);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) for (const child of value) walk(child, node, current);
      else walk(value, node, current);
    }
  }
  walk(ast, null, null);
  for (const fn of functions) {
    const covered = new Set();
    for (const child of fn.children) if (child.end > child.start) for (let line = child.start; line <= child.end; line++) covered.add(line);
    fn.size = fn.end - fn.start + 1 - covered.size;
  }
  return functions;
}
function matchSame(now, old) {
  const names = new Set(now.map(f => f.name));
  for (const name of names) {
    const n = now.filter(f => f.name === name).sort((a, b) => b.size - a.size);
    const o = old.filter(f => f.name === name).sort((a, b) => b.size - a.size);
    n.forEach((fn, i) => { fn.baseline = o[i]?.size || 0; });
    for (const fn of n.filter(f => f.size > 200)) {
      const match = o.filter(f => !f.used && f.size >= fn.size).sort((a, b) => a.size - b.size)[0];
      if (match) match.used = true;
    }
  }
}
function matchRenamed(candidates) {
  for (const { record, fn } of candidates) {
    if (fn.excused) continue;
    const old = record.old.filter(o => !o.used && o.size >= fn.size && (!o.movable || !record.now.some(n => n.name === o.name))).sort((a, b) => a.size - b.size)[0];
    if (old) {
      old.used = true;
      fn.excused = true;
    }
  }
}
function matchMoved(candidates, records) {
  for (const { record, fn } of candidates) {
    if (fn.excused || !fn.movable) continue;
    const old = records.filter(source => source !== record && source.change && !source.now.some(n => n.movable === fn.movable))
      .flatMap(source => source.old).filter(o => !o.used && o.movable === fn.movable && o.size >= fn.size)
      .sort((a, b) => a.size - b.size)[0];
    if (old) { old.used = true; fn.excused = true; }
  }
}
function oldTextLabel(record, fn) {
  return fn.baseline ? `previously ${fn.baseline}` : 'new function';
}
function checkFunctions({ root, files, base, espree }) {
  const ctx = context(root, base);
  const result = { failures: [...ctx.failures], warnings: [] };
  const records = [];
  if (!base) result.skipped = 'no base could be resolved';
  for (const { path: file, kind } of files) {
    if (kind !== 'js') continue;
    let now;
    try { now = parseFunctions(fs.readFileSync(path.join(root, file), 'utf8'), espree); }
    catch (e) {
      if (!isParseError(e)) throw e;
      result.failures.push({ file, line: e.lineNumber || 1, message: `cannot parse JavaScript: ${e.message}` });
      continue;
    }
    const change = ctx.changes.get(file);
    let oldText = base && change ? ctx.readBase(change.old) : null;
    if (oldText !== null && kindOf(change.old, () => oldText.split('\n', 1)[0]) !== 'js') oldText = null;
    let old = [];
    if (oldText !== null) {
      try { old = parseFunctions(oldText, espree); }
      catch (e) { if (!isParseError(e)) throw e; }
    }
    matchSame(now, old);
    records.push({ file, change, now, old });
  }
  // Deleted sources can supply moved functions even though they are absent from files.
  for (const [file, change] of ctx.changes) if (change.deleted && kindOf(file, () => ctx.readBase(change.old)?.split('\n', 1)[0]) === 'js') {
    const text = ctx.readBase(change.old);
    if (text === null) continue;
    try { records.push({ file, change, now: [], old: parseFunctions(text, espree) }); } catch (e) { if (!isParseError(e)) throw e; }
  }
  const candidates = [];
  for (const record of records) for (const fn of record.now) if (record.change && fn.size > 100 && fn.size > fn.baseline) candidates.push({ record, fn });
  candidates.sort((a, b) => b.fn.size - a.fn.size);
  // Exact-name moves get first choice before length-only renames.
  matchMoved(candidates, records);
  matchRenamed(candidates);
  let count = 0;
  for (const record of records) for (const fn of record.now) {
    if (fn.size <= 100) continue;
    count++;
    if (base && record.change && fn.size > fn.baseline && !fn.excused) result.warnings.push({ file: record.file, line: fn.start, message: `function ${fn.name} has ${fn.size} own lines (${oldTextLabel(record, fn)}; aim for 100)` });
    const allow = approval(ctx, 'functions', `${record.file}::${fn.name}`);
    if (base && record.change && fn.size > 200 && fn.size > fn.baseline && !fn.excused && !(allow && fn.size <= allow.lines)) result.failures.push({ file: record.file, line: fn.start, message: `function ${record.file}::${fn.name} has ${fn.size} own lines; it may have at most ${Math.max(200, fn.baseline, allow?.lines || 0)}; put new code in another function, or move code out first` });
  }
  if (count) result.warnings.unshift({ file: null, line: null, message: `${count} functions exceed 100 own lines` });
  emitApprovals(ctx, 'functions', result);
  return result;
}
module.exports = { resolveBase, readAtBase, checkFiles, checkFunctions };
