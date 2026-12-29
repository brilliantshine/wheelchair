'use strict';
// Pass a helper's report to whoever started it
module.exports = { settleMatchedReport, deliverReport };
const connectors = require('../../../connectors');
const quiet = require('../quiet.js');
const { addCard } = require('../cards.js');
const { resolveLeadRecipient } = require('../lead-recipient.js');
const helperRecovery = require('../helper-recovery.js');
const planning = require('../planning.js');
const { enqueue } = require('./queue');
const { isDeepStrictEqual } = require('node:util');
const { endTurn } = require('./turns');


// Reviewers and verifiers never post cards: the last assistant message of their turn is their
// report, delivered to the session that started them as their result (Spec "Cards").
async function deliverReport(hub, thread, target, payload) {
  if (!['reviewer', 'verifier', 'researcher'].includes(target.role) || !target.started_by || target.finished) return;
  const chat = require('../chat.js');
  let text = payload.structured_stop ? String(payload.verified_answer || '').trim() : connectors.manifest(target.cli)?.report?.useHookText !== false ? String(payload['last-assistant-message'] || payload.payload?.last_assistant_message || '').trim() : '';
  if (target.transport === 'native') {
    // Native report text is verified by the runner at settlement. Never fall
    // back to the last transcript entry, which may be progress from another turn.
    text = String(payload['last-assistant-message'] || '').trim();
    if (!text || payload.native_outcome !== 'completed') return;
  }
  if (!text && !payload.structured_stop && !require('../report-lookup.js').eligible(target, payload)) {
    const now = hub.reportNow || Date.now;
    const sleep = hub.reportSleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
    const deadline = now() + 4000;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) {
        if (deadline - now() < 750) break;
        await sleep(500);
      }
      const remaining = deadline - now();
      if (remaining <= 0) break;
      try {
        const raw = await chat.sessionTranscript(hub, thread, target, { strict: true, timeout: Math.min(attempt ? 1000 : 3000, remaining) });
        const report = connectors.hub(target.cli).readReport(raw, payload);
        text = report.text;
        if (report.settled) break;
      } catch { /* retry transient read failures within the recovery budget */ }
    }
  }
  if (!text) return;
  const planned = target.role === 'verifier' && target.comparison_build?.mode === 'comparison' && target.comparison_report;
  let comparisonResult;
  if (planned) {
    try {
      require('../comparison-replacement.js').guardSelection(thread, require('../comparison-results.js').binding(thread, target));
      comparisonResult = require('../comparison-workflow.js').selectVerifier(thread, target, thread.machine, { event_id: payload.delivery_id || target.name, report_text: text });
      if (/^VERDICT: BLOCKED\s*$/m.test(text)) target.outcome = 'blocked';
    } catch (error) {
      if (payload._matched_report) throw error;
      return;
    }
    const workflow = require('../comparison-workflow.js');
    if (comparisonResult && workflow.registration(thread, comparisonResult.binding.round_id, comparisonResult.id).historical) {
      target.finished = true;
      target._finished_at = new Date().toISOString();
      delete target._working_after_finish;
      target.owes_reply = false;
      quiet.reset(thread, target);
      return { historical: true };
    }
  }
  const commit = text.match(/^COMMIT:\s*([0-9a-f]{7,40})/m)?.[1];
  const card = addCard(
    thread,
    { kind: 'result', task: target.role, outcome: 'done', summary: text, ...(commit ? { commit } : {}) },
    { session: target.name, ...(comparisonResult ? { deliveryId: comparisonResult.id } : {}) },
  );
  if (planned) card._comparison_private_report = true;
  target.finished = true;
  target._finished_at = card.created_at;
  delete target._working_after_finish;
  target.owes_reply = false; quiet.reset(thread, target);
  let recipient = resolveLeadRecipient(thread, target.started_by);
  if (target.role === 'researcher') {
    const starter = thread.sessions.find(session => session.name === recipient);
    if (starter?.role === 'sub-lead' && !starter.live && !helperRecovery.terminal(starter)) {
      recipient = [...thread.sessions].reverse().find(session => session.role === 'sub-lead' && session.live && !planning.is(session))?.name || recipient;
    }
  }
  const rawReport = `[wc:from ${target.name}] result: ${text}${comparisonResult ? `\n\nComparison result ${comparisonResult.id} in cohort ${comparisonResult.binding.round_id}.` : ''}`;
  const deliveredReport = thread.project_lead
    ? require('../follow-through-publication.js').appendTrailer(thread, rawReport, { show: 'replies', ref: require('../follow-through-publication.js').newToken() })
    : rawReport;
  return enqueue(
    hub,
    thread,
    recipient,
    deliveredReport,
    'result',
    false,
    { save: false, deliver: false, onEnqueued: message => {
      message._helper_card_id = card.id;
      message._message_sender = { name: target.name, session_instance: target.session_instance || null };
      if (planned) message.private_comparison_report = true;
    } },
  );
}

// Settlement is deliberately separate from admission: the caller supplies the saved
// original identity, never a newly arrived completion or a transcript fallback.
async function settleMatchedReport(hub, thread, work, text) {
  const target = thread.sessions.find(s => s.name === work.session && s.attempt_id === work.binding.attempt_id);
  if (!target || target.finished) return false;
  try {
    const current = require('../comparison-results.js').binding(thread, target);
    if (!isDeepStrictEqual(current, work.binding)) return false;
    const result = await deliverReport(hub, thread, target, { delivery_id: work.event_id, 'last-assistant-message': text, _matched_report: true });
    if (result && !result.historical && typeof target.session_instance === 'string' && target.session_instance.length > 0
        && Number.isSafeInteger(target.pane_generation) && work.launch?.session_instance === target.session_instance
        && work.launch?.pane_generation === target.pane_generation) quiet.clear(thread, target, 'report', hub);
    if (result && !work.completion && !result.historical) {
      endTurn(target, new Date().toISOString());
      target.turn_ended = true;
      work.completion = true;
    }
    return Boolean(result);
  } catch { return false; }
}
