'use strict';
const connectors = require('../../../connectors');
const { TOOL_ROLES } = require('../project-mcp');

const defaultAccount = cli => `default-${connectors.manifest(cli).provider}`;
const adapters = Object.fromEntries(connectors.list().map(m => [m.cli, connectors.machine(m.cli)]));
function machineKeyedTools(session) {
  const adapter = adapters[session.cli];
  return !!(TOOL_ROLES.has(session.role) && !session.assistant && !session.project_lead && !session.project_lead_helper
    && ((session.transport === 'native')
      || (adapter?.shellToolsOnly?.(session) && adapter?.keyedToolsByMachine?.(session))));
}
const isSafeEffort = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(value);
module.exports = { defaultAccount, machineKeyedTools, isSafeEffort, adapters };
