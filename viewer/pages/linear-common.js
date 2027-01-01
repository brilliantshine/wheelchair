'use strict';
(() => {
  const apiBase = '/wheelchair/api';
  const base = apiBase + '/settings/linear';
  async function requestUrl(url, method = 'GET', body) {
    let response;
    try { response = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
    catch { throw new Error('Could not reach the hub.'); }
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) { const error = new Error(result?.detail || 'Could not complete the request.'); error.status = response.status; error.body = result; throw error; }
    return result;
  }
  const request = (path = '', method = 'GET', body) => requestUrl(base + path, method, body);
  const apiRequest = (path = '', method = 'GET', body) => requestUrl(apiBase + path, method, body);
  const conflictMessage = error => Number.isSafeInteger(error.body?.waiting) || error.message === 'Sign-in has not ended' ? 'This changed while you were looking. Check it and confirm again.' : error.message;
  const count = n => `${n} ${n === 1 ? 'post is' : 'posts are'} still waiting`;
  const changeNotice = (name, n) => `${count(n)} to go to ${name}. If you change workspace, ${n === 1 ? "it won't" : "they won't"} be sent.`;
  const signoutNotice = (name, n) => `${n} ${n === 1 ? 'post is' : 'posts are'} waiting for ${name}. Signing out drops ${n === 1 ? 'it' : 'them'}.`;
  function notice(n, fresh = false) {
    if (!n) return '';
    const person = n.person?.name || 'Another person', workspace = n.workspace?.name || 'this workspace';
    return ({
      unfinished: `Sign-in isn't finished. If Linear says a workspace admin has to approve the app, ask one, then sign in again.${fresh ? ' If Linear says it could not find the client, switch to the right workspace in Linear and try again.' : ''}`,
      cancelled: 'Sign-in was cancelled. You can try again.',
      refused: 'Sign-in wasn’t approved. Try again, or ask a workspace admin for help.',
      'start-again': 'Sign-in could not be completed. Please start again.',
      'different-person': `You signed in as ${person}, but ${workspace} is already signed in here as ${n.other_person?.name || 'another person'}. To change the person, sign out of ${workspace} in Settings first.`,
      'different-workspace': `You signed in to ${n.other_workspace?.name || 'another workspace'}, not ${workspace}. Switch to ${workspace} in Linear and try again.`,
      'choose-again': `You're signed in to ${workspace}. Choose it to switch.`,
    })[n.kind] || '';
  }
  const state = w => ({ connected: '● Connected', trouble: '● Linear is unreachable', ended: '● Sign-in ended', 'signing-out': 'Signing out…' })[w.state] || w.state;
  function timer(check) { check(); return window.wcPoller(() => { if (document.visibilityState === 'visible') check(); }, 60000); }
  window.wcLinearCommon = { request, apiRequest, conflictMessage, count, changeNotice, signoutNotice, notice, state, timer };
})();
