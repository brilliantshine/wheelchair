// Permission and command cards
import { el, button, icon, ICON } from './page.js';
import { thread, frozen, live } from './thread-data.js';
import { privateSecretSending, privateSecretCopied, privateSecretPress, copyPrivateSecretCode, formatPrivateExpiry, openPrivateSecretForm, openPrivateEntry, buildPrivateEntryPanel } from './private-entry.js';
import { cardErrors, declining, commandAsk, commandSending, sudoPress, commandPress, askToRun, press, head } from './card-actions.js';
import { keyName } from './cards.js';

export function drawReach(card, box, off) {
  head(box, 'Talk to another thread', card.answered ? '' : 'warn');
  const h = el('h3', '');
  const seg = card.target_project ? keyName(card.target_project) : '';
  h.append(document.createTextNode("Let this thread's lead talk to the lead of "),
    el('strong', '', card.target_title || ''), document.createTextNode(' (' + seg + ')?'));
  box.appendChild(h);
  if (card.why) box.appendChild(el('div', 'fits', card.why));
  const a = el('div', 'actions');
  for (const [value, label] of [['allow', 'Allow'], ["don't allow", "Don't allow"]]) {
    const pk = card.answered && card.answered_value === value && !card.allow_failed;
    const b = button(label, (pk ? 'picked' : ''), () => press(live(card), 'picked', value), off);
    b.dataset.option = value;
    if (pk) b.prepend(icon(ICON.check, 12), document.createTextNode(' '));
    a.appendChild(b);
  }
  box.appendChild(a);
}

export function drawPermit(card, box, off) {
  head(box, 'Push to a pull request', card.answered ? '' : 'warn');
  const h = el('h3', '');
  h.append(document.createTextNode('Let this thread push its fix to '), el('strong', '', card.pr_author || ''),
    document.createTextNode("'s pull request #" + card.pr_number + ': ' + (card.pr_title || '') + '?'));
  box.appendChild(h);
  if (card.why) box.appendChild(el('div', 'fits', card.why));
  if (card.head_branch) box.appendChild(el('small', 'fits', 'Branch: ' + card.head_branch));
  const a = el('div', 'actions');
  for (const [value, label] of [['allow', 'Allow'], ["don't allow", "Don't allow"]]) {
    const pk = card.answered && card.answered_value === value && !card.allow_failed;
    const b = button(label, (pk ? 'picked' : ''), () => press(live(card), 'picked', value), off);
    b.dataset.option = value;
    if (pk) b.prepend(icon(ICON.check, 12), document.createTextNode(' '));
    a.appendChild(b);
  }
  box.appendChild(a);
}

export function drawSudo(card, box) {
  const state = card.state || 'waiting';
  box.dataset.state = state;
  head(box, 'Run a command as root', state === 'waiting' ? 'warn' : '');
  if ((card.editable || []).length) {
    const warn = el('div', 'sudo-editable');
    warn.appendChild(el('p', '', 'An agent could change these files before this runs:'));
    const ul = el('ul');
    for (const f of card.editable) ul.appendChild(el('li', '', f));
    warn.appendChild(ul); box.appendChild(warn);
  }
  box.appendChild(el('pre', 'sudo-command', card.command));
  const facts = el('div', 'sudo-facts');
  facts.appendChild(el('div', 'eyebrow', 'What it does'));
  facts.appendChild(el('p', '', card.does));
  facts.appendChild(el('div', 'eyebrow', 'Why'));
  facts.appendChild(el('p', '', card.why));
  box.appendChild(facts);
  if (card.retracted_at) {
    // The withdrawal tag below replaces the sudo state and its controls.
  } else if (state === 'waiting') {
    const actions = el('div', 'actions');
    if (/^https:\/\//.test(String(card.url))) {
      const open = el('a', 'btn primary', 'Open to run');
      open.href = card.url; open.target = '_blank'; open.rel = 'noopener noreferrer';
      actions.appendChild(open);
    }
    const pending = Boolean(declining[card.id]);
    actions.appendChild(button(pending ? 'Declining…' : 'Decline', 'danger', () => sudoPress(live(card), 'decline'), pending || thread().archived));
    actions.appendChild(button('Talk about it', '', () => sudoPress(live(card), 'talk', 'sudo request'), pending || thread().archived));
    box.appendChild(actions);
  } else if (state === 'running') {
    box.appendChild(el('p', 'sudo-outcome', 'Running…'));
  } else {
    const result = el('div', 'sudo-result sudo-' + state);
    if (state === 'ran') {
      result.appendChild(el('p', 'sudo-outcome' + (card.exit_code === 0 ? '' : ' bad'), 'Ran: exit ' + card.exit_code));
      if (card.output) result.appendChild(el('pre', 'sudo-output', card.output));
      if (card.truncated) result.appendChild(el('p', 'dim sudo-cut', 'Output cut'));
    } else if (state === 'declined') {
      result.appendChild(el('p', 'sudo-outcome', 'Declined'));
    } else if (state === 'expired') {
      result.appendChild(el('p', 'sudo-outcome', 'Expired'));
    } else if (state === 'cancelled') {
      result.appendChild(el('p', 'sudo-outcome', 'Cancelled'));
    } else {
      result.appendChild(el('p', 'sudo-outcome bad', 'Failed: ' + (card.reason || 'no reason given')));
    }
    box.appendChild(result);
  }
}

