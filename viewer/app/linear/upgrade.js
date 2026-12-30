'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { atomicWrite } = require('../state');
const { validRecord: validSignin } = require('./signin');
const { validRecord: validRegistration } = require('./registration');
const { WORKSPACE_ID, workspaceDir } = require('./workspace');

const linearDir = hub => path.join(hub.stateDir, 'linear');
async function readRecord(file, valid) {
  let text;
  try { text = await fs.readFile(file, 'utf8'); }
  catch (error) { return { missing: error.code === 'ENOENT', unreadable: error.code !== 'ENOENT' }; }
  try { const value = JSON.parse(text); return valid(value) ? { value } : { invalid: true }; }
  catch { return { invalid: true }; }
}
async function remove(hub, file) {
  await hub.state.queued(file, () => fs.unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; }));
}
async function rememberedFromBefore(hub) {
  const result = await readRecord(path.join(linearDir(hub), 'registration.json'), validRegistration);
  return result.value ? { client_id: result.value.client_id } : null;
}
async function forgetUsedRegistration(hub) {
  try {
    const file = path.join(linearDir(hub), 'registration.json');
    const old = await readRecord(file, validRegistration);
    if (!old.value) return;
    const pending = await readRecord(path.join(linearDir(hub), 'signin.json'), validSignin);
    const root = path.join(linearDir(hub), 'workspaces');
    const entries = await fs.readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !WORKSPACE_ID.test(entry.name)) continue;
      if (pending.value?.workspace.id === entry.name) {
        try { await fs.lstat(path.join(root, entry.name, 'signin.json')); }
        catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      }
      const current = await readRecord(path.join(root, entry.name, 'registration.json'), validRegistration);
      if (current.value?.client_id === old.value.client_id) { await remove(hub, file); return; }
    }
  } catch { /* Keep the registration for a later start. */ }
}
async function moveSignin(hub) {
  const root = linearDir(hub); const source = path.join(root, 'signin.json');
  const old = await readRecord(source, validSignin);
  if (old.invalid || (old.value && !WORKSPACE_ID.test(old.value.workspace.id))) { await remove(hub, source); return; }
  if (!old.value) return;
  const dir = workspaceDir(hub.stateDir, old.value.workspace.id);
  const destination = path.join(dir, 'signin.json');
  try { await fs.lstat(destination); await remove(hub, source); return; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const registration = await readRecord(path.join(root, 'registration.json'), validRegistration);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.chmod(root, 0o700); await fs.chmod(path.join(root, 'workspaces'), 0o700); await fs.chmod(dir, 0o700);
  const file = path.join(dir, 'registration.json');
  const value = { client_id: old.value.client_id, addresses: registration.value?.addresses || [], workspace_name: old.value.workspace.name };
  await hub.state.queued(file, () => atomicWrite(file, `${JSON.stringify(value, null, 2)}\n`));
  await fs.chmod(source, 0o600);
  await hub.state.queued(source, () => fs.rename(source, destination));
}
async function moveFirstLayout(hub) {
  try { await moveSignin(hub); } catch { /* Retry the move at the next start. */ }
  try { await remove(hub, path.join(linearDir(hub), 'writes.json')); } catch { /* Retry cleanup at the next start. */ }
  await forgetUsedRegistration(hub);
}
module.exports = { moveFirstLayout, forgetUsedRegistration, rememberedFromBefore };
