'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const espree = require('espree');
const eslintScope = require('eslint-scope');

const pages = path.resolve(__dirname, '../pages');
const folder = path.join(pages, 'thread');
const files = fs.readdirSync(folder).map(name => path.join(folder, name));
const entry = path.join(pages, 'thread.js');
const parse = file => espree.parse(fs.readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module', range: true });
function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (node.type && visit(node) === false) return;
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(child => walk(child, visit));
    else if (value && typeof value === 'object') walk(value, visit);
  }
}
function exportsOf(tree) {
  const names = new Set();
  for (const statement of tree.body) {
    if (statement.type === 'ExportDefaultDeclaration') names.add('default');
    if (statement.type !== 'ExportNamedDeclaration') continue;
    for (const specifier of statement.specifiers) names.add(specifier.exported.name);
    const declaration = statement.declaration;
    if (declaration?.id) names.add(declaration.id.name);
    for (const item of declaration?.declarations || []) walk(item.id, node => { if (node.type === 'Identifier') names.add(node.name); });
  }
  return names;
}

test('thread module tags name every file exactly once in order', () => {
  const html = fs.readFileSync(path.join(pages, 'thread.html'), 'utf8');
  const tags = [...html.matchAll(/<script\b([^>]*)>/gi)].map(match => ({ attrs: match[1], index: match.index }));
  const src = tag => /\bsrc=["']([^"']+)["']/.exec(tag.attrs)?.[1];
  const first = tags.find(tag => src(tag)?.endsWith('/pages/thread.js'));
  const last = tags.find(tag => src(tag)?.endsWith('/pages/aside.js'));
  assert.ok(first && last && first.index < last.index);
  const moduleTags = tags.filter(tag => /\/pages\/thread\//.test(src(tag) || ''));
  assert.equal(moduleTags.length, files.length);
  for (const tag of moduleTags) {
    assert.match(tag.attrs, /\btype=["']module["']/);
    assert.ok(tag.index > first.index && tag.index < last.index, src(tag));
    assert.ok(files.some(file => src(tag).endsWith(`/pages/thread/${path.basename(file)}`)), src(tag));
  }
  for (const file of files) assert.equal(moduleTags.filter(tag => src(tag).endsWith(`/thread/${path.basename(file)}`)).length, 1, file);
});

test('thread imports name exports of their target files', () => {
  for (const file of [entry, ...files]) for (const statement of parse(file).body) {
    if (statement.type !== 'ImportDeclaration') continue;
    const target = path.resolve(path.dirname(file), statement.source.value);
    assert.ok(fs.existsSync(target), `${file}: missing ${target}`);
    const names = exportsOf(parse(target));
    for (const specifier of statement.specifiers) {
      if (specifier.type === 'ImportNamespaceSpecifier') continue;
      const name = specifier.type === 'ImportDefaultSpecifier' ? 'default' : specifier.imported.name;
      assert.ok(names.has(name), `${file}: ${name} is not exported by ${target}`);
    }
  }
});

test('load-time cross-file reads only reach page.js', () => {
  for (const file of files) {
    const tree = parse(file);
    const imports = tree.body.filter(node => node.type === 'ImportDeclaration');
    if (path.basename(file) === 'page.js') assert.equal(imports.length, 0, 'page.js imports nothing');
    const manager = eslintScope.analyze(tree, { ecmaVersion: 2022, sourceType: 'module' });
    const refs = new Map(manager.scopes.flatMap(scope => scope.references.map(ref => [ref.identifier.range[0], ref.resolved])));
    const moduleScope = manager.scopes.find(scope => scope.type === 'module');
    const sources = new Map(imports.flatMap(node => node.specifiers.map(spec => [spec.local.name, path.resolve(path.dirname(file), node.source.value)])));
    const declarations = new Map();
    for (const node of tree.body) {
      const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
      if (declaration?.type === 'FunctionDeclaration') declarations.set(declaration.id.name, declaration);
      if (declaration?.type === 'VariableDeclaration') for (const item of declaration.declarations) {
        if (item.id.type === 'Identifier' && /Function/.test(item.init?.type || '')) declarations.set(item.id.name, item.init);
      }
    }
    const visited = new Set();
    function follow(id) {
      const variable = refs.get(id.range[0]);
      const declaration = variable?.scope === moduleScope && declarations.get(variable.name);
      if (declaration && !visited.has(declaration)) { visited.add(declaration); run(declaration.body); }
    }
    function run(node) {
      walk(node, child => {
        if (/Function/.test(child.type)) return false;
        if (child.type === 'Identifier') {
          const variable = refs.get(child.range[0]);
          const source = variable?.scope === moduleScope && sources.get(variable.name);
          if (source) assert.equal(source, path.join(folder, 'page.js'), `${file}: load-time read of ${variable.name} from ${source}`);
        }
        if (child.type === 'CallExpression' || child.type === 'NewExpression') {
          const callee = child.callee;
          if (callee.type === 'Identifier') follow(callee);
          else if (/Function/.test(callee.type)) run(callee.body);
          const callbacks = callee.type === 'MemberExpression' && ['map', 'filter', 'forEach', 'reduce', 'some', 'every', 'find', 'flatMap', 'sort'].includes(callee.property.name) || child.type === 'NewExpression' && callee.name === 'Promise';
          if (callbacks) for (const arg of child.arguments) {
            if (/Function/.test(arg.type)) run(arg.body);
            else if (arg.type === 'Identifier') follow(arg);
          }
        }
      });
    }
    for (const statement of tree.body) {
      const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
      if (node?.type === 'VariableDeclaration') {
        for (const declaration of node.declarations) if (declaration.init) run(declaration.init);
      } else if (node && !['ImportDeclaration', 'FunctionDeclaration'].includes(node.type)) run(node);
    }
  }
});
