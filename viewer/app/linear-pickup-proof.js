'use strict';

const { createHash } = require('node:crypto');

function pickupDigest({ workspace_id, issue_id, assignee_id, export_id, thread_id, digest }) {
  const identity = ['wheelchair-linear-pickup-v1', workspace_id, issue_id, assignee_id, export_id, thread_id, digest];
  return createHash('sha256').update(JSON.stringify(identity), 'utf8').digest('hex');
}

module.exports = { pickupDigest };
