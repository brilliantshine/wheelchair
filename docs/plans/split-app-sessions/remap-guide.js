'use strict';
// One-time remap from the base guide; resolve source text against the split.
const fs = require('fs');
const { execFileSync } = require('child_process');
const base = '420b4c51699f62dc876ee6b658d4446a2c0179b9';
const show = file => execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8' });
const original = show('viewer/app/sessions.js').split('\n');
const files = ['viewer/app/sessions.js', ...fs.readdirSync('viewer/app/sessions').filter(f => f.endsWith('.js')).map(f => `viewer/app/sessions/${f}`)];
const targets = files.map(file => ({ file, lines: fs.readFileSync(file, 'utf8').split('\n') }));
const normalize = s => s.trim().replace(/require\(['"](?:\.\.\/|\.\/)+/g, "require('");
function locate(first, last) {
  const text = original.slice(first - 1, last).map(normalize);
  for (let radius = 0; radius <= 30; radius++) {
    const start = Math.max(0, first - 1 - radius), end = Math.min(original.length, last + radius);
    const context = original.slice(start, end).map(normalize);
    const matches = [];
    for (const target of targets) for (let i = 0; i <= target.lines.length - context.length; i++) {
      if (context.every((s, n) => target.lines[i + n] !== undefined && normalize(target.lines[i + n]) === s)) matches.push({ file: target.file, line: i + first - start });
    }
    if (matches.length === 1) return matches[0];
    if (!matches.length) throw new Error(`No match for ${first}-${last}, radius ${radius}: ${text[0]}`);
  }
  throw new Error(`Ambiguous ${first}-${last}`);
}
for (const name of ['projects-and-tools', 'agents-and-models', 'threads', 'assistant-and-project-lead', 'asides-diagrams-mockups']) {
  const page = `docs/guide/${name}.md`;
  const updated = show(page).replace(/viewer\/app\/sessions\.js:(\d+)(?:-(\d+))?/g, (_, a, b) => {
    const first = locate(Number(a), Number(b || a));
    const result = `${first.file}:${first.line}${b ? `-${first.line + Number(b) - Number(a)}` : ''}`;
    console.log(`${page}: ${a}${b ? `-${b}` : ''} -> ${result}`);
    return result;
  });
  fs.writeFileSync(page, updated);
}
