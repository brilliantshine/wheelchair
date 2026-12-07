'use strict';

const DESIGNER_FEEDBACK_MARKER = 'reopen_designer';

function currentLiveLead(thread) {
  return [...(thread?.sessions || [])].reverse().find((item) => item.role === 'lead' && item.live) || null;
}

// Resolve a same-thread session recipient: if the addressed session is an ended
// lead and the thread has a current live lead, route to that live lead;
// otherwise keep the addressed recipient (including non-leads and live leads).
function resolveLeadRecipient(thread, addressedName) {
  if (!addressedName || !Array.isArray(thread?.sessions)) return addressedName;
  const addressed = thread.sessions.find((item) => item.name === addressedName);
  if (!addressed || addressed.role !== 'lead' || addressed.live) return addressedName;
  return currentLiveLead(thread)?.name || addressedName;
}

function isEligibleDesignerFeedback(thread, sender, target) {
  if (!sender || !target) return false;
  if (sender.role !== 'lead' || !sender.live) return false;
  if (currentLiveLead(thread)?.name !== sender.name) return false;
  return target.role === 'designer' && Boolean(target.live);
}

module.exports = {
  DESIGNER_FEEDBACK_MARKER,
  currentLiveLead,
  resolveLeadRecipient,
  isEligibleDesignerFeedback,
};
