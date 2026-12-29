// Completion and check cards
import { tools, id, el, button, icon, ICON, prose, safeUrl, sentence } from './page.js';
import { data, sigs, thread, frozen, live } from './thread-data.js';
import { mergedArchiveAsk, archiveBusy, archiveWarningsNode, ARCHIVE_NOTE, doArchive } from './archive.js';
import { cardHasTerminal } from './chat.js';
import { cardErrors, pressing, copied, press, dismissCard, ownWords, head, seal, setAnswerFocus } from './card-actions.js';
import { savedLists, savedListTitle, savedListWords, savedListActions } from './cards-plan.js';
import { roundFolds, nextRoundWords } from './cards-progress.js';
import { render } from './refresh.js';

export const nextAsk = {}; // merged card id -> the "Keep going here" box is open

// A done-card line whose "Start a thread about it" link shows only on hover, or on a tapped
// (focused) line on touch. A tap that lands where the link was still faded only reveals it:
// the press counts only if the link was showing when the pointer went down.
function threadLinkRow(card, text) {
  const row = el('div', 'bullet'); row.tabIndex = 0;
  row.appendChild(el('span', 'bullet-text', text));
  let shownAtDown = false;
  const link = button('Start a thread about it', 'link', (ev) => {
    if (ev.detail !== 0 && !shownAtDown) return; // detail 0: keyboard activation
    press(live(card), 'start-thread', text);
  }, thread().archived);
  row.addEventListener('pointerdown', () => { shownAtDown = getComputedStyle(link).opacity === '1'; });
  row.appendChild(link);
  return row;
}

// ---- multi-repo pull requests ----
export const prNumber = (url) => (String(url).match(/\/pull\/(\d+)/) || [])[1] || '';
export const prLabel = (pr) => pr.repo + ' #' + prNumber(pr.pr_url);
// The repos of a done card known to be merged: by a merged notice, auto-merge's record, or the
// state the hub last read for the pull request (thread.pr_states, set while only some are merged).
export function mergedRepos(card) {
  const noticed = new Set(data.merged_pr_urls ?? data.cards.filter((c) => c.kind === 'merged').flatMap((c) => (c.prs || []).map((p) => p.pr_url)));
  const attempt = (thread().auto_merge_attempts || {})[card.head];
  const recorded = new Set((attempt && attempt.merged) || []);
  const states = thread().pr_states || {};
  return new Set((card.prs || []).filter((p) => noticed.has(p.pr_url) || recorded.has(p.repo) || states[p.pr_url] === 'MERGED').map((p) => p.repo));
}
// One row per pull request, in the order they are to be merged.
function prRows(card) {
  const merged = mergedRepos(card);
  const next = card.prs.findIndex((p) => !merged.has(p.repo));
  const list = el('ol', 'mr-prs');
  card.prs.forEach((pr, i) => {
    const done = merged.has(pr.repo);
    const closed = !done && String((thread().pr_states || {})[pr.pr_url]).toUpperCase() === 'CLOSED';
    const row = el('li', 'mr-pr');
    const top = el('div', 'mr-pr-top');
    const link = el('a');
    link.append(el('span', 'mr-pr-repo', pr.repo), document.createTextNode(' #' + prNumber(pr.pr_url) + ' \u2197'));
    link.href = safeUrl(pr.pr_url); link.target = '_blank'; link.rel = 'noopener';
    const status = done ? 'Merged' : closed ? 'Closed' : i === next ? 'Ready' : 'Waiting';
    const badge = el('span', 'badge ' + (closed ? 'bad' : status === 'Waiting' ? 'warn' : 'good'), (i + 1) + ' \u00b7 ' + status);
    if (closed) Object.assign(badge.style, { color: 'var(--bad-text)', borderColor: 'var(--bad)', background: 'var(--bad-bg)' });
    top.append(link, badge);
    // Every pull request passed the hub's readiness check before the card was accepted.
    const order = i === 0 ? 'Merge first' : 'After ' + card.prs[i - 1].repo;
    const detail = done ? 'Merged' : closed ? 'Closed on GitHub' : order + ' \u00b7 checks passed';
    row.append(top, el('div', 'mr-pr-detail', detail));
    list.appendChild(row);
  });
  return list;
}

