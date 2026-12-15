(function () {
  'use strict';
  // The conversation pop-up: a floating button on every app page (nav.js says which conversations
  // this page offers: the assistant, and on a project thread's page that project's lead), opening
  // one of them in a sheet (under 900px) or a side panel, with a switch when there are two. It
  // reads the same chat route and posts to the same messages, restart and card press routes as the
  // thread page, including context and card answers.
  const API = '/wheelchair/api';
  if (window.WCPopup) return;
  const OFF = { assistant: 'the assistant is off', lead: 'project leads are off' };
  const conversations = {};   // 'lead' and 'assistant': those offered on this page
  let cur = null;             // the one shown and sent to
  let picked = false;         // the user used the switch
  let gone = false;
  let convSeq = 0;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  // Seen state and drafts are per conversation; the thread page writes the same keys.
  function getSeen(c) { try { return localStorage.getItem('wc-seen:' + c.thread) || ''; } catch (e) { return ''; } }
  function setSeen(c, at) {
    try { if (at && at > getSeen(c)) localStorage.setItem('wc-seen:' + c.thread, at); } catch (e) { /* this page only */ }
  }
  function guardApi() { return window.wcCredentialGuard || { containsCredential: () => false, stripCredentials: (s) => String(s || '') }; }
  function hasCredential(text) { return guardApi().containsCredential(text); }
  function stripCredentials(text) { return guardApi().stripCredentials(text); }
  function makeDraftWarn({ onClear, onStrip, clearLabel = 'Clear box', stripLabel = 'Request private entry', bodyText = 'Clear the box and request private entry for an approved tool instead.' } = {}) {
    const box = el('div', 'wc-asst-cred-warn');
    box.setAttribute('role', 'alert');
    box.append(el('div', 'wc-asst-cred-warn-head', 'Looks like an API key — not saved as draft'));
    box.append(el('div', 'wc-asst-cred-warn-body', bodyText));
    const actions = el('div', 'wc-asst-cred-warn-actions');
    if (onClear) { const b = el('button', '', clearLabel); b.type = 'button'; b.addEventListener('click', onClear); actions.append(b); }
    if (onStrip) { const b = el('button', '', stripLabel); b.type = 'button'; b.addEventListener('click', onStrip); actions.append(b); }
    if (actions.childNodes.length) box.append(actions);
    return box;
  }
  function getDraft(c) {
    if (!c || !c.thread) return '';
    try {
      const v = localStorage.getItem('wc-draft:thread:' + c.thread) || '';
      const safe = stripCredentials(v);
      if (safe !== v) localStorage.setItem('wc-draft:thread:' + c.thread, safe);
      return safe;
    } catch (e) { return ''; }
  }
  function setDraft(c, text) {
    if (!c) return;
    text = stripCredentials(text);
    c.draft = text;
    if (!c.thread) return;
    try { if (text) localStorage.setItem('wc-draft:thread:' + c.thread, text); else localStorage.removeItem('wc-draft:thread:' + c.thread); }
    catch (e) { /* this page only */ }
  }
  const nameOf = (c) => (c.kind === 'lead' ? c.project.name + ' lead' : 'Assistant');
  const threadApi = (c) => API + '/threads/' + encodeURIComponent(c.thread);
  const threadUrl = (c) => '/wheelchair/app/thread?id=' + encodeURIComponent(c.thread);
  const time = (s) => { const t = Date.parse(s); return Number.isFinite(t) ? t : 0; };

  // ---- the button ----
  const button = el('button', 'wc-asst-float', '');
  button.type = 'button';
  const buttonText = el('span', 'wc-asst-label');
  const icon = el('span', 'wc-asst-icon', '✦'); icon.setAttribute('aria-hidden', 'true');
  button.append(icon, buttonText);
  const dot = el('span', 'wc-asst-unread'); dot.hidden = true; button.append(dot);

  // ---- the panel ----
  const shade = el('div', 'wc-asst-shade'); shade.hidden = true;
  const panel = el('section', 'wc-asst-panel'); panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  const head = el('div', 'wc-asst-head');
  const title = el('div', 'wc-asst-title');
  const heading = el('h1'), meta = el('div', 'wc-asst-meta');
  title.append(heading, meta);
  const full = el('a', '', 'Open thread ↗');
  const close = el('button', 'wc-asst-close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close');
  head.append(title, full, close);
  const switcher = el('div', 'lead-switch'); switcher.hidden = true;
  switcher.setAttribute('role', 'group'); switcher.setAttribute('aria-label', 'Conversation');
  const choices = {};
  for (const kind of ['lead', 'assistant']) {
    const choice = el('button'); choice.type = 'button';
    choice.addEventListener('click', () => { picked = true; if (conversations[kind] !== cur) show(conversations[kind]); });
    choices[kind] = choice; switcher.append(choice);
  }
  const stopped = el('div', 'wc-asst-stopped'); stopped.hidden = true;
  const followBar = el('div', 'wc-asst-follow-bar'); followBar.hidden = true;
  const followBtn = el('button', 'wc-asst-follow-btn'); followBtn.type = 'button';
  followBtn.setAttribute('aria-expanded', 'false'); followBtn.setAttribute('aria-controls', 'wc-asst-follow-list');
  followBar.append(followBtn);
  const followList = el('div', 'wc-asst-follow-list'); followList.id = 'wc-asst-follow-list'; followList.hidden = true;
  const chat = el('div', 'wc-asst-chat');
  const convo = el('div', 'wc-asst-convo');
  chat.append(convo);
  const errorEl = el('div', 'wc-asst-error'); errorEl.hidden = true; errorEl.setAttribute('role', 'alert');
  const waitEl = el('div', 'wc-asst-wait'); waitEl.hidden = true; waitEl.setAttribute('role', 'status');
  const noteEl = el('div', 'wc-asst-take-back-note'); noteEl.hidden = true; noteEl.setAttribute('role', 'status');
  const form = el('form', 'wc-asst-compose');
  const box = el('div', 'wc-asst-box');
  const input = el('textarea', 'wc-asst-input'); input.rows = 1;
  const send = el('button', 'wc-asst-send', '➜'); send.type = 'submit'; send.disabled = true; send.setAttribute('aria-label', 'Send');
  box.append(input, send); form.append(box);
  panel.append(head, switcher, followBar, followList, stopped, chat, errorEl, waitEl, noteEl, form);
  document.body.append(shade, panel);
  const mobile = window.matchMedia('(width < 900px)');
  function mountButton() {
    const parent = mobile.matches ? document.getElementById('app-nav') : document.body;
    if (button.parentNode === parent) return;
    const restoreFocus = document.activeElement === button && !isOpen;
    parent.append(button);
    if (restoreFocus) button.focus({ preventScroll: true });
  }
  mobile.addEventListener('change', mountButton);

  let isOpen = false, poller = null, sig = '';
  mountButton();
  // The error shows only while its conversation does; it is kept for switching back.
  function showError(c, m) {
    c.error = m || '';
    if (c !== cur) return;
    errorEl.textContent = c.error; errorEl.hidden = !c.error;
  }

  function leadsOf(d) { return ((d && d.thread && d.thread.sessions) || []).filter((s) => s.role === 'lead'); }
  function waitingOf(d) {
    const leads = leadsOf(d);
    return [...leads.filter((s) => s.live), ...leads.filter((s) => !s.live)].flatMap((s) => (s.queue || []).filter((q) => q.source === 'user'));
  }
  const matches = (item, rec) => rec.id ? item.id === rec.id : item.at === rec.at;
  const liveLead = (d) => leadsOf(d).some((s) => s.live);
  const working = (d) => leadsOf(d).some((s) => s.live && s.ready && s.turn_ended === false);

  function followUpdateOf(d) {
    return (d && d.delivery_status && d.delivery_status.follow_update)
      || (d && d.thread && d.thread.delivery_status && d.thread.delivery_status.follow_update)
      || null;
  }
  function deliveryWait(d) {
    const lead = leadsOf(d).filter((s) => s.live).pop();
    if (waitingOf(d).some(entry => !entry.terminal_transferred)) {
      if (lead?.delivery?.state === 'typing_paused') return 'Queued chat is paused while Typing is on.';
      if (lead?.delivery?.state === 'typing_draft') return 'Queued chat is waiting for the terminal draft to be cleared.';
    }
    const reason = lead && lead.status === 'waiting' && lead.waiting_reason;
    return reason && reason.endsWith('in Settings → Models') ? reason + '.' : '';
  }
  async function resumeChat(c) {
    if (!c || c.resumingChat || !c.thread || conversations[c.kind] !== c) return;
    const targetThread = c.thread;
    c.resumingChat = true;
    showError(c, '');
    if (c === cur) render();
    try {
      await post(threadApi(c) + '/project-lead-resume-chat', {});
      if (gone || conversations[c.kind] !== c || c.thread !== targetThread) return;
      await poll(c, true);
    } catch (e) {
      if (!gone && conversations[c.kind] === c && c.thread === targetThread) showError(c, 'Could not resume chat: ' + e.message);
    } finally {
      c.resumingChat = false;
      if (!gone && conversations[c.kind] === c && c.thread === targetThread && c === cur) render();
    }
  }
  // Written only on a change, so the status is not announced again on every poll.
  function renderWait(c, waitText, followUpdate) {
    const hasFollow = Boolean(followUpdate && (followUpdate.text || followUpdate.resume_chat));
    const text = hasFollow ? (followUpdate.text || '') : waitText;
    const showResume = Boolean(hasFollow && followUpdate.resume_chat);
    const nextSig = JSON.stringify([c && c.uid, c && c.thread, text, showResume, Boolean(c && c.resumingChat)]);
    if (waitEl.dataset.sig === nextSig) return;
    waitEl.dataset.sig = nextSig;
    waitEl.textContent = '';
    if (text) waitEl.append(el('span', 'wc-asst-wait-text', text));
    if (showResume) {
      const btn = el('button', 'wc-asst-resume', c && c.resumingChat ? 'Resuming…' : 'Resume chat');
      btn.type = 'button';
      btn.disabled = Boolean(c && c.resumingChat);
      btn.addEventListener('click', () => resumeChat(c));
      waitEl.append(btn);
    }
    waitEl.hidden = !text && !showResume;
  }

  async function loadFollows(c, force = false) {
    if (!c || c.kind !== 'lead' || !c.thread || (!force && c.followsLoading)) return;
    const targetThread = c.thread;
    const seq = ++c.followsSeq;
    c.followsLoading = true;
    c.followsError = '';
    if (c === cur) renderFollows(c);
    try {
      const res = await fetch(threadApi(c) + '/project-lead-follows');
      const out = await res.json().catch(() => ({}));
      if (gone || conversations[c.kind] !== c || c.thread !== targetThread || seq !== c.followsSeq) return;
      if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
      c.follows = Array.isArray(out.follows) ? out.follows : [];
      c.followsLoaded = true;
      c.followsError = '';
    } catch (e) {
      if (gone || conversations[c.kind] !== c || c.thread !== targetThread || seq !== c.followsSeq) return;
      c.followsError = e.message;
    } finally {
      if (seq === c.followsSeq) {
        c.followsLoading = false;
        if (!gone && conversations[c.kind] === c && c.thread === targetThread && c === cur) renderFollows(c);
      }
    }
  }
  async function stopFollowDelegation(c, targetThreadId) {
    if (!c || c.kind !== 'lead' || !c.thread || !targetThreadId || c.followStopping[targetThreadId]) return;
    const targetThread = c.thread;
    c.followStopping[targetThreadId] = true;
    c.followsError = '';
    if (c === cur) renderFollows(c);
    try {
      const res = await fetch(threadApi(c) + '/project-lead-delegation/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ thread: targetThreadId }),
      });
      const out = await res.json().catch(() => ({}));
      if (gone || conversations[c.kind] !== c || c.thread !== targetThread) return;
      if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
      delete c.followStopping[targetThreadId];
      await loadFollows(c, true);
    } catch (e) {
      if (gone || conversations[c.kind] !== c || c.thread !== targetThread) return;
      delete c.followStopping[targetThreadId];
      c.followsError = e.message;
      if (c === cur) renderFollows(c);
    }
  }
  function closeFollows(c, restoreFocus) {
    if (!c || !c.followsOpen) return;
    c.followsOpen = false;
    if (c === cur) renderFollows(c);
    if (restoreFocus && isOpen && !followBar.hidden && followBtn.isConnected) followBtn.focus();
  }
  function renderFollows(c) {
    const showBar = Boolean(c && c.kind === 'lead' && c.thread);
    followBar.hidden = !showBar;
    if (!showBar) {
      followBtn.setAttribute('aria-expanded', 'false');
      followList.hidden = true;
      followList.textContent = '';
      followList.dataset.sig = '';
      return;
    }
    followBtn.textContent = '';
    followBtn.append(document.createTextNode('Followed threads'));
    if (c.followsLoaded) followBtn.append(el('span', 'wc-asst-follow-count', String(c.follows.length)));
    followBtn.append(el('span', 'wc-asst-follow-caret', c.followsOpen ? '▴' : '▾'));
    followBtn.setAttribute('aria-expanded', String(Boolean(c.followsOpen)));
    followList.hidden = !c.followsOpen;
    if (!c.followsOpen) {
      followList.textContent = '';
      followList.dataset.sig = '';
      return;
    }
    const nextSig = JSON.stringify([c.uid, c.thread, c.followsLoaded, c.followsLoading, c.followsError, c.follows, c.followStopping]);
    if (followList.dataset.sig === nextSig) return;
    const active = document.activeElement;
    let focusHint = null;
    if (active && followList.contains(active)) {
      if (active.classList.contains('wc-asst-follow-close')) focusHint = { kind: 'close' };
      else if (active.classList.contains('wc-asst-follow-refresh')) focusHint = { kind: 'refresh' };
      else if (active.classList.contains('wc-asst-follow-retry')) focusHint = { kind: 'retry' };
      else if (active.classList.contains('follow-stop-btn')) focusHint = { kind: 'stop', threadId: active.dataset.threadId || '' };
      else if (active.classList.contains('wc-asst-follow-row')) focusHint = { kind: 'row', href: active.getAttribute('href') };
      else focusHint = { kind: 'any' };
    }
    followList.dataset.sig = nextSig;
    followList.textContent = '';
    const drivingCount = c.follows.filter((item) => item.delegation?.status === 'active').length;
    const listHead = el('div', 'wc-asst-follow-head');
    listHead.append(el('span', '', 'Followed threads'));
    const metaBox = el('span', 'wc-asst-follow-meta');
    if (c.followsLoaded) {
      const countText = drivingCount
        ? drivingCount + ' driving · ' + c.follows.length + ' total'
        : c.follows.length + (c.follows.length === 1 ? ' thread' : ' threads');
      metaBox.append(el('span', '', countText));
    }
    const refreshBtn = el('button', 'wc-asst-follow-refresh', '↻');
    refreshBtn.type = 'button';
    refreshBtn.disabled = Boolean(c.followsLoading);
    refreshBtn.setAttribute('aria-label', 'Refresh followed threads');
    refreshBtn.title = 'Refresh followed threads';
    refreshBtn.addEventListener('click', () => loadFollows(c));
    const closeBtn = el('button', 'wc-asst-follow-close', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close followed threads');
    closeBtn.addEventListener('click', () => closeFollows(c, true));
    metaBox.append(refreshBtn, closeBtn);
    listHead.append(metaBox);
    followList.append(listHead);
    let retryBtn = null;
    if (c.followsLoading && !c.followsLoaded) {
      followList.append(el('div', 'wc-asst-follow-status', 'Loading followed threads…'));
    } else if (c.followsError) {
      const errBox = el('div', 'wc-asst-follow-error');
      errBox.setAttribute('role', 'alert');
      errBox.append(el('span', '', 'Could not load followed threads: ' + c.followsError));
      retryBtn = el('button', 'wc-asst-follow-retry', 'Retry');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => loadFollows(c));
      errBox.append(retryBtn);
      followList.append(errBox);
    } else if (c.followsLoaded && c.follows.length === 0) {
      const empty = el('div', 'wc-asst-follow-empty');
      empty.append(el('strong', '', 'No followed threads yet'), el('p', '', 'Ask the project lead to follow a thread in this project. It will appear here.'));
      followList.append(empty);
    } else if (c.followsLoaded) {
      for (const item of c.follows) {
        const activeDel = item.delegation?.status === 'active' ? item.delegation : null;
        if (activeDel) {
          const rowWrap = el('div', 'follow-item delegated');
          const link = el('a', 'follow-item-link wc-asst-follow-row');
          link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(item.id);
          const top = el('div', 'follow-item-top');
          top.append(el('span', 'follow-item-title', item.title || item.id));
          const badge = el('span', 'badge driving');
          badge.append(el('span', 'dotmark blue'), document.createTextNode('Driving'));
          top.append(badge);
          const finish = el('div', 'follow-item-finish');
          finish.append(el('strong', '', 'Finish:'), document.createTextNode(' ' + activeDel.target_finish_label + (activeDel.boundary_note ? ' · ' + activeDel.boundary_note : '')));
          link.append(top, finish);
          const stopBtn = el('button', 'follow-stop-btn', c.followStopping[item.id] ? 'Stopping…' : 'Stop');
          stopBtn.type = 'button';
          stopBtn.dataset.threadId = item.id;
          stopBtn.disabled = Boolean(c.followStopping[item.id]);
          stopBtn.setAttribute('aria-label', 'Stop handoff for ' + (item.title || item.id));
          stopBtn.addEventListener('click', () => stopFollowDelegation(c, item.id));
          rowWrap.append(link, stopBtn);
          followList.append(rowWrap);
        } else {
          const rowWrap = el('div', 'follow-item compact');
          const link = el('a', 'follow-item-link wc-asst-follow-row');
          link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(item.id);
          link.append(el('span', 'follow-item-title', item.title || item.id), el('span', 'follow-only-pill', 'Following'));
          rowWrap.append(link, el('span', 'wc-asst-follow-arrow', '›'));
          followList.append(rowWrap);
        }
      }
    }
    if (focusHint && isOpen) {
      let target = null;
      if (focusHint.kind === 'close') target = closeBtn;
      else if (focusHint.kind === 'refresh') target = !refreshBtn.disabled ? refreshBtn : closeBtn;
      else if (focusHint.kind === 'retry') target = retryBtn && !retryBtn.disabled ? retryBtn : (followList.querySelector('a[href], button:not(:disabled)') || closeBtn);
      else if (focusHint.kind === 'stop') {
        const stops = Array.from(followList.querySelectorAll('.follow-stop-btn'));
        target = stops.find((b) => b.dataset.threadId === focusHint.threadId && !b.disabled) || followList.querySelector('a[href], button:not(:disabled)') || closeBtn;
      } else if (focusHint.kind === 'row') {
        const rows = Array.from(followList.querySelectorAll('.wc-asst-follow-row'));
        target = rows.find((r) => r.getAttribute('href') === focusHint.href) || rows[0] || closeBtn;
      } else target = followList.querySelector('button:not(:disabled), a[href]') || closeBtn;
      if (target && !target.disabled) target.focus();
    }
  }
  followBtn.addEventListener('click', () => {
    const c = cur;
    if (!c || c.kind !== 'lead' || !c.thread) return;
    if (c.followsOpen) {
      closeFollows(c, false);
    } else {
      c.followsOpen = true;
      followList.dataset.sig = '';
      renderFollows(c);
      loadFollows(c);
      const firstTarget = followList.querySelector('button:not([disabled]), a[href]');
      if (firstTarget) firstTarget.focus();
    }
  });
  panel.addEventListener('click', (ev) => {
    if (!cur || !cur.followsOpen) return;
    const path = ev.composedPath ? ev.composedPath() : [];
    if (path.includes(followList) || path.includes(followBtn) || followList.contains(ev.target) || followBtn.contains(ev.target)) return;
    closeFollows(cur, false);
  });

  // When an item last had activity: a folded peer line keeps its first entry's `at` for its place
  // and carries the newest entry's time as `last_at`.
  // Only the personal assistant uses the folded time; the project lead keeps each item's own `at`.
  const activityAt = (i, kind) => (kind === 'assistant' && i.type === 'peer' && i.last_at && i.last_at > i.at ? i.last_at : i.at) || '';
  // The newest thing the user did not write: the lead's text, context and cards. The assistant's dot
  // also counts its tool steps and peer lines; the project lead's does not.
  function computeMarkers(d, kind) {
    let newest = '', any = '';
    const noticeIds = [];
    for (const i of d.items || []) {
      const isNotice = window.WCNotices.isSourceNotice(i);
      if (isNotice) {
        if (kind === 'assistant') noticeIds.push(i.id);
        continue;
      }
      const at = activityAt(i, kind);
      if (at > any) any = at;
      const counts = i.type === 'assistant' || i.type === 'context' || (kind === 'assistant' && (i.type === 'tool' || i.type === 'peer'));
      if (counts && at > newest) newest = at;
    }
    for (const c of d.cards || []) {
      const at = c.at || c.created_at || '';
      if (at > newest) newest = at;
      if (at > any) any = at;
    }
    return { newest, newestAny: any, noticeIds };
  }
  function hasUnreadNotices(c) {
    if (!c || c.kind !== 'assistant' || !c.noticeIds || !c.noticeIds.length) return false;
    const seen = window.WCNotices.seen(c.thread);
    return c.noticeIds.some((nid) => !seen.has(nid));
  }
  function syncDot() {
    dot.hidden = !(cur.data && ((cur.newest && cur.newest > getSeen(cur)) || hasUnreadNotices(cur)));
    button.setAttribute('aria-label', dot.hidden ? nameOf(cur) : nameOf(cur) + ', new message');
  }

  // Everything that names the shown conversation.
  function paintChrome() {
    const name = nameOf(cur);
    const label = cur.kind === 'lead' ? 'Message the project lead' : 'Message the assistant';
    buttonText.textContent = '✦\u00a0 ' + name;
    button.dataset.kind = cur.kind;
    heading.textContent = name;
    meta.textContent = 'Same conversation as your ' + (cur.kind === 'lead' ? 'project lead' : 'assistant') + ' thread';
    panel.setAttribute('aria-label', name);
    full.hidden = !cur.thread; if (cur.thread) full.href = threadUrl(cur);
    input.placeholder = label; input.setAttribute('aria-label', label);
    switcher.hidden = !(conversations.lead && conversations.assistant);
    for (const kind of ['lead', 'assistant']) {
      if (conversations[kind]) choices[kind].textContent = nameOf(conversations[kind]);
      choices[kind].setAttribute('aria-pressed', String(cur.kind === kind));
    }
    syncDot();
  }

  // Changes only which conversation is shown and sent to; each keeps its own draft.
  function show(c) {
    if (cur && input.value !== cur.draft) setDraft(cur, input.value);
    if (cur && cur !== c) cur.followsOpen = false;
    cur = c; if (c.thread) c.draft = getDraft(c);
    input.value = c.draft; sig = ''; convo.textContent = '';
    followList.dataset.sig = '';
    showError(c, c.error);
    paintChrome();
    if (isOpen) {
      opening = true;
      if (c.data) setSeen(c, c.newestAny);
      if (c.kind === 'lead' && c.thread && !c.followsLoaded && !c.followsLoading) loadFollows(c);
    }
    render();
    poll();
  }

  async function post(path, body) {
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { const err = new Error(out.detail || out.error || 'http ' + res.status); err.status = res.status; throw err; }
    return out;
  }

  // ---- drawing ----
  function md(text, into) {
    if (window.WCMarkdown) window.WCMarkdown.render(text, into); else into.textContent = text;
  }
  let opening = false;
  function markNotices() { if (!isOpen || !cur || cur.kind !== 'assistant') return; const r = chat.getBoundingClientRect(); window.WCNotices.mark(cur.thread, convo, r.top, r.bottom); syncDot(); }
  chat.addEventListener('scroll', markNotices, { passive: true });
  document.addEventListener('visibilitychange', markNotices);
  window.addEventListener('resize', markNotices);
  function draw(c) {
    const d = c.data;
    convo.textContent = '';
    const entries = [];
    for (const i of d.items || []) entries.push({ at: i.at, item: i });
    for (const c of d.cards || []) entries.push({ at: c.at || c.created_at || '', card: c });
    entries.sort((a, b) => time(a.at) - time(b.at));
    const humanCounts = new Map();
    for (const i of d.items || []) if (i.type === 'human') humanCounts.set(i.text, (humanCounts.get(i.text) || 0) + 1);
    c.pending = c.pending.filter((p, index) => {
      if ((d.taken_back || []).some((tb) => p.id && tb.id === p.id)) return false;
      if ((humanCounts.get(p.text) || 0) <= p.seen) return true;
      for (const later of c.pending.slice(index + 1)) if (later.text === p.text) later.seen++;
      return false;
    });
    for (const e of entries) {
      if (e.item && e.item.type === 'human') {
        const lines = String(e.item.text || '').split('\n'); const files = [];
        if (!e.item.card) while (lines.length) { const m = /^\[attached: (.+)\]$/.exec(lines[lines.length - 1]); if (!m) { if (files.length && !lines[lines.length - 1].trim()) { lines.pop(); continue; } break; } files.unshift(m[1]); lines.pop(); }
        const bubble = el('div', 'wc-asst-human' + (e.item.card ? ' wc-asst-press' : ''), e.item.card ? e.item.text : lines.join('\n').trim());
        if (e.item.by === 'assistant' || e.item.by === 'project-lead') bubble.prepend(el('span', 'wc-asst-tag', e.item.by === 'project-lead' ? 'From your project lead' : 'From your assistant')); if (bubble.textContent) convo.append(bubble);
        for (const path of files) { const name = path.split('/').pop(); const label = name.replace(/^[0-9]+-/, ''); const valid = /^[0-9]+-[A-Za-z0-9._-]+$/.test(name) && !d.thread.archived;
          const link = el(valid ? 'a' : 'span', 'wc-asst-file', valid && /\.(png|jpe?g|gif|webp)$/i.test(name) ? undefined : label); if (valid) { link.href = threadApi(c) + '/files/' + encodeURIComponent(name); link.target = '_blank'; link.rel = 'noopener'; if (/\.(png|jpe?g|gif|webp)$/i.test(name)) { const img = el('img', 'wc-asst-image'); img.src = link.href; img.alt = label; img.loading = 'lazy'; link.append(img); } else link.setAttribute('download', label); } convo.append(link); }

      } else if (e.item && e.item.type === 'assistant') {
        const by = el('div', 'wc-asst-by'); by.append(el('span', 'wc-asst-avatar', c.kind === 'lead' ? 'L' : 'A'), document.createTextNode(' ' + nameOf(c)));
        const ans = el('div', 'wc-asst-answer'); md(e.item.text, ans);
        convo.append(by, ans);
      } else if (e.item && c.kind === 'assistant' && window.WCNotices.isSourceNotice(e.item)) {
        convo.append(window.WCNotices.row(e.item, 'wc-asst-context'));
      } else if (e.item && c.kind === 'lead' && e.item.type === 'notice') {
        const row = el('div', 'wc-asst-context delegation-notice');
        if (e.item.id) row.dataset.noticeId = e.item.id;
        const top = el('div', 'delegation-notice-head');
        const dateObj = new Date(e.item.at);
        const stamp = Number.isNaN(dateObj.getTime()) ? '' : dateObj.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        if (stamp) top.append(document.createTextNode(stamp + ' · '));
        top.append(document.createTextNode('Finished: '));
        const link = el(/^[a-z0-9][a-z0-9-]*$/.test(e.item.thread || '') ? 'a' : 'span', '', e.item.title || 'Untitled thread');
        if (link.tagName === 'A') link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(e.item.thread);
        top.append(link);
        if (e.item.target_finish_label) top.append(document.createTextNode(' — ' + e.item.target_finish_label));
        row.append(top);
        if (e.item.summary) row.append(el('div', 'delegation-notice-summary', e.item.summary));
        convo.append(row);
      } else if (e.item && e.item.type === 'context') {
        const context = el('div', 'wc-asst-context');
        if (e.item.context === 'stub') { const details = el('details'); details.append(el('summary', '', e.item.text), el('div', '', (d.thread.title ? d.thread.title + ': ' : '') + (d.thread.context || ''))); context.append(details); }
        else context.textContent = e.item.text; convo.append(context);
      } else if (e.item && e.item.type === 'tool') {
        const tool = el('details', 'wc-asst-tool'); tool.append(el('summary', '', e.item.text), el('pre', '', e.item.detail || 'No details recorded.')); convo.append(tool);
      } else if (e.item && e.item.type === 'peer') {
        const line = el('div', 'wc-asst-context'); const link = el('a', '', e.item.title || 'another thread'); link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(e.item.thread);
        line.append(document.createTextNode(e.item.limit ? 'Message limit reached with ' : 'Talked with '), link); if (!e.item.limit) line.append(document.createTextNode(' · ' + e.item.count + (e.item.count === 1 ? ' message' : ' messages'))); convo.append(line);
      } else if (e.card) convo.append(drawCard(c, e.card));
    }
    const waiting = waitingOf(d), paired = new Set();
    for (const p of c.pending) {
      let index = p.id ? waiting.findIndex((q, i) => !paired.has(i) && q.id === p.id) : -1;
      if (index < 0) index = waiting.findIndex((q, i) => !paired.has(i) && q.text === p.text && !(p.id && q.id));
      if (index >= 0) paired.add(index);
      else convo.append(el('div', 'wc-asst-human wc-asst-pending', p.text));
    }
    for (const q of waiting) {
      const fromProjectLead = /^\[wc:project-lead\](?:\s|$)/.test(String(q.text || ''));
      const bubble = el('div', 'wc-asst-human wc-asst-pending', fromProjectLead ? String(q.text).replace(/^\[wc:project-lead\]\s*/, '') : q.text);
      if (fromProjectLead) bubble.prepend(el('span', 'wc-asst-tag', 'From your project lead'));
      if (q.terminal_transferred) bubble.append(el('span', 'wc-asst-queued-tag', 'may already be sent'));
      else bubble.append(el('span', 'wc-asst-queued-tag', 'queued'));
      if (!q.terminal_transferred && !d.thread.archived && !/^\[wc:(?:assistant|project-lead)\](?:\s|$)/.test(String(q.text || ''))) {
        if (q.submit_id) bubble.append(el('span', 'wc-asst-queued-tag', 'may already be sent'));
        else {
          const key = q.id || q.at;
          const b = el('button', 'wc-asst-take-back', c.takingBack[key] ? 'Taking back…' : 'Take back');
          b.type = 'button'; b.disabled = !!c.takingBack[key]; b.addEventListener('click', () => takeBack(c, q)); bubble.append(b);
        }
      }
      convo.append(bubble);
    }
    if (working(d)) {
      const w = el('div', 'wc-asst-work'); w.append(el('span', 'wc-asst-spin'), document.createTextNode(' ' + nameOf(c) + ' is thinking…'));
      w.setAttribute('role', 'status');
      convo.append(w);
    }
  }
  const followUpOpen = {};
  function scopeKey(threadId, cardId) { return 'wc-follow-up:' + JSON.stringify([threadId, cardId]); }
  // A scope shows only when it is well-formed, names one of this card's own choices and has text to read.
  function usableFollowUpScope(card, scope) {
    const text = (v) => typeof v === 'string' && v.trim() !== '';
    if (!scope || typeof scope !== 'object' || !['open', 'add', 'prose'].includes(scope.kind)) return false;
    if (scope.short != null && typeof scope.short !== 'string') return false;
    if (!Array.isArray(card.options) || !card.options.some((o) => o && o.id === scope.option)) return false;
    if (scope.kind === 'prose') return text(scope.summary);
    if (scope.kind === 'add') return text(scope.target_title) && text(scope.summary);
    if (!text(scope.title) || !text(scope.summary) || typeof scope.depends_on_parent !== 'boolean') return false;
    if (scope.commits != null && !(Array.isArray(scope.commits) && scope.commits.every(text))) return false;
    if (scope.group != null && !text(scope.group)) return false;
    return scope.reuse == null || ['existing', 'conditional'].includes(scope.reuse);
  }
  const REUSE_NOTE = { existing: 'The app will reuse the follow-up that already exists, in its current place.', conditional: "Approving opens this follow-up if it doesn't exist yet, and reuses it if another approval opens it first." };
  // The up-front consequence of an option: a scoped option shows the hub's short copy; a legacy one with no short copy shows its label alone.
  function followUpConsequence(card, o) {
    const scope = card.follow_up_scope;
    if (!scope || scope.option !== o.id || !usableFollowUpScope(card, scope)) return o.consequence || '';
    if (typeof scope.short === 'string' && scope.short.trim()) return scope.short;
    return scope.legacy === true ? '' : (o.consequence || '');
  }
  function followUpReuseNote(card) {
    const scope = card.follow_up_scope;
    return usableFollowUpScope(card, scope) && scope.kind === 'open' && REUSE_NOTE[scope.reuse] ? REUSE_NOTE[scope.reuse] : null;
  }
  function followUpDisclosure(card, threadId) {
    const scope = card.follow_up_scope;
    if (!usableFollowUpScope(card, scope)) return null;
    const details = el('details', 'follow-up-scope');
    const key = scopeKey(threadId, card.id);
    try { details.open = followUpOpen[key] ?? (sessionStorage.getItem(key) === 'open'); } catch (_) { details.open = !!followUpOpen[key]; }
    details.addEventListener('toggle', () => {
      followUpOpen[key] = details.open;
      try { sessionStorage.setItem(key, details.open ? 'open' : 'closed'); } catch (_) {}
    });
    const label = { open: 'View exact follow-up scope', add: 'View exact text to add', prose: 'View full follow-up brief' }[scope.kind];
    details.append(el('summary', '', label));
    const body = el('div', 'follow-up-scope-body');
    if (scope.kind === 'open') {
      body.append(el('h4', '', scope.title), el('p', '', scope.summary));
      const list = el('dl');
      const field = (name, value) => list.append(el('dt', '', name), el('dd', '', value));
      field('Dependency', scope.depends_on_parent ? 'Depends on this thread.' : "Doesn't depend on this thread.");
      if (scope.commits && scope.commits.length) field('Commits', scope.commits.join('\n'));
      if (scope.group != null) field(scope.reuse ? 'Group (original scope)' : 'Group', scope.group);
      body.append(list);
    } else if (scope.kind === 'add') {
      body.append(el('p', '', 'Adds to: ' + scope.target_title), el('p', '', scope.summary));
    } else body.append(el('p', '', scope.summary));
    details.append(body);
    return details;
  }
  const cardErrors = {}, drafts = {}, pressing = {}, dismissedWarnings = {};
  let answerFocus = null; const answerCaret = {};
  function drawCard(c, card) {
    const data = c.data, T = threadApi(c);
    const box = el('div', 'wc-asst-card wc-asst-card-' + card.kind);
    if (card.answered) box.classList.add('is-answered');
    if (card.retracted_at) box.classList.add('is-retracted');
    if (card.kind === 'question' && card.resolved_by) box.classList.add('is-resolved');
    box.dataset.card = card.id;
    const eyebrow = (t) => box.append(el('small', '', t));
    if (card.kind === 'question') {
      eyebrow(card.progress || 'Question');
      box.append(el('h3', '', card.question || ''));
      if (card.fits) box.append(el('p', '', card.fits));
      if (card.doc && data.thread.slug) { const a = el('a', '', 'Open ' + card.doc); a.href = '/wheelchair/app/doc?thread=' + encodeURIComponent(c.thread) + '&file=' + encodeURIComponent(card.doc); box.append(a); }
      let optionIndex = 0;
      for (const o of card.options || []) {
        const b = el('button', 'wc-asst-opt'); b.type = 'button'; b.disabled = !!card.answered || !!card.retracted_at;
        const label = el('span', '', String.fromCharCode(65 + optionIndex++ % 26) + ' · ' + o.label + (o.id === card.leaning ? ' · leaning' : '')); const consequence = el('span', 'wc-asst-consequence'); window.WCMarkdown.inline(followUpConsequence(card, o), consequence); b.append(label, consequence);
        b.addEventListener('click', () => press(c, card, 'picked', o.label));
        box.append(b);
      }
      const reuse = followUpReuseNote(card);
      if (reuse) box.append(el('p', 'follow-up-reuse', reuse));
      const scope = followUpDisclosure(card, c.thread);
      if (scope) box.append(scope);
      if (card.why) box.append(el('p', '', 'Why the lean: ' + card.why));
      if (!card.answered && !card.retracted_at) {
        const row = el('div', 'wc-asst-own-words');
        const answer = el('textarea'); answer.placeholder = 'Or answer in your own words'; answer.setAttribute('aria-label', 'Answer in your own words');
        const savedDraft = drafts[card.id] || '';
        answer.value = stripCredentials(savedDraft);
        let warnBox = null;
        const sendAnswer = el('button', '', 'Send answer'); sendAnswer.type = 'button';
        const syncAnswerWarn = () => {
          const blocked = hasCredential(answer.value);
          answer.classList.toggle('has-cred-warn', blocked);
          sendAnswer.disabled = !answer.value.trim() || blocked;
          if (blocked && !warnBox) {
            warnBox = makeDraftWarn({
              bodyText: 'Clear the box and request private entry instead of answering with a secret.',
              onClear: () => { answer.value = ''; delete drafts[card.id]; syncAnswerWarn(); answer.focus(); },
            });
            row.insertBefore(warnBox, answer);
          } else if (!blocked && warnBox) {
            warnBox.remove(); warnBox = null;
          }
          return blocked;
        };
        answer.addEventListener('input', () => {
          syncAnswerWarn();
          drafts[card.id] = stripCredentials(answer.value);
        });
        answer.addEventListener('focus', () => { answerFocus = card.id; });
        answer.addEventListener('blur', () => setTimeout(() => { if (answer.isConnected && answerFocus === card.id) answerFocus = null; }, 0));
        const keepCaret = () => { answerCaret[card.id] = [answer.selectionStart, answer.selectionEnd, answer.selectionDirection]; };
        for (const event of ['input', 'keyup', 'mouseup', 'select']) answer.addEventListener(event, keepCaret);
        if (answerFocus === card.id) requestAnimationFrame(() => { if (!answer.isConnected) return; answer.focus(); const [a, b, direction] = answerCaret[card.id] || [answer.value.length, answer.value.length, 'none']; answer.setSelectionRange(a, b, direction); });
        sendAnswer.addEventListener('click', () => {
          if (!answer.value.trim() || syncAnswerWarn()) return;
          sendAnswer.disabled = true;
          press(c, card, 'answered', answer.value.trim());
        });
        row.append(answer, sendAnswer);
        syncAnswerWarn();
        box.append(row);
      }
      if (card.answered && !card.retracted_at) { const label = card.resolved_by ? 'Answered in chat' + (card.resolved_note ? ' · ' + card.resolved_note : '') : card.answered_action === 'answered' ? 'You answered: ' + card.answered_value : card.answered_value != null ? 'You picked ' + card.answered_value : 'Answered'; const by = card.answered_by === 'project-lead' ? ' · by your project lead' : card.answered_by === 'assistant' ? ' · by your assistant' : ''; box.append(el('p', '', label + by)); }
    } else if (card.kind === 'needs') {
      eyebrow('NEEDS YOU');
      box.append(el('h3', '', card.title || ''));
      if (card.body) { const body = el('div'); if (card.blocker_type === 'sign_in') body.append(el('p', '', card.body)); else md(card.body, body); box.append(body); }
      if ((card.items || []).length) { const list = el('ul'); for (const item of card.items) list.append(el('li', '', item)); box.append(list); }
      if (card.resolved_by) box.append(el('p', '', card.resolved_note || (card.resolved_by === 'user' ? 'Dismissed' : 'Resolved')));
      if (card.system && !card.answered) {
        if (card.session) { const a = el('a', '', 'Open terminal'); a.href = '/wheelchair/app/terminal?name=' + encodeURIComponent(card.session); box.append(a); }
        if (!card.blocking || card.auto_merge) { const dismiss = el('button', '', 'Dismiss'); dismiss.type = 'button'; dismiss.addEventListener('click', async () => {
          const targetThread = c.thread;
          dismiss.disabled = true; try { await post(T + '/cards/' + encodeURIComponent(card.id) + '/dismiss', {}); delete cardErrors[card.id]; }
          catch (e) { cardErrors[card.id] = e.message; }
          if (gone || conversations[c.kind] !== c || c.thread !== targetThread) return;
          if (c === cur) sig = '';
          await poll(c);
        }); box.append(dismiss); }
      }
      if (!card.answered && !card.system) {
        const keep = el('button', '', 'Keep going'); keep.type = 'button'; keep.addEventListener('click', () => press(c, card, 'keep-going'));
        const talk = el('button', '', 'Talk about it'); talk.type = 'button'; talk.addEventListener('click', () => press(c, card, 'talk', card.title)); box.append(keep, talk);
      }
    } else if (card.kind === 'file' || card.kind === 'image') {
      box.append(el('h3', '', card.title || ''));
      const available = !data.thread.archived || (data.thread.kept_files || []).includes(card.file);
      const url = T + '/files/' + encodeURIComponent(card.file);
      if (card.kind === 'file') {
        const n = card.size; const size = !(n >= 0) ? '' : n < 1024 ? n + ' B' : n < 1000 * 1024 ? Math.round(n / 1024) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB';
        box.append(el('p', '', [card.name || card.file, size].filter(Boolean).join(' · ')));
        if (!available) box.append(el('p', '', 'Removed when the thread was archived'));
        else {
          const name = card.name || card.file; const size = Number(card.size);
          if (/\.(md|markdown|txt|log|csv|tsv|json|ya?ml|xml|ini|toml)$/i.test(name) && Number.isFinite(size) && size >= 0 && size <= 2 * 1024 * 1024) {
            const preview = el('a', '', 'Preview'); preview.href = '/wheelchair/app/file?thread=' + encodeURIComponent(c.thread) + '&file=' + encodeURIComponent(card.file); box.append(preview);
          }
          const download = el('a', '', 'Download'); download.href = url; download.setAttribute('download', name); box.append(download);
        }
      } else {
        if (card.mockup) box.append(el('div', '', 'Built'));
        if (!available) box.append(el('p', '', 'Image removed when the thread was archived'));
        else { const a = el('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; const img = el('img', 'wc-asst-image'); img.src = url; img.alt = card.title || ''; a.append(img); box.append(a);
          if (card.mockup) { const full = el('a', '', 'Open full size'); full.href = url; full.target = '_blank'; full.rel = 'noopener'; box.append(full); }
        }
        if (card.mockup) { box.append(el('div', '', 'Mockup')); if (!data.thread.slug) box.append(el('p', '', 'Mockup not found')); }
      }
    } else if (card.kind === 'lesson') {
      const snap = card.snapshot || {}; const verb = card.action === 'remove' ? 'Removed a lesson for ' : card.action === 'replace' ? 'Updated a lesson for ' : 'Saved a lesson for ';
      const roles = { lead: 'leads', 'sub-lead': 'sub-leads', worker: 'workers', reviewer: 'reviewers', verifier: 'verifiers', mapper: 'mappers', designer: 'designers' };
      box.append(el('p', '', verb + (roles[card.for] || card.for + 's') + ': ' + (snap.text || ''))); if (card.why) box.append(el('p', '', card.why));
      if (snap.provider) { const provider = (window.WHEELCHAIR_TOOLS || []).find((t) => t.provider === snap.provider); box.append(el('p', '', 'only on ' + (provider ? provider.label : snap.provider))); } if (snap.project) box.append(el('p', '', 'only in ' + (data.thread?.multi_repo && snap.project === data.thread.project ? data.thread.multi_repo.name : String(snap.project).split('/').filter(Boolean).pop())));
      const a = el('a', '', 'Open in Settings'); a.href = '/wheelchair/app/settings#behavior/lessons/' + encodeURIComponent(card.for); box.append(a);
    } else {
      eyebrow(String(card.kind || 'card').toUpperCase());
      const text = card.title || card.summary || card.body || card.note || '';
      if (text) box.append(el('h3', '', text));
      const p = el('p', ''), a = el('a', '', 'Open in the thread →'); a.href = threadUrl(c); p.append(a); box.append(p);
    }
    if (card.retracted_at) box.append(el('p', '', 'Withdrawn · ' + (card.retracted_note || '')));
    if (cardErrors[card.id]) box.append(el('p', 'wc-asst-error-text', 'Could not send: ' + cardErrors[card.id]));
    return box;
  }
  async function press(c, card, action, value) {
    if (pressing[card.id]) return;
    const targetThread = c.thread;
    pressing[card.id] = true;
    const once = card.kind === 'question';
    if (once && c === cur) { card.answered = true; sig = ''; render(); }
    try { await post(threadApi(c) + '/cards/' + encodeURIComponent(card.id) + '/press', value === undefined ? { action } : { action, value }); delete cardErrors[card.id]; }
    catch (e) { if (once && !/already answered/.test(e.message)) card.answered = false; cardErrors[card.id] = e.message; }
    finally { delete pressing[card.id]; }
    if (gone || conversations[c.kind] !== c || c.thread !== targetThread) return;
    if (c === cur) sig = '';
    await poll(c);
  }

  function render() {
    const c = cur;
    stopped.textContent = '';
    noteEl.textContent = ''; noteEl.hidden = !c.takeBackNote;
    if (c.takeBackNote) {
      noteEl.append(document.createTextNode(c.takeBackNote));
      const dismiss = el('button', '', '×'); dismiss.type = 'button'; dismiss.setAttribute('aria-label', 'Dismiss');
      dismiss.addEventListener('click', () => { c.takeBackNote = ''; render(); }); noteEl.append(dismiss);
    }
    renderFollows(c);
    const followUpdate = followUpdateOf(c.data);
    renderWait(c, deliveryWait(c.data), followUpdate);
    syncPopupWarn();
    if (!c.data) { stopped.hidden = true; input.disabled = false; send.disabled = true; return; }
    const live = liveLead(c.data);
    if (live) c.startError = '';
    // A project lead starts when written to, so one never started is not "stopped".
    // The hub keeps the latest published start failure on the thread, so it shows again after a
    // reload and wins over this tab's own older one; a failure never published stays local.
    const startError = (c.data.thread && c.data.thread.lead_start_error && c.data.thread.lead_start_error.message) || c.startError || '';
    const followRecovery = followUpdate?.resume_chat || followUpdate?.state === 'recovering';
    const dead = !live && !followRecovery && (c.kind !== 'lead' || leadsOf(c.data).length > 0 || !!startError);
    stopped.hidden = !dead;
    if (dead) {
      const what = el('p', '', c.kind === 'lead' ? "The project lead isn't running" : "The assistant isn't running");
      if (startError) what.append(el('span', 'wc-asst-start-error', 'Could not start the lead: ' + startError));
      stopped.append(what);
      const r = el('button', 'primary', 'Restart'); r.type = 'button';
      r.addEventListener('click', async () => {
        r.disabled = true; showError(c, '');
        try { await post(threadApi(c) + '/restart'); await poll(c); } catch (e) { showError(c, 'Restart failed: ' + e.message); r.disabled = false; }
      });
      stopped.append(r);
    }
    const canSend = c.kind === 'lead' || live;
    const credBlocked = hasCredential(input.value);
    input.disabled = !canSend; send.disabled = !canSend || c.sending || credBlocked;
    const next = JSON.stringify([c.data.items, c.data.cards, working(c.data), c.pending, cardErrors, live, leadsOf(c.data), c.takingBack, c.data.taken_back]);
    if (next === sig) return;
    sig = next;
    const near = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
    draw(c);
    if (near || !isOpen || opening) chat.scrollTop = chat.scrollHeight;
    if (opening && isOpen) { const first = c.kind === 'assistant' && window.WCNotices.first(c.thread, convo); if (first && first.getBoundingClientRect().top < chat.getBoundingClientRect().top) first.scrollIntoView({ block: 'start' }); opening = false; }
    markNotices();
  }

  // Opening the panel on a project lead with no record makes it; that starts nothing.
  async function ensure(c) {
    if (c.ensuring) return;
    c.ensuring = true;
    try {
      const out = await post(API + '/project-leads', { machine: c.project.machine, path: c.project.path });
      if (gone || conversations[c.kind] !== c) { c.ensuring = false; return; }
      c.thread = out.thread; c.ensured = true; c.ensuring = false;
      if (c.draft) setDraft(c, c.draft);
      else { c.draft = getDraft(c); if (c === cur && !input.value) input.value = c.draft; }
      showError(c, '');
      if (c === cur) {
        paintChrome();
        renderFollows(c);
        if (isOpen && c.kind === 'lead' && !c.followsLoaded && !c.followsLoading) loadFollows(c);
      }
      await poll(c);
    } catch (e) {
      c.ensuring = false;
      if (gone || conversations[c.kind] !== c) return;
      if (e.message === OFF.lead) drop(c.kind); else showError(c, 'Could not open the project lead: ' + e.message);
    }
  }

  function restoreTakenBack(c, rawText, key) {
    if (c.restoredTakeBacks.has(key)) return;
    c.restoredTakeBacks.add(key);
    const baseDraft = c === cur ? input.value : c.draft;
    c.draft = baseDraft ? baseDraft + '\n\n' + rawText : rawText;
    setDraft(c, c.draft);
    if (c === cur) { input.value = c.draft; input.focus(); }
  }
  function removePending(c, rec) {
    const index = c.pending.findIndex((p) => rec.id ? p.id === rec.id : p.text === rec.text);
    if (index >= 0) c.pending.splice(index, 1);
  }
  function reconcile(c) {
    const waiting = waitingOf(c.data), taken = c.data.taken_back || [];
    for (const [key, rec] of c.pendingRecoveries) {
      if (taken.some((tb) => matches(tb, rec))) {
        c.pendingRecoveries.delete(key); removePending(c, rec); restoreTakenBack(c, rec.text, key);
        c.takeBackNote = 'Taken back — text is back in the input box.';
      } else if (!waiting.some((q) => matches(q, rec))) {
        c.pendingRecoveries.delete(key); c.takeBackNote = 'That message was already sent to the lead.';
      } else if (!c.takingBack[key]) c.takeBackNote = 'Still checking whether that message was taken back…';
    }
  }
  async function takeBack(c, q) {
    const key = q.id || q.at;
    if (c.takingBack[key]) return;
    c.takeBackNote = ''; c.pendingRecoveries.delete(key); c.takingBack[key] = true;
    if (c === cur) render();
    let failure = null, uncertain = false;
    try {
      const out = await post(threadApi(c) + '/take-back', { ...(q.id ? { id: q.id } : {}), at: q.at });
      if (out && out.taken_back) { removePending(c, q); restoreTakenBack(c, q.text, key); }
      else uncertain = true;
    } catch (e) { if (e.status) failure = e; else uncertain = true; }
    if (uncertain) c.pendingRecoveries.set(key, { id: q.id, at: q.at, text: q.text });
    const refreshed = await poll(c, true);
    delete c.takingBack[key];
    if (uncertain) {
      if (!refreshed) c.takeBackNote = 'Connection dropped while taking back — checking status…';
      else if (c.pendingRecoveries.has(key)) c.takeBackNote = 'Still checking whether that message was taken back…';
    } else if (failure) {
      if (failure.status === 404 && refreshed) c.takeBackNote = (c.data.taken_back || []).some((tb) => matches(tb, q)) ? 'That message was already taken back.' : 'That message was already sent to the lead.';
      else c.takeBackNote = 'Could not take it back: ' + failure.message;
    }
    if (c === cur) render();
  }
  const chatEtags = {};
  async function poll(which, force = false) {
    const c = which && which.kind ? which : cur;
    if (gone || !c) return false;
    if (!c.thread) { if (isOpen && c === cur) await ensure(c); return false; }
    if (c.pollInFlight) {
      if (!force) return false;
      await c.pollInFlight;
      return poll(c, true);
    }
    const targetThread = c.thread;
    c.pollInFlight = (async () => {
      try {
        const sentEtag = (c.data && c.etagThread === targetThread && c.appliedEtag && chatEtags[targetThread] === c.appliedEtag)
          ? c.appliedEtag
          : null;
        const headers = {};
        if (sentEtag) headers['If-None-Match'] = sentEtag;
        const res = await fetch(threadApi(c) + '/chat', Object.keys(headers).length ? { headers } : undefined);
        if (res.status === 304) {
          if (gone || conversations[c.kind] !== c || c.thread !== targetThread) return false;
          const etag = res.headers.get('etag');
          if (!sentEtag || !c.data || c.etagThread !== targetThread || c.appliedEtag !== sentEtag || (etag && etag !== sentEtag)) {
            if (chatEtags[targetThread] === sentEtag) delete chatEtags[targetThread];
            c.etagThread = null;
            c.appliedEtag = null;
            throw new Error('http 304');
          }
          showError(c, '');
          if (isOpen && c === cur) { setSeen(c, c.newestAny); if (!sig) render(); }
          if (c === cur) syncDot();
          return true;
        }
        const out = await res.json().catch(() => ({}));
        if (gone || conversations[c.kind] !== c || c.thread !== targetThread) return false;
        if (res.status === 404 && (out.detail || out.error) === OFF[c.kind]) { drop(c.kind); return false; }
        if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
        const etag = res.headers.get('etag');
        if (etag) {
          chatEtags[targetThread] = etag;
          c.etagThread = targetThread;
          c.appliedEtag = etag;
        } else {
          delete chatEtags[targetThread];
          c.etagThread = null;
          c.appliedEtag = null;
        }
        const markers = computeMarkers(out, c.kind);
        c.data = out; c.newest = markers.newest; c.newestAny = markers.newestAny; c.noticeIds = markers.noticeIds; reconcile(c);
        if (isOpen && c === cur) { setSeen(c, c.newestAny); showError(c, ''); }
        if (c === cur) { syncDot(); if (isOpen) render(); }
        if (c.kind === 'lead' && c.thread && (c.followsOpen || c.followsLoaded) && !c.followsLoading) void loadFollows(c);
        return true;
      } catch (e) {
        if (isOpen && !gone && conversations[c.kind] === c && c.thread === targetThread) showError(c, 'Could not load the ' + (c.kind === 'lead' ? 'project lead' : 'assistant') + ': ' + e.message);
        return false;
      }
    })();
    try { return await c.pollInFlight; } finally { c.pollInFlight = null; }
  }
  function startPolling() { if (poller) poller.stop(); poller = window.wcPoller(poll, isOpen ? 2000 : 10000); }

  function open() {
    isOpen = true; panel.hidden = false; button.hidden = true;
    shade.hidden = false;
    opening = true;
    if (cur.data) { setSeen(cur, cur.newestAny); sig = ''; render(); }
    if (cur.kind === 'lead' && cur.thread && !cur.followsLoaded && !cur.followsLoading) loadFollows(cur);
    poll(); startPolling(); input.focus();
  }
  function shut() {
    if (cur && cur.followsOpen) {
      cur.followsOpen = false;
      renderFollows(cur);
    }
    isOpen = false; panel.hidden = true; shade.hidden = true; button.hidden = false;
    startPolling(); button.focus();
  }
  button.addEventListener('click', open);
  close.addEventListener('click', shut);
  shade.addEventListener('click', shut);
  function onKeydown(ev) {
    if (ev.key !== 'Escape' || !isOpen) return;
    if (cur && cur.followsOpen) { ev.preventDefault(); closeFollows(cur, true); return; }
    shut();
  }
  document.addEventListener('keydown', onKeydown);

  function enterSends() {
    let v = null; try { v = localStorage.getItem('enter-sends'); } catch (e) { /* default below */ }
    if (v === '1' || v === '0') return v === '1';
    return !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  }
  let popupWarnEl = null;
  function syncPopupWarn() {
    const blocked = hasCredential(input.value);
    input.classList.toggle('has-cred-warn', blocked);
    if (blocked && !popupWarnEl) {
      popupWarnEl = makeDraftWarn({
        onClear: () => { input.value = ''; if (cur) setDraft(cur, ''); render(); input.focus(); },
        onStrip: () => {
          const cleaned = stripCredentials(input.value).replace(/\[credential removed\]/g, '').trim();
          input.value = cleaned ? cleaned + '\n\nPlease request private entry for this tool.' : 'Please request private entry for this tool.';
          if (cur) setDraft(cur, input.value);
          render(); input.focus();
        },
      });
      form.parentNode.insertBefore(popupWarnEl, form);
    } else if (!blocked && popupWarnEl) {
      popupWarnEl.remove(); popupWarnEl = null;
    }
    return blocked;
  }
  input.addEventListener('input', () => { if (cur) { setDraft(cur, input.value); cur.takeBackNote = ''; render(); } });
  input.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing || ev.keyCode === 229 || !enterSends()) return;
    ev.preventDefault(); form.requestSubmit();
  });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const c = cur;
    const targetThread = c.thread;
    const draft = input.value;
    if (syncPopupWarn()) return;
    const text = draft.trim();
    if (!text || send.disabled) return;
    c.takeBackNote = ''; render();
    c.sending = true; send.disabled = true;
    try {
      const seen = (c.data.items || []).filter((i) => i.type === 'human' && i.text === text).length;
      const out = await post(threadApi(c) + '/messages', { text });
      // Queued even when the lead failed to start, so the draft goes either way.
      if (c !== cur) {
        if (c.draft === draft) { c.draft = ''; if (getDraft(c) === draft) setDraft(c, ''); }
      } else if (input.value === draft) {
        input.value = ''; c.draft = ''; if (getDraft(c) === draft) setDraft(c, '');
      }
      if (gone || conversations[c.kind] !== c || c.thread !== targetThread) return;
      c.pending.push({ text, seen, id: out && out.id || null, at: out && out.at || null }); c.startError = out.start_error || ''; if (c === cur) sig = ''; showError(c, '');
      await poll(c);
    } catch (e) {
      if (!gone && conversations[c.kind] === c && c.thread === targetThread) showError(c, 'Message not sent: ' + e.message);
    }
    finally { c.sending = false; if (!gone && c === cur) render(); }
  });

  function refreshVisibleFollows() {
    if (gone || !isOpen || document.visibilityState === 'hidden') return;
    if (cur && cur.kind === 'lead' && cur.thread && (cur.followsOpen || cur.followsLoaded) && !cur.followsLoading) {
      void loadFollows(cur);
    }
  }
  window.addEventListener('focus', refreshVisibleFollows);
  document.addEventListener('visibilitychange', refreshVisibleFollows);

  function destroy() {
    gone = true;
    if (poller) poller.stop();
    button.remove(); shade.remove(); panel.remove();
    document.removeEventListener('keydown', onKeydown);
    mobile.removeEventListener('change', mountButton);
    document.removeEventListener('visibilitychange', markNotices);
    document.removeEventListener('visibilitychange', refreshVisibleFollows);
    window.removeEventListener('focus', refreshVisibleFollows);
    window.removeEventListener('resize', markNotices);
    isOpen = false;
    window.WCPopup = null;
  }
  function drop(kind) {
    delete conversations[kind];
    const other = conversations.lead || conversations.assistant;
    if (!other) destroy(); else if (cur.kind === kind) show(other); else paintChrome();
  }

  function sameProject(a, b) {
    return Boolean(a && b && a.machine === b.machine && a.path === b.path);
  }

  function makeConversation(kind) {
    return { uid: ++convSeq, kind, thread: null, project: null, data: null, etagThread: null, appliedEtag: null, ensured: false, newest: '', newestAny: '', noticeIds: [], pending: [], draft: '', error: '', startError: '', sending: false, pollInFlight: null, ensuring: false, takingBack: {}, restoredTakeBacks: new Set(), pendingRecoveries: new Map(), takeBackNote: '', follows: [], followsLoaded: false, followsLoading: false, followsError: '', followsOpen: false, followStopping: {}, followsSeq: 0, resumingChat: false };
  }

  // `offered` is nav.js's reading: { lead?: { thread, project }, assistant?: { thread } }.
  function update(offered) {
    let threadAssignedOnCur = false;
    for (const kind of ['lead', 'assistant']) {
      const next = offered[kind];
      if (!next) { delete conversations[kind]; continue; }
      const prev = conversations[kind];
      const threadChanged = Boolean(prev && ((next.thread && prev.thread && prev.thread !== next.thread) || (!next.thread && prev.thread && !prev.ensured)));
      const changed = (kind === 'lead' && prev && !sameProject(prev.project, next.project)) || threadChanged;
      if (changed && prev === cur && input.value !== prev.draft) setDraft(prev, input.value);
      const c = (!changed && prev) || (conversations[kind] = makeConversation(kind));
      c.project = next.project || null;
      if (next.thread) {
        if (c.thread === next.thread) c.ensured = false;
        if (!c.thread && c === cur) threadAssignedOnCur = true;
        c.thread = next.thread;
        if (!c.draft) {
          c.draft = getDraft(c);
          if (c === cur && !input.value) input.value = c.draft;
        }
      }
    }
    const first = conversations.lead || conversations.assistant;
    if (!first) { destroy(); return; }
    // The project lead is the default; an open panel or the user's own pick is never switched away.
    if (!cur || conversations[cur.kind] !== cur) show(cur && conversations[cur.kind] ? conversations[cur.kind] : first);
    else if (cur !== first && !picked && !isOpen) show(first);
    else if (threadAssignedOnCur) show(cur);
    else paintChrome();
  }

  window.WCPopup = { update };
  update(window.__wcPopup || {});
  if (!gone) startPolling();
})();
