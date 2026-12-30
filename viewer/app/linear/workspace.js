'use strict';
const path = require('node:path');
const WORKSPACE_ID = /^[A-Za-z0-9-]{1,64}$/;
function workspaceDir(stateDir, id) {
  if (typeof id !== 'string' || !WORKSPACE_ID.test(id)) throw new Error('Invalid workspace ID');
  return path.join(stateDir, 'linear', 'workspaces', id);
}
module.exports = { WORKSPACE_ID, workspaceDir };