export function drawNeeds(card, box) {
  box.classList.add('amber');
  head(box, 'Needs you', 'warn', card.title);
  if (card.reason === 'start_problem') {
    for (const line of card.lines || []) {
      box.appendChild(el('p', '', line.text));
      if (line.detail) box.appendChild(el('p', 'dim', line.detail));
      if (line.action === 'update' && !card.answered) box.appendChild(button('Update ' + (tools.find(t => t.provider === line.provider)?.displayName || line.provider), '', () => press(live(card), 'update', line.id), Boolean(pressing[card.id] || line.state === 'waiting' || line.state === 'updating')));
    }
  } else if (card.blocker_type === 'sign_in') {
    const body = el('div', 'md');
    body.appendChild(el('p', '', card.body));
    box.appendChild(body);
  } else {
    box.appendChild(prose('', card.body));
  }
  if ((card.items || []).length) {
    const ul = el('ul'); for (const i of card.items) ul.appendChild(el('li', '', i)); box.appendChild(ul);
  }
  // Only pane-backed sessions have a terminal to open.
  // One that no live session is held on (not blocking) can also be dismissed.
  if (card.system && !card.answered && (card.session || !card.blocking || card.auto_merge)) {
    const actions = el('div', 'actions');
    if (card.reason === 'start_problem') {
      actions.appendChild(button('Try again', 'primary', () => press(live(card), 'try-again'), Boolean(pressing[card.id])));
    } else if (card.reason === 'lead_restart') {
      actions.appendChild(button('Restart lead', 'primary', () => press(live(card), 'stop-and-restart'), Boolean(card.restarting || pressing[card.id] || archiveBusy() || thread().archived || frozen())));
    } else if (card.init_submit_id) {
      actions.appendChild(button('Stop and restart', 'primary', () => press(live(card), 'stop-and-restart'), thread().archived || frozen()));
    } else if (cardHasTerminal(card)) {
      const a = el('a', 'btn primary', 'Open terminal');
      a.href = '/wheelchair/app/terminal?name=' + encodeURIComponent(card.session) + (id ? '&thread=' + encodeURIComponent(id) : '');
      actions.appendChild(a);
    }
    if (!card.init_submit_id && (!card.blocking || card.auto_merge)) actions.appendChild(button('Dismiss', '', () => dismissCard(live(card)), thread().archived || Boolean(pressing[card.id])));
    if (actions.childNodes.length) box.appendChild(actions);
  }
  // A card a lead posted stays until it is settled. The user answers it with either
  // button, and the lead always replies, so nothing closes silently.
  if (!card.system && !card.answered) {
    const actions = el('div', 'actions');
    actions.appendChild(button('Keep going', 'primary', () => press(live(card), 'keep-going'), thread().archived));
    actions.appendChild(button('Talk about it', '', () => press(live(card), 'talk', card.title), thread().archived));
    box.appendChild(actions);
  }
}

