'use strict';

const answerReminder = '[wc:reply-due] You recorded an answer but have not written it to the user. Write it now as plain text before your next tool call, then carry on.';
const steerReminder = "[wc:reply-due] The user's message that reached you during this turn has no visible answer yet. Answer it now as plain text before your next tool call, then carry on (for a running job, call wheelchair_shell_wait again with the same job).";
const reportReminder = '[wc:reply-due] News from a helper is waiting. It reaches you when this turn ends. Finish what you are doing and any command you still need, give the user any answer you owe, then end your turn.';
const normalize = text => String(text).replace(/\s+/g, ' ').trim();

function create(active) {
  const turns = new Map();
  const state = turn => {
    if (!turns.has(turn)) turns.set(turn, { text: Buffer.alloc(0), items: [] });
    return turns.get(turn);
  };
  return {
    start(turn) {
      if (!active) return { state: null, reminders: [] };
      const current = state(turn);
      const reminders = current.items.map(item => {
        item.count++;
        return item.reply ? answerReminder : steerReminder;
      });
      current.items = current.items.filter(item => item.count < 3);
      return { state: current, reminders };
    },
    answered(turn, current, reply) {
      if (!active || turns.get(turn) !== current || typeof reply !== 'string') return;
      // A condensed answer no longer has the lead's words to look for.
      if (current.condensed) return;
      const needle = normalize(reply);
      if (needle && !normalize(current.text.toString('utf8')).includes(needle)) current.items.push({ reply: needle, count: 0 });
    },
    text(turn, text, condensed = false) {
      if (!active || typeof text !== 'string' || !normalize(text)) return;
      const current = state(turn);
      if (condensed) {
        current.condensed = true;
        current.items = [];
        return;
      }
      current.text = Buffer.from(Buffer.concat([current.text, Buffer.from(text)]).subarray(-65536));
      const all = normalize(current.text.toString('utf8'));
      current.items = current.items.filter(item => item.reply && !all.includes(item.reply));
    },
    steered(turn, report) {
      if (!active || report === true) return;
      const current = state(turn);
      current.condensed = false;
      current.items.push({ count: 0 });
    },
    noted(turn, key) {
      const current = state(turn);
      const keys = current.reportKeys ||= new Set();
      if (keys.has(key)) return false;
      keys.add(key);
      return true;
    },
    settled(turn) { turns.delete(turn); },
    append(value, reminders, turn) {
      if (turns.get(turn)?.reportKeys?.size && !value?.isError) reminders = [...reminders, reportReminder];
      if (!reminders.length) return value;
      if (typeof value === 'string') return value + '\n\n' + reminders.join('\n\n');
      if (value && Array.isArray(value.content)) return { ...value, content: [...value.content, ...reminders.map(text => ({ type: 'text', text }))] };
      return value;
    },
  };
}
module.exports = { create };
