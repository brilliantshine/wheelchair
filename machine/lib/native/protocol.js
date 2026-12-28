'use strict';

const { createHash } = require('node:crypto');
const { digest, validId } = require('./journal');
const EMPTY_DIGEST = createHash('sha256').update('').digest('hex');

class Runtime {
  constructor(journal, adapter, write, context = null, options = {}) {
    this.context = context;
    this.journal = journal;
    this.adapter = adapter;
    this.write = write;
    this.comparisonVerifier = Boolean(options?.comparisonVerifier);
    this.work = 'starting';
    this.turn = this.inflight = this.conversation = null;
    this.follow = null;
    this.initializing = false;
    this.refusalStreak = 0;
    this.turnHasOutput = false;
    this.permissions = new Set();
    this.answered = new Set();
    this.turns = new Map();
    this.commands = new Set();
  }

  checkSignal(turn) {
    if (!turn || this.turn !== turn || this.work !== 'active') throw Error('inactive verification turn');
    this.checkController ||= new AbortController();
    return this.checkController.signal;
  }

  checkTurn(turn) {
    if (!this.turn || turn !== this.turn) throw Error('stale turn');
  }

  inspect() {
    return { ...this.journal.identity, process: 'running', work: this.work, turn: this.turn,
      pending: Boolean(this.inflight || this.context?.pending || this.journal.failed),
      ...(this.follow ? { follow: { ...this.follow, confirmed: this.journal.receipts.get(this.follow.id)?.outcome === 'accepted' } } : {}),
      conversation: this.conversation, commands: this.commands.size, permissions: [...this.permissions], latest: this.journal.seq,
      capabilities: this.adapter.capabilities, versionString: this.adapter.versionString };
  }

  command(input) {
    const { op, id, text, turn, permission, decision } = input;
    const journal = this.journal;
    if (op === 'review') {
      const permission = this.permissions.values().next().value;
      const review = permission && this.adapter.review?.(permission);
      return { work: this.work, turn: this.turn, commands: this.commands.size, latest: journal.seq,
        review: review && this.work === 'blocked' ? { ...review, permission } : null };
    }
    if (op === 'inspect') return this.inspect();
    if (op === 'turn') return this.turns.get(turn) || null;
    if (op === 'receipt') return journal.receipts.get(id)
      || (input.detail === true ? { recorded: false, current_turn_id: this.turn } : null);
    if (op === 'replay') return { ...journal.replay(input.after), reviewPending: this.permissions.size > 0 };
    if (op === 'ack') return journal.acknowledge(input.seq);
    if (op === 'report-notice') {
      this.checkTurn(turn);
      if (this.work !== 'active' || this.follow) throw Error('turn unavailable');
      return { noted: true };
    }
    if (!this.adapter.capabilities.includes(op) && !(op === 'steer' && input.report === true
        && this.adapter.capabilities.includes('report_steer'))) throw Error('unsupported operation');
    if (!validId(id)) throw Error('invalid submit ID');
    const follow = input.follow;
    if (follow && (op !== 'submit' || !['read-only', 'delegated'].includes(follow))) throw Error('invalid follow scope');
    const hasReport = Object.hasOwn(input, 'report');
    const hash = digest([op, text, turn, permission, decision, Boolean(input.context),
      ...(follow ? [follow] : []), ...(hasReport ? [input.report] : [])]);
    const receipt = journal.receipts.get(id);
    if (receipt) {
      if (receipt.hash !== hash) throw Error('conflicting submit ID');
      return receipt;
    }
    if (input.deadline != null && (!Number.isFinite(input.deadline) || Date.now() >= input.deadline)) throw Error('consultation deadline expired');
    if (this.follow && op === 'steer') throw Error('turn unavailable');
    if (journal.failed || journal.pending.length >= 4096) throw Error('journal backpressure');
    if (op === 'submit' || op === 'steer') {
      if (typeof text !== 'string' || !text.length) throw Error('invalid input');
      if (this.inflight || this.permissions.size) throw Error('input pending');
      if (op === 'steer' && input.report === true && this.context?.pending && !this.context.pending.confirmed)
        throw Error('input pending');
      if (op === 'submit' && !['idle', 'settled'].includes(this.work)) throw Error('session busy');
    }
    if (op !== 'submit') this.checkTurn(turn);
    if (op === 'answer' && (this.work !== 'blocked' || !this.permissions.has(permission))) throw Error('stale permission');
    if (op === 'answer' && !['allow', 'deny'].includes(decision)) throw Error('invalid decision');
    if (op === 'interrupt' && this.work === 'cancelling') throw Error('cancellation pending');
    if (op === 'steer' && this.work !== 'active') throw Error('turn unavailable');
    const command = { op, id, text, turn, permission, decision, conversation: this.conversation };
    const packet = this.adapter.encode(this.context && op === 'submit'
      ? this.context.prepare({ ...command, context: input.context }) : command);
    const reserved = journal.append('reserved', { submit: id, hash, op, turn: this.turn, outcome: 'uncertain',
      ...(follow ? { follow } : {}), ...(hasReport ? { report: input.report } : {}) });
    if (op === 'submit' || op === 'steer') this.inflight = id;
    if (op === 'submit') {
      this.work = 'starting_turn';
      this.follow = follow ? { id, mode: follow } : null;
      this.initializing = Boolean(input.initialize);
    }
    if (op === 'answer') {
      this.permissions.delete(permission);
      this.answered.add(permission);
    }
    if (op === 'interrupt') {
      this.work = 'cancelling';
      this.checkController?.abort();
    }
    this.write(packet, op === 'steer' ? turn : undefined);
    return reserved;
  }

