'use strict';

const { containsCredential } = require('../pages/credential-guard.js');
const { appError } = require('./state.js');

async function appendLocked(hub, target, { title, date, text, label, source }) {
  if (source && (target.merged_from || []).includes(source)) return { appended: false };
  const addition = `\n\n${label} "${title}" (${date}): ${text}`;
  target.context = (target.context || '') + addition;
  if (source) target.merged_from = [...(target.merged_from || []), source];
  await hub.save(target);
  return { appended: true };
}

async function append(hub, stubId, input) {
  return hub.withThread(stubId, async () => {
    const target = await hub.thread(stubId);
    await require('./follow-up-children.js').assertPublished(hub, target);
    require('./handoff.js').refuseFrozen(hub, target);
    if (target.package_of) throw appError(409, 'package parts are managed by the coordinator');
    const threads = require('./threads.js');
    if (!threads.isUnopenedStub(hub, target)) throw appError(409, 'this thread is not an unopened stub');
    if (input.source && (target.merged_from || []).includes(input.source)) return { appended: false };
    const addition = `\n\n${input.label} "${input.title}" (${input.date}): ${input.text}`;
    const context = target.context || '';
    const attachments = threads.stubParts(target).attachments;
    const lines = context.split('\n');
    const index = lines.findIndex(line => attachments.some(path => line.trim() === `[attached: ${path}]`));
    const next = index < 0 ? context + addition : [lines.slice(0, index).join('\n').trimEnd() + addition, lines.slice(index).join('\n')].join('\n\n');
    if (containsCredential(target.title || '') || containsCredential(next)) {
      const error = appError(400, 'Remove the credential from your saved idea before saving. Use a private secret request card instead.');
      error.credential = true;
      throw error;
    }
    target.context = next;
    target.stub_attachments = attachments;
    if (input.source) target.merged_from = [...(target.merged_from || []), input.source];
    await hub.save(target);
    return { appended: true };
  });
}

module.exports = { append, appendLocked };
