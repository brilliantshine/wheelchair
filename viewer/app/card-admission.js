'use strict';

const { appError, refusal } = require('./state');
const { special } = require('./assistant');
const ASSISTANT_REFUSED_CARDS = new Set(['title', 'artifact', 'diagram', 'offer', 'idea', 'deferred', 'approval', 'progress', 'done', 'package_done', 'check', 'stub', 'sudo', 'command', 'reach', 'linear_create', 'private_secret', 'disposition', 'issue']);
const PROJECT_LEAD_CARDS = new Set(['question', 'needs', 'resolve', 'retract', 'file', 'image']);

function refuseSpecial(thread, kind) {
  if (!special(thread)) return;
  const refused = thread.project_lead ? !PROJECT_LEAD_CARDS.has(kind) : ASSISTANT_REFUSED_CARDS.has(kind);
  if (refused) throw (kind === 'done' ? appError : refusal)(422, `${thread.project_lead ? 'a project lead' : 'the assistant'} doesn't post ${kind}`);
}

module.exports = { refuseSpecial };
