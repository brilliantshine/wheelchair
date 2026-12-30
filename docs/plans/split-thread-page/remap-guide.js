// Used once for this split; guide references now point to the thread modules.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const repo = path.resolve(__dirname, '../../..');
const index = process.argv.indexOf('--base');
const base = index < 0 ? null : process.argv[index + 1];
if (!base) throw new Error('Pass --base <commit>');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'remap-guide-'));
const mapFile = path.join(temp, 'lines.json');
execFileSync(process.execPath, [path.join(__dirname, 'split.js'), '--base', base, '--out', temp, '--line-map', mapFile], { cwd: repo, stdio: 'inherit' });
const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
const files = execFileSync('git', ['ls-tree', '-r', '--name-only', base, 'docs/guide'], { cwd: repo, encoding: 'utf8' }).trim().split('\n');
const pattern = /`viewer\/pages\/thread\.js:(\d+)(?:-(\d+))?`/g;
for (const file of files) {
  const original = execFileSync('git', ['show', `${base}:${file}`], { cwd: repo, encoding: 'utf8' });
  const current = fs.readFileSync(path.join(repo, file), 'utf8');
  let mapped = original;
  const changes = [];
  for (const match of original.matchAll(pattern)) {
    const start = Number(match[1]), end = Number(match[2] || match[1]);
    const groups = new Map();
    for (let n = start; n <= end; n++) {
      if (!map[n]) throw new Error(`${file}: ${match[0]} has no line ${n}`);
      for (const place of map[n]) {
        if (!groups.has(place.file)) groups.set(place.file, []);
        groups.get(place.file).push(place.line);
      }
    }
    if (!groups.size) throw new Error(`${file}: cannot place ${match[0]}`);
    const replacement = [...groups].flatMap(([name, lines]) => {
      const source = fs.readFileSync(path.join(temp, name), 'utf8').split('\n');
      const sorted = [...new Set(lines)].sort((a, b) => a - b);
      const runs = [];
      for (const line of sorted) {
        const last = runs[runs.length - 1];
        if (last && source.slice(last[1], line - 1).every(text => !text.trim())) last[1] = line;
        else runs.push([line, line]);
      }
      return runs.map(([lo, hi]) => `\`${name}:${lo}${hi === lo ? '' : `-${hi}`}\``);
    }).join(', ');
    changes.push([match[0], replacement]);
  }
  for (const [old, replacement] of changes) mapped = mapped.replace(old, replacement);
  // The popup loader gained seven lines in nav.js in this split.
  mapped = mapped.replaceAll('nav.js:373-384', 'nav.js:379-391')
    .replaceAll('nav.js:341-358', 'nav.js:341-364')
    .replaceAll('nav.js:350-368', 'nav.js:356-374');
  // Merge the mapped base into the current guide, retaining unrelated edits.
  const currentFile = path.join(temp, 'current');
  const baseFile = path.join(temp, 'base');
  const mappedFile = path.join(temp, 'mapped');
  fs.writeFileSync(currentFile, current);
  fs.writeFileSync(baseFile, original);
  fs.writeFileSync(mappedFile, mapped);
  let updated;
  try {
    updated = execFileSync('git', ['merge-file', '-p', currentFile, baseFile, mappedFile], { encoding: 'utf8' });
  } catch (error) {
    throw new Error(`${file}: guide edits conflict with mapped references: ${error.message}`);
  }
  if (updated !== current) fs.writeFileSync(path.join(repo, file), updated);
}
