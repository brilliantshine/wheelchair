'use strict';
// Read a thread for background work
module.exports = { readSnapshotForWork, readThreadForWork, retirementFenced };
const settingsStore = require('../settings.js');
const projectLead = require('../project-lead.js');


async function readThreadForWork(hub, id) {
  const probe = hub.threadWork?.beginProbe?.(id);
  try {
    return await hub.thread(id);
  } catch (error) {
    if (error?.status === 404) {
      if (probe) hub.threadWork.removeIfUntouched(id, probe);
      else hub.threadWork?.remove(id);
      return null;
    }
    throw error;
  } finally {
    if (probe) hub.threadWork?.endProbe?.(id, probe);
  }
}

async function readSnapshotForWork(hub, id) {
  const probe = hub.threadWork?.beginProbe?.(id);
  try {
    return hub.threadSnapshot ? await hub.threadSnapshot(id) : await hub.thread(id);
  } catch (error) {
    if (error?.status === 404) {
      if (probe) hub.threadWork.removeIfUntouched(id, probe);
      else hub.threadWork?.remove(id);
      return null;
    }
    throw error;
  } finally {
    if (probe) hub.threadWork?.endProbe?.(id, probe);
  }
}

async function retirementFenced(hub, thread) {
  if (!thread.project_lead) return false;
  const canonical = await settingsStore.canonicalMachine(hub, thread.machine);
  return hub.removingProjects?.has(settingsStore.projectKey(canonical, thread.project))
    || await projectLead.deleted(hub, thread.project)
    || (thread.project_lead_generation || 0) !== (await projectLead.currentGeneration(hub, thread)).generation;
}