export function drawMerged(card, box, off) {
  head(box, '', '', card.title);
  const actions = el('div', 'actions');
  // A multi-repo thread merged one pull request per changed repo.
  for (const pr of card.prs && card.prs.length ? card.prs : [{ pr_url: card.pr_url }]) {
    const link = el('a', 'btn go', pr.repo ? prLabel(pr) : 'Review pull request');
    link.prepend(icon(ICON.pr, 15));
    link.href = safeUrl(pr.pr_url); link.target = '_blank'; link.rel = 'noopener';
    actions.appendChild(link);
  }
  if (!off) {
    if (archiveBusy()) {
      actions.appendChild(button('Archiving\u2026', 'danger small', null, true));
      actions.appendChild(button('Keep it', 'small', null, true));
    } else if (mergedArchiveAsk[card.id]) {
      // The note and the hub's warnings sit together, just above the buttons that confirm them.
      const ask = el('div', 'archive-ask'); ask.appendChild(el('span', 'dim confirm-note', ARCHIVE_NOTE));
      const warnings = archiveWarningsNode(); if (warnings) ask.appendChild(warnings);
      box.appendChild(ask);
      const go = button('Confirm archive', 'danger small', doArchive); go.dataset.cardFocus = 'archive-confirm';
      actions.appendChild(go);
      const no = button('Cancel', 'small', () => {
        delete mergedArchiveAsk[card.id]; sigs.chat = null; render();
      }); no.dataset.cardFocus = 'archive-cancel';
      actions.appendChild(no);
    } else {
      const next = thread().next_round;
      if (next) actions.appendChild(el('span', 'next-round-line', next.state === 'starting' ? 'Next round: ' + next.title + ' is starting' : 'Next round: ' + next.title + ' \u00b7 ' + nextRoundWords(next)));
      if (next?.state !== 'starting' && thread().round_start && thread().round_start.allowed) {
        const going = button('Keep going here', savedLists().some((list) => list.saved === 'open') ? 'small' : 'small primary', () => {
          if (nextAsk[card.id]) delete nextAsk[card.id];
          else { nextAsk[card.id] = true; setAnswerFocus(card.id); }
          sigs.chat = null; render();
        }); going.dataset.cardFocus = 'keep-going';
        going.setAttribute('aria-expanded', String(Boolean(nextAsk[card.id] || card.next_text)));
        actions.appendChild(going);
      }
      actions.appendChild(button('Keep it', 'small', () => press(live(card), 'keep')));
      const first = button('Archive', 'danger small', () => {
        mergedArchiveAsk[card.id] = true; sigs.chat = null; render();
      }); first.dataset.cardFocus = 'archive';
      actions.appendChild(first);
    }
  }
  box.appendChild(actions);
  if (!off && !archiveBusy() && !mergedArchiveAsk[card.id]) {
    // A box already open stays until a round really begins, also once the lead has the saved one.
    if (thread().round_start?.allowed && (nextAsk[card.id] || card.next_text)) {
      if (thread().round_start.restart) box.appendChild(el('div', 'hint', sentence(thread().round_start.restart)));
      box.appendChild(ownWords(card, { placeholder: 'What do you want next?', label: 'What do you want next?', sendLabel: 'Send', sendClass: 'small primary', action: 'next-round', initial: card.next_text || '' }));
    }
    for (const list of savedLists()) {
      const sec = el('details', 'saved-later'); sec.dataset.list = list.id;
      const key = 'list:' + list.id; sec.open = roundFolds[key] !== false;
      sec.addEventListener('toggle', () => { roundFolds[key] = sec.open; });
      sec.appendChild(el('summary', '', savedListTitle(list)));
      sec.appendChild(el('div', 'saved-note dim', savedListWords(list)));
      const items = el('ul'); for (const b of list.bullets || []) items.appendChild(el('li', '', b.text));
      sec.appendChild(items);
      savedListActions(sec, list);
      if (cardErrors[list.id]) sec.appendChild(el('div', 'card-error', 'Could not send: ' + cardErrors[list.id]));
      box.appendChild(sec);
    }
  }
}

export function drawPackageDone(card, box) {
  head(box, card.abandoned ? 'Package stopped' : 'Package finished', 'green', card.title);
  const list = el('ul', 'package-shipped'); for (const item of card.shipped || []) list.appendChild(el('li', '', item)); box.appendChild(list);
  if (card.note) box.appendChild(prose('dim', card.note));
}

export function drawDone(card, box) {
  const multi = !!(card.prs && card.prs.length);
  if (multi) {
    box.classList.add('mr-done');
    box.append(el('div', 'eyebrow', '\u2713 Done'), el('h3', '', card.title));
  } else {
    const top = el('div', 'approval-head');
    top.appendChild(seal());
    top.appendChild(el('h3', '', card.title));
    box.appendChild(top);
  }
  const inset = el('div', 'done-body');
  if (card.note) inset.appendChild(prose('dim', card.note));
  // From the card alone: changing the thread's level never relabels an earlier done card.
  const checked = card.verification === 'quick' ? ['Quick-checked', 'One verifier checked the build, tests and main request. No post-done agent check.']
    : card.verification === 'skip' ? ['Verification skipped', 'No verification or post-done agent check was run.'] : null;
  if (checked) {
    const status = el('div', 'done-status');
    status.append(el('strong', '', checked[0]), el('span', '', checked[1]));
    inset.appendChild(status);
  }
  if (multi) inset.appendChild(prRows(card));
  inset.appendChild(el('div', 'eyebrow', 'What you can do now'));
  for (const c of card.can_do || []) {
    inset.appendChild(threadLinkRow(card, c));
  }
  if ((card.left_as_is || []).length) {
    const left = el('div', 'left-as-is');
    left.appendChild(el('div', 'eyebrow', multi ? 'Left as is' : 'Left as is · ' + card.left_as_is.length + (card.left_as_is.length === 1 ? ' thing' : ' things')));
    for (const l of card.left_as_is) {
      left.appendChild(threadLinkRow(card, l));
    }
    inset.appendChild(left);
  }
  if (!multi) {
    const a = el('div', 'actions');
    const link = el('a', 'btn go', 'Review pull request');
    link.prepend(icon(ICON.pr, 15));
    link.href = safeUrl(card.pr_url); link.target = '_blank'; link.rel = 'noopener';
    a.appendChild(link); inset.appendChild(a);
  }
  box.appendChild(inset);
}

