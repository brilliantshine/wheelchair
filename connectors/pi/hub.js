'use strict';
const { textOf, unwrap, transcriptRows, transcriptRowRecords, itemAt, resetAt, currentAt, toolDetail, resultText, foldResults, snapshotTurn, makeTool } = require('../hub-common');

const fileDeliveryMarker = correlation => `\n\n[delivery reference: wc-pi-${correlation}]`;
const deliveryLine = /\n\n\[delivery reference: wc-pi-[0-9a-f]{48}\](?=\n|$)/g;
const deliveryToken = /wc-pi-[0-9a-f]{48}/g;

function fileDeliveryView(thread, session, sent, queued) {
  const inputs = [];
  const paths = new Set();
  const seen = new Set();
  for (const entry of [...sent, ...queued]) {
    if (entry.source !== 'user' || entry.private === true || !entry.attachments?.length
      || typeof entry.raw_text !== 'string' || !entry.submit_id || seen.has(entry.submit_id)) continue;
    const by = entry.attribution === 'project-lead' ? entry.attribution : null;
    if (thread.assistant || (thread.project_lead ? entry.attribution : !by)) continue;
    const binding = entry._file_delivery;
    if (binding) {
      if (binding.thread !== thread.id || binding.machine !== thread.machine || binding.session !== session.name
        || binding.session_instance !== (session.session_instance ?? null) || binding.submit_id !== entry.submit_id
        || binding.entry_id !== (entry.queue_id || entry.id) || (entry.to && entry.to !== session.name)
        || !/^[0-9a-f]{48}$/.test(binding.correlation)
        || !binding.payload?.includes(fileDeliveryMarker(binding.correlation))) continue;
      inputs.push({ payload: binding.payload, text: entry.raw_text, by, id: binding.entry_id, submit_id: entry.submit_id, correlation: binding.correlation,
        attachments: entry.attachments.map(({ file, name }) => ({ file, name })) });
    } else {
      if (entry.to !== session.name) continue;
      // Old receipts can witness the delivery suffix for display. Even identical native
      // rows could be separate turns, so this branch never carries a submit identity.
      const trailer = entry.attachments.map(({ path }) => `[attached: ${path}]`).join('\n');
      const body = by ? `[wc:project-lead] ${entry.raw_text}` : entry.raw_text;
      const delivered = body ? `${body}\n\n${trailer}` : trailer;
      if (entry.text === delivered || entry.text?.startsWith(delivered + '\n\n[wc:style]\n')) {
        inputs.push({ payload: entry.text, text: entry.raw_text, by });
      }
    }
    seen.add(entry.submit_id);
    for (const item of entry.attachments) if (typeof item.path === 'string' && item.path) paths.add(item.path);
  }
  return { inputs, paths: [...paths] };
}

function hasPiEntry(raw, entryId) {
  return transcriptRows(raw).some((row) => row.id === entryId && row.type === 'message' && row.message?.role === 'assistant');
}

function piReport(raw, entryId) {
  if (entryId == null) return '';
  const row = transcriptRows(raw).find((item) => item.id === entryId && item.type === 'message' && item.message?.role === 'assistant');
  return row ? textOf(row.message.content) : '';
}

function createChatState() {
  return { turns: [], calls: new Map(), ordinal: 0, at: null, rendered: [], nextId: 0, matchedFiles: new Map(), nativeIds: new Map() };
}