export function drawCommand(card, box) {
  const state = card.state || 'waiting';
  box.dataset.state = state;
  head(box, 'Run a command', state === 'waiting' || state === 'starting' ? 'warn' : '');
  box.appendChild(el('pre', 'sudo-command', card.command));
  const facts = el('div', 'sudo-facts');
  facts.appendChild(el('div', 'eyebrow', 'What it does'));
  facts.appendChild(el('p', '', card.does));
  facts.appendChild(el('div', 'eyebrow', 'Why'));
  facts.appendChild(el('p', '', card.why));
  box.appendChild(facts);
  if (card.retracted_at) {
    // The withdrawal tag below replaces the state and its controls.
  } else if (state === 'waiting') {
    const actions = el('div', 'actions');
    const sending = commandSending[card.id];
    const closed = Boolean(sending) || thread().archived;
    if (commandAsk[card.id] && !sending) {
      actions.appendChild(el('span', 'command-ask', 'Run it now?'));
      actions.appendChild(button('Yes, run it', 'primary', () => commandPress(live(card), 'run'), closed));
      actions.appendChild(button('Cancel', '', () => askToRun(card, false), closed));
    } else {
      actions.appendChild(button(sending === 'run' ? 'Starting…' : 'Run', 'primary', () => askToRun(card, true), closed));
      actions.appendChild(button(sending === 'decline' ? 'Declining…' : 'Decline', 'danger', () => commandPress(live(card), 'decline'), closed));
      actions.appendChild(button('Talk about it', '', () => commandPress(live(card), 'talk'), closed));
    }
    box.appendChild(actions);
  } else if (state === 'starting') {
    box.appendChild(el('p', 'sudo-outcome', !cardErrors[card.id] && card.starting_fresh ? 'Starting…' : "Couldn't confirm it started"));
    const actions = el('div', 'actions');
    const sending = commandSending[card.id];
    const closed = Boolean(sending) || thread().archived;
    actions.appendChild(button(sending === 'run' ? 'Checking…' : 'Try again', 'primary', () => commandPress(live(card), 'run'), closed));
    actions.appendChild(button(sending === 'decline' ? 'Declining…' : 'Decline', 'danger', () => commandPress(live(card), 'decline'), closed));
    actions.appendChild(button('Talk about it', '', () => commandPress(live(card), 'talk'), closed));
    box.appendChild(actions);
  } else if (state === 'running') {
    const sending = commandSending[card.id];
    const stopping = Boolean(card.cancelling) || sending === 'stop' || sending === 'refreshing-stop';
    const closed = stopping || Boolean(sending) || thread().archived;
    box.appendChild(el('p', 'sudo-outcome', stopping ? 'Stopping…' : 'Running…'));
    const actions = el('div', 'actions');
    actions.appendChild(button(stopping ? 'Stopping…' : 'Stop', 'danger', () => commandPress(live(card), 'stop'), closed));
    box.appendChild(actions);
    if (card.output) box.appendChild(el('pre', 'sudo-output', card.output));
    if (card.truncated) box.appendChild(el('p', 'dim sudo-cut', 'Output cut'));
  } else {
    const result = el('div', 'sudo-result');
    if (state === 'ran') {
      result.appendChild(el('p', 'sudo-outcome' + (card.exit_code === 0 ? '' : ' bad'), 'Ran: exit ' + card.exit_code));
    } else if (state === 'declined') {
      result.appendChild(el('p', 'sudo-outcome', 'Declined'));
    } else if (state === 'expired') {
      result.appendChild(el('p', 'sudo-outcome', 'Expired'));
    } else if (state === 'cancelled') {
      result.appendChild(el('p', 'sudo-outcome', 'Cancelled'));
    } else {
      result.appendChild(el('p', 'sudo-outcome bad', 'Failed: ' + (card.reason || 'no reason given')));
    }
    if (state !== 'declined' && state !== 'expired' && card.output) result.appendChild(el('pre', 'sudo-output', card.output));
    if (state !== 'declined' && state !== 'expired' && card.truncated) result.appendChild(el('p', 'dim sudo-cut', 'Output cut'));
    box.appendChild(result);
  }
}