  observe(event) {
    const { type, turn, submit } = event;
    let acceptance;
    if (turn != null && !validId(turn)) throw Error('invalid event turn');
    if (type === 'ready') {
      if (this.work !== 'starting' || !validId(event.conversation)) throw Error('unexpected initialization');
      this.work = 'idle';
      this.conversation = event.conversation;
    } else if (type === 'receipt') {
      const previous = this.journal.receipts.get(submit);
      if (!previous || previous.outcome !== 'uncertain') return;
      if (!['accepted', 'refused', 'uncertain'].includes(event.outcome)) throw Error('invalid receipt');
      if (event.outcome === 'accepted' && previous.op === 'steer' && turn && turn === this.turn && previous.turn === this.turn)
        acceptance = { accepted: 'steer', turn, ...(Object.hasOwn(previous, 'report') ? { report: previous.report } : {}) };
      event = { ...event, hash: previous.hash, op: previous.op, ...(previous.follow ? { follow: previous.follow } : {}),
        ...(Object.hasOwn(previous, 'report') ? { report: previous.report } : {}) };
      if (event.outcome === 'accepted' && previous.op === 'submit' && (!turn ||
          (this.turn && this.turn !== turn))) throw Error('turn identity disagreement');
      if (previous.op === 'answer' && event.outcome === 'accepted' && !this.permissions.size
          && this.turn === turn && this.work === 'blocked') this.work = 'active';
      if (previous.op === 'submit' && event.outcome === 'refused' && this.work === 'starting_turn') this.work = 'idle';
      if (this.follow?.id === submit && event.outcome === 'refused') this.follow = null;
      if (previous.op === 'submit' && event.outcome === 'refused') this.initializing = false;
      if (this.inflight === submit && event.outcome !== 'uncertain') this.inflight = null;
    } else if (type === 'started') {
      if (!validId(turn)) throw Error('invalid turn');
      if (turn === this.turn || this.turns.get(turn)?.type === 'settled') return;
      if (this.turn) throw Error('overlapping turns');
      this.turn = turn;
      this.work = 'active';
      this.turnHasOutput = false;
    } else if (type === 'command_started' || type === 'command_finished') {
      if (!turn || turn !== this.turn || !/^[a-f0-9]{64}$/.test(event.item)) return;
      if (type === 'command_started') this.commands.add(event.item);
      else this.commands.delete(event.item);
    } else if (type === 'message') {
      if (!turn || !validId(event.item) || !/^[0-9a-f]{64}$/.test(event.digest)) throw Error('invalid message coordinate');
      if (turn === this.turn && event.digest !== EMPTY_DIGEST) this.turnHasOutput = true;
    } else if (type === 'permission') {
      if (!turn || turn !== this.turn || !validId(event.permission)) throw Error('unbound permission');
      if (this.permissions.has(event.permission) || this.answered.has(event.permission)) return;
      this.permissions.add(event.permission);
      if (this.work !== 'cancelling') this.work = 'blocked';
    } else if (type === 'withdrawn') {
      if (turn !== this.turn || !this.permissions.delete(event.permission)) return;
      this.answered.add(event.permission);
      if (!this.permissions.size && this.work === 'blocked') this.work = 'active';
    } else if (type === 'settled') {
      if (!turn || this.turns.get(turn)?.type === 'settled') return;
      if (turn !== this.turn && this.work !== 'starting_turn') return;
      const wasCancelling = this.work === 'cancelling';
      const wasFollow = Boolean(this.follow);
      const wasInitializing = this.initializing;
      const hadOutput = this.turnHasOutput;
      const unconfirmedContext = Boolean(this.context?.pending && this.context.pending.turn === turn && !this.context.pending.confirmed);
      if (this.follow) event = { ...event, followId: this.follow.id };
      if (event.refusal) {
        const tool = typeof event.refusal.tool === 'string' && event.refusal.tool ? event.refusal.tool : 'a tool';
        const declined = Boolean(event.refusal.declined);
        if (wasCancelling) {
          const { refusal: _drop, ...rest } = event;
          event = { ...rest, status: 'interrupted' };
          this.refusalStreak = 0;
        } else if (unconfirmedContext) {
          event = { ...event, refusal: { tool, declined, outcome: 'context' } };
        } else if (event.status === 'completed') {
          if (wasFollow || wasInitializing || this.comparisonVerifier) {
            event = { ...event, status: 'failed', refusal: { tool, declined, outcome: 'not_retried', ...(this.comparisonVerifier ? { comparisonVerifier: true } : {}) } };
          } else {
            this.refusalStreak += 1;
            if (this.refusalStreak <= 2) {
              event = { ...event, refusal: { tool, declined, outcome: 'recoverable', attempt: this.refusalStreak } };
            } else {
              event = { ...event, status: 'failed', refusal: { tool, declined, outcome: 'limit_reached', attempt: this.refusalStreak } };
            }
          }
        } else {
          const { refusal: _drop, ...rest } = event;
          event = rest;
          this.refusalStreak = 0;
        }
      } else {
        this.refusalStreak = 0;
      }
      if (event.status === 'completed' && !hadOutput && !event.refusal && !event.report
          && !event.missingReport && !event.missingContext && !wasCancelling && !unconfirmedContext) {
        event = { ...event, emptyOutput: true };
      }
      const pendingInput = this.journal.receipts.get(this.inflight);
      if (pendingInput?.op === 'steer' && pendingInput.turn === turn && pendingInput.outcome === 'uncertain') this.inflight = null;
      this.follow = null;
      this.initializing = false;
      this.turnHasOutput = false;
      this.checkController?.abort();
      this.checkController = null;
      this.turn = null;
      this.work = 'settled';
      this.commands.clear();
      this.permissions.clear();
      this.answered.clear();
    } else throw Error('unknown event');
    if (this.context) event = this.context.observe(event);
    const saved = this.journal.append(type, event);
    if (type === 'started' || type === 'settled') this.turns.set(turn, saved);
    return acceptance;
  }
}

module.exports = { Runtime };
