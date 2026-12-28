(function () {
  'use strict';
  const LESSON_ROLE_PLURAL = { lead: 'leads', 'sub-lead': 'sub-leads', worker: 'workers', reviewer: 'reviewers', verifier: 'verifiers', mapper: 'mappers', designer: 'designers', researcher: 'researchers' };
  const tools = window.WHEELCHAIR_TOOLS || [];
  const PROVIDER_LABEL = Object.fromEntries(tools.map((t) => [t.provider, t.label]));
  const splitProviders = new Set(tools.filter(tool => tool.usage?.splitQuotas).map(tool => tool.provider));
  const API = '/wheelchair/api';
  const id = new URLSearchParams(location.search).get('id') || '';
  const T = API + '/threads/' + encodeURIComponent(id);
  const POLL_MS = 2000;
  const PINNED_KINDS = ['offer', 'idea', 'next_round', 'deferred', 'approval', 'progress'];
  // The offer's buttons press these fixed values; one map renders the buttons and marks the picked one.
  const OFFER_CHOICES = [
    ['take it into planning', 'Take it into planning', 'primary small'],
    ['keep talking first', 'Keep talking first', 'small'],
  ];

  let packageSummaries = [];
  let packageSummariesLoaded = false;
  let packageSummariesLoading = false;
  let packageStages = {};
  const choices = card => card.package ? [['take it on as a package', 'Take it on as a package', 'primary small'], OFFER_CHOICES[1]] : OFFER_CHOICES;
  const $ = (x) => document.getElementById(x);
  const errorEl = $('error'); const headEl = $('head'); const stubEl = $('stub-open');
  const baseEl = $('base-problem');
  const deadEl = $('dead'); const pinnedEl = $('pinned'); const waitEl = $('lead-wait');
  const delegationBarEl = el('section', 'delegation-bar');
  delegationBarEl.id = 'delegation-bar';
  delegationBarEl.setAttribute('role', 'status');
  delegationBarEl.setAttribute('aria-label', 'Active project lead handoff');
  delegationBarEl.hidden = true;
  headEl.insertAdjacentElement('afterend', delegationBarEl);
  const filesEl = $('files'); const filesPanel = $('files-panel'); const chatEl = $('chat'); const queuedNote = $('queued-note');
  const msgEl = $('msg'); const sendBtn = $('send');
  const filesSheet = $('files-sheet'); const filesClose = $('files-close'); const asidePanel = $('aside-panel');
  const DRAFT_KEY = id ? 'wc-draft:thread:' + id : '';
  const PAUSED_DRAFT_KEY = id ? 'wc-draft-paused:thread:' + id : '';
  function readDraft() {
    if (!DRAFT_KEY) return '';
    try { return localStorage.getItem(DRAFT_KEY) || ''; } catch (e) { return ''; }
  }
  function writeDraft(text) {
    if (!DRAFT_KEY) return;
    text = stripCredentials(text);
    try { if (text) localStorage.setItem(DRAFT_KEY, text); else localStorage.removeItem(DRAFT_KEY); }
    catch (e) { /* this page only */ }
  }
  function mergeScrubbedDraft(...chunks) {
    return chunks.filter(Boolean).join('\n\n');
  }
  function readPausedDraft() {
    if (!PAUSED_DRAFT_KEY) return null;
    try {
      const raw = localStorage.getItem(PAUSED_DRAFT_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return {
        base: stripCredentials(typeof parsed.base === 'string' ? parsed.base : ''),
        live: stripCredentials(typeof parsed.live === 'string' ? parsed.live : ''),
      };
    } catch (e) { return null; }
  }
  function writePausedDraft(state) {
    if (!PAUSED_DRAFT_KEY) return;
    try {
      if (!state) localStorage.removeItem(PAUSED_DRAFT_KEY);
      else localStorage.setItem(PAUSED_DRAFT_KEY, JSON.stringify({
        base: stripCredentials(state.base || ''),
        live: stripCredentials(state.live || ''),
      }));
    } catch (e) { /* this page only */ }
  }
  const nearBottom = () => window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
  // Fits the box to its text, up to the CSS max-height. Following the chat, the page moves with the box; further up it stays put.
  function sizeMsg() {
    const cs = getComputedStyle(msgEl), max = parseFloat(cs.maxHeight);
    const border = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    if (msgEl.offsetHeight + 1 >= max && msgEl.scrollHeight + border > max) { msgEl.style.overflowY = 'auto'; return; } // already full: a resize here stops Firefox scrolling to the caret
    const top = window.scrollY, below = nearBottom() ? document.body.scrollHeight - top : null;
    msgEl.style.height = msgEl.style.overflowY = '';
    const content = msgEl.value && max ? msgEl.scrollHeight + border : 0;
    if (content > msgEl.offsetHeight) msgEl.style.height = Math.min(max, content) + 'px';
    if (content > max) msgEl.style.overflowY = 'auto';
    const want = below === null ? top : document.body.scrollHeight - below;
    if (Math.abs(window.scrollY - want) >= 1) window.scrollTo(0, want);
  }
  let data = null;
  let gallerySelection = null;
  // The displayed interval and the most recent server page have independent cursors.
  let compactView = null, compactLatest = null, compactBehind = false, viewEpoch = 0, navigationToken = 0, olderRequest = null, timelineVersion = 0;
  let olderError = '';
  let sourceNotices = new Map(), sourceNoticeRevealed = new Set(), sourceNoticeLimit = 50, sourceNoticeRevision = null, sourceNoticeNext = 'start', sourceNoticeRequest = null, sourceNoticeVersion = 0;
  const olderButton = $('load-older');
  const cutoffOf = (out) => JSON.stringify(out.thread.imported || null);
  const searchPanel = $('thread-search'), searchOpen = $('thread-search-open'), searchInput = $('thread-search-query');
  const searchStatus = $('thread-search-status'), searchResults = $('thread-search-results');
  let searchGeneration = 0, searchAction = 0, searchSnapshot = null;
  function invalidateSearch() { searchGeneration++; searchAction++; searchSnapshot = null; }
  function searchMessage(message, retry = false) {
    searchStatus.replaceChildren(document.createTextNode(message));
    if (retry) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Retry';
      button.addEventListener('click', runSearch); searchStatus.append(' ', button);
    }
  }
  const searchTools = searchOpen.parentElement, searchJumps = document.querySelector('.thread-jumps');
  searchJumps.prepend(searchOpen);
  function searchForeground() { return menuOpen || !filesSheet.hidden || !asidePanel.hidden || !!overlay || !!document.querySelector('.wc-asst-panel:not([hidden]), .aside-list:not([hidden])'); }
  function closeSearch() { invalidateSearch(); searchResults.replaceChildren(); searchMessage(''); searchPanel.hidden = true; searchJumps.prepend(searchOpen); if (wideScreen.matches) searchOpen.focus({ preventScroll: true }); else if (!focusHead('search-direct')) focusHead('menu-toggle'); }
  function openSearch() { setMenuOpen(false); searchTools.append(searchOpen); searchPanel.hidden = false; searchPanel.scrollIntoView({ block: 'start' }); searchInput.focus({ preventScroll: true }); }
  searchOpen.addEventListener('click', openSearch);
  $('thread-search-close').addEventListener('click', closeSearch);
  searchPanel.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); if (!searchForeground()) closeSearch(); } });
  searchInput.addEventListener('input', () => { invalidateSearch(); searchResults.replaceChildren(); searchMessage(''); });
  $('thread-search-form').addEventListener('submit', (event) => { event.preventDefault(); void runSearch(); });
  async function runSearch() {
    invalidateSearch();
    const generation = searchGeneration, query = searchInput.value.trim(), cutoff = compactView?.cutoff;
    searchResults.replaceChildren();
    if (!query || Array.from(query).length > 120) { searchMessage('Enter a phrase of 1–120 characters.'); return; }
    searchMessage('Searching…');
    try {
      const params = new URLSearchParams({ compact: '1', search: query });
      const res = await fetch(T + '/chat?' + params, { cache: 'no-store' });
      if (!res.ok) throw new Error('Search failed');
      const out = await res.json();
      if (generation !== searchGeneration || searchPanel.hidden || cutoff !== compactView?.cutoff) return;
      if (out.import_identity !== cutoff) { searchMessage('The thread changed. Search again.', true); return; }
      searchSnapshot = out;
      searchMessage(out.hits.length ? `${out.hits.length} result${out.hits.length === 1 ? '' : 's'}${out.has_more ? ' · More results available' : ''} · Select a result to open its message` : 'No matches found.');
      for (const hit of out.hits) {
        const row = document.createElement('button'); row.type = 'button'; row.className = 'thread-search-result';
        const label = document.createElement('strong'); label.textContent = hit.author + ' · ' + (hit.at ? new Date(hit.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
        const go = document.createElement('span'); go.className = 'thread-search-go'; go.textContent = 'Open ↗';
        const excerpt = document.createElement('p'), mark = document.createElement('mark');
        const x = hit.excerpt; mark.textContent = x.match;
        excerpt.append(document.createTextNode((x.truncated_before ? '…' : '') + x.before), mark, document.createTextNode(x.after + (x.truncated_after ? '…' : '')));
        row.append(label, go, excerpt); row.addEventListener('click', () => void openSearchHit(hit, out, generation)); searchResults.append(row);
      }
    } catch (error) { if (generation === searchGeneration && !searchPanel.hidden) searchMessage('Could not search this thread.', true); }
  }
  async function openSearchHit(hit, snapshot, generation) {
    const action = ++searchAction;
    const active = () => action === searchAction && generation === searchGeneration && !searchPanel.hidden && searchSnapshot === snapshot;
    const current = () => active() && !searchForeground();
    const summary = () => searchMessage(`${snapshot.hits.length} result${snapshot.hits.length === 1 ? '' : 's'}${snapshot.has_more ? ' · More results available' : ''} · Select a result to open its message`);
    if (!current()) return;
    searchMessage('Opening message…');
    if (compactView?.cutoff !== snapshot.import_identity || compactLatest?.page.revision !== snapshot.revision || compactView?.revision !== snapshot.revision) {
      searchMessage('The thread changed. Search again to open this message.', true); return;
    }
    // A selection may have deferred drawing a newer version of this same row.
    if (sigs.chat !== null) sigs.chat = null;
    const selection = window.getSelection(); if (selection && selectingInChat()) selection.removeAllRanges();
    render({ keepPlace: true });
    const search = { snapshot, current, stale: false };
    const node = await focusChatTarget('row', hit.key, false, search);
    if (!active()) return;
    if (search.stale || compactView?.cutoff !== snapshot.import_identity || compactLatest?.page.revision !== snapshot.revision || compactView?.revision !== snapshot.revision) searchMessage('The thread changed. Search again to open this message.', true);
    else if (!current() || node) summary();
    else searchMessage('Could not open this result. Search again.', true);
  }
  function projectedNotices(view) {
    const dates = view.rows.map((row) => row.item?.at || view.bodies[row.card_id]?.at || '').filter(Boolean);
    const first = dates[0], last = dates.at(-1);
    const eligible = [...sourceNotices.values()].filter((item) =>
      (!view.older || !first || item.at >= first) &&
      (!view.newer && !compactBehind || !last || item.at <= last));
    eligible.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    const history = eligible.filter((item) => !sourceNoticeRevealed.has(item.id));
    const visible = new Set(history.slice(-sourceNoticeLimit).map((item) => item.id));
    return { notices: [...sourceNotices.values()].filter((item) => sourceNoticeRevealed.has(item.id) || visible.has(item.id))
      .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)), remaining: history.length > sourceNoticeLimit };
  }
  const comparisonOf = (row) => row.comparison || row.item?.comparison;
  const comparisonCard = (row) => ({
    id: row.key || 'comparison:' + comparisonOf(row).id,
    kind: 'comparison',
    comparison: comparisonOf(row),
    at: row.at || row.item?.at || comparisonOf(row).at,
  });
  function compactData(out, view) {
    const bodies = { ...view.bodies, ...out.card_bodies };
    const order = { ...view.order, ...out.card_order };
    let rows = view.rows, moreNotices = false;
    if (out.thread.assistant && sourceNotices.size) {
      const { notices, remaining } = projectedNotices(view);
      moreNotices = remaining;
      let next = 0;
      const noticeRow = (item) => ({ key: 'notice:' + item.id, item });
      rows = [];
      for (const row of view.rows) {
        const at = row.at || row.item?.at || comparisonOf(row)?.at || bodies[row.card_id]?.at || '';
        while (next < notices.length && notices[next].at < at) rows.push(noticeRow(notices[next++]));
        rows.push(row);
      }
      while (next < notices.length) rows.push(noticeRow(notices[next++]));
    }
    const items = rows.filter((row) => row.item && !comparisonOf(row)).map((row) => row.item);
    const timelineCards = rows.map((row) => {
      if (comparisonOf(row)) return comparisonCard(row);
      if (row.gallery) return { id: 'gallery', kind: 'gallery', at: out.gallery?.members[out.gallery.anchor]?.at };
      if (row.mockup_reply) return { id: row.key, kind: 'mockup_reply', reply: row.mockup_reply, at: row.at };
      return bodies[row.card_id];
    }).filter(Boolean);
    const keys = new Set(rows.map((r) => r.key));
    const pins = new Set(out.pinned);
    for (const [cardId, target] of Object.entries(out.replacement_targets || {})) {
      if (!keys.has(target) || dismissedExposedWarnings[target]) pins.add(cardId);
    }
    const ids = [...new Set([...timelineCards.filter((c) => c.kind !== 'gallery' && c.kind !== 'mockup_reply' && c.kind !== 'comparison').map((c) => c.id), ...out.active, ...pins])];
    ids.sort((a, b) => (order[a] ?? Infinity) - (order[b] ?? Infinity));
    return withArchiveFloor({ ...out, items, cards: ids.map((id) => bodies[id]).filter(Boolean), pinned: [...pins].map((id) => bodies[id]).filter(Boolean),
      _rows: rows, _moreNotices: moreNotices, _timelineCards: timelineCards, _activeCards: out.active.map((id) => bodies[id]).filter(Boolean) });
  }
  // An Archive the hub accepted for this tab stays in effect over any older chat result until a fresh read agrees.
  function withArchiveFloor(out) {
    const floor = window.WCArchiveFloor;
    if (!out || !out.thread || !floor) return out;
    const had = Boolean(floor.get(out.thread.id));
    const thread = floor.apply(out.thread);
    // The thread was reopened (a newer incarnation): the list must stop holding it archived too.
    if (had && !floor.get(out.thread.id)) setTimeout(() => window.dispatchEvent(new Event('wc-threads-refresh')), 0);
    return { ...out, thread };
  }
  function pageView(out) { return { rows: out.page.rows, older: out.page.older, newer: out.page.newer, revision: out.page.revision, cutoff: cutoffOf(out), bodies: out.card_bodies, order: out.card_order }; }
  function joinLatest(view, latest) {
    const newest = new Set(latest.rows.map((row) => row.key));
    const overlap = view.rows.findIndex((row) => newest.has(row.key));
    if (overlap < 0) return null;
    return { ...view, rows: [...view.rows.slice(0, overlap), ...latest.rows], newer: latest.newer,
      bodies: { ...view.bodies, ...latest.bodies }, order: { ...view.order, ...latest.order } };
  }
  function updateOlderButton(error = olderError) {
    olderError = error;
    const moreNotices = data?._moreNotices || (compactLatest?.notice_revision && sourceNoticeNext);
    olderButton.hidden = !compactView || !(compactView.older || moreNotices);
    olderButton.disabled = Boolean(olderRequest || (!compactView?.older && sourceNoticeRequest));
    olderButton.textContent = olderRequest ? 'Loading older messages…' : error ? 'Retry loading older messages' : 'Load older messages';
    olderButton.title = error;
  }
  async function compactPage(mode, value) {
    const params = new URLSearchParams({ compact: '1', [mode]: value });
    const res = await fetch(T + '/chat?' + params);
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { const error = new Error(out.detail || out.error || 'http ' + res.status); error.status = res.status; throw error; }
    return out;
  }
  function installView(view) {
    if (compactView?.revision === view.revision) {
      const previous = new Map(compactView.rows.map((row) => [row.key, row]));
      view = { ...view, rows: view.rows.map((row) => previous.get(row.key) || row) };
    }
    if (compactView?.revision !== view.revision || compactView.rows.length !== view.rows.length ||
        compactView.rows.some((row, i) => row !== view.rows[i])) timelineVersion++;
    compactView = view;
    compactBehind = Boolean(view.newer || (compactLatest && view.rows.at(-1)?.key !== compactLatest.page.rows.at(-1)?.key));
    data = compactData(compactLatest, view);
    updateOlderButton();
  }
  function supersedeView() {
    olderRequest = null;
    updateOlderButton('');
    return ++viewEpoch;
  }
  async function loadOlder() {
    if (!compactView || olderRequest || (!compactView.older && sourceNoticeRequest)) return;
    navigationToken++;
    if (!compactView.older) {
      const place = chatPlace(true), epoch = viewEpoch;
      const previousLimit = sourceNoticeLimit;
      sourceNoticeLimit += 50;
      updateOlderButton('');
      try { await syncCompactNotices(true); }
      catch (e) {
        if (epoch === viewEpoch) {
          sourceNoticeLimit = previousLimit;
          updateOlderButton(e.message);
        }
        return;
      }
      if (!compactView || epoch !== viewEpoch) return;
      sourceNoticeVersion++; installView(compactView);
      sigs.chat = null; render({ keepPlace: true }); restorePlace({ ...place, near: false });
      return;
    }
    const request = { epoch: viewEpoch, before: compactView };
    olderRequest = request;
    let failure = '';
    updateOlderButton('');
    try {
      const out = await compactPage('older', request.before.older);
      const current = compactView;
      if (olderRequest !== request || request.epoch !== viewEpoch || current.older !== request.before.older ||
          cutoffOf(out) !== current.cutoff || out.page.revision !== current.revision) return;
      const place = chatPlace(true);
      const page = pageView(out), existing = new Set(current.rows.map((r) => r.key));
      installView({ ...current, rows: [...page.rows.filter((r) => !existing.has(r.key)), ...current.rows], older: page.older, bodies: { ...current.bodies, ...page.bodies }, order: { ...current.order, ...page.order } });
      sigs.chat = null; render({ keepPlace: true }); restorePlace({ ...place, near: false });
    } catch (e) { failure = e.message; }
    finally { if (olderRequest === request) { olderRequest = null; updateOlderButton(failure); } }
  }
  olderButton.addEventListener('click', loadOlder);
  function chatTarget(mode, value) {
    if (mode === 'card') return document.getElementById('card-' + value);
    // A row's node key is its server key, with "#n" added when two rows share it.
    if (mode === 'row') return chatEl.querySelector('[data-key="' + CSS.escape(value) + '"], [data-key="' + CSS.escape(value + '#1') + '"]');
    return chatEl.querySelector('[data-message-id="' + CSS.escape(value) + '"]');
  }
  // The first reply that presented a design card: {key, member}, from rows this page already holds (the full chat fallback).
  function localMockupTarget(member) {
    // Like the compact projection: a card introduced by a version without a reply keeps its legacy home; reuse never moves it.
    const g = data?.gallery, src = g?.sources?.[member], from = src && g.versions.find((v) => v.id === src);
    if ((data?.mockup_replies || []).length && !from?.reply_id && (data.cards || []).some((c) => c.id === member)) return null;
    const reply = (data?.mockup_replies || []).find((r) => (r.mockup_reply.members || []).includes(member));
    return reply ? { key: reply.key, member } : null;
  }
  // Selects a member inside a group node that is already drawn.
  function selectInGroup(node, member) {
    const occ = node.querySelector('[data-group]')?.dataset.group || node.dataset.group;
    const item = occ && node.querySelector('.mg-item[data-member="' + CSS.escape(member) + '"]');
    if (!item) return;
    groupPicks.set(occ, member);
    item.click();
  }
  async function focusChatTarget(mode, value, defaultGallery = false, search = null) {
    if (!data) return null;
    let mockupTarget = null;
    let comparisonEntry = null;
    let comparisonKey = null;
    if (mode === 'card' || (mode === 'row' && value.startsWith('comparison:'))) {
      for (const row of data._timelineCards || fallbackTimeline(data)) {
        if (row.kind !== 'comparison') continue;
        const entry = row.comparison.entries.find((candidate) => mode === 'card'
          ? candidate.built?.card?.id === value : row.id + ':' + candidate.id === value);
        if (entry) {
          comparisonEntry = entry.id;
          comparisonKey = row.id;
          break;
        }
      }
    }
    if (mode === 'card' && data?.gallery) {
      const gallery = data.gallery;
      const member = gallery.aliases?.[value] || value;
      if (!compactView) mockupTarget = localMockupTarget(member);
      const legacyHere = !compactView && !mockupTarget;
      const versions = [...gallery.versions].reverse();
      const version = versions.find((v) => v.members.includes(member));
      if (defaultGallery) gallerySelection = galleryDefault(gallery);
      else if (legacyHere && version) gallerySelection = { version: version.id, index: version.members.indexOf(member) };
      else if (legacyHere && gallery.earlier?.members.includes(member)) gallerySelection = { version: 'earlier', index: gallery.earlier.members.indexOf(member) };
      if (legacyHere && (defaultGallery || version || gallery.earlier?.members.includes(member))) {
        updateGallery(true);
        value = gallery.anchor;
      }
    }
    const token = ++navigationToken;
    if (search && (!search.current() || compactView?.revision !== search.snapshot.revision || compactLatest?.page.revision !== search.snapshot.revision || compactView?.cutoff !== search.snapshot.import_identity)) return null;
    let node = comparisonKey ? chatTarget('row', comparisonKey) : mockupTarget ? chatTarget('row', mockupTarget.key) : mode === 'card' && data?.gallery?.anchor === value && !compactView ? chatEl.querySelector('[data-key=gallery]') : chatTarget(mode, value);
    const wanted = mode === 'card' && data?.gallery ? (data.gallery.aliases?.[value] || value) : null;
    if ((!node || (compactView && wanted && data.gallery.members[wanted])) && compactView) {
      const cutoff = compactView.cutoff;
      supersedeView();
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          const out = await compactPage(mode, value);
          if (search && (cutoffOf(out) !== cutoff || out.page.revision !== search.snapshot.revision || compactView?.revision !== search.snapshot.revision || compactLatest?.page.revision !== search.snapshot.revision)) search.stale = true;
          if (token !== navigationToken || compactView?.cutoff !== cutoff || (search && (!search.current() || search.stale))) return null;
          if (cutoffOf(out) === cutoff && (!search || out.page.revision === search.snapshot.revision) && out.page.revision === compactLatest?.page.revision &&
              compactView.revision === compactLatest.page.revision) {
            supersedeView();
            installView(pageView(out));
            render({ keepPlace: true });
            if (out.comparison_target) {
              const target = out.comparison_target;
              comparisonEntry = target.entry?.id || target.entry;
              node = chatTarget('row', target.key || 'comparison:' + target.group);
            } else if (out.mockup_target) {
              mockupTarget = out.mockup_target;
              node = chatTarget('row', out.mockup_target.key);
            } else {
              if (!defaultGallery && out.gallery_target) gallerySelection = { version: out.gallery_target.version, index: out.gallery_target.index };
              node = out.gallery_target || (defaultGallery && out.gallery) ? chatEl.querySelector('[data-key=gallery]') : chatTarget(mode, value);
              updateGallery(true);
            }
            break;
          }
          if (attempt === 2) throw new Error('The thread changed while opening the entry. Please try again.');
          await poll(true);
          if (token !== navigationToken || compactView?.cutoff !== cutoff || (search && !search.current())) return null;
        }
      } catch (e) {
        if (token === navigationToken && !search) showError('Could not open the chat entry: ' + e.message);
      }
    }
    if (!node && mode === 'card' && data?.gallery && token === navigationToken && !chatEl.querySelector('[data-key=gallery]')) {
      // No legacy row to land on: the card still names a saved version, so open exactly that version and screen in the overlay.
      const g = data.gallery, member = g.aliases?.[value] || value;
      const v = [...g.versions].reverse().find((x) => x.members.includes(member));
      if (v) { openMockups({ version: v.id, member, opener: null }); return overlay?.dialog || null; }
    }
    if (!node || token !== navigationToken || (search && !search.current())) return null;
    if (comparisonEntry) {
      selectInGroup(node, comparisonEntry);
      const item = node.querySelector('.mg-item[aria-current="true"]');
      if (item && !item.closest('[hidden]')) node = item;
    } else if (mockupTarget) {
      selectInGroup(node, mockupTarget.member);
      node = node.querySelector('.mg-item[aria-current="true"]') || node.querySelector('.mg-eyebrow') || node;
    } else if (node.dataset.key === 'gallery') node = node.querySelector('.gallery-heading');
    if (!node.matches('button')) node.tabIndex = -1;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: 'center' });
    syncJump();
    return node;
  }
  window.WCChatFocus = focusChatTarget;
  let initialHash = true;
  function followChatHash() {
    if (!data) return;
    // `#mockups-<screen>` is where a full-size picture returns to the Mockups overlay.
    const overlayHash = /^#mockups(?:-(.+))?$/.exec(location.hash);
    if (overlayHash) {
      let member = null, version = null;
      try { const [m, v] = (overlayHash[1] || '').split('&version='); member = m ? decodeURIComponent(m) : null; version = v ? decodeURIComponent(v) : null; } catch { /* no member */ }
      history.replaceState(null, '', location.pathname + location.search);
      openMockups({ member, version, opener: null });
      return;
    }
    const match = /^#(card|message|aside|row)-(.+)$/.exec(location.hash);
    if (!match) return;
    let target, member = null;
    try {
      const [raw, picked] = match[2].split('&member=');
      target = decodeURIComponent(raw); if (picked) member = decodeURIComponent(picked);
    } catch { return; }
    if (match[1] === 'aside') window.WCAside?.openByNumber(target);
    else if (match[1] === 'row') void focusChatTarget('row', target).then((node) => { const row = member && node && node.closest('[data-key]'); if (row) selectInGroup(row, member); });
    else void focusChatTarget(match[1] === 'message' ? 'item' : 'card', target);
  }
  window.addEventListener('hashchange', () => { navigationToken++; followChatHash(); });
  async function refreshInterval(previous, latest, epoch) {
    const keys = previous.rows.map((r) => r.key);
    let anchor = null;
    for (const key of keys) {
      try { anchor = await compactPage('row', key); break; }
      catch (e) { if (e.status !== 404) throw e; }
    }
    if (!anchor) return null;
    if (epoch !== viewEpoch || cutoffOf(anchor) !== cutoffOf(latest) || anchor.page.revision !== latest.page.revision) return false;
    let view = pageView(anchor);
    const valid = (out) => epoch === viewEpoch && cutoffOf(out) === view.cutoff && out.page.revision === view.revision;
    // Walk both sides until all surviving old rows are covered, including insertions at seams.
    for (const direction of ['older', 'newer']) {
      let steps = 0;
      while (view[direction] && steps++ <= Math.ceil(keys.length / 50) + 1) {
        const present = new Set(view.rows.map((r) => r.key));
        const boundary = direction === 'older' ? keys.findIndex((k) => present.has(k)) : keys.findLastIndex((k) => present.has(k));
        if (direction === 'older' ? boundary <= 0 : boundary >= keys.length - 1) break;
        const out = await compactPage(direction, view[direction]);
        if (!valid(out)) return false;
        const page = pageView(out), have = new Set(view.rows.map((r) => r.key));
        const rows = page.rows.filter((r) => !have.has(r.key));
        view = { ...view, rows: direction === 'older' ? [...rows, ...view.rows] : [...view.rows, ...rows], [direction]: page[direction], bodies: { ...view.bodies, ...page.bodies }, order: { ...view.order, ...page.order } };
        if (!rows.length) break;
      }
    }
    return view;
  }
  let uploading = false;
  function guardApi() { return window.wcCredentialGuard || { containsCredential: () => false, stripCredentials: (s) => String(s || '') }; }
  function hasCredential(text) { return guardApi().containsCredential(text); }
  function stripCredentials(text) { return guardApi().stripCredentials(text); }
  function makeDraftWarn({ onClear, onStrip, clearLabel = 'Clear box', stripLabel = 'Request private entry', bodyText = 'Clear the box and request private entry for an approved tool instead.' } = {}) {
    const box = el('div', 'draft-warn');
    box.setAttribute('role', 'alert');
    const headRow = el('div', 'draft-warn-head');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '14'); svg.setAttribute('height', '14'); svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('aria-hidden', 'true');
    const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p1.setAttribute('d', 'M8 2L1.5 13.5h13L8 2z');
    const p2 = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p2.setAttribute('d', 'M8 6.5v3.5M8 11.8v.2');
    svg.append(p1, p2);
    headRow.append(svg, el('span', '', 'Looks like an API key — not saved as draft'));
    const body = el('div', 'draft-warn-body', bodyText);
    const actions = el('div', 'draft-warn-actions');
    if (onClear) actions.appendChild(button(clearLabel, 'warn-action', onClear));
    if (onStrip) actions.appendChild(button(stripLabel, 'warn-action', onStrip));
    box.append(headRow, body);
    if (actions.childNodes.length) box.appendChild(actions);
    return box;
  }
  const composerBoxEl = document.querySelector('.composer-box');
  let composerWarnEl = null;
  let composerPaused = false;
  let pausedSafeDraft = '';
  let pausedLiveDraft = '';
  function persistPausedState() {
    writePausedDraft({ base: pausedSafeDraft, live: pausedLiveDraft });
    writeDraft(mergeScrubbedDraft(pausedSafeDraft, pausedLiveDraft));
  }
  function syncComposerGuard() {
    if (data && thread().project_lead) {
      const visible = plSnap;
      const paused = Boolean(plSnap && plSnap.paused);
      const hasCred = hasCredential(msgEl.value);
      const conflicts = (plSnap && Array.isArray(plSnap.conflicts)) ? plSnap.conflicts : [];
      const hasConflict = conflicts.length > 0;
      const blocked = paused || hasCred;
      msgEl.classList.toggle('has-cred-warn', blocked || hasConflict);
      if (blocked && composerWarnEl) { composerWarnEl.remove(); composerWarnEl = null; }
      if (blocked && !composerWarnEl && composerBoxEl) {
        composerWarnEl = makeDraftWarn({
          onClear: async () => {
            if (!plStore) return;
            const value = msgEl.value;
            const snap = await plStore.reconcile('', { expected: visible, clearPause: true });
            applyPlSnapshot(snap, { forceInput: msgEl.value === value && (!plSnap || snap.revision >= plSnap.revision) });
            msgEl.focus();
          },
          onStrip: async () => {
            if (!plStore) return;
            const value = msgEl.value;
            const base = visible?.paused?.base || '';
            const cleaned = mergeScrubbedDraft(base, stripCredentials(msgEl.value));
            const nextText = cleaned ? cleaned + '\n\nPlease request private entry for this tool.' : 'Please request private entry for this tool.';
            const snap = await plStore.reconcile(nextText, { expected: visible, clearPause: true });
            applyPlSnapshot(snap, { forceInput: msgEl.value === value && (!plSnap || snap.revision >= plSnap.revision) });
            msgEl.focus();
          },
        });
        composerWarnEl.id = 'composer-cred-warn';
        const sendRow = composerBoxEl.querySelector('.send-row');
        composerBoxEl.insertBefore(composerWarnEl, sendRow || null);
      } else if (!blocked && composerWarnEl) {
        composerWarnEl.remove();
        composerWarnEl = null;
      }
      if (hasConflict && composerBoxEl) {
        if (!composerConflictEl) {
          composerConflictEl = el('div', 'draft-warn');
          composerConflictEl.id = 'composer-conflict-warn';
          composerConflictEl.setAttribute('role', 'alert');
          const sendRow = composerBoxEl.querySelector('.send-row');
          composerBoxEl.insertBefore(composerConflictEl, sendRow || null);
        }
        composerConflictEl.textContent = '';
        const headRow = el('div', 'draft-warn-head');
        headRow.append(el('span', '', 'Draft conflict — resolve before sending'));
        const body = el('div', 'draft-warn-body');
        body.append(el('div', '', 'Saved: ' + (plSnap.text || '(empty)')));
        conflicts.forEach((alt, idx) => {
          body.append(el('div', '', (conflicts.length > 1 ? `Other (${idx + 1}): ` : 'Other: ') + (alt || '(empty)')));
        });
        const actions = el('div', 'draft-warn-actions');
        actions.appendChild(button('Keep current', 'warn-action', async () => {
          const value = msgEl.value;
          const snap = await plStore.reconcile(visible.text || '', { expected: visible });
          applyPlSnapshot(snap, { forceInput: msgEl.value === value && (!plSnap || snap.revision >= plSnap.revision) });
          msgEl.focus();
        }));
        conflicts.forEach((alt, idx) => {
          const label = conflicts.length > 1 ? `Use other ${idx + 1}` : 'Use other version';
          actions.appendChild(button(label, 'warn-action', async () => {
            const value = msgEl.value;
            const snap = await plStore.reconcile(alt, { expected: visible });
            applyPlSnapshot(snap, { forceInput: msgEl.value === value && (!plSnap || snap.revision >= plSnap.revision) });
            msgEl.focus();
          }));
        });
        actions.appendChild(button('Combine both', 'warn-action', async () => {
          const value = msgEl.value;
          const combined = [visible.text, ...conflicts].filter(Boolean).join('\n\n');
          const snap = await plStore.reconcile(combined, { expected: visible });
          applyPlSnapshot(snap, { forceInput: msgEl.value === value && (!plSnap || snap.revision >= plSnap.revision) });
          msgEl.focus();
        }));
        composerConflictEl.append(headRow, body, actions);
      } else if (!hasConflict && composerConflictEl) {
        composerConflictEl.remove();
        composerConflictEl = null;
      }
      if (data) {
        const canSend = canSendNow();
        const t = thread();
        const messageLabel = 'Message the project lead';
        msgEl.placeholder = (canSend && blocked) ? 'Draft paused before sending…' : (canSend && hasConflict) ? 'Resolve draft conflict before sending…' : (canSend ? messageLabel : (t.archived ? 'Archived' : 'No live lead'));
        sendBtn.disabled = !draftReady || !canSend || uploading || blocked || hasConflict;
      }
      return blocked || hasConflict;
    }
    const raw = msgEl.value;
    if (hasCredential(raw)) {
      const sanitized = stripCredentials(raw);
      pausedSafeDraft = mergeScrubbedDraft(pausedSafeDraft, sanitized);
      pausedLiveDraft = '';
      composerPaused = true;
      persistPausedState();
      msgEl.value = '';
      sizeMsg();
    } else if (composerPaused) {
      const safeLive = stripCredentials(raw);
      if (safeLive !== pausedLiveDraft) {
        pausedLiveDraft = safeLive;
        persistPausedState();
      }
    }
    const blocked = composerPaused || hasCredential(msgEl.value);
    msgEl.classList.toggle('has-cred-warn', blocked);
    if (blocked && !composerWarnEl && composerBoxEl) {
      composerWarnEl = makeDraftWarn({
        onClear: () => {
          composerPaused = false;
          pausedSafeDraft = '';
          pausedLiveDraft = '';
          writePausedDraft(null);
          msgEl.value = '';
          writeDraft('');
          sizeMsg();
          syncComposerGuard();
          msgEl.focus();
        },
        onStrip: () => {
          const cleaned = mergeScrubbedDraft(pausedSafeDraft, stripCredentials(msgEl.value));
          composerPaused = false;
          pausedSafeDraft = '';
          pausedLiveDraft = '';
          writePausedDraft(null);
          msgEl.value = cleaned ? cleaned + '\n\nPlease request private entry for this tool.' : 'Please request private entry for this tool.';
          writeDraft(msgEl.value);
          sizeMsg();
          syncComposerGuard();
          msgEl.focus();
        },
      });
      composerWarnEl.id = 'composer-cred-warn';
      const sendRow = composerBoxEl.querySelector('.send-row');
      composerBoxEl.insertBefore(composerWarnEl, sendRow || null);
    } else if (!blocked && composerWarnEl) {
      composerWarnEl.remove();
      composerWarnEl = null;
    }
    if (data) {
      const canSend = canSendNow();
      const t = thread();
      const messageLabel = t.assistant ? 'Message the assistant' : t.project_lead ? 'Message the project lead' : 'Message the lead';
      msgEl.placeholder = (canSend && blocked) ? 'Draft paused before sending…' : (canSend ? messageLabel : (t.archived ? 'Archived' : 'No live lead'));
      sendBtn.disabled = !draftReady || !canSend || uploading || blocked;
    } else {
      msgEl.placeholder = blocked ? 'Draft paused before sending…' : 'Message the lead';
      if (blocked) sendBtn.disabled = true;
    }
    return blocked;
  }
  let draftReady = false;
  let plStore = null;
  let plUnsub = null;
  let plSnap = null;
  let plBaseText = '';
  let plInitPromise = null;
  let plFlushPromise = null;
  let plFlushNeeded = false;
  let plSignalPromise = null;
  let plSignalNeeded = false;
  let plReconcilePromise = null;
  let plReconcileNeeded = false;
  let plUploadingId = null;
  const plFailedIds = new Set();
  let composerConflictEl = null;
  function newEntryId() {
    return (typeof crypto === 'object' && crypto && typeof crypto.randomUUID === 'function')
      ? crypto.randomUUID()
      : 'att-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  }
  function applyPlSnapshot(snap, { fromEdit = false, sentValue = null, forceInput = false } = {}) {
    if (!snap) return;
    if (!forceInput && plSnap && snap.revision < plSnap.revision) return;
    const prevBase = plBaseText;
    const nextText = snap.text || '';
    const dirty = !forceInput && (fromEdit ? msgEl.value !== sentValue : msgEl.value !== prevBase);
    plSnap = snap;
    if (snap.paused && (fromEdit || forceInput)) {
      msgEl.value = nextText;
      plBaseText = nextText;
      plFlushNeeded = false;
    } else if (forceInput || !dirty) {
      msgEl.value = nextText;
      plBaseText = nextText;
      if (forceInput) plFlushNeeded = false;
    } else if (fromEdit) {
      // User typed further while edit(base, sentValue) was in flight; diff next flush against sentValue.
      plBaseText = (snap.conflicts && snap.conflicts.length) || nextText !== sentValue ? sentValue : nextText;
    } else {
      // Preserve dirty local edit and its diff base so metadata-only or remote updates never clobber it.
      plBaseText = prevBase;
    }
    attachments = Array.isArray(snap.entries) ? snap.entries : [];
    sizeMsg();
    renderAttachments();
    syncComposerControls();
  }
  function closePlDraft() {
    if (!plStore && !plInitPromise) return;
    if (plUnsub) { try { plUnsub(); } catch (_) {} plUnsub = null; }
    if (plStore) { void plStore.close(); plStore = null; }
    draftReady = false;
    plInitPromise = null;
    plFlushNeeded = false;
    plFlushPromise = null;
    plSignalNeeded = false;
    plSignalPromise = null;
    plReconcileNeeded = false;
    plReconcilePromise = null;
  }
  function flushPlDraft() {
    const store = plStore;
    if (!store) return Promise.resolve(plSnap);
    plFlushNeeded = true;
    if (plFlushPromise) return plFlushPromise;
    let done = false;
    let run;
    run = (async () => {
      try {
        while (plFlushNeeded) {
          plFlushNeeded = false;
          if (plStore !== store) return plSnap;
          const current = msgEl.value;
          if (current === plBaseText && !hasCredential(current)) continue;
          const base = plBaseText;
          const snap = await store.edit(base, current);
          if (plStore !== store) return plSnap;
          applyPlSnapshot(snap, { fromEdit: true, sentValue: current });
        }
        return plSnap;
      } finally {
        done = true;
        if (plFlushPromise === run) plFlushPromise = null;
      }
    })();
    if (!done) plFlushPromise = run;
    return run;
  }
  function onPlSignal(rev) {
    const store = plStore;
    if (!store) return Promise.resolve();
    if (plSnap && typeof rev === 'number' && rev <= plSnap.revision) return Promise.resolve();
    plSignalNeeded = true;
    if (plSignalPromise) return plSignalPromise;
    let done = false;
    let run;
    run = (async () => {
      try {
        while (plSignalNeeded) {
          plSignalNeeded = false;
          if (plStore !== store) return;
          if (plFlushPromise) await plFlushPromise;
          if (plStore !== store) return;
          if (msgEl.value !== plBaseText || hasCredential(msgEl.value)) await flushPlDraft();
          if (plStore !== store) return;
          const snap = await store.read();
          if (plStore !== store) return;
          if (!plSnap || snap.revision > plSnap.revision) {
            applyPlSnapshot(snap);
            if (plReconcilePromise && ((snap.pending && snap.pending.length) || Object.values(snap.restored || {}).some((info) => info && !info.ack))) {
              plReconcileNeeded = true;
            }
          }
        }
      } finally {
        done = true;
        if (plSignalPromise === run) plSignalPromise = null;
      }
    })();
    if (!done) plSignalPromise = run;
    return run;
  }
  async function acknowledgePlTakeBack(msgId) {
    const store = plStore;
    if (!store || !msgId) return;
    try {
      const out = await post(T + '/take-back', { id: msgId, ack: true });
      if (plStore !== store) return;
      if (out && out.acknowledged === true) {
        const snap = await store.acknowledge(msgId);
        if (plStore !== store) return;
        applyPlSnapshot(snap);
      }
    } catch (_) {
      // Non-200 (e.g. 409 fence) or transient failure stays un-ACKed until acknowledged:true settles.
    }
  }
  function reconcilePlPending() {
    const store = plStore;
    if (!store || !plSnap) return Promise.resolve();
    plReconcileNeeded = true;
    if (plReconcilePromise) return plReconcilePromise;
    let done = false;
    let run;
    run = (async () => {
      try {
        while (plReconcileNeeded) {
          plReconcileNeeded = false;
          if (plSignalPromise) await plSignalPromise;
          if (plStore !== store) return;
          const attemptedAck = new Set();
          for (const pendingId of [...(plSnap?.pending || [])]) {
            if (plStore !== store) return;
            if (takingBack[pendingId]) continue;
            try {
              const out = await post(T + '/take-back', { id: pendingId });
              if (plStore !== store) return;
              if (out && out.taken_back) {
                const entries = (Array.isArray(out.attachments) ? out.attachments : []).map((a) => ({
                  id: newEntryId(),
                  ref: { ref: a.ref, file: a.file, name: a.name || a.file, path: a.path },
                }));
                const snap = await store.restore(pendingId, out.text || '', entries);
                if (plStore !== store) return;
                applyPlSnapshot(snap);
                removePending({ id: pendingId });
                showTakeBackNote('Taken back — draft restored.');
                attemptedAck.add(pendingId);
                await acknowledgePlTakeBack(pendingId);
                if (plStore !== store) return;
                sigs.chat = null;
                render();
              } else if (out && ['already_taken_back', 'delivered', 'missing'].includes(out.disposition)) {
                const snap = await store.abandon(pendingId);
                if (plStore !== store) return;
                applyPlSnapshot(snap);
                showTakeBackNote(out.disposition === 'delivered' ? 'That message was already sent to the lead.' : out.disposition === 'already_taken_back' ? 'That message was already taken back.' : 'No recoverable take-back was found.');
              }
            } catch (_) {
              // Retain the ID until the server proves a disposition.
            }
          }
          for (const [restoredId, info] of Object.entries(plSnap?.restored || {})) {
            if (plStore !== store) return;
            if (info && !info.ack && !attemptedAck.has(restoredId)) await acknowledgePlTakeBack(restoredId);
          }
        }
      } finally {
        done = true;
        if (plReconcilePromise === run) plReconcilePromise = null;
      }
    })();
    if (!done) plReconcilePromise = run;
    return run;
  }
  function initLegacyDraft() {
    const initialDraft = readDraft();
    const savedPaused = readPausedDraft();
    if (savedPaused && initialDraft === mergeScrubbedDraft(savedPaused.base, savedPaused.live)) {
      composerPaused = true;
      pausedSafeDraft = savedPaused.base;
      pausedLiveDraft = savedPaused.live;
      msgEl.value = pausedLiveDraft;
      persistPausedState();
    } else {
      if (savedPaused) writePausedDraft(null);
      msgEl.value = stripCredentials(initialDraft);
      if (msgEl.value !== initialDraft) writeDraft(msgEl.value);
    }
    loadDraftFiles();
    draftReady = true;
    sizeMsg();
    syncComposerControls();
  }
  function initDraftForThread() {
    if (draftReady) return Promise.resolve();
    if (plInitPromise) return plInitPromise;
    if (!data || !thread().project_lead) {
      initLegacyDraft();
      return Promise.resolve();
    }
    let done = false;
    let run;
    run = (async () => {
      let store = null;
      try {
        store = window.WCProjectLeadDraft.open(id);
        plStore = store;
        plUnsub = store.subscribe((rev) => { void onPlSignal(rev); });
        const snap = await store.read();
        if (plStore !== store) return;
        draftReady = true;
        applyPlSnapshot(snap, { forceInput: true });
        await reconcilePlPending();
      } catch (err) {
        if (plStore === store) {
          if (plUnsub) { try { plUnsub(); } catch (_) {} plUnsub = null; }
          plStore = null;
          if (store) void store.close();
        }
        throw err;
      } finally {
        done = true;
        if (plInitPromise === run) plInitPromise = null;
      }
    })();
    if (!done && !draftReady) plInitPromise = run;
    return run;
  }
  msgEl.addEventListener('input', () => {
    if (!draftReady) return;
    showTakeBackNote('');
    if (data && thread().project_lead) {
      if (hasCredential(msgEl.value)) {
        msgEl.classList.add('has-cred-warn');
        sendBtn.disabled = true;
      }
      void flushPlDraft();
      sizeMsg();
      return;
    }
    const blocked = syncComposerGuard();
    if (!blocked) writeDraft(msgEl.value);
    sizeMsg();
  });
  window.addEventListener('pagehide', () => {
    if (data && thread().project_lead && draftReady && plStore && (msgEl.value !== plBaseText || hasCredential(msgEl.value))) void flushPlDraft();
    closePlDraft();
  });
  window.addEventListener('pageshow', (ev) => {
    if (data && thread().project_lead) {
      if (!draftReady) void initDraftForThread();
      else {
        void onPlSignal();
        void reconcilePlPending();
      }
    }
    if (ev && ev.persisted) void poll();
  });
  window.addEventListener('resize', sizeMsg);

  let seenCutoffKey;         // the cutoff and hand-off state the chat last drew with
  let seenCutoff;            // the import cutoff the chat last drew with (undefined before the first draw)
  let pending = [];          // messages posted but not yet seen in the transcript
  let sigs = {};
  let stubEditing = false, stubSaving = false, stubEditError = '', stubEditGen = 0;
  let stubBase = null, stubDraft = null, stubConflict = null, stubRecovery = null;
  let stubFields = []; // the saved idea form's branch fields
  let baseCard = null, baseRetrying = false, baseRetryError = ''; // the failed-start card
  let ideaOpen = false;
  let deferredOpen = false;
  const nextAsk = {}; // merged card id -> the "Keep going here" box is open
  const roundFolds = {}; // which earlier-round folds the user opened, kept through redraws
  let progressOpen = false, chatProgressOpen = {}, gapProgressOpen = false, chatGapProgressOpen = {}, pinnedGapDetails = {}, chatGapDetails = {};
  // Whether the pinned strip is folded to one line. A per-viewer convenience, so it lives in
  // this browser only; storage that throws (private window, blocked site data) just means open.
  const PINS_KEY = 'wheelchair.pinsFolded';
  let pinsFolded = false;
  try { pinsFolded = localStorage.getItem(PINS_KEY) === '1'; } catch (e) { /* stays open */ }
  // The thread list (left) and files panel (right) collapse on wide screens. Like the
  // pinned strip, a per-viewer convenience kept in this browser only.
  const shellEl = document.querySelector('.shell');
  const clearEdgeReveal = () => window.WCEdgeTabs.clearReveal();
  let cachedThread = null;
  try {
    const cached = JSON.parse(sessionStorage.getItem('wheelchair.threadList') || 'null');
    if (cached && Array.isArray(cached.threads)) cachedThread = cached.threads.find((t) => t.id === id) || null;
  } catch (e) { /* no cache */ }
  let isPersonalAssistant = Boolean(cachedThread && cachedThread.assistant);
  if (isPersonalAssistant) document.body.classList.add('personal-assistant-thread', 'assistant-thread');
  let listCollapsed = false;
  try { listCollapsed = localStorage.getItem('wheelchair.listCollapsed') === '1'; } catch (e) { /* stays open */ }
  const applyListCollapsed = (shut) => {
    const btn = $('list-collapse');
    shellEl.classList.toggle('list-collapsed', shut);
    btn.setAttribute('aria-expanded', String(!shut));
    btn.title = (shut ? 'Show ' : 'Hide ') + 'the thread list'; btn.setAttribute('aria-label', btn.title);
  };
  applyListCollapsed(isPersonalAssistant ? false : listCollapsed);
  $('list-collapse').addEventListener('click', () => {
    if (isPersonalAssistant) return;
    listCollapsed = !shellEl.classList.contains('list-collapsed');
    applyListCollapsed(listCollapsed);
    try { localStorage.setItem('wheelchair.listCollapsed', listCollapsed ? '1' : '0'); } catch (e) { /* this page only */ }
    clearEdgeReveal();
    if (!listCollapsed) window.dispatchEvent(new Event('resize'));
  });
  // Shows or hides the desktop Files column without touching what the reader saved; the toggle below saves.
  let applySideCollapsed = () => {};
  {
    const btn = $('side-collapse');
    const apply = (shut) => {
      shellEl.classList.toggle('side-collapsed', shut);
      btn.setAttribute('aria-expanded', String(!shut));
      btn.title = (shut ? 'Show ' : 'Hide ') + 'the files panel'; btn.setAttribute('aria-label', btn.title);
    };
    applySideCollapsed = apply;
    let shut = false; try { shut = localStorage.getItem('wheelchair.sideCollapsed') === '1'; } catch (e) { /* stays open */ }
    apply(shut);
    btn.addEventListener('click', () => {
      const next = !shellEl.classList.contains('side-collapsed'); apply(next);
      try { localStorage.setItem('wheelchair.sideCollapsed', next ? '1' : '0'); } catch (e) { /* this page only */ }
      clearEdgeReveal();
      if (!next) window.dispatchEvent(new Event('resize'));
    });
  }
  let archiveAsk = false;
  let exportAsk = false;
  // The confirmed Archive request this tab has sent or will resend (same id on every retry), kept for a
  // reload in this tab until the hub accepts or definitively refuses it.
  const ARCHIVE_REQUEST_KEY = 'wheelchair.archiveConfirm:' + id;
  const readArchiveRequest = () => {
    try { const v = JSON.parse(sessionStorage.getItem(ARCHIVE_REQUEST_KEY) || 'null'); return v && typeof v.confirmation_id === 'string' ? v : null; } catch (e) { return null; }
  };
  let archiveRequest = readArchiveRequest();
  let archiveSending = false;   // a confirmed Archive POST is in flight (both surfaces share it)
  let archiveEpoch = 0;         // bumped on each accepted Archive; a read started before it is dropped
  let delegationEpoch = 0;      // bumped when banner Stop succeeds; a read started before it is dropped
  let archiveFocusHead = false; // a merged-card confirmation moved to the header: focus its Confirm
  let groupSaving = false;
  let groupSeq = 0;
  let groupError = '';
  let verifySaving = false;  // a verification change is in flight
  let verifySeq = 0;         // bumped around each change, so a poll that overlaps one never undoes it
  let verifyError = '';
  let menuOpen = false;      // the header's action menu
  let stoppingTurn = '';     // key of the lead turn whose Stop request is on its way
  let stopError = null;      // {key, text}: why Stop was refused for that turn, shown in the menu
  let headDirty = false;     // a header redraw waiting for the Verification picker to lose focus
  let pointerDownInHead = false;
  let pressedMenuAction = false; // that pointer went down on ⋯, a menu action, or outside the open menu
  let verifyRefocus = false; // Verification had focus when its change was sent
  let handoffState = null;
  let handoffKey = null;
  const mergedArchiveAsk = {};
  let accountNames = null;   // account id -> name, from /settings; null until fetched
  let startError = '';       // why a project lead did not start for a message that is now queued
  const cardErrors = {};
  const takingBack = {};
  const restoredTakeBacks = new Set();
  const pendingRecoveries = new Map();
  const sendingNow = {};     // queued message `at` -> true while its Send now call runs
  const declining = {};      // card id -> true while a sudo Decline call is pending
  const privateSecretSending = {}; // card id -> 'decline' | 'talk' while that press is pending
  const privateSecretCopied = {};  // card id -> true briefly after Copy request code
  const privateSecretForms = {};   // card id -> { mode, machine, code, openedRaw, value, error, focusInput }
  const dismissedExposedWarnings = {}; // chat entry key -> true once user dismisses post-exposure warning
  let privateEntryStorageRev = 0;
  let privateEntryExpiryTick = 0;
  let privateEntryExpiryTimer = null;
  const commandAsk = {};     // card id -> true while a command card asks "Run it now?"
  const commandSending = {}; // card id -> 'run' | 'decline' | 'talk' while that press is pending
  let commandRefreshSeq = 0;
  const commandRefreshTokens = {};
  function clearCoveredCommandRefreshes(startSeq) {
    const cleared = [];
    for (const k of Object.keys(commandSending)) {
      if ((commandSending[k] === 'refreshing' || commandSending[k] === 'refreshing-stop') && (commandRefreshTokens[k] || 0) <= startSeq) {
        delete commandSending[k];
        delete commandRefreshTokens[k];
        cleared.push(k);
      }
    }
    return cleared;
  }
  function refreshCommandCards(cardIds) {
    if (!data || !cardIds.length) return;
    const place = chatPlace();
    const pinned = pinnedIds();
    let changed = false;
    for (const cardId of cardIds) {
      const node = chatEl.querySelector('[data-key="card:' + CSS.escape(cardId) + '"]');
      const card = data.cards.find((c) => c.id === cardId);
      if (!node || !card) continue;
      const focused = node.dataset.kind === 'command' && node.querySelector('.actions button');
      const hadFocus = focused && focused.contains(document.activeElement);
      const output = node.dataset.kind === 'command' && node.querySelector('.sudo-output');
      const savedOutput = output ? { bottom: output.scrollHeight - output.scrollTop - output.clientHeight <= 8, top: output.scrollTop } : null;
      const next = renderCard(card);
      if (!next) continue;
      if (pinned.has(card.id)) for (const elNode of [next, ...next.querySelectorAll('[id]')]) { elNode.dataset.chatId = elNode.id; elNode.removeAttribute('id'); }
      next.dataset.key = node.dataset.key;
      next._sig = cardSig(card, pinned);
      node.replaceWith(next);
      changed = true;
      if (savedOutput) {
        const nextOutput = next.querySelector('.sudo-output');
        if (nextOutput) nextOutput.scrollTop = savedOutput.bottom ? nextOutput.scrollHeight : savedOutput.top;
      }
      if (hadFocus) {
        const btn = next.querySelector('.actions button');
        if (btn && !btn.disabled) btn.focus();
      }
    }
    if (changed) {
      placeIds();
      restorePlace(place);
      markVisibleNotices();
      syncJump();
    }
  }
  const formCache = new Map();
  let attachments = [];
  let answerFocus = null;    // card id whose own-words box has focus
  const answerDrafts = {};
  const answerCaret = {};    // card id -> [selectionStart, selectionEnd, selectionDirection] in that box    // card id -> text typed into a question card's own-words box

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function button(label, cls, onclick, disabled) {
    const b = el('button', cls || '', label);
    b.type = 'button';
    if (disabled) b.disabled = true;
    if (onclick) b.addEventListener('click', onclick);
    return b;
  }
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
  // The phone's Files action keeps its state when the menu is redrawn.
  const filesToggle = button('Files', 'btn small');
  filesToggle.id = 'files-toggle'; filesToggle.hidden = true;
  filesToggle.dataset.headFocus = 'files-toggle';
  filesToggle.setAttribute('aria-controls', 'files-sheet'); filesToggle.setAttribute('aria-expanded', 'false');
  const SVG = 'http://www.w3.org/2000/svg';
  // A fixed-path line icon, built as nodes.
  function icon(d, size) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', String(size || 14)); svg.setAttribute('height', String(size || 14));
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (const part of d.split('|')) {
      const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', part); svg.appendChild(p);
    }
    return svg;
  }
  const ICON = {
    check: 'M5 12.5l4.5 4.5L19 7.5',
    pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6z|M12 13v7',
    pr: 'M6 3v12|M18 9v12|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M15 6h-3a3 3 0 0 0-3 3',
  };
  // Markdown into a container, the lead's text and card body text alike.
  function prose(cls, text) {
    const n = el('div', 'md ' + (cls || ''));
    window.WCMarkdown.render(text, n, id);
    return n;
  }
  function base(p) { return String(p || '').split('/').filter(Boolean).pop() || String(p || ''); }
  // The banner sits above the chat: showing or clearing it moves everything below, so the
  // reader's place is recorded first and put back after (a no-op when nothing changed).
  function showError(msg) {
    if (errorEl.hidden === !msg && errorEl.textContent === (msg || '')) return;
    const place = chatPlace();
    errorEl.hidden = !msg; errorEl.textContent = msg || '';
    restorePlace(place);
    markVisibleNotices();
    if (data) syncJump();
  }
  // Where the reader is in the chat: whether it is near the bottom, and the viewport offset of
  // every chat entry on screen. Taken before anything above the chat changes in an update.
  function chatPlace(forceAnchor = false) {
    const near = nearBottom();
    const seen = [];
    // The sticky header, dead-lead bar and pins cover the top, and the composer covers the bottom: rows under them are not on screen.
    let covered = 0;
    for (const n of [headEl, delegationBarEl, deadEl, pinnedEl]) { if (n && !n.hidden) { const b = n.getBoundingClientRect(); if (b.height > 0) covered = Math.max(covered, b.bottom); } }
    const composer = $('composer');
    const cb = composer && !composer.hidden ? composer.getBoundingClientRect() : null;
    const visibleBottom = cb && cb.height > 0 ? Math.min(window.innerHeight, cb.top) : window.innerHeight;
    if ((!near || forceAnchor) && chatEl) for (const node of chatEl.children) {
      if (!node.dataset.key) continue;
      const r = node.getBoundingClientRect();
      if (r.bottom > covered && r.top < visibleBottom) seen.push([node.dataset.key, r.top, node.dataset.galleryAnchor]);
    }
    return { near, seen };
  }
  // Puts the first recorded entry that still exists back at its recorded offset; none left, no change.
  function restorePlace(place) {
    if (!place || place.near) return;
    const nodes = new Map(); for (const n of chatEl.children) if (n.dataset.key) nodes.set(n.dataset.key, n);
    for (const [key, top, galleryAnchor] of place.seen) {
      const node = nodes.get(key); if (!node || node.dataset.galleryAnchor !== galleryAnchor) continue;
      const drift = node.getBoundingClientRect().top - top;
      if (Math.abs(drift) >= 0.5) window.scrollBy(0, drift);
      return;
    }
  }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u)) ? String(u) : '#'; }

  // Collin's own message to the lead: the composer's path, shared by the composer and spot comments.
  // Sends it, then shows the pending bubble; the caller refreshes the chat.
  async function sendAsUser(message, attachmentRefs, pendingAttachments) {
    const seen = humanCount(message);   // counted before sending: the reply may lag the transcript
    const payload = attachmentRefs && attachmentRefs.length
      ? { text: message, attachment_refs: attachmentRefs }
      : { text: message };
    const out = await window.wcSendMessage(post, T + '/messages', payload, 'thread');
    const receiptText = out && typeof out.original_text === 'string'
      ? out.original_text
      : (out && typeof out.text === 'string' ? out.text : null);
    pending.push({
      text: message,
      seen,
      id: out && out.id || null,
      at: out && out.at || null,
      ...(receiptText !== null ? { receiptText } : {}),
      ...(pendingAttachments && pendingAttachments.length ? { attachments: pendingAttachments } : {}),
    });
    // A project lead's message is queued even when starting its lead failed: never resent.
    startError = out.start_error || '';
    sigs.dead = null;
  }
  // A mockup's "Comment on a spot" button. Its drafts are kept outside the card's DOM (WCDiagram), keyed by card and file.
  // `file` holds the card's own `artifact` or legacy `graph` field, so the comment names the right directory.
  // `owner` names the group occurrence that shows the card, so two controls on one screen never share a draft.
  function spotButton(frame, card, plan, file, width, height, title, owner) {
    const btn = window.WCDiagram.spot(frame, frame, { plan, artifact: file.artifact, graph: file.graph, width, height, title }, {
      key: (owner ? owner + '|' : '') + card.id + '|' + window.WCDiagram.artifactName(file),
      canSend: canSendNow,
      send: async (text) => {
        const why = cantSendWhy();
        if (why) throw new Error(why);
        await sendAsUser(text);
        sigs.chat = null; render(); // the pending bubble shows now; the draft clears when this returns
        poll();                     // refresh in the background; poll() handles its own errors
      },
    });
    return btn;
  }
  async function post(path, body, headers = {}) {
    const res = await fetch(path, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body || {}),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { const err = new Error(out.detail || out.error || 'http ' + res.status); err.status = res.status; throw err; }
    return out;
  }

  async function put(path, body) {
    const res = await fetch(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { const error = new Error(out.detail || out.error || 'http ' + res.status); error.status = res.status; error.body = out; throw error; }
    return out;
  }

  function sync(key, value, fn) {
    const sig = JSON.stringify(value);
    if (sigs[key] === sig) return false;
    sigs[key] = sig;
    fn();
    return true;
  }

  // ---- derived thread facts ----
  function thread() { return data.thread; }
  // The assistant and the project leads: a conversation with no branch, plan, PR, asides, export or attachments.
  function special(t) { return !!(t.assistant || t.project_lead); }
  // A multi-repo thread carries its own copy of the group: { name, primary, repos }.
  const isMulti = (t) => !!(t.multi_repo && t.multi_repo.repos && t.multi_repo.repos.length >= 2);
  const projectName = (t) => (isMulti(t) ? t.multi_repo.name : base(t.project));
  // The checkout plan files, diagrams and mockups are read from.
  const planRoot = (t) => t.primary_worktree || t.worktree;
  const TRY_MULTI = 'Try is not supported for multi-repo threads yet';
  const EXPORT_MULTI = 'Handoff is not supported for multi-repo threads yet';
  function titleOf(t) { return t.assistant ? 'Personal assistant' : t.title || slug() || projectName(t); }
  const isArtifact = (c) => c.kind === 'artifact' || c.kind === 'diagram'; // `diagram` is the legacy kind
  function slug() {
    const t = thread();
    if (data.slug || t.slug) return data.slug || t.slug;
    const d = data.cards.find(isArtifact);
    return d ? d.plan : '';
  }
  function planDir() {
    const t = thread(); const s = slug();
    return planRoot(t) && s ? planRoot(t) + '/docs/plans/' + s : '';
  }
  function leads() { return thread().sessions.filter((s) => s.role === 'lead'); }
  function isAgentCardQueueEntry(entry) {
    return entry.source === 'card' && pendingText(String(entry.text || '')).card;
  }
  function waitingEntries(includePresses = false) {
    const sessions = leads();
    return [...sessions.filter((s) => s.live), ...sessions.filter((s) => !s.live)]
      .flatMap((s) => (s.queue || []).filter((q) => q.source === 'user' || (includePresses && isAgentCardQueueEntry(q))).map((q) => ({ ...q, fromLiveLead: Boolean(s.live) })));
  }
  function frozen() { return !!(thread().handed_off || thread().handoff_op); }
  function liveLead() { return leads().some((s) => s.live); }
  // The composer's own test for whether a message can go: the Send button and the spot-comment buttons share it.
  // A project lead can accept a message while its session is stopped or recovering.
  const heldQueueOpen = () => Boolean(thread().restart_can_queue || thread().first_start_waiting);
  const leadReachable = () => liveLead() || !!thread().project_lead || heldQueueOpen() || !!thread().base_problem;
  function canSendNow() { return leadReachable() && !thread().project_lead_retired && !thread().archived && !frozen(); }
  function cantSendWhy() {
    const t = thread();
    return t.project_lead_retired ? 'the project was removed' : t.archived ? 'the thread is archived' : frozen() ? 'the thread is being handed off' : t.restart_pending && !liveLead() ? 'the lead is restarting' : !leadReachable() ? "the lead isn't running" : '';
  }
  // The lead turn Stop can end, for leads that support it.
  function activeTurn() { return leads().find((s) => s.live && s.native_turn)?.native_turn || null; }
  async function stopTurn(key) {
    stoppingTurn = key; stopError = null; renderHead();
    try { await post(T + '/stop-turn', { turn_key: key }); }
    catch (error) { stopError = { key, text: 'Not stopped: ' + error.message }; setMenuOpen(true); }
    await poll(true);
    if (stoppingTurn === key) { stoppingTurn = ''; render(); }
  }
  // Mid-turn: a delivered message the lead has not finished answering.
  function leadWorking() { return leads().some((s) => s.live && s.ready && s.turn_ended === false); }

  // ---- head: verification level ----
  const LEVELS = { full: 'Full', quick: 'Quick', skip: 'Skip' };
  // The control sits under the menu's own "Verification" label; "(default)" marks a level inherited from the project.
  function verificationControl(t) {
    const amber = t.effective_verification === 'quick' || t.effective_verification === 'skip';
    const select = el('select', 'btn small verify-select' + (amber ? ' amber' : ''));
    select.id = 'verification';
    select.setAttribute('aria-label', 'Verification');
    const option = (value, text) => { const o = el('option', '', text); o.value = value; select.appendChild(o); };
    option('', (LEVELS[t.project_verification] || 'Full') + ' (default)');
    for (const [value, label] of Object.entries(LEVELS)) option(value, label);
    select.value = t.verification || '';
    select.disabled = !!t.verification_locked || verifySaving;
    if (t.verification_locked) select.title = t.archived ? 'Archived' : frozen() ? 'Handoff in progress' : 'Locked while verifying';
    else select.title = t.verification ? 'Set for this thread' : "Inherited from the project's default";
    select.addEventListener('change', () => setVerification(select.value));
    select.dataset.headFocus = 'verification';
    // After the tick the new focus is in place, so the redraw can keep it.
    select.addEventListener('blur', () => { if (!pointerDownInHead) setTimeout(flushHead, 0); });
    return select;
  }
  async function setVerification(value) {
    verifyRefocus = !!document.activeElement && document.activeElement.id === 'verification';
    verifySaving = true; verifyError = ''; verifySeq++;
    const t = thread();
    const before = { verification: t.verification, effective_verification: t.effective_verification };
    Object.assign(t, { verification: value || null, effective_verification: value || t.project_verification || 'full' });
    renderHead();
    // The picker is disabled while saving: park focus on something that stays focusable.
    let parked = null;
    if (verifyRefocus) {
      parked = menuOpen ? 'head-menu' : 'menu-toggle';
      focusHead(parked);
    }
    let failed = false;
    try {
      const res = await fetch(T + '/verification', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ verification: value || null }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
      Object.assign(thread(), { verification: out.verification, project_verification: out.project_verification, effective_verification: out.effective_verification, verification_locked: out.verification_locked });
    } catch (e) {
      failed = true;
      Object.assign(thread(), before);
      verifyError = 'Verification not changed: ' + e.message;
    }
    verifySaving = false; verifySeq++;
    if (groupFocused() || holdingMenuAction()) headDirty = true; else renderHead();
    if (failed) setMenuOpen(true); // the reason is inside the menu
    const select = $('verification');
    const active = document.activeElement;
    if (verifyRefocus && select && !select.disabled && active && headEl.contains(active) && active.dataset.headFocus === parked) select.focus({ preventScroll: true });
    verifyRefocus = false;
    // A refusal usually means the thread moved on (verifying, handed off): read it again.
    if (failed) poll();
  }

  async function setGroup(value) {
    const t = thread(); const before = { ...t.board };
    const refocus = groupFocused();
    let failed = false;
    groupSaving = true; groupError = ''; groupSeq++;
    t.board = { ...t.board, group: value === 'none' ? null : value, group_explicit: true };
    renderHead();
    try {
      const res = await fetch(API + '/boards/items/' + encodeURIComponent(t.id), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: t.machine, project: t.project, group: value === 'none' ? null : value }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
    } catch (e) { failed = true; t.board = before; groupError = 'Group not changed: ' + e.message; }
    groupSaving = false; groupSeq++;
    if (document.activeElement?.id === 'verification' || holdingMenuAction()) headDirty = true; else renderHead();
    if (failed) setMenuOpen(true);
    const select = $('thread-group');
    // While saving, renderHead parks focus on the menu; only take it back from there.
    if (refocus && select && !select.disabled && document.activeElement?.id === 'head-menu') select.focus({ preventScroll: true });
  }

  // ---- head ----
  let leadStep = null;
  function workingLabel(t) {
    const lead = leadSession();
    const name = (t.project_lead ? t.title : t.lead_name) || 'The lead';
    return leadStep && leadStep.name === lead?.name && !lead.turn_ended && leadStep.turn === lead.turn_started_at
      ? name + ' · ' + leadStep.label : name + ' is working';
  }
  function leadSession() {
    const all = leads();
    return all.find((x) => x.live) || all[all.length - 1] || null;
  }
  // ---- head: focus, the action menu, deferred redraws ----
  function focusHead(key) {
    const target = headEl.querySelector('[data-head-focus="' + key + '"]');
    if (target) target.focus({ preventScroll: true });
    return !!target && document.activeElement === target;
  }
  function groupFocused() { return document.activeElement?.id === 'thread-group'; }
  function setMenuOpen(open) {
    if (!open && !menuOpen) return;
    menuOpen = open;
    if (open) { setPanel(false); if (window.WCVoice) window.WCVoice.refresh(); if (wideScreen.matches) window.WCAside?.closeList(); }
    else {
      const asking = archiveAsk || exportAsk;
      archiveAsk = false; exportAsk = false;
      if (asking) { sigs.head = null; if (groupFocused()) headDirty = true; else renderHead(); }
    }
    const menu = $('head-menu'); if (menu) menu.classList.toggle('menu-open', menuOpen);
    const toggle = $('head-menu-toggle'); if (toggle) toggle.setAttribute('aria-expanded', String(menuOpen));
    if (!menuOpen && menu?.contains(document.activeElement)) focusHead('menu-toggle');
  }
  function flushHead() {
    if (!headDirty || pointerDownInHead || (document.activeElement && document.activeElement.id === 'verification') || groupFocused()) return;
    sigs.head = null; renderHead();
  }
  headEl.addEventListener('pointerdown', (e) => {
    pointerDownInHead = true;
    pressedMenuAction = !!e.target.closest('#head-menu-toggle, #head-menu button:not(:disabled), #head-menu a[href]') || (menuOpen && !e.target.closest('#head-menu'));
  });
  // A redraw now, even a save finishing, would swallow a menu action or the click closing the menu.
  function holdingMenuAction() { return pointerDownInHead && pressedMenuAction; }
  // Held until after the click, so a redraw never removes the control being pressed.
  const pointerReleased = () => { if (pointerDownInHead) setTimeout(() => { pointerDownInHead = false; flushHead(); }, 0); };
  window.addEventListener('pointerup', pointerReleased, true);
  window.addEventListener('pointercancel', pointerReleased, true);
  // composedPath: Export, Archive and Cancel redraw the header, detaching their own target.
  document.addEventListener('click', (e) => {
    if (!menuOpen) return;
    if (e.composedPath().some((n) => n.id === 'head-menu' || n.id === 'head-menu-toggle')) return;
    setMenuOpen(false);
  });
  // After the tick: redrawing during the click would detach the link and cancel its navigation.
  const closeMenuSoon = () => setTimeout(() => setMenuOpen(false), 0);
  function menuDot() { const dot = el('span', 'menu-dot amber'); dot.setAttribute('aria-hidden', 'true'); return dot; }
  function headControl(node, key) { node.dataset.headFocus = key; return node; }
  function menuToggle(t) {
    const toggle = headControl(button('\u22ef', 'btn small head-menu-toggle', () => setMenuOpen(!menuOpen)), 'menu-toggle');
    toggle.id = 'head-menu-toggle';
    toggle.setAttribute('aria-controls', 'head-menu');
    toggle.setAttribute('aria-expanded', String(menuOpen));
    updateMenuIndicator(toggle, special(t) ? null : t.effective_verification);
    return toggle;
  }
  function updateMenuIndicator(toggle, level) {
    const hints = [];
    if (level === 'quick' || level === 'skip') hints.push('Verification: ' + LEVELS[level]);
    toggle.title = ['Thread actions', ...hints].join(' \u00b7 ');
    toggle.setAttribute('aria-label', toggle.title);
    const dot = toggle.querySelector('.menu-dot');
    if (hints.length && !dot) toggle.appendChild(menuDot());
    if (!hints.length && dot) dot.remove();
  }

  const ARCHIVE_TITLES = { pending: 'Archive cleanup in progress', attention: 'Archive needs attention', complete: 'Archive complete' };
  function archiveReasons(title, list) {
    if (!Array.isArray(list) || !list.length) return null;
    const box = el('div', 'archive-reasons');
    box.appendChild(el('div', 'archive-reasons-title', title));
    const ul = el('ul');
    for (const r of list) {
      if (!r || typeof r.message !== 'string') continue;
      const li = el('li', '', r.message);
      if (typeof r.location === 'string' && r.location) { li.appendChild(document.createTextNode(' ')); li.appendChild(el('code', '', r.location)); }
      ul.appendChild(li);
    }
    box.appendChild(ul);
    return ul.childNodes.length ? box : null;
  }
  // What the hub is doing after Archive was confirmed: waiting, needing you, or finished. No new confirmation is ever asked.
  function archiveStatusNode(t) {
    if (special(t)) return null;
    if (!t.archived) {
      if (!archiveBusy()) return null;
      const box = el('div', 'archive-status requested'); box.setAttribute('role', 'status');
      box.appendChild(el('div', 'archive-status-title', archiveSending ? 'Archiving\u2026' : 'Archive confirmed. Checking with the hub\u2026'));
      return box;
    }
    const s = t.archive_status;
    if (!s || typeof s !== 'object' || !ARCHIVE_TITLES[s.phase]) return null;
    const box = el('div', 'archive-status ' + s.phase); box.setAttribute('role', 'status');
    box.dataset.phase = s.phase;
    box.appendChild(el('div', 'archive-status-title', ARCHIVE_TITLES[s.phase]));
    for (const part of [archiveReasons('Waiting on', s.pending), archiveReasons('Needs attention', s.attention)]) if (part) box.appendChild(part);
    const at = s.last_confirmed ? new Date(s.last_confirmed) : null;
    if (at && !Number.isNaN(at.getTime())) box.appendChild(el('div', 'dim archive-confirmed-at', 'Last confirmed ' + at.toLocaleString()));
    return box;
  }

  function followUpdateOf() {
    return (data && data.delivery_status && data.delivery_status.follow_update)
      || (data && data.thread && data.thread.delivery_status && data.thread.delivery_status.follow_update)
      || null;
  }

  let follows = [], followsLoaded = false, followsLoading = false, followsError = '', followsOpen = false, followsLoadedThread = null, followListSig = '', followStopping = {}, followsSeq = 0;
  let delegationStopping = false, delegationStopError = '';
  const followWrap = el('div', 'follow-wrap');
  const followBtn = el('button', 'follow-toggle'); followBtn.type = 'button';
  followBtn.setAttribute('aria-expanded', 'false'); followBtn.setAttribute('aria-controls', 'thread-follow-list');
  const followList = el('div', 'follow-list'); followList.id = 'thread-follow-list'; followList.hidden = true;
  followWrap.append(followBtn, followList);

  const scheduleWrap = el('div', 'schedule-wrap');
  const schedules = window.WCSchedules.create({ threadId: id, onOpen: () => closeFollows(false), onChange: () => queueMicrotask(() => { if (data) renderChat(); }) });
  window.wcThreadSchedules = schedules;
  scheduleWrap.append(schedules.button, schedules.panel);

  async function loadFollows(force = false) {
    if (!id || (!force && followsLoading)) return;
    const targetId = id;
    const seq = ++followsSeq;
    followsLoading = true;
    followsError = '';
    renderFollowControls();
    try {
      const res = await fetch(T + '/project-lead-follows');
      const out = await res.json().catch(() => ({}));
      if (id !== targetId || seq !== followsSeq) return;
      if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
      follows = Array.isArray(out.follows) ? out.follows : [];
      followsLoaded = true;
      followsError = '';
    } catch (e) {
      if (id !== targetId || seq !== followsSeq) return;
      followsError = e.message;
    } finally {
      if (seq === followsSeq) {
        followsLoading = false;
        renderFollowControls();
      }
    }
  }
  function closeFollows(restoreFocus) {
    if (!followsOpen) return;
    followsOpen = false;
    renderFollowControls();
    if (restoreFocus && followBtn.isConnected) followBtn.focus();
  }
  function captureFollowFocus(active) {
    if (!active || !followWrap.contains(active)) return null;
    if (active === followBtn) return { kind: 'toggle' };
    if (active.classList.contains('follow-close')) return { kind: 'close' };
    if (active.classList.contains('follow-refresh')) return { kind: 'refresh' };
    if (active.classList.contains('follow-retry')) return { kind: 'retry' };
    if (active.classList.contains('follow-stop-btn')) return { kind: 'stop', threadId: active.dataset.threadId || '' };
    if (active.classList.contains('follow-row')) return { kind: 'row', href: active.getAttribute('href') };
    return { kind: 'any' };
  }
  function restoreFollowFocus(hint) {
    if (!hint || !followWrap.isConnected) return;
    if (hint.kind === 'toggle') {
      if (!followBtn.disabled) followBtn.focus();
      return;
    }
    if (!followsOpen || followList.hidden) return;
    const closeBtn = followList.querySelector('.follow-close');
    const refreshBtn = followList.querySelector('.follow-refresh');
    const retryBtn = followList.querySelector('.follow-retry');
    let target = null;
    if (hint.kind === 'close') target = closeBtn;
    else if (hint.kind === 'refresh') target = refreshBtn && !refreshBtn.disabled ? refreshBtn : closeBtn;
    else if (hint.kind === 'retry') target = retryBtn && !retryBtn.disabled ? retryBtn : (followList.querySelector('a[href], button:not(:disabled)') || closeBtn);
    else if (hint.kind === 'stop') {
      const stops = Array.from(followList.querySelectorAll('.follow-stop-btn'));
      target = stops.find((b) => b.dataset.threadId === hint.threadId && !b.disabled) || followList.querySelector('a[href], button:not(:disabled)') || closeBtn;
    } else if (hint.kind === 'row') {
      const rows = Array.from(followList.querySelectorAll('.follow-row'));
      target = rows.find((r) => r.getAttribute('href') === hint.href) || rows[0] || closeBtn;
    } else {
      target = followList.querySelector('button:not(:disabled), a[href]') || closeBtn;
    }
    if (target && !target.disabled) target.focus();
  }
  async function stopFollowDelegation(targetThreadId) {
    if (!id || !targetThreadId || followStopping[targetThreadId]) return;
    followStopping[targetThreadId] = true;
    followsError = '';
    renderFollowControls();
    try {
      const res = await fetch(T + '/project-lead-delegation/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ thread: targetThreadId }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
      delete followStopping[targetThreadId];
      await loadFollows(true);
    } catch (e) {
      delete followStopping[targetThreadId];
      followsError = e.message;
      renderFollowControls();
    }
  }
  function renderFollowControls(externalFocusHint) {
    followBtn.textContent = '';
    followBtn.append(document.createTextNode('Followed threads'));
    if (followsLoaded) followBtn.append(el('span', 'follow-count', String(follows.length)));
    followBtn.append(el('span', 'follow-caret', followsOpen ? '▴' : '▾'));
    followBtn.setAttribute('aria-expanded', String(followsOpen));
    followList.hidden = !followsOpen;
    if (!followsOpen) {
      followList.textContent = '';
      followListSig = '';
      return;
    }
    const nextSig = JSON.stringify([id, followsLoaded, followsLoading, followsError, follows, followStopping]);
    if (followListSig === nextSig) return;
    const focusHint = externalFocusHint !== undefined ? externalFocusHint : captureFollowFocus(document.activeElement);
    followListSig = nextSig;
    followList.textContent = '';
    const drivingCount = follows.filter((item) => item.delegation?.status === 'active').length;
    const listHead = el('div', 'follow-list-head');
    listHead.append(el('span', '', 'Followed threads'));
    const metaBox = el('span', 'follow-list-meta');
    if (followsLoaded) {
      const countText = follows.length + (follows.length === 1 ? ' thread' : ' threads') + (drivingCount ? ' · ' + drivingCount + ' driving' : '');
      metaBox.append(el('span', '', countText));
    }
    const refreshBtn = el('button', 'follow-refresh', '↻');
    refreshBtn.type = 'button'; refreshBtn.disabled = followsLoading;
    refreshBtn.setAttribute('aria-label', 'Refresh followed threads'); refreshBtn.title = 'Refresh followed threads';
    refreshBtn.addEventListener('click', () => loadFollows());
    const closeBtn = el('button', 'follow-close', '×');
    closeBtn.type = 'button'; closeBtn.setAttribute('aria-label', 'Close followed threads');
    closeBtn.addEventListener('click', () => closeFollows(true));
    metaBox.append(refreshBtn, closeBtn);
    listHead.append(metaBox);
    followList.append(listHead);
    if (followsLoading && !followsLoaded) {
      followList.append(el('div', 'follow-list-status', 'Loading followed threads…'));
    } else if (followsError) {
      const errBox = el('div', 'follow-list-error');
      errBox.setAttribute('role', 'alert');
      errBox.append(el('span', '', 'Could not load followed threads: ' + followsError));
      const retryBtn = el('button', 'follow-retry', 'Retry');
      retryBtn.type = 'button'; retryBtn.addEventListener('click', () => loadFollows());
      errBox.append(retryBtn);
      followList.append(errBox);
    } else if (followsLoaded && follows.length === 0) {
      const empty = el('div', 'follow-list-empty');
      empty.append(el('strong', '', 'No followed threads yet'), el('p', '', 'Ask the project lead to follow a thread in this project. It will appear here.'));
      followList.append(empty);
    } else if (followsLoaded) {
      for (const item of follows) {
        const activeDel = item.delegation?.status === 'active' ? item.delegation : null;
        if (activeDel) {
          const rowWrap = el('div', 'follow-item delegated');
          const link = el('a', 'follow-item-link follow-row');
          link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(item.id);
          const top = el('div', 'follow-item-top');
          top.append(el('span', 'follow-item-title', item.title || item.id));
          const badge = el('span', 'badge driving');
          badge.append(el('span', 'dotmark blue'), document.createTextNode('Driving'));
          top.append(badge);
          const finish = el('div', 'follow-item-finish');
          finish.append(el('strong', '', 'Finish:'), document.createTextNode(' ' + activeDel.target_finish_label + (activeDel.boundary_note ? ' · ' + activeDel.boundary_note : '')));
          link.append(top, finish);
          const stopBtn = el('button', 'follow-stop-btn', followStopping[item.id] ? 'Stopping…' : 'Stop');
          stopBtn.type = 'button';
          stopBtn.dataset.threadId = item.id;
          stopBtn.disabled = Boolean(followStopping[item.id]);
          stopBtn.setAttribute('aria-label', 'Stop handoff for ' + (item.title || item.id));
          stopBtn.addEventListener('click', () => stopFollowDelegation(item.id));
          rowWrap.append(link, stopBtn);
          followList.append(rowWrap);
        } else {
          const rowWrap = el('div', 'follow-item compact');
          const link = el('a', 'follow-item-link follow-row');
          link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(item.id);
          link.append(el('span', 'follow-item-title', item.title || item.id), el('span', 'follow-only-pill', 'Following'));
          rowWrap.append(link, el('span', 'follow-arrow', '›'));
          followList.append(rowWrap);
        }
      }
    }
    if (focusHint && followWrap.isConnected) restoreFollowFocus(focusHint);
  }
  followBtn.addEventListener('click', () => {
    if (followsOpen) closeFollows(false);
    else {
      schedules.close(false);
      followsOpen = true;
      followListSig = '';
      renderFollowControls();
      loadFollows();
      const firstTarget = followList.querySelector('button:not([disabled]), a[href]');
      if (firstTarget) firstTarget.focus();
    }
  });
  document.addEventListener('click', (ev) => {
    if (!followsOpen) return;
    const path = ev.composedPath ? ev.composedPath() : [];
    if (path.includes(followWrap) || followWrap.contains(ev.target)) return;
    closeFollows(false);
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && followsOpen && followWrap.isConnected && !followList.hidden) { ev.preventDefault(); closeFollows(true); }
  });
  window.addEventListener('focus', () => {
    if (data?.thread?.project_lead && (followsOpen || followsLoaded)) void loadFollows();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && data?.thread?.project_lead && (followsOpen || followsLoaded)) void loadFollows();
  });

  function renderHead() {
    const t = thread();
    const lead = leadSession();
    const active = document.activeElement;
    const focusKey = active && headEl.contains(active) ? active.dataset.headFocus : '';
    const followFocus = captureFollowFocus(active);
    const scheduleFocus = scheduleWrap.contains(active) ? active : null;
    headDirty = false; sigs.head = headSignature();
    // Wide screens: a one-line title over one line of chips and details. Special threads keep theirs.
    const wide = wideScreen.matches;
    const compact = wide && !special(t);
    headEl.classList.toggle('compact', compact);
    // aside.js owns this chip; on wide screens a redraw carries it (and its open list) over.
    const asideChip = wide ? headEl.querySelector('.aside-chip-wrap') : null;
    const menuScrollTop = $('head-menu')?.scrollTop || 0; headEl.textContent = '';
    const back = el('a', 'back', '\u2039');
    back.href = '/wheelchair/app/threads'; back.setAttribute('aria-label', 'Back to threads');
    headEl.appendChild(back);
    const block = el('div', 'title-block');
    const titleLine = el('div', 'thread-title-line');
    const heading = el('h1', '', titleOf(t));
    if (compact) heading.title = titleOf(t);
    titleLine.appendChild(heading);
    const subLine = compact ? el('div', 'thread-sub-line') : null;
    const chipLine = subLine || titleLine;
    if (!special(t) && !t.package && t.status?.label != null) {
      const tone = t.status.needs_you ? 'warn' : ['done', 'merged'].includes(t.status.key) ? 'good' : 'accent';
      chipLine.appendChild(el('span', 'badge status-badge ' + tone, t.status.label));
    }
    if (t.lead_name && !special(t)) {
      const newest = leads().reduce((a, b) => !a || (b.created_at || '') > (a.created_at || '') ? b : a, null);
      const chip = el(newest && newest.live ? 'a' : 'span', 'lead-chip', t.lead_name);
      if (newest && newest.live) chip.href = '/wheelchair/app/agents?lead=' + encodeURIComponent(id);
      chipLine.appendChild(chip);
    }
    if (t.package) chipLine.appendChild(el('span', 'badge package-badge', 'Package'));
    if (t.package_of) { const parent = packageSummaries.find(x => x.id === t.package_of); const linked = packageSummariesLoaded && parent && !parent.handed_off; const away = packageSummariesLoaded && !linked; const chip = el(linked ? 'a' : 'span', 'lead-chip package-badge', 'Part of ' + (parent?.title || t.package_of_info?.title || 'package') + (away ? ' · on another machine' : '')); if (linked) chip.href = '/wheelchair/app/thread?id=' + encodeURIComponent(t.package_of); chipLine.appendChild(chip); }
    // Badges are state, so they sit with the chips, ahead of the details.
    if (t.stub && !t.sessions.length) chipLine.appendChild(el('span', 'badge', 'stub'));
    if (t.archived) chipLine.appendChild(el('span', 'badge', t.archived_by === 'assistant' ? 'Archived by your assistant' : 'archived'));
    block.appendChild(titleLine);
    if (subLine) block.appendChild(subLine);
    const where = slug() ? projectName(t) + ' / ' + slug() : projectName(t);
    // Named only where both are known and differ; several repositories are named one by one.
    const onBranches = (isMulti(t) ? t.multi_repo.repos : [t])
      .filter((r) => r.default_branch && r.repository_default && r.default_branch !== r.repository_default)
      .map((r) => (isMulti(t) ? r.alias + ' ' : '') + 'on ' + r.default_branch);
    if (t.assistant) block.appendChild(el('div', 'meta', 'Across your projects'));
    else if (t.project_lead) block.appendChild(el('div', 'meta', projectName(t) + ' on ' + t.machine));
    else (subLine || block).appendChild(el('div', 'meta', [
      // First, because a narrow header cuts the end of this line off.
      t.round && compact ? roundName(t.round) : t.round_number ? 'Round ' + t.round_number : '',
      ...(wide ? [where, ...onBranches] : [...onBranches, where]), lead ? 'lead' : '', PROVIDER_LABEL[t.provider] || t.cli, lead && lead.model, t.machine,
    ].filter(Boolean).join(' \u00b7 ')));
    if (isMulti(t)) {
      const chips = el('ul', 'mr-chips');
      chips.setAttribute('aria-label', 'Repositories');
      for (const repo of t.multi_repo.repos) {
        const primary = repo.alias === t.multi_repo.primary;
        const chip = el('li', 'badge' + (primary ? ' good' : ''), primary ? repo.alias + ' \u00b7 primary' : repo.alias);
        chip.title = repo.path;
        chips.appendChild(chip);
      }
      block.appendChild(chips);
    }
    const archiveStatus = archiveStatusNode(t); if (archiveStatus) block.appendChild(archiveStatus);
    headEl.appendChild(block);
    const barControls = el('div', 'head-phone-controls');
    if (!wide && !special(t)) barControls.appendChild(filesToggle);
    if (data.gallery) barControls.appendChild(galleryShortcut());
    if (t.project_lead && !t.project_lead_retired) barControls.appendChild(headControl(button('Memory', 'btn small memory-open', () => window.WCProjectMemory.open(id, projectName(t), t.machine)), 'memory-open'));
    if (t.project_lead_retired) {
      window.WCProjectMemory.close();
      block.appendChild(el('div', 'meta', 'Project removed · This conversation is retired'));
      const current = button('Open current conversation', 'btn small', async () => {
        try { const r = await fetch(API + '/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: t.machine_key || t.machine, path: t.project }) }); const out = await r.json(); if (!r.ok) throw new Error(out.detail || out.error || 'Unable to open conversation'); location.assign('/wheelchair/app/thread?id=' + encodeURIComponent(out.thread)); } catch (e) { errorEl.hidden = false; errorEl.textContent = e.message; }
      });
      barControls.appendChild(current);
    }
    headEl.appendChild(barControls);

    const searchIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';
    if (!wide && special(t)) {
      const direct = headControl(button('', 'btn small head-search-direct', openSearch), 'search-direct');
      direct.setAttribute('aria-label', 'Search this thread'); direct.title = 'Search this thread';
      direct.innerHTML = searchIcon;
      barControls.appendChild(direct);
    }
    const line = el('div', 'head-actions' + (archiveAsk ? ' asking' : '') + (menuOpen ? ' menu-open' : '')); let verifyGroup;
    line.id = 'head-menu'; line.tabIndex = -1; line.dataset.headFocus = 'head-menu';
    const turn = canSendNow() ? activeTurn() : null;
    if (turn) {
      const stopping = turn.stopping || stoppingTurn === turn.key;
      const label = stopping ? 'Stopping\u2026' : special(t) ? 'Stop' : 'Stop the lead';
      const stop = headControl(button(label, 'danger small', () => stopTurn(turn.key), stopping), 'stop-turn');
      stop.id = 'stop-turn';
      line.appendChild(stop);
      if (stopError?.key === turn.key) {
        const error = el('span', 'verify-error', stopError.text);
        error.setAttribute('role', 'alert');
        line.appendChild(error);
      }
    }
    if (!wide && !special(t)) {
      const action = headControl(button('Search this thread', 'small head-search-action', openSearch), 'search-action');
      action.insertAdjacentHTML('afterbegin', searchIcon);
      line.appendChild(action);
    }
    if (!t.archived && !special(t) && t.board?.groups?.length) {
      const group = el('div', 'thread-group-control');
      const label = el('label', '', 'Group'); label.htmlFor = 'thread-group';
      const select = el('select'); select.id = 'thread-group'; select.dataset.headFocus = 'thread-group';
      const option = (value, name) => { const o = el('option', '', name); o.value = value; select.appendChild(o); };
      if (t.board.group === null && !t.board.group_explicit) option('auto', 'Auto (ungrouped)');
      for (const g of t.board.groups) option(g.id, g.name);
      option('none', 'Ungrouped');
      select.value = t.board.group ?? (t.board.group_explicit ? 'none' : 'auto');
      select.disabled = groupSaving;
      select.addEventListener('blur', () => { if (!pointerDownInHead) setTimeout(flushHead, 0); });
      select.addEventListener('change', () => setGroup(select.value));
      group.append(label, select);
      if (groupError) { const error = el('span', 'group-error', groupError); error.setAttribute('role', 'alert'); group.appendChild(error); }
      line.appendChild(group);
    }
    const wideSep = wide ? ' menu-sep' : '';
    // A multi-repo thread has several pull requests: its done card lists them.
    if (t.pr_url && !special(t) && !isMulti(t)) {
      const pr = prLink(t.pr_url, 'btn small menu-link menu-sep'); pr.prepend(icon(ICON.pr, 13));
      headControl(pr, 'pr').addEventListener('click', closeMenuSoon);
      line.appendChild(pr);
    }
    if (lead && lead.transport !== 'native' && !t.archived && !special(t)) {
      const term = headControl(el('a', 'btn small menu-link' + wideSep, 'Open in terminal'), 'terminal');
      term.href = '/wheelchair/app/terminal?name=' + encodeURIComponent(lead.name) + (id ? '&thread=' + encodeURIComponent(id) : '');
      term.addEventListener('click', closeMenuSoon);
      line.appendChild(term);
    }
    if (!special(t)) {
      const group = el('div', 'verify-menu-group menu-sep'); verifyGroup = group;
      const label = el('label', 'menu-only', 'Verification'); label.htmlFor = 'verification';
      const select = verificationControl(t);
      group.append(label, select, el('div', 'menu-helper menu-only', select.title));
      const agents = headControl(el('a', 'btn small menu-link' + wideSep, 'Agents'), 'agents');
      agents.href = '/wheelchair/app/agents?lead=' + encodeURIComponent(id);
      agents.addEventListener('click', closeMenuSoon);
      line.append(group, agents);
      const wrap = el('div', 'export-action' + (exportAsk ? ' asking' : ''));
      if (exportAsk) {
        const done = () => { exportAsk = false; setMenuOpen(false); sigs.head = null; if (groupFocused()) headDirty = true; else renderHead(); };
        wrap.append(el('span', 'dim', 'Export and hand off? This thread stops taking work here.'),
          headControl(button('Confirm', 'primary small', async () => { try { await download(T + '/export', 'POST'); done(); await poll(); } catch (e) { done(); showError(e.message); errorEl.scrollIntoView({ block: 'nearest' }); } }), 'export-confirm'),
          headControl(button('Cancel', 'small', () => { exportAsk = false; renderHead(); }), 'export-cancel'));
      } else {
        const exportButton = headControl(button('Export', 'small', () => { exportAsk = true; renderHead(); }, isMulti(t) || !(t.export && t.export.ok) || t.archived || frozen()), 'export');
        const why = isMulti(t) ? EXPORT_MULTI : t.export && t.export.reason;
        if (isMulti(t)) exportButton.title = EXPORT_MULTI;
        else if (exportButton.disabled && why) exportButton.title = why;
        wrap.appendChild(exportButton);
        if (exportButton.disabled && why) wrap.appendChild(el('div', 'export-menu-reason menu-only', why));
      }
      line.appendChild(wrap);
      line.appendChild(headControl(button('Report a problem', 'small', () => window.wcProblemReport.open({ thread: id, send: body => post(API + '/reports', body), opener: () => menuOpen ? headEl.querySelector('[data-head-focus=report]') : $('head-menu-toggle') })), 'report'));
    }
    const spoken = !t.archived && !t.project_lead_retired && window.WCVoice && window.WCVoice.makeSpokenSwitch();
    if (spoken) { spoken.classList.add('small', 'menu-sep'); line.appendChild(headControl(spoken, 'voice-spoken')); }
    const stubless = t.stub && !t.sessions.length;
    if (!t.archived && !special(t)) {
      if (archiveBusy()) {
        const busy = button('Archiving\u2026', 'danger small archive menu-sep', null, true);
        busy.title = archiveSending ? 'Archive request sent' : 'Archive confirmed; checking with the hub';
        line.appendChild(headControl(busy, 'archive'));
      } else if (!archiveAsk) {
        line.appendChild(headControl(button('Archive', 'danger small archive menu-sep', () => { archiveAsk = true; sigs.head = null; renderHead(); }), 'archive'));
      } else {
        line.appendChild(el('div', 'archive-title menu-only menu-sep', 'Archive thread?'));
        if (!stubless) line.appendChild(el('span', 'dim confirm-note archive', ARCHIVE_NOTE));
        const warnings = archiveWarningsNode(); if (warnings) line.appendChild(warnings);
        line.appendChild(headControl(button('Confirm archive', 'danger small archive archive-go', doArchive), 'archive-confirm'));
        line.appendChild(headControl(button('Cancel', 'small archive archive-no', () => { archiveAsk = false; sigs.head = null; renderHead(); }), 'archive-cancel'));
      }
    }
    if (verifyError && !special(t)) {
      const err = el('span', 'verify-error', verifyError);
      err.setAttribute('role', 'alert');
      verifyGroup.appendChild(err);
    }
    if (line.querySelector('a, button, select')) barControls.appendChild(menuToggle(t));
    headEl.appendChild(line);
    if (t.project_lead) {
      renderFollowControls(followFocus);
      headEl.appendChild(followWrap);
      schedules.setThread(id);
      headEl.appendChild(scheduleWrap);
      if (scheduleFocus && scheduleFocus.isConnected) scheduleFocus.focus();
      if (followFocus) restoreFollowFocus(followFocus);
      if (followsLoadedThread !== id) { followsLoadedThread = id; loadFollows(); }
    }
    if (asideChip) headEl.appendChild(asideChip);
    // Back to the same control; in the open menu, a replaced one (Export to Confirm) leaves focus on the menu.
    if (focusKey && !focusHead(focusKey) && menuOpen) { if (!focusHead('head-menu')) focusHead('menu-toggle'); } if (menuOpen && menuScrollTop) line.scrollTop = menuScrollTop;
    if (archiveFocusHead) { if (archiveAsk) focusHead('archive-confirm'); archiveFocusHead = false; }
    const reason = $('export-reason');
    reason.textContent = isMulti(t) ? EXPORT_MULTI : t.export && t.export.reason || '';
    reason.hidden = !!(special(t) || t.archived || frozen() || (!isMulti(t) && (!t.export || t.export.ok || !t.export.reason)));
  }

  async function download(url, method) {
    const res = await fetch(url, { method: method || 'GET' });
    if (!res.ok) { const out = await res.json().catch(() => ({})); throw new Error(out.detail || out.error || 'http ' + res.status); }
    const disposition = res.headers.get('content-disposition') || '';
    if (!disposition && method === 'POST' && (await res.clone().json().catch(() => null))?.archived === true) return;
    const match = disposition.match(/filename="([^"\r\n]+)"/i);
    const urlObject = URL.createObjectURL(await res.blob());
    const a = el('a'); a.href = urlObject; a.download = match ? match[1] : 'handoff.json'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(urlObject), 1000);
  }
  async function handoffAction(action) {
    try {
      const result = await post(T + '/' + action);
      if (action === 'cancel-handoff' && result.outcome === 'cancelled' && thread().handoff_op && thread().handoff_op.kind === 'create') { location.href = '/wheelchair/app/threads'; return; }
      handoffKey = null; await poll();
    } catch (e) { showError(e.message); }
  }
  function renderHandoff() {
    const t = thread(); const banner = $('handoff'); const retry = $('handoff-retry');
    let warning = $('gallery-warning');
    if (!warning) { warning = el('section', 'card amber'); warning.id = 'gallery-warning'; banner.after(warning); }
    warning.hidden = !data.gallery_warning;
    warning.textContent = data.gallery_warning?.text || '';
    banner.hidden = !t.handed_off || !handoffState || handoffState.state === 'undo-unfinished' || !!t.handoff_op;
    banner.textContent = '';
    if (!banner.hidden) {
      const state = handoffState.state;
      const date = (value) => value ? new Date(value).toLocaleString() : '';
      const message = state === 'moved' ? 'Picked up elsewhere on ' + date(handoffState.picked_up_at) + '. Import a newer file to continue here.' : state === 'own-cancelled' ? 'An earlier cancelled import or undo is still being taken back; try again in a few minutes' : 'Handed off ' + date(handoffState.at) + '. Import a newer file to continue here, or undo.';
      banner.appendChild(el('p', '', message));
      if (state !== 'moved') banner.appendChild(button('Undo hand-off', 'small', () => handoffAction('undo-handoff')));
    }
    if (t.handed_off && (!handoffState || handoffState.state !== 'undo-unfinished') && !t.handoff_op) banner.appendChild(button('Download the file again', 'small', async () => { try { await download(T + '/handoff-file'); } catch (e) { showError(e.message); } }));
    retry.hidden = !t.handoff_op; retry.textContent = '';
    if (t.handoff_op) {
      const op = t.handoff_op;
      retry.appendChild(el('p', '', op.kind === 'undo' ? "The undo didn't finish." : "The import didn't finish."));
      if (op.last_error) retry.appendChild(el('p', '', op.last_error));
      retry.appendChild(button('Retry', 'primary small', () => handoffAction('retry-handoff')));
      if (op.can_cancel) retry.appendChild(button('Cancel', 'small', () => { if (window.confirm('Cancel this handoff?')) handoffAction('cancel-handoff'); }));
      if (t.handed_off) retry.appendChild(button('Download the file again', 'small', async () => { try { await download(T + '/handoff-file'); } catch (e) { showError(e.message); } }));
    }
    composerEl.hidden = !!t.handoff_op;
    const before = $('before-handoff'); before.hidden = !t.imported;
    const history = $('handoff-history'); history.textContent = '';
    if (t.imported) for (const entry of t.imported.history || []) history.appendChild(el('p', '', [entry.at, entry.who === 'user' ? 'You' : entry.who, entry.text].filter(Boolean).join(' · ')));
  }

  // ---- "Your copy": this thread's work in Collin's own checkout of the folder ----
  // Fetched on load, after each action and on its own button; never on the page's poll timer.
  // While a switch runs it re-reads every 3 seconds on a timer of its own.
  // It lives with the files: last in the right column on a wide screen, last in the Files panel on a phone.
  // It shows only when there is something to try or something to look at, never on a thread with nothing new.
  const copyEl = el('section', 'files-section copy-panel'); copyEl.id = 'copy'; copyEl.setAttribute('aria-label', 'Your copy');
  const wideScreen = window.matchMedia('(min-width: 900px)');
  const copy = { status: null, error: '', ask: null, sending: false, waiting: false, loading: false, started: false, timer: null, seq: 0, touched: false, lastCard: null };
  const plural = (list, total) => {
    const ul = el('ul', 'copy-files');
    for (const f of list) ul.appendChild(el('li', '', f));
    if (total > list.length) ul.appendChild(el('li', 'dim', 'and ' + (total - list.length) + ' more'));
    return ul;
  };
  const canFinish = (S) => ['interrupted', 'half'].includes(S.state) && !S.unrecoverable && !S.refused && !S.index_lock;
  function copyLines(S) {
    const out = [];
    const title = S.active_thread_title || 'another thread';
    const line = (text, cls) => out.push(el('p', cls || '', text));
    if (S.state === 'mismatch') line('This folder is no longer the copy that was switched.');
    else if (S.state === 'busy') line('A switch is running.');
    else if (S.state === 'interrupted' || S.state === 'half') {
      line(S.state === 'half' ? 'A switch stopped partway.' : 'A switch was interrupted.');
      if (S.files && S.files.length) out.push(plural(S.files, S.files_count || S.files.length));
      if (S.earlier_branch) line('Your copy was on ' + S.earlier_branch + ' before trying.');
      line(canFinish(S) ? 'Press Finish to recover your copy, or check it at your computer and press Done.' : 'Check your copy at your computer, then press Done.');
    }
    else if (S.state === 'unexpected') {
      line('Your copy is in an unexpected state.');
      if (S.head) line('Git sees HEAD at ' + (S.head.branch || S.head.sha) + (S.head.branch && S.head.sha ? ' (' + S.head.sha + ')' : '') + '.');
    }
    else if (S.state === 'stale') line('You switched your copy by hand.');
    else if (S.state === 'moved') line('Your copy moved since you tried ' + title + '.');
    else if (S.state === 'trying-this') line("Your copy is showing this thread's merged work as of " + String(S.active_commit || '').slice(0, 7) + '.');
    else if (S.state === 'trying-other') line('Your copy is showing another thread: ' + (S.active_thread_title || 'another thread') + '.');
    if (S.index_lock) line((S.state === 'interrupted' ? 'Git left a lock file: ' : 'A lock file exists: ') + S.index_lock + '. At your computer, check no git is running, then delete it.');
    if (S.refused && S.state !== 'mismatch') line(S.refused);
    if (S.last) {
      const L = S.last;
      if (!canFinish(S) && (['interrupted', 'half-switched'].includes(L.outcome) || (L.reason || '').includes('Press Finish'))) {
        line('A switch was interrupted.', 'copy-note');
      } else if (L.op === 'recover' && ['success', 'warning'].includes(L.outcome)) {
        line(L.reason || 'Finished recovering your copy.', L.outcome === 'warning' ? 'copy-note' : '');
      } else if (L.outcome === 'success' || L.outcome === 'warning') {
        // The page words what happened itself; the machine's success reason is not shown.
        const first = L.op === 'back' ? 'Switched your copy back.'
          : (L.thread_id === id ? 'Switched your copy to this thread.' : 'Switched your copy to another thread.');
        line(L.outcome === 'warning' ? first + ' ' + L.reason : first, L.outcome === 'success' ? '' : 'copy-note');
      } else {
        if (L.reason) line(L.reason, 'copy-note');
      }
      if (L.backed_up) {
        const n = L.backed_up.files_count ?? (L.backed_up.files || []).length;
        line('Backed up ' + n + (n === 1 ? ' file' : ' files') + (L.backed_up.label ? ' (saved as ' + L.backed_up.label + ')' : '') + '.');
      }
      if (L.files && L.files.length) out.push(plural(L.files, L.files_count || L.files.length));
      if (L.appeared && L.appeared.length) { line('These files appeared after switching back:'); out.push(plural(L.appeared, L.appeared_count || L.appeared.length)); }
    }
    return out;
  }
  // Something in the panel needs Collin to look at it.
  function copyNeedsYou() {
    const S = copy.status;
    return !!S && (['mismatch', 'interrupted', 'half', 'unexpected', 'error', 'stale'].includes(S.state) || !!S.index_lock);
  }
  function copyShown() {
    const S = copy.status; const t = thread();
    // Shown disabled with its reason; on a phone only where the Files panel already is.
    if (isMulti(t)) return !t.archived && (wideScreen.matches || filesCount() > 0);
    if (!S) return !!copy.error;
    // After a switch from this page, keep showing what happened until the page is reloaded.
    if (copy.touched || copy.sending || copy.waiting || copy.ask || copy.error) return true;
    if (S.state !== 'none' || copyNeedsYou() || (S.kept && S.kept.length)) return true;
    return !!S.target_available && !S.nothing_new && !S.refused && !t.archived;
  }
  // Put the panel in the files container for this screen size, or take it out; then size the Files controls.
  function mountCopy() {
    const into = wideScreen.matches ? filesEl : filesPanel;
    if (copyShown()) { if (copyEl.parentNode !== into || into.lastChild !== copyEl) into.appendChild(copyEl); }
    else copyEl.remove();
    filesEl.hidden = !filesEl.children.length;
    const n = filesCount(); const phoneCopy = copyEl.parentNode === filesPanel;
    const empty = n === 0 && !phoneCopy;
    const needs = phoneCopy && copyNeedsYou();
    filesToggle.hidden = empty || special(thread());
    filesToggle.textContent = 'Files';
    filesToggle.classList.toggle('needs-you', needs);
    if (needs) {
      filesToggle.appendChild(menuDot());
      filesToggle.setAttribute('aria-label', 'Files \u00b7 Your copy needs you');
      filesToggle.title = 'Your copy needs you';
    } else { filesToggle.removeAttribute('aria-label'); filesToggle.removeAttribute('title'); }
    if (empty) setPanel(false);
  }
  wideScreen.addEventListener('change', () => {
    if (!data) return;
    setMenuOpen(false); setPanel(false);
    sigs.head = null; renderHead();
    mountCopy();
  });
  function renderCopy() {
    if (data) keepSheetFocus(drawCopy);
  }
  function drawCopy() {
    const t = thread(); const S = copy.status;
    if (t.archived && copy.ask && copy.ask.type === 'try') copy.ask = null;
    if (S && copy.ask && ((copy.ask.state && copy.ask.state !== S.state) || !(copy.ask.type === 'try' ? (copy.ask.newest ? S.newest && !S.refused && !t.archived && S.state !== 'error' : S.target_available && !S.refused && !t.archived && ['none', 'moved', 'trying-other'].includes(S.state)) : copy.ask.type === 'back' ? ['moved', 'trying-this', 'trying-other'].includes(S.state) : copy.ask.type === 'recover' ? canFinish(S) : copy.ask.type === 'dismiss' ? ['mismatch', 'stale', 'interrupted', 'half', 'unexpected'].includes(S.state) : copy.ask.type === 'forget' && S.state !== 'error' && !!(S.kept && S.kept.some(k => k.ref === copy.ask.ref))))) copy.ask = null;
    mountCopy();
    copyEl.textContent = '';
    if (special(t)) { copyEl.hidden = true; return; }
    if (isMulti(t)) {
      copyEl.hidden = false;
      const title = el('div', 'copy-head');
      title.appendChild(el('h3', '', 'Your copy'));
      copyEl.appendChild(title);
      copyEl.appendChild(el('p', 'dim copy-where', projectName(t) + ' · ' + t.machine));
      const actions = el('div', 'actions');
      const tryButton = button('Try it in my copy', 'small', () => {}, true);
      tryButton.title = TRY_MULTI;
      actions.appendChild(tryButton);
      copyEl.append(actions, el('p', 'dim copy-reason', TRY_MULTI));
      return;
    }
    const head = el('div', 'copy-head');
    head.appendChild(el('h3', '', 'Your copy'));
    head.appendChild(copyButton('refresh', 'Refresh', 'small', () => copyLoad(), copy.loading || copy.sending));
    copyEl.appendChild(head);
    copyEl.appendChild(el('p', 'dim copy-where', t.project + ' · ' + t.machine));
    if (!S) copyEl.appendChild(el('p', 'dim', copy.loading ? 'Loading…' : ''));
    else {
      for (const n of copyLines(S)) copyEl.appendChild(n);
    }
    const lock = copy.sending || copy.waiting || (S && S.state === 'busy');
    if (copy.sending || copy.waiting) copyEl.appendChild(el('p', 'copy-working', 'Switching…'));
    if (S && !copy.ask) {
      const actions = el('div', 'actions');
      const st = S.state;
      const tryOk = S.target_available && !S.refused && !t.archived && ['none', 'moved', 'trying-other'].includes(st);
      if (tryOk) actions.appendChild(copyButton('try', 'Try it in my copy', 'primary small', () => { copy.ask = { type: 'try', state: st }; renderCopy(); }, lock));
      if (S.newest && !S.refused && !t.archived && st !== 'error') actions.appendChild(copyButton('newest', 'Get newest', 'primary small', () => { copy.ask = { type: 'try', newest: true, state: st }; renderCopy(); }, lock));
      if (['moved', 'trying-this', 'trying-other'].includes(st)) actions.appendChild(copyButton('back', 'Switch back', 'small', () => { copy.ask = { type: 'back', version: S.version, state: st }; renderCopy(); }, lock));
      if (st === 'mismatch' || st === 'stale') actions.appendChild(copyButton('dismiss', 'Dismiss', 'small', () => { copy.ask = { type: 'dismiss', version: S.version, state: st }; renderCopy(); }, lock));
      if (canFinish(S)) actions.appendChild(copyButton('recover', 'Finish', 'small', () => { copy.ask = { type: 'recover', version: S.version, state: st }; renderCopy(); }, lock));
      if (['interrupted', 'half', 'unexpected'].includes(st)) actions.appendChild(copyButton('done', 'Done', 'primary small', () => { copy.ask = { type: 'dismiss', version: S.version, state: st }; renderCopy(); }, lock));
      if (actions.children.length) copyEl.appendChild(actions);
    }
    if (S && copy.ask && copy.ask.type !== 'forget') {
      const box = el('div', 'copy-ask'); const a = copy.ask;
      if (a.type === 'try') {
        box.appendChild(el('p', '', (a.newest ? 'Update ' : 'Switch ') + t.project + ' on ' + t.machine + (a.newest ? " to this thread's newest merged work?" : " to this thread's work?")));
        if (['trying-this', 'trying-other', 'moved', 'stale'].includes(S.state)) box.appendChild(el('p', 'dim', 'Anything changed while trying will be backed up first.'));
        box.appendChild(el('p', 'dim', "Close any app using the folder first. This brings in the thread's merged work so far; work agents have not yet merged into the thread is not included."));
      } else if (a.type === 'back') {
        box.appendChild(el('p', '', 'Switch ' + t.project + ' on ' + t.machine + ' back to what it had before?'));
        box.appendChild(el('p', 'dim', 'Anything changed while trying will be backed up first. Close any app using the folder first.'));
      } else {
        box.appendChild(el('p', '', a.type === 'recover' ? 'Finish recovering your copy?' : 'Mark this switch as done?'));
      }
      const row = el('div', 'actions');
      row.appendChild(copyButton('confirm', 'Confirm', 'primary small', () => { copy.ask = null; if (a.type === 'try' && thread().archived) { renderCopy(); return; } copyWrite(a.type === 'try' ? { action: 'try' } : { action: a.type, version: a.version }); }, lock));
      row.appendChild(copyButton('cancel', 'Cancel', 'small', () => { copy.ask = null; renderCopy(); }));
      box.appendChild(row); copyEl.appendChild(box);
    }
    if (S && S.state !== 'error' && S.kept && S.kept.length) {
      copyEl.appendChild(el('p', 'copy-kept-title', 'Saved commits'));
      const ul = el('ul', 'copy-kept');
      for (const k of S.kept) {
        const li = el('li', 'copy-kept-item');
        const info = el('div', 'copy-kept-info');
        info.appendChild(el('span', '', k.label));
        const flags = [k.at ? new Date(k.at).toLocaleDateString() : '', k.ref, k.missing ? 'missing' : '', k.old_identity ? 'in the copy that used to be here' : ''].filter(Boolean).join(' · ');
        info.appendChild(el('span', 'dim copy-kept-meta', flags));
        if (k.files && k.files.length) info.appendChild(plural(k.files, k.files_count || k.files.length));
        li.appendChild(info);
        if (copy.ask && copy.ask.type === 'forget' && copy.ask.ref === k.ref) {
          const row = el('div', 'actions');
          row.appendChild(el('span', 'dim', 'Delete this saved commit?'));
          row.appendChild(copyButton('confirm-delete:' + k.ref, 'Confirm delete', 'danger small', () => { const version = copy.ask.version; copy.ask = null; copyWrite({ action: 'forget', version, kept: k.ref }); }, lock));
          row.appendChild(copyButton('cancel-delete:' + k.ref, 'Cancel', 'small', () => { copy.ask = null; renderCopy(); }));
          li.appendChild(row);
        } else li.appendChild(copyButton('delete:' + k.ref, 'Delete', 'danger small', () => { copy.ask = { type: 'forget', ref: k.ref, version: S.version, state: S.state }; renderCopy(); }, lock));
        ul.appendChild(li);
      }
      copyEl.appendChild(ul);
    }
    if (copy.error) copyEl.appendChild(el('div', 'card-error', copy.error));
  }
  function copyTake(S) { if (S) copy.status = S; }
  // A copy button with a key that finds it again after a redraw.
  function copyButton(key, label, cls, onclick, disabled) {
    const b = button(label, cls, onclick, disabled);
    b.dataset.copyKey = key;
    return b;
  }
  // fetch throws a TypeError on a network failure in every browser; show our sentence, not the browser's text.
  function copyErrorText(e) { return e instanceof TypeError ? "Can't reach the hub." : e.message; }
  async function copyLoad(quiet) {
    const seq = ++copy.seq;
    copy.loading = true; renderCopy();
    try {
      const res = await fetch(T + '/try');
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || out.detail || 'http ' + res.status);
      if (seq === copy.seq) { copy.status = out; if (!quiet || copy.errorFrom === 'load') { copy.error = ''; copy.errorFrom = ''; } }
    } catch (e) { if (seq === copy.seq && (!quiet || !copy.error) ) { copy.error = copyErrorText(e); copy.errorFrom = 'load'; } }
    finally { if (seq === copy.seq) copy.loading = false; renderCopy(); }
    if (seq === copy.seq) copySchedule();
  }
  function copyFresh() { if (data && isMulti(thread())) return; if (copy.started && !copy.loading && !copy.sending && !copy.timer) copyLoad(true); }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && data) copyFresh(); });
  // Re-read every 3 seconds while a switch runs, then show `last`.
  function copySchedule() {
    clearTimeout(copy.timer); copy.timer = null;
    const running = copy.status && copy.status.state === 'busy';
    if (!running) { if (copy.waiting) { copy.waiting = false; renderCopy(); } return; }
    copy.timer = setTimeout(() => copyLoad(true), 3000);
  }
  async function copyWrite(body) {
    if (copy.sending) return;
    ++copy.seq; copy.loading = false;
    copy.sending = true; copy.touched = true; copy.error = ''; copy.ask = null; renderCopy();
    let reread = false;
    try {
      const res = await fetch(T + '/try', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      let out;
      try { out = await res.json(); } catch (_) { throw new TypeError('Invalid response'); }
      if (!res.ok) throw new Error(out.error || out.detail || 'http ' + res.status);
      copyTake(out.status);
      if (out.accepted === false) { copy.error = out.reason || 'That did not work.'; copy.errorFrom = 'write'; reread = true; }
      else if (out.accepted === true) copy.waiting = true;
    } catch (e) { copy.error = copyErrorText(e); copy.errorFrom = 'write'; reread = true; }
    finally { copy.sending = false; renderCopy(); }
    if (reread) { copy.waiting = false; await copyLoad(true); } else copySchedule();
  }

  // ---- the right column: this thread's files ----
  const imageHref = (card) => pictureHref(card) + '&view=image';
  const pictureHref = (card) => '/wheelchair/app/picture?thread=' + encodeURIComponent(id) + '&card=' + encodeURIComponent(card.id);
  const asideTitle = (a) => 'Aside: ' + String((a.anchor && a.anchor.quote) || '').slice(0, 40);
  // One entry per picture file (the latest card for it wins), then one per saved aside graph.
  // Every round's pictures, or one round's when it is named.
  function pictureList(n) {
    const byFile = new Map();
    for (const c of data.cards) if (isArtifact(c) && (!n || (c.round_number || 1) === n)) { byFile.delete(window.WCDiagram.fileKey(c)); byFile.set(window.WCDiagram.fileKey(c), c); }
    const out = [...byFile.values()].map((c) => ({ title: c.title || window.WCDiagram.artifactName(c), href: pictureHref(c), mockup: c.format === 'mockup' ? c.id : '' }));
    if (n && n !== thread().round?.n) return out; // side chats carry no round, so they stay with the current one
    for (const a of data.asides || []) {
      for (const g of a.graphs || []) {
        out.push({ title: asideTitle(a), href: '/wheelchair/app/picture?thread=' + encodeURIComponent(id) + '&aside=' + encodeURIComponent(a.id) + '&entry=' + g.entry });
      }
    }
    return out;
  }
  const slugQuery = (roundSlug) => (roundSlug ? '&slug=' + encodeURIComponent(roundSlug) : '');
  const docHref = (f, roundSlug) => '/wheelchair/app/doc?thread=' + encodeURIComponent(id) + '&file=' + encodeURIComponent(f) + slugQuery(roundSlug);
  const docDownload = (f, roundSlug) => T + '/doc?file=' + encodeURIComponent(f) + '&download=1' + slugQuery(roundSlug);
  const REMOVED = 'Removed when the thread was archived';
  function humanSize(n) {
    if (!(n >= 0)) return '';
    if (n < 1024) return n + ' B';
    if (n < 1000 * 1024) return Math.round(n / 1024) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }
  // The `file` and `image` cards the user was sent, newest first; retracted and pre-import cards are skipped.
  function sentList() {
    return data.cards.filter((c) => (c.kind === 'file' || c.kind === 'image') && c.file && !c.retracted_at && sinceImport(c.created_at || c.at))
      .map((c, i) => ({ c, i, t: Date.parse(c.created_at || c.at) || 0 }))
      .sort((x, y) => (y.t - x.t) || (y.i - x.i)).map((x) => x.c);
  }
  const sentName = (c) => c.kind === 'file' ? (c.name || c.file) : String(c.file).replace(/^\d+-/, '');
  const sentUrl = (c) => T + '/files/' + encodeURIComponent(c.file), sentImageLink = (link, c) => window.WCImagePopup.attach(link, { src: sentUrl(c), title: c.title, name: sentName(c) });
  // On an archived thread a stored file can be opened only if the machine kept it (thread.kept_files) or checked it was
  // still there during cleanup (thread.archive_available_files, safe stored names). The two are told apart: a file only
  // checked during cleanup may not be there once cleanup finishes.
  const SAFE_STORED = /^[0-9]+-[A-Za-z0-9._-]+$/;
  const storedNames = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === 'string' && SAFE_STORED.test(n)) : []);
  function archiveFileState(file) {
    const t = thread();
    if (!t.archived) return 'live';
    if (Array.isArray(t.kept_files) && t.kept_files.includes(file)) return 'kept';
    if (storedNames(t.archive_available_files).includes(file)) return 'available';
    return null;
  }
  const sentAvailable = (c) => Boolean(archiveFileState(c.file));
  const AVAILABLE_NOTE = 'Available now; cleanup is still checking it';
  const sentPreview = (c) => c.kind === 'file' && window.WCFilePreview && window.WCFilePreview.previewable(c.name || c.file, c.size);
  const earlierRounds = () => data.earlier_rounds || [];
  function filesCount() { return ((data.documents || []).length) + earlierRounds().length + pictureList().length + sentList().length; }
  // Both the right column and the phone panel are filled by this one function.
  function fillFiles(into) {
    into.textContent = '';
    const archived = thread().archived;
    const past = earlierRounds();
    const docs = data.documents || []; const pictures = pictureList(past.length ? thread().round?.n : undefined);
    const docRow = (f, roundSlug) => {
      const row = el('div', 'file-row');
      const a = el('a', 'file', f); a.href = docHref(f, roundSlug); row.appendChild(a);
      const d = el('a', 'file-dl', 'Download'); d.href = docDownload(f, roundSlug); row.appendChild(d);
      return row;
    };
    if (docs.length || pictures.length || past.length) {
      const sec = el('div', 'files-section'); sec.appendChild(el('h3', '', 'Project documents'));
      const list = el('div', 'file-list');
      if (docs.length) { const all = el('a', 'file-dl docs-zip', 'Download all'); all.href = T + '/docs.zip'; list.appendChild(all); }
      if (past.length) {
        const now = el('div', 'files-round', roundName(thread().round || { n: past[past.length - 1].n + 1 }));
        now.appendChild(el('span', 'dim', ' \u00b7 Current')); list.appendChild(now);
        if (!docs.length) list.appendChild(el('span', 'dim', 'No documents yet'));
      }
      // Every link names its plan, so it still opens that plan once a later round has its own.
      for (const f of docs) list.appendChild(docRow(f, thread().slug));
      const addPictures = (into, pictures) => {
        if (!pictures.length) return;
        into.appendChild(el('span', 'file dim', 'artifacts/ \u00b7 ' + pictures.length + (pictures.length === 1 ? ' artifact' : ' artifacts')));
        for (const p of pictures) {
          const a = el('a', 'file graph', p.title); a.href = p.href; into.appendChild(a);
          // A mockup entry opens in the popup. The phone sheet hides while it is open and comes back, with focus here, on close.
          if (p.mockup) a.addEventListener('click', (ev) => popupClick(ev, a, () => ({ card: p.mockup, files: { key: p.href } })));
        }
      };
      addPictures(list, pictures);
      sec.appendChild(list);
      for (const round of [...past].sort((a, b) => b.n - a.n)) {
        const fold = el('details', 'files-earlier'); fold.dataset.round = round.n;
        const key = 'files:' + round.n; fold.open = Boolean(roundFolds[key]);
        // The same panel is drawn beside the chat and in the phone sheet.
        fold.addEventListener('toggle', () => { roundFolds[key] = fold.open; });
        fold.appendChild(el('summary', '', roundName(round)));
        const rows = el('div', 'file-list');
        if (round.unavailable) rows.appendChild(el('span', 'dim', "Can't reach " + thread().machine));
        else if (!(round.documents || []).length) rows.appendChild(el('span', 'dim', 'No documents'));
        else for (const f of round.documents) rows.appendChild(docRow(f, round.slug));
        addPictures(rows, pictureList(round.n));
        fold.appendChild(rows); sec.appendChild(fold);
      }
      into.appendChild(sec);
    }
    const sent = sentList();
    if (sent.length) {
      const sec = el('div', 'files-section'); sec.appendChild(el('h3', '', 'Sent to you'));
      const list = el('div', 'file-list');
      for (const c of sent) {
        const row = el('div', 'file-row sent-row');
        const isImage = c.kind === 'image';
        const available = sentAvailable(c);
        if (isImage && available) { const a = el('a', 'file', c.title); a.href = sentUrl(c); row.appendChild(sentImageLink(a, c)); }
        else if (available && sentPreview(c)) { const a = el('a', 'file', c.title); a.href = window.WCFilePreview.href(id, c.file); row.appendChild(a); }
        else row.appendChild(el('span', 'file-title', c.title));
        row.appendChild(el('span', 'file-meta dim', [sentName(c), isImage ? '' : humanSize(c.size)].filter(Boolean).join(' \u00b7 ')));
        if (!available) row.appendChild(el('span', 'file-meta dim', REMOVED));
        else if (archiveFileState(c.file) === 'available') row.appendChild(el('span', 'file-meta dim', AVAILABLE_NOTE));
        if (available) { const d = el('a', 'file-dl', 'Download'); d.href = sentUrl(c); d.setAttribute('download', sentName(c)); row.appendChild(d); }
        list.appendChild(row);
      }
      sec.appendChild(list); into.appendChild(sec);
    }
  }
  function renderFiles() {
    keepSheetFocus(() => {
      fillFiles(filesEl);
      fillFiles(filesPanel);
      mountCopy();
    });
  }

  // ---- the phone's Files sheet ----
  const sheetFocusKey = (n) => (n.dataset.copyKey ? 'copy ' + n.dataset.copyKey : n.tagName === 'A' ? 'link ' + n.className + ' ' + n.getAttribute('href') : '');
  // A live redraw replaces the sheet's links and buttons: keep focus on the same one, else on Close.
  function keepSheetFocus(redraw) {
    const active = document.activeElement;
    const key = !filesSheet.hidden && filesPanel.contains(active) ? sheetFocusKey(active) : null;
    redraw();
    if (key === null || filesSheet.hidden) return;
    const next = key && [...filesPanel.querySelectorAll('a, button')].find((n) => sheetFocusKey(n) === key);
    if (next) { next.focus({ preventScroll: true }); next.scrollIntoView({ block: 'nearest' }); }
    if (!next || document.activeElement !== next) filesClose.focus({ preventScroll: true });
  }
  const behindSheet = () => [$('app-nav'), shellEl, ...document.querySelectorAll('.wc-asst-float')];
  function setPanel(open) {
    const next = open && filesPanel.children.length > 0;
    if (next === !filesSheet.hidden) return;
    // An open aside covers the page, and the sheet would make it inert.
    if (next && (!asidePanel.hidden || document.body.classList.contains('aside-open'))) return;
    if (next) setMenuOpen(false);
    else if (filesSheet.contains(document.activeElement)) document.activeElement.blur();
    filesSheet.hidden = !next;
    document.body.classList.toggle('files-sheet-open', next);
    filesToggle.setAttribute('aria-expanded', String(next));
    for (const n of behindSheet()) if (n) n.inert = next;
    if (next) { filesClose.focus(); copyFresh(); }
    else if (!wideScreen.matches && !focusHead('files-toggle')) focusHead('menu-toggle');
  }
  filesToggle.addEventListener('click', () => setPanel(filesSheet.hidden));
  filesClose.addEventListener('click', () => setPanel(false));
  filesSheet.querySelector('.files-sheet-backdrop').addEventListener('click', () => setPanel(false));
  filesPanel.addEventListener('click', (e) => { if (e.target.closest('a')) setPanel(false); });
  // Tab and Shift+Tab stay inside the sheet.
  function trapTab(ev) {
    const dialog = filesSheet.querySelector('.files-sheet-dialog');
    const items = [...dialog.querySelectorAll('a[href], button:not(:disabled)')].filter((n) => n.getClientRects().length);
    const edge = ev.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement !== edge && dialog.contains(document.activeElement)) return;
    ev.preventDefault();
    items[ev.shiftKey ? items.length - 1 : 0].focus();
  }
  // The Mockups overlay: Escape closes it and Tab stays inside it, unless an aside or the assistant is on top.
  document.addEventListener('keydown', (ev) => {
    if (!overlay || !filesSheet.hidden) return;
    // The popup is modal over an open desktop aside; only the assistant panel can still be above it.
    if (document.querySelector('.wc-asst-panel:not([hidden])')) return;
    if (ev.key === 'Escape') {
      ev.preventDefault(); ev.stopPropagation();
      if (overlay.dialog.classList.contains('picker-open')) { overlay.dialog.classList.remove('picker-open'); overlay.pickerBtn.setAttribute('aria-expanded', 'false'); overlay.pickerBtn.focus(); return; }
      closeMockups(); return;
    }
    if (ev.key !== 'Tab') return;
    const items = [...overlay.dialog.querySelectorAll('a[href], button:not(:disabled), textarea:not(:disabled), [tabindex="0"]')].filter((n) => n.getClientRects().length && !n.closest('[hidden]'));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (!overlay.dialog.contains(active) || active === overlay.title) { ev.preventDefault(); (ev.shiftKey ? last : first).focus(); return; }
    if (ev.shiftKey && active === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && active === last) { ev.preventDefault(); first.focus(); }
  }, true);
  document.addEventListener('keydown', (ev) => {
    if (!filesSheet.hidden) {
      if (document.querySelector('.wc-asst-panel:not([hidden]), #aside-panel:not([hidden])')) return;
      if (ev.key === 'Escape') { ev.stopPropagation(); setPanel(false); }
      else if (ev.key === 'Tab') trapTab(ev);
    } else if (ev.key === 'Escape' && menuOpen) { ev.preventDefault(); setMenuOpen(false); focusHead('menu-toggle'); }
  });

  // ---- confirmed Archive: one request shared by the header and the merged card ----
  const archiveBusy = () => archiveSending || Boolean(archiveRequest);
  function saveArchiveRequest(request) {
    archiveRequest = request;
    try { if (request) sessionStorage.setItem(ARCHIVE_REQUEST_KEY, JSON.stringify(request)); else sessionStorage.removeItem(ARCHIVE_REQUEST_KEY); } catch (e) { /* kept for this page load only */ }
  }
  function newConfirmationId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
  function archiveWarnings() {
    const w = data && thread().archive_warnings;
    return Array.isArray(w) ? w.filter((x) => typeof x === 'string' && x.trim()) : [];
  }
  // The hub's known consequences, shown identically in both confirmations.
  function archiveWarningsNode() {
    const list = archiveWarnings();
    if (!list.length) return null;
    const box = el('ul', 'archive-warnings');
    box.setAttribute('aria-label', 'What Archive will affect');
    for (const text of list) box.appendChild(el('li', '', text));
    return box;
  }
  // A refusal is final (clear the request); a lost reply, a timeout or a server error is not (resend the same id).
  const archiveRefused = (e) => e.definitive === true || (typeof e.status === 'number' && e.status < 500 && ![408, 425, 429].includes(e.status));
  // A success reply proves nothing unless it is a complete receipt for the exact incarnation that was sent. A reply that is
  // malformed, cut short or names another incarnation is a lost reply: the same confirmation id is sent again.
  const archiveReceipt = (out, request) => Boolean(out && typeof out.operation_id === 'string' && out.operation_id
    && typeof out.archived_at === 'string' && out.archived_at
    && out.status && typeof out.status === 'object' && ['pending', 'attention', 'complete'].includes(out.status.phase)
    && Number.isInteger(out.status.revision)
    && (out.status.pending === undefined || Array.isArray(out.status.pending))
    && (out.status.attention === undefined || Array.isArray(out.status.attention))
    && (out.incarnation ?? null) === (request.incarnation ?? null));
  // What Archive does, said so it stays true when a checkout is kept (the hub's own warnings follow it).
  const ARCHIVE_NOTE = 'Stops its sessions and preserves its work. A checkout that cannot be removed safely is kept.';
  function redrawArchive() {
    if (!data) return;
    sigs.head = null; renderHead(); sigs.chat = null; render();
  }
  async function doArchive() {
    if (archiveSending || !data || thread().archived) return;
    if (!archiveRequest) saveArchiveRequest({ confirmation_id: newConfirmationId(), incarnation: thread().archive_incarnation ?? null, at: Date.now() });
    await sendArchive(archiveRequest);
  }
  async function sendArchive(request) {
    if (archiveSending || !request) return;
    archiveSending = true; archiveAsk = false; exportAsk = false;
    for (const key of Object.keys(mergedArchiveAsk)) delete mergedArchiveAsk[key];
    redrawArchive();
    let accepted = null;
    try {
      const out = await post(T + '/archive-confirmed', { confirmation_id: request.confirmation_id, incarnation: request.incarnation });
      if (!archiveReceipt(out, request)) { const bad = new Error('the hub did not answer with a complete Archive receipt for this thread'); bad.unverified = true; throw bad; }
      accepted = out;
    } catch (e) {
      if (archiveRefused(e)) {
        saveArchiveRequest(null);
        const old = e.status === 404 || e.status === 405 ? ' This hub may be too old for confirmed Archive; update it first.' : '';
        setMenuOpen(false); showError('Archive failed: ' + e.message + old); errorEl.scrollIntoView({ block: 'nearest' });
      } else {
        showError(e.unverified ? 'The hub\u2019s Archive reply could not be verified. Checking again\u2026' : 'Archive may not have reached the hub. Checking again…');
      }
    } finally { archiveSending = false; }
    if (accepted) { await acceptArchive(accepted, request); return; }
    redrawArchive();
  }
  // The receipt is a local floor for this incarnation until a fresh read shows the same or newer state.
  async function acceptArchive(out, request) {
    archiveEpoch++;
    saveArchiveRequest(null);
    window.WCArchiveFloor?.set(id, { incarnation: request.incarnation, receipt_incarnation: out.incarnation ?? request.incarnation, archived_at: out.archived_at, status: out.status });
    delete chatEtags[id];
    try {
      const cached = JSON.parse(sessionStorage.getItem('wheelchair.threadList') || 'null');
      if (cached && Array.isArray(cached.threads)) { cached.threads = window.WCArchiveFloor ? window.WCArchiveFloor.applyList(cached.threads, undefined, undefined, false) : cached.threads; sessionStorage.setItem('wheelchair.threadList', JSON.stringify(cached)); }
    } catch (e) { /* the list refetches */ }
    window.dispatchEvent(new Event('wc-threads-refresh'));
    menuOpen = false; archiveAsk = false; exportAsk = false;
    if (data) { data = withArchiveFloor(data); if (compactLatest) compactLatest = withArchiveFloor(compactLatest); }
    showError('');
    redrawArchive();
    await poll(true);
  }
  // After a read: drop a request the hub already has or that belongs to an older incarnation; otherwise resend it.
  function reconcileArchiveRequest() {
    if (!archiveRequest || archiveSending || !data) return null;
    const t = thread();
    const stale = t.archived || (t.archive_incarnation !== undefined && t.archive_incarnation !== null && archiveRequest.incarnation !== null && t.archive_incarnation !== archiveRequest.incarnation);
    if (stale) { saveArchiveRequest(null); return 'clear'; }
    return 'retry';
  }
  // The merged card went away (answered, retracted, handed off) while its confirmation was open: keep the
  // one tap left in the header, and keep keyboard focus if it was in that card.
  function moveMergedConfirmToHeader() {
    if (!data) return;
    for (const cardId of Object.keys(mergedArchiveAsk)) {
      const card = data.cards.find((c) => c.id === cardId);
      if (card && card.kind === 'merged' && !card.answered && !card.retracted_at && !thread().archived && !frozen()) continue;
      const node = chatEl.querySelector('[data-key="card:' + CSS.escape(cardId) + '"]');
      if (node && node.contains(document.activeElement)) archiveFocusHead = true;
      delete mergedArchiveAsk[cardId];
      if (!thread().archived && !archiveBusy() && !special(thread())) { archiveAsk = true; setMenuOpen(true); sigs.head = null; }
    }
  }

  // ---- stub opening, dead lead ----
  function prLink(url, cls) {
    const number = (String(url).match(/\/pull\/(\d+)/) || [])[1];
    const a = el('a', cls || '', number ? 'Pull request #' + number : 'Pull request');
    a.href = url; a.target = '_blank'; a.rel = 'noopener';
    return a;
  }

  // ---- the starting branch: the failed-start card, and the fields it shares with the saved idea form ----
  const machineOf = (t) => t.machine_key || t.machine;
  // Each repository with the base the hub holds for it; a single repository is `primary`.
  const baseMembers = (t) => (isMulti(t) ? t.multi_repo.repos : [{ alias: 'primary', path: t.project, default_branch: t.default_branch }])
    .map((r) => ({ alias: r.alias, path: r.path, base: r.default_branch || null }));
  function branchFields(into, t, prefix, optionsFor) {
    const members = baseMembers(t);
    return members.map((member, i) => {
      const field = el('div', 'branch-row');
      const label = el('div', 'branch-label', members.length > 1 ? 'Start from ' + member.alias : 'Start from');
      label.id = prefix + '-' + i;
      field.appendChild(label); into.appendChild(field);
      const row = { alias: member.alias, field, data: null };
      row.picker = window.BranchPicker.create(field, { labelledby: label.id, ...optionsFor(member), onLoad: (read) => { row.data = read; } });
      row.picker.load(machineOf(t), member.path);
      return row;
    });
  }
  const dropFields = (rows) => rows.forEach((row) => row.picker.destroy());

  function buildBaseCard(t, key) {
    baseEl.appendChild(el('h3', '', 'This thread has not started'));
    const message = el('p', 'base-message'); message.setAttribute('role', 'alert');
    const hint = el('p', 'base-hint dim');
    const fields = el('div', 'branch-rows');
    const error = el('p', 'card-error'); error.setAttribute('role', 'alert'); error.hidden = true;
    const actions = el('div', 'actions');
    const go = button('', 'primary base-go', retryBase);
    actions.appendChild(go);
    baseEl.append(message, hint, fields, error, actions);
    // Each picker opens on the base that was tried.
    const rows = branchFields(fields, t, 'base-field', (member) => ({ value: member.base }));
    return { key, message, hint, error, go, rows };
  }
  // Built once and updated in place, so a redraw never closes a picker or loses a pick.
  function renderBaseProblem() {
    const t = thread();
    // The hub clears the failure while it retries: the card stays until the answer is in.
    if (baseRetrying) return;
    const problem = !t.archived && !frozen() ? t.base_problem : null;
    baseEl.hidden = !problem;
    const key = problem ? JSON.stringify([machineOf(t), baseMembers(t).map((m) => [m.alias, m.path])]) : '';
    if (key !== (baseCard?.key || '')) {
      if (baseCard) dropFields(baseCard.rows);
      baseEl.textContent = ''; baseCard = null; baseRetryError = '';
      if (problem) baseCard = buildBaseCard(t, key);
    }
    if (!problem) return;
    const say = (node, text) => { if (node.textContent !== text) node.textContent = text; };
    const unreachable = problem.code === 'unreachable';
    say(baseCard.message, problem.message);
    // The machine's words for a missing branch already say what to do.
    say(baseCard.hint, 'Try again with the same branch, or choose another one.'); baseCard.hint.hidden = !unreachable;
    // A retry that failed on its branch is already the message above.
    const error = baseRetryError === problem.message ? '' : baseRetryError;
    say(baseCard.error, error); baseCard.error.hidden = !error;
    say(baseCard.go, unreachable ? 'Try again' : baseCard.rows.length > 1 ? 'Start on these branches' : 'Start on this branch');
    baseCard.go.disabled = false;
    for (const row of baseCard.rows) row.field.classList.toggle('in-trouble', baseCard.rows.length > 1 && row.alias === problem.alias);
  }
  async function retryBase() {
    if (baseRetrying || !baseCard) return;
    const current = Object.fromEntries(baseMembers(thread()).map((m) => [m.alias, m.base]));
    const choice = {};
    for (const row of baseCard.rows) {
      const value = row.picker.value;
      if (value === current[row.alias]) continue;
      // The default entry is sent by name, so it overrides whatever was saved before.
      const pick = value || row.data?.setting || row.data?.default;
      if (pick) choice[row.alias] = pick;
    }
    baseRetrying = true; baseRetryError = '';
    baseCard.go.disabled = true; baseCard.go.textContent = 'Starting\u2026'; baseCard.error.hidden = true;
    try {
      await post(T + '/base', { base_choice: choice });
      sigs.stub = null; sigs.head = null;
      window.dispatchEvent(new Event('wc-threads-refresh'));
    } catch (e) { baseRetryError = e.message; }
    await poll(true);
    baseRetrying = false;
    renderBaseProblem();
  }

  function canEditStub(t) { return Boolean(t && t.stub && !t.sessions.length && !t.archived && !frozen() && !t.package_of); }
  function stubDirty() { return stubDraft && stubBase && (stubDraft.title !== stubBase.title || stubDraft.text !== stubBase.text); }
  function stubField(form, label, id, value, multiline, readonly) {
    const field = el('div', 'stub-field');
    const l = el('label', '', label); l.htmlFor = id; field.appendChild(l);
    const input = document.createElement(multiline ? 'textarea' : 'input');
    input.id = id; if (multiline) input.rows = 5; else input.type = 'text';
    input.value = value; input.readOnly = readonly; field.appendChild(input); form.appendChild(field);
    return input;
  }
  function renderStubEditor(recovery) {
    const form = el('form', 'stub-edit-form'); form.noValidate = true;
    if (recovery) form.appendChild(el('p', 'warn', stubRecovery.reason));
    if (!recovery && stubConflict) {
      const notice = el('div', 'stub-conflict');
      notice.appendChild(el('p', '', stubConflict.addedByPeer ? 'Another thread added to this stub while you were editing it. Saving again will discard that addition unless you copy it into your text below.' : 'This stub changed while you were editing it. Saving again will overwrite the version below.'));
      notice.appendChild(el('strong', '', stubConflict.title));
      const latest = el('p', '', stubConflict.text); latest.style.whiteSpace = 'pre-wrap'; notice.appendChild(latest); form.appendChild(notice);
    }
    const draft = recovery ? stubRecovery : stubDraft;
    const title = stubField(form, 'Title', 'stub-edit-title', draft.title, false, recovery);
    const text = stubField(form, 'Text', 'stub-edit-text', draft.text, true, recovery);
    if (!recovery) {
      const fields = el('div', 'stub-branches'); form.appendChild(fields);
      const fallback = thread().base_fallback || {};
      stubFields = branchFields(fields, thread(), 'stub-base', (member) => ({
        value: stubDraft.base[member.alias], fallback: fallback[member.alias] ?? null,
        onChange: (value) => { stubDraft.base[member.alias] = value; },
      }));
    }
    let alert;
    let stubWarn = null;
    function syncStubGuard() {
      const blocked = !recovery && (hasCredential(stubDraft.title) || hasCredential(stubDraft.text));
      if (blocked && !stubWarn) {
        stubWarn = makeDraftWarn({
          bodyText: 'Remove the secret from the title or text before saving this saved idea.',
          clearLabel: 'Strip secret',
          onClear: () => {
            stubDraft.title = stripCredentials(stubDraft.title);
            stubDraft.text = stripCredentials(stubDraft.text);
            title.value = stubDraft.title;
            text.value = stubDraft.text;
            syncStubGuard();
          },
        });
        form.insertBefore(stubWarn, alert || null);
      } else if (!blocked && stubWarn) {
        stubWarn.remove();
        stubWarn = null;
      }
      return blocked;
    }
    if (!recovery) {
      title.addEventListener('input', () => { stubDraft.title = title.value; syncStubGuard(); });
      text.addEventListener('input', () => { stubDraft.text = text.value; syncStubGuard(); });
      if (stubBase.attachments.length) form.appendChild(el('p', 'stub-attach-note dim', stubBase.attachments.length + (stubBase.attachments.length === 1 ? ' attached file will be kept' : ' attached files will be kept')));
      alert = el('p', 'card-error', stubEditError); alert.setAttribute('role', 'alert'); alert.hidden = !stubEditError; form.appendChild(alert);
      syncStubGuard();
    }
    const actions = el('div', 'actions');
    if (recovery) {
      const dismiss = button('Dismiss', '', () => { stubEditGen++; stubRecovery = null; sigs.stub = null; renderStub(); }); dismiss.type = 'button'; actions.appendChild(dismiss);
    } else {
      const save = el('button', 'primary', stubConflict ? 'Save and overwrite' : 'Save'); save.type = 'submit'; actions.appendChild(save);
      const cancel = button('Cancel', '', () => { const hadConflict = !!stubConflict; stubEditGen++; stubEditing = false; stubEditError = ''; stubConflict = null; stubBase = null; stubDraft = null; sigs.stub = null; renderStub(); if (hadConflict) poll(true); }); cancel.type = 'button'; actions.appendChild(cancel);
      form.addEventListener('submit', async (event) => {
        event.preventDefault(); if (stubSaving) return;
        const rawTitle = stubDraft.title, rawText = stubDraft.text;
        const normalized = rawTitle.replace(/\s+/g, ' ').trim();
        let error = '', focus = title;
        if (!normalized) error = 'Title is required';
        else if (rawTitle !== stubBase.title && normalized.length > 80) error = 'Title must be 80 characters or fewer';
        else if (!rawText.trim() && !stubBase.attachments.length && !thread().saving_files) { error = 'A stub needs a message'; focus = text; }
        else if (hasCredential(rawTitle) || hasCredential(rawText)) { error = 'Looks like an API key — remove it before saving.'; focus = hasCredential(rawTitle) ? title : text; }
        if (error) { stubEditError = error; alert.textContent = error; alert.hidden = false; focus.focus(); return; }
        const reqGen = stubEditGen; stubSaving = true;
        form.querySelectorAll('input, textarea, button').forEach((node) => { node.disabled = true; });
        // Sent only when a pick changed; the fallback picked again clears the saved one.
        const picked = Object.entries(stubDraft.base).filter(([, branch]) => branch);
        const repicked = Object.keys(stubDraft.base).some((alias) => stubDraft.base[alias] !== stubBase.base[alias]);
        try {
          await put(T + '/stub', { title: rawTitle, context: rawText, expected_title: stubBase.title, expected_text: stubBase.text,
            ...(repicked ? { base_choice: picked.length ? Object.fromEntries(picked) : null } : {}) });
          stubEditing = false; stubSaving = false; stubEditError = ''; stubConflict = null; stubRecovery = null; stubBase = null; stubDraft = null;
          sigs.stub = null; sigs.head = null; await poll(true); window.dispatchEvent(new Event('wc-threads-refresh'));
        } catch (e) {
          stubSaving = false; if (reqGen !== stubEditGen) return;
          const body = e.body || {};
          if (e.status === 409 && body.conflict === true) {
            const count = (value) => (value.match(/(?:^|\n\n)(?:Added from|Also came up in) "/g) || []).length;
            const latest = body.stub_text ?? (body.context || '');
            stubConflict = { title: body.title || '', text: latest, addedByPeer: count(body.stub_text || '') > count(stubBase.text || '') };
            stubBase = { title: body.title || '', text: latest, attachments: Array.isArray(body.stub_attachments) ? body.stub_attachments.slice() : [], base: stubBase.base };
            stubEditError = ''; renderStub();
          } else if (e.status === 409) {
            stubEditing = false; stubConflict = null;
            if (stubDirty()) stubRecovery = { reason: body.detail || body.error || 'This stub can no longer be edited.', title: stubDraft.title, text: stubDraft.text };
            sigs.stub = null; await poll(true);
          } else {
            stubEditError = e.message; alert.textContent = stubEditError; alert.hidden = false;
            form.querySelectorAll('input, textarea, button').forEach((node) => { node.disabled = false; });
          }
        }
      });
    }
    form.appendChild(actions); stubEl.appendChild(form);
  }
  function renderStub() {
    const t = thread();
    const unopened = t.stub && !t.sessions.length && !t.archived;
    dropFields(stubFields); stubFields = [];
    stubEl.hidden = !unopened && !stubRecovery;
    if (stubEl.hidden) return;
    stubEl.textContent = '';
    stubEl.appendChild(el('h3', '', 'This thread has not started'));
    if (stubRecovery) { renderStubEditor(true); return; }
    if (stubEditing && canEditStub(t)) { renderStubEditor(false); return; }
    const content = t.stub_text ?? (t.context || '');
    if (content) { const ctxP = el('p', '', content); ctxP.style.whiteSpace = 'pre-line'; stubEl.appendChild(ctxP); }
    if (Array.isArray(t.stub_attachments) && t.stub_attachments.length) { const attachments = el('p', 'dim stub-attach-list', t.stub_attachments.map((path) => '[attached: ' + path + ']').join('\n')); stubEl.appendChild(attachments); }
    const parent = t.parent_title || t.parent;
    if (parent) {
      // What this stub builds on: the parent thread and, when it has one, its pull request.
      const p = el('p', 'dim', (t.depends_on_parent ? 'Builds on ' : 'From '));
      const a = el('a', '', parent);
      a.href = '/wheelchair/app/thread?id=' + encodeURIComponent(t.parent); p.appendChild(a);
      if (t.parent_pr_url) {
        p.appendChild(document.createTextNode(', '));
        p.appendChild(prLink(t.parent_pr_url));
        if (t.depends_on_parent) p.appendChild(document.createTextNode(t.ready ? ' (merged)' : ' (not merged yet)'));
      }
      stubEl.appendChild(p);
    }
    if (t.saving_files) stubEl.appendChild(el('p', 'warn', 'This was still saving its attached files when the save stopped; some may be missing. You can attach them after opening it.'));
    if (t.package_of) { stubEl.appendChild(el('p', 'dim', 'Opened by the coordinator')); return; }
    const actions = el('div', 'actions');
    // Leaving a dependent stub alone is waiting: the hub watches the parent's pull request and
    // marks the stub ready when it merges, so the only choice to offer is starting early.
    if (t.depends_on_parent && !t.ready) {
      stubEl.appendChild(el('p', 'warn',
        'This builds on ' + parent + ', which has not merged yet. It will show ready here once it does.'));
      actions.appendChild(button('Start now anyway', 'primary', () => openStub(true)));
    } else {
      if (t.ready) stubEl.appendChild(el('p', 'ready-ok', 'Ready: ' + parent + ' has merged.'));
      actions.appendChild(button('Open and start', 'primary', () => openStub(t.ready)));
    }
    if (canEditStub(t)) actions.appendChild(button('Edit', '', () => {
      stubEditGen++; stubEditing = true; stubEditError = ''; stubConflict = null; stubRecovery = null;
      stubBase = { title: t.title || '', text: t.stub_text ?? (t.context || ''), attachments: Array.isArray(t.stub_attachments) ? t.stub_attachments.slice() : [] };
      stubBase.base = Object.fromEntries(baseMembers(t).map((m) => [m.alias, thread().base_choice?.[m.alias] || null]));
      stubDraft = { title: stubBase.title, text: stubBase.text, base: { ...stubBase.base } }; renderStub();
    }));
    stubEl.appendChild(actions);
  }
  async function openStub(startNow) {
    try {
      await post(T + '/open', startNow ? { start_now: true } : {});
      sigs.stub = null;
      await poll();
    } catch (e) {
      await poll(true);
      if (!thread().base_problem) showError('Could not open: ' + e.message);
    }
  }
  function renderDead() {
    const t = thread();
    const followUpdate = followUpdateOf();
    const followRecovery = followUpdate?.resume_chat || followUpdate?.state === 'recovering';
    if (liveLead()) startError = '';
    // The hub keeps the latest published start failure on the thread, so it shows again after a
    // reload and wins over this tab's own older one; a failure never published stays local.
    const lastLead = leads().at(-1);
    const shownError = (t.first_start_waiting && !lastLead?.live && lastLead?.status === 'failed' && lastLead.error) || (t.lead_start_error && t.lead_start_error.message) || startError || '';
    // A project lead that was never started has not stopped; one that failed to start has.
    const dead = !t.archived && !frozen() && !t.restart_pending && !t.restart_start_wait && !followRecovery && !t.base_problem && !baseRetrying
      && (leads().length > 0 || t.imported || t.assistant || shownError) && !liveLead();
    deadEl.hidden = !dead;
    if (!dead) return;
    deadEl.textContent = '';
    deadEl.appendChild(el('p', '', 'The lead has stopped.'));
    const failed = el('p', 'dead-error'); failed.setAttribute('role', 'alert'); failed.hidden = !shownError;
    if (shownError) failed.textContent = 'Could not start the lead: ' + shownError;
    deadEl.appendChild(button('Restart lead', 'primary', async () => {
      failed.hidden = true;
      const card = data.cards.find(c => c.reason === 'lead_restart' && !c.answered && !c.retracted_at && !c.replaced);
      if (card) { await press(card, 'stop-and-restart'); return; }
      try { await post(T + '/restart'); await poll(); } catch (e) {
        // Shown in the sticky box too: the page's error banner may be scrolled out of sight.
        showError('Restart failed: ' + e.message); failed.textContent = 'Restart failed: ' + e.message; failed.hidden = false;
      }
    }, Boolean(data.cards.some(c => c.reason === 'lead_restart' && !c.answered && !c.retracted_at && !c.replaced && (c.restarting || pressing[c.id])) || archiveBusy())));
    deadEl.appendChild(failed);
  }

  // ---- chat ----
  // Without compact rows, show the same single gallery row: mockup cards give way to one entry at the anchor's place.
  function fallbackTimeline(d) {
    const comparisons = (d.comparison_rows || (d.items || []).filter(comparisonOf)).map(comparisonCard);
    const grouped = new Set(d.comparison_card_ids || []);
    for (const row of comparisons) {
      for (const entry of row.comparison.entries) if (entry.built?.card?.id) grouped.add(entry.built.card.id);
    }
    const timeline = fallbackGallery(d).filter((card) => !grouped.has(card.id));
    const replies = (d.mockup_replies || []).map((row) => ({ id: row.key, kind: 'mockup_reply', reply: row.mockup_reply, at: row.at }));
    for (const row of [...replies, ...comparisons]) {
      const at = timeline.findIndex((card) => Date.parse(card.at) > Date.parse(row.at));
      timeline.splice(at < 0 ? timeline.length : at, 0, row);
    }
    return timeline;
  }
  function fallbackGallery(d) {
    if (!d.gallery) return d.cards;
    const isMockup = (c) => (c.kind === 'artifact' || c.kind === 'diagram') && c.format === 'mockup';
    const anchor = d.gallery.members[d.gallery.anchor];
    const row = { id: 'gallery', kind: 'gallery', at: anchor?.gallery_at || anchor?.at };
    const out = []; let placed = false;
    for (const c of d.cards) { if (!isMockup(c)) out.push(c); else if (!placed) { out.push(row); placed = true; } }
    if (!placed) out.push(row);
    return out;
  }
  function sinceImport(time) {
    if (!thread().imported) return true;
    const when = Date.parse(time); const cutoff = Date.parse(thread().imported.at);
    return !Number.isFinite(when) || !Number.isFinite(cutoff) || when >= cutoff;
  }
  // Every card shows in the conversation at its time, pinned or not. While the pins are open, a
  // pinned card's copy here drops its element ids, so links and lookups land on the pinned copy.
  function pinnedIds() { return new Set(data.pinned.map((c) => c.id)); }
  // Ids stay unique: a chat copy holds them only while its card is not drawn in the pins (pins
  // folded, or the card unpinned before the chat redrew). Runs after every render, because the
  // pins and the chat redraw separately (the chat waits while text in it is selected).
  function placeIds() {
    for (const node of chatEl.querySelectorAll('[data-chat-id]')) {
      const inPins = pinnedEl.querySelector('#' + CSS.escape(node.dataset.chatId));
      if (inPins && node.id) node.removeAttribute('id');
      else if (!inPins && !node.id) node.id = node.dataset.chatId;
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
  const CARD_KINDS = new Set(['offer', 'idea', 'deferred', 'question', 'reach', 'approval', 'progress', 'needs', 'merged', 'done', 'round', 'next_round', 'package_done', 'check', 'post_verify', 'artifact', 'diagram', 'image', 'file', 'stub', 'sudo', 'command', 'lesson', 'permit', 'private_secret']);
  // Everything outside the card itself that its drawing reads; a change redraws just that card.
  function cardHasTerminal(card) {
    return Boolean(card.session && thread().sessions.some(s => s.name === card.session && s.transport !== 'native'));
  }
  function cardSig(card, pinned) {
    const t = thread();
    const latestDone = card.kind === 'check' ? [...data.cards].reverse().find((c) => c.kind === 'done' && !c.retracted_at) : null;
    return JSON.stringify([card, pinned.has(card.id), t.archived, isArtifact(card) || card.kind === 'image' ? null : frozen(), slug(), planRoot(t), card.prs && [[...mergedRepos(card)], t.pr_states], ['lesson', 'reach'].includes(card.kind) && groupNamesRead, t.branch, t.kept_files, t.archive_available_files, t.archive_retained_worktree, t.imported && t.imported.at,
      cardErrors[card.id], declining[card.id], commandAsk[card.id], commandSending[card.id], privateSecretSending[card.id], privateSecretCopied[card.id], mergedArchiveAsk[card.id], card.kind === 'merged' ? [archiveBusy(), t.archive_warnings, nextAsk[card.id], t.round_start, t.next_round, savedLists().map((list) => [list, cardErrors[list.id], pressing[list.id]])] : null,
      card.kind === 'next_round' ? t.next_round : card.kind === 'deferred' && card.saved ? [t.round_start, t.next_round] : null, pressing[card.id], card.kind === 'idea' ? ideaOpen : card.kind === 'deferred' ? deferredOpen : null,
      card.kind === 'needs' && [cardHasTerminal(card), archiveBusy()],
      card.kind === 'progress' ? [Boolean(chatProgressOpen[card.id]), Boolean(chatGapProgressOpen[card.id]), chatGapDetails[card.id]] : null,
      card.kind === 'private_secret' ? privateEntryCardSig(card) : null,
      card.kind === 'check' ? [(card.steps || []).map((x, i) => copied[card.id + ':' + i]), latestDone && latestDone.head] : null]);
  }
  // Brings the chat to `entries` ({key, sig, make}) without redrawing what did not change. An
  // entry with the same key and signature keeps its node; one holding an iframe is never moved
  // or removed (that reloads it); the rest go after whatever comes before them. Returns whether
  // anything was added, replaced or removed.
  function reconcile(entries) {
    const want = new Map(entries.map((e) => [e.key, e]));
    let changed = false;
    const kept = new Map();
    const outputScroll = new Map();
    const actionFocus = new Set();
    const cardFocus = new Map();
    const setupInputFocus = new Map();
    for (const node of [...chatEl.children]) {
      const e = want.get(node.dataset.key);
      if (e && node._sig === e.sig && !kept.has(e.key)) kept.set(e.key, node);
      else if (e && e.comparison && node._updateComparison && !kept.has(e.key)) { node._updateComparison(e.comparison); node._sig = e.sig; kept.set(e.key, node); changed = true; }
      else {
        const focused = node.dataset.kind === 'command' && node.querySelector('.actions button');
        if (e && focused && focused.contains(document.activeElement)) actionFocus.add(e.key);
        if (e && node.dataset.kind === 'merged' && document.activeElement && node.contains(document.activeElement) && document.activeElement.dataset.cardFocus) cardFocus.set(e.key, document.activeElement.dataset.cardFocus);
        const setupInput = e && node.querySelector('.setup-panel .url-input');
        if (setupInput && setupInput === document.activeElement) {
          setupInputFocus.set(e.key, [setupInput.selectionStart, setupInput.selectionEnd]);
        }
        const output = node.dataset.kind === 'command' && node.querySelector('.sudo-output');
        if (e && output) outputScroll.set(e.key, { bottom: output.scrollHeight - output.scrollTop - output.clientHeight <= 8, top: output.scrollTop });
        node.remove(); changed = true;
      }
    }
    let prev = null;
    for (const e of entries) {
      let node = kept.get(e.key);
      if (!node) {
        node = e.make(); node.dataset.key = e.key; node._sig = e.sig; changed = true;
        chatEl.insertBefore(node, prev ? prev.nextSibling : chatEl.firstChild);
        const saved = outputScroll.get(e.key);
        const output = saved && node.dataset.kind === 'command' && node.querySelector('.sudo-output');
        if (output) output.scrollTop = saved.bottom ? output.scrollHeight : saved.top;
        const btn = actionFocus.has(e.key) && node.querySelector('.actions button');
        if (btn && !btn.disabled) btn.focus();
        if (cardFocus.has(e.key)) { const next = node.querySelector('[data-card-focus="' + cardFocus.get(e.key) + '"]'); if (next && !next.disabled) next.focus(); }
        const savedSel = setupInputFocus.get(e.key);
        const newSetupInput = node.querySelector('.setup-panel .url-input');
        if (newSetupInput && !newSetupInput.disabled && (savedSel || newSetupInput.dataset.autofocus === '1')) {
          newSetupInput.focus();
          if (savedSel && typeof savedSel[0] === 'number' && typeof savedSel[1] === 'number') {
            try { newSetupInput.setSelectionRange(savedSel[0], savedSel[1]); } catch (err) { /* ignore */ }
          }
        }
      } else if (node !== (prev ? prev.nextSibling : chatEl.firstChild) && !node.querySelector('iframe')) {
        chatEl.insertBefore(node, prev ? prev.nextSibling : chatEl.firstChild);
      }
      prev = node;
    }
    return changed;
  }

  function agentName(by) {
    return by === 'project-lead' ? 'project lead' : by === 'assistant' ? 'assistant' : null;
  }

  function pendingText(text, literal = false) {
    const by = literal ? null : text.startsWith('[wc:project-lead] ') ? 'project-lead' : text.startsWith('[wc:assistant] ') ? 'assistant' : null;
    const prefix = by === 'project-lead' ? '[wc:project-lead] ' : by === 'assistant' ? '[wc:assistant] ' : '';
    const plain = by ? text.slice(prefix.length) : text;
    const match = by && /^\[card [^\]]+\] (.*)$/s.exec(plain);
    if (!match) return { text: plain, by, card: false };
    const action = /^(?:sudo ran:|ran: exit)/.test(match[1]) ? match[1].split('\n', 1)[0] : match[1]
      .replace(/^picked:\s*/i, 'Picked ').replace(/^removed:\s*/i, 'Removed ').replace(/^talk about:\s*/i, 'Talk about: ');
    if (!action) return { text: plain, by, card: false };
    const label = by === 'project-lead' ? 'Your project lead: ' : 'Your assistant: ';
    return { text: label + action, by, card: true };
  }

  function humanMatchesText(item, target) {
    if (!item || item.type !== 'human' || item.card) return false;
    if (typeof item.original_text === 'string') return item.original_text === target;
    if (item.text === target) return true;
    return Boolean(thread().project_lead && target !== target.trim() && item.text === target.trim());
  }

  function findWaitingIndex(p, left) {
    let at = left.findIndex((q) => p.id && q.id && q.id === p.id);
    if (at < 0) at = left.findIndex((q) => (!p.id || !q.id) && p.at && q.at && q.at === p.at);
    if (at < 0) at = left.findIndex((q) => (!p.id || !q.id) && (!p.at || !q.at) && (
      typeof q.original_text === 'string'
        ? q.original_text === p.text
        : (q.text === p.text || (p.receiptText != null && q.text === p.receiptText) || (thread().project_lead && p.text !== p.text.trim() && q.text === p.text.trim()))
    ));
    return at;
  }

  const matchedLegacyRows = new Set();
  function reconcilePending(items = data.items.filter((i) => sinceImport(i.at))) {
    if (!pending.length) return;
    const delivered = new Set(data.delivered || []), deliveredAt = new Set(data.delivered_at || []);
    for (const item of items) if (item.type === 'human' && item.queue_id) delivered.add(item.queue_id);
    if (data._rows) {
      const queued = waitingEntries();
      pending = pending.filter((p) => {
        if (p.sending) return true;
        if (p.id) return !delivered.has(p.id);
        if (deliveredAt.has(p.at)) return false;
        const submitted = Date.parse(p.at);
        if (!Number.isFinite(submitted) || findWaitingIndex(p, queued) !== -1) return true;
        // Legacy queue items may have only a submission timestamp. Require an
        // unclaimed occurrence at or after that time, never an earlier equal bubble.
        const text = pendingText(p.text, Boolean(thread().project_lead)).text;
        const match = data._rows.find(({ key, item }) => humanMatchesText(item, text) &&
          Date.parse(item.at) >= submitted && !matchedLegacyRows.has(key));
        if (!match) return true;
        matchedLegacyRows.add(match.key);
        return false;
      });
      // Older delivery results without queue IDs use their recorded submission
      // time. Only messages without either identifier need the text fallback.
      if (pending.every((p) => p.id || p.at)) return;
    }
    // A pending bubble goes once the transcript has more of its words than just before it was
    // sent, so an earlier message with the same words never stands in for it. In-flight
    // send-now requests and messages still in the server queue cannot claim a transcript
    // occurrence; when one eligible entry claims an occurrence, every remaining entry with the
    // same words counts that occurrence as already seen.
    const countMatches = (key) => items.filter((i) => humanMatchesText(i, key)).length;
    const left = waitingEntries().filter((q) => q.source === 'user');
    const inWaiting = new Set();
    for (const p of pending) {
      if (p.sent) continue;
      const at = findWaitingIndex(p, left);
      if (at >= 0) { left.splice(at, 1); inWaiting.add(p); }
    }
    const claimed = new Set();
    for (const p of pending) {
      if (data._rows && (p.id || p.at)) continue;
      if (p.sending || (!p.sent && inWaiting.has(p))) continue;
      if (p.id && delivered.has(p.id)) { claimed.add(p); continue; }
      if (p.at && deliveredAt.has(p.at)) { claimed.add(p); continue; }
      const key = pendingText(p.text, Boolean(thread().project_lead)).text;
      if (countMatches(key) <= (p.seen || 0)) continue;
      const claimPos = (p.seen || 0) + 1;
      claimed.add(p);
      for (const other of pending) {
        if (other !== p && !claimed.has(other) && pendingText(other.text, Boolean(thread().project_lead)).text === key && claimPos > (other.seen || 0)) {
          other.seen = (other.seen || 0) + 1;
        }
      }
    }
    pending = pending.filter((p) => {
      if (claimed.has(p)) return false;
      if (!p.sending && inWaiting.has(p)) {
        const key = pendingText(p.text, Boolean(thread().project_lead)).text;
        p.seen = Math.max(p.seen || 0, countMatches(key));
      }
      return true;
    });
  }

  const humanDetails = new WeakMap();
  const itemSigs = new WeakMap();
  function humanParts(item) {
    let parts = humanDetails.get(item);
    if (!parts) {
      parts = item.card ? { text: '', files: [] }
        : (Array.isArray(item.attachments) || thread().project_lead || item.by === 'project-lead')
          ? { text: typeof item.original_text === 'string' ? item.original_text : (item.text || ''), files: Array.isArray(item.attachments) ? item.attachments : [] }
          : splitAttached(item.text);
      parts.exposed = Boolean(parts.text && hasCredential(parts.text));
      humanDetails.set(item, parts);
    }
    return parts;
  }
  function itemSig(item) {
    let sig = itemSigs.get(item);
    if (sig === undefined) { sig = JSON.stringify(item); itemSigs.set(item, sig); }
    return sig;
  }
  let chatRenderSeq = 0;
  let voiceDrawnKeys = null;
  let voiceHighWater = -Infinity;
  function renderChat() {
    chatRenderSeq += 1;
    const items = data.items.filter((i) => !comparisonOf(i) && sinceImport(i.at));
    if (thread().project_lead) schedules.noteRunLines(items.filter(window.WCNotices.isScheduled).map((i) => i.id + (i.settled ? ':settled' : '')));
    // An import that moves the cutoff makes every bubble sent before it moot (Advance needs an
    // empty queue), so this tab's pending bubbles are dropped then, transcript or not; after
    // that, only messages since the import can match one. The same move redraws the chat whole.
    const cutoffNow = thread().imported ? thread().imported.at : null;
    const cutoffKey = JSON.stringify([cutoffNow, Boolean(thread().handed_off)]);
    if (seenCutoff !== undefined && seenCutoff !== cutoffNow) { pending = []; matchedLegacyRows.clear(); }
    if (seenCutoffKey !== undefined && seenCutoffKey !== cutoffKey) chatEl.textContent = '';
    seenCutoff = cutoffNow; seenCutoffKey = cutoffKey;
    reconcilePending(items);
    const cards = (data._timelineCards || fallbackTimeline(data)).filter((c) => c.kind === 'gallery' || sinceImport(c.created_at || c.at)); // the gallery holds every version, also ones from before an import
    const pinned = pinnedIds();
    const entries = [];
    const voiceCandidates = new Map();
    const used = new Map();
    const uniq = (base) => { const n = (used.get(base) || 0) + 1; used.set(base, n); return base + '#' + n; };
    const rowKey = new Map((data._rows || []).filter((r) => r.item).map((r) => [r.item, r.key]));
    const rowOrder = new Map((data._rows || []).map((r, i) => [comparisonOf(r) ? r.key : r.item || (r.gallery ? 'gallery' : r.mockup_reply ? r.key : r.card_id), i]));
    const itemKey = (item) => rowKey.get(item) || item._rowKey || item.type + ':' + (item.id || '') + item.at + ':' + String(item.text || item.title || '').slice(0, 60);
    const leadName = () => thread().assistant ? 'Assistant' : thread().project_lead ? thread().title : thread().lead_name || 'Lead';
    // Who wrote the next message: the lead's first letter in a circle, then its name.
    // A sibling, not inside the bubble: asides measure offsets in the bubble's text.
    const leadBy = (forKey) => entries.push({ key: 'by:' + forKey, sig: leadName(), make: () => {
      const name = leadName();
      const row = el('div', 'lead-by');
      row.append(el('span', 'lead-avatar', thread().project_lead ? 'L' : Array.from(name)[0].toUpperCase()), el('span', 'lead-by-name', name));
      return row;
    } });
    let lastAssistant = false;
    const add = (key, sig, make) => { entries.push({ key, sig, make }); lastAssistant = false; };
    let next = 0;
    const inlineReplacements = new Set();
    const cardsBefore = (when) => {
      while (next < cards.length) {
        const cardAt = data._rows ? rowOrder.get(cards[next].id) : Date.parse(cards[next].at);
        if (when !== undefined && !(cardAt < when)) break;
        const card = cards[next++];
        if (card.kind === 'gallery') {
          if (!lastAssistant) leadBy('gallery:' + data.gallery.anchor);
          add('gallery', gallerySignature(), () => renderGallery());
          continue;
        }
        if (card.kind === 'comparison') {
          if (!card.comparison.entries.length) continue;
          const visibility = card.comparison.entries.map((entry) => entry.built?.card && sentAvailable(entry.built.card));
          entries.push({ key: card.id, sig: JSON.stringify([card.comparison, visibility]), comparison: card.comparison, make: () => renderComparison(card.comparison, card.id) });
          lastAssistant = false;
          continue;
        }
        if (card.kind === 'mockup_reply') {
          add(card.id, JSON.stringify([card.reply, (card.reply.members || []).map((id) => memberOf(id) || id), data.gallery?.versions.find((v) => v.id === card.reply.version_id)]), () => renderMockupReply(card.reply, card.id));
          continue;
        }
        if (!CARD_KINDS.has(card.kind) || inlineReplacements.has(card.id)) continue;
        // A pinned card's chat copy keeps its ids aside; placeIds() decides which copy holds them.
        const make = () => {
          const n = renderCard(card);
          if (pinned.has(card.id)) for (const node of [n, ...n.querySelectorAll('[id]')]) { node.dataset.chatId = node.id; node.removeAttribute('id'); }
          return n;
        };
        if (!lastAssistant && card.kind !== 'round') leadBy('card:' + card.id);
        add('card:' + card.id, cardSig(card, pinned), make);
        voiceCandidates.set('card:' + card.id, { card });
      }
    };
    const exposedHumans = [];
    for (let idx = 0; !data._rows && idx < items.length; idx++) {
      const it = items[idx];
      if (it.type !== 'human' || it.card) continue;
      if (humanParts(it).exposed) {
        exposedHumans.push({ idx, at: Date.parse(it.at) });
      }
    }
    const replacementByHumanIdx = new Map();
    for (const c of (data._rows ? data.cards : cards)) {
      if (c.kind !== 'private_secret' || c.retracted_at) continue;
      const cd = (c.data && typeof c.data === 'object') ? c.data : c;
      const cState = cd.state || c.state || 'unavailable';
      if (cd.replaces_exposed_key !== true || cState !== 'waiting' || !cd.code) continue;
      const target = data.replacement_targets && data.replacement_targets[c.id];
      if (data._rows) { const idx = items.findIndex((it) => rowKey.get(it) === target); if (idx >= 0) replacementByHumanIdx.set(idx, c); continue; }
      const cardAt = Date.parse(c.at);
      let match = null;
      for (const h of exposedHumans) {
        if (Number.isFinite(cardAt) && Number.isFinite(h.at) && h.at > cardAt) continue;
        match = h;
      }
      if (match) replacementByHumanIdx.set(match.idx, c);
    }
    for (const [index, card] of replacementByHumanIdx) {
      if (!dismissedExposedWarnings[itemKey(items[index])]) inlineReplacements.add(card.id);
    }
    for (let itemIdx = 0; itemIdx < items.length; itemIdx++) {
      const it = items[itemIdx];
      cardsBefore(data._rows ? rowOrder.get(it) : Date.parse(it.at));
      const base = itemKey(it);
      if (it.type === 'human') {
        const parts = humanParts(it);
        if (it.card || parts.text) add(uniq(base), itemSig(it), () => {
          const bubble = el('div', 'bubble human' + (it.card ? ' card' : ''), it.card ? it.text : parts.text);
          const agent = agentName(it.by);
          if (agent) bubble.prepend(el('span', 'by-assistant', 'From your ' + agent));
          return bubble;
        });
        if (parts.exposed && !dismissedExposedWarnings[base]) {
          const repCard = replacementByHumanIdx.get(itemIdx) || null;
          const repData = repCard ? ((repCard.data && typeof repCard.data === 'object') ? repCard.data : repCard) : null;
          const repSig = repCard ? [
            repCard.id,
            repData.state || repCard.state,
            repData.code || '',
            repData.tool_label || repData.tool_id || '',
            repData.origin || repData.host || '',
            repData.operation_label || repData.operation_id || '',
            repData.expires_at || '',
            Boolean(privateSecretCopied[repCard.id]),
            privateEntryCardSig(repCard),
            cardErrors[repCard.id] || '',
            thread().archived,
            frozen(),
          ] : null;
          add(uniq(base + ':cred-warn'), JSON.stringify([base, Boolean(dismissedExposedWarnings[base]), repSig]), () => {
            const w = el('section', 'warning-card');
            w.setAttribute('aria-label', repCard ? 'Post-exposure warning and replacement' : 'Secret detected in chat');
            w.appendChild(el('div', 'eyebrow warn', 'Secret detected in chat'));
            w.appendChild(el('h3', '', 'Rotate that key and replace privately'));
            let pePanel = null;
            if (repCard && repData) {
              w.id = 'card-' + repCard.id;
              const actor = thread().assistant ? 'The assistant' : thread().project_lead ? 'The project lead' : (thread().lead_name || 'The lead');
              w.appendChild(el('p', '', actor + ' left the key out of its reply, though chat history still holds what was sent — rotate it if you can.'));
              const pill = el('div', 'dest-pill');
              const destText = [
                repData.tool_label || repData.tool_id || 'Approved tool',
                repData.origin || repData.host || '',
                repData.operation_label || repData.operation_id || '',
              ].filter(Boolean).join(' · ');
              pill.appendChild(el('span', '', destText));
              pill.appendChild(el('span', 'code-tag', repData.code));
              w.appendChild(pill);
              pePanel = buildPrivateEntryPanel(repCard, 'pe-warn');
              if (pePanel.box) w.appendChild(pePanel.box);
              if (pePanel.savedOrigin) {
                w.appendChild(el('div', 'directions', 'Opens your private-entry page in a new tab. Sign in there and enter this code (' + formatPrivateExpiry(repData.expires_at).toLowerCase() + ').'));
              } else if (isEligiblePrivateRequest(repCard)) {
                w.appendChild(el('div', 'directions', 'Copy this code (' + formatPrivateExpiry(repData.expires_at).toLowerCase() + ') and enter it on your private-entry page.'));
              } else {
                w.appendChild(el('div', 'directions', 'Copy this code (' + formatPrivateExpiry(repData.expires_at).toLowerCase() + ') and enter it via your trusted private-entry bookmark.'));
              }
            } else {
              w.appendChild(el('p', '', 'Chat history still holds what was sent — rotate that key if you can, and use a private secret request instead of pasting keys in chat.'));
            }
            const actions = el('div', 'warning-actions');
            if (repCard && repData) {
              const copyLabel = privateSecretCopied[repCard.id] ? 'Copied' : 'Copy request code';
              const copyClosed = thread().archived || frozen();
              const openTarget = { cardId: repCard.id, machine: repData.machine, code: repData.code, raw: pePanel.savedRaw, origin: pePanel.savedOrigin };
              if (pePanel && pePanel.savedOrigin && !pePanel.formOpen) {
                const openBtn = button('Open private entry', 'primary', () => openPrivateEntry(openTarget), copyClosed);
                openBtn.dataset.privateEntryControl = 'open';
                actions.appendChild(openBtn);
                actions.appendChild(button(copyLabel, '', () => copyPrivateSecretCode(live(repCard), repData.code), copyClosed));
              } else {
                actions.appendChild(button(copyLabel, 'primary', () => copyPrivateSecretCode(live(repCard), repData.code), copyClosed));
                if (pePanel && pePanel.eligible && !pePanel.formOpen) {
                  const setupTarget = { cardId: repCard.id, machine: repData.machine, code: repData.code };
                  const setupBtn = button('Set up private entry', '', () => openPrivateSecretForm(setupTarget, 'setup'), copyClosed);
                  setupBtn.dataset.privateEntryControl = 'setup';
                  actions.appendChild(setupBtn);
                }
              }
              if (pePanel && pePanel.eligible) w.dataset.privateEntryCard = repCard.id;
            }
            actions.appendChild(button('Dismiss', '', () => {
              dismissedExposedWarnings[base] = true;
              if (compactView) installView(compactView);
              sigs.chat = null;
              render();
            }));
            w.appendChild(actions);
            if (repCard && cardErrors[repCard.id]) w.appendChild(el('div', 'card-error', cardErrors[repCard.id]));
            return w;
          });
        }
        if (parts.files.length) add(uniq(base + ':files'), JSON.stringify([parts.files, thread().archived, thread().kept_files, thread().archive_available_files]), () => attachedRow(parts.files));
      } else if (it.type === 'assistant') {
        const key = uniq(base);
        leadBy(key);
        add(key, itemSig(it), () => {
          const lead = el('div', 'bubble assistant md');
          if (it.id) lead.dataset.messageId = it.id;
          window.WCMarkdown.render(it.text, lead, id);
          return lead;
        });
        voiceCandidates.set(key, { item: it });
        lastAssistant = true;
      } else if (it.type === 'tool') {
        add(uniq(base), itemSig(it), () => {
          const d = el('details', 'tool'); d.appendChild(el('summary', '', it.text));
          d.appendChild(el('pre', 'tool-detail', it.detail || 'No details recorded.'));
          return d;
        });
      } else if (it.type === 'peer') {
        add(uniq(base), itemSig(it), () => {
          const c = el('div', 'ctx');
          const line = el('span', 'peer-line');
          const link = el('a', '', it.title || 'another thread');
          link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(it.thread);
          line.append(it.limit ? 'Message limit reached with ' : 'Talked with ', link);
          if (!it.limit) line.append(' · ' + it.count + (it.count === 1 ? ' message' : ' messages'));
          c.appendChild(line);
          return c;
        });
      } else if (thread().assistant && window.WCNotices.isSourceNotice(it)) {
        add(uniq(base), itemSig(it), () => window.WCNotices.row(it, 'ctx'));
      } else if (thread().project_lead && window.WCNotices.isScheduled(it)) {
        add(uniq(base), itemSig(it) + ':' + schedules.has(it.schedule_id), () => window.WCNotices.scheduledRow(it, 'ctx', schedules));
      } else if (thread().project_lead && window.WCNotices.isFinished(it)) {
        add(uniq(base), itemSig(it), () => window.WCNotices.finishedRow(it, 'ctx'));
      } else if (thread().project_lead && it.type === 'notice') {
        add(uniq(base), itemSig(it), () => {
          const c = el('div', 'ctx');
          c.appendChild(el('span', '', it.text || ''));
          return c;
        });
      } else if (it.type === 'context') {
        add(uniq(base), JSON.stringify([it, thread().title, thread().context]), () => {
          const c = el('div', 'ctx');
          if (it.context === 'stub') {
            const d = el('details'); d.appendChild(el('summary', '', it.text));
            d.appendChild(el('div', '', (thread().title ? thread().title + ': ' : '') + (thread().context || '')));
            c.appendChild(d);
          } else c.appendChild(el('span', '', it.text));
          return c;
        });
      }
    }
    cardsBefore();
    for (const e of buildPendingEntries(uniq)) add(e.key, e.sig, e.make);
    const changed = reconcile(entries);
    processVoiceEntries(entries, voiceCandidates, items, cards, itemKey);
    if (window.WCVoice) window.WCVoice.refresh();
    return changed;
  }

  function processVoiceEntries(entries, candidates, items, cards, itemKey) {
    if (!window.WCVoice) return;
    const times = timelineEntryTimes(items, cards, itemKey);
    if (!voiceDrawnKeys) {
      voiceDrawnKeys = new Set(entries.map((entry) => entry.key));
      voiceHighWater = newestEntryTime(entries, times);
      return;
    }
    for (const entry of entries) {
      if (voiceDrawnKeys.has(entry.key)) continue;
      const time = timeForEntry(entry.key, times);
      voiceDrawnKeys.add(entry.key);
      if (!Number.isFinite(time)) continue;
      if (time >= voiceHighWater) speakVoiceCandidate(candidates.get(entry.key), entry);
      if (time > voiceHighWater) voiceHighWater = time;
    }
  }

  function timelineEntryTimes(items, cards, itemKey) {
    const times = new Map();
    for (const item of items) {
      const base = itemKey(item);
      times.set(base, Date.parse(item.at));
    }
    for (const card of cards) {
      times.set('card:' + card.id, Date.parse(card.created_at || card.at));
    }
    return times;
  }

  function newestEntryTime(entries, times) {
    let newest = -Infinity;
    for (const entry of entries) {
      const time = timeForEntry(entry.key, times);
      if (Number.isFinite(time)) newest = Math.max(newest, time);
    }
    return newest;
  }

  function timeForEntry(key, times) {
    if (times.has(key)) return times.get(key);
    for (const [base, time] of times) {
      if (key.startsWith(base + '#')) return time;
    }
    return NaN;
  }

  function speakVoiceCandidate(candidate, entry) {
    if (!candidate) return;
    if (candidate.item) {
      window.WCVoice.speakReply(candidate.item.text || '', voiceAnchor(entry.key, candidate));
      return;
    }
    const card = candidate.card;
    const anchor = voiceAnchor(entry.key, candidate);
    window.WCVoice.speakCard(card, anchor);
  }

  function voiceAnchor(key, candidate) {
    if (candidate.card) {
      return chatEl.querySelector('[data-card="' + CSS.escape(candidate.card.id) + '"]');
    }
    if (candidate.item.id) {
      const byId = chatEl.querySelector('[data-message-id="' +
        CSS.escape(candidate.item.id) + '"]');
      if (byId) return byId;
    }
    return chatEl.querySelector('[data-key="' + CSS.escape(key) + '"]');
  }

  // Build pending/queued bubble entries for both full renderChat() and targeted 304 refreshes.
  function buildPendingEntries(uniq) {
    if (!uniq) {
      const used = new Map();
      uniq = (base) => { const n = (used.get(base) || 0) + 1; used.set(base, n); return base + '#' + n; };
    }
    const entries = [];
    // Pair each pending bubble with the user's message still in the lead's queue, so it can be
    // sent now. One queued before this page loaded has no pending bubble and gets its own.
    const lead = leadSession();
    const waiting = waitingEntries(true);
    // Pending ones already delivered (not queued) come first; the queue then shows in its own
    // order, whichever tab each message was sent from. Card queue entries derive directly from
    // the server queue and never enter the local user-send reconciliation path.
    const left = waiting.filter((q) => q.source === 'user');
    const delivered = pending.filter((p) => {
      if (p.sent) return true;
      const at = findWaitingIndex(p, left);
      if (at < 0) return true;
      left.splice(at, 1);
      return false;
    });
    const shown = [...delivered.map((p) => ({ text: p.text, queued: null, sent: p.sent, attachments: p.attachments })), ...waiting.map((q) => ({ text: typeof q.original_text === 'string' ? q.original_text : q.text, queued: q }))];
    entries.push(...archivedQueueEntries(uniq));
    const followUpdate = followUpdateOf();
    const retired = thread().project_lead_retired === true;
    const canSendNow = !retired && !thread().restart_pending && !thread().restart_send_now_blocked && !followUpdate?.blocks_send_now && lead && lead.live && lead.ready && !lead.native_limit && !lead.native_turn?.stopping && !lead.permission_open && !lead.needs_open
      && !['typing_paused', 'typing_draft'].includes(lead.delivery?.state)
      && !(lead.limited_until && Date.parse(lead.limited_until) > Date.now()) && !thread().archived;
    for (const p of shown) {
      const structuredBy = p.queued && typeof p.queued.by === 'string' && p.queued.by ? p.queued.by : null;
      const shownText = structuredBy || Array.isArray(p.queued?.attachments) || Array.isArray(p.attachments) ? { text: p.text, by: structuredBy, card: false } : pendingText(p.text, Boolean(thread().project_lead && (!p.queued || p.queued.source === 'user')));
      const parts = Array.isArray(p.queued?.attachments) || Array.isArray(p.attachments) || thread().project_lead || shownText.by === 'project-lead'
        ? { text: shownText.text, files: p.queued?.attachments || p.attachments || [] } : splitAttached(shownText.text);
      const pkey = uniq('pending:' + (structuredBy ? structuredBy + ':' : '') + p.text);
      const at = p.queued && p.queued.at;
      const key = p.queued && (p.queued.id || at);
      const isCardQueue = Boolean(p.queued && p.queued.source === 'card');
      const transferred = Boolean(p.queued?.terminal_transferred);
      const sending = !transferred && p.queued?.native_sending;
      const canTakeBack = Boolean(p.queued && !retired && !transferred && !isCardQueue && !thread().archived && !structuredBy && p.queued.source === 'user' && (thread().project_lead || Array.isArray(p.queued.attachments) || !/^\[wc:(?:assistant|project-lead)\](?:\s|$)/.test(String(p.queued.text || ''))));
      entries.push({ key: pkey, sig: JSON.stringify([p.sent, Boolean(p.queued), p.queued && p.queued.source, structuredBy, retired, transferred, sending, at, canSendNow, at && sendingNow[at], Boolean(key && takingBack[key]), Boolean(p.queued && p.queued.submit_id), Boolean(p.queued && p.queued.fromLiveLead), canTakeBack]), make: () => {
        const b = el('div', 'bubble human pending' + (shownText.card ? ' card' : ''), parts.text);
        const agent = agentName(shownText.by);
        if (agent) b.prepend(el('span', 'by-assistant', 'From your ' + agent));
        if (retired && !p.sent) b.appendChild(el('span', 'tag', 'Delivery unknown'));
        else if (!transferred) b.appendChild(el('span', 'tag', sending ? 'sending' : p.sent ? 'sent' : 'queued'));
        const actions = el('div', 'bubble-actions');
        const busy = Boolean(sendingNow[at] || takingBack[key]);
        if (p.queued && !sending && !transferred && !isCardQueue && p.queued.fromLiveLead && canSendNow) actions.appendChild(button(sendingNow[at] ? 'Sending…' : 'Send now', 'send-now', () => sendNow(at), busy));
        if (canTakeBack && !p.queued.submit_id) actions.appendChild(button(takingBack[key] ? 'Taking back…' : 'Take back', 'take-back', () => takeBack(p.queued), busy));
        if (actions.childNodes.length) b.appendChild(actions);
        if (!retired && !sending && (transferred || (canTakeBack && p.queued.submit_id))) b.appendChild(el('span', 'tag', 'may already be sent'));
        return b;
      } });
      if (parts.files.length) entries.push({ key: pkey + ':files', sig: JSON.stringify([parts.files, thread().archived, thread().kept_files, thread().archive_available_files]), make: () => attachedRow(parts.files, true) });
    }
    return entries;
  }

  // Messages that were still waiting when the thread was archived: read-only, with no way to send or take back.
  // "unsent" never left the queue; "uncertain" may already have reached the lead.
  function archivedQueueEntries(uniq) {
    const t = thread();
    const retired = t.project_lead_retired === true;
    const stored = retired ? t.retired_cancelled : t.archived ? t.archived_queue : null;
    const items = Array.isArray(stored) ? stored : [];
    const kept = [t.kept_files, t.archive_available_files];
    const out = [];
    for (const item of items) {
      if (!item || typeof item.text !== 'string') continue;
      const structured = Array.isArray(item.attachments);
      const shownText = structured ? { text: item.text, by: item.by } : pendingText(item.text);
      const parts = structured ? { text: item.text, files: item.attachments } : splitAttached(shownText.text);
      const files = [...parts.files];
      for (const f of Array.isArray(item.files) ? item.files : []) {
        const ref = typeof f === 'string' ? f : f && (f.file || f.path || f.name);
        if (typeof ref === 'string' && ref && !files.includes(ref)) files.push(ref);
      }
      const uncertain = item.state === 'uncertain';
      const pkey = uniq('pending:archived:' + (item.at || '') + ':' + item.text);
      out.push({ key: pkey, sig: JSON.stringify([item, kept, retired]), make: () => {
        const b = el('div', 'bubble human pending archived-queue' + (shownText.card ? ' card' : ''), parts.text);
        const agent = agentName(shownText.by);
        if (agent) b.prepend(el('span', 'by-assistant', 'From your ' + agent));
        b.appendChild(el('span', 'tag', retired ? 'Cancelled when the project was removed' : uncertain ? 'may have been sent' : 'not sent'));
        b.dataset.archiveState = uncertain ? 'uncertain' : 'unsent';
        return b;
      } });
      if (files.length) out.push({ key: pkey + ':files', sig: JSON.stringify([files, kept]), make: () => attachedRow(files, true) });
    }
    return out;
  }

  function refreshPendingBubbles() {
    if (!data) return;
    const place = chatPlace();
    const nearBottom = place.near;
    const entries = buildPendingEntries();
    const want = new Map(entries.map((e) => [e.key, e]));
    const kept = new Map();
    let changed = false;
    let focusedKey = null;
    let focusedClass = null;
    for (const node of [...chatEl.children]) {
      const k = node.dataset.key || '';
      if (!k.startsWith('pending:')) continue;
      const e = want.get(k);
      if (e && node._sig === e.sig && !kept.has(k)) {
        kept.set(k, node);
      } else {
        if (e && node.contains(document.activeElement)) {
          focusedKey = k;
          focusedClass = document.activeElement.className;
        }
        node.remove();
        changed = true;
      }
    }
    let prev = null;
    for (const node of chatEl.children) {
      if (!(node.dataset.key || '').startsWith('pending:')) prev = node;
    }
    for (const e of entries) {
      let node = kept.get(e.key);
      if (!node) {
        node = e.make();
        node.dataset.key = e.key;
        node._sig = e.sig;
        changed = true;
        chatEl.insertBefore(node, prev ? prev.nextSibling : chatEl.firstChild);
        if (focusedKey === e.key && focusedClass) {
          const btn = [...node.querySelectorAll('button')].find((b) => b.className === focusedClass && !b.disabled);
          if (btn) btn.focus();
        }
      } else if (node !== (prev ? prev.nextSibling : chatEl.firstChild)) {
        chatEl.insertBefore(node, prev ? prev.nextSibling : chatEl.firstChild);
      }
      prev = node;
    }
    if (changed) {
      if (nearBottom) window.scrollTo(0, document.body.scrollHeight);
      else restorePlace(place);
      markVisibleNotices();
      syncJump();
    }
    syncQueuedNote();
  }

  const splitAttached = window.WCAttachmentBody.splitAttached;
  // Images as previews, anything else as a chip; each opens the upload. An archived thread's
  // uploads are gone, so nothing is fetched and each shows only its name.
  function attachedRow(paths, pending) {
    const row = el('div', 'sent-attachments' + (pending ? ' pending' : ''));
    for (const full of paths) {
      const file = typeof full === 'string' ? full.split('/').pop() : full.file;
      if (typeof file !== 'string') continue;
      const name = typeof full === 'object' && typeof full.name === 'string' ? full.name : file.replace(/^[0-9]+-/, '');
      const state = archiveFileState(file);
      const servable = SAFE_STORED.test(file) && Boolean(state);
      const url = T + '/files/' + encodeURIComponent(file);
      if (servable && /\.(png|jpe?g|gif|webp)$/i.test(file)) {
        const a = window.WCImagePopup.attach(el('a', 'sent-image'), { src: url, title: name, name }); a.href = url; a.title = state === 'available' ? name + ' \u00b7 ' + AVAILABLE_NOTE : name;
        a.dataset.fileState = state;
        const img = el('img'); img.src = url; img.alt = name; img.loading = 'lazy'; a.appendChild(img); row.appendChild(a);
      } else {
        const chip = el(servable ? 'a' : 'span', 'sent-file', name);
        chip.dataset.fileState = servable ? state : 'removed';
        if (servable) { chip.href = url; chip.target = '_blank'; chip.rel = 'noopener'; chip.setAttribute('download', name); if (state === 'available') chip.title = AVAILABLE_NOTE; }
        row.appendChild(chip);
      }
    }
    return row;
  }

  // How many times the transcript (since any import) already shows these words from the user.
  function humanCount(text) {
    const target = pendingText(text, Boolean(thread().project_lead)).text;
    return data.items.filter((i) => sinceImport(i.at) && humanMatchesText(i, target)).length;
  }

  // Hand one queued message to the lead mid-turn instead of waiting for the turn to end.
  async function sendNow(at) {
    const lead = leadSession();
    const item = ((lead && lead.queue) || []).find((q) => q.source === 'user' && q.at === at);
    const seen = item ? humanCount(item.text) : 0;   // counted before sending: the reply may lag the transcript
    let target = item && (
      pending.find((p) => !p.sent && !p.sending && item.id && p.id === item.id)
      || pending.find((p) => !p.sent && !p.sending && (!item.id || !p.id) && item.at && p.at === item.at)
      || pending.find((p) => !p.sent && !p.sending && (!item.id || !p.id) && (!item.at || !p.at) && p.text === item.text)
    );
    let created = false;
    if (item && !target) {
      target = { text: item.text, seen, id: item.id || null, at: item.at || null, sent: false };
      pending.push(target);
      created = true;
    }
    if (target) target.sending = true;
    sendingNow[at] = true; sigs.chat = null; render();
    try {
      const out = await post(T + '/send-now', { at });
      if (target) target.sending = false;
      // Not handed over: it stays first in the queue and goes when the turn ends.
      if (!out || !out.sent) {
        if (created) { const idx = pending.indexOf(target); if (idx >= 0) pending.splice(idx, 1); }
        showError('Could not send it now; it will go when the lead finishes its turn.');
        return;
      }
      showError('');
      // Keep its bubble, marked sent, until the transcript shows it. If a poll already
      // applied this message to the transcript while the POST was in flight, target is
      // reconciled out of pending here and must not be re-added.
      if (target) target.sent = true;
      reconcilePending();
    }
    catch (e) {
      if (target) target.sending = false;
      if (created) { const idx = pending.indexOf(target); if (idx >= 0) pending.splice(idx, 1); }
      showError('Could not send it now: ' + e.message);
    }
    finally {
      if (target) target.sending = false;
      delete sendingNow[at];
      const before = chatRenderSeq;
      await poll();
      if (chatRenderSeq === before) {
        reconcilePending();
        refreshPendingBubbles();
      }
    }
  }

  function showTakeBackNote(msg) {
    const note = $('take-back-note'); note.hidden = !msg;
    $('take-back-note-text').textContent = msg;
  }
  $('take-back-dismiss').addEventListener('click', () => showTakeBackNote(''));
  function removePending(q) {
    const index = pending.findIndex((p) => !p.sent && (q.id ? p.id === q.id : p.text === q.text));
    if (index >= 0) pending.splice(index, 1);
  }
  function restoreTakenBack(rawText, key) {
    if (key && restoredTakeBacks.has(key)) return;
    if (key) restoredTakeBacks.add(key);
    const { text, files } = special(thread()) ? { text: rawText, files: [] } : splitAttached(rawText);
    const baseDraft = msgEl.value;
    const nextDraft = !baseDraft.trim() ? text : text ? baseDraft.replace(/\s+$/, '') + '\n\n' + text : baseDraft;
    msgEl.value = nextDraft;
    sizeMsg();
    if (!syncComposerGuard()) writeDraft(nextDraft);
    if (!special(thread()) && files.length) {
      for (const path of files) {
        if (attachments.some((a) => a.uploaded && a.path === path)) continue;
        const file = path.split('/').pop();
        attachments.push({ uploaded: true, path, file, name: file.replace(/^[0-9]+-/, '') });
      }
      saveDraftFiles(); renderAttachments();
    }
    if (!msgEl.disabled) msgEl.focus();
  }
  async function takeBack(q) {
    const key = q.id || q.at;
    if (data && thread().project_lead && q.id && plStore) {
      showTakeBackNote('');
      takingBack[key] = true; sigs.chat = null; render();
      let errStatus = undefined, errMsg = '', dispositionNote = '', succeeded = false;
      try {
        const store = plStore;
        const pendingSnap = await store.pending(q.id);
        if (plStore !== store) return;
        applyPlSnapshot(pendingSnap);
        const out = await post(T + '/take-back', { id: q.id });
        if (plStore !== store) return;
        if (out && out.taken_back) {
          succeeded = true;
          const entries = (Array.isArray(out.attachments) ? out.attachments : []).map((a) => ({
            id: newEntryId(),
            ref: { ref: a.ref, file: a.file, name: a.name || a.file, path: a.path },
          }));
          const snap = await store.restore(q.id, out.text || '', entries);
          if (plStore !== store) return;
          applyPlSnapshot(snap);
          removePending(q);
          await acknowledgePlTakeBack(q.id);
          if (!msgEl.disabled) msgEl.focus();
        } else if (out && ['already_taken_back', 'delivered', 'missing'].includes(out.disposition)) {
          const snap = await store.abandon(q.id);
          applyPlSnapshot(snap);
          dispositionNote = out.disposition === 'delivered' ? 'That message was already sent to the lead.' : out.disposition === 'already_taken_back' ? 'That message was already taken back.' : 'No recoverable take-back was found.';
        }
      } catch (e) {
        errStatus = e.status; errMsg = e.message;
      } finally {
        delete takingBack[key]; sigs.chat = null;
        const refreshed = await poll(true);
        if (!succeeded && !plSnap?.restored?.[q.id]) {
          if (dispositionNote) {
            showTakeBackNote(dispositionNote);
          } else if (errStatus !== undefined && errStatus < 500) {
            showTakeBackNote('Could not take it back: ' + errMsg);
          } else if (!refreshed) {
            showTakeBackNote('Connection dropped while taking back — checking status…');
          } else if (plSnap?.pending?.includes(q.id)) {
            showTakeBackNote('Still checking whether that message was taken back…');
          }
        }
        render();
      }
      return;
    }
    showTakeBackNote(''); pendingRecoveries.delete(key);
    takingBack[key] = true; sigs.chat = null; render();
    let errStatus = undefined, errMsg = '', succeeded = false;
    try {
      const out = await post(T + '/take-back', { ...(q.id ? { id: q.id } : {}), at: q.at });
      if (out && out.taken_back) {
        succeeded = true; removePending(q); restoreTakenBack(out.text || q.text, key);
      } else pendingRecoveries.set(key, { id: q.id || null, at: q.at, text: q.text });
    } catch (e) {
      errStatus = e.status; errMsg = e.message;
      if (errStatus === undefined) pendingRecoveries.set(key, { id: q.id || null, at: q.at, text: q.text });
    } finally {
      delete takingBack[key]; sigs.chat = null;
      const refreshed = await poll(true);
      if (!succeeded && !restoredTakeBacks.has(key)) {
        if (errStatus === 404) {
          const matched = (data && data.taken_back || []).some((tb) => q.id ? tb.id === q.id : tb.at === q.at);
          showTakeBackNote(matched ? 'That message was already taken back.' : 'That message was already sent to the lead.');
        } else if (errStatus !== undefined) showTakeBackNote('Could not take it back: ' + errMsg);
        else if (!refreshed) showTakeBackNote('Connection dropped while taking back — checking status…');
        else if (pendingRecoveries.has(key)) showTakeBackNote('Still checking whether that message was taken back…');
      }
      render();
    }
  }

  // ---- cards ----
  // A sudo card's Decline and Talk about it. The card never becomes `answered` here: Decline
  // changes it only when the hub reports the helper's answer, and Talk about it leaves it open.
  async function sudoPress(card, action, value) {
    if (action === 'decline') declining[card.id] = true;
    delete cardErrors[card.id];
    sigs.chat = null; render();
    try {
      await post(T + '/cards/' + encodeURIComponent(card.id) + '/press',
        value === undefined ? { action } : { action, value });
      delete declining[card.id];
      await poll(true);
    } catch (e) {
      delete declining[card.id];
      cardErrors[card.id] = e.message;
    }
    sigs.chat = null; render();
  }
  // A private_secret card's Decline and Talk about it. State updates when the hub reports it.
  async function privateSecretPress(card, action) {
    if (privateSecretSending[card.id]) return;
    privateSecretSending[card.id] = action;
    if (action === 'decline') delete privateSecretForms[card.id];
    delete cardErrors[card.id];
    sigs.chat = null; render();
    try {
      await post(T + '/cards/' + encodeURIComponent(card.id) + '/press', { action });
      delete privateSecretSending[card.id];
      await poll(true);
    } catch (e) {
      delete privateSecretSending[card.id];
      cardErrors[card.id] = e.message;
    }
    prunePrivateSecretForms();
    sigs.chat = null; render();
  }
  async function copyPrivateSecretCode(card, code) {
    if (!code) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(code);
      }
      privateSecretCopied[card.id] = true;
      delete cardErrors[card.id];
      sigs.chat = null; render();
      setTimeout(() => {
        delete privateSecretCopied[card.id];
        sigs.chat = null; render();
      }, 2000);
    } catch (e) {
      cardErrors[card.id] = 'Could not copy code automatically.';
      sigs.chat = null; render();
    }
  }
  function formatPrivateExpiry(epochMs) {
    if (!Number.isFinite(Number(epochMs))) return 'Expires in 1h';
    const diffMs = Number(epochMs) - Date.now();
    if (diffMs <= 0) return 'Expired';
    const mins = Math.ceil(diffMs / 60000);
    if (mins >= 60) return 'Expires in ' + Math.round(mins / 60) + 'h';
    return 'Expires in ' + mins + 'm';
  }
  function privateSecretData(card) {
    return (card && card.data && typeof card.data === 'object') ? card.data : (card || {});
  }
  function currentPrivateSecretCard(cardId) {
    if (!data || !Array.isArray(data.cards) || !cardId) return null;
    const c = data.cards.find((x) => x.id === cardId);
    if (!c || c.kind !== 'private_secret') return null;
    if (!sinceImport(c.created_at || c.at)) return null;
    return c;
  }
  function isEligiblePrivateRequest(card) {
    if (!card || card.kind !== 'private_secret' || card.retracted_at) return false;
    if (!data || !data.thread || thread().archived || frozen()) return false;
    if (!sinceImport(card.created_at || card.at)) return false;
    const d = privateSecretData(card);
    const state = d.state || card.state || 'unavailable';
    if (state !== 'waiting') return false;
    if (privateSecretSending[card.id] === 'decline') return false;
    if (typeof d.code !== 'string' || !d.code) return false;
    if (typeof d.machine !== 'string' || !d.machine) return false;
    if (d.expires_at === null || d.expires_at === undefined || d.expires_at === '') return false;
    const exp = Number(d.expires_at);
    return Number.isFinite(exp) && exp > Date.now();
  }
  function readPrivateEntry(machine) {
    const pe = window.wcPrivateEntry;
    if (!pe || typeof machine !== 'string' || !machine) return { ok: true, raw: null, origin: null };
    return pe.readEntry(machine);
  }
  function privateEntryCardSig(card) {
    if (!card || card.kind !== 'private_secret') return null;
    const d = privateSecretData(card);
    const eligible = isEligiblePrivateRequest(card);
    const form = eligible ? privateSecretForms[card.id] : null;
    const activeForm = (form && form.machine === d.machine && form.code === d.code) ? form : null;
    const entry = eligible ? readPrivateEntry(d.machine) : null;
    return [
      eligible,
      entry ? entry.raw : null,
      activeForm ? [activeForm.mode, activeForm.error, activeForm.openedRaw, activeForm.machine, activeForm.code] : null,
      privateEntryStorageRev,
    ];
  }
  function prunePrivateSecretForms() {
    let changed = false;
    for (const cid of Object.keys(privateSecretForms)) {
      const form = privateSecretForms[cid];
      const current = currentPrivateSecretCard(cid);
      const cd = current ? privateSecretData(current) : null;
      if (!isEligiblePrivateRequest(current) || cd.machine !== form.machine || cd.code !== form.code) {
        delete privateSecretForms[cid];
        changed = true;
      }
    }
    return changed;
  }
  function syncDeferredPrivateSecretCards() {
    if (!chatEl) return;
    for (const node of [...chatEl.querySelectorAll('[data-private-entry-card]')]) {
      const cid = node.dataset.privateEntryCard;
      const current = currentPrivateSecretCard(cid);
      if (!current || !isEligiblePrivateRequest(current)) {
        const panel = node.querySelector('.setup-panel');
        if (panel) panel.remove();
        for (const btn of node.querySelectorAll('[data-private-entry-control]')) {
          btn.disabled = true;
          btn.hidden = true;
        }
      } else {
        const entry = readPrivateEntry(privateSecretData(current).machine);
        const urlEl = node.querySelector('.entry-url');
        const openBtn = node.querySelector('[data-private-entry-control="open"]');
        if (urlEl && openBtn && (!entry.ok || !entry.origin || entry.origin !== urlEl.textContent)) {
          openBtn.disabled = true;
        }
      }
    }
  }
  function schedulePrivateEntryExpiry() {
    if (privateEntryExpiryTimer) {
      clearTimeout(privateEntryExpiryTimer);
      privateEntryExpiryTimer = null;
    }
    if (!data || !data.cards || !data.thread || thread().archived || frozen()) return;
    const now = Date.now();
    let earliest = Infinity;
    for (const c of data.cards) {
      if (!isEligiblePrivateRequest(c)) continue;
      const exp = Number(privateSecretData(c).expires_at);
      if (exp > now && exp < earliest) earliest = exp;
    }
    if (!Number.isFinite(earliest)) return;
    const delay = Math.min(Math.max(10, earliest - now + 15), 2147483647);
    privateEntryExpiryTimer = setTimeout(() => {
      privateEntryExpiryTimer = null;
      privateEntryExpiryTick++;
      prunePrivateSecretForms();
      syncDeferredPrivateSecretCards();
      sigs.chat = null;
      render();
    }, delay);
  }
  function openPrivateSecretForm(rendered, mode) {
    if (!rendered || !rendered.cardId) return;
    const current = currentPrivateSecretCard(rendered.cardId);
    if (!isEligiblePrivateRequest(current)) {
      delete privateSecretForms[rendered.cardId];
      sigs.chat = null; render();
      return;
    }
    const d = privateSecretData(current);
    if (d.machine !== rendered.machine || d.code !== rendered.code) {
      delete privateSecretForms[rendered.cardId];
      sigs.chat = null; render();
      return;
    }
    const entry = readPrivateEntry(d.machine);
    const isEdit = mode === 'edit' && Boolean(entry.origin);
    privateSecretForms[current.id] = {
      mode: isEdit ? 'edit' : 'setup',
      machine: d.machine,
      code: d.code,
      openedRaw: entry.raw,
      value: isEdit ? entry.origin : '',
      error: '',
      focusInput: true,
    };
    sigs.chat = null;
    render();
  }
  function closePrivateSecretForm(cardId) {
    if (!privateSecretForms[cardId]) return;
    delete privateSecretForms[cardId];
    sigs.chat = null;
    render();
  }
  function savePrivateSecretForm(rendered) {
    if (!rendered || !rendered.cardId) return;
    const current = currentPrivateSecretCard(rendered.cardId);
    const form = privateSecretForms[rendered.cardId];
    if (!form || !isEligiblePrivateRequest(current)) {
      delete privateSecretForms[rendered.cardId];
      sigs.chat = null; render();
      return;
    }
    const d = privateSecretData(current);
    if (d.machine !== form.machine || d.code !== form.code || d.machine !== rendered.machine || d.code !== rendered.code) {
      delete privateSecretForms[rendered.cardId];
      sigs.chat = null; render();
      return;
    }
    const pe = window.wcPrivateEntry;
    const res = pe ? pe.saveEntry(d.machine, form.value, form.openedRaw) : { ok: false, error: 'Private entry helper unavailable.' };
    if (!res.ok) {
      form.error = res.error;
      form.focusInput = false;
      sigs.chat = null; render();
      return;
    }
    delete privateSecretForms[rendered.cardId];
    privateEntryStorageRev++;
    sigs.chat = null;
    render();
  }
  function removePrivateSecretForm(rendered) {
    if (!rendered || !rendered.cardId) return;
    const current = currentPrivateSecretCard(rendered.cardId);
    const form = privateSecretForms[rendered.cardId];
    if (!form || !isEligiblePrivateRequest(current)) {
      delete privateSecretForms[rendered.cardId];
      sigs.chat = null; render();
      return;
    }
    const d = privateSecretData(current);
    if (d.machine !== form.machine || d.code !== form.code || d.machine !== rendered.machine || d.code !== rendered.code) {
      delete privateSecretForms[rendered.cardId];
      sigs.chat = null; render();
      return;
    }
    const pe = window.wcPrivateEntry;
    const res = pe ? pe.removeEntry(d.machine, form.openedRaw) : { ok: false, error: 'Private entry helper unavailable.' };
    if (!res.ok) {
      form.error = res.error;
      form.focusInput = false;
      sigs.chat = null; render();
      return;
    }
    delete privateSecretForms[rendered.cardId];
    privateEntryStorageRev++;
    sigs.chat = null;
    render();
  }
  function openPrivateEntry(rendered) {
    if (!rendered || !rendered.cardId) return;
    const current = currentPrivateSecretCard(rendered.cardId);
    if (!isEligiblePrivateRequest(current)) {
      delete privateSecretForms[rendered.cardId];
      sigs.chat = null; render();
      return;
    }
    const d = privateSecretData(current);
    if (d.machine !== rendered.machine || d.code !== rendered.code) {
      delete privateSecretForms[rendered.cardId];
      sigs.chat = null; render();
      return;
    }
    const entry = readPrivateEntry(d.machine);
    const pe = window.wcPrivateEntry;
    const target = (pe && entry.ok && entry.origin && entry.origin === rendered.origin && entry.raw === rendered.raw)
      ? pe.openUrlForOrigin(entry.origin)
      : null;
    if (!target) {
      privateEntryStorageRev++;
      sigs.chat = null; render();
      return;
    }
    window.open(target, '_blank', 'noopener,noreferrer');
  }
  function buildPrivateEntryPanel(card, idPrefix) {
    const eligible = isEligiblePrivateRequest(card);
    if (!eligible) return { eligible: false, box: null, savedOrigin: null, savedRaw: null, formOpen: false };
    const d = privateSecretData(card);
    const machine = d.machine;
    const code = d.code;
    const hostName = d.origin || d.host || '';
    const renderedRef = { cardId: card.id, machine, code };
    const storedForm = privateSecretForms[card.id];
    const form = (storedForm && storedForm.machine === machine && storedForm.code === code) ? storedForm : null;
    if (form) {
      const formEl = el('form', 'setup-panel');
      formEl.noValidate = true;
      formEl.setAttribute('aria-label', 'Private-entry sign-in address for ' + machine);
      const head = el('div', 'setup-head');
      head.append(
        el('span', 'setup-title', 'Sign-in address for ' + machine),
        el('span', 'scope-chip', 'This browser only')
      );
      formEl.appendChild(head);
      const help = el('p', 'setup-help');
      help.append('Enter the exact HTTPS address from administrator setup. Saved only in this browser for ', el('strong', '', machine));
      if (hostName) help.append(' — separate from the API destination (', el('code', '', hostName), ')');
      help.append('.');
      formEl.appendChild(help);
      const inputId = idPrefix + '-url-' + String(card.id).replace(/[^A-Za-z0-9_-]/g, '_');
      const label = el('label', 'field-label', 'Exact HTTPS address');
      label.setAttribute('for', inputId);
      const input = el('input', 'url-input');
      input.id = inputId;
      input.type = 'text';
      input.inputMode = 'url';
      input.placeholder = 'https://machine.tailnet.ts.net:8444';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.value = form.value || '';
      if (form.focusInput) {
        input.dataset.autofocus = '1';
        form.focusInput = false;
      }
      input.addEventListener('input', () => { form.value = input.value; });
      formEl.append(label, input);
      if (form.error) {
        const err = el('div', 'card-error', form.error);
        err.setAttribute('role', 'status');
        formEl.appendChild(err);
      }
      formEl.appendChild(el('p', 'setup-fallback', 'Your existing trusted bookmark still works as a fallback if you prefer not to save an address here.'));
      const actions = el('div', 'setup-actions');
      const saveBtn = button('Save address', 'primary', null, false);
      saveBtn.type = 'submit';
      actions.append(saveBtn, button('Cancel', '', () => closePrivateSecretForm(card.id), false));
      if (form.mode === 'edit') {
        actions.append(el('span', 'spacer'), button('Remove', 'danger', () => removePrivateSecretForm(renderedRef), false));
      }
      formEl.appendChild(actions);
      formEl.addEventListener('submit', (e) => {
        e.preventDefault();
        savePrivateSecretForm(renderedRef);
      });
      return { eligible: true, box: formEl, savedOrigin: null, savedRaw: null, formOpen: true };
    }
    const entry = readPrivateEntry(machine);
    if (entry.ok && entry.origin) {
      const entryBox = el('div', 'entry-box');
      const info = el('div', 'entry-info');
      info.append(
        el('div', 'fact-label', 'Sign-in address (this browser)'),
        el('div', 'entry-url', entry.origin),
        el('div', 'entry-scope', 'Saved in this browser for ' + machine)
      );
      const editBtn = button('Edit', 'small', () => openPrivateSecretForm(renderedRef, 'edit'), false);
      editBtn.setAttribute('aria-label', 'Edit or remove sign-in address for ' + machine);
      editBtn.dataset.privateEntryControl = 'edit';
      entryBox.append(info, editBtn);
      return { eligible: true, box: entryBox, savedOrigin: entry.origin, savedRaw: entry.raw, formOpen: false };
    }
    const missing = el('div', 'entry-missing');
    missing.appendChild(el('div', 'entry-missing-title', 'No sign-in address saved in this browser'));
    const note = el('div', 'entry-missing-note');
    note.append('Enter the exact HTTPS address from administrator setup for ', el('strong', '', machine), ' to open it from here (saved only in this browser), or open your existing trusted bookmark as a fallback.');
    missing.appendChild(note);
    return { eligible: true, box: missing, savedOrigin: null, savedRaw: null, formOpen: false };
  }
  window.addEventListener('storage', (ev) => {
    if (ev.storageArea && ev.storageArea !== localStorage) return;
    const prefix = window.wcPrivateEntry ? window.wcPrivateEntry.STORAGE_PREFIX : 'wc-private-entry:';
    if (ev.key && !ev.key.startsWith(prefix)) return;
    privateEntryStorageRev++;
    syncDeferredPrivateSecretCards();
    if (data) { sigs.chat = null; render(); }
  });
  // A command card's presses. As with sudo, the card changes only when the hub reports it.
  async function commandPress(card, action) {
    if (commandSending[card.id]) return;
    commandSending[card.id] = action;
    delete commandRefreshTokens[card.id];
    delete commandAsk[card.id]; delete cardErrors[card.id];
    refreshCommandCards([card.id]);
    let refreshed = true;
    let failed = false;
    try {
      await post(T + '/cards/' + encodeURIComponent(card.id) + '/press', { action });
      refreshed = await poll(true);
    } catch (e) {
      failed = true;
      cardErrors[card.id] = e.message;
      if (action === 'run' || action === 'decline' || action === 'stop') refreshed = await poll(true);
    }
    if (refreshed || (failed && action === 'stop')) {
      delete commandSending[card.id];
      delete commandRefreshTokens[card.id];
    } else {
      commandSending[card.id] = action === 'stop' ? 'refreshing-stop' : 'refreshing';
      commandRefreshTokens[card.id] = ++commandRefreshSeq;
    }
    refreshCommandCards([card.id]);
  }
  // Run takes a second tap; this only shows or hides the question.
  function askToRun(card, asking) {
    if (asking) { commandAsk[card.id] = true; delete cardErrors[card.id]; } else delete commandAsk[card.id];
    sigs.chat = null; render();
  }
  // One press at a time per card: a question or offer greys out the moment it is tapped, so a
  // double tap sends nothing twice. A card answered elsewhere (another tab) just shows as answered.
  const pressing = {};
  const copied = {};         // check card step key -> true for ~2s after a successful Copy
  async function press(card, action, value, node) {
    if (pressing[card.id]) return;
    if (card.kind === 'post_verify') {
      pressing[card.id] = true; sigs.chat = null; sigs.pinned = null; render();
      try {
        await post(T + '/cards/' + encodeURIComponent(card.id) + '/press', { action });
        delete cardErrors[card.id];
      } catch (e) {
        if (!/already answered/.test(e.message)) {
          delete pressing[card.id];
          const cur = (data?.cards || []).find((c) => c.id === card.id);
          if (cur && cur.state === 'running' && !cur.retracted_at) cardErrors[card.id] = e.message;
          else delete cardErrors[card.id];
          sigs.chat = null; sigs.pinned = null; render();
          return;
        }
      }
      const refreshed = await poll(true);
      if (refreshed) delete pressing[card.id];
      sigs.chat = null; sigs.pinned = null; render();
      return;
    }
    const once = card.kind === 'question' || card.kind === 'offer' || card.kind === 'reach' || card.kind === 'permit';
    if (card.reason === 'lead_restart' || card.reason === 'start_problem') { pressing[card.id] = true; sigs.chat = null; sigs.pinned = null; render(); }
    if (once) { pressing[card.id] = true; card.answered = true; sigs.chat = null; sigs.pinned = null; render(); }
    try {
      await post(T + '/cards/' + encodeURIComponent(card.id) + '/press',
        value === undefined ? { action } : { action, value });
      delete cardErrors[card.id];
      if (action !== 'stop-and-restart' && card.kind !== 'deferred' && card.reason !== 'start_problem') card.answered = true;
    } catch (e) {
      if (once && /already answered/.test(e.message)) card.answered = true;
      else { if (once) card.answered = false; cardErrors[card.id] = e.message; }
    } finally {
      delete pressing[card.id];
    }
    sigs.chat = null; sigs.pinned = null;
    await poll(true);
    render();
  }
  async function dismissCard(card) {
    if (pressing[card.id]) return;
    pressing[card.id] = true;
    try {
      await post(T + '/cards/' + encodeURIComponent(card.id) + '/dismiss', {});
      delete cardErrors[card.id];
    } catch (e) {
      cardErrors[card.id] = e.message;
    } finally {
      delete pressing[card.id];
    }
    sigs.chat = null; sigs.pinned = null;
    await poll(true);
    render();
  }
  // What a pressed question or offer shows as its pick: the offer's mapped label, else the value itself.
  function pickedLabel(card) {
    if (card.kind === 'offer') {
      const hit = choices(card).find((c) => c[0] === card.answered_value);
      if (hit) return hit[1];
    }
    return String(card.answered_value);
  }
  function answeredTag(card) {
    if (!card.answered && !card.retracted_at) return null;
    const tag = el('div', 'answered-tag');
    let label = ' Answered';
    if (card.retracted_at) {
      label = ' Withdrawn \u00b7 ' + card.retracted_note;
      tag.classList.add('resolved');
    } else if (card.kind === 'merged' || (card.kind === 'needs' && card.resolved_by)) {
      label = ' ' + (card.resolved_note || (card.resolved_by === 'user' ? 'Dismissed' : 'Resolved'));
      tag.classList.add('resolved');
    } else if ((card.kind === 'reach' || card.kind === 'permit') && card.allow_failed) {
      label = ' Allow failed: ' + card.allow_failed;
      tag.classList.add('resolved');
    } else if ((card.kind === 'reach' || card.kind === 'permit') && card.answered_value != null) {
      label = ' You picked ' + (card.answered_value === 'allow' ? 'Allow' : "Don't allow");
    } else if (card.kind === 'question' && card.resolved_by) {
      label = ' Answered in chat' + (card.resolved_note ? ' \u00b7 ' + card.resolved_note : '');
      tag.classList.add('resolved');
    } else if (card.kind === 'question' && card.answered_action === 'answered') {
      label = ' You answered: ' + card.answered_value;
    } else if ((card.kind === 'question' || card.kind === 'offer') && card.answered_value != null) {
      label = ' You picked ' + pickedLabel(card);
    }
    const agent = agentName(card.answered_by);
    if (agent) label += ' \u00b7 by your ' + agent;
    tag.append(icon(ICON.check, 12), document.createTextNode(label));
    return tag;
  }
  // The box under a question's options: the user's own answer, sent as `[card <id>] answered: <text>`.
  function ownWords(card, { placeholder = 'Or answer in your own words', label = 'Answer in your own words', sendLabel = 'Send answer', sendClass = 'small', action = 'answered', initial = '' } = {}) {
    const wrap = el('div', 'own-words');
    const ta = el('textarea');
    ta.rows = 2; ta.placeholder = placeholder;
    ta.setAttribute('aria-label', label);
    const saved = answerDrafts[card.id] ?? initial;
    ta.value = stripCredentials(saved);
    let warnEl = null;
    const send = button(sendLabel, sendClass, () => {
      const text = ta.value.trim();
      if (!text || hasCredential(ta.value)) { syncWarn(); return; }
      send.disabled = true;
      press(live(card), action, text).then(() => { if (live(card).answered) delete answerDrafts[card.id]; });
    }, !ta.value.trim() || hasCredential(ta.value));
    function syncWarn() {
      const blocked = hasCredential(ta.value);
      ta.classList.toggle('has-cred-warn', blocked);
      send.disabled = !ta.value.trim() || blocked;
      if (blocked && !warnEl) {
        warnEl = makeDraftWarn({
          bodyText: 'Clear the box and request private entry instead of answering with a secret.',
          clearLabel: 'Clear box',
          onClear: () => {
            ta.value = '';
            delete answerDrafts[card.id];
            syncWarn();
            ta.focus();
          },
        });
        wrap.insertBefore(warnEl, ta);
      } else if (!blocked && warnEl) {
        warnEl.remove();
        warnEl = null;
      }
      return blocked;
    }
    ta.addEventListener('input', () => {
      syncWarn();
      answerDrafts[card.id] = stripCredentials(ta.value);
    });
    syncWarn();
    // A poll that redraws the chat replaces this box; keep the caret where the user was typing.
    ta.addEventListener('focus', () => { answerFocus = card.id; });
    ta.addEventListener('blur', () => setTimeout(() => { if (ta.isConnected && answerFocus === card.id) answerFocus = null; }, 0));
    const keepCaret = () => { answerCaret[card.id] = [ta.selectionStart, ta.selectionEnd, ta.selectionDirection]; };
    for (const ev of ['input', 'keyup', 'mouseup', 'select']) ta.addEventListener(ev, keepCaret);
    if (answerFocus === card.id) requestAnimationFrame(() => {
      if (!ta.isConnected) return;
      ta.focus();
      const [start, end, dir] = answerCaret[card.id] || [ta.value.length, ta.value.length, 'none'];
      ta.setSelectionRange(start, end, dir);
    });
    wrap.append(ta, send);
    return wrap;
  }
  function head(box, eyebrow, tone, title) {
    if (eyebrow) box.appendChild(el('div', 'eyebrow ' + (tone || ''), eyebrow));
    if (title) box.appendChild(el('h3', '', title));
  }
  function seal() { const s = el('span', 'seal'); s.appendChild(icon(ICON.check, 14)); return s; }

  // ---- multi-repo pull requests ----
  const prNumber = (url) => (String(url).match(/\/pull\/(\d+)/) || [])[1] || '';
  const prLabel = (pr) => pr.repo + ' #' + prNumber(pr.pr_url);
  // The repos of a done card known to be merged: by a merged notice, auto-merge's record, or the
  // state the hub last read for the pull request (thread.pr_states, set while only some are merged).
  function mergedRepos(card) {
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
  // A stored project key's name: a folder's last part, or a multi-repo project's name.
  let groupNames = null; // key -> name, read once the first time a multi-repo key is shown
  let groupNamesRead = false; // part of the lesson and reach cards' signatures: they redraw once
  function keyName(project) {
    const key = String(project);
    if (!key.startsWith('multi:')) return key.split('/').filter(Boolean).pop() || key;
    const t = thread();
    if (t.project === key && isMulti(t)) return t.multi_repo.name;
    if (!groupNames) {
      groupNames = {};
      fetch('/wheelchair/api/multi-repo-projects').then((r) => r.json()).then((body) => {
        for (const g of body.multi_repo_projects || []) groupNames['multi:' + g.id] = g.name;
        groupNamesRead = true;
        render();
      }).catch(() => { groupNames = null; });
    }
    return (groupNames && groupNames[key]) || 'a multi-repo project';
  }

  // A kept card's node outlives the card object it was drawn from, so a press reads the current one.
  const live = (c) => data.cards.find((x) => x.id === c.id) || c;
  function galleryDefault(gallery) {
    return { version: gallery.current || 'earlier', index: 0 };
  }
  function gallerySet(gallery) {
    if (!gallerySelection) gallerySelection = galleryDefault(gallery);
    return gallerySelection.version === 'earlier' ? gallery.earlier : gallery.versions.find((v) => v.id === gallerySelection.version);
  }
  function galleryMember() {
    const gallery = data?.gallery;
    if (!gallery) return null;
    const set = gallerySet(gallery);
    return set && gallery.members[set.members[gallerySelection.index]];
  }
  function gallerySignature() { return JSON.stringify(galleryMember()); }
  function galleryShortcut() {
    const shortcut = headControl(button('▣ Mockups', 'btn small gallery-shortcut', () => openMockups({ opener: shortcut })), 'gallery');
    return shortcut;
  }
  function selectGallery(version, index) {
    gallerySelection = { version, index };
    updateGallery(true, true);
  }
  function renderGallery() {
    const box = el('section', 'gallery');
    box.setAttribute('aria-label', 'Mockup gallery');
    const top = el('div', 'gallery-top');
    const titles = el('div');
    const heading = el('h2', 'gallery-heading', 'Mockups'); heading.tabIndex = -1;
    titles.append(heading, el('div', 'gallery-title'));
    top.append(titles, el('span', 'gallery-count'));
    const preview = el('div', 'gallery-preview');
    const version = el('div', 'gallery-version');
    const controls = el('div', 'gallery-controls');
    const prev = button('‹ Previous', 'btn small gallery-previous', () => { if (prev.getAttribute('aria-disabled') !== 'true') selectGallery(gallerySelection.version, gallerySelection.index - 1); });
    const next = button('Next ›', 'btn small gallery-next', () => { if (next.getAttribute('aria-disabled') !== 'true') selectGallery(gallerySelection.version, gallerySelection.index + 1); });
    controls.append(prev, next, el('span', 'gallery-spacer'), el('span', 'gallery-actions'));
    const history = el('details', 'gallery-history');
    history.append(el('summary'), el('div', 'gallery-history-list'), el('p', 'gallery-note', 'Spot comments are attached to the version shown.'));
    history.addEventListener('toggle', () => updateGalleryHistorySummary(box));
    const live = el('div', 'gallery-live'); live.setAttribute('aria-live', 'polite');
    box.append(top, preview, version, controls, history, live);
    populateGallery(box, true, false);
    return box;
  }
  function historyDate(iso, latest) {
    const d = new Date(iso), now = new Date();
    if (Number.isNaN(d.getTime())) return String(iso);
    const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const day = d.toDateString() === now.toDateString() ? 'Today' : d.toDateString() === yesterday.toDateString() ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'short' });
    const text = day + ', ' + time;
    return latest ? 'Updated ' + text[0].toLowerCase() + text.slice(1) : text;
  }
  function updateGalleryHistorySummary(box) {
    const history = box.querySelector('.gallery-history'), gallery = data?.gallery, card = galleryMember();
    if (!gallery || !card) return;
    history.querySelector('summary').textContent = history.open ? 'Version history · ' + card.title : 'Version history (' + (gallery.versions.length + (gallery.earlier ? 1 : 0)) + ')';
  }
  function populateGallery(box, replacePreview, announce) {
    const gallery = data?.gallery; if (!gallery) return;
    // The row key is stable for paging, but a new anchor card can move the row in chat.
    box.dataset.galleryAnchor = gallery.anchor;
    const set = gallerySet(gallery), card = galleryMember(); if (!set || !card) return;
    box.querySelector('.gallery-title').textContent = card.title;
    box.querySelector('.gallery-count').textContent = (gallerySelection.index + 1) + ' of ' + set.members.length;
    const number = gallery.versions.findIndex((v) => v.id === gallerySelection.version) + 1;
    const label = gallerySelection.version === 'earlier' ? (gallery.versions.length ? 'Earlier mockups' : '') : (set.label || 'Version ' + number);
    box.querySelector('.gallery-version').textContent = gallerySelection.version === 'earlier' ? label : (gallerySelection.version === gallery.current ? label + ' · Latest' : (set.label ? label : 'Viewing version ' + number) + ' · Earlier version');
    for (const [selector, disabled] of [['.gallery-previous', gallerySelection.index === 0], ['.gallery-next', gallerySelection.index >= set.members.length - 1]]) {
      const control = box.querySelector(selector);
      if (disabled) control.setAttribute('aria-disabled', 'true'); else control.removeAttribute('aria-disabled');
    }
    const history = box.querySelector('.gallery-history');
    updateGalleryHistorySummary(box);
    const historySig = JSON.stringify([gallery.versions, gallery.earlier, gallery.current, gallerySelection.version]);
    if (history.dataset.sig !== historySig) {
      history.dataset.sig = historySig;
      const list = history.querySelector('.gallery-history-list');
      const focusedVersion = list.contains(document.activeElement) ? document.activeElement.dataset.version : null;
      const focusedReturn = list.contains(document.activeElement) && document.activeElement.matches('.gallery-return');
      list.textContent = '';
      const sets = [...gallery.versions].reverse(); if (gallery.earlier) sets.push({ ...gallery.earlier, id: 'earlier' });
      for (const v of sets) {
        const n = gallery.versions.findIndex((x) => x.id === v.id) + 1;
        const name = v.label || (v.id === 'earlier' ? 'Earlier mockups' : 'Version ' + n);
        const row = el('div', 'gallery-history-row');
        const item = button('', 'gallery-history-item', () => selectGallery(v.id, 0));
        item.dataset.version = v.id;
        const heading = el('span', 'gallery-history-heading');
        heading.append(el('strong', '', name));
        if (v.id === gallery.current) heading.append(el('span', 'gallery-tag', 'Latest'));
        item.append(heading);
        if (v.created_at) item.append(el('small', '', historyDate(v.created_at, v.id === gallery.current)));
        row.append(item);
        if (v.id === gallerySelection.version) row.append(el('span', 'gallery-tag', 'Viewing'));
        else if (v.id === gallery.current) {
          const latest = button('Return to latest', 'btn small gallery-return', () => selectGallery(gallery.current, 0));
          latest.dataset.version = gallery.current;
          row.append(latest);
        }
        list.append(row);
      }
      const restore = focusedReturn && list.querySelector('.gallery-return');
      if (restore) restore.focus();
      else if (focusedVersion) list.querySelector('.gallery-history-item[data-version="' + CSS.escape(focusedVersion) + '"]')?.focus();
    }
    if (replacePreview) {
      const preview = box.querySelector('.gallery-preview');
      const actions = box.querySelector('.gallery-actions');
      const focusedAction = actions.contains(document.activeElement) ? (document.activeElement.matches('.spot-btn') ? '.spot-btn' : 'a.btn') : null;
      // Open full size opens the popup on this version's order and this screen, and closing returns to this row's own link.
      const rendered = renderCard(card, { popupFor: () => ({ version: gallerySelection.version, member: card.id, reopen: () => chatEl.querySelector('[data-key="gallery"] .gallery-actions a.btn') }) });
      preview.replaceChildren(rendered);
      const bar = rendered.querySelector('.diagram-bar');
      actions.replaceChildren(...[bar?.querySelector('a.btn'), bar?.querySelector('.spot-btn')].filter(Boolean));
      bar?.remove();
      if (focusedAction) actions.querySelector(focusedAction)?.focus();
      box._sig = gallerySignature();
    }
    if (announce) box.querySelector('.gallery-live').textContent = card.title + ', ' + (gallerySelection.index + 1) + ' of ' + set.members.length;
  }
  function updateGallery(replacePreview = false, announce = false) {
    const box = chatEl.querySelector('[data-key="gallery"]');
    if (box && data?.gallery) populateGallery(box, replacePreview || box._sig !== gallerySignature(), announce);
  }

  // ---- design groups: a reply's screens, the screens proposed for approval, and the Mockups overlay ----
  // One preview per group, a list of screen names beside or beneath it. A pick is kept by occurrence and member id,
  // outside the node, so polling, paging and redraws keep it. Spot drafts are owned by occurrence + card + file.
  const groupPicks = new Map();
  const LABELLED_SETS = new Set(['Agreed mockups', 'Recovered mockups']);
  const setLabel = (v) => v.display_label || v.label || null;
  // The ordered ids a version added to the set before it; null when that is not known (agreed, recovered or older sets).
  const changedOf = (v) => v.changed_members || (v.baseline === 'known' || v.baseline === 'initial' ? v.changed : null) || null;
  const memberOf = (id) => data?.gallery?.members?.[id] || (data?.cards || []).find((c) => c.id === id && isArtifact(c) && c.format === 'mockup' && !c.retracted_at) || null;
  const versionAt = (vid) => data?.gallery?.versions.findIndex((v) => v.id === vid) ?? -1;
  function versionName(v) {
    if (!v) return '';
    return v.display_label || v.label || 'Version ' + (versionAt(v.id) + 1);
  }
  // The version a screen first appeared in, walking back from `index` while the screen stays in every set.
  function sourceVersion(id, index) {
    const versions = data.gallery.versions;
    // The server names the version that first introduced each exact card; it wins over any inference.
    const known = data.gallery.sources?.[id], at0 = known ? versions.findIndex((v) => v.id === known) : -1;
    if (at0 >= 0) return at0 + 1;
    let at = index;
    while (at >= 0 && (LABELLED_SETS.has(setLabel(versions[at])) || !versions[at].members.includes(id))) at--;
    if (at < 0) return null;
    while (at > 0 && !LABELLED_SETS.has(setLabel(versions[at - 1])) && versions[at - 1].members.includes(id)) at--;
    return at + 1;
  }
  const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
  // "Today · phone" names the screen Today with a phone label. Names that still match get their size, then their file.
  function screenRows(ids) {
    const rows = ids.map((id) => {
      const card = memberOf(id);
      const parts = card ? String(card.title || '').split(' · ').map((x) => x.trim()).filter(Boolean) : [];
      return { id, card, name: card ? (parts[0] || card.title || window.WCDiagram.artifactName(card)) : 'Unavailable screen', chips: parts.slice(1).map(cap) };
    });
    return screenLabels(rows, [
      (row) => row.card && row.card.width + '×' + row.card.height,
      (row) => row.card && window.WCDiagram.artifactName(row.card),
    ]);
  }
  function screenLabels(rows, extras) {
    for (const extra of extras) {
      const counts = new Map();
      const key = (row) => row.name + '|' + row.chips.join('|');
      for (const row of rows) counts.set(key(row), (counts.get(key(row)) || 0) + 1);
      for (const row of rows) {
        const value = counts.get(key(row)) > 1 && extra(row);
        if (value) row.chips.push(value);
      }
    }
    return rows;
  }
  function chip(text, cls) { return el('span', 'mg-chip' + (cls ? ' ' + cls : ''), text); }
  const groupSigOf = (ids) => JSON.stringify(ids.map((id) => memberOf(id) || id));

  // opts: occ, ids, kind, back (return fragment for full-size links), actions, head(selectedId) -> {eyebrow, title, chip},
  // rowChip(id) -> node|null, note(id) -> node|null. Returns {node, update(ids), selected()}.
  function buildGroup(opts) {
    const { occ, kind } = opts;
    let ids = [...opts.ids];
    const node = el('section', 'mgroup mgroup-' + kind);
    node.dataset.group = occ;
    node.setAttribute('aria-label', opts.label || 'Mockups');
    const top = el('div', 'mg-top'), titles = el('div', 'mg-titles'), eyebrowEl = el('div', 'mg-eyebrow'), titleEl = el('div', 'mg-title');
    const chipHost = el('span', 'mg-top-chip');
    titles.append(eyebrowEl, titleEl); top.append(titles, chipHost);
    const main = el('div', 'mg-main');
    const stage = el('div', 'mg-stage');
    const list = el('ol', 'mg-list'); list.setAttribute('aria-label', 'Screens');
    // A visible "Screens" heading (the overlay on a wide screen) and a phone hint on how to use a long list.
    const listHead = el('div', 'mg-list-head', 'Screens'); listHead.setAttribute('aria-hidden', 'true');
    const listHint = el('p', 'mg-list-hint');
    const noteEl = el('div', 'mg-note');
    const actions = el('div', 'mg-actions');
    const spotHost = el('div', 'mg-spot');
    const live = el('div', 'mg-live'); live.setAttribute('aria-live', 'polite');
    main.append(stage, listHead, list, listHint, noteEl, actions, spotHost);
    if (opts.actions === false) actions.hidden = true;
    node.append(top, main, live);
    let mountedSig = null, rows = [], fullBase = '';
    const selected = () => {
      const want = groupPicks.get(occ);
      return ids.includes(want) ? want : ids[0] || null;
    };
    function scrollToItem(item) {
      if (!item || list.scrollHeight <= list.clientHeight) return;
      if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
      else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
      paintHint();
    }
    // The phone hint: where the preview stays, and how many names are scrolled out of sight above the list.
    function paintHint() {
      if (ids.length < 2) { listHint.textContent = ''; return; }
      if (ids.length <= 4) { listHint.textContent = 'Tap a name to jump to it. The preview stays above.'; return; }
      let above = 0;
      for (const li of list.children) if (li.offsetTop + li.offsetHeight <= list.scrollTop + 2) above++;
      listHint.textContent = 'Tap a name to jump to it. The preview stays above and the list scrolls inside the group; ' + (above ? above + (above === 1 ? ' more name' : ' more names') + ' above.' : 'no names above.');
    }
    list.addEventListener('scroll', paintHint, { passive: true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(paintHint).observe(list);
    // A screen that goes missing or comes back changes its row's name, so the list repaints when availability changes.
    const availOf = () => ids.map((x) => (memberOf(x) ? '1' : '0')).join('');
    let availSig = '';
    function paintList() {
      const focused = list.contains(document.activeElement) ? document.activeElement.dataset.member : null;
      availSig = availOf();
      rows = screenRows(ids);
      list.textContent = '';
      list.hidden = ids.length < 2;
      node.classList.toggle('dense', ids.length > 6);
      node.classList.toggle('multi', ids.length > 1);
      rows.forEach((r, i) => {
        const li = el('li', 'mg-row');
        const b = button('', 'mg-item', () => pick(r.id, { focus: true, announce: true }));
        b.dataset.member = r.id;
        const label = el('span', 'mg-label');
        label.append(el('span', 'mg-num', String(i + 1)), el('span', 'mg-name', r.name));
        for (const c of r.chips) label.append(chip(c, 'mut'));
        b.append(label);
        const extra = opts.rowChip && opts.rowChip(r.id);
        if (extra) b.append(extra);
        // A badge that shows less than it means says the rest in the row's name and tooltip.
        if (extra && extra.dataset.full) {
          const said = [String(i + 1), r.name, ...r.chips].join(' ') + ', ' + extra.dataset.full;
          b.title = said; b.setAttribute('aria-label', said);
        }
        li.append(b); list.append(li);
      });
      if (focused) list.querySelector('.mg-item[data-member="' + CSS.escape(focused) + '"]')?.focus({ preventScroll: true });
      paintHint();
    }
    function paintSelection(announce) {
      const id = selected();
      list.querySelectorAll('.mg-item').forEach((b) => { if (b.dataset.member === id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
      // The selected row carries its own badge (e.g. Changed), so it stays beside the name whichever row is scrolled into view.
      list.querySelectorAll('.mg-sel-chip').forEach((c) => c.remove());
      const selChip = ids.length > 1 && id && opts.selectedChip ? opts.selectedChip(id) : null;
      if (selChip) { selChip.classList.add('mg-sel-chip'); list.querySelector('.mg-item[aria-current="true"]')?.append(selChip); }
      const i = ids.indexOf(id), card = id && memberOf(id);
      const head = opts.head(id, i);
      eyebrowEl.textContent = head.eyebrow || ''; titleEl.textContent = head.title || '';
      chipHost.replaceChildren(...[head.chip ? chip(head.chip, 'blue') : null].filter(Boolean));
      const n = opts.note && id ? opts.note(id) : null;
      noteEl.replaceChildren(...[n].filter(Boolean)); noteEl.hidden = !n;
      const sig = id && JSON.stringify([id, card]);
      if (sig !== mountedSig && opts.mountStage) {
        mountedSig = sig;
        opts.mountStage(id, id ? card : null, stage);
      } else if (sig !== mountedSig) {
        mountedSig = sig;
        const focusedAction = actions.contains(document.activeElement) ? (document.activeElement.matches('.spot-btn') ? '.spot-btn' : 'a.btn') : null;
        spotHost.replaceChildren();
        if (!id) { stage.replaceChildren(el('p', 'mg-unavailable', 'There are no screens to show.')); actions.replaceChildren(); }
        else if (!card) {
          stage.replaceChildren(el('p', 'mg-unavailable', 'This screen is no longer available. It may have been retracted or removed. The other screens still open.'));
          actions.replaceChildren();
        } else {
          const rendered = renderCard(card, { owner: occ });
          stage.replaceChildren(rendered);
          for (const f of stage.querySelectorAll('iframe')) f.tabIndex = -1; // the picture is not a tab stop that would take keys away from the group
          const bar = rendered.querySelector('.diagram-bar');
          const link = bar?.querySelector('a.btn'), spot = bar?.querySelector('.spot-btn');
          fullBase = link ? link.getAttribute('href') : '';
          const mb = rendered.querySelector('.mockup-box');
          if (mb && card.width > 0 && card.height > 0) { mb.style.setProperty('--mw', card.width + 'px'); mb.style.setProperty('--ar', String(card.width / card.height)); }
          actions.replaceChildren(...[link, spot].filter(Boolean));
          // Open full size opens the popup on this screen; a modified click or a new tab still reaches the picture page.
          const target = opts.popupFor ? () => opts.popupFor(id) : null;
          if (link && target) link.addEventListener('click', (ev) => popupClick(ev, link, target));
          if (opts.actions === false) { actions.hidden = !(link && target && target()); if (spot) spot.hidden = true; }
          // The comment box opens under the actions, not inside the light preview stage.
          spotHost.replaceChildren(...[rendered.querySelector('.spot-box')].filter(Boolean));
          bar?.remove();
          if (focusedAction) actions.querySelector(focusedAction)?.focus();
        }
      }
      // The return fragment names the version being viewed now, so it is rebuilt even when the same card (and iframe) stays mounted.
      const fullLink = actions.querySelector('a.btn');
      if (fullLink && opts.back) fullLink.href = fullBase + '&back=' + encodeURIComponent(opts.back) + (opts.backVersion ? '&version=' + encodeURIComponent(opts.backVersion()) : '');
      if (opts.onFullSize) opts.onFullSize(fullLink);
      if (announce && id) live.textContent = (rows[i]?.name || '') + ', ' + (i + 1) + ' of ' + ids.length;
    }
    function pick(id, how = {}) {
      if (!ids.includes(id)) return;
      groupPicks.set(occ, id);
      paintSelection(how.announce);
      const item = list.querySelector('.mg-item[data-member="' + CSS.escape(id) + '"]');
      if (how.focus && item) item.focus({ preventScroll: true });
      scrollToItem(item);
      if (opts.onPick) opts.onPick(id);
    }
    paintList(); paintSelection(false);
    queueMicrotask(() => scrollToItem(list.querySelector('.mg-item[aria-current="true"]')));
    return {
      node, pick, selected,
      update(next) {
        const changed = next.join('\n') !== ids.join('\n');
        ids = [...next];
        if (changed || availOf() !== availSig) paintList();
        paintSelection(false);
        scrollToItem(list.querySelector('.mg-item[aria-current="true"]'));
      },
      refresh() { paintList(); paintSelection(false); },
    };
  }

  function comparisonFile(path) {
    const match = /^docs\/plans\/([^/]+)\/(artifacts|graphs)\/([^/]+)\.html$/.exec(path || '');
    if (!match) return null;
    const [, plan, dir, name] = match;
    return { plan, [dir === 'artifacts' ? 'artifact' : 'graph']: name };
  }

  function comparisonStatus(entry) {
    if (!entry.mockup) return null;
    const count = entry.gap_count || 0;
    if (entry.status === 'gaps') return chip(count + (count === 1 ? ' gap' : ' gaps'), 'comparison-gap');
    if (entry.status === 'difference') return chip('Difference reported', 'comparison-gap');
    if (entry.status === 'matches') return chip('Matches', 'ok');
    return chip('Unreported', 'mut');
  }

  function renderComparison(group, key) {
    const occ = key;
    let entries = group.entries;
    const outer = el('div', 'mockup-reply comparison-reply');
    const byline = el('div', 'lead-by'), avatar = el('span', 'lead-avatar'), reporter = el('span', 'lead-by-name');
    byline.append(avatar, reporter);
    const summary = el('p', 'mg-caption');
    outer.append(byline, summary);
    const box = el('section', 'mgroup mgroup-comparison');
    box.dataset.group = occ;
    box.setAttribute('aria-label', 'Built versus mockup');
    const top = el('div', 'mg-top'), titles = el('div', 'mg-titles');
    const title = el('div', 'mg-title'), position = chip('', 'blue');
    const singleStatus = el('span', 'comparison-single-status');
    titles.append(el('div', 'mg-eyebrow', 'Built vs mockup'), title, singleStatus);
    top.append(titles, position);
    const main = el('div', 'comparison-main'), pair = el('div', 'comparison-pair');
    const note = el('div', 'comparison-note'), list = el('ol', 'mg-list'), controls = el('div', 'comparison-controls');
    list.setAttribute('aria-label', 'Screens');
    const live = el('div', 'mg-live');
    live.setAttribute('aria-live', 'polite');
    main.append(pair, note, list, controls);
    box.append(top, main, live);
    outer.append(box);

    const mounted = {};
    const recovered = new Set();
    const selected = () => entries.find((entry) => entry.id === groupPicks.get(occ)) || entries[0];
    const pickButton = (entryId) => list.querySelector('.mg-item[data-member="' + CSS.escape(entryId) + '"]');
    const media = (entry, action) => T + '/comparison/' + encodeURIComponent(group.id) + '/' + encodeURIComponent(entry.id) + '/' + action;
    function picture(entry, side) {
      const params = new URLSearchParams({ thread: id, comparison: group.id, entry: entry.id, view: side === 'built' ? 'image' : 'mockup' });
      return '/wheelchair/app/picture?' + params;
    }

    function pane(entry, side, info, identity, accessible) {
      const built = side === 'built', label = built ? 'Built' : 'Mockup';
      const host = el('div', 'comparison-half'), sideControls = el('div', 'comparison-side-controls');
      const stage = el('div', 'mg-stage comparison-stage'), actions = el('div', 'mg-actions');
      host.append(el('div', 'mg-eyebrow', label), stage);
      sideControls.append(actions);
      const { card, width, height } = info || {};
      const file = !built && comparisonFile(info?.file);
      const url = built ? card?.file && accessible && T + '/files/' + encodeURIComponent(card.file)
        : file && width > 0 && height > 0 && media(entry, 'mockup');
      function unavailable(retryable) {
        const reason = el('p', 'mg-unavailable', info?.reason || (built ? 'Built image unavailable.' : 'Mockup unavailable.'));
        stage.replaceChildren(reason);
        actions.replaceChildren();
        if (!retryable || !url) return;
        const retry = button('Retry', 'btn small', async () => {
          retry.disabled = true;
          try {
            const response = built ? await fetch(url, { cache: 'reload' }) : await window.WCDiagram.comparisonHtml(url);
            if (!stage.isConnected) return;
            if (response.status === 404 && !built) {
              unavailable(false);
              return;
            }
            if (!response.ok) throw new Error('Media unavailable');
            recovered.add(identity);
            if (!built) {
              mounted[side].sig = availableSignature(entry, info);
              showMedia(response.html);
              actions.querySelector('a')?.focus({ preventScroll: true });
              return;
            }
            mounted[side].sig = null;
            mount();
            mounted[side]?.controls.querySelector('a')?.focus({ preventScroll: true });
          } catch {
            if (!stage.isConnected) return;
            reason.textContent = 'Still unavailable. Please try again.';
            retry.disabled = false;
          }
        });
        retry.setAttribute('aria-label', 'Retry ' + label.toLowerCase());
        actions.append(retry);
      }
      if (!url || (info.availability !== 'available' && !recovered.has(identity))) {
        unavailable(info?.availability === 'retryable');
        return { node: host, controls: sideControls };
      }
      if (!built) {
        window.WCDiagram.comparisonHtml(url).then((response) => {
          if (!stage.isConnected) return;
          if (!response.ok) { unavailable(response.status !== 404); return; }
          recovered.add(identity);
          showMedia(response.html);
        }).catch(() => { if (stage.isConnected) unavailable(true); });
        return { node: host, controls: sideControls };
      }
      showMedia();
      function showMedia(html) {
        stage.replaceChildren();
        actions.replaceChildren();
        const link = el('a', 'btn small', 'Open ' + label);
        link.href = picture(entry, side);
        link.setAttribute('aria-label', 'Open full size — ' + label);
        // The popup keeps a mockup's descriptor to itself; it is not a card of the thread, so nothing else can find it.
        const shown = built && { src: url, title: entry.name + ' · ' + label, name: sentName(card) }; if (built) window.WCImagePopup.attach(link, shown); else link.addEventListener('click', (ev) => popupClick(ev, link, () => {
          const x = 'comparison:' + group.id + ':' + entry.id;
          return { card: x, descriptor: { id: x, format: 'mockup', title: entry.name, plan: file.plan, artifact: file.artifact, graph: file.graph, width, height, popup: { kind: 'comparison', group: group.id, entry: entry.id, file: info.file } },
            reopen: () => box.isConnected ? box.querySelector('.comparison-half:last-child a.btn') : chatEl.querySelector('[data-group="' + CSS.escape(occ) + '"] .comparison-half:last-child a.btn') };
        }));
        actions.append(link);
        if (built) {
          const img = el('img', 'comparison-image');
          img.alt = entry.name + ' built';
          if (width > 0 && height > 0) { img.width = width; img.height = height; }
          img.addEventListener('error', () => { recovered.delete(identity); unavailable(true); });
          const open = window.WCImagePopup.attach(el('a', 'comparison-open'), shown); open.href = link.href; open.tabIndex = -1; // the button below is the keyboard's way in
          img.src = url; open.append(img); stage.append(open);
        } else {
          const frame = window.WCDiagram.mockup({ ...file, width, height, title: 'Mockup: ' + entry.name }, stage, { id, worktree: planRoot(thread()) }, html);
          frame.style.setProperty('--mw', width + 'px');
          frame.style.setProperty('--ar', String(width / height));
          const iframe = frame.querySelector('iframe');
          iframe.tabIndex = -1;
          const spot = spotButton(frame, { id: JSON.stringify([info.member, info.file]) }, file.plan, file, width, height, entry.name, JSON.stringify([occ, entry.id]));
          actions.append(spot);
          sideControls.append(frame.nextElementSibling);
        }
      }
      return { node: host, controls: sideControls };
    }

    function availableSignature(entry, info) {
      return JSON.stringify([entry.id, entry.name, info.card?.id, info.card?.file, info.member, info.file, info.width, info.height]);
    }
    function mount() {
      const entry = selected();
      if (!entry) return;
      const index = entries.indexOf(entry);
      title.textContent = entry.name;
      position.textContent = (index + 1) + ' of ' + entries.length;
      note.textContent = entry.note || '';
      note.hidden = !entry.note;
      const badge = entries.length === 1 && comparisonStatus(entry);
      singleStatus.replaceChildren(...(badge ? [badge] : []));
      for (const side of ['built', 'mockup']) {
        const info = entry[side];
        const accessible = side !== 'built' || !info?.card || sentAvailable(info.card);
        const identity = JSON.stringify([entry.id, side, info, accessible]);
        const available = accessible && (info?.availability === 'available' || recovered.has(identity));
        // When retry succeeds, the server's next available projection describes the same mounted media.
        const sig = available ? availableSignature(entry, info) : JSON.stringify([identity, entry.name]);
        const previous = mounted[side];
        if (previous?.sig === sig) continue;
        const next = info || side === 'built' ? pane(entry, side, info, identity, accessible) : null;
        previous?.node.remove();
        previous?.controls.remove();
        if (next && side === 'built') { pair.prepend(next.node); controls.prepend(next.controls); }
        if (next && side === 'mockup') { pair.append(next.node); controls.append(next.controls); }
        mounted[side] = next ? { ...next, sig } : null;
      }
      for (const item of list.querySelectorAll('.mg-item')) {
        if (item.dataset.member === entry.id) item.setAttribute('aria-current', 'true');
        else item.removeAttribute('aria-current');
      }
    }

    function scrollSelection() {
      const item = list.querySelector('.mg-item[aria-current="true"]')?.parentElement;
      if (!item || list.hidden) return;
      if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
      else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
    }

    function paintList() {
      const focused = list.contains(document.activeElement) && document.activeElement.dataset.member;
      const labels = screenLabels(entries.map((entry) => ({
        ...entry, chips: [entry.device, entry.state].filter(Boolean),
      })), [
        (entry) => { const { width, height } = entry.mockup || entry.built || {}; return width && height ? width + '×' + height : ''; },
        (entry) => entry.mockup?.file?.split('/').at(-1) || entry.built?.card?.title,
      ]);
      list.replaceChildren(...labels.map((entry, i) => {
        const li = el('li', 'mg-row');
        const b = button('', 'mg-item', () => {
          groupPicks.set(occ, entry.id);
          mount();
          b.focus({ preventScroll: true });
          scrollSelection();
          live.textContent = entry.name + ', ' + (i + 1) + ' of ' + entries.length;
        });
        b.dataset.member = entry.id;
        const label = el('span', 'mg-label');
        label.append(el('span', 'mg-num', String(i + 1)), el('span', 'mg-name', entry.name));
        for (const value of entry.chips) label.append(chip(value, 'mut'));
        b.append(label);
        const badge = comparisonStatus(entry);
        if (badge) b.append(badge);
        li.append(b);
        return li;
      }));
      list.hidden = entries.length < 2;
      if (focused && !list.hidden) (pickButton(focused) || pickButton(selected()?.id))?.focus({ preventScroll: true });
    }

    let listSig;
    outer._updateComparison = (next) => {
      group = next;
      entries = group.entries;
      reporter.textContent = group.byline || '';
      avatar.textContent = Array.from(group.byline || '')[0] || '';
      byline.hidden = !group.byline;
      summary.textContent = group.summary || '';
      summary.hidden = !group.summary;
      const nextListSig = JSON.stringify(entries.map(({ note, ...entry }) => entry));
      if (listSig !== nextListSig) { listSig = nextListSig; paintList(); }
      mount();
      scrollSelection();
    };
    outer._updateComparison(group);
    queueMicrotask(scrollSelection);
    return outer;
  }

  // ---- a designer reply in the chat ----
  function replyEyebrow(reply, n) {
    const v = data.gallery?.versions.find((x) => x.id === reply.version_id), vn = v ? versionName(v) : '';
    if (reply.change === 'initial') return 'Mockups' + (vn ? ' · ' + vn : '');
    if (n === 1) return 'Updated mockup' + (vn ? ' · ' + vn : '');
    return 'Updated mockups · ' + (v && n === v.members.length ? 'all ' + n + ' screens changed' : n + ' screens changed');
  }
  // "Phone only": the changed screens share one label that the rest of the set does not.
  function replyScope(reply) {
    const v = data.gallery?.versions.find((x) => x.id === reply.version_id);
    if (!v || reply.members.length === v.members.length) return '';
    const labels = (ids) => new Set(screenRows(ids).flatMap((r) => r.chips.slice(0, 1)));
    const mine = labels(reply.members), rest = labels(v.members.filter((id) => !reply.members.includes(id)));
    const only = mine.size === 1 ? [...mine][0] : '';
    return only && !rest.has(only) ? only + ' only' : '';
  }
  function replyByline(reply, key) {
    const row = el('div', 'lead-by mg-byline');
    row.append(el('span', 'lead-avatar', 'D'), el('span', 'lead-by-name', reply.byline || 'Designer'));
    if (reply.reply_to) {
      row.append(document.createTextNode(' · '));
      const link = button('reply to your message', 'mg-reply-link', () => { void focusChatTarget('row', reply.reply_to); });
      link.title = 'Show the message this answers';
      row.append(link);
    }
    return row;
  }
  function renderMockupReply(reply, key) {
    const box = el('div', 'mockup-reply');
    box.append(replyByline(reply, key));
    if (reply.caption) box.append(el('p', 'mg-caption', reply.caption));
    const ids = reply.members || [];
    const openVersion = (label) => {
      const b = button(label, 'btn small mg-open-version', () => openMockups({ version: reply.version_id, member: ids[0], opener: b, row: key }));
      return b;
    };
    if (!ids.length) {
      const sec = el('section', 'mgroup mgroup-reply mgroup-summary');
      sec.dataset.group = 'reply:' + reply.id; sec.setAttribute('aria-label', 'Mockups');
      const v = data.gallery?.versions.find((x) => x.id === reply.version_id);
      const top = el('div', 'mg-top'), titles = el('div', 'mg-titles');
      titles.append(el('div', 'mg-eyebrow', 'Mockups updated' + (v ? ' · ' + versionName(v) : '')),
        el('div', 'mg-title', reply.change === 'removed' ? 'Screens removed' : reply.change === 'reordered' ? 'Screen order changed' : 'Set changed'));
      top.append(titles); sec.append(top);
      const body = el('div', 'mg-summary');
      if (reply.change === 'removed' && reply.removed_names?.length) body.append(el('p', '', 'Removed: ' + reply.removed_names.join(', ')));
      if (reply.change === 'reordered' && v) {
        const ol = el('ol', 'mg-order');
        for (const r of screenRows(reply.order?.length ? reply.order : v.members)) ol.append(el('li', '', [r.name, ...r.chips].join(' · ')));
        body.append(el('p', '', 'The screens are now in this order:'), ol);
      }
      body.append(openVersion('Open this version'));
      sec.append(body); box.append(sec);
      return box;
    }
    const group = buildGroup({
      occ: 'reply:' + reply.id, kind: 'reply', ids, back: 'row-' + key, label: 'Updated mockups',
      popupFor: (id) => ({ version: reply.version_id, member: id, row: key, reopen: () => chatEl.querySelector('[data-group="reply:' + CSS.escape(reply.id) + '"] .mg-actions a.btn') }),
      head: (id, i) => ({ eyebrow: replyEyebrow(reply, ids.length), title: ids.length > 1 ? (screenRows(ids)[i]?.name || '') : (memberOf(id)?.title || 'Unavailable screen'),
        chip: ids.length > 1 ? (i + 1) + ' of ' + ids.length : replyScope(reply) }),
      note: (id) => {
        const text = reply.notes?.[id];
        // With a list, the badge sits on the selected row; the note keeps only its words.
        if (ids.length > 1 && !text) return null;
        const wrap = el('div', 'mg-note-line');
        if (ids.length < 2) wrap.append(chip(reply.change === 'initial' ? 'New' : 'Changed', 'ok'));
        if (text) wrap.append(el('span', '', text));
        return wrap;
      },
      selectedChip: () => chip(reply.change === 'initial' ? 'New' : 'Changed', 'ok'),
    });
    box.append(group.node);
    if (reply.change === 'mixed' || (reply.change === 'removed' && reply.removed_names?.length)) {
      const extra = el('p', 'mg-extra dim', reply.change === 'removed' ? 'Also removed: ' + reply.removed_names.join(', ') : 'The set or its order also changed.');
      extra.append(document.createTextNode(' '), openVersion('Open this version'));
      box.append(extra);
    }
    return box;
  }

  // ---- the screens proposed at the "Agree the mockups" question ----
  function approvalLabel(approval, id) {
    const s = approval.sources?.[id];
    if (!s) return null;
    if (typeof s === 'string') { const v = data.gallery?.versions.find((x) => x.id === s); return v ? versionName(v) : null; }
    if (s.label) return s.label;
    if (Number.isFinite(s.version)) return 'Version ' + s.version;
    const v = s.version_id && data.gallery?.versions.find((x) => x.id === s.version_id);
    return v ? versionName(v) : null;
  }
  // The public state and settled version come from the server's `mockup_approval`; the card's own answered flag is only a fallback.
  function approvalStatus(card) {
    const a = card.mockup_approval, st = a.state;
    if (st === 'withdrawn' || (!st && card.retracted_at)) return 'Withdrawn';
    if (st === 'replaced') return 'Replaced';
    if (st === 'settled' || (!st && card.answered)) {
      const v = a.agreement?.version_id && data?.gallery?.versions.find((x) => x.id === a.agreement.version_id);
      return v ? 'Agreed · ' + versionName(v) : (card.answered_value || 'Agreed');
    }
    return a.read_only ? 'Read-only' : 'Final';
  }
  const approvalClosed = (card) => { const a = card.mockup_approval; return Boolean(a.read_only) || (a.state ? a.state !== 'pending' : false); };
  function renderApprovalGroup(card, inPinned) {
    const approval = card.mockup_approval, ids = approval.members || [];
    const group = buildGroup({
      occ: 'approval:' + card.id + (inPinned ? ':pin' : ''), kind: 'approval', ids, actions: false, label: 'Approve mockups',
      // Open full size stays inside the question's frozen, ordered set; a withdrawn or replaced question keeps its plain preview.
      popupFor: (id) => {
        const status = approvalStatus(card);
        if (status === 'Withdrawn' || status === 'Replaced' || !memberOf(id)) return null;
        return { fixed: { ids: [...ids], eyebrow: 'Approve mockups', title: 'Selected set · ' + ids.length + (ids.length === 1 ? ' screen' : ' screens') }, member: id,
          reopen: () => chatEl.querySelector('[data-group="approval:' + CSS.escape(card.id) + (inPinned ? ':pin' : '') + '"] .mg-actions a.btn') };
      },
      head: () => ({ eyebrow: 'Approve mockups', title: 'Selected set · ' + ids.length + (ids.length === 1 ? ' screen' : ' screens'),
        chip: approvalStatus(card) }),
      rowChip: (id) => { const t = approvalLabel(approval, id); return t ? chip(t, 'mut') : null; },
    });
    return group.node;
  }

  // ---- the Mockups popup: the original of the picked screen, with the screens beside it ----
  let overlay = null;
  function overlayVersions() {
    const g = data?.gallery; if (!g) return [];
    const sets = [...g.versions].reverse();
    if (g.earlier) sets.push({ ...g.earlier, id: 'earlier' });
    return sets;
  }
  const overlaySet = (vid) => !data?.gallery ? undefined : vid === 'earlier' ? data.gallery.earlier : data.gallery.versions.find((v) => v.id === vid);
  const overlayVersion = (g) => g.current && overlaySet(g.current) ? g.current : g.versions.at(-1)?.id || 'earlier';
  function overlayDefault(want = {}) {
    const g = data.gallery;
    const version = want.version && overlaySet(want.version) ? want.version : overlayVersion(g);
    const set = overlaySet(version);
    return { version, member: want.member && set?.members.includes(want.member) ? want.member : set?.members[0] || null };
  }
  // The screen the popup's viewer draws for one mockup card: where its original comes from and how it is exported.
  // A comparison's Mockup half and an image card's embedded mockup are not cards of the gallery; the popup holds their descriptor
  // (`popup`) for as long as it is open, and the routes follow it.
  function popupScreen(card) {
    const ctx = { id, archived: thread().archived, worktree: planRoot(thread()) };
    const file = window.WCDiagram.artifactName(card);
    const spec = { plan: card.plan, artifact: card.artifact, graph: card.graph, width: card.width, height: card.height, title: card.title || file };
    const base = { id: card.id, card, spec, fileName: file, draftKey: 'popup|' + card.id + '|' + file, sig: JSON.stringify([card.id, card.plan, file, card.width, card.height, card.title]) };
    const x = card.popup;
    if (x && x.kind === 'comparison') {
      const url = T + '/comparison/' + encodeURIComponent(x.group) + '/' + encodeURIComponent(x.entry);
      return { ...base, draftKey: 'popup|' + card.id + '|' + x.file, load: () => window.WCDiagram.comparisonHtml(url + '/mockup'),
        // The same authorized route and headers as `load`, for re-checking a frame already drawn: the caller drops the body.
        check: () => fetch(url + '/mockup', { cache: 'no-store', headers: { 'x-wheelchair-inline': '1' } }), htmlHref: url + '/download', pngSrc: url + '/mockup' };
    }
    if (x && x.kind === 'image') {
      const src = window.WCDiagram.source({ format: 'mockup', id: null, plan: card.plan, artifact: card.artifact, graph: card.graph }, ctx);
      return { ...base, src, htmlHref: src + '&download=1', pngSrc: src };
    }
    const src = window.WCDiagram.source({ format: 'mockup', id: card.id, plan: card.plan, artifact: card.artifact, graph: card.graph }, ctx);
    return { ...base, src, htmlHref: T + '/mockups/' + encodeURIComponent(card.id) + '/download', pngSrc: src };
  }
  // The originals that have an unsent draft, kept (as the card they were drawn from) so the draft can still be shown if the original goes
  // away. An entry lives exactly as long as its draft and is only ever read to draw that draft; it never makes an original "available".
  const draftScreens = new Map();
  // A card the thread still holds although it was retracted.
  const heldCard = (cardId) => (data?.cards || []).find((c) => c.id === cardId && isArtifact(c) && c.format === 'mockup') || null;
  // Whether the exact original a descriptor names is gone from the thread's current data. A row or card that is merely off the loaded page
  // says nothing about its file, so only a loaded row that no longer names the same file, size or reachable media counts as gone.
  function popupGone(d) {
    const x = d.popup;
    if (x.kind === 'comparison') {
      const group = data && (data._timelineCards || fallbackTimeline(data)).find((c) => c.kind === 'comparison' && c.comparison?.id === x.group);
      if (!group) return false;
      const m = group.comparison.entries.find((e) => e.id === x.entry)?.mockup;
      return !m || m.file !== x.file || m.width !== d.width || m.height !== d.height || m.availability === 'unavailable';
    }
    if (x.kind === 'image') {
      const c = (data?.cards || []).find((k) => k.id === x.card);
      if (!c) return false;
      return !!c.retracted_at || !c.mockup || c.mockup.artifact !== d.artifact || c.mockup.graph !== d.graph || c.mockup.width !== d.width || c.mockup.height !== d.height;
    }
    return false;
  }
  // The original one screen of the popup shows, and whether it can still be reached. A live card refreshes the popup's own snapshot; a
  // snapshot with no live card is the same original, now unavailable, with its draft. No other original ever stands in for it.
  function popupResolve(o, cardId) {
    if (!cardId) return { card: null, gone: true };
    const kept = o.screens.get(cardId);
    if (kept && kept.popup) return { card: kept, gone: popupGone(kept) };
    const live = memberOf(cardId);
    if (live) { o.screens.set(cardId, live); return { card: live, gone: false }; }
    const old = kept || draftScreens.get(cardId) || heldCard(cardId);
    if (old) o.screens.set(cardId, old);
    return { card: old || null, gone: true };
  }
  // A plain click on an Open full size link opens the popup; a modified click or a middle click keeps the picture page.
  function popupClick(ev, link, target) {
    if (ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const want = typeof target === 'function' ? target() : target;
    if (!want) return;
    ev.preventDefault(); ev.stopPropagation();
    openMockups({ ...want, opener: link });
  }
  const popupOpenerKey = (n) => n && n.getAttribute && n.getAttribute('href') || '';
  // Where focus goes back to on the thread's Files list (the desktop column or the phone sheet) for an entry that opened the popup.
  function filesEntry(href) {
    const area = wideScreen.matches ? filesEl : filesPanel;
    return [...area.querySelectorAll('a')].find((n) => popupOpenerKey(n) === href) || null;
  }
  function openMockups(opts = {}) {
    const g = data?.gallery;
    let fixed = opts.fixed || null;
    const member = opts.member ? (g?.aliases?.[opts.member] || opts.member) : null;
    if (!fixed && opts.card) fixed = { ids: [opts.card], eyebrow: 'Mockup' };
    // An opener that names one original gets exactly that original: in its version's order when that version is known and holds it,
    // alone otherwise (a version that aged out, or a set that no longer lists it). Never another screen of some other set.
    if (!fixed && member) {
      const set = g && overlaySet(opts.version || overlayVersion(g));
      if (!set || !set.members.includes(member)) fixed = { ids: [member], eyebrow: 'Mockup' };
    }
    if (!fixed && !g) return;
    const pick = () => fixed ? { version: null, member: (member && fixed.ids.includes(member) ? member : opts.member && fixed.ids.includes(opts.member) ? opts.member : fixed.ids[0]) || null } : overlayDefault({ ...opts, member });
    if (overlay) {
      overlay.fixed = fixed; overlay.state = pick(); overlay.known = null;
      if (opts.descriptor && opts.card) overlay.screens.set(opts.card, opts.descriptor);
      updateOverlay(); return;
    }
    // A phone's aside covers the page; on a wide screen it stays mounted, inert, behind the popup. The phone Files sheet is hidden
    // while the popup is open and comes back when it closes.
    if ((!asidePanel.hidden || document.body.classList.contains('aside-open')) && !wideScreen.matches) return;
    let sheet = null;
    if (!filesSheet.hidden) {
      if (!opts.files) return;
      sheet = { key: opts.files.key };
      filesSheet.hidden = true; document.body.classList.remove('files-sheet-open'); filesToggle.setAttribute('aria-expanded', 'false');
      for (const n of behindSheet()) if (n) n.inert = false;
    }
    const place = chatPlace(true);
    const opener = opts.opener || (document.activeElement !== document.body ? document.activeElement : null);
    const wrap = el('div', 'mo');
    const scrim = el('div', 'mo-scrim'); scrim.addEventListener('click', closeMockups);
    const dialog = el('div', 'mo-dialog'); dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'mo-title'); dialog.setAttribute('aria-describedby', 'mo-hint');
    const head = el('div', 'mo-head');
    const titles = el('div', 'mo-titles');
    const eyebrow = el('div', 'mg-eyebrow', 'Current mockups'); eyebrow.id = 'mo-eyebrow';
    const title = el('h2', 'mo-title'); title.id = 'mo-title'; title.tabIndex = -1;
    titles.append(eyebrow, title);
    const historyBtn = button('Version history', 'mo-history-toggle', () => { overlay.history = !overlay.history; if (overlay.history) overlay.filesOpen = false; updateOverlay(); });
    historyBtn.setAttribute('aria-expanded', 'false');
    const filesBtn = button('Files', 'mo-files', () => { overlay.filesOpen = !overlay.filesOpen; if (overlay.filesOpen) overlay.history = false; updateOverlay(); });
    filesBtn.setAttribute('aria-expanded', 'false');
    const close = button('', 'mo-close primary', () => closeMockups());
    close.append(el('span', '', '×'), document.createTextNode(' '), el('span', 'mo-close-text', 'Close'));
    close.setAttribute('aria-label', 'Close');
    head.append(titles, historyBtn, filesBtn, close);
    const warning = el('p', 'mo-warning'); warning.hidden = true;
    const historyPanel = el('div', 'mo-history'); historyPanel.hidden = true;
    // The Files view: this original's downloads, and the way on to the thread's own files.
    const filesView = el('div', 'mo-files-view'); filesView.hidden = true;
    const htmlLink = el('a', 'btn small mo-dl-html', 'Download HTML');
    const pngBtn = button('Download PNG', 'btn small mo-dl-png', () => downloadPng());
    const threadFiles = button('Open thread files', 'btn small mo-thread-files', () => {
      closeMockups({ focus: false });
      if (!wideScreen.matches) { setPanel(true); return; }
      // The desktop Files column comes back if it was collapsed (the saved choice stays), and focus lands on a Files control that can be used.
      if (shellEl.classList.contains('side-collapsed')) applySideCollapsed(false);
      const target = [...filesEl.querySelectorAll('a[href], button:not(:disabled)')].find((n) => n.getClientRects().length) || $('side-collapse');
      if (target && target.getClientRects().length) target.focus({ preventScroll: true });
      else if (!focusHead('menu-toggle')) { headEl.tabIndex = -1; headEl.focus({ preventScroll: true }); }
    });
    const filesNote = el('p', 'mo-files-note dim'); filesNote.setAttribute('role', 'alert'); filesNote.hidden = true;
    const filesRow = el('div', 'mo-files-actions'); filesRow.append(htmlLink, pngBtn, threadFiles);
    filesView.append(filesRow, filesNote);
    // The toolbar: previous and next, the screen's name, its size, zoom, and the spot-comment button; a phone swaps the arrows for a picker.
    const tool = el('div', 'mo-tool');
    const prevBtn = button('‹ Prev', 'mo-prev', () => stepScreen(-1));
    const nameEl = el('span', 'mo-name');
    const nextBtn = button('Next ›', 'mo-next', () => stepScreen(1));
    const pickerBtn = button('', 'mo-picker', () => { dialog.classList.toggle('picker-open'); pickerBtn.setAttribute('aria-expanded', String(dialog.classList.contains('picker-open'))); });
    pickerBtn.setAttribute('aria-expanded', 'false'); pickerBtn.setAttribute('aria-label', 'Choose a screen');
    const infoEl = el('span', 'mo-info dim');
    const zoomEl = el('div', 'mo-zoom'); zoomEl.hidden = true;
    const spotHostEl = el('div', 'mo-spot-host');
    tool.append(prevBtn, nameEl, nextBtn, pickerBtn, el('span', 'mo-grow'), infoEl, zoomEl, spotHostEl);
    const body = el('div', 'mo-body');
    // The way back is said to assistive technology with the dialog, and not as a paragraph among the screens.
    const hint = el('p', 'mo-hint'); hint.id = 'mo-hint';
    dialog.append(head, warning, historyPanel, filesView, tool, body, hint);
    wrap.append(scrim, dialog);
    document.body.append(wrap);
    // The chat row nearest the middle of the screen is the one the return marker names.
    const mid = window.innerHeight / 2;
    const rowsSeen = place.seen.map(([key]) => chatEl.querySelector('[data-key="' + CSS.escape(key) + '"]')).filter(Boolean);
    const marked = rowsSeen.find((n) => { const r = n.getBoundingClientRect(); return r.top <= mid && r.bottom >= mid; }) || rowsSeen[0] || null;
    if (marked) marked.classList.add('return-mark');
    hint.textContent = marked ? 'Closing returns you to the spot marked “You were here”.' : 'Closing returns you to the chat.';
    const inertBefore = behindSheet().filter(Boolean).map((n) => [n, n.inert]);
    for (const [n] of inertBefore) n.inert = true;
    document.body.classList.add('mockups-open');
    // A phone's soft keyboard shrinks and scrolls only the visual viewport: the dialog follows it, so the composer stays in view.
    const visual = window.visualViewport;
    const fitVisual = () => {
      if (!visual) return;
      dialog.style.setProperty('--mo-vh', visual.height + 'px');
      dialog.style.setProperty('--mo-vt', visual.offsetTop + 'px');
      dialog.style.setProperty('--mo-vl', visual.offsetLeft + 'px');
      dialog.style.setProperty('--mo-vw', visual.width + 'px');
      dialog.classList.toggle('short', visual.height < 560);
      // Whatever the layout width, a visual viewport that is smaller than the layout viewport or scrolled inside it (a keyboard, a pinch) moves
      // the dialog onto what can be seen.
      dialog.classList.toggle('follows-visual', visual.height < window.innerHeight - 1 || visual.width < window.innerWidth - 1 || visual.offsetTop > 0.5 || visual.offsetLeft > 0.5);
    };
    if (visual) { visual.addEventListener('resize', fitVisual); visual.addEventListener('scroll', fitVisual); fitVisual(); }
    // On a phone the head names the selected screen and its version; wider, it names the set.
    const phone = window.matchMedia('(max-width: 599px)');
    const onPhone = () => { if (overlay && overlay.dialog === dialog) updateOverlay(); };
    phone.addEventListener('change', onPhone);
    overlay = { wrap, dialog, title, eyebrow, historyBtn, filesBtn, historyPanel, filesView, htmlLink, pngBtn, filesNote, tool, prevBtn, nextBtn, nameEl, pickerBtn, infoEl, zoomEl, spotHostEl,
      warning, body, hint, state: null, fixed, known: null, screens: new Map(), png: new Map(), history: false, filesOpen: false, group: null, groupKey: null, viewer: null, stage: null,
      place, opener, openerRow: opts.row || null, reopen: opts.reopen || null, files: opts.files ? { href: opts.files.key, sheet } : null, marked, inertBefore,
      markedKey: marked?.dataset.key || null, visual, fitVisual, phone, onPhone };
    if (opts.descriptor && opts.card) overlay.screens.set(opts.card, opts.descriptor);
    overlay.state = pick();
    updateOverlay();
    title.focus({ preventScroll: true });
  }
  function stepScreen(delta) {
    const o = overlay; if (!o || !o.group) return;
    const at = o.ids.indexOf(o.group.selected()), next = o.ids[at + delta];
    if (next) o.group.pick(next, { announce: true });
  }
  // A PNG's progress and failure belong to the original it was asked for, so another screen never shows or inherits them.
  async function downloadPng() {
    const o = overlay; const a = o?.viewer?.actions();
    if (!o || !a || !a.available || a.id !== o.state.member) return;
    const mine = o.png.get(a.id) || { busy: false, failed: false };
    if (mine.busy) return;
    o.png.set(a.id, mine);
    mine.busy = true; mine.failed = false; paintFilesView();
    try { await a.png(); } catch { mine.failed = true; }
    mine.busy = false;
    if (overlay === o) paintFilesView();
  }
  function paintFilesView() {
    const o = overlay; if (!o) return;
    o.filesBtn.setAttribute('aria-expanded', String(o.filesOpen));
    o.filesView.hidden = !o.filesOpen;
    const sel = o.state?.member;
    const a = o.viewer?.actions();
    const live = !!(a && a.id === sel && a.available);
    if (live) { o.htmlLink.href = a.htmlHref; o.htmlLink.setAttribute('download', (a.name || 'mockup') + '.html'); o.htmlLink.removeAttribute('aria-disabled'); }
    else { o.htmlLink.removeAttribute('href'); o.htmlLink.removeAttribute('download'); o.htmlLink.setAttribute('aria-disabled', 'true'); }
    o.htmlLink.classList.toggle('disabled', !live);
    const mine = (sel && o.png.get(sel)) || { busy: false, failed: false };
    o.pngBtn.disabled = !live || mine.busy;
    o.pngBtn.setAttribute('aria-busy', String(mine.busy));
    o.filesNote.textContent = window.WCMockupPopup.PNG_FAILED;
    o.filesNote.hidden = !(o.filesOpen && mine.failed);
  }
  function closeMockups(how = {}) {
    if (!overlay) return;
    const o = overlay; overlay = null;
    o.viewer?.destroy();
    if (o.visual) { o.visual.removeEventListener('resize', o.fitVisual); o.visual.removeEventListener('scroll', o.fitVisual); }
    o.phone.removeEventListener('change', o.onPhone);
    o.wrap.remove();
    for (const [n, was] of o.inertBefore) n.inert = was;
    document.body.classList.remove('mockups-open');
    chatEl.querySelectorAll('.return-mark').forEach((n) => n.classList.remove('return-mark'));
    restorePlace({ near: false, seen: o.place.seen });
    if (how.focus === false) return;
    // The phone's Files sheet comes back with focus on the entry that opened the popup, else its Close; an empty list cannot reopen.
    if (o.files && o.files.sheet && wideScreen.matches) {
      // The window grew to a desktop while the popup was open: the sheet is not shown at this width, so it stays closed and focus goes
      // to the same entry in the desktop Files column when it is visible, else to the thread header.
      const entry = filesEntry(o.files.href);
      if (entry && entry.getClientRects().length) entry.focus({ preventScroll: true });
      else if (!focusHead('menu-toggle')) { headEl.tabIndex = -1; headEl.focus({ preventScroll: true }); }
      return;
    }
    if (o.files && o.files.sheet) {
      setPanel(true);
      if (!filesSheet.hidden) {
        const entry = filesEntry(o.files.href);
        if (entry) entry.focus({ preventScroll: true }); else filesClose.focus({ preventScroll: true });
      } else if (!focusHead('menu-toggle')) { headEl.tabIndex = -1; headEl.focus({ preventScroll: true }); }
      return;
    }
    const opener = o.opener && o.opener.isConnected && o.opener.getClientRects().length ? o.opener
      : (o.files && filesEntry(o.files.href)) || (o.reopen && o.reopen())
      || (o.openerRow && chatEl.querySelector('[data-key="' + CSS.escape(o.openerRow) + '"] .mg-open-version')) || null;
    if (opener && opener.getClientRects().length) opener.focus({ preventScroll: true });
    else if (!focusHead('gallery')) headEl.focus({ preventScroll: true });
  }
  // The viewer for the selected screen: resolved fresh on every call, so a poll can only change availability, never the identity.
  function showSelected(o, cardId) {
    if (overlay !== o || !o.stage) return;
    if (!o.viewer) o.viewer = window.WCMockupPopup.create({ canvasHost: o.stage, zoomEl: o.zoomEl, spotHostEl: o.spotHostEl, canSend: canSendNow, hasDraft: (screen) => draftScreens.has(screen.id),
      send: async (text) => {
        const why = cantSendWhy();
        if (why) throw new Error(why);
        await sendAsUser(text);
        sigs.chat = null; render();
        poll();
      },
      onDraft: (screen, active) => { if (active) draftScreens.set(screen.id, screen.card); else draftScreens.delete(screen.id); },
      onChange: () => paintFilesView() });
    if (!cardId) { o.viewer.empty('There are no screens to show.'); return; }
    const r = popupResolve(o, cardId);
    // An original that is gone is drawn only to keep what the reader was doing: a viewer already on it, or an unsent draft of it.
    // Otherwise there is nothing to draw, and the popup says so while keeping the screen identified.
    if (!r.card || (r.gone && !draftScreens.has(cardId) && !o.viewer.mounts(cardId))) o.viewer.markUnavailable(cardId);
    else o.viewer.show(popupScreen(r.card), { gone: r.gone });
  }
  function paintTool(o, ids, sel, i, set, vid) {
    const r = sel ? popupResolve(o, sel) : { card: null };
    const card = r.card;
    const row = screenRows(ids)[i];
    const name = (card && card.title) || row?.name || '';
    o.nameEl.textContent = name;
    o.pickerBtn.replaceChildren(el('span', 'mo-picker-label', (i + 1) + '/' + ids.length + ' ' + name), el('span', 'mo-caret', '▾'));
    const v = set && sel && vid !== 'earlier' ? sourceVersion(sel, data.gallery.versions.findIndex((x) => x.id === vid)) : null;
    o.infoEl.textContent = [v ? 'Version ' + v : '', card && card.width > 0 ? card.width + ' × ' + card.height : ''].filter(Boolean).join(' · ');
    // A phone's head is one line: the screen's short name (up to its first comma) and its version. The full name stays in the picker, the
    // tooltip and the dialog's accessible name.
    const short = o.phone.matches && name ? name.split(/,\s+/)[0] : '';
    const version = v ? ' · Version\u00a0' + v : ''; // the version number stays with its word
    o.title.textContent = short ? short + version : o.setTitle;
    if (short) { o.title.title = name + version.replace('\u00a0', ' '); o.title.setAttribute('aria-label', o.title.title); }
    else { o.title.removeAttribute('title'); o.title.removeAttribute('aria-label'); }
    const many = ids.length > 1;
    o.prevBtn.hidden = o.nextBtn.hidden = o.pickerBtn.hidden = !many;
    o.prevBtn.disabled = i <= 0; o.nextBtn.disabled = i >= ids.length - 1;
    o.dialog.classList.toggle('single', !many);
    if (!many) { o.dialog.classList.remove('picker-open'); o.pickerBtn.setAttribute('aria-expanded', 'false'); }
  }
  function updateOverlay() {
    const o = overlay; if (!o) return;
    const g = data?.gallery;
    let ids, vid = null, set = null, i = -1, labelled = false;
    if (o.fixed) {
      ids = o.fixed.ids;
      o.eyebrow.textContent = o.fixed.eyebrow || 'Mockup';
      const only = ids.length === 1 ? popupResolve(o, ids[0]).card : null;
      o.setTitle = o.fixed.title || (ids.length === 1 ? (only?.title || 'Unavailable screen') : ids.length + ' screens');
      o.warning.hidden = true;
      o.historyBtn.hidden = true; o.history = false;
    } else {
      set = overlaySet(o.state.version) || null;
      if (set) {
        vid = o.state.version; const isCurrent = vid === g.current; i = g.versions.findIndex((v) => v.id === vid);
        labelled = LABELLED_SETS.has(setLabel(set));
        const count = set.members.length + (set.members.length === 1 ? ' screen' : ' screens');
        o.known = { ids: [...set.members], eyebrow: vid === 'earlier' ? 'Earlier mockups' : isCurrent ? 'Current mockups' : 'Earlier version',
          title: vid === 'earlier' ? count : count + ' · ' + (isCurrent ? (labelled ? setLabel(set) : 'latest ' + versionName(set)) : versionName(set)) };
      } else if (!o.known) o.known = { ids: o.state.member ? [o.state.member] : [], eyebrow: 'Mockup', title: '' };
      // When the version, or the whole gallery, has gone from the thread's data the popup keeps the screens and heading it last showed
      // and the original it has selected, which then stands as unavailable if its card is gone too.
      // The original the reader has selected and is working on (drawn, or holding an unsent draft) stays in its place when a poll drops it from
      // its set (a retracted original of "Earlier mockups"): it stands as unavailable, and its neighbor is never selected for it.
      const sel = o.state.member;
      if (set && sel && !o.known.ids.includes(sel) && o.keptSet && o.keptSet.vid === vid && o.keptSet.ids.includes(sel) && (draftScreens.has(sel) || o.viewer?.mounts(sel))) {
        const at = o.keptSet.ids.indexOf(sel);
        const live = o.known.ids.filter((x) => x !== sel);
        live.splice(Math.min(at, live.length), 0, sel);
        o.known.ids = live;
      }
      o.keptSet = set ? { vid, ids: [...o.known.ids] } : o.keptSet;
      ids = o.known.ids;
      o.eyebrow.textContent = o.known.eyebrow; o.setTitle = o.known.title;
      o.warning.hidden = !(g && data.gallery_warning); o.warning.textContent = (g && data.gallery_warning?.text) || '';
      if (!g) o.history = false;
      o.historyBtn.hidden = !g;
      o.historyBtn.setAttribute('aria-expanded', String(o.history));
      o.historyBtn.textContent = o.history ? 'Hide history' : 'Version history';
      o.historyBtn.setAttribute('aria-label', o.history ? 'Hide history' : 'Version history');
    }
    o.ids = ids;
    // A member of the viewed set: its source version and, with known provenance, whether it changed.
    const rowChip = (id) => {
      if (o.fixed || !set || vid === 'earlier') return null;
      // The rail's badge shows only the version; whether the screen changed stays in the row's accessible name and tooltip.
      const delta = labelled ? null : changedOf(set);
      if (!delta) {
        const n = sourceVersion(id, i);
        return n ? chip('V' + n, 'mut') : null;
      }
      const changed = delta.includes(id), n = sourceVersion(id, i) || (changed ? i + 1 : null);
      const full = (n ? 'V' + n + ' · ' : '') + (changed ? 'changed' : 'unchanged');
      const badge = chip(n ? 'V' + n : full, changed ? 'ok' : 'mut');
      badge.dataset.full = full;
      return badge;
    };
    o.rowChip = rowChip;
    const groupOcc = 'overlay';
    if (o.state.member) groupPicks.set(groupOcc, o.state.member);
    const sig = JSON.stringify(o.fixed ? ['fixed', ids] : set ? [vid, set.members, changedOf(set), setLabel(set), g.versions.length] : ['kept', ids]);
    if (!o.group) {
      o.group = buildGroup({ occ: groupOcc, kind: 'overlay', ids, label: o.fixed ? (o.fixed.eyebrow || 'Mockup') : 'Current mockups',
        head: () => ({ eyebrow: '', title: '' }), rowChip: (id) => o.rowChip(id),
        onPick: (id) => {
          o.state.member = id;
          if (o.dialog.classList.contains('picker-open')) { o.dialog.classList.remove('picker-open'); o.pickerBtn.setAttribute('aria-expanded', 'false'); o.pickerBtn.focus({ preventScroll: true }); }
          updateOverlay();
        },
        mountStage: (sel, card, stage) => { if (overlay !== o) return; o.stage = stage; showSelected(o, sel); } });
      o.body.replaceChildren(o.group.node);
      // The list and the keys sit in the rail beside the canvas.
      const main = o.group.node.querySelector('.mg-main');
      const keys = el('p', 'mo-keys dim', 'Esc closes. Arrow keys pan, + and − zoom, 0 fits.');
      const rail = el('aside', 'mo-rail'); rail.setAttribute('aria-label', 'Screens panel');
      rail.append(main.querySelector('.mg-list-head'), main.querySelector('.mg-list'), keys);
      main.append(rail);
    } else if (o.sig !== sig) { o.group.update(ids); o.group.refresh(); }
    else o.group.update(ids);
    o.sig = sig;
    o.state.member = o.group.selected();
    showSelected(o, o.state.member);
    paintTool(o, ids, o.state.member, Math.max(0, ids.indexOf(o.state.member)), set, vid);
    paintFilesView();
    // History: every saved version, "Earlier mockups" and the way back to the latest.
    o.historyPanel.hidden = !o.history || !!o.fixed || !g;
    if (o.history && !o.fixed && g) {
      const hsig = JSON.stringify([g.versions, g.earlier, g.current, vid]);
      if (o.historyPanel.dataset.sig !== hsig) {
        o.historyPanel.dataset.sig = hsig;
        const focusedVersion = o.historyPanel.contains(document.activeElement) ? document.activeElement.dataset.version : null;
        const focusedReturn = o.historyPanel.contains(document.activeElement) && document.activeElement.matches('.mo-return');
        o.historyPanel.textContent = '';
        for (const v of overlayVersions()) {
          const name = v.id === 'earlier' ? 'Earlier mockups' : versionName(v);
          const row = el('div', 'mo-history-row');
          const item = button('', 'mo-history-item', () => { o.state = { version: v.id, member: v.members[0] || null }; groupPicks.set('overlay', o.state.member); updateOverlay(); });
          item.dataset.version = v.id;
          const heading = el('span', 'mo-history-heading'); heading.append(el('strong', '', name));
          if (v.id === g.current) heading.append(el('span', 'mo-tag', 'Latest'));
          item.append(heading);
          if (v.created_at) item.append(el('small', '', historyDate(v.created_at, v.id === g.current)));
          row.append(item);
          if (v.id === vid) row.append(el('span', 'mo-tag', 'Viewing'));
          else if (v.id === g.current) {
            const latest = button('Return to current', 'btn small mo-return', () => { o.state = overlayDefault(); groupPicks.set('overlay', o.state.member); updateOverlay(); });
            latest.dataset.version = g.current; row.append(latest);
          }
          o.historyPanel.append(row);
        }
        const restore = focusedReturn && o.historyPanel.querySelector('.mo-return');
        if (restore) restore.focus(); else if (focusedVersion) o.historyPanel.querySelector('.mo-history-item[data-version="' + CSS.escape(focusedVersion) + '"]')?.focus();
      }
    }
  }

  function renderCard(card, { inPinned = false, owner = '', popupFor = null } = {}) {
    const box = el('div', 'card card-' + card.kind);
    // The app resolves links to mockup previews through their gallery or group, so only standalone cards own fragment IDs.
    if (!owner && !popupFor) box.id = 'card-' + card.id;
    box.dataset.card = card.id; box.dataset.kind = card.kind;
    const off = card.answered || card.retracted_at || thread().archived || frozen();
    if (card.answered) box.classList.add('is-answered');
    if (card.retracted_at) box.classList.add('is-retracted');
    if (card.kind === 'question' && card.resolved_by) box.classList.add('is-resolved');
    switch (card.kind) {
      case 'round': {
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
        break;
      }
      case 'next_round': {
        box.classList.add('card-progress');
        const next = thread().next_round;
        box.appendChild(el('span', 'progress-label', 'Next round: ' + card.title));
        // The pin says where it stands; the chat keeps a plain record of it.
        if (!inPinned) { if (!off) box.appendChild(el('span', 'progress-text', 'Saved')); break; }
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
        break;
      }
      case 'offer': {
        const pin = el('span', 'pin'); pin.appendChild(icon(ICON.pin, 14));
        const text = el('div', 'offer-text');
        text.appendChild(el('h3', '', card.package ? 'This looks like a package' : 'This looks like a feature'));
        text.appendChild(prose('', card.summary));
        const a = el('div', 'actions');
        for (const [value, label, cls] of choices(card)) {
          const b = button(label, cls + (card.answered && card.answered_value === value ? ' picked' : ''),
            () => press(live(card), 'picked', value), off);
          if (b.classList.contains('picked')) b.prepend(icon(ICON.check, 12), document.createTextNode(' '));
          a.appendChild(b);
        }
        box.append(pin, text, a);
        break;
      }
      case 'idea':
      case 'deferred': {
        const deferred = card.kind === 'deferred';
        const all = card.bullets || [];
        const label = deferredLabel(card);
        head(box, deferred ? (card.saved && inPinned ? savedListTitle(card) : label + ' · ' + things(all.length)) : 'Your idea so far · ' + all.length + (all.length === 1 ? ' thing' : ' things') + " you've said", 'blue');
        // The buttons of a saved list are on its pin or in the open merged card; the chat keeps the record.
        const record = deferred && card.saved && !inPinned;
        if (!(record && card.saved === 'open')) box.appendChild(el('div', 'hint', deferred ? (card.mode === 'two-part' ? (card.saved ? savedListWords(card) : thread().package_of ? 'These go into a new thread when this one is done.' : 'You choose what to do with these when this is done.') : 'These are accepted as risks; nothing will fix them later.') : 'Your words, not the idea doc. Planning writes the doc from these.'));
        if (deferred && !all.length) box.appendChild(el('div', 'dim', 'Nothing deferred yet'));
        const open = deferred ? deferredOpen : ideaOpen;
        const fold = all.length > 3 && !open;
        const shown = fold ? all.slice(-2) : all;
        if (fold) box.appendChild(el('div', 'dim fold-note', (all.length - 2) + ' earlier points folded'));
        for (const b of shown) {
          const row = el('div', 'bullet'); row.dataset.bullet = b.id;
          row.appendChild(el('span', 'bullet-text', b.text));
          if (!deferred || !(card.locked || thread().archived || card.retracted_at)) {
            const rm = button('×', 'x', () => press(live(card), 'removed', b.text), thread().archived);
            rm.setAttribute('aria-label', deferred ? 'Pull back in' : 'Remove'); rm.title = deferred ? 'Pull back in' : 'Remove';
            row.appendChild(rm);
          }
          box.appendChild(row);
        }
        if (all.length > 3) {
          const a = el('div', 'actions');
          a.appendChild(button(open ? 'Fold' : 'Show all ' + all.length, 'link', () => {
            if (deferred) deferredOpen = !deferredOpen;
            else ideaOpen = !ideaOpen;
            sigs.pinned = null; sigs.chat = null; render();
          }));
          box.appendChild(a);
        }
        if (deferred && card.saved && (!record || card.saved === 'moved')) savedListActions(box, card);
        break;
      }
      case 'question': {
        head(box, card.progress || 'Question', card.answered ? '' : 'warn');
        box.appendChild(el('h3', '', card.question));
        if (card.fits) box.appendChild(el('div', 'fits', card.fits));
        if (card.doc && card.doc_slug) {
          const doc = el('a', 'doc-link', 'Open ' + card.doc);
          doc.href = docHref(card.doc, card.doc_slug);
          box.appendChild(doc);
        }
        let n = 0;
        if (card.mockup_approval) {
          box.classList.add('has-mockup-approval');
          const group = renderApprovalGroup(card, inPinned);
          const ctl = el('div', 'mg-controls');
          const approve = (card.options || []).find((o) => o.id === card.leaning) || (card.options || []).find((o) => /^approve/i.test(o.label));
          for (const o of card.options || []) {
            const picked = card.answered && card.answered_action !== 'answered' && card.answered_value != null && o.label === card.answered_value;
            const b = button('', 'opt mg-opt' + (o === approve ? ' primary' : '') + (picked ? ' picked' : ''), () => press(live(card), 'picked', o.label), off || approvalClosed(card));
            b.dataset.option = o.id;
            if (picked) { b.appendChild(icon(ICON.check, 12)); b.appendChild(document.createTextNode(' ')); }
            b.appendChild(document.createTextNode(o.label));
            if (o.consequence) b.title = o.consequence;
            ctl.appendChild(b);
          }
          group.append(ctl);
          box.appendChild(group);
          if (card.why) box.appendChild(el('div', 'fits', 'Why the lean: ' + card.why));
          if (!off && !approvalClosed(card)) box.appendChild(ownWords(card));
          break;
        }
        for (const o of card.options || []) {
          const lean = o.id === card.leaning;
          const picked = card.answered && card.answered_action !== 'answered' && card.answered_value != null && o.label === card.answered_value;
          const b = button('', 'opt' + (lean ? ' lean' : '') + (picked ? ' picked' : ''), () => press(live(card), 'picked', o.label), off);
          b.dataset.option = o.id;
          const line = el('span', 'opt-line');
          if (picked) { line.appendChild(icon(ICON.check, 12)); line.appendChild(document.createTextNode(' ')); }
          line.appendChild(el('span', 'opt-key', String.fromCharCode(65 + (n++ % 26)) + ' · '));
          line.appendChild(document.createTextNode(o.label));
          if (lean) line.appendChild(el('span', 'lean-tag', '· leaning'));
          b.appendChild(line);
          const cons = el('span', 'cons'); window.WCMarkdown.inline(followUpConsequence(card, o), cons, id);
          b.appendChild(cons);
          box.appendChild(b);
        }
        const reuse = followUpReuseNote(card);
        if (reuse) box.appendChild(el('div', 'follow-up-reuse', reuse));
        const scope = followUpDisclosure(card, id);
        if (scope) box.appendChild(scope);
        if (card.why) box.appendChild(el('div', 'fits', 'Why the lean: ' + card.why));
        if (!off) box.appendChild(ownWords(card));
        break;
      }
      case 'reach': {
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
        break;
      }
      case 'permit': {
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
        break;
      }
      case 'approval': {
        const objs = card.objections || [];
        const top = el('div', 'approval-head');
        top.appendChild(seal());
        top.appendChild(el('h3', '', 'Plan approved, ' + objs.length + (objs.length === 1 ? ' objection' : ' objections')));
        box.appendChild(top);
        if (objs.length) {
          box.appendChild(el('p', 'approval-note',
            "The reviewers raised these as serious and I disagreed. Here's each one and why. Talk any of them through before building starts."));
        }
        objs.forEach((o, i) => {
          const row = el('div', 'obj');
          row.appendChild(el('div', 'eyebrow', (i + 1) + ' · ' + o.severity + ' finding'));
          row.appendChild(el('div', 'finding', '"' + o.finding + '"'));
          const why = el('div', 'why'); why.append(el('span', 'dim', 'Why I disagreed: '), document.createTextNode(o.reason));
          row.appendChild(why);
          row.appendChild(button('Talk about this', 'small', () => press(live(card), 'talk', o.finding), card.retracted_at || thread().archived));
          box.appendChild(row);
        });
        const ready = card.ready || {};
        const r = el('div', 'ready-box');
        const a = el('div', 'actions');
        const sb = button('Start building', 'go', () => press(live(card), 'start-building'), off || !ready.ok);
        sb.id = 'start-building';
        a.appendChild(sb);
        if (!ready.ok) a.appendChild(button('Re-check', '', () => press(live(card), 'recheck'), card.retracted_at || thread().archived));
        a.appendChild(el('span', 'dim', 'Nothing is built until you press start.'));
        r.appendChild(a);
        const status = el('div', 'ready-status ' + (ready.ok ? 'ok' : 'no'));
        status.appendChild(el('span', 'dotmark ' + (ready.ok ? 'green' : 'amber')));
        const words = el('div', 'ready-words');
        if (ready.ok) words.appendChild(el('div', 'ready-ok', 'Ready'));
        else {
          words.appendChild(el('div', 'ready-no', 'Not ready yet'));
          const ul = el('ul'); for (const m of ready.missing || []) ul.appendChild(el('li', '', m));
          words.appendChild(ul);
        }
        status.appendChild(words);
        r.appendChild(status);
        if (Array.isArray(card.warnings) && card.warnings.length) {
          const notice = el('div', 'ready-status no approval-warnings');
          notice.appendChild(el('span', 'dotmark amber'));
          const warningWords = el('div');
          warningWords.appendChild(el('div', 'ready-no', 'Heads-up'));
          const list = el('ul');
          for (const warning of card.warnings) list.appendChild(el('li', '', warning));
          warningWords.appendChild(list);
          notice.appendChild(warningWords);
          r.appendChild(notice);
        }
        box.appendChild(r);
        break;
      }
      case 'progress': {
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
            break;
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
        break;
      }
      case 'needs': {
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
        break;
      }
      case 'merged': {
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
                else { nextAsk[card.id] = true; answerFocus = card.id; }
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
        break;
      }
      case 'package_done': {
        head(box, card.abandoned ? 'Package stopped' : 'Package finished', 'green', card.title);
        const list = el('ul', 'package-shipped'); for (const item of card.shipped || []) list.appendChild(el('li', '', item)); box.appendChild(list);
        if (card.note) box.appendChild(prose('dim', card.note));
        break;
      }
      case 'done': {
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
        break;
      }
      case 'post_verify': {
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
        break;
      }
      case 'check': {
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
        break;
      }
      case 'artifact':
      case 'diagram': {
        const bar = el('div', 'diagram-bar');
        bar.appendChild(el('h3', '', card.title));
        const link = el('a', 'btn small', 'Open full size'); link.href = pictureHref(card); bar.appendChild(link);
        // A gallery row passes its own opener (version and row); any other plain mockup card opens as that one screen.
        if (card.format === 'mockup' && (popupFor || !owner)) link.addEventListener('click', (ev) => popupClick(ev, link, popupFor || (() => ({ card: card.id }))));
        box.appendChild(bar);
        // An archived thread's worktree is gone: the graph page draws the committed JSON the hub reads from the branch, read-only.
        if (thread().archived) {
          // archive_retained_worktree is the hub's verified retained checkout, or null when none is kept. Only then is the
          // branch label the whole truth; a retained checkout is named, and the old label stays for a hub that does not say.
          const retained = typeof thread().archive_retained_worktree === 'string' && thread().archive_retained_worktree ? thread().archive_retained_worktree : '';
          const note = el('p', 'dim diagram-note', retained ? 'Artifact kept in the retained checkout ' : 'Artifact kept on branch ' + (thread().branch || ''));
          if (retained) { note.appendChild(el('code', '', retained)); if (thread().branch) note.appendChild(document.createTextNode(' (branch ' + thread().branch + ')')); note.dataset.retained = 'true'; }
          box.appendChild(note);
        }
        window.WCDiagram.draw(card, box, { id: id, archived: thread().archived, worktree: planRoot(thread()) }, formCache);
        if (card.format === 'mockup') {
          if (Number.isFinite(card.width) && card.width > 0) {
            box.classList.add('card-mockup');
            box.style.setProperty('--mockup-w', card.width + 'px');
          }
          const m = box.querySelector('.mockup-box');
          if (m) bar.appendChild(spotButton(m, card, card.plan, card, card.width, card.height, card.title, owner));
        }
        break;
      }
      case 'image': {
        box.appendChild(el('h3', '', card.title));
        const shot = () => {
          const part = el('div', 'image-part');
          if (!sentAvailable(card)) { part.appendChild(el('p', 'dim', 'Image removed when the thread was archived')); return part; }
          const a = sentImageLink(el('a'), card); a.href = imageHref(card); const img = el('img', 'card-image'); img.src = sentUrl(card); img.alt = card.title; a.appendChild(img); part.appendChild(a);
          return part;
        };
        if (!card.mockup) { box.appendChild(shot().firstChild); break; }
        const pair = el('div', 'image-pair');
        const built = el('div', 'image-half'); built.appendChild(el('div', 'image-label', 'Built'));
        const bshot = shot(); built.appendChild(bshot);
        if (sentAvailable(card)) { const l = el('a', 'btn small', 'Open full size'); l.href = imageHref(card); built.appendChild(sentImageLink(l, card)); }
        const mock = el('div', 'image-half'); mock.appendChild(el('div', 'image-label', 'Mockup'));
        if (!thread().slug) mock.appendChild(el('p', 'dim', 'Mockup not found'));
        else {
          window.WCDiagram.mockup({ plan: thread().slug, artifact: card.mockup.artifact, graph: card.mockup.graph, width: card.mockup.width, height: card.mockup.height, title: 'Mockup: ' + card.title }, mock, { id: id, archived: thread().archived, worktree: planRoot(thread()) });
          const l = el('a', 'btn small', 'Open full size'); l.href = pictureHref(card);
          l.addEventListener('click', (ev) => popupClick(ev, l, () => {
            const x = 'image:' + card.id;
            return { card: x, descriptor: { id: x, format: 'mockup', title: card.title, plan: thread().slug, artifact: card.mockup.artifact, graph: card.mockup.graph, width: card.mockup.width, height: card.mockup.height, popup: { kind: 'image', card: card.id } },
              reopen: () => chatEl.querySelector('[data-card="' + CSS.escape(card.id) + '"] .image-half:last-child a.btn') };
          }));
          const m = mock.querySelector('.mockup-box');
          if (m) { const row = el('div', 'mockup-links'); row.append(l, spotButton(m, card, thread().slug, card.mockup, card.mockup.width, card.mockup.height, card.title)); mock.appendChild(row); }
          else mock.appendChild(l);
        }
        const halves = el('div', 'image-halves'); halves.append(built, mock); pair.appendChild(halves); box.appendChild(pair);
        break;
      }
      case 'file': {
        box.appendChild(el('h3', '', card.title));
        box.appendChild(el('p', 'dim', [card.name || card.file, humanSize(card.size)].filter(Boolean).join(' \u00b7 ')));
        if (!sentAvailable(card)) box.appendChild(el('p', 'dim', REMOVED));
        else {
          if (sentPreview(card)) { const p = el('a', 'btn small', 'Preview'); p.href = window.WCFilePreview.href(id, card.file); box.appendChild(p); }
          const d = el('a', 'btn small', 'Download'); d.href = sentUrl(card); d.setAttribute('download', card.name || card.file); box.appendChild(d); }
        break;
      }
      case 'stub': {
        if (card.adds_to) {
          head(box, card.duplicate ? 'Already a thread for this' : 'Added to another thread', '', card.target_title);
        } else head(box, 'Another thread', '', card.title);
        box.appendChild(prose('', card.summary));
        const a = el('div', 'actions');
        const link = el('a', 'btn primary', 'Go to it');
        link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(card.thread_id || '');
        a.appendChild(link); box.appendChild(a);
        break;
      }
      case 'sudo': {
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
        break;
      }
      case 'command': {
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
        break;
      }
      case 'private_secret': {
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
          break;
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
          break;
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
          break;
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
        break;
      }
      case 'lesson': {
        const snap = card.snapshot || {};
        const plural = LESSON_ROLE_PLURAL[card.for] || (card.for + 's');
        const verb = card.action === 'remove' ? 'Removed a lesson for ' : card.action === 'replace' ? 'Updated a lesson for ' : 'Saved a lesson for ';
        const marks = [];
        if (snap.provider) marks.push('only on ' + (PROVIDER_LABEL[snap.provider] || snap.provider));
        if (snap.project) marks.push('only in ' + keyName(snap.project));
        const line = el('p', 'lesson-line');
        line.appendChild(el('span', 'lesson-text', verb + plural + ': ' + (snap.text || '')));
        if (card.why) line.appendChild(el('span', 'lesson-why', card.why));
        for (const m of marks) line.appendChild(el('span', 'lesson-mark', m));
        const link = el('a', 'lesson-link', 'Open in Settings');
        link.href = '/wheelchair/app/settings#behavior/lessons/' + encodeURIComponent(card.for);
        line.appendChild(link);
        box.appendChild(line);
        break;
      }
      default:
        return null;
    }
    if (card.retracted_at || ['offer', 'question', 'reach', 'permit', 'approval'].includes(card.kind) || (card.kind === 'check' && Boolean(agentName(card.answered_by))) || card.kind === 'merged' || (card.kind === 'needs' && card.resolved_by)) {
      const t = answeredTag(card); if (t) box.appendChild(t);
    }
    if (cardErrors[card.id]) box.appendChild(el('div', 'card-error', (card.kind === 'sudo' || card.kind === 'command' || card.kind === 'private_secret' ? '' : 'Could not send: ') + cardErrors[card.id]));
    if (card.kind === 'command') {
      const error = box.querySelector(':scope > .card-error');
      const actions = box.querySelector(':scope > .actions');
      if (error && actions) box.insertBefore(error, actions);
    }
    if (frozen() && !isArtifact(card) && card.kind !== 'image') box.querySelectorAll('button, input, textarea, select').forEach((n) => { n.disabled = true; });
    return box;
  }

  function progressWords(card) {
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
  const roundName = (round) => 'Round ' + round.n + (round.title ? ': ' + round.title : '');
  const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  function nextRoundWords(next) {
    if (next.state === 'waiting') return next.reason ? sentence(next.reason) : 'Starts when the pull request merges';
    if (next.state === 'starting') return 'Starting';
    return next.state === 'restart' ? 'Restart the lead to begin' : 'Not started yet: ' + next.reason;
  }
  const deferredLabel = (card) => (card.mode !== 'two-part' ? 'Skipped for this proof of concept' : thread().package_of ? 'Saved for the follow-up' : 'Saved for later');
  const things = (n) => n + (n === 1 ? ' thing' : ' things');
  // The newest copy of a pinned card, with what only its pin says (a saved list's round).
  const pinnedCard = (pin) => ({ ...pin, ...(data.cards.find((c) => c.id === pin.id) || {}) });
  // The open lists, shown inside an open merged card and otherwise as their own pins.
  const savedLists = () => (data.pinned || []).filter((c) => c.kind === 'deferred' && c.saved).map(pinnedCard);
  const openMerged = () => !thread().archived && data.cards.some((c) => c.kind === 'merged' && !c.answered && !c.retracted_at);
  function savedListTitle(card) {
    const from = thread().round && card.round_number !== thread().round.n;
    return 'Saved for later: ' + things((card.bullets || []).length) + (from ? ' \u00b7 ' + roundName({ n: card.round_number, title: card.round_title }) : '');
  }
  function savedListWords(card) {
    if (card.saved === 'open') return 'Choose what to do with this list. Nothing starts until you decide.';
    return { next: 'In the next round', starting: 'Starting', started: 'Started as its own round', moved: 'Moved to a new thread', left: 'Left as it is' }[card.saved];
  }
  // Chosen, but its round has not begun: it can still be chosen again, moved or left.
  const choosable = (card) => card.saved === 'starting' && thread().round_start?.allowed && thread().next_round?.list !== card.id;
  function savedListActions(into, card) {
    const a = el('div', 'actions');
    if (card.saved === 'moved' && card.moved_to) {
      const link = el('a', 'btn small', 'Open the thread'); link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(card.moved_to); a.appendChild(link);
    } else if ((card.saved === 'open' || choosable(card)) && !thread().archived && !frozen() && !card.retracted_at) {
      const t = thread(); const busy = Boolean(pressing[card.id]);
      const send = (action) => press(live(card), action);
      if (t.next_round?.state === 'starting') into.appendChild(el('div', 'hint', 'This list can start after \u201c' + t.next_round.title + '\u201d.'));
      else if (t.round_start?.allowed && t.round_start.restart) into.appendChild(el('div', 'hint', sentence(t.round_start.restart)));
      else if (t.round_start?.allowed) a.appendChild(button('Start this next', 'primary', () => send('start-saved'), busy));
      else into.appendChild(el('div', 'hint', t.round_start?.busy ? 'This list can start after the round that is starting.' : 'This list can start after this round\u2019s pull request merges.'));
      a.appendChild(button('Move to a new thread', '', () => send('move-saved'), busy));
      a.appendChild(button('Leave it', '', () => send('leave-saved'), busy));
    }
    if (a.children.length) into.appendChild(a);
  }

  // One short label per pin, for the folded strip.
  function pinLabel(card) {
    if (card.kind === 'offer') return card.answered ? 'Planning offer' : 'Planning offer: needs you';
    if (card.kind === 'approval') return card.answered ? 'Plan approved' : 'Plan approved: needs you';
    if (card.kind === 'next_round') return 'Next round: ' + card.title;
    if (card.kind === 'deferred' && card.saved) return savedListTitle(card);
    if (card.kind === 'deferred') return deferredLabel(card) + ' · ' + (card.bullets || []).length + ((card.bullets || []).length === 1 ? ' thing' : ' things');
    if (card.kind === 'idea') {
      const n = (card.bullets || []).length;
      return 'Your idea · ' + n + (n === 1 ? ' thing' : ' things');
    }
    if (card.kind === 'progress') {
      if (card.stage === 'review' || card.stage === 'verify') {
        const words = progressWords(card);
        return words.label + ' · ' + words.text + (card.choice_waiting ? ': choice for you' : '');
      }
      return 'Building ' + card.done + ' of ' + card.total + (card.choice_waiting ? ': choice for you' : '');
    }
    return card.kind;
  }

  function renderPinned() {
    const prevList = pinnedEl.querySelector('.pin-list');
    const prevScrollTop = prevList ? prevList.scrollTop : 0;
    pinnedEl.textContent = '';
    const order = Object.fromEntries(PINNED_KINDS.map((kind, i) => [kind, i]));
    const pins = data.pinned.map(pinnedCard)
      .filter((c) => c.kind in order && sinceImport(c.created_at || c.at) && !(c.saved && openMerged())).sort((a, b) => order[a.kind] - order[b.kind]);
    pinnedEl.classList.toggle('folded', pinsFolded);
    const summary = packageSummaries.find(x => x.id === id);
    let roadmap = null;
    if (summary?.package) {
      roadmap = el('div', 'card package-roadmap'); const heading = el('div', 'package-roadmap-heading'); heading.append(el('h3', '', 'Roadmap'), el('span', 'dim', summary.package.items.filter(i => ['merged', 'archived'].includes(i.state)).length + ' of ' + summary.package.items.length + ' done')); roadmap.append(heading, el('div', 'dim', 'Members in roadmap order'));
      for (const [index, item] of summary.package.items.entries()) {
        const member = packageSummaries.find(x => x.id === item.thread_id);
        const state = item.state === 'waiting' ? 'Waiting on #' + item.waiting_on : ({not_started:'Not started', stopped:'Stopped', merged:'Merged', archived:'Archived', away:'On another machine'})[item.state] || (item.stage && ({idea:'Idea', planning:'Planning', review:'Review', ready:'Ready to build', building:'Building', verifying:'Verifying', verified:'Verified', awaiting_done:'Awaiting Done', done:'Done', merged:'Merged'}[item.stage] || item.stage)) || (member?.status ? (member.status.label || 'Not started') : member?.done_card ? 'Done' : packageStages[item.thread_id] || ({building:'Building', verifying:'Verifying', verified:'Verified'})[member?.progress_stage] || 'Idea');
        const row = el('div', 'package-roadmap-row' + (item.state === 'archived' ? ' package-roadmap-archived' : '')); const tone = state === 'Done' || state === 'Merged' ? 'good' : (state || '').startsWith('Waiting') ? 'warn' : ['Building', 'Planning', 'Review', 'Verifying', 'Verified', 'Awaiting Done'].includes(state) ? 'accent' : 'muted'; row.append(el('span', 'package-roadmap-number', String(index + 1).padStart(2, '0')), el('span', 'package-roadmap-title', item.title), el('span', 'package-roadmap-state ' + tone, state));
        if (item.thread_id) { const link = el('a', '', 'Open'); link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(item.thread_id); row.appendChild(link); } roadmap.appendChild(row);
      }
    }
    if (!pins.length && !roadmap) return;
    const bar = el('div', 'pin-bar');
    const label = el('span', 'pin-bar-label');
    label.appendChild(icon(ICON.pin, 12));
    const pinned = 'Pinned' + (thread().round ? ' · ' + roundName(thread().round) : '');
    label.appendChild(document.createTextNode(' ' + (pinsFolded ? [...(thread().round ? [pinned] : []), ...(roadmap ? ['Roadmap'] : []), ...pins.map(pinLabel)].join(' · ') : pinned)));
    const toggle = button(pinsFolded ? 'Show' : 'Hide', 'link pin-toggle', () => {
      pinsFolded = !pinsFolded;
      try { localStorage.setItem(PINS_KEY, pinsFolded ? '1' : '0'); } catch (e) { /* this page only */ }
      sigs.pinned = null; render();
    });
    toggle.setAttribute('aria-expanded', String(!pinsFolded));
    bar.append(label, toggle);
    pinnedEl.appendChild(bar);
    if (pinsFolded) return;
    if (roadmap) pinnedEl.appendChild(roadmap);
    const list = el('div', 'pin-list');
    for (const live of pins) { const n = renderCard(live, { inPinned: true }); if (n) list.appendChild(n); }
    pinnedEl.appendChild(list);
    list.scrollTop = prevScrollTop;
  }

  // The pinned strip sticks just under the thread header, whose height changes as it wraps;
  // the strip's own height and the composer's tell scrolling (a #card- link) where the open
  // middle of the screen is, so a card is never scrolled in underneath either.
  const composerEl = $('composer');
  function syncStickyHeights() {
    const root = document.documentElement.style;
    root.setProperty('--head-h', headEl.getBoundingClientRect().height + 'px');
    root.setProperty('--delegation-h', (delegationBarEl.hidden ? 0 : delegationBarEl.getBoundingClientRect().height) + 'px');
    root.setProperty('--dead-h', deadEl.getBoundingClientRect().height + 'px');
    root.setProperty('--pins-h', pinnedEl.getBoundingClientRect().height + 'px');
    root.setProperty('--composer-h', composerEl.getBoundingClientRect().height + 'px');
  }
  syncStickyHeights();
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(syncStickyHeights);
    for (const n of [headEl, delegationBarEl, deadEl, pinnedEl, composerEl]) ro.observe(n);
  } else window.addEventListener('resize', syncStickyHeights);

  async function stopDelegationFromBanner() {
    if (!id || delegationStopping) return;
    delegationStopping = true;
    delegationStopError = '';
    renderDelegationBar();
    try {
      const res = await fetch(T + '/project-lead-delegation/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
      delegationEpoch++;
      if (data?.thread) data.thread.project_lead_delegation = null;
      delegationStopping = false;
      renderDelegationBar();
      syncStickyHeights();
      await poll(true);
    } catch (e) {
      delegationStopping = false;
      delegationStopError = e.message;
      renderDelegationBar();
    }
  }
  function renderDelegationBar() {
    const t = data?.thread;
    const d = t && !t.project_lead && !t.assistant && t.project_lead_delegation?.status === 'active'
      ? t.project_lead_delegation
      : null;
    delegationBarEl.hidden = !d;
    delegationBarEl.textContent = '';
    if (!d) {
      delegationStopError = '';
      syncStickyHeights();
      return;
    }
    const inner = el('div', 'delegation-bar-inner');
    const info = el('div', 'delegation-info');
    const titleRow = el('div', 'delegation-title-row');
    const leadLink = el('a', 'delegation-lead');
    leadLink.href = '/wheelchair/app/thread?id=' + encodeURIComponent(d.project_lead_thread_id);
    const leadText = el('span', 'delegation-lead-text');
    leadText.append(document.createTextNode('Project lead is driving'), el('span', 'delegation-lead-phone', ' this thread'));
    leadLink.append(el('span', 'dotmark blue'), leadText);
    titleRow.append(leadLink, el('span', 'delegation-sep', '·'));
    const meta = el('div', 'delegation-meta');
    meta.append(el('span', 'delegation-target', 'Target: ' + (d.target_finish_label || '')));
    if (d.boundary_note) {
      meta.append(el('span', 'delegation-boundary', d.boundary_note));
    }
    if (delegationStopError) {
      meta.append(el('span', 'delegation-stop-error', delegationStopError));
    }
    info.append(titleRow, meta);
    const stopBtn = el('button', 'delegation-stop', delegationStopping ? 'Stopping…' : 'Stop handoff');
    stopBtn.type = 'button';
    stopBtn.disabled = delegationStopping;
    stopBtn.addEventListener('click', stopDelegationFromBanner);
    inner.append(info, stopBtn);
    delegationBarEl.append(inner);
    syncStickyHeights();
  }

  // One line above the pinned cards while the live lead is waiting for room or rate-limited.
  function clock(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? time : d.toLocaleDateString([], { weekday: 'short' }) + ' ' + time;
  }
  function waitingLine() {
    const lead = leads().filter((s) => s.live || s.status === 'waiting').pop();
    if (thread().restart_start_wait) return thread().restart_start_wait;
    if (thread().restart?.state === 'pending' && thread().restart.waiting_kind === 'start_problem') return thread().restart.waiting_reason || '';
    if (!lead) return '';
    if (lead.status === 'waiting' && lead.waiting_kind === 'start_problem') return lead.waiting_reason || '';
    if (lead.status === 'waiting' && lead.waiting_for_sign_in) return 'Waiting for sign-in';
    if (lead.status === 'waiting' && lead.waiting_until) {
      if (lead.waiting_reason && lead.waiting_reason.endsWith(' is left out in Settings')) return lead.waiting_reason + '. Turn it back on under Settings → AI providers.';
      if (lead.waiting_reason && lead.waiting_reason.endsWith('in Settings → Models')) return lead.waiting_reason + '.';
      // The provider the wait is pinned to, else the lead's, else the thread's; none set → room.
      const provider = [lead.waiting_provider, lead.provider, thread().provider].find((p) => PROVIDER_LABEL[p]);
      if (!provider) return 'Waiting for room, about ' + clock(lead.waiting_until);
      const label = PROVIDER_LABEL[provider];
      if (splitProviders.has(provider) || lead.waiting_quota_pool) {
        if (Number.isFinite(Date.parse(lead.waiting_blocked_until))) return 'Waiting for ' + label + ' to refill, about ' + clock(lead.waiting_blocked_until);
        if (Number.isFinite(Date.parse(lead.waiting_retry_at))) return 'Waiting for ' + label + '. Retrying about ' + clock(lead.waiting_retry_at) + '.';
        return lead.waiting_reason ? lead.waiting_reason.replace(/\.$/, '') + '.' : 'Waiting for ' + label + ' quota.';
      }
      return 'Waiting for ' + label + ' to refill, about ' + clock(lead.waiting_until);
    }
    if (lead.live && lead.limited_until && Date.parse(lead.limited_until) > Date.now()) {
      return 'Waiting for ' + ((accountNames && accountNames[lead.account]) || lead.account || 'the account') + ' to refill, about ' + clock(lead.limited_until);
    }
    return '';
  }
  async function loadAccountNames() {
    try {
      const res = await fetch(API + '/settings/account-names');
      if (!res.ok) return;
      const out = await res.json();
      accountNames = Object.fromEntries((out.accounts || []).map((a) => [a.id, a.display_name || a.name]));
      sigs.wait = null; refreshLocalDisplays();
    } catch (e) { accountNames = {}; }
  }
  function renderWait() {
    const lead = leads().at(-1);
    const lines = [[waitingLine(), ''], [lead?.note, 'dim'], [thread().first_start_waiting && lead?.queue?.some(q => q.source === 'user') ? 'Your message is saved and will be sent when a lead starts.' : '', 'dim']].filter(([text]) => text);
    waitEl.hidden = !lines.length;
    waitEl.textContent = '';
    for (const [text, cls] of lines) { if (waitEl.hasChildNodes()) waitEl.appendChild(document.createElement('br')); waitEl.appendChild(el('span', cls, text)); }
  }

  function selectingInChat() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const anchor = sel.anchorNode;
    const element = anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement;
    return chatEl.contains(anchor) && !element?.closest('.card');
  }
  document.addEventListener('selectionchange', () => { if (data && !selectingInChat()) render(); });

  function headSignature() {
    const t = thread();
    return JSON.stringify([t.status, t.round, t.round_number, t.package, t.assistant, t.project_lead, t.project_lead_retired, t.archived_by, t.title, t.lead_name, t.stub, t.archived, t.archive_status, t.archive_warnings, archiveBusy(), t.worktree, t.branch, t.slug, slug(), archiveAsk, exportAsk, t.export, t.handed_off, t.handoff_op, t.pr_url, t.cli, t.machine, t.sessions.map((x) => [x.name, x.live, x.transport, x.model, x.role, x.created_at]), t.verification, t.project_verification, t.effective_verification, t.verification_locked, verifySaving, verifyError, t.board, groupSaving, groupError, t.multi_repo && [t.multi_repo.name, t.multi_repo.primary, t.multi_repo.repos.map((r) => r.alias)], canSendNow() && activeTurn(), stoppingTurn, stopError, packageSummariesLoaded, Boolean(data.gallery), (t.multi_repo ? t.multi_repo.repos : [t]).map((r) => [r.default_branch, r.repository_default])]);
  }

  let noticeOpening = true;
  function resetCompactNotices() {
    sourceNotices = new Map();
    sourceNoticeRevealed = new Set();
    sourceNoticeLimit = 50;
    sourceNoticeRevision = null;
    sourceNoticeNext = 'start';
    sourceNoticeRequest = null;
    sourceNoticeVersion++;
  }
  async function syncCompactNotices(loadHistory = false) {
    const revision = compactLatest?.notice_revision;
    if (!revision || !compactView || sourceNoticeRequest) return;
    const opening = noticeOpening;
    const seen = window.WCNotices.seen(id);
    const needsDiscovery = () => sourceNoticeNext && (loadHistory ? !projectedNotices(compactView).remaining : ![...sourceNoticeRevealed].some((key) => !seen.has(key)));
    if (revision === sourceNoticeRevision && !needsDiscovery()) return;
    const request = { cutoff: compactView.cutoff };
    const current = () => sourceNoticeRequest === request && compactView?.cutoff === request.cutoff;
    sourceNoticeRequest = request;
    updateOlderButton();
    let changed = false;
    try {
      if (sourceNoticeRevision && sourceNoticeRevision !== revision) {
        const out = await compactPage('notice_since', sourceNoticeRevision);
        if (!current()) return;
        if (out.reset) {
          sourceNotices.clear();
          sourceNoticeRevealed.clear();
          sourceNoticeNext = 'start';
          changed = true;
        } else {
          for (const key of out.removed) { changed = sourceNotices.delete(key) || changed; sourceNoticeRevealed.delete(key); }
          for (const item of out.notices) { sourceNotices.set(item.id, item); if (!seen.has(item.id)) sourceNoticeRevealed.add(item.id); changed = true; }
          if (sourceNoticeNext) sourceNoticeNext = 'start';
        }
        sourceNoticeRevision = out.notice_revision;
      }
      while (needsDiscovery()) {
        const out = await compactPage('notice_page', sourceNoticeNext);
        if (!current()) return;
        if (out.reset) { sourceNoticeNext = 'start'; break; }
        sourceNoticeNext = out.next;
        sourceNoticeRevision = out.notice_revision;
        for (const item of out.notices) {
          sourceNotices.set(item.id, item);
          if (!seen.has(item.id)) sourceNoticeRevealed.add(item.id);
          changed = true;
        }
      }
      if (changed && current()) {
        sourceNoticeVersion++;
        installView(compactView);
        render({ keepPlace: !opening });
      }
      if (opening && current() && (changed || !sourceNoticeNext)) {
        noticeOpening = false;
        const first = window.WCNotices.first(id, chatEl);
        if (first && document.visibilityState === 'visible' && !location.hash) first.scrollIntoView({ block: 'center' });
        markVisibleNotices();
      }
    } catch (e) {
      // The next poll can retry an interrupted discovery or delta.
      if (loadHistory && current()) throw e;
    } finally {
      if (sourceNoticeRequest === request) { sourceNoticeRequest = null; updateOlderButton(); }
    }
  }
  function noticeViewportTop() {
    let top = 0;
    for (const node of [headEl, delegationBarEl, deadEl, pinnedEl]) if (node && !node.hidden) top = Math.max(top, node.getBoundingClientRect().bottom);
    return top;
  }
  function markVisibleNotices() {
    if (!data || !thread().assistant) return;
    const composer = $('composer'); const r = composer && !composer.hidden ? composer.getBoundingClientRect() : null;
    window.WCNotices.mark(id, chatEl, noticeViewportTop(), r && r.height ? Math.min(window.innerHeight, r.top) : window.innerHeight);
  }
  window.addEventListener('scroll', markVisibleNotices, { passive: true });
  window.addEventListener('resize', markVisibleNotices);
  document.addEventListener('visibilitychange', markVisibleNotices);
  function syncComposerControls() {
    const t = thread();
    const canSend = canSendNow();
    document.querySelectorAll('#chat .spot-btn').forEach((b) => { b.style.visibility = canSend ? '' : 'hidden'; });
    const credBlocked = syncComposerGuard();
    msgEl.disabled = !draftReady || !canSend || uploading;
    sendBtn.disabled = !draftReady || !canSend || uploading || credBlocked;
    $('attach').disabled = !draftReady || !canSend || uploading;
    const limit = leads().find(s => s.live && s.transport === 'native' && s.native_limit)?.native_limit;
    $('native-limit').hidden = !limit || !!limit.context;
    if (limit && !limit.context) $('native-limit-reason').textContent = limit.authentication
      ? 'The provider rejected this sign-in. Check the account before resuming.'
      : 'The provider stopped this turn at a usage limit. Resume when capacity returns.';
    $('native-handoff').hidden = !limit?.context;
    $('native-resume').dataset.key = limit?.key || '';
    if (!reviewingLead()) { clearReview(); $('native-status').hidden = true; }
    const messageLabel = t.assistant ? 'Message the assistant' : t.project_lead ? 'Message the project lead' : 'Message the lead';
    document.querySelector('label[for=msg]').textContent = messageLabel;
    msgEl.placeholder = (canSend && credBlocked) ? 'Draft paused before sending…' : canSend ? (t.base_problem ? 'Message will be held until the thread starts' : t.restart_pending ? 'Message will queue until the new lead is ready' : messageLabel) : (t.archived ? 'Archived' : t.restart_pending ? 'Restarting lead…' : 'No live lead');
  }
  function syncQueuedNote() {
    if (!data) return;
    const t = thread();
    // The native message bubble already shows queued/sending. Keep actionable
    // delivery warnings and follow updates without adding a row for each send.
    const lead = leadSession();
    const quiet = lead?.transport === 'native' && !lead.delivery?.retry_token && !t.restart_pending
      && lead.live && !lead.native_limit && (!lead.delivery || lead.delivery.state === 'working');
    const queuedTotal = quiet ? 0 : Math.max(data.queued, pending.filter((p) => !p.sent).length);
    const followUpdate = followUpdateOf();
    const hasFollowStatus = Boolean(!t.archived && followUpdate && (followUpdate.text || followUpdate.resume_chat));
    queuedNote.hidden = (queuedTotal === 0 && !hasFollowStatus) || Boolean(t.archived);
    renderDeliveryNote(t, queuedTotal, followUpdate);
  }
  function refreshLocalDisplays() {
    if (!data) return;
    const place = chatPlace();
    const waitChanged = sync('wait', [waitingLine(), accountNames, thread().sessions, thread().first_start_waiting], renderWait);
    syncComposerControls();
    if (waitChanged) restorePlace(place);
    markVisibleNotices();
    syncJump();
  }
  function render({ keepPlace = false, skipChat = false } = {}) {
    if (!data) return;
    const previousSticky = [sigs.head, sigs.dead, sigs.pinned];
    // Recorded before the banners and pins above the chat change, so the chat can be put back.
    const place = chatPlace();
    const t = thread();
    renderHandoff();
    syncHelpers();
    // Re-read on load, on each new card (the thread may have gained commits) and when the page comes back into view.
    const lastCard = data.cards.length ? data.cards[data.cards.length - 1].id : null;
    if (special(t)) { /* a conversation thread has no copy panel */ }
    else if (isMulti(t)) { /* Try is off: nothing to read */ }
    else if (!copy.started) { copy.started = true; copy.lastCard = lastCard; copyLoad(); }
    else if (lastCard !== copy.lastCard) { copy.lastCard = lastCard; copyFresh(); }
    sync('copy', [t.archived, t.project, t.machine, isMulti(t) && [t.multi_repo.name, filesCount()]], renderCopy);
    const wasSpecial = document.body.classList.contains('assistant-thread');
    const isSpecial = special(t);
    const nextPersonalAssistant = Boolean(t.assistant);
    document.body.classList.toggle('assistant-thread', isSpecial);
    document.body.classList.toggle('personal-assistant-thread', nextPersonalAssistant);
    if (nextPersonalAssistant !== isPersonalAssistant) {
      isPersonalAssistant = nextPersonalAssistant;
      applyListCollapsed(isPersonalAssistant ? false : listCollapsed);
    }
    if (wasSpecial !== isSpecial) sizeMsg();
    document.title = titleOf(t) + ' - thread';
    moveMergedConfirmToHeader();
    const headSig = headSignature();
    if (sigs.head !== headSig) {
      // Redrawing would close an open Verification picker or cancel a click in #head: wait until pointer/focus settles.
      if (groupFocused() || holdingMenuAction() || (!verifySaving && (pointerDownInHead || (document.activeElement && document.activeElement.id === 'verification')))) headDirty = true;
      else { sigs.head = headSig; renderHead(); }
    }
    if (!skipChat) sync('files', [planRoot(t), slug(), t.archived, data.cards.filter(isArtifact), data.documents, data.earlier_rounds, t.round, t.machine, t.imported && t.imported.at, data.cards.filter((c) => c.kind === 'file' || c.kind === 'image').map((c) => [c.id, c.title, c.file, c.name, c.size, c.retracted_at, c.created_at]), t.kept_files, t.archive_available_files, t.archive_retained_worktree, (data.asides || []).map((a) => [a.id, a.anchor && a.anchor.quote, a.graphs])], renderFiles);
    if (stubEditing && !canEditStub(t)) {
      stubEditGen++;
      if (stubDirty()) stubRecovery = { reason: 'This stub can no longer be edited because it was started, archived, or handed off. Your unsaved edits are below.', title: stubDraft.title, text: stubDraft.text };
      stubEditing = false; stubSaving = false; stubEditError = ''; stubConflict = null; sigs.stub = null;
    }
    if (!stubEditing && !(stubRecovery && !stubEl.hidden && stubEl.querySelector('[readonly]'))) {
      sync('stub', [t.stub, t.sessions.length, t.archived, frozen(), Boolean(t.package_of), t.depends_on_parent, t.ready, Boolean(t.saving_files), t.title, t.context, t.parent_pr_url, Boolean(stubRecovery)], renderStub);
    }
    renderBaseProblem();
    sync('wait', [waitingLine(), accountNames, thread().sessions, thread().first_start_waiting], renderWait);
    const followUpdate = followUpdateOf();
    sync('delegation', [t.project_lead, t.assistant, t.project_lead_delegation, delegationStopping, delegationStopError], renderDelegationBar);
    sync('dead', [t.sessions.map((s) => [s.name, s.live, s.status, s.error]), t.first_start_waiting, t.restart_start_wait, t.archived, t.handed_off, t.handoff_op, Boolean(t.restart_pending), t.imported, startError, t.base_problem, baseRetrying, t.lead_start_error && t.lead_start_error.message, followUpdate?.resume_chat, followUpdate?.state, data.cards.filter(c => c.reason === 'lead_restart'), pressing, archiveBusy()], renderDead);
    sync('pinned', [openMerged(), t.round, t.round_start, t.next_round, pressing, data.pinned, data.cards.map((c) => [c.answered, c.answered_value, c.answered_by, c.retracted_at]), ideaOpen, deferredOpen, progressOpen, gapProgressOpen, pinnedGapDetails, pinsFolded, cardErrors, t.handed_off, t.handoff_op, t.imported], renderPinned);
    const nearBottom = place.near;
    let changed = false;
    if (!skipChat) {
      updateGallery();
      updateOverlay();
      const leadNow = leadSession();
      // Preserve chat text selections until they clear. A double click can select a card's
      // text while submitting it, and that card still needs to show the saved answer.
      prunePrivateSecretForms();
      schedulePrivateEntryExpiry();
      const chatContent = data._rows ? [timelineVersion, sourceNoticeVersion] : data.items;
      const chatSig = JSON.stringify([chatContent, pending, leads().map((s) => [s.name, s.queue]), takingBack, leadNow && [leadNow.queue, leadNow.ready, leadNow.permission_open, leadNow.needs_open, leadNow.limited_until, leadNow.delivery?.state], sendingNow, slug(), t.archived, t.archive_status, t.archive_warnings, t.archived_queue, t.project_lead_retired, t.retired_cancelled, archiveBusy(), t.handed_off, t.handoff_op, Boolean(t.restart_pending), Boolean(t.restart_send_now_blocked), Boolean(followUpdateOf()?.blocks_send_now), t.imported, t.round_start, t.next_round, t.kept_files, t.archive_available_files, t.archive_retained_worktree, data.cards, gallerySignature(), data.cards.filter((c) => c.kind === 'post_verify').map((c) => [c.state, c.answered, c.retracted_at, Boolean(pressing[c.id])]), data.cards.filter((c) => c.kind === 'private_secret').map((c) => [c.id, isEligiblePrivateRequest(c)]), data.pinned.map((c) => c.id), pinsFolded, ideaOpen, deferredOpen, chatProgressOpen, chatGapProgressOpen, chatGapDetails, cardErrors, declining, commandAsk, commandSending, Object.entries(privateSecretForms).map(([id, f]) => [id, f.mode, f.error, f.openedRaw]), privateEntryStorageRev, privateEntryExpiryTick, data.cards.filter((c) => c.prs).map((c) => [...mergedRepos(c)]), t.pr_states, groupNamesRead, data.comparison_rows, data.comparison_card_ids]);
      // An import moving the cutoff (or a hand-off starting) must not wait for the selection:
      // what came before the import has to leave the chat at once.
      const cutoff = JSON.stringify([t.imported && t.imported.at, Boolean(t.handed_off)]);
      if (sigs.chat !== chatSig && (!selectingInChat() || sigs.chatCutoff !== cutoff)) { sigs.chat = chatSig; sigs.chatCutoff = cutoff; changed = renderChat() || changed; }
      else if (sigs.chat !== chatSig) { syncDeferredPrivateSecretCards(); }
    }
    const workingEl = $('working');
    const deliveryState = leadSession()?.delivery?.state;
    const working = !t.archived && (deliveryState ? deliveryState === 'working' : leadWorking());
    const workingText = workingLabel(t);
    if ($('working-label').textContent !== workingText) { $('working-label').textContent = workingText; workingEl.setAttribute('aria-label', workingText); }
    if (workingEl.hidden === working) { workingEl.hidden = !working; if (working && nearBottom) changed = true; }
    placeIds();
    if (special(t)) rememberSeen();
    if (window.WCAside && !special(t)) window.WCAside.update(data, changed);
    // Measure after the chat DOM is updated, so Firefox sees one layout for the
    // sticky offsets and scroll restoration. Overlays still get this render's offsets.
    if (sigs.head !== previousSticky[0] || sigs.dead !== previousSticky[1] || sigs.pinned !== previousSticky[2]) syncStickyHeights();
    if (changed && nearBottom && !keepPlace) window.scrollTo(0, document.body.scrollHeight);
    else restorePlace(place);
    if (noticeOpening && t.assistant && !data._rows) { const first = window.WCNotices.first(id, chatEl); if (first && first.getBoundingClientRect().top < noticeViewportTop()) first.scrollIntoView({ block: 'center' }); noticeOpening = false; }
    markVisibleNotices();
    // Spot-comment buttons follow the composer's eligibility in place (never part of a card's signature).
    syncComposerControls();
    const decision = t.archived || frozen() ? null : (data._activeCards || data.cards).findLast(isOpenDecision);
    decisionId = decision?.id;
    syncJump();
    syncQueuedNote();
  }

  // The newest chat item this page has shown, for the pop-up's unread dot. Only moves forward.
  function rememberSeen() {
    const newest = [...data.items.filter((i) => !window.WCNotices.isSourceNotice(i)).map((i) => (thread().assistant && i.type === 'peer' && Date.parse(i.last_at) > Date.parse(i.at) ? i.last_at : i.at)), ...data.cards.map((c) => c.at || c.created_at)].filter((x) => Number.isFinite(Date.parse(x))).sort((a, b) => Date.parse(a) - Date.parse(b)).pop();
    if (!newest) return;
    try {
      const key = 'wc-seen:' + id;   // the pop-up reads the same key
      const old = Date.parse(localStorage.getItem(key));
      if (!(old >= Date.parse(newest))) localStorage.setItem(key, new Date(newest).toISOString());
    } catch (e) { /* storage blocked */ }
  }

  const chatEtags = {};
  function relatedPackageIds(t, list) {
    const ids = new Set([id]);
    if (t.package_of) ids.add(t.package_of);
    if (t.package && Array.isArray(t.package.items)) {
      for (const item of t.package.items) {
        const tid = item && (item.thread_id || item.thread);
        if (tid) ids.add(tid);
      }
    }
    for (const x of list || []) {
      if (x.id === id && x.package && Array.isArray(x.package.items)) {
        for (const item of x.package.items) {
          const tid = item && (item.thread_id || item.thread);
          if (tid) ids.add(tid);
        }
      }
      if (x.id === t.package_of || x.package_of === id) ids.add(x.id);
    }
    return ids;
  }
  function pickRelatedStages(stages, relIds) {
    const out = {};
    for (const tid of [...relIds].sort()) if (tid in stages) out[tid] = stages[tid];
    return out;
  }
  async function refreshPackageInfo(t, renderOnChange) {
    if (!(t.package || t.package_of)) return;
    if (!packageSummariesLoading) {
      packageSummariesLoading = true;
      fetch(API + '/threads?view=list').then(async (summaryResponse) => {
        if (!summaryResponse.ok) { packageSummariesLoading = false; return; }
        const next = (await summaryResponse.json()).threads || [];
        const relIds = new Set([...relatedPackageIds(t, packageSummaries), ...relatedPackageIds(t, next)]);
        const related = (list) => (list || []).filter((x) => relIds.has(x.id));
        const changed = JSON.stringify(related(next)) !== JSON.stringify(related(packageSummaries)) || !packageSummariesLoaded;
        packageSummaries = next;
        packageSummariesLoaded = true;
        packageSummariesLoading = false;
        if (changed) {
          sigs.head = null; sigs.pinned = null;
          if (data) render({ skipChat: true });
        }
      }).catch(() => { packageSummariesLoading = false; /* keep the last package data; the next poll retries */ });
    }
    try {
      const featureResponse = await fetch(API + '/features');
      if (featureResponse.ok) {
        const features = await featureResponse.json();
        const nextStages = {};
        for (const key of ['idea', 'planning', 'review', 'ready', 'building', 'verifying', 'done']) {
          for (const f of features[key] || []) nextStages[f.id] = f.label || (key === 'ready' ? 'Ready to build' : key[0].toUpperCase() + key.slice(1));
        }
        const relIds = relatedPackageIds(t, packageSummaries);
        const stagesChanged = JSON.stringify(pickRelatedStages(packageStages, relIds)) !== JSON.stringify(pickRelatedStages(nextStages, relIds));
        packageStages = nextStages;
        if (stagesChanged) {
          sigs.pinned = null;
          if (renderOnChange && data) render({ skipChat: true });
        }
      }
    } catch { /* keep the last package data; the next poll retries */ }
  }
  let pollInFlight = null;
  let reviewing = false, deciding = false, reviewKey = null, reviewHelper = null;
  function reviewingLead() {
    return data && !thread().archived && leads().find(s => s.live && s.transport === 'native'
      && (s.native_runtime?.capabilities?.includes('answer') || thread().sessions.some(child => child.live && !child.finished && child.turn_ended === false
        && child.role !== 'lead' && child.transport === 'native' && child.native_runtime?.capabilities?.includes('answer')))
      && !s.native_turn?.stopping);
  }
  function clearReview() {
    reviewKey = reviewHelper = null;
    $('native-command').textContent = '';
    $('native-review').hidden = true;
  }
  async function refreshReview() {
    const lead = reviewingLead();
    if (!lead) {
      $('native-status').hidden = true;
      clearReview();
      return;
    }
    if (reviewing || deciding || document.hidden) return;
    reviewing = true;
    try {
      const response = await fetch(T + '/native-review', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw Error();
      const { work, commands, review } = await response.json();
      if (reviewingLead()?.name !== lead.name || deciding) return;
      $('native-status').hidden = !review && !['manual', 'manual_ended', 'pausing', 'blocked'].includes(work);
      const labels = { manual: 'Manual control · messages queued', manual_ended: 'Waiting for local return · messages queued',
        pausing: 'Pausing for manual control', starting: 'Connecting', settled: 'Idle', idle: 'Idle' };
      const label = labels[work] || (review ? 'Waiting for your decision' : work === 'blocked' ? 'Waiting for command confirmation' : commands ? 'Running a command' : 'Working');
      const agent = review?.helper ? thread().sessions.find(s => s.name === review.helper && s.live && s.role !== 'lead') : lead;
      if (!agent) { $('native-status').hidden = true; return clearReview(); }
      $('native-work').textContent = review ? (review.helper ? agent.role + ' requests permission' : '') : label;
      if (!review) return clearReview();
      if (review.key !== reviewKey) {
        reviewKey = review.key;
        reviewHelper = review.helper || null;
        const tool = review.kind === 'tool';
        const titles = {
          'Wheelchair tool wheelchair_session_list()': 'Allow the agent to list sessions in this thread?',
          'Wheelchair tool wheelchair_leads()': 'Allow the agent to list thread leads on this machine, including other projects?',
          'Wheelchair tool wheelchair_session_history()': 'Allow the agent to read recent history in this thread?',
          'Wheelchair tool wheelchair_read_context()': 'Allow the agent to read a page of its handoff?',
          'Wheelchair tool wheelchair_ack_context()': 'Allow the agent to confirm it received its handoff?',
          'Wheelchair tool wheelchair_read_attachment()': 'Allow the agent to read an attached file or image in this thread?',
        };
        const title = tool && Object.hasOwn(titles, review.command) && titles[review.command];
        $('native-review-title').textContent = title || (tool ? 'Allow this Wheelchair tool once?' : 'Allow this command outside the read-only sandbox?');
        $('native-details').open = !title;
        $('native-command').textContent = (review.helper ? review.helper + '\n' : '') + 'Directory: ' + review.cwd + (tool ? '\nTool: ' : '\nCommand: ') + review.command;
        $('native-review').hidden = false;
        $('native-deny').disabled = $('native-allow').disabled = false;
      }
    } catch {
      if (reviewingLead()?.name !== lead.name || deciding) return;
      clearReview();
      $('native-status').hidden = true;
    } finally { reviewing = false; }
  }
  for (const decision of ['deny', 'allow']) {
    $('native-' + decision).addEventListener('click', async () => {
      if (!reviewKey || deciding || !reviewingLead()) return;
      deciding = true;
      $('native-deny').disabled = $('native-allow').disabled = true;
      try { await post(T + '/native-review', { key: reviewKey, decision, ...(reviewHelper && { helper: reviewHelper }) }); }
      catch (error) { showError(error.message); }
      finally { clearReview(); deciding = false; void poll(true); }
    });
  }
  async function poll(force = false) {
    if (pollInFlight) {
      if (!force) return false;
      await pollInFlight;
      return poll(true);
    }
    void refreshReview();
    pollInFlight = fetchChat();
    try { return await pollInFlight; } finally { pollInFlight = null; }
  }
  async function fetchChat() {
    const seq = verifySeq, groupStart = groupSeq, refreshAtStart = commandRefreshSeq, archiveStart = archiveEpoch, delegationStart = delegationEpoch;
    try {
      const sentEtag = data && chatEtags[id] ? chatEtags[id] : null;
      const headers = {};
      if (sentEtag) headers['If-None-Match'] = sentEtag;
      const params = new URLSearchParams({ compact: '1' });
      const pendingIds = [...new Set(pending.map((p) => p.id).filter(Boolean))].sort().slice(0, 100);
      if (pendingIds.length) params.set('pending', pendingIds.join(','));
      const pendingTimes = [...new Set(pending.filter((p) => !p.id && p.at).map((p) => p.at))].sort().slice(0, 100 - pendingIds.length);
      if (pendingTimes.length) params.set('pending_at', pendingTimes.join(','));
      const res = await fetch(T + '/chat?' + params, Object.keys(headers).length ? { headers } : undefined);
      // An Archive was accepted while this read was out: it may predate it (200, 304 or a page), so the forced poll reads again.
      if (archiveStart !== archiveEpoch || delegationStart !== delegationEpoch) return false;
      if (res.status === 304) {
        if (data && (verifySaving || seq !== verifySeq || groupSaving || groupStart !== groupSeq)) return false;
        const etag = res.headers.get('etag');
        if (!sentEtag || !data || (etag && etag !== sentEtag)) {
          if (chatEtags[id] === sentEtag) delete chatEtags[id];
          throw new Error('http 304');
        }
        await refreshPackageInfo(data.thread, true);
        if (verifySaving || seq !== verifySeq || groupSaving || groupStart !== groupSeq || archiveStart !== archiveEpoch || delegationStart !== delegationEpoch) return false;
        showError('');
        const cleared = clearCoveredCommandRefreshes(refreshAtStart);
        if (cleared.length) refreshCommandCards(cleared);
        refreshLocalDisplays();
        if (thread().project_lead) {
          if (!draftReady) await initDraftForThread();
          else void reconcilePlPending();
        }
        void syncCompactNotices();
        if (reconcileArchiveRequest() === 'retry') void sendArchive(archiveRequest);
        return true;
      }
      const out = await res.json().catch(() => ({}));
      if (archiveStart !== archiveEpoch || delegationStart !== delegationEpoch) return false;
      if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
      // Read before or during a verification change: the next poll has the newer value.
      if (data && (verifySaving || seq !== verifySeq || groupSaving || groupStart !== groupSeq)) return false;
      await refreshPackageInfo(out.thread, false);
      if (data && (verifySaving || seq !== verifySeq || groupSaving || groupStart !== groupSeq)) return false;
      if (archiveStart !== archiveEpoch || delegationStart !== delegationEpoch) return false;
      const etag = res.headers.get('etag');
      if (out.page && Array.isArray(out.page.rows)) {
        const latest = pageView(out), previous = compactView;
        const followingBottom = !compactBehind && chatPlace().near;
        compactLatest = out;
        if (!previous || previous.cutoff !== latest.cutoff) {
          if (previous) { navigationToken++; invalidateSearch(); searchResults.replaceChildren(); searchMessage('The thread changed. Search again.', true); }
          supersedeView();
          resetCompactNotices();
          noticeOpening = true;
          installView(latest);
        }
        else if (previous.revision !== latest.revision) {
          const reconcileEpoch = supersedeView();
          if (followingBottom && !joinLatest(previous, latest)) installView(latest);
          else {
            const refreshed = await refreshInterval(previous, out, reconcileEpoch);
            if (reconcileEpoch !== viewEpoch || refreshed === false || archiveStart !== archiveEpoch || delegationStart !== delegationEpoch) return false;
            installView(refreshed ? joinLatest(refreshed, latest) || refreshed : latest);
          }
        } else {
          const joined = joinLatest(previous, latest);
          if (joined) installView(joined);
          else if (followingBottom) { supersedeView(); installView(latest); }
          else installView(previous);
        }
      } else {
        if (compactView) navigationToken++;
        supersedeView();
        if (compactView) resetCompactNotices();
        compactView = compactLatest = null;
        compactBehind = false;
        // Exact imported messages that replies point at come beside the items by time, each under its own row key.
        if (out.mockup_history_rows?.length && Array.isArray(out.items)) {
          const have = new Set(out.items.map((i) => i.id).filter(Boolean));
          const extra = out.mockup_history_rows.filter((r) => !have.has(r.item.id)).map((r) => ({ ...r.item, _rowKey: r.key }));
          if (extra.length) out.items = [...out.items, ...extra].sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
        }
        data = withArchiveFloor(out);
        updateOlderButton();
      }
      if (etag) chatEtags[id] = etag; else delete chatEtags[id];
      if (!draftReady) await initDraftForThread();
      if (thread().project_lead && draftReady) void reconcilePlPending();
      const waiting = waitingEntries();
      for (const [key, rec] of pendingRecoveries) {
        const matched = (data.taken_back || []).some((tb) => rec.id ? tb.id === rec.id : tb.at === rec.at);
        if (matched) {
          pendingRecoveries.delete(key); removePending(rec); restoreTakenBack(rec.text, key);
          showTakeBackNote('Taken back — text is back in the input box.');
        } else if (!waiting.some((q) => rec.id ? q.id === rec.id : q.at === rec.at)) {
          pendingRecoveries.delete(key); showTakeBackNote('That message was already sent to the lead.');
        } else if (!takingBack[key]) showTakeBackNote('Still checking whether that message was taken back…');
      }
      pending = pending.filter((p) => p.sent || !(data.taken_back || []).some((tb) => tb.id && tb.id === p.id));
      for (const card of data.cards) {
        if (card.kind === 'post_verify' && (card.state !== 'running' || card.retracted_at)) { delete pressing[card.id]; delete cardErrors[card.id]; }
      }
      showError('');
      clearCoveredCommandRefreshes(refreshAtStart);
      for (const c of data.cards) if (c.kind === 'command' && !['waiting', 'starting', 'running'].includes(c.state)) delete cardErrors[c.id];
      const key = out.thread.handed_off && JSON.stringify(out.thread.handed_off);
      if (key && key !== handoffKey) {
        try { const response = await fetch(T + '/handoff'); const state = await response.json(); if (!response.ok) throw new Error(state.detail || state.error || 'http ' + response.status); handoffState = state; handoffKey = key; } catch (e) { handoffState = { state: 'inspect-failed', at: out.thread.handed_off.at }; handoffKey = key; }
      } else if (!key) { handoffState = null; handoffKey = null; }
      const archiveNext = reconcileArchiveRequest();
      render();
      if (out.thread.project_lead && (followsOpen || followsLoaded)) void loadFollows();
      if (archiveNext === 'retry') void sendArchive(archiveRequest);
      if (initialHash) { initialHash = false; followChatHash(); }
      void syncCompactNotices();
      return true;
    } catch (e) { showError('Could not load the thread: ' + e.message); return false; }
  }

  const fileInput = $('attachment-input');
  const chips = $('attachments');
  const attachmentError = $('attachment-error');
  const DRAFT_FILES_KEY = id ? 'wc-draft-files:thread:' + id : '';
  let draftFilesLoaded = false;
  function saveDraftFiles() {
    if (!DRAFT_FILES_KEY) return;
    try { const saved = attachments.filter((a) => a.uploaded); if (saved.length) localStorage.setItem(DRAFT_FILES_KEY, JSON.stringify(saved)); else localStorage.removeItem(DRAFT_FILES_KEY); } catch (e) { /* this page only */ }
  }
  function loadDraftFiles() {
    draftFilesLoaded = true;
    if (special(thread()) || thread().archived || !DRAFT_FILES_KEY) return;
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_FILES_KEY) || '[]');
      if (Array.isArray(saved)) attachments = saved.filter((a) => a && a.uploaded === true && typeof a.path === 'string' && a.path && typeof a.file === 'string' && a.file && typeof a.name === 'string' && a.name);
    } catch (e) { /* invalid or unavailable storage */ }
    renderAttachments();
  }
  function renderAttachments() {
    chips.textContent = '';
    if (data && thread().project_lead) {
      attachments.forEach((entry) => {
        const uploaded = Boolean(entry.ref);
        const fileObj = entry.file;
        const fileName = uploaded ? (entry.ref.file || '') : (fileObj?.name || '');
        const displayName = uploaded ? (entry.ref.name || fileName) : fileName;
        const chip = el('span', 'attachment-chip');
        if (plUploadingId === entry.id) chip.classList.add('uploading');
        else if (plFailedIds.has(entry.id)) chip.classList.add('failed');
        if (uploaded && /^[0-9]+-[A-Za-z0-9._-]+$/.test(fileName) && /\.(png|jpe?g|gif|webp)$/i.test(fileName) && !thread().archived) {
          const img = el('img', 'attachment-thumb'); img.alt = ''; img.src = T + '/files/' + encodeURIComponent(fileName); chip.appendChild(img);
        } else if (!uploaded && fileObj && /^image\/(png|jpeg|gif|webp)$/.test(fileObj.type)) {
          const img = el('img', 'attachment-thumb'); img.alt = ''; chip.appendChild(img);
          const reader = new FileReader(); reader.onload = () => { img.src = reader.result; }; reader.readAsDataURL(fileObj);
        }
        const size = fileObj ? (fileObj.size < 1024 ? fileObj.size + ' B' : fileObj.size < 1048576 ? (fileObj.size / 1024).toFixed(1) + ' KB' : (fileObj.size / 1048576).toFixed(1) + ' MB') : '';
        chip.appendChild(el('span', '', uploaded ? displayName : displayName + ' · ' + size));
        if (plUploadingId === entry.id) chip.appendChild(el('span', 'attachment-status', 'Uploading…'));
        else if (plFailedIds.has(entry.id)) chip.appendChild(el('span', 'attachment-status failed', 'Failed'));
        const remove = button('×', 'attachment-remove', () => {
          if (uploading || !plStore) return;
          plFailedIds.delete(entry.id);
          void plStore.remove(entry.id).then((snap) => applyPlSnapshot(snap));
        });
        remove.disabled = uploading;
        remove.setAttribute('aria-label', 'Remove ' + displayName); chip.appendChild(remove); chips.appendChild(chip);
      });
      return;
    }
    attachments.forEach((file, i) => {
      const chip = el('span', 'attachment-chip');
      if (file.uploaded && /^[0-9]+-[A-Za-z0-9._-]+$/.test(file.file) && /\.(png|jpe?g|gif|webp)$/i.test(file.file) && !thread().archived) {
        const img = el('img', 'attachment-thumb'); img.alt = ''; img.src = T + '/files/' + encodeURIComponent(file.file); chip.appendChild(img);
      } else if (!file.uploaded && /^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
        // A data: URL, since the page's content policy allows data: images and not blob: ones.
        const img = el('img', 'attachment-thumb'); img.alt = ''; chip.appendChild(img);
        const reader = new FileReader(); reader.onload = () => { img.src = reader.result; }; reader.readAsDataURL(file);
      }
      const size = file.size < 1024 ? file.size + ' B' : file.size < 1048576 ? (file.size / 1024).toFixed(1) + ' KB' : (file.size / 1048576).toFixed(1) + ' MB';
      chip.appendChild(el('span', '', file.uploaded ? file.name : file.name + ' · ' + size));
      const remove = button('×', 'attachment-remove', () => { if (uploading) return; attachments.splice(i, 1); saveDraftFiles(); renderAttachments(); });
      remove.disabled = uploading;
      remove.setAttribute('aria-label', 'Remove ' + file.name); chip.appendChild(remove); chips.appendChild(chip);
    });
  }
  async function addFiles(files, pasted) {
    if (data && thread().assistant) return;
    if (!draftReady || uploading) return;
    const errors = [];
    const accepted = [];
    for (let file of files) {
      if (hasCredential(file.name)) {
        errors.push('Remove the credential from the attachment name before uploading.');
        continue;
      }
      if (pasted && file.type.startsWith('image/') && (!file.name || /^image\.[a-z0-9]+$/i.test(file.name))) {
        const d = new Date(); const pad = (n) => String(n).padStart(2, '0');
        const stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
        const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' })[file.type] || file.type.slice(6).replace(/[^a-z0-9]/gi, '') || 'bin';
        file = new File([file], 'pasted-' + stamp + '.' + ext, { type: file.type });
      }
      if (file.size > 25 * 1024 * 1024) errors.push(file.name + ' is over 25 MB'); else accepted.push(file);
    }
    if (data && thread().project_lead && plStore) {
      let snap = plSnap;
      for (const file of accepted) snap = await plStore.add({ id: newEntryId(), file });
      attachmentError.textContent = errors.join(' · ');
      if (accepted.length && snap) applyPlSnapshot(snap);
      return;
    }
    attachments.push(...accepted);
    attachmentError.textContent = errors.join(' · '); renderAttachments();
  }
  $('attach').addEventListener('click', () => { if (draftReady && !uploading && !(data && thread().assistant)) fileInput.click(); });
  fileInput.addEventListener('change', () => { void addFiles(fileInput.files, false); fileInput.value = ''; });
  // Enter sends and Shift+Enter starts a new line, when this browser's Settings switch is on.
  // Unset, it is on for a mouse-and-keyboard device and off for a touch one (no Shift+Enter there).
  function enterSends() {
    let v = null; try { v = localStorage.getItem('enter-sends'); } catch (e) { /* default below */ }
    if (v === '1' || v === '0') return v === '1';
    return !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  }
  msgEl.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing || ev.keyCode === 229 || !enterSends()) return;
    ev.preventDefault(); composerEl.requestSubmit();
  });
  msgEl.addEventListener('paste', (ev) => { if (draftReady && data && data.thread && !data.thread.assistant && ev.clipboardData && ev.clipboardData.files.length) { ev.preventDefault(); void addFiles(ev.clipboardData.files, true); } });
  composerEl.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('Files')) ev.preventDefault(); });
  composerEl.addEventListener('drop', (ev) => { if (ev.dataTransfer.files.length) { ev.preventDefault(); if (draftReady && data && data.thread && !data.thread.assistant) void addFiles(ev.dataTransfer.files, false); } });
  $('native-resume').addEventListener('click', async () => {
    const button = $('native-resume');
    if (!button.dataset.key || button.disabled) return;
    button.disabled = true;
    try { await post(T + '/resume-native-queue', { key: button.dataset.key }); }
    catch (error) { showError(error.message); }
    finally { button.disabled = false; void poll(true); }
  });
  composerEl.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!draftReady) return;
    showTakeBackNote('');
    if (data && thread().project_lead && plStore) {
      const displayedText = msgEl.value;
      const orderedIds = attachments.map((e) => e.id);
      if (uploading || (!displayedText.trim() && !orderedIds.length)) return;
      if (syncComposerGuard()) return;
      const flushed = await flushPlDraft();
      if (syncComposerGuard()) return;
      const sameIds = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const currentIds = attachments.map((e) => e.id);
      const flushedIds = (flushed && Array.isArray(flushed.entries) ? flushed.entries : []).map((e) => e.id);
      if (msgEl.value !== displayedText || !sameIds(currentIds, orderedIds) || !flushed || flushed.text !== displayedText || !sameIds(flushedIds, orderedIds)) {
        if (flushed) applyPlSnapshot(flushed, { forceInput: true });
        showTakeBackNote('Draft changed in another view — review and press Send again.');
        return;
      }
      const start = await plStore.startSend(displayedText, orderedIds);
      if (!start.accepted) {
        applyPlSnapshot(start.snapshot, { forceInput: true });
        showTakeBackNote('Draft changed in another view — review and press Send again.');
        return;
      }
      let capture = start;
      uploading = true; plUploadingId = null; plFailedIds.clear(); attachmentError.textContent = '';
      renderAttachments(); syncComposerControls(); render();
      try {
        for (const entry of capture.entries) {
          if (entry.ref) continue;
          plUploadingId = entry.id;
          renderAttachments();
          try {
            const res = await fetch(T + '/uploads?name=' + encodeURIComponent(entry.file.name), { method: 'POST', headers: { 'content-type': entry.file.type || 'application/octet-stream' }, body: entry.file });
            let out;
            try { out = await res.json(); } catch { out = null; }
            if (!res.ok) throw new Error((out && (out.detail || out.error)) || 'http ' + res.status);
            if (!out || typeof out !== 'object' || typeof out.ref !== 'string' || !out.ref || typeof out.file !== 'string' || !out.file || typeof out.name !== 'string' || !out.name) {
              throw new Error('incomplete upload response');
            }
            const uploadedRef = {
              ref: out.ref,
              file: out.file,
              name: out.name,
              ...(typeof out.path === 'string' && out.path ? { path: out.path } : {}),
            };
            const replaced = await plStore.replaceUploaded(capture, entry.id, uploadedRef);
            capture = replaced.capture;
            applyPlSnapshot(replaced.snapshot);
          } catch (e) {
            plFailedIds.add(entry.id);
            throw new Error('Upload failed: ' + e.message);
          }
        }
        plUploadingId = null;
        renderAttachments();
        const incomplete = capture.entries.find((e) => !e.ref || typeof e.ref.ref !== 'string' || !e.ref.ref || typeof e.ref.file !== 'string' || !e.ref.file || typeof e.ref.name !== 'string' || !e.ref.name);
        if (incomplete) {
          plFailedIds.add(incomplete.id);
          throw new Error('Upload failed: missing staged file reference');
        }
        const attachmentRefs = capture.entries.map((e) => e.ref.ref);
        const pendingAttachments = capture.entries.map((e) => ({ file: e.ref.file, name: e.ref.name }));
        await sendAsUser(capture.text, attachmentRefs, pendingAttachments);
        const doneSnap = await plStore.finishSend(capture);
        applyPlSnapshot(doneSnap);
        attachmentError.textContent = '';
        sigs.chat = null; render(); void poll();
      } catch (e) {
        showError(e.message.startsWith('Upload failed:') ? e.message : 'Message not sent: ' + e.message);
      } finally {
        uploading = false; plUploadingId = null;
        renderAttachments(); syncComposerControls(); render();
      }
      return;
    }
    const rawDraft = msgEl.value;
    if (syncComposerGuard()) return;
    const text = rawDraft.trim();
    if (uploading || (!text && !attachments.length)) return;
    const sending = attachments.slice();
    uploading = true; renderAttachments(); render();
    try {
      const paths = [];
      for (let i = 0; i < sending.length; i++) {
        const file = sending[i];
        if (file.uploaded) { paths.push(file.path); continue; }
        let res;
        try {
          res = await fetch(T + '/uploads?name=' + encodeURIComponent(file.name), { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file });
          const out = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
          const uploadedPath = out.path;
          const uploadedFile = (typeof out.file === 'string' && out.file) ? out.file : String(uploadedPath || '').split('/').pop();
          const ref = { uploaded: true, path: uploadedPath, file: uploadedFile, name: file.name || uploadedFile.replace(/^[0-9]+-/, '') };
          const atIdx = attachments.indexOf(file);
          if (atIdx >= 0) attachments[atIdx] = ref;
          sending[i] = ref;
          saveDraftFiles();
          paths.push(uploadedPath);
        } catch (e) { throw new Error('Upload failed: ' + e.message); }
      }
      const message = [text, paths.map((path) => '[attached: ' + path + ']').join('\n')].filter(Boolean).join('\n\n');
      await sendAsUser(message);
      if (msgEl.value === rawDraft) { msgEl.value = ''; sizeMsg(); if (readDraft() === rawDraft) writeDraft(''); } attachments = attachments.filter((file) => !sending.includes(file)); saveDraftFiles(); attachmentError.textContent = ''; renderAttachments();
      sigs.chat = null; render(); void poll();
    } catch (e) { showError(e.message.startsWith('Upload failed:') ? e.message : 'Message not sent: ' + e.message); }
    finally { uploading = false; renderAttachments(); render(); }
  });

  window.WCVoice.attachComposer({
    textarea: msgEl,
    controlsHost: composerEl,
    conversationRoot: document.querySelector('.col-main'),
    submit: submitVoiceMessage,
    isOpen: threadPageOpen,
  });

  function submitVoiceMessage() {
    document.getElementById('composer').requestSubmit();
  }

  function threadPageOpen() {
    return true;
  }

  let decisionId;
  const decisionJump = $('jump-decision');
  const latestJump = $('jump-bottom');
  function isOpenDecision(card) {
    if (card.answered || card.retracted_at || !sinceImport(card.created_at || card.at)) return false;
    if (card.kind === 'command') return ['waiting', 'starting'].includes(card.state);
    if (card.kind === 'sudo') return card.state === 'waiting';
    return ['offer', 'question', 'approval', 'needs', 'reach', 'permit'].includes(card.kind);
  }
  function decisionInChat() {
    return decisionId && chatEl.querySelector('[data-card="' + CSS.escape(decisionId) + '"]');
  }
  function cardInView(card, top, bottom) {
    if (!card) return false;
    const rect = card.getBoundingClientRect();
    return Math.min(rect.bottom, bottom) - Math.max(rect.top, top) >= Math.min(40, rect.height) && rect.height > 0;
  }
  function syncJump() {
    const fromBottom = document.body.scrollHeight - (window.innerHeight + window.scrollY);
    latestJump.hidden = !compactBehind && fromBottom < window.innerHeight * 2;
    const chatCard = decisionInChat();
    if (!chatCard) { decisionJump.hidden = !decisionId; return; }
    const bottom = Math.min(window.innerHeight, composerEl.getBoundingClientRect().top);
    const pinnedCard = pinnedEl.querySelector('#card-' + CSS.escape(decisionId));
    const list = pinnedCard?.parentElement.getBoundingClientRect();
    decisionJump.hidden = cardInView(chatCard, noticeViewportTop(), bottom)
      || Boolean(list && cardInView(pinnedCard, list.top, Math.min(list.bottom, bottom)));
  }
  decisionJump.addEventListener('click', () => { if (decisionId) void focusChatTarget('card', decisionId); });
  latestJump.addEventListener('click', () => { navigationToken++; if (compactLatest && compactView && compactBehind) { supersedeView(); installView(pageView(compactLatest)); render(); } window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }); });
  window.addEventListener('scroll', syncJump, { passive: true });
  window.addEventListener('resize', syncJump);
  pinnedEl.addEventListener('scroll', syncJump, { capture: true, passive: true });
  // Images and embeds can grow the page after a chat render without firing a scroll event.
  if (window.ResizeObserver) new ResizeObserver(syncJump).observe(document.body);

  // Desktop mouse drag-to-resize for the files sidebar, bounded so it stays comfortable.
  const colSideEl = shellEl && shellEl.querySelector('.col-side');
  if (shellEl && colSideEl) {
    const WIDTH_KEY = 'wheelchair.sideWidth';
    const MIN_W = 250;
    const MAX_W = 400;
    const MID_MAX_W = 320;
    const maxForViewport = () => (window.innerWidth < 1100 ? MID_MAX_W : MAX_W);
    const clampW = (w) => Math.min(maxForViewport(), Math.max(MIN_W, Math.round(w)));
    const handle = el('div', 'col-side-resize');
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', 'Resize files panel');
    handle.setAttribute('aria-valuemin', String(MIN_W));
    handle.setAttribute('aria-valuemax', String(MAX_W));
    handle.tabIndex = 0;
    handle.title = 'Drag to resize files panel (double-click to reset)';
    colSideEl.appendChild(handle);

    const defaultW = () => (window.innerWidth < 1100 ? 250 : 320);
    const syncAria = (w) => {
      handle.setAttribute('aria-valuemax', String(maxForViewport()));
      let cur = w;
      if (!cur) {
        const collapsed = shellEl.classList.contains('side-collapsed') && !document.body.classList.contains('aside-open');
        if (collapsed) {
          const inlineW = parseFloat(shellEl.style.getPropertyValue('--side-w'));
          cur = clampW(Number.isFinite(inlineW) ? inlineW : defaultW());
        } else {
          cur = clampW(colSideEl.getBoundingClientRect().width || defaultW());
        }
      }
      handle.setAttribute('aria-valuenow', String(Math.round(cur)));
    };
    const applyWidth = (w, persist) => {
      const clamped = clampW(w);
      shellEl.style.setProperty('--side-w', clamped + 'px');
      syncAria(clamped);
      if (persist) {
        try { localStorage.setItem(WIDTH_KEY, String(clamped)); } catch (e) { /* this page only */ }
      }
      return clamped;
    };
    const resetWidth = () => {
      shellEl.style.removeProperty('--side-w');
      try { localStorage.removeItem(WIDTH_KEY); } catch (e) { /* this page only */ }
      syncAria();
    };

    try {
      const saved = Number(localStorage.getItem(WIDTH_KEY));
      if (Number.isFinite(saved) && saved >= MIN_W && saved <= MAX_W) {
        shellEl.style.setProperty('--side-w', Math.round(saved) + 'px');
      }
    } catch (e) { /* default width */ }
    syncAria();

    let drag = null;
    const endDrag = () => {
      if (!drag) return;
      const finalW = drag.last;
      const pid = drag.pointerId;
      drag = null;
      handle.classList.remove('dragging');
      document.body.classList.remove('col-resizing');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      try { if (handle.hasPointerCapture(pid)) handle.releasePointerCapture(pid); } catch (err) { /* ignore */ }
      if (finalW !== null) {
        try { localStorage.setItem(WIDTH_KEY, String(finalW)); } catch (err) { /* this page only */ }
      }
    };
    const onMove = (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      drag.last = applyWidth(drag.startW + (drag.startX - e.clientX), false);
    };
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.pointerType && e.pointerType !== 'mouse')) return;
      e.preventDefault();
      drag = { pointerId: e.pointerId, startX: e.clientX, startW: colSideEl.getBoundingClientRect().width, last: null };
      handle.classList.add('dragging');
      document.body.classList.add('col-resizing');
      try { handle.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);
    });
    handle.addEventListener('dblclick', resetWidth);
    handle.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const cur = colSideEl.getBoundingClientRect().width;
        applyWidth(cur + (e.key === 'ArrowLeft' ? 16 : -16), true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        resetWidth();
      }
    });
    const sideCollapseBtn = $('side-collapse');
    if (sideCollapseBtn) sideCollapseBtn.addEventListener('click', () => syncAria());
    window.addEventListener('resize', () => syncAria());
  }

  // ---- Helper agents strip, inside the composer ----
  // Its own read-only route, fetched on the chat poller's tick whether or not the chat came back 304.
  // A failed fetch keeps the last strip; nothing is shown as an error. The chat never waits for it.
  const helpersEl = $('helpers'), helpersToggle = $('helpers-toggle'), helpersSummary = $('helpers-summary'), helpersList = $('helpers-list');
  const HELPERS_KEY = 'wc-helpers-open:' + id;
  let helpers = [], helpersSig = null, helpersFetching = false, helpersSeq = 0;
  let helpersOpen = false;
  try { helpersOpen = sessionStorage.getItem(HELPERS_KEY) === '1'; } catch (e) { /* storage blocked */ }
  const LAUNCH_STEP = 'Waiting for launch confirmation';
  const ACCOUNT_STEP = 'Waiting for an account';
  function helperElapsed(since) {
    const t = Date.parse(since); if (!Number.isFinite(t)) return '';
    const m = Math.max(0, Math.floor((Date.now() - t) / 60000));
    return m < 1 ? '<1m' : m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  }
  // Counts: working = working or waiting on its own children (the route only lists those), held = a start
  // waiting for an account. Launch confirmation has its own count. Any other not-started helper is a row in the expanded list only, not in the summary.
  function helperSummary() {
    const open = helpers.filter((h) => !h.stuck);
    const working = open.filter((h) => h.state === 'working' || h.state === 'waiting');
    const confirming = open.filter((h) => h.state === 'not-started' && h.step === LAUNCH_STEP);
    const held = open.filter((h) => h.state === 'not-started' && h.step === ACCOUNT_STEP);
    const problems = open.filter((h) => h.state === 'not-started' && h.waiting_kind === 'start_problem');
    const stuck = helpers.filter((h) => h.stuck);
    const parts = [];
    if (working.length) parts.push(working.length + (working.length === 1 ? ' agent working' : ' agents working'));
    if (confirming.length) parts.push(confirming.length + ' waiting for launch confirmation');
    if (held.length) parts.push(held.length + ' waiting for an account');
    if (problems.length) parts.push(problems.length + " can't start");
    if (stuck.length) parts.push(stuck.length + ' may be stuck');
    // The latest step belongs to the helper that began its turn last among those actually working.
    let latest = null, latestAt = -Infinity;
    for (const h of open) {
      if (h.state !== 'working') continue;
      const at = Date.parse(h.since), rank = Number.isFinite(at) ? at : -Infinity;
      if (!latest || rank >= latestAt) { latest = h; latestAt = rank; }
    }
    return { text: parts.join(' · '), step: latest && latest.step || '', stuck: stuck.length > 0 };
  }
  function helperHref(h) { return '/wheelchair/app/agents?lead=' + encodeURIComponent(id) + '&agent=' + encodeURIComponent(h.name); }
  // The strip belongs to a thread that is open, not in a lead handoff (the composer is hidden then) and lists a live
  // session other than a lead. Read from the chat's own data each time, so it follows the chat at once.
  function helpersEligible() {
    const t = data && data.thread;
    return !!t && !t.archived && !t.handoff_op && (t.sessions || []).some((s) => s.live && s.role !== 'lead');
  }
  // Forgets every helper and refuses any answer still in flight.
  function dropHelpers() {
    helpersSeq++; helpers = []; helpersSig = null;
    if (helpersEl.hidden) return;
    const place = chatPlace();
    helpersEl.hidden = true; helpersList.textContent = ''; helpersSummary.textContent = '';
    if (place.near) window.scrollTo(0, document.body.scrollHeight); else restorePlace(place);
  }
  function renderHelpers() {
    if (!helpersEligible() || !helpers.length) { dropHelpers(); return; }
    const sum = helperSummary();
    const sig = JSON.stringify([helpersOpen, helpers.map((h) => [h.name, h.title, h.role, h.state, h.step, h.waiting_kind, h.since, h.stuck && h.stuck.reason])]);
    if (sig === helpersSig && !helpersEl.hidden) { for (const n of helpersList.querySelectorAll('[data-since]')) n.textContent = helperElapsed(n.dataset.since); return; }
    const place = chatPlace();
    const focusName = document.activeElement && helpersList.contains(document.activeElement) ? document.activeElement.dataset.name : null;
    const keepTop = helpersList.scrollTop;
    helpersSig = sig;
    helpersEl.hidden = false;
    helpersEl.classList.toggle('amber', sum.stuck);
    const dot = helpersToggle.querySelector('.hdot'); dot.classList.toggle('stuck', sum.stuck);
    helpersSummary.textContent = '';
    helpersSummary.appendChild(el('b', '', sum.text));
    if (sum.step) helpersSummary.appendChild(el('em', '', ' · ' + sum.step));
    // With no summary text the toggle would have no accessible name, so it gets one; a populated summary names it.
    if (sum.text || sum.step) helpersToggle.removeAttribute('aria-label');
    else helpersToggle.setAttribute('aria-label', 'Show helper agents');
    helpersToggle.setAttribute('aria-expanded', helpersOpen ? 'true' : 'false');
    helpersList.hidden = !helpersOpen;
    helpersList.textContent = '';
    for (const h of helpers) {
      const row = el('a', 'hrow' + (h.stuck ? ' stuck' : ''));
      row.href = helperHref(h); row.dataset.name = h.name;
      row.appendChild(el('i', 'hdot' + (h.stuck ? ' stuck' : '')));
      const text = el('div', 'htext'); text.appendChild(el('b', '', h.title || h.name));
      if (h.step) text.appendChild(el('span', '', h.step));
      row.appendChild(text);
      row.appendChild(el('span', 'hrole', h.role || ''));
      if (h.stuck) row.appendChild(el('span', 'hbadge', h.stuck.reason || 'May be stuck'));
      else { const tm = el('span', 'htime', helperElapsed(h.since)); tm.dataset.since = h.since || ''; row.appendChild(tm); }
      row.appendChild(el('span', 'hchev', '›'));
      helpersList.appendChild(row);
    }
    helpersList.scrollTop = keepTop;
    if (focusName) { const again = [...helpersList.children].find((r) => r.dataset.name === focusName); if (again) again.focus({ preventScroll: true }); }
    if (place.near) window.scrollTo(0, document.body.scrollHeight); else restorePlace(place);
  }
  // Called from every chat render: the strip leaves with the last live helper, an archive or a handoff, and an
  // answer already on its way back cannot bring it back.
  function syncHelpers() { if (!helpersEligible()) dropHelpers(); }
  helpersToggle.addEventListener('click', () => {
    helpersOpen = !helpersOpen;
    try { sessionStorage.setItem(HELPERS_KEY, helpersOpen ? '1' : '0'); } catch (e) { /* storage blocked */ }
    renderHelpers();
  });
  async function pollHelpers() {
    if (!data || !data.thread) return;
    const lead = leadSession();
    const activeLead = lead?.live && lead.transport === 'native' && lead.turn_ended === false && !thread().archived;
    if (!helpersEligible() && !activeLead) { leadStep = null; dropHelpers(); return; }
    if (helpersFetching) return;
    helpersFetching = true; const seq = ++helpersSeq;
    try {
      const res = await fetch(T + '/helpers');
      if (!res.ok) return;
      const out = await res.json();
      if (activeLead && leadSession()?.name === lead.name && leadSession().turn_started_at === lead.turn_started_at) {
        leadStep = out?.lead_step ? { ...out.lead_step, turn: lead.turn_started_at } : null;
        const label = workingLabel(thread());
        if ($('working-label').textContent !== label) {
          $('working-label').textContent = label;
          $('working').setAttribute('aria-label', label);
        }
      }
      if (seq !== helpersSeq || !out || !Array.isArray(out.helpers)) return;
      // The chat may have changed while this was in flight: read what it says now, not what it said at the start.
      if (!helpersEligible()) { dropHelpers(); return; }
      helpers = out.helpers.filter((h) => h && typeof h.name === 'string');
      renderHelpers();
    } catch (e) { /* keep the last strip */ }
    finally { helpersFetching = false; }
  }
  function tick() { poll(); pollHelpers(); }

  poll();
  loadAccountNames();
  window.wcPoller(tick, POLL_MS);
  let deliveryRetrying = false, resumingChat = false, queuedNoteSig = '';
  async function retryDelivery(token) {
    if (deliveryRetrying) return;
    deliveryRetrying = true; syncQueuedNote();
    try { await post(T + '/retry-delivery', { retry_token: token }); showError(''); }
    catch (e) { showError('Could not retry delivery: ' + e.message); }
    finally { await poll(true); deliveryRetrying = false; syncQueuedNote(); }
  }
  async function resumeChat() {
    if (resumingChat) return;
    resumingChat = true; syncQueuedNote();
    try { await post(T + '/project-lead-resume-chat', {}); showError(''); }
    catch (e) { showError('Could not resume chat: ' + e.message); }
    finally { await poll(true); resumingChat = false; syncQueuedNote(); }
  }
  function renderDeliveryNote(t, queuedTotal, followUpdate) {
    const delivery = leadSession()?.delivery;
    const status = { starting: 'lead starting', working: 'lead working', typing_paused: 'paused while Typing is on', typing_draft: 'waiting for the terminal draft to be cleared' }[delivery?.state];
    const message = queuedTotal > 0 ? queuedTotal + (delivery?.state === 'delayed' ? ' queued' : status ? ' queued: ' + status : t.restart_pending ? ' queued: waiting for the restarted lead' : t.first_start_waiting || t.restart_start_wait || leadSession()?.waiting_kind === 'start_problem' || (t.project_lead && !liveLead()) ? ' queued: waiting for the lead to start' : ' queued: waiting for the lead to finish its turn') : '';
    const token = queuedTotal > 0 && (status || delivery?.state === 'delayed') && !['typing_paused', 'typing_draft'].includes(delivery?.state) && delivery?.retry_token;
    const followText = followUpdate && (followUpdate.text || '');
    const showResume = Boolean(followUpdate && followUpdate.resume_chat);
    const signature = JSON.stringify([message, token, deliveryRetrying, followText, showResume, resumingChat]);
    if (signature === queuedNoteSig) return;
    queuedNoteSig = signature; queuedNote.textContent = '';
    if (message) queuedNote.appendChild(document.createTextNode(message));
    if (token) queuedNote.appendChild(button(deliveryRetrying ? 'Retrying…' : 'Retry delivery', 'retry-delivery', () => retryDelivery(token), deliveryRetrying));
    if (followText || showResume) {
      const span = el('span', 'follow-update-note' + (message ? ' has-queued' : ''));
      if (followText) span.appendChild(document.createTextNode(followText));
      if (showResume) span.appendChild(button(resumingChat ? 'Resuming…' : 'Resume chat', 'resume-chat', resumeChat, resumingChat));
      queuedNote.appendChild(span);
    }
  }
})();
