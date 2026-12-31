'use strict';
function sendLinearError(error, response, send) {
  if (['ended', 'signed-out'].includes(error.kind)) return send(response, 409, { error: 'linear-ended', detail: 'The Linear sign-in has ended.' });
  if (['offline', 'busy', 'linear-error'].includes(error.kind)) return send(response, 503, { error: 'linear-offline', detail: 'Linear is unavailable.' });
  const statuses = { 'not-found': 404, 'not-allowed': 403, 'workspace-changed': 409, 'not-connected': 409 };
  if (statuses[error.kind]) return send(response, statuses[error.kind], { error: error.kind, detail: error.message });
  throw error;
}
module.exports = { sendLinearError };
