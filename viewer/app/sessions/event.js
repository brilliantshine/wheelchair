'use strict';
// Run the steps for one agent event
module.exports = { event };
const { openEvent, checkLaunch, routeSideEvents, classifyTurn, matchTurn } = require('./event-intake');
const { recordReadings, attributeLimit, applyLimit } = require('./event-limits');
const { applyFailure, applyReady, applyTurnEnd } = require('./event-turns');
const { applyPrompt, settleTurnEnd, finishTurn, saveAndDeliver } = require('./event-finish');
const { CONTINUE } = require('./event-continue');

const STEPS = [openEvent, checkLaunch, routeSideEvents, classifyTurn, matchTurn, recordReadings, attributeLimit, applyLimit, applyFailure, applyReady, applyTurnEnd, applyPrompt, settleTurnEnd, finishTurn, saveAndDeliver];
async function event(hub, payload, receivedAt = new Date().toISOString(), { recovered = false, deliver: shouldDeliver = true, deferDelivery = false, thread: loadedThread = null, skipDefer = false, skipFollowBoundary = false, receiptResult = false, receiptSubmitId = null, settlingEntryId = null, settlingEntrySource = null, skipRecoveryStage = false, authenticateMachine = null } = {}) {
  const ctx = { hub, payload, receivedAt, recovered, shouldDeliver, deferDelivery, loadedThread, skipDefer, skipFollowBoundary, receiptResult, receiptSubmitId, settlingEntryId, settlingEntrySource, skipRecoveryStage, authenticateMachine };
  for (const step of STEPS) {
    const result = await step(ctx);
    if (result !== CONTINUE) return result;
  }
}
