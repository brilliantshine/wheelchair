'use strict';

const { randomUUID, createHash } = require('node:crypto');
const { nativeVersionSupported } = require('./common');

// One logical run may contain multiple user inputs. Never use their text as
// correlation evidence. Only the connector can recognize a terminal result.
module.exports = function stream(config, minVersion) {
  if (!nativeVersionSupported(config.versionString, minVersion) || !config.cwd || config.sandbox !== 'read-only'
      || (config.agentTools && !require('../machine/lib/native/tools').streamProfile(config)) || config.reviewCommands) throw Error('unsupported native configuration');
  let turn = null, finalAnswer;
  const tools = config.toolFile ? require('../machine/lib/native/tools').available(config.agentTools, config.buildRepos, config.commandAccess ?? config.coordinatorShell).map(tool => tool.name) : [];
  const conversation = config.conversation || randomUUID();
  return {
    versionString: config.versionString, conversation, tools,
    server: config.toolFile && { command: process.execPath,
      args: [require.resolve('../machine/lib/native/tool-client'), config.toolFile] },
    get turn() { return turn; },
    ready(emit) { emit({ type: 'ready', conversation }); },
    begin(emit) {
      if (turn) return;
      turn = randomUUID();
      emit({ type: 'started', turn });
    },
    receipt(emit, submit, outcome = 'accepted', target = turn, uuid) {
      emit({ type: 'receipt', submit, turn: target, outcome,
        ...(uuid ? { transcript_record: { uuid, conversation_id: conversation } } : {}) });
    },
    message(emit, text, progress = false) {
      if (config.saveReport && turn) finalAnswer = progress ? undefined : text?.trim();
      if (turn && text && text.trim()) emit({ type: 'message', turn, ...(progress ? { progress } : {}), item: randomUUID(),
        digest: createHash('sha256').update(text.trim()).digest('hex') });
    },
    end(emit, status, failure) {
      if (!turn) return;
      if (status === 'completed' && failure?.refusal) {
        emit({ type: 'settled', turn, status, refusal: failure.refusal });
      } else if (status === 'completed' && config.saveReport) {
        const report = config.saveReport(turn, finalAnswer);
        emit(report ? { type: 'settled', turn, status, report }
          : { type: 'settled', turn, status: 'failed', missingReport: true });
      } else emit({ type: 'settled', turn, status, ...(status === 'failed' ? failure : {}) });
      finalAnswer = undefined;
      turn = null;
    },
  };
};
