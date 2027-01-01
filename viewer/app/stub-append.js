'use strict';

const { containsCredential } = require('../pages/credential-guard.js');
const { appError } = require('./state.js');

function alreadyMerged(target, source) {
  return source && (target.merged_from || []).includes(source);
}

function addText(target, { title, date, text, label, source }, attachments = []) {
  if (alreadyMerged(target, source)) return false;
  const addition = `\n\n${label} "${title}" (${date}): ${text}`;
  const lines = (target.context || '').split('\n');
  const index = lines.findIndex(line => attachments.some(path => line.trim() === `[attached: ${path}]`));
  target.context = index < 0 ? (target.context || '') + addition : [lines.slice(0, index).join('\n').trimEnd() + addition, lines.slice(index).join('\n')].join('\n\n');
  if (source) target.merged_from = [...(target.merged_from || []), source];
  return true;
}

async function appendLocked(hub, target, input) {
  if (!addText(target, input)) return { appended: false };
  await hub.save(target);
  return { appended: true };
}

async function append(hub, stubId, input) {
  return hub.withThread(stubId, async () => {
    const target = await hub.thread(stubId);
    if (alreadyMerged(target, input.source)) return { appended: false };
    await require('./follow-up-children.js').assertPublished(hub, target);
    require('./handoff.js').refuseFrozen(hub, target);
    if (target.package_of) throw appError(409, 'package parts are managed by the coordinator');
    const threads = require('./threads.js');
    if (!threads.isUnopenedStub(hub, target)) throw appError(409, 'this thread is not an unopened stub');
    if (containsCredential(input.title || '') || containsCredential(input.text || '')) {
      const error = appError(400, 'Remove the credential from your saved idea before saving. Use a private secret request card instead.');
      error.credential = true;
      throw error;
    }
    const attachments = threads.stubParts(target).attachments;
    addText(target, input, attachments);
    target.stub_attachments = attachments;
    await hub.save(target);
    return { appended: true };
  });
}

module.exports = { append, appendLocked };
