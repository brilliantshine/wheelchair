// Round and progress cards
import { pinnedEl, chatEl, el, button, icon, prose, safeUrl, sentence } from './page.js';
import { thread, live } from './thread-data.js';
import { pressing, press } from './card-actions.js';
import { deferredLabel } from './cards-plan.js';
import { prNumber, prLabel } from './cards-finish.js';
import { render } from './refresh.js';

export const roundFolds = {}; // which earlier-round folds the user opened, kept through redraws
export let progressOpen = false, chatProgressOpen = {}, gapProgressOpen = false, chatGapProgressOpen = {}, pinnedGapDetails = {}, chatGapDetails = {};

export function progressWords(card) {
  const review = card.stage === 'review';
  const label = review ? (card.phase === 'clean' ? 'Plan reviewed' : 'Reviewing plan')
    : (card.phase === 'clean' ? 'Verified' : 'Verifying');
  let text = (review ? 'pass ' : 'attempt ') + card.pass + ' · ';
  if (card.phase === 'checking') text += review ? 'reviewers reading' : 'checking';
  else if (card.phase === 'fixing') text += review
    ? card.found + ' found, ' + card.fixed + ' resolved'
    : card.found + ' gaps, ' + card.fixed + ' fixed';
  else text += 'passed' + (review && card.found !== undefined ? ', ' + card.found + ' resolved' : '');
  if (!review && (card.machines || []).length) text += ' · ' + card.machines.join(', ');
  return { label, text };
}

// ---- rounds, the saved next round and the saved lists ----
export const roundName = (round) => 'Round ' + round.n + (round.title ? ': ' + round.title : '');
export function nextRoundWords(next) {
  if (next.state === 'waiting') return next.reason ? sentence(next.reason) : 'Starts when the pull request merges';
  if (next.state === 'starting') return 'Starting';
  return next.state === 'restart' ? 'Restart the lead to begin' : 'Not started yet: ' + next.reason;
}

export function drawRound(card, box) {
  box.appendChild(el('div', 'ctx round-divider', roundName(card)));
  const was = card.previous;
  if (was) {
    const line = el('details', 'round-reminder'); line.dataset.fold = 'round:' + card.id;
    line.open = Boolean(roundFolds[line.dataset.fold]);
    line.addEventListener('toggle', () => { roundFolds[line.dataset.fold] = line.open; });
    line.appendChild(el('summary', '', [roundName(was), was.done && was.done.title,
      ...was.prs.map((pr) => (pr.repo ? prLabel(pr) : 'PR #' + prNumber(pr.pr_url)) + ' \u2197')].filter(Boolean).join(' \u00b7 ')));
    const body = el('div', 'round-reminder-body');
    if (was.done && was.done.can_do.length) {
      const list = el('ul');
      for (const item of was.done.can_do) { const li = el('li'); li.appendChild(prose('', item)); list.appendChild(li); }
      body.appendChild(list);
    }
    if (was.done && was.done.note) body.appendChild(prose('dim', was.done.note));
    for (const pr of was.prs) {
      const a = el('a', '', (pr.repo ? pr.repo + ' \u00b7 ' : '') + 'Pull request #' + prNumber(pr.pr_url) + ' \u2197');
      a.href = safeUrl(pr.pr_url); a.target = '_blank'; a.rel = 'noopener'; body.appendChild(a);
    }
    line.appendChild(body); box.appendChild(line);
  }
}

export function drawNextRound(card, box, off, inPinned) {
  box.classList.add('card-progress');
  const next = thread().next_round;
  box.appendChild(el('span', 'progress-label', 'Next round: ' + card.title));
  // The pin says where it stands; the chat keeps a plain record of it.
  if (!inPinned) { if (!off) box.appendChild(el('span', 'progress-text', 'Saved')); return; }
  if (!off && next && next.card === card.id) {
    box.appendChild(el('span', 'progress-text', nextRoundWords(next)));
    if (next.base?.length) {
      const from = el('span', 'progress-text next-base', 'Starts from ');
      next.base.forEach((branch, i) => { if (i) from.append(', '); from.append(el('code', '', branch)); });
      box.appendChild(from);
    }
    box.appendChild(el('span', 'grow'));
    if (next.removable) box.appendChild(button('Remove', 'small', () => press(live(card), 'removed'), pressing[card.id]));
  }
}

