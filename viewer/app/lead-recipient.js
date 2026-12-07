'use strict';

const DESIGNER_FEEDBACK_MARKER = 'reopen_designer';

function activeLead(thread) {
  const sessions = thread?.sessions || [];
  const recorded = sessions.find(item => item.role === 'lead' && item.name === thread.active_lead);
  return recorded || [...sessions].reverse().find(item => item.role === 'lead' && item.live && !item.succession_candidate && !item.succession_failed) || null;
}

function currentLiveLead(thread) {
  const lead = activeLead(thread);
  return lead?.live ? lead : null;
}

function resolveLeadRecipient(thread, addressedName) {
  if (!addressedName || !Array.isArray(thread?.sessions)) return addressedName;
  const addressed = thread.sessions.find(item => item.name === addressedName);
  if (!addressed || addressed.role !== 'lead') return addressedName;
  // Preserve legacy live-lead addressing until succession state exists.
  if (!thread.active_lead && addressed.live && !thread.sessions.some(item => item.role === 'lead' && (item.succession_candidate || item.succession_failed))) return addressedName;
  return activeLead(thread)?.name || addressedName;
}

function isEligibleDesignerFeedback(thread, sender, target) {
  if (!sender || !target) return false;
  if (sender.role !== 'lead' || !sender.live) return false;
  if (currentLiveLead(thread)?.name !== sender.name) return false;
  return target.role === 'designer' && Boolean(target.live);
}

module.exports = {
  DESIGNER_FEEDBACK_MARKER,
  activeLead,
  currentLiveLead,
  resolveLeadRecipient,
  isEligibleDesignerFeedback,
};