export function drawPrivateSecret(card, box) {
  const d = (card.data && typeof card.data === 'object') ? card.data : card;
  const state = d.state || card.state || 'unavailable';
  box.dataset.state = state;
  const toolName = d.tool_label || d.tool_id || 'Approved tool';
  const opName = d.operation_label || d.operation_id || '';
  const hostName = d.origin || d.host || '';
  const machineName = d.machine || '';

  if (card.retracted_at || state === 'expired' || state === 'cancelled' || state === 'unconfirmed' || state === 'cancelling') {
    box.classList.add('card-expired');
    const row = el('div', 'row-between');
    row.appendChild(el('span', 'eyebrow', 'Private secret request'));
    const badgeText = card.retracted_at ? 'Withdrawn'
      : state === 'cancelling' ? 'Cancelling…'
      : state === 'expired' ? 'Expired (1h)'
      : state === 'cancelled' ? 'Cancelled'
      : 'Unconfirmed';
    row.appendChild(el('span', 'badge', badgeText));
    box.appendChild(row);
    const metaParts = [toolName, hostName, machineName].filter(Boolean);
    if (metaParts.length) {
      const meta = el('div', 'expired-meta');
      meta.appendChild(el('strong', '', metaParts[0]));
      if (metaParts.length > 1) meta.appendChild(document.createTextNode(' · ' + metaParts.slice(1).join(' · ')));
      box.appendChild(meta);
    }
    if (d.reason) box.appendChild(el('div', 'blocked-note', d.reason));
    return;
  }

  if (state === 'unavailable' || state === 'blocked' || state === 'refused') {
    box.classList.add('card-blocked');
    const row = el('div', 'row-between');
    row.appendChild(el('span', 'eyebrow bad', 'Private entry unavailable'));
    const status = (state === 'blocked' || (state === 'refused' && d.reason_code === 'approval_required'))
      ? 'Needs owner approval'
      : state === 'refused'
        ? (d.reason_code === 'stale_revision' ? 'Stale revision' : d.reason_code === 'invalid_operation' ? 'Invalid operation' : 'Refused')
        : 'Unavailable';
    row.appendChild(el('span', 'badge bad', status));
    box.appendChild(row);
    const destParts = [toolName, hostName, opName, machineName].filter(Boolean);
    if (destParts.length) box.appendChild(el('div', 'blocked-dest', destParts.join(' · ')));
    const note = d.reason || ((state === 'blocked' || d.reason_code === 'approval_required')
      ? 'Approve this destination on your trusted private-entry page before collecting a secret.'
      : 'The private-entry service is unavailable right now. No request code was issued.');
    box.appendChild(el('div', 'blocked-note', note));
    return;
  }

  if (state === 'supplied') {
    box.classList.add('card-after');
    const row = el('div', 'after-row');
    row.appendChild(el('span', 'eyebrow good', 'Private secret request'));
    row.appendChild(el('span', 'badge good', 'Supplied · status only'));
    box.appendChild(row);
    box.appendChild(el('div', 'after-title', d.why || toolName));
    const sub = el('div', 'after-sub');
    const codeParts = [toolName, hostName, machineName, opName].filter(Boolean);
    codeParts.forEach((part, idx) => {
      if (idx > 0) sub.appendChild(document.createTextNode(' · '));
      sub.appendChild(el('code', '', part));
    });
    const hasKnownGrant = typeof d.grant_expires_at === 'number' && Number.isFinite(d.grant_expires_at) && d.grant_expires_at > Date.now();
    if (hasKnownGrant) {
      sub.appendChild(document.createTextNode('. Available up to 8h, or until restart/removal.'));
    }
    box.appendChild(sub);
    return;
  }

  // state === 'waiting'
  box.classList.add('card-secret');
  const row = el('div', 'row-between');
  row.appendChild(el('span', 'eyebrow warn', 'Enter a secret privately'));
  row.appendChild(el('span', 'badge good', 'Owner-approved'));
  box.appendChild(row);
  box.appendChild(el('h3', '', d.why || toolName));

  const grid = el('div', 'facts-grid');
  const addFact = (label, val) => {
    if (!val) return;
    const cell = el('div');
    cell.appendChild(el('div', 'fact-label', label));
    cell.appendChild(el('div', 'fact-val', val));
    grid.appendChild(cell);
  };
  addFact('Tool', toolName);
  addFact('Machine', machineName);
  if (hostName) addFact('API destination', hostName);
  if (opName) addFact('Allowed op', opName);
  if (grid.childNodes.length) box.appendChild(grid);

  const pePanel = buildPrivateEntryPanel(card, 'pe');
  if (d.code && pePanel.savedOrigin && !pePanel.formOpen && pePanel.box) {
    const pairRow = el('div', 'code-entry-row');
    const codeBox = el('div', 'code-box');
    const left = el('div');
    left.appendChild(el('div', 'fact-label', 'Request code'));
    left.appendChild(el('div', 'req-code', d.code));
    codeBox.append(left, el('span', 'req-exp', formatPrivateExpiry(d.expires_at)));
    pairRow.append(codeBox, pePanel.box);
    box.appendChild(pairRow);
  } else {
    if (d.code) {
      const codeBox = el('div', 'code-box');
      const left = el('div');
      left.appendChild(el('div', 'fact-label', 'Request code'));
      left.appendChild(el('div', 'req-code', d.code));
      codeBox.append(left, el('span', 'req-exp', formatPrivateExpiry(d.expires_at)));
      box.appendChild(codeBox);
    }
    if (pePanel.box) box.appendChild(pePanel.box);
  }

  if (pePanel.savedOrigin && !pePanel.formOpen) {
    box.appendChild(el('div', 'directions', 'Opens your private-entry page in a new tab. Sign in there and enter this code. The thread and agent receive status only.'));
  } else if (!pePanel.eligible) {
    box.appendChild(el('div', 'directions', 'Open your trusted private-entry bookmark, sign in, and enter this code. The thread and agent receive status only.'));
  }

  const actions = el('div', 'actions');
  const sending = privateSecretSending[card.id];
  const closed = Boolean(sending) || thread().archived || frozen();
  const copyLabel = privateSecretCopied[card.id] ? 'Copied' : 'Copy request code';
  if (pePanel.savedOrigin && !pePanel.formOpen) {
    const openTarget = { cardId: card.id, machine: d.machine, code: d.code, raw: pePanel.savedRaw, origin: pePanel.savedOrigin };
    const openBtn = button('Open private entry', 'primary', () => openPrivateEntry(openTarget), closed);
    openBtn.dataset.privateEntryControl = 'open';
    actions.appendChild(openBtn);
    actions.appendChild(button(copyLabel, '', () => copyPrivateSecretCode(live(card), d.code), closed || !d.code));
  } else {
    actions.appendChild(button(copyLabel, pePanel.formOpen ? '' : 'primary', () => copyPrivateSecretCode(live(card), d.code), closed || !d.code));
    if (pePanel.eligible && !pePanel.formOpen) {
      const setupTarget = { cardId: card.id, machine: d.machine, code: d.code };
      const setupBtn = button('Set up private entry', '', () => openPrivateSecretForm(setupTarget, 'setup'), closed);
      setupBtn.dataset.privateEntryControl = 'setup';
      actions.appendChild(setupBtn);
    }
  }
  if (pePanel.eligible) box.dataset.privateEntryCard = card.id;
  actions.appendChild(button(sending === 'decline' ? 'Declining…' : 'Decline', 'danger', () => privateSecretPress(live(card), 'decline'), closed));
  actions.appendChild(button(sending === 'talk' ? 'Sending…' : 'Talk about it', '', () => privateSecretPress(live(card), 'talk'), closed));
  box.appendChild(actions);
}
