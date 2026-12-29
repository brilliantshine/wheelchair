// Used once for this split; viewer/AGENTS.md says where things live now.
'use strict';
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const espree = require(path.join(process.env.WHEELCHAIR_LINT_MODULES || path.resolve(__dirname, '../../../viewer/node_modules'), 'espree'));
const manifest = require('./manifest');
const repo = path.resolve(__dirname, '../../..');
const args = process.argv.slice(2);
const base = args[args.indexOf('--base') + 1];
if (!args.includes('--base') || !base) throw Error('Pass --base <commit>');
const source = execFileSync('git', ['show', `${base}:viewer/app/sessions.js`], { cwd: repo, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
const tree = espree.parse(source, { ecmaVersion: 'latest', range: true, loc: true, comment: true });
const items = tree.body.filter(node => node.type === 'FunctionDeclaration' || (node.type === 'VariableDeclaration' && !node.declarations.every(d => (d.init?.type === 'CallExpression' && d.init.callee.name === 'require') || (d.id.type === 'ObjectPattern' && (source.slice(d.init.range[0], d.init.range[1]) === 'balancer' || source.slice(d.init.range[0], d.init.range[1]) === 'connectors.antigravitySelection'))))).map(node => ({ node, names: node.type === 'FunctionDeclaration' ? [node.id.name] : node.declarations.map(d => d.id.name) }));
const expected = Object.entries(manifest).flatMap(([file, item]) => item.names.map(name => ({ file, name })));
for (const { names } of items) for (const name of names) if (expected.filter(item => item.name === name).length !== 1) throw Error(`Unassigned or duplicated item: ${name}`);
for (const { name } of expected) if (items.filter(item => item.names.includes(name)).length !== 1) throw Error(`Unknown item: ${name}`);
console.log(`Manifest covers ${items.length} declarations across ${Object.keys(manifest).length} files`);
const fs = require('node:fs');
const scope = require(path.join(process.env.WHEELCHAIR_LINT_MODULES || path.resolve(__dirname, '../../../viewer/node_modules'), 'eslint-scope'));
const out = args.includes('--out') ? path.resolve(args[args.indexOf('--out') + 1]) : repo;
const owners = new Map(expected.map(({ name, file }) => [name, file]));
const deps = new Map();
for (const node of tree.body.filter(n => n.type === 'VariableDeclaration')) for (const d of node.declarations) {
  if (d.init?.type !== 'CallExpression' || d.init.callee.name !== 'require') continue;
  if (d.init.arguments.length !== 1 || typeof d.init.arguments[0].value !== 'string') throw Error('Nonliteral require');
  const target = d.init.arguments[0].value;
  if (d.id.type === 'Identifier') deps.set(d.id.name, { target });
  else for (const prop of d.id.properties) deps.set(prop.value.name, { target, imported: prop.key.name });
}
for (const name of ['chooseSwitch', 'slotFor', 'reviewFamilies']) deps.set(name, { target: './balancer.js', imported: name });
for (const name of ['PHYSICAL_PROVIDER', 'PHYSICAL_CLI', 'poolForModel', 'selectionKeyForPool']) deps.set(name, { target: '../../connectors', imported: name, via: 'antigravitySelection' });
function movedPath(target) { return target.startsWith('.') ? `../${target.replace(/^\.\//, '')}` : target; }
function rewrite(text) { return text.replace(/require\((['"])(\.{1,2}\/[^'"]+)\1\)/g, (_, q, target) => `require(${q}${movedPath(target)}${q})`); }
function free(text) {
  const ast = espree.parse(text, { ecmaVersion: 'latest', range: true });
  return [...new Set(scope.analyze(ast, { ecmaVersion: 2022 }).globalScope.through.map(ref => ref.identifier.name))];
}
function slice(node) {
  const index = tree.body.indexOf(node);
  let prefix = source.slice(tree.body[index - 1].range[1], node.range[0]);
  prefix = prefix.replace(/\n\/\/ Spec "Agents start and stop sessions"[^\n]*\n/, '\n');
  return prefix + source.slice(node.range[0], node.range[1]);
}
const outputNode = tree.body.find(n => n.type === 'ExpressionStatement' && n.expression.type === 'AssignmentExpression' && source.slice(n.range[0], n.range[1]).startsWith('module.exports'));
function inspect(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'ThisExpression') throw Error(`Unsupported this at ${node.loc.start.line}`);
  if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'require'
    && (node.arguments.length !== 1 || node.arguments[0].type !== 'Literal' || typeof node.arguments[0].value !== 'string')) throw Error(`Nonliteral require at ${node.loc.start.line}`);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(inspect);
    else if (value && typeof value === 'object') inspect(value);
  }
}
inspect(tree);
const sourceScope = scope.analyze(tree, { ecmaVersion: 2022 });
for (const ref of sourceScope.globalScope.through) {
  const name = ref.identifier.name;
  if (['__dirname', '__filename', 'exports'].includes(name) || (name === 'module' && (ref.identifier.range[0] < outputNode.range[0] || ref.identifier.range[0] >= outputNode.range[1]))) throw Error(`Unsupported ${name} at ${ref.identifier.loc.start.line}`);
}
const exported = outputNode.expression.right.properties.map(p => p.key.name);
const eventNode = items.find(item => item.names.includes('event')).node;
const statements = eventNode.body.body;
const indexes = manifest.steps.map(step => statements.findIndex(node => source.slice(node.range[0], node.range[1]).startsWith(step.anchor)));
for (let i = 0; i < indexes.length; i++) if (indexes[i] < 0 || (i && indexes[i] <= indexes[i - 1])) throw Error(`Missing or out-of-order anchor: ${manifest.steps[i].anchor}`);
const manager = sourceScope;
const eventScope = manager.acquire(eventNode);
const variables = eventScope.variables.filter(variable => variable.name !== 'arguments');
const refs = manager.scopes.flatMap(s => s.references).filter(ref => variables.includes(ref.resolved));
const ranges = indexes.map((index, i) => [statements[index].range[0], i + 1 < indexes.length ? statements[indexes[i + 1]].range[0] : eventNode.body.range[1] - 1]);
const stepInfo = ranges.map(([start, end], i) => {
  const inside = refs.filter(ref => ref.identifier.range[0] >= start && ref.identifier.range[0] < end);
  const external = variables.filter(v => inside.some(ref => ref.resolved === v) && !v.defs.some(def => def.name.range[0] >= start && def.name.range[0] < end));
  const assigned = external.filter(v => inside.some(ref => ref.resolved === v && ref.isWrite()));
  const readonly = external.filter(v => !assigned.includes(v));
  const written = variables.filter(v => (v.defs.some(def => def.name.range[0] >= start && def.name.range[0] < end) || inside.some(ref => ref.resolved === v && ref.isWrite())) && refs.some(ref => ref.resolved === v && ref.isRead() && ref.identifier.range[0] >= end));
  const previousEnd = i ? statements[indexes[i] - 1].range[1] : eventNode.body.range[0] + 1;
  const lastEnd = statements[(indexes[i + 1] ?? statements.length) - 1].range[1];
  const body = source.slice(previousEnd, lastEnd);
  const names = list => list.map(v => v.name).join(', ');
  const text = `\nasync function ${manifest.steps[i].name}(ctx) {\n${readonly.length ? `  const { ${names(readonly)} } = ctx;\n` : ''}${assigned.length ? `  let { ${names(assigned)} } = ctx;\n` : ''}${body}\n${i === indexes.length - 1 ? '' : `${written.length ? `  Object.assign(ctx, { ${names(written)} });\n` : ''}  return CONTINUE;\n`}}\n`;
  return { text, reads: external.map(v => v.name), writes: written.map(v => v.name) };
});
for (let i = 0; i < stepInfo.length; i++) console.log(`${manifest.steps[i].name}: reads ${stepInfo[i].reads.join(', ')}; writes ${stepInfo[i].writes.join(', ')}`);
const params = eventScope.variables.filter(v => v.defs.some(def => def.type === 'Parameter')).map(v => v.name);
const signature = source.slice(eventNode.range[0], eventNode.body.range[0]);
const eventText = `\nconst STEPS = [${manifest.steps.map(step => step.name).join(', ')}];\n${signature}{\n  const ctx = { ${params.join(', ')} };\n  for (const step of STEPS) {\n    const result = await step(ctx);\n    if (result !== CONTINUE) return result;\n  }\n}`;
for (const step of manifest.steps) owners.set(step.name, step.file);
owners.set('CONTINUE', 'event-continue.js');
const bodies = new Map(Object.keys(manifest).map(file => [file, rewrite(items.filter(item => owners.get(item.names[0]) === file && item.node !== eventNode).map(item => slice(item.node)).join('') + (file === 'event.js' ? eventText : '') + (file === 'event-continue.js' ? "\nconst CONTINUE = Symbol('continue');" : '') + stepInfo.filter((_, i) => manifest.steps[i].file === file).map(item => item.text).join(''))]));

const imports = new Map();
const needed = new Map(Object.keys(manifest).map(file => [file, new Set()]));
for (const name of exported) needed.get(owners.get(name)).add(name);
for (const [file, body] of bodies) {
  const groups = new Map();
  for (const name of free(body)) {
    const owner = owners.get(name);
    let dep;
    if (owner && owner !== file) { dep = { target: `./${owner.replace(/\.js$/, '')}`, imported: name }; needed.get(owner).add(name); }
    else if (deps.has(name)) { dep = { ...deps.get(name), target: movedPath(deps.get(name).target) }; }
    if (!dep) continue;
    if (!groups.has(dep.target)) groups.set(dep.target, []);
    groups.get(dep.target).push({ name, imported: dep.imported, via: dep.via });
  }
  imports.set(file, groups);
}
function importLines(groups) {
  return [...groups].flatMap(([target, entries]) => {
    const lines = entries.filter(e => !e.imported).map(e => `const ${e.name} = require('${target}');`);
    const via = Object.groupBy(entries.filter(e => e.via), e => e.via);
    for (const [key, list] of Object.entries(via)) lines.push(`const { ${key}: { ${list.map(e => e.name).join(', ')} } } = require('${target}');`);
    const named = entries.filter(e => e.imported && !e.via).map(e => e.name === e.imported ? e.name : `${e.imported}: ${e.name}`);
    if (named.length) lines.push(`const { ${named.join(', ')} } = require('${target}');`);
    return lines;
  }).join('\n');
}
const graph = new Map([...imports].map(([file, groups]) => [file, [...groups.keys()].filter(target => target.startsWith('./')).map(target => `${target.slice(2)}.js`).filter(target => bodies.has(target))]));
function cyclic(start, current = start, seen = new Set()) {
  for (const next of graph.get(current)) {
    if (next === start) return true;
    if (!seen.has(next)) { seen.add(next); if (cyclic(start, next, seen)) return true; }
  }
  return false;
}
for (const [file, body] of bodies) {
  const names = [...needed.get(file)];
  const constExport = names.some(name => name === 'CONTINUE' || (items.find(item => item.names.includes(name))?.node.type ?? 'FunctionDeclaration') !== 'FunctionDeclaration');
  if (constExport && cyclic(file)) throw Error(`Const-exporting file in loop: ${file}: ${names.join(', ')}`);
  const line = `module.exports = { ${names.join(', ')} };`;
  const content = `'use strict';\n// ${manifest[file].job}\n${constExport ? '' : `${line}\n`}${importLines(imports.get(file))}\n${body}\n${constExport ? `${line}\n` : ''}`;
  bodies.set(file, content);
}
const entryGroups = new Map();
for (const name of exported) {
  const target = `./sessions/${owners.get(name).replace(/\.js$/, '')}`;
  if (!entryGroups.has(target)) entryGroups.set(target, []);
  entryGroups.get(target).push({ name, imported: name });
}
const entry = `'use strict';\n// Spec "Agents start and stop sessions", "Prompts mid-run", and Edge cases.\n${importLines(entryGroups)}\n\n${source.slice(outputNode.range[0], outputNode.range[1])}\n`;
const dir = path.join(out, 'viewer/app/sessions');
fs.mkdirSync(dir, { recursive: true });
for (const [file, content] of bodies) fs.writeFileSync(path.join(dir, file), content);
fs.writeFileSync(path.join(out, 'viewer/app/sessions.js'), entry);