export function drawProgress(card, box, inPinned) {
  box.classList.toggle('amber', Boolean(card.choice_waiting));
  const staged = card.stage === 'review' || card.stage === 'verify';
  const hasTasks = !staged && Array.isArray(card.tasks) && card.tasks.length > 0;
  const hasGaps = card.stage === 'verify' && card.phase !== 'checking' && Array.isArray(card.gaps) && card.gaps.length > 0;
  const expandable = hasTasks || hasGaps;
  const summary = expandable ? el('div', 'progress-head') : box;
  const open = hasGaps ? (inPinned ? gapProgressOpen : Boolean(chatGapProgressOpen[card.id])) : (inPinned ? progressOpen : Boolean(chatProgressOpen[card.id])); if (expandable) box.classList.add('has-tasks', ...(open ? ['is-open'] : []));
  summary.appendChild(el('span', 'dotmark blue'));
  const words = staged ? progressWords(card) : null;
  summary.appendChild(el('strong', 'progress-label', staged ? words.label : 'Building'));
  const total = Math.max(0, Number(card.total) || 0);
  const done = Math.max(0, Math.min(total, Number(card.done) || 0));
  if (!staged && total && total <= 24) {
    const bar = el('div', 'segs');
    for (let i = 0; i < total; i += 1) bar.appendChild(el('span', i < done ? 'on' : ''));
    summary.appendChild(bar);
  }
  summary.appendChild(el('span', 'progress-text', staged ? words.text : card.done + ' of ' + card.total + ' tasks done'
    + ((card.machines || []).length ? ' · ' + card.machines.join(', ') : '')));
  summary.appendChild(el('span', 'grow'));
  if (card.choice_waiting) summary.appendChild(el('span', 'ready-no choice-pill', 'choice for you'));
  if (expandable) {
    const toggleProgress = () => {
      const find = () => inPinned ? pinnedEl.querySelector('.progress-toggle') : chatEl.querySelector('[data-key="card:' + CSS.escape(card.id) + '"] .progress-toggle');
      const focused = document.activeElement === find();
      if (hasGaps) { if (inPinned) gapProgressOpen = !gapProgressOpen; else chatGapProgressOpen[card.id] = !chatGapProgressOpen[card.id]; }
      else if (inPinned) progressOpen = !progressOpen; else chatProgressOpen[card.id] = !chatProgressOpen[card.id];
      render({ keepPlace: !inPinned }); if (focused) find()?.focus({ preventScroll: true });
    };
    const toggle = button('', 'progress-toggle', toggleProgress);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', hasGaps ? (open ? 'Hide gaps' : 'Show gaps') : (open ? 'Hide build tasks' : 'Show build tasks'));
    const listId = 'progress-' + (hasGaps ? 'gaps' : 'tasks') + (inPinned ? '-pin' : '-chat-' + card.id); toggle.setAttribute('aria-controls', listId);
    toggle.appendChild(icon('M6 9l6 6 6-6', 16));
    summary.appendChild(toggle);
    summary.addEventListener('click', (e) => { if (!e.target.closest('button')) toggleProgress(); });
    box.appendChild(summary); const list = el('ul', 'progress-tasks'); list.id = listId;
    list.setAttribute('role', 'list'); list.hidden = !open;
    if (hasGaps) {
      list.classList.add('progress-gaps');
      const labels = { fixing: 'Being fixed', fixed: 'Fixed', rare: 'Set aside as too rare', deferred: deferredLabel({ mode: 'two-part' }), waiting: 'Waiting on you', left: 'Left as is' };
      const marks = { fixing: '●', fixed: '✓', rare: '○', deferred: '○', waiting: '○', left: '○' };
      for (const gap of card.gaps) {
        const row = el('li', 'progress-gap'); row.dataset.gapId = gap.id; row.dataset.outcome = gap.outcome;
        const top = el('div', 'progress-gap-top');
        const mark = el('span', 'progress-gap-mark', marks[gap.outcome]); mark.setAttribute('aria-hidden', 'true');
        top.append(mark, el('span', 'progress-gap-summary', gap.summary), el('span', 'progress-gap-status', labels[gap.outcome]));
        row.appendChild(top);
        const state = inPinned ? pinnedGapDetails : chatGapDetails;
        const detailOpen = Boolean(state[card.id] && Object.hasOwn(state[card.id], gap.id) && state[card.id][gap.id]);
        const detailId = listId + '-detail-' + encodeURIComponent(gap.id);
        const disclosure = button(detailOpen ? 'Hide checker’s wording' : 'Show checker’s wording', 'progress-gap-disclosure', () => {
          const focused = document.activeElement === disclosure;
          state[card.id] = { ...state[card.id], [gap.id]: !detailOpen };
          render({ keepPlace: !inPinned });
          if (focused) document.querySelector('#' + CSS.escape(detailId))?.previousElementSibling?.focus({ preventScroll: true });
        });
        disclosure.setAttribute('aria-expanded', String(detailOpen));
        disclosure.setAttribute('aria-controls', detailId);
        disclosure.prepend(icon('M6 9l6 6 6-6', 16));
        const detail = el('div', 'progress-gap-detail', gap.detail); detail.id = detailId; detail.hidden = !detailOpen;
        row.append(disclosure, detail); list.appendChild(row);
      }
      box.appendChild(list);
      return;
    }
    const labels = { done: 'Done', in_progress: 'In progress', pending: 'Waiting', blocked: 'Blocked' };
    const marks = { done: '✓', in_progress: '●', pending: '○', blocked: '!' };
    for (const task of card.tasks) {
      const row = el('li', 'progress-task'); row.dataset.taskId = task.id; row.dataset.status = task.status;
      const mark = el('span', 'progress-task-icon', marks[task.status]); mark.setAttribute('aria-hidden', 'true');
      row.append(mark, el('span', 'progress-task-id', task.id), el('span', 'progress-task-title', task.title),
        el('span', 'progress-task-status', labels[task.status]));
      list.appendChild(row);
    }
    const note = el('p', 'progress-task-note', 'In progress includes tasks awaiting review or checks.');
    note.hidden = !open;
    box.append(list, note);
  }
}
