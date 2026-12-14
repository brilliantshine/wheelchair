'use strict';

const settings = require('./settings.js');

const fences = new WeakMap();

// A project-lead action can enter ordinary thread operations that acquire their own
// locks. Removal takes this fence before those locks to close admission safely.
async function withActionFence(hub, machine, project, operation) {
  const canonical = await settings.canonicalMachine(hub, machine);
  const key = settings.projectKey(canonical, project);
  let byProject = fences.get(hub);
  if (!byProject) {
    byProject = new Map();
    fences.set(hub, byProject);
  }
  const previous = byProject.get(key) || Promise.resolve();
  const work = previous.then(operation);
  const retained = work.catch(() => {}).finally(() => {
    if (byProject.get(key) === retained) byProject.delete(key);
  });
  byProject.set(key, retained);
  return work;
}

module.exports = { withActionFence };
