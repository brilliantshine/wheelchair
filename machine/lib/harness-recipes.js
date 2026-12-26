'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const script = url => `t=$(mktemp) && curl -fsSL ${url} -o "$t" && bash "$t"; r=$?; rm -f "$t"; exit $r`;
const recipes = Object.fromEntries(require('../../connectors').list().map(m => [m.provider, { command: m.install.command, ...(m.install.node ? { node: m.install.node } : {}), ...(m.install.selfUpdate ? { selfUpdate: m.install.selfUpdate } : {}) }]));
const providers = Object.keys(recipes);
function loadRecipes() {
  if (!process.env.WHEELCHAIR_HARNESS_RECIPES) return recipes;
  const override = JSON.parse(fs.readFileSync(process.env.WHEELCHAIR_HARNESS_RECIPES, 'utf8'));
  return Object.fromEntries(providers.filter(p => typeof override[p] === 'string').map(p => [p, { ...recipes[p], command: override[p], selfUpdate: undefined }]));
}
const homePath = value => value.replace(/^~/, os.homedir());
// How the executable got there: 'recipe' (wheelchair's), 'self' (the tool's own installer) or null (anything else).
function installSource(install, executable) {
  let real;
  try { real = fs.realpathSync(executable); } catch { return null; }
  const inside = prefix => {
    if (!prefix) return false;
    const relative = path.relative(path.resolve(homePath(prefix)), real);
    return !!relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  };
  return inside(install.managedPrefix) ? 'recipe' : inside(install.selfUpdate?.prefix) ? 'self' : null;
}
module.exports = { providers, loadRecipes, script, homePath, installSource };
