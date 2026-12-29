// Used once for this split; viewer/AGENTS.md says where things live now.
'use strict';
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const espree = require(path.join(process.env.WHEELCHAIR_LINT_MODULES || '/tmp/wc-3eabe44fed12/lint/node_modules', 'espree'));
const manifest = require('./manifest');
const repo = path.resolve(__dirname, '../../..');
const args = process.argv.slice(2);
const base = args[args.indexOf('--base') + 1];
if (!args.includes('--base') || !base) throw Error('Pass --base <commit>');
const source = execFileSync('git', ['show', `${base}:viewer/app/sessions.js`], { cwd: repo, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
const tree = espree.parse(source, { ecmaVersion: 'latest', range: true, loc: true, comment: true });
const items = tree.body.filter(node => node.type === 'FunctionDeclaration' || (node.type === 'VariableDeclaration' && !node.declarations.some(d => d.init?.type === 'CallExpression' && d.init.callee.name === 'require') && !node.declarations.some(d => d.init?.type === 'Identifier' || d.init?.type === 'MemberExpression'))).map(node => ({ node, names: node.type === 'FunctionDeclaration' ? [node.id.name] : node.declarations.map(d => d.id.name) }));
const expected = Object.entries(manifest).flatMap(([file, item]) => item.names.map(name => ({ file, name })));
for (const { names } of items) for (const name of names) if (expected.filter(item => item.name === name).length !== 1) throw Error(`Unassigned or duplicated item: ${name}`);
for (const { name } of expected) if (items.filter(item => item.names.includes(name)).length !== 1) throw Error(`Unknown item: ${name}`);
console.log(`Manifest covers ${items.length} declarations across ${Object.keys(manifest).length} files`);
