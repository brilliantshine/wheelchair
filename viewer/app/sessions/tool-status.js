'use strict';
// Record project tool problems and their card
module.exports = { applyProjectTools, refreshProjectTools, projectToolProblems };
const { addCard } = require('../cards.js');


// Spec §8: the machine's project-tool problems for a thread, shown as one "Project tools problem"
// card. The caller holds the thread lock; this never takes it.
const PROJECT_TOOLS_TITLE = 'Project tools problem';
function projectToolProblems(state, sessions = []) {
  if (!state) return [];
  const lines = [...(state.file || []), ...(state.programs || []), ...(state.folder || [])];
  for (const key of Object.keys(state.clis || {}).sort()) lines.push(...(state.clis[key].lines || []));
  for (const session of sessions) if (session.live && !session.ended_at) lines.push(...(state.keyed?.[session.name] || []));
  const seen = new Set();
  return lines.filter((line) => !seen.has(line.text) && seen.add(line.text));
}
function applyProjectTools(thread, started) {
  const incoming = started && started.project_tools;
  if (!incoming) return;
  if (!thread.project_tools) thread.project_tools = { boot: null, seq: 0, created_at: null, state: null, card: null, card_names: [] };
  const stored = thread.project_tools;
  const same = incoming.boot === stored.boot;
  const newer = same
    ? incoming.seq > stored.seq
    : !stored.created_at || (started.created_at && Date.parse(started.created_at) >= Date.parse(stored.created_at));
  if (!newer) return;
  stored.boot = incoming.boot;
  stored.seq = incoming.seq;
  stored.created_at = started.created_at || stored.created_at;
  stored.state = { file: incoming.file || [], programs: incoming.programs || [], folder: incoming.folder || [], clis: incoming.clis || {} };
  const keyed = incoming.keyed;
  const plain = keyed && typeof keyed === 'object' && !Array.isArray(keyed) && (Object.getPrototypeOf(keyed) === Object.prototype || Object.getPrototypeOf(keyed) === null);
  stored.state.keyed = plain && Object.values(keyed).every((lines) => Array.isArray(lines) && lines.every((line) => line && typeof line.text === 'string' && Array.isArray(line.names) && line.names.every((name) => typeof name === 'string'))) ? keyed : {};
  refreshProjectTools(thread);
}
function refreshProjectTools(thread) {
  const stored = thread.project_tools;
  if (!stored?.state) return;
  let lines = projectToolProblems(stored.state, thread.sessions);
  const open = stored.card ? thread.cards.find((item) => item.id === stored.card && !item.answered) : null;
  if (!lines.length) {
    if (open) open.answered = true;
    stored.card = null;
    stored.card_names = [];
    stored.card_texts = [];
    stored.priority_texts = [];
    return;
  }
  const names = [...new Set(lines.flatMap((line) => (line.names.length ? line.names : ['file'])))].sort();
  const dismissed = stored.card && thread.cards.find((item) => item.id === stored.card && item.answered && item.resolved_by === 'user');
  const liveKeyed = projectToolProblems({ keyed: stored.state.keyed }, thread.sessions);
  const shown = new Set(stored.card_texts || dismissed?.items?.filter((item) => !/^and \d+ more$/.test(item)) || []);
  const newKeyed = dismissed ? liveKeyed.filter((line) => !shown.has(line.text)).map((line) => line.text) : [];
  if (dismissed && names.every((name) => (stored.card_names || []).includes(name)) && !newKeyed.length) return;
  const present = new Set(liveKeyed.map((line) => line.text));
  stored.priority_texts = [...new Set([...(stored.priority_texts || []).filter((text) => present.has(text)), ...newKeyed])];
  const priority = new Set(stored.priority_texts);
  lines = [...lines.filter((line) => priority.has(line.text)), ...lines.filter((line) => !priority.has(line.text))];
  const items = lines.slice(0, 20).map((line) => line.text);
  stored.card_texts = [...items];
  if (lines.length > 20) items.push(`and ${lines.length - 20} more`);
  const body = "Some project tools won't work for agents in this thread:";
  if (open && JSON.stringify(names) === JSON.stringify(stored.card_names)) {
    if (open.body !== body) open.body = body;
    if (JSON.stringify(open.items) !== JSON.stringify(items)) open.items = items;
    return;
  }
  if (open) open.answered = true;
  stored.card = addCard(thread, { kind: 'needs', title: PROJECT_TOOLS_TITLE, body, items }, { system: true }).id;
  stored.card_names = names;
}
