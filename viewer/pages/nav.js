(function () {
  'use strict';
  // Shared by every page (nav.js loads first): calls fn every ms while the tab is visible, does
  // nothing on a tick while hidden, and on becoming visible calls fn once and restarts the
  // interval so the next tick is a full ms later. stop() removes it for good.
  window.wcPoller = function (fn, ms) {
    let id = setInterval(tick, ms), stopped = false;
    function tick() { if (!stopped && document.visibilityState === 'visible') fn(); }
    function onShow() {
      if (stopped || document.visibilityState !== 'visible') return;
      clearInterval(id); id = setInterval(tick, ms); fn();
    }
    document.addEventListener('visibilitychange', onShow);
    return { stop() { stopped = true; clearInterval(id); document.removeEventListener('visibilitychange', onShow); } };
  };
  // Notice identities are shared by the full assistant thread and its popup.
  window.WCNotices = {
    isSourceNotice(item) { return item.type === 'notice' && typeof item.id === 'string' && !!item.id && typeof item.thread === 'string' && !!item.thread; },
    isFinished(item) { return Boolean(item && item.type === 'notice' && item.kind === 'delegation_finished'); },
    isScheduled(item) { return Boolean(item && item.type === 'notice' && item.kind === 'scheduled_run'); },
    scheduledRow(item, cls, schedules) {
      const row = document.createElement('div');
      row.className = (cls ? cls + ' ' : '') + 'scheduled-run-notice';
      row.dataset.runId = item.id;
      row.append(document.createTextNode('◷  Scheduled: '));
      const title = document.createElement(schedules.has(item.schedule_id) ? 'button' : 'span');
      title.textContent = item.title || 'Scheduled work';
      if (title.tagName === 'BUTTON') {
        title.type = 'button';
        title.addEventListener('click', event => {
          event.stopPropagation();
          schedules.open(item.schedule_id);
        });
      }
      const detail = document.createElement('span');
      detail.className = 'scheduled-run-detail';
      detail.textContent = [item.detail, schedules.zoneNote?.(item.zone)].filter(Boolean).join(' · ');
      row.append(title, document.createTextNode(' · '), detail);
      return row;
    },
    finishedRow(item, cls) {
      const row = document.createElement('div');
      row.className = (cls ? cls + ' ' : '') + 'delegation-notice';
      if (item.id) row.dataset.noticeId = item.id;
      const top = document.createElement('div');
      top.className = 'delegation-notice-head';
      const dateObj = new Date(item.at);
      const stamp = Number.isNaN(dateObj.getTime()) ? '' : dateObj.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      if (stamp) top.append(document.createTextNode(stamp + ' · '));
      top.append(document.createTextNode('Finished: '));
      const link = document.createElement(/^[a-z0-9][a-z0-9-]*$/.test(item.thread || '') ? 'a' : 'span');
      link.textContent = item.title || 'Untitled thread';
      if (link.tagName === 'A') link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(item.thread);
      top.append(link);
      if (item.target_finish_label) top.append(document.createTextNode(' — ' + item.target_finish_label));
      row.append(top);
      if (item.summary) {
        const summary = document.createElement('div');
        summary.className = 'delegation-notice-summary';
        summary.textContent = item.summary;
        row.append(summary);
      }
      return row;
    },
    seen(thread) { try { const value = JSON.parse(localStorage.getItem('wc-seen-notices:' + thread) || '[]'); return new Set(Array.isArray(value) ? value : []); } catch (e) { return new Set(); } },
    unread(thread, items) { const seen = this.seen(thread); return (items || []).some(i => this.isSourceNotice(i) && !seen.has(i.id)); },
    mark(thread, root, top, bottom) {
      if (document.visibilityState !== 'visible') return;
      const seen = this.seen(thread); let changed = false;
      root.querySelectorAll('[data-notice-id]').forEach(row => { const r = row.getBoundingClientRect(); if (r.height && r.bottom > top && r.top < bottom && !seen.has(row.dataset.noticeId)) { seen.add(row.dataset.noticeId); changed = true; } });
      if (changed) try { localStorage.setItem('wc-seen-notices:' + thread, JSON.stringify([...seen])); } catch (e) { /* storage blocked */ }
    },
    first(thread, root) { const seen = this.seen(thread); return [...root.querySelectorAll('[data-notice-id]')].find(row => !seen.has(row.dataset.noticeId)); },
    row(item, cls) {
      const row = document.createElement('div'); row.className = cls; row.dataset.noticeId = item.id;
      const date = new Date(item.at); const stamp = Number.isNaN(date.getTime()) ? '' : date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      row.append(document.createTextNode([stamp, item.text, item.project].filter(Boolean).join(' · ') + ' · '));
      const link = document.createElement(/^[a-z0-9][a-z0-9-]*$/.test(item.thread || '') ? 'a' : 'span'); link.textContent = item.title || 'Thread';
      if (link.tagName === 'A') link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(item.thread);
      row.append(link); return row;
    }
  };
  // Shared desktop edge-tab touch reveal and collapse state controller for Threads, Projects and Agents.
  window.WCEdgeTabs = (() => {
    const clearReveal = () => document.querySelectorAll('.col-edge').forEach((edge) => edge.classList.remove('touch-reveal'));
    document.addEventListener('pointerdown', (e) => {
      const edge = e.target.closest('.col-edge');
      if (!edge) clearReveal();
      else if (e.pointerType === 'touch' && !e.target.closest('.col-toggle')) {
        clearReveal();
        edge.classList.add('touch-reveal');
      }
    });
    function bind({ button, target, collapsedClass, storageKey, label }) {
      const btn = document.getElementById(button);
      if (!btn) return;
      const edge = btn.closest('.col-edge');
      let collapsed = false;
      try { collapsed = localStorage.getItem(storageKey) === '1'; } catch (e) { /* current-visit fallback */ }
      const apply = (shut) => {
        collapsed = Boolean(shut);
        if (target && collapsedClass) target.classList.toggle(collapsedClass, collapsed);
        if (edge) edge.classList.toggle('is-collapsed', collapsed);
        btn.setAttribute('aria-expanded', String(!collapsed));
        btn.title = (collapsed ? 'Show ' : 'Hide ') + label;
        btn.setAttribute('aria-label', btn.title);
      };
      apply(collapsed);
      btn.addEventListener('click', () => {
        apply(!collapsed);
        try { localStorage.setItem(storageKey, collapsed ? '1' : '0'); } catch (e) { /* this visit only */ }
        clearReveal();
        window.dispatchEvent(new Event('resize'));
      });
    }
    return { clearReveal, bind };
  })();
  // The header every app page shares: logo, hub line, the Projects / Threads / Agents control
  // with the live agent count and the Needs you count.
  const host = document.getElementById('app-nav');
  if (!host) return;
  const current = host.getAttribute('data-current');
  const API = '/wheelchair/api';

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  const brand = el('a', 'brand');
  brand.href = '/wheelchair/app/projects';
  const logo = el('span', 'logo');
  logo.setAttribute('aria-hidden', 'true');
  // A fixed wheelchair mark; no page data goes through innerHTML.
  logo.innerHTML = '<svg width="18" height="18" viewBox="0 0 64 64" fill="none" stroke="currentColor" '
    + 'stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round">'
    + '<circle cx="27" cy="41" r="17"></circle>'
    + '<path d="M27 24A17 17 0 0 1 44 41"></path>'
    + '<path d="M10 6l4 1.5 5 22.5h26l3 17"></path>'
    + '<circle cx="27" cy="41" r="4" fill="currentColor" stroke="none"></circle>'
    + '<circle cx="51" cy="56" r="4.6" fill="currentColor" stroke="none"></circle></svg>';
  brand.append(logo, el('span', 'brand-name', 'wheelchair'));
  brand.setAttribute('aria-label', 'wheelchair');
  host.appendChild(brand);

  const hub = el('div', 'hubline');
  hub.hidden = true;
  const hubDot = el('span', 'dot');
  const hubName = el('span', 'mono', '');
  const hubText = el('span', '', '');
  hub.append(hubDot, hubName, hubText);
  host.appendChild(hub);

  const seg = el('nav', 'seg');
  seg.setAttribute('aria-label', 'Views');
  const links = [
    ['projects', 'Projects', '/wheelchair/app/projects'],
    ['threads', 'Threads', '/wheelchair/app/threads'],
    ['agents', 'Agents', '/wheelchair/app/agents'],
    ['settings', 'Settings', '/wheelchair/app/settings'],
  ];
  let sessionCount = null;
  let settingsLink = null;
  let alertDot = null;
  for (const [key, label, href] of links) {
    const a = el('a', '');
    a.href = href;
    if (key === 'settings') {
      // Phones show a small gear in place of the word (app.css, 480px block); the name stays.
      // Hidden by CSS above 480px, not by the hidden attribute: app.css's [hidden] rule is
      // !important and would keep it hidden on phones too, leaving an empty button.
      const gear = el('span', 'gear');
      gear.setAttribute('aria-hidden', 'true');
      gear.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
        + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle>'
        + '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06'
        + 'a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09'
        + 'A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06'
        + 'a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09'
        + 'A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06'
        + 'a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09'
        + 'a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06'
        + 'a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09'
        + 'a1.65 1.65 0 0 0-1.51 1z"></path></svg>';
      a.append(gear, el('span', 'lbl', label));
      a.setAttribute('aria-label', label);
      settingsLink = a;
      alertDot = el('span', 'usage-dot');
      alertDot.hidden = true;
      alertDot.setAttribute('aria-hidden', 'true');
      a.append(alertDot);
    } else {
      a.textContent = label;
    }
    if (key === 'agents') {
      sessionCount = el('span', 'count', '');
      sessionCount.hidden = true;
      a.append(sessionCount);
    }
    if (key === current) a.setAttribute('aria-current', 'page');
    seg.appendChild(a);
  }
  host.appendChild(seg);
  host.appendChild(el('span', 'spacer'));

  const needs = el('a', 'needs-count none');
  needs.href = '/wheelchair/app/projects';
  const needsLabel = el('span', 'lbl', 'Needs you: ');
  const needsN = el('span', 'n', '–');
  needs.append(needsLabel, needsN);
  needs.setAttribute('aria-label', 'Needs you');
  host.appendChild(needs);

  function syncLayout() {
    if (window.innerWidth > 480) { host.classList.remove('nav-wrapped'); return; }
    // Measure the natural one-row layout with the selected link's actual font weight.
    host.classList.remove('nav-wrapped');
    // Prevent the segment from shrinking before measuring its natural content width.
    const previousFlex = seg.style.flex;
    seg.style.flex = 'none';
    const style = getComputedStyle(host);
    const children = Array.from(host.children).filter(child => getComputedStyle(child).display !== 'none');
    const needed = children.reduce((sum, child) => {
      return sum + child.getBoundingClientRect().width;
    }, 0) + (parseFloat(getComputedStyle(brand).marginRight) || 0)
      + (parseFloat(style.columnGap) || 0) * (children.length - 1)
      + (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    seg.style.flex = previousFlex;
    host.classList.toggle('nav-wrapped', needed > host.clientWidth);
  }
  function syncHeight() {
    syncLayout();
    document.documentElement.style.setProperty('--nav-h', host.getBoundingClientRect().height + 'px');
  }
  syncHeight();
  if (window.ResizeObserver) new ResizeObserver(syncHeight).observe(host);
  window.addEventListener('resize', syncHeight);
  new MutationObserver(syncHeight).observe(host, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });

  async function refreshNeeds() {
    try {
      const res = await fetch(API + '/features');
      if (!res.ok) return;
      const data = await res.json();
      const n = Array.isArray(data.needs) ? data.needs.length : 0;
      needsN.textContent = String(n);
      needs.setAttribute('aria-label', 'Needs you: ' + n);
      needs.className = 'needs-count' + (n ? '' : ' none');
      showTabNeeds(n);
    } catch (e) { /* keep the last count */ }
  }

  // The browser tab shows the Needs you count: "(2) " before the page's own title and a dot on
  // the icon; with nothing waiting, the plain title and the normal icon. Pages set their own
  // title (thread name, document name), so the prefix is re-applied whenever the title changes.
  let tabNeeds = 0;
  // The page's own title. Only the page changes it: this code's own writes are dropped from the
  // observer's queue right after they are made, so nothing compares title text.
  let baseTitle = document.title;
  const titleEl = document.querySelector('title');
  const titleObserver = titleEl && window.MutationObserver
    ? new MutationObserver(() => { baseTitle = document.title; applyTabTitle(); })
    : null;
  if (titleObserver) titleObserver.observe(titleEl, { childList: true, characterData: true, subtree: true });
  const iconLink = document.querySelector('link[rel="icon"]');
  const plainIcon = iconLink ? iconLink.getAttribute('href') : null;
  const dotIcon = plainIcon && plainIcon.includes('</svg>')
    ? plainIcon.replace('</svg>', "<circle cx='51' cy='13' r='12' fill='%23e5484d' stroke='%2314161a' stroke-width='3'/></svg>")
    : null;
  function applyTabTitle() {
    document.title = (tabNeeds ? '(' + tabNeeds + ') ' : '') + baseTitle;
    if (titleObserver) titleObserver.takeRecords();
  }
  function showTabNeeds(n) {
    tabNeeds = n;
    applyTabTitle();
    if (iconLink && dotIcon) {
      const want = n ? dotIcon : plainIcon;
      if (iconLink.getAttribute('href') !== want) iconLink.setAttribute('href', want);
    }
  }

  async function refreshSessions() {
    try {
      const res = await fetch(API + '/sessions');
      if (!res.ok) return;
      const groups = await res.json();
      if (!Array.isArray(groups)) return;
      const hubGroup = groups.find((g) => g.hub === true);
      const others = groups.filter((g) => g.hub !== true);
      const workers = others.filter((g) => g.reachable).length;
      if (hubGroup) {
        hub.hidden = false;
        hubDot.style.background = hubGroup.reachable ? '' : 'var(--bad)';
        hubName.textContent = hubGroup.machine;
        hubText.textContent = 'hub · ' + workers + (workers === 1 ? ' worker' : ' workers') + ' online';
      }
      const agentsResponse = await fetch(API + '/agents');
      if (!agentsResponse.ok) return;
      const agents = await agentsResponse.json();
      function count(node) { return (node.live === true ? 1 : 0) + (node.children || []).reduce((n, child) => n + count(child), 0); }
      const total = (agents.leads || []).reduce((n, lead) => n + count(lead.session), 0);
      sessionCount.textContent = String(total);
      sessionCount.hidden = false;
    } catch (e) { /* keep the last line */ }
  }

  // The Settings dot: on while a provider's week is running short and nobody has opened Usage.
  function showDot(on) {
    if (!alertDot) return;
    alertDot.hidden = !on;
    settingsLink.setAttribute('aria-label', on ? 'Settings, usage needs a look' : 'Settings');
  }
  async function refreshAlert() {
    try {
      const res = await fetch(API + '/usage/alert');
      if (!res.ok) return;
      const data = await res.json();
      showDot(data.dot === true);
    } catch (e) { /* keep the last state */ }
  }
  // The Settings page tells us when Usage was opened and the alerts were marked seen.
  window.addEventListener('wc-usage-seen', () => showDot(false));

  refreshNeeds();
  refreshSessions();
  refreshAlert();
  setInterval(refreshAlert, 300000);
  // Not wcPoller: the count must keep updating while the tab is in the background, since that is
  // when the tab title and icon are the only signal. Every 10 s visible, every 30 s hidden.
  let needsTicks = 0;
  setInterval(() => {
    needsTicks += 1;
    if (document.visibilityState === 'visible' || needsTicks % 3 === 0) refreshNeeds();
  }, 10000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshNeeds(); });
  window.wcPoller(refreshSessions, 10000);

  // The conversation pop-up (assistant-popup.*): the assistant when it is on, and on a project
  // thread's page or when a project is selected on Projects, that project's lead; never the
  // conversation whose own page this is.
  let popupLoading = false, popupDirty = false, popupCss = false, popupSeq = 0;
  // The page's own deferred and module scripts define what loadPopup looks for, and DOMContentLoaded
  // follows the last of them. `load` covers this file being added after that event.
  const pageScripts = document.readyState === 'complete' ? Promise.resolve() : new Promise((resolve) => {
    document.addEventListener('DOMContentLoaded', resolve, { once: true });
    window.addEventListener('load', resolve, { once: true });
  });
  async function loadPopup() {
    const seq = ++popupSeq;
    if (popupLoading) { popupDirty = true; return; }
    popupLoading = true;
    try {
      const search = new URLSearchParams(location.search);
      const here = location.pathname === '/wheelchair/app/thread' ? search.get('id') || '' : null;
      const selectedMachine = location.pathname === '/wheelchair/app/projects' ? search.get('machine') || '' : '';
      const selectedProject = location.pathname === '/wheelchair/app/projects' ? search.get('project') || '' : '';
      const leadPath = here !== null
        ? '/project-lead?thread=' + encodeURIComponent(here)
        : (selectedMachine && selectedProject
          ? '/project-lead?machine=' + encodeURIComponent(selectedMachine) + '&project=' + encodeURIComponent(selectedProject)
          : null);
      const read = async (path) => {
        const res = await fetch(API + path);
        if (!res.ok) throw new Error('http ' + res.status);
        return res.json();
      };
      const [assistant, lead] = await Promise.all([read('/assistant'), leadPath === null ? null : read(leadPath)]);
      if (seq !== popupSeq) return;
      const offered = {};
      if (lead && lead.on === true && lead.project) offered.lead = { thread: lead.thread, project: lead.project };
      if (assistant && assistant.on === true && assistant.thread && assistant.thread !== here) offered.assistant = { thread: assistant.thread };
      window.__wcPopup = offered;
      if (window.WCPopup) { window.WCPopup.update(offered); return; }
      if (!offered.lead && !offered.assistant) return;
      if (!popupCss) {
        for (const name of ['assistant-popup.css', 'voice.css', 'linear-create-card.css']) {
          const href = '/wheelchair/assets/pages/' + name;
          if (document.querySelector('link[href="' + href + '"]')) continue;
          const css = el('link'); css.rel = 'stylesheet'; css.href = href; document.head.appendChild(css);
        }
        popupCss = true;
      }
      const load = (src) => new Promise((resolve) => { const s = el('script'); s.src = src; s.onload = resolve; s.onerror = resolve; document.head.appendChild(s); });
      await pageScripts;
      if (!window.WCMarkdown) await load('/wheelchair/assets/pages/md.js');
      if (!window.WCVoice) await load('/wheelchair/assets/pages/voice.js');
      if (!window.wcCredentialGuard) await load('/wheelchair/assets/pages/credential-guard.js');
      if (!window.WCProjectLeadDraft) await load('/wheelchair/assets/pages/project-lead-draft.js');
      if (!window.wcSendMessage) await load('/wheelchair/assets/pages/message-send.js');
      if (!window.WCPictureViewport) await load('/wheelchair/assets/pages/picture-viewport.js');
      if (!window.WCImagePopup) {
        const css = el('link'); css.rel = 'stylesheet'; css.href = '/wheelchair/assets/pages/image-popup.css';
        document.head.appendChild(css);
        await load('/wheelchair/assets/pages/image-popup.js');
      }
      if (!window.WCLinearCreateCard && !document.querySelector('script[src="/wheelchair/assets/pages/linear-create-card.js"]')) await load('/wheelchair/assets/pages/linear-create-card.js');
      await load('/wheelchair/assets/pages/assistant-popup.js');
    } catch (e) { /* retry on the next check */ }
    finally {
      popupLoading = false;
      if (popupDirty) { popupDirty = false; loadPopup(); }
    }
  }
  loadPopup();
  window.addEventListener('wc-project-change', () => {
    if (window.WCPopup && window.__wcPopup && window.__wcPopup.lead) {
      const next = {};
      if (window.__wcPopup.assistant) next.assistant = window.__wcPopup.assistant;
      window.__wcPopup = next;
      window.WCPopup.update(next);
    }
    loadPopup();
  });
  window.wcPoller(loadPopup, 30000);
})();
