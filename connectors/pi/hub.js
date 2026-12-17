'use strict';
const { textOf, unwrap, transcriptRows, transcriptRowRecords, itemAt, resetAt, currentAt, toolDetail, resultText, foldResults, snapshotTurn, makeTool } = require('../hub-common');

const fileDeliveryMarker = correlation => `\n\n[delivery reference: wc-pi-${correlation}]`;
const deliveryToken = /wc-pi-[0-9a-f]{48}(?![0-9a-f])/g;

function redactFileReferences(text, references) {
  return references.size ? text.replace(deliveryToken, token => references.has(token) ? '[private]' : token) : text;
}

function normalizeFileInput(text) {
  // tmux paste-buffer without -r sends LF as CR, so a pasted CRLF becomes two line breaks.
  // Pi decodes CSI-u letters, normalizes line endings and tabs, and filters control bytes.
  // The large-paste marker expands back to this text when the otherwise empty editor submits.
  return text.replace(/\n/g, '\r')
    .replace(/\x1b\[(\d+);5u/g, (match, code) => {
      const letter = Number(code);
      if (letter >= 97 && letter <= 122) return String.fromCharCode(letter - 96);
      if (letter >= 65 && letter <= 90) return String.fromCharCode(letter - 64);
      return match;
    })
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .replace(/[\x00-\x09\x0b-\x1f]/g, '')
    .trim();
}

function fileDeliveryView(thread, session, sent, queued) {
  const inputs = [];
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
  }
  return { inputs };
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
  const oldInputs = new Map();
  const markers = new Set();
  for (const input of thread?.legacyFileDelivery?.inputs || []) {
    const key = normalizeFileInput(input.payload);
    if (input.correlation) {
      markers.add(`wc-pi-${input.correlation}`);
      inputs.set(key, inputs.has(key) ? null : input);
      continue;
    }
    const previous = oldInputs.get(key);
    if (!previous) {
      oldInputs.set(key, input);
    } else if (previous.payload !== input.payload || previous.text !== input.text) {
      // Old receipts can differ only by editor transformations. Publish the shared
      // editor form when it exists, without borrowing either receipt's original body.
      const body = normalizeFileInput(input.text);
      oldInputs.set(key, { text: body === normalizeFileInput(previous.text) ? body : '', by: input.by });
    }
  }
  const redactReference = text => redactFileReferences(text, markers);
  // The machine normally redacts its copy; also protect chat if it reads another copy.
  for (const rec of transcriptRowRecords(raw, offset)) {
    // Compute coordinates before redaction, which can change byte lengths.
    let json = JSON.stringify(rec.row).replace(/sk-or-[A-Za-z0-9_-]+/g, '[redacted key]');
    if (rec.row.message?.role !== 'user') json = redactReference(json);
    const row = JSON.parse(json);
    if (row.type !== 'message') continue;
    const message = row.message || {};
    if (message.role === 'user') {
      const coord = { provider: 'pi', offset: rec.offset, end: rec.end, ordinal: state.ordinal++,
        ...(typeof row.id === 'string' && row.id ? { uuid: row.id } : {}),
        ...(sessionName ? { conversation_id: sessionName } : {}) };
      const payload = textOf(rec.row.message.content);
      const key = inputs.size || oldInputs.size ? normalizeFileInput(payload) : null;
      const candidate = inputs.get(key);
      const fileDelivery = candidate && payload.match(deliveryToken)?.includes(`wc-pi-${candidate.correlation}`)
        ? candidate : oldInputs.get(key);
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
      // A proved delivery uses the saved trailer hash, even when Pi changed its bytes.
      state.turns.push({ human: fileDelivery?.payload ?? unwrap(textOf(message.content)), replies: [], at: itemAt(row), coord, fileDelivery });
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
    const first = rendered[0];
    if (first?.type === 'human' || first?.type === 'context') {
      const text = redactReference(first.text);
      const by = first.type === 'human' && file?.by;
      if (by || text !== first.text) rendered[0] = Object.freeze({ ...first, text, ...(by ? { by } : {}) });
    }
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
module.exports = { nativeEcho: 'stream', nativeEchoProvider: 'pi',
  parseChat: parsePi, createChatState, appendChat, readReport, fileDeliveryMarker, fileDeliveryView,
  redactFileReferences(correlations) {
    const references = new Set([...correlations].map(correlation => `wc-pi-${correlation}`));
    return text => redactFileReferences(text, references);
  },
};
