'use strict';
// Remap citations from the pre-split guide using unique surrounding source lines.
const fs = require('fs');
const { execFileSync } = require('child_process');
const base = '6f25a05755ea52d8dfaad79ad7d024495d552aef';
const show = file => execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8' });
const original = show('machine/service.js').split('\n');
const files = ['machine/service.js', ...fs.readdirSync('machine/lib/service').filter(f => f.endsWith('.js')).map(f => `machine/lib/service/${f}`)];
const targets = files.map(file => ({ file, lines: fs.readFileSync(file, 'utf8').split('\n') }));
function normalize(s) { return s.replaceAll("require('./lib/", "require('../"); }
function locate(line, last) {
  for (let radius = 0; radius <= 30; radius++) {
    const start = Math.max(0, line - 1 - radius), end = Math.min(original.length, last + radius);
    const context = original.slice(start, end);
    const matches = [];
    for (const target of targets) for (let i = 0; i <= target.lines.length - context.length; i++) {
      if (context.every((s, n) => normalize(target.lines[i + n]) === normalize(s))) matches.push({ file: target.file, line: i + line - start });
    }
    if (matches.length === 1) return matches[0];
    if (!matches.length) throw new Error(`No match for base line ${line} with radius ${radius}`);
  }
  throw new Error(`Ambiguous base line ${line}`);
}
for (const name of ['recipes', 'handoffs', 'threads', 'pull-requests', 'machines', 'projects-and-tools']) {
  const page = `docs/guide/${name}.md`;
  const updated = show(page).replace(/machine\/service\.js:(\d+)(?:-(\d+))?/g, (_, a, b) => {
    const first = locate(Number(a), Number(b || a)), last = { line: first.line + Number(b || a) - Number(a) };
    console.log(`${page}: machine/service.js:${a}${b ? `-${b}` : ''} -> ${first.file}:${first.line}${b ? `-${last.line}` : ''}`);
    // Base line 603 only opens the constructor; cite the root selection.
    if (name === 'machines' && a === '603') return 'machine/service.js:98-102';
    return `${first.file}:${first.line}${b ? `-${last.line}` : ''}`;
  });
  fs.writeFileSync(page, updated);
}
