'use strict';
const { NOT_HANDLED } = require('./http');
const { send, bodyOf } = require('./http');
const { refusal } = require('../native/owners');
const planning = require('../planning');
const ROUTES = ["routeMachine","routeProjectTools","routeAccounts","routeThreads","routeSession","routeLeadInput","routeHubServices","admitAgentRequest","routeAgentFiles","routeAgentCards","routeAgentTools","routeAgentRelays","routeAgentSessions"];

class RoutesMethods {
  async handle(request, response) {
    const url = new URL(request.url, 'http://machine.local');
    const pathBits = url.pathname.split('/').filter(Boolean);
    const context = { request, response, url, pathBits, planningGitInput: undefined };
    try {
      for (const route of ROUTES) {
        const result = await this[route](context);
        if (result !== NOT_HANDLED) return result;
      }
      throw Object.assign(new Error('not found'), { status: 404 });
    } catch (error) {
      if (!response.destroyed && !response.headersSent) {
        send(response, error.status || 500, {
          ...(error.handoff ? { result: 'failed' } : {}),
          ...(error.refused ? { refused: true } : {}),
          ...(error.no_effect ? { no_effect: true } : {}),
          ...(error.reason ? { reason: error.reason } : {}),
          ...(error.guidance ? { guidance: error.guidance } : {}),
          ...(error.disposition ? { disposition: error.disposition } : {}),
          ...(error.agent_reason && error.status < 500 ? { agent_reason: true } : {}),
          ...(['typing_paused', 'typing_draft', 'native_role_pending', 'native_program', 'native_settings', 'native_model', 'native_exit'].includes(error.code) ? { code: error.code } : {}),
          ...(['base_missing', 'unreachable'].includes(error.code) ? { code: error.code, branch: error.branch, ...(error.alias ? { alias: error.alias } : {}) } : {}),
          error: error.message || String(error),
        });
      }
    }
  }
  async admitAgentRequest(context) {
    const { request, url } = context;
      if (url.pathname.startsWith('/v1/agent/')) {
        const agent = await this.authorize(request, 'agent');
        if (agent.project_lead_helper && !['/v1/agent/hooks', '/v1/agent/attachment'].includes(url.pathname)) throw refusal(403, "a project-lead helper can't do that");
        if (agent.project_lead && !['/v1/agent/project-lead', '/v1/agent/hooks', '/v1/agent/cards', '/v1/agent/session', '/v1/agent/attachment', '/v1/agent/linear-comment'].includes(url.pathname)) throw refusal(403, "a project lead can't do that");
        if (planning.isPlanning(agent) && !planning.AGENT_ROUTES.has(url.pathname)) {
          if (request.method === 'POST' && url.pathname === '/v1/agent/git') context.planningGitInput = await bodyOf(request);
          if (context.planningGitInput?.operation !== 'authorize-coordinator-shell') throw refusal(403, "a planning drafter can't do that");
        }
      }
    return NOT_HANDLED;
  }
}
module.exports = { RoutesMethods };
