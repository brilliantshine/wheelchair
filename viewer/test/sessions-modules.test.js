'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const espree = require('espree');

const folder = path.resolve(__dirname, '../app/sessions');
const files = fs.readdirSync(folder).filter(name => name.endsWith('.js')).map(name => path.join(folder, name));
const parse = file => espree.parse(fs.readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'script' });
function walk(node, visit, parent = null) {
  if (!node || typeof node !== 'object') return;
  if (node.type) visit(node, parent);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(child => walk(child, visit, node));
    else if (value && typeof value === 'object') walk(value, visit, node);
  }
}
const isRequire = node => node?.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'require' && node.arguments.length === 1 && typeof node.arguments[0].value === 'string';
const keys = object => object.properties.map(property => property.key.name || property.key.value);
// Dotted paths, so a name taken from inside an exported object is checked too.
const importPaths = pattern => pattern.properties.flatMap(property => property.value.type === 'ObjectPattern'
  ? importPaths(property.value).map(rest => `${property.key.name}.${rest}`) : [property.key.name]);

test('every session module loads first and its destructured imports exist', async () => {
  const entries = [...files, path.resolve(folder, '../sessions.js')];
  let next = 0;
  async function worker() {
    while (next < entries.length) {
      const file = entries[next++];
      const imports = [];
      for (const statement of parse(file).body) {
        if (statement.type !== 'VariableDeclaration') continue;
        for (const decl of statement.declarations) {
          if (decl.id.type === 'ObjectPattern' && isRequire(decl.init)) imports.push([decl.init.arguments[0].value, importPaths(decl.id)]);
        }
      }
      const script = `const {createRequire} = require('node:module'); const r = createRequire(process.argv[1]); r(process.argv[1]); for (const [name, keys] of JSON.parse(process.argv[2])) { const mod = r(name); for (const key of keys) if (key.split('.').reduce((value, part) => value?.[part], mod) === undefined) throw Error(name + ': undefined import ' + key); }`;
      const result = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ['-e', script, file, JSON.stringify(imports)], { stdio: ['ignore', 'pipe', 'pipe'] });
        let output = ''; child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
        child.on('error', reject); child.on('close', code => resolve({ code, output }));
      });
      assert.equal(result.code, 0, `${file}: ${result.output}`);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
});

test('session modules only import each other at top level and never import the front door', () => {
  for (const file of files) {
    const tree = parse(file);
    const top = new Set();
    for (const statement of tree.body) walk(statement, (node, parent) => {
      if (isRequire(node) && (statement.type === 'VariableDeclaration' && statement.declarations.some(decl => decl.init === node) || statement.type === 'ExpressionStatement' && parent === statement)) top.add(node);
    });
    walk(tree, node => {
      if (!isRequire(node)) return;
      const name = node.arguments[0].value;
      assert.notEqual(path.resolve(path.dirname(file), name), path.resolve(folder, '../sessions.js'), file);
      if (name.startsWith('.') && path.dirname(path.resolve(path.dirname(file), name)) === folder) assert.ok(top.has(node), `${file}: lazy require ${name}`);
    });
  }
});

test('event steps read only parameters or values written by earlier steps', () => {
  const eventTree = parse(path.join(folder, 'event.js'));
  const event = eventTree.body.find(node => node.type === 'FunctionDeclaration' && node.id.name === 'event');
  const ctx = event.body.body.find(node => node.type === 'VariableDeclaration').declarations.find(node => node.id.name === 'ctx');
  const parameters = new Set();
  for (const parameter of event.params) walk(parameter, node => { if (node.type === 'Identifier') parameters.add(node.name); });
  for (const property of ctx.init.properties) assert.ok(property.value.type === 'Identifier' && parameters.has(property.value.name), `ctx ${property.key.name} is not an event parameter`);
  const available = new Set(keys(ctx.init));
  const steps = eventTree.body.flatMap(node => node.type === 'VariableDeclaration' ? node.declarations : []).find(node => node.id.name === 'STEPS').init.elements.map(node => node.name);
  const functions = new Map();
  for (const file of files) for (const node of parse(file).body) if (node.type === 'FunctionDeclaration') functions.set(node.id.name, node);
  for (const name of steps) {
    const step = functions.get(name); assert.ok(step, `missing step ${name}`);
    const reads = [], writes = [];
    walk(step.body, node => {
      if (node.type === 'VariableDeclarator' && node.id.type === 'ObjectPattern' && node.init?.type === 'Identifier' && node.init.name === 'ctx') reads.push(...keys(node.id));
      if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.object.name === 'Object' && node.callee.property.name === 'assign' && node.arguments[0]?.name === 'ctx' && node.arguments[1]?.type === 'ObjectExpression') writes.push(...keys(node.arguments[1]));
    });
    for (const key of reads) assert.ok(available.has(key), `${name} reads ${key} before it is written`);
    writes.forEach(key => available.add(key));
  }
});