function appendChat(state, raw, offset, thread, sessionName) {
  resetAt(state.at);
  const dirty = new Set();
  const inputs = new Map();
  const markers = new Set();
  for (const input of thread?.legacyFileDelivery?.inputs || []) {
    const previous = inputs.get(input.payload);
    inputs.set(input.payload, previous ? { text: input.text, by: input.by } : input);
    if (input.correlation) markers.add(`wc-pi-${input.correlation}`);
  }
  const paths = thread?.legacyFileDelivery?.paths || [];
  const redactDelivery = Boolean(thread?.project_lead || inputs.size || paths.length);
  const attachmentLines = new Set(paths.map(path => `[attached: ${path}]`));
  // The machine normally redacts its copy; also protect chat if it reads another copy.
  for (const rec of transcriptRowRecords(raw, offset)) {
    // Compute coordinates before redaction, which can change byte lengths.
    let json = JSON.stringify(rec.row).replace(/sk-or-[A-Za-z0-9_-]+/g, '[redacted key]');
    if (redactDelivery && rec.row.message?.role !== 'user') {
      json = json.replace(deliveryToken, '[private]');
      for (const path of paths) json = json.replaceAll(JSON.stringify(path).slice(1, -1), '[attachment path]');
    }
    const row = JSON.parse(json);
    if (row.type !== 'message') continue;
    const message = row.message || {};
    if (message.role === 'user') {
      const coord = { provider: 'pi', offset: rec.offset, end: rec.end, ordinal: state.ordinal++,
        ...(typeof row.id === 'string' && row.id ? { uuid: row.id } : {}),
        ...(sessionName ? { conversation_id: sessionName } : {}) };
      const payload = textOf(rec.row.message.content);
      const fileDelivery = inputs.get(payload);
      const index = state.turns.length;
      if (coord.uuid && inputs.size) {
        const first = state.nativeIds.get(coord.uuid);
        if (first) {
          if (first.count === 1) dirty.add(first.index);
          first.count++;
        } else state.nativeIds.set(coord.uuid, { count: 1, index });
      }
      if (fileDelivery?.submit_id) {
        const first = state.matchedFiles.get(fileDelivery.submit_id);
        if (first) {
          if (first.count === 1) dirty.add(first.index);
          first.count++;
        } else state.matchedFiles.set(fileDelivery.submit_id, { count: 1, index });
      }
      let human = textOf(message.content);
      if (thread?.project_lead || fileDelivery || human.match(deliveryToken)?.some(token => markers.has(token))) {
        human = human.replace(deliveryLine, '').replace(deliveryToken, '[private]');
        if (attachmentLines.size) human = human.split('\n').filter(line => !attachmentLines.has(line)).join('\n');
      }
      state.turns.push({ human: unwrap(human), replies: [], at: itemAt(row), coord, fileDelivery });
    }
    else if (message.role === 'toolResult') {
      const call = state.calls.get(message.toolCallId);
      foldResults(state.calls, [[message.toolCallId, message.content]]);
      if (call) dirty.add(call.turnIndex);
    } else if (message.role === 'assistant' && state.turns.length) {
      const index = state.turns.length - 1, turn = state.turns[index];
      const text = unwrap(textOf(message.content));
      if (text) turn.replies.push({ type: 'assistant', text, at: itemAt(row), ...(sessionName ? { id: `${sessionName}#${state.nextId++}` } : {}) });
      for (const call of Array.isArray(message.content) ? message.content.filter((part) => part.type === 'toolCall') : []) {
        const tool = makeTool(call.name, call.arguments, itemAt(row));
        turn.replies.push(tool);
        if (call.id) state.calls.set(call.id, { item: tool, input: call.arguments, turnIndex: index });
      }
      dirty.add(index);
    }
  }
  state.at = currentAt();
  for (let i = state.rendered.length; i < state.turns.length; i++) dirty.add(i);
  for (const i of dirty) {
    const turn = state.turns[i];
    const file = turn.fileDelivery;
    const rendered = snapshotTurn(turn, file ? { ...thread, literalStructuredTurn: () => file } : thread);
    if (file?.by && rendered[0]?.type === 'human') rendered[0] = Object.freeze({ ...rendered[0], by: file.by });
    if (file?.submit_id && rendered[0]?.type === 'human'
      && state.matchedFiles.get(file.submit_id)?.count === 1 && state.nativeIds.get(turn.coord.uuid)?.count === 1) {
      rendered[0] = Object.freeze({ ...rendered[0], id: file.id, queue_id: file.id, submit_id: file.submit_id,
        attachments: file.attachments, _transcript_record: { ...turn.coord, legacy_submit_id: file.submit_id } });
    }
    state.rendered[i] = rendered;
  }
  return state.rendered.flat();
}

function parsePi(raw, thread, sessionName) { return appendChat(createChatState(), raw, 0, thread, sessionName); }


function readReport(raw, payload = {}) { return { text: piReport(raw, payload.entry_id), settled: !payload.entry_id || hasPiEntry(raw, payload.entry_id) }; }
module.exports = { parseChat: parsePi, createChatState, appendChat, readReport, fileDeliveryMarker, fileDeliveryView };
