// Used once for this split; machine/AGENTS.md says where things live now.
'use strict';
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const espree = require(path.join(process.env.WHEELCHAIR_LINT_MODULES, 'espree'));

const repo = path.resolve(__dirname, '../../..');
const args = process.argv.slice(2);
const base = args[args.indexOf('--base') + 1];
if (!args.includes('--base') || !base) throw Error('Pass --base <commit>');
const source = execFileSync('git', ['show', `${base}:machine/service.js`], { cwd: repo, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
const tree = espree.parse(source, { ecmaVersion: 'latest', range: true, loc: true, comment: true, sourceType: 'script' });
const service = tree.body.find(node => node.type === 'ClassDeclaration' && node.id.name === 'MachineService');
const methods = service.body.body.map((node, i, all) => ({ name: node.key.name, node, slice: source.slice(i ? all[i - 1].range[1] : service.body.range[0] + 1, node.range[1]) }));
const items = tree.body.flatMap((node, i, all) => {
  if (node.type !== 'FunctionDeclaration' && node.type !== 'VariableDeclaration') return [];
  const names = node.type === 'FunctionDeclaration' ? [node.id.name] : node.declarations.flatMap(d => d.id.type === 'Identifier' ? [d.id.name] : []);
  return names.map(name => ({ name, node, slice: source.slice(i ? all[i - 1].range[1] : 0, node.range[1]) }));
});
const functions = items.filter(({ node }) => node.type === 'FunctionDeclaration' || node.declarations.some(d => ['ArrowFunctionExpression', 'FunctionExpression'].includes(d.init?.type)));
console.log(`${methods.length} methods, ${functions.length} functions, ${items.length - functions.length} constants`);
const manifest = require('./manifest');
const assignedItems = items.filter(({ node }) => node.type === 'FunctionDeclaration' || !node.declarations.some(d => d.init?.type === 'CallExpression' && d.init.callee.name === 'require'));
function checkCoverage(kind, actual, assignments) {
  const expected = Object.entries(assignments).flatMap(([file, names]) => names.map(name => ({ file, name })));
  for (const { name } of actual) if (expected.filter(entry => entry.name === name).length !== 1) throw Error(`Unassigned or duplicated ${kind}: ${name}`);
  for (const { name } of expected) if (actual.filter(entry => entry.name === name).length !== 1) throw Error(`Unmatched ${kind}: ${name}`);
}
checkCoverage('method', methods, manifest.methods);
checkCoverage('item', assignedItems, manifest.plain);
console.log('Manifest covers all methods, functions and constants');
const fs = require('node:fs');
const scope = require(path.join(process.env.WHEELCHAIR_LINT_MODULES, 'eslint-scope'));
const out = args.includes('--out') ? path.resolve(args[args.indexOf('--out') + 1]) : repo;
const directory = path.join(out, 'machine/lib/service');
const itemFiles = new Map(Object.entries(manifest.plain).flatMap(([file, names]) => names.map(name => [name, file])));
const requires = new Map();
for (const node of tree.body.filter(n => n.type === 'VariableDeclaration')) for (const decl of node.declarations) {
  if (decl.init?.type !== 'CallExpression' || decl.init.callee.name !== 'require') continue;
  const moduleName = decl.init.arguments[0].value;
  if (decl.id.type === 'Identifier') requires.set(decl.id.name, { moduleName });
  else for (const prop of decl.id.properties) requires.set(prop.value.name, { moduleName, imported: prop.key.name });
}
function movedPath(name) {
  if (!name.startsWith('.')) return name;
  let relative = path.relative('machine/lib/service', path.normalize(path.join('machine', name)));
  if (!relative.startsWith('.')) relative = `./${relative}`;
  return relative;
}
function rewriteRequires(text) {
  return text.replace(/require\((['"])(\.{1,2}\/[^'"]+)\1\)/g, (_, quote, name) => `require(${quote}${movedPath(name)}${quote})`);
}
function freeNames(text) {
  const ast = espree.parse(text, { ecmaVersion: 'latest', range: true, sourceType: 'script' });
  const manager = scope.analyze(ast, { ecmaVersion: 2022, sourceType: 'script' });
  return [...new Set(manager.globalScope.through.map(ref => ref.identifier.name))];
}
function importsFor(text, file) {
  const groups = new Map();
  for (const name of freeNames(text)) {
    const itemFile = itemFiles.get(name);
    let target, imported;
    if (itemFile && itemFile !== file) { target = `${file === 'service.js' ? './lib/service/' : './'}${itemFile.replace(/\.js$/, '')}`; imported = name; }
    else if (requires.has(name)) { const dep = requires.get(name); target = file === 'service.js' ? dep.moduleName : movedPath(dep.moduleName); imported = dep.imported; }
    else continue;
    if (!groups.has(target)) groups.set(target, []);
    groups.get(target).push({ name, imported });
  }
  return [...groups].flatMap(([target, entries]) => {
    const lines = entries.filter(entry => !entry.imported).map(entry => `const ${entry.name} = require('${target}');`);
    const named = entries.filter(entry => entry.imported).map(entry => entry.imported === entry.name ? entry.name : `${entry.imported}: ${entry.name}`);
    if (named.length) lines.push(`const { ${named.join(', ')} } = require('${target}');`);
    return lines;
  }).join('\n');
}
function plainText(file) {
  const names = manifest.plain[file] || [];
  const chunks = assignedItems.filter(item => names.includes(item.name)).map(item => item.slice);
  let body = rewriteRequires(chunks.join(''));
  if (file === 'constants.js') body = body.replace(manifest.replacements[0].from, manifest.replacements[0].to);
  const exports = names.length ? `\nmodule.exports = { ${names.join(', ')} };\n` : '';
  const content = `${body}${exports}`;
  return `'use strict';\n${importsFor(content, file)}\n${content}`;
}

function className(file) { return `${file.replace(/\.js$/, '').split('-').map(part => part[0].toUpperCase() + part.slice(1)).join('')}Methods`; }
function methodText(file) {
  const name = className(file);
  const extra = assignedItems.filter(item => (manifest.plain[file] || []).includes(item.name)).map(item => item.slice).join('');
  let body = `${extra}\nclass ${name} {${methods.filter(item => manifest.methods[file].includes(item.name)).map(item => item.slice).join('')}\n}\nmodule.exports = { ${name}${extra ? `, ${manifest.plain[file].join(', ')}` : ''} };\n`;
  body = rewriteRequires(body);
  for (const replacement of manifest.replacements.slice(1, 3)) body = body.replaceAll(replacement.from, replacement.to);
  let imports = importsFor(body, file);
  if (body.includes('SpoolMethods.prototype.emitEvent')) imports += "\nconst { SpoolMethods } = require('./spool');";
  return `'use strict';\n${imports}\n${body}`;
}
const installText = `'use strict';
// Do not add super, instance fields, private names, or static blocks to method classes.
// Replacing emitEvent on MachineService.prototype does not change the default identity check.
function installMethods(target, classes) {
  for (const source of classes) {
    for (const key of Reflect.ownKeys(source)) {
      const descriptor = Object.getOwnPropertyDescriptor(source, key);
      if (!['length', 'name', 'prototype'].includes(key) || ((key === 'length' || key === 'name') && (descriptor.writable || descriptor.enumerable))) throw Error(\`Static member \${String(key)} on \${source.name}\`);
    }
    for (const key of Reflect.ownKeys(source.prototype)) {
      if (key === 'constructor') continue;
      const descriptor = Object.getOwnPropertyDescriptor(source.prototype, key);
      if (!Object.hasOwn(descriptor, 'value') || typeof descriptor.value !== 'function') throw Error(\`Non-method \${String(key)} on \${source.name}\`);
      if (Object.hasOwn(target.prototype, key)) throw Error(\`Duplicate method \${String(key)} on \${source.name}\`);
      Object.defineProperty(target.prototype, key, descriptor);
    }
  }
}
module.exports = { installMethods };
`;

const handle = methods.find(item => item.name === 'handle');
const tryNode = handle.node.value.body.body.find(node => node.type === 'TryStatement');
const statements = tryNode.block.body;
const routeIndexes = manifest.routes.map(({ anchor }) => statements.findIndex(node => source.slice(node.range[0], node.range[1]).startsWith(anchor)));
for (let i = 0; i < routeIndexes.length; i++) {
  if (routeIndexes[i] < 0 || (i && routeIndexes[i] <= routeIndexes[i - 1])) throw Error(`Missing or out-of-order route anchor: ${manifest.routes[i].anchor}`);
}
if (routeIndexes[7] + 1 !== routeIndexes[8]) throw Error('Agent gate must contain exactly one statement');
function routeBody(index) {
  const first = statements[routeIndexes[index]];
  const last = statements[(routeIndexes[index + 1] ?? statements.length - 1) - 1];
  let result = source.slice(first.range[0], last.range[1]);
  if (index === 7) for (const replacement of manifest.replacements.slice(3)) result = result.replace(replacement.from, replacement.to);
  return rewriteRequires(result);
}
function routeClass(file) {
  const name = className(file);
  const pieces = manifest.routes.map((route, i) => ({ ...route, index: i })).filter(route => route.file === file).map(route => {
    const body = routeBody(route.index);
    const names = ['request', 'response', 'url', 'pathBits', 'planningGitInput'].filter(id => freeNames(`async function f() { ${body} }`).includes(id));
    return `\n  async ${route.name}(context) {\n    const { ${names.join(', ')} } = context;\n      ${body}\n    return NOT_HANDLED;\n  }`;
  }).join('');
  let content = `\nclass ${name} {${file === 'routes.js' ? handleText() : ''}${pieces}\n}\nmodule.exports = { ${name} };\n`;
  const routes = file === 'routes.js' ? `const ROUTES = ${JSON.stringify(manifest.routes.map(route => route.name))};\n` : '';
  return `'use strict';\nconst { NOT_HANDLED } = require('./http');\n${importsFor(content, file)}\n${routes}${content}`;
}
function handleText() {
  const start = statements[0].range[0], end = statements[statements.length - 2].range[1];
  let text = source.slice(handle.node.range[0], handle.node.range[1]);
  const offset = handle.node.range[0];
  const loop = `for (const route of ROUTES) {\n        const result = await this[route](context);\n        if (result !== NOT_HANDLED) return result;\n      }`;
  text = text.slice(0, start - offset) + loop + text.slice(end - offset);
  text = text.replace('let planningGitInput;', 'const context = { request, response, url, pathBits, planningGitInput: undefined };');
  return `\n  ${text}`;
}

function serviceText() {
  const parseArgs = assignedItems.find(item => item.name === 'parseArgs').slice;
  const selected = methods.filter(item => ['constructor', 'listen'].includes(item.name)).map(item => item.slice).join('');
  const classFiles = [...Object.keys(manifest.methods).filter(file => file !== 'service.js'), ...new Set(manifest.routes.map(route => route.file))];
  const classImports = classFiles.map(file => `const { ${className(file)} } = require('./lib/service/${file.replace(/\.js$/, '')}');`).join('\n');
  const install = `installMethods(MachineService, [${classFiles.map(className).join(', ')}]);`;
  const tail = source.slice(tree.body.find(node => node.type === 'IfStatement' && source.slice(node.range[0], node.range[1]).startsWith('if (require.main')).range[0]);
  const body = `${parseArgs}\nclass MachineService {${selected}\n}\n${install}\n\n${tail}`;
  const header = source.slice(source.indexOf('/*\n * Wheelchair machine service.'), source.indexOf(' */', source.indexOf('/*\n * Wheelchair machine service.')) + 3);
  return `#!/usr/bin/env node\n'use strict';\n${header}\n${importsFor(body, 'service.js')}\nconst { installMethods } = require('./lib/service/install');\n${classImports}\n${body}`;
}
{
  for (const replacement of manifest.replacements) {
    const count = source.split(replacement.from).length - 1;
    if (count !== replacement.count) throw Error(`Replacement ${JSON.stringify(replacement.from)} expected ${replacement.count}, found ${count}`);
  }
  const files = new Map();
  for (const file of Object.keys(manifest.plain).filter(file => !['service.js', 'startup.js', 'transcripts.js'].includes(file))) files.set(file, plainText(file));
  const http = files.get('http.js').replace('module.exports = {', "const NOT_HANDLED = Symbol('not handled');\nmodule.exports = { NOT_HANDLED,");
  files.set('http.js', http);
  for (const file of Object.keys(manifest.methods).filter(file => file !== 'service.js')) files.set(file, methodText(file));
  for (const file of new Set(manifest.routes.map(route => route.file))) files.set(file, routeClass(file));
  files.set('install.js', installText);
  const entry = serviceText();
  fs.mkdirSync(directory, { recursive: true });
  for (const [file, content] of files) fs.writeFileSync(path.join(directory, file), content);
  fs.mkdirSync(path.join(out, 'machine'), { recursive: true });
  fs.writeFileSync(path.join(out, 'machine/service.js'), entry);
}