export function drawPostVerify(card, box) {
  const running = card.state === 'running' && !card.retracted_at;
  box.classList.add(running ? 'post-verify-running' : 'post-verify-settled');
  const eyebrow = el('div', 'eyebrow');
  if (running) { const dot = el('span', 'post-verify-dot'); dot.setAttribute('aria-hidden', 'true'); eyebrow.appendChild(dot); }
  eyebrow.appendChild(document.createTextNode('Post-verification'));
  box.appendChild(eyebrow);
  if (!card.retracted_at || card.state === 'finished' || card.state === 'skipped') box.appendChild(el('h3', '', 'Post-verification ' + (running ? 'running' : card.state)));
  if (running) {
    box.appendChild(el('p', 'post-verify-copy', 'An agent is trying the “Check it yourself” steps. Done is waiting for it to finish.'));
    const actions = el('div', 'actions post-verify-actions');
    actions.appendChild(button(pressing[card.id] ? 'Skipping…' : 'Skip', '', () => press(live(card), 'skip'), thread().archived || Boolean(pressing[card.id])));
    actions.appendChild(el('span', 'post-verify-hint', 'Skip the check and mark Done now.'));
    box.appendChild(actions);
  }
}

export function drawCheck(card, box, off) {
  box.appendChild(el('h3', '', 'Check it yourself'));
  box.appendChild(el('div', 'check-update', card.update));
  const steps = card.steps || [];
  const ol = el('ol', 'check-steps');
  steps.forEach((s, i) => {
    const li = el('li', 'check-step');
    li.appendChild(el('span', 'check-where', s.where === 'machine' ? 'On the machine' : 'In the app'));
    li.appendChild(el('div', 'check-do', s.do));
    if (s.command) {
      const wrap = el('div', 'check-cmd');
      wrap.appendChild(el('pre', 'check-pre', s.command));
      const clip = typeof navigator !== 'undefined' && navigator.clipboard;
      if (clip && typeof clip.writeText === 'function') {
        const key = card.id + ':' + i;
        wrap.appendChild(button(copied[key] ? 'Copied' : 'Copy', 'small', async () => {
          try { await navigator.clipboard.writeText(s.command); } catch (e) { return; }
          copied[key] = true; sigs.chat = null; render();
          setTimeout(() => { delete copied[key]; sigs.chat = null; render(); }, 2000);
        }));
      }
      li.appendChild(wrap);
    }
    const see = el('div', 'check-see');
    see.appendChild(el('span', 'check-see-label', 'You should see:'));
    see.appendChild(document.createTextNode(' ' + s.see));
    li.appendChild(see);
    if (s.agent === 'not-tried') li.appendChild(el('div', 'dim check-note', 'Not tried by an agent: ' + s.note));
    else if (s.agent === 'broken') li.appendChild(el('div', 'check-note check-broken', "An agent tried this and it didn't work: " + s.note));
    ol.appendChild(li);
  });
  box.appendChild(ol);
  // Same rule as the hub's currentDone: not retracted, and strictly after the import cutoff.
  const cutoff = thread().imported && thread().imported.at;
  const curDone = [...data.cards].reverse().find((c) => c.kind === 'done' && !c.retracted_at
    && (!cutoff || Date.parse(c.created_at || c.at) > Date.parse(cutoff)));
  if (steps.some((s) => s.agent === 'broken') && !off && (typeof card.check_current === 'boolean' ? card.check_current : curDone && curDone.head === card.head)) {
    const a = el('div', 'actions');
    a.appendChild(button('Fix it now', 'primary', () => press(live(card), 'fix')));
    a.appendChild(button('Leave it', '', () => press(live(card), 'leave')));
    box.appendChild(a);
  }
}
