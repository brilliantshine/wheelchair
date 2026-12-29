'use strict';
const path = require('path');
const { exemptGlobs } = require('./test-support/code-scope');
const globals = require(path.join(process.env.WHEELCHAIR_LINT_MODULES || path.join(__dirname, 'viewer/node_modules'), 'globals'));
const rules = Object.fromEntries(`no-undef no-unreachable no-const-assign no-class-assign no-func-assign no-import-assign no-ex-assign no-global-assign no-redeclare no-dupe-keys no-dupe-args no-dupe-class-members no-dupe-else-if no-duplicate-case no-self-assign no-self-compare no-unsafe-finally no-unsafe-negation no-unsafe-optional-chaining no-compare-neg-zero no-cond-assign no-invalid-regexp no-obj-calls no-setter-return getter-return no-sparse-arrays no-this-before-super constructor-super use-isnan valid-typeof no-async-promise-executor no-fallthrough no-unused-labels no-shadow-restricted-names no-unexpected-multiline no-loss-of-precision no-useless-catch`.split(' ').map(rule => [rule, 'error']));
rules['no-unused-vars'] = ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^_' }];
module.exports = [
  { ignores: exemptGlobs },
  { files: ['**/*.{js,mjs,cjs}'], linterOptions: { reportUnusedDisableDirectives: 'off' }, languageOptions: { sourceType: 'commonjs', globals: globals.node }, rules },
  { files: ['viewer/pages/**', 'viewer/doc.js', 'secret-helper/web/**', 'sudo-helper/static/**'], languageOptions: { sourceType: 'script', globals: { ...Object.fromEntries(Object.keys(globals.node).map(name => [name, 'off'])), ...globals.browser, module: 'readonly', require: 'readonly' } } },
  { files: ['viewer/pages/thread.js', 'viewer/pages/thread/**'], languageOptions: { sourceType: 'module' } },
  { files: ['viewer/test/**'], languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser, WCProjectLeadDraft: 'readonly' } } },
  { files: ['**/*.mjs', 'connectors/pi/extension.js', 'connectors/pi/guard.js'], languageOptions: { sourceType: 'module', globals: globals.node } },
  { files: ['connectors/pi/extension.js'], languageOptions: { globals: { HOOK_PATH: 'readonly', SESSION_NAME: 'readonly' } } },
];
