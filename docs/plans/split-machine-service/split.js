// Used once for this split; machine/AGENTS.md says where things live now.
'use strict';
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const espree = require(path.join(process.env.WHEELCHAIR_LINT_MODULES, 'espree'));

const args = process.argv.slice(2);
const base = args[args.indexOf('--base') + 1];
if (!args.includes('--base') || !base) throw Error('Pass --base <commit>');
const source = execFileSync('git', ['show', `${base}:machine/service.js`], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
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
