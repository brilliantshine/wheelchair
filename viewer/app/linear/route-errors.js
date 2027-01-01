'use strict';
function mapLinearError(error) {
  if (['ended', 'signed-out'].includes(error.kind)) return { status: 409, error: 'linear-ended', detail: 'The Linear sign-in has ended.' };
  if (['offline', 'busy', 'linear-error'].includes(error.kind)) return { status: 503, error: 'linear-offline', detail: 'Linear is unavailable.' };
  const statuses = { 'not-found': 404, 'not-allowed': 403, 'workspace-changed': 409, 'not-connected': 409 };
  if (statuses[error.kind]) return { status: statuses[error.kind], error: error.kind, detail: error.message };
  return null;
}
function sendLinearError(error, response, send) {
  const mapped = mapLinearError(error);
  if (mapped) return send(response, mapped.status, { error: mapped.error, detail: mapped.detail });
  throw error;
}
module.exports = { mapLinearError, sendLinearError };
