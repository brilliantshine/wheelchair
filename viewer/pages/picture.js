(function () {
  'use strict';
  // The app's full-size picture page: one `artifact` (or legacy `diagram`) card's picture, or one aside's saved graph,
  // drawn to fill the viewport with a way back to the thread.
  const API = '/wheelchair/api';
  const params = new URLSearchParams(location.search);
  const id = params.get('thread') || '';
  const cardId = params.get('card') || '';
  const asideId = params.get('aside') || '';
  const entry = params.get('entry') || '';
  const comparison = params.get('comparison') || '';
  const $ = (x) => document.getElementById(x);
  const messageEl = $('message'); const pictureEl = $('picture'); const titleEl = $('picture-title');
  // A picture opened from a design group or the Mockups overlay returns to it: `back` is `row-<row key>` or `mockups`.
  const back = /^(row-[A-Za-z0-9:._#-]{1,200}|mockups)$/.test(params.get('back') || '') ? params.get('back') : '';
  const backVersion = params.get('version') || '';
  const backHash = comparison && entry ? '#row-' + encodeURIComponent('comparison:' + comparison + ':' + entry) : !back ? '' : back === 'mockups' ? '#mockups-' + encodeURIComponent(cardId) + (backVersion ? '&version=' + encodeURIComponent(backVersion) : '')
    : '#row-' + encodeURIComponent(back.slice(4)) + '&member=' + encodeURIComponent(cardId);
  // The anchors carry no href in the markup: a link without one cannot be activated, so a click before this line runs
  // cannot land on a placeholder. The thread list is the fallback only for a picture with no thread.
  $('back').href = id ? '/wheelchair/app/thread?id=' + encodeURIComponent(id) + backHash : '/wheelchair/app/threads';
  $('spot-back').href = $('back').href;
  document.title = 'Picture · wheelchair';
  // A phone's soft keyboard can shrink only the visual viewport; a page with a zoom viewport (and so
  // maybe a spot composer) follows it. Other pictures keep their layout height under a browser pinch.
  const visual = window.visualViewport;
  if (visual) visual.addEventListener('resize', () => {
    const page = document.querySelector('.picture-page.has-viewport');
    if (page) page.style.setProperty('--picture-vh', visual.height + 'px');
  });

  function say(text) { pictureEl.textContent = ''; messageEl.hidden = false; messageEl.textContent = text; }
  function title(text) { titleEl.textContent = text; document.title = text + ' · wheelchair'; }
  const T = () => API + '/threads/' + encodeURIComponent(id);
  function frame(src, name, sandbox) {
    const f = document.createElement('iframe'); f.className = 'picture-frame'; f.src = src; f.title = name;
    if (sandbox) f.setAttribute('sandbox', '');
    pictureEl.appendChild(f);
  }
  async function fetchJson(url, what) {
    const res = await fetch(url);
    if (res.status === 404) throw new Error('This ' + what + ' was not found.');
    if (!res.ok) throw new Error('Could not load this ' + what + ' (status ' + res.status + ').');
    return res.json();
  }

  // The Download button: a PNG drawn in this page for graphs and forms, a plain link for HTML.
  const dlEl = $('download'); const noteEl = $('download-note');
  let busy = false;
  function note(text) { noteEl.hidden = !text; noteEl.textContent = text || ''; }
  function offerPng(name, make, failText) {
    dlEl.hidden = false; dlEl.href = '#'; dlEl.removeAttribute('download');
    dlEl.onclick = async (ev) => {
      ev.preventDefault();
      if (busy) return;
      busy = true; note('');
      try { await window.WCPictureExport.save(await make(), window.WCPictureExport.fileName(titleEl.textContent, name)); }
      catch (e) { note(failText || e.message || 'Could not make the PNG.'); }
      busy = false;
    };
  }
  function graphPng(name) {
    offerPng(name, () => {
      const f = pictureEl.querySelector('iframe.picture-frame');
      return window.WCPictureExport.graphCanvas(f && f.contentDocument);
    });
  }
  // The PNG uses the same fetched value the page drew (the cache entry draw filled), never a new fetch.
  function formPng(cache, key, name) {
    offerPng(name, async () => {
      let value;
      try { value = await cache.get(key); } catch (e) { throw new Error('Could not load this artifact (' + e.message + ').'); }
      return window.WCPictureExport.formCanvas(value);
    });
  }

  // Mounts zoom, pan and center around a fixed-size picture.
  function viewportFor(contentEl, width, height, getSpotActive) {
    return window.WCPictureViewport.attach({ toolbarEl: $('picture-toolbar'), bodyEl: pictureEl, contentEl, width, height, getSpotActive });
  }

  // The screenshot view: an image card's file, opened fitted, zoomable up from its natural pixel size.
  function showImage(card, thread) {
    title(card.title || 'Screenshot');
    const kept = !thread.archived || (Array.isArray(thread.kept_files) && thread.kept_files.includes(card.file));
    if (!kept) return say('Image removed when the thread was archived');
    messageEl.hidden = true;
    const url = T() + '/files/' + encodeURIComponent(card.file);
    const img = document.createElement('img'); img.className = 'picture-shot'; img.src = url; img.alt = card.title || '';
    viewportFor(img);
    dlEl.hidden = false; dlEl.href = url; dlEl.setAttribute('download', card.name || card.file);
  }

  // Whether the thread can take a message right now, in the composer's terms; '' when it can.
  function cantSendWhy(thread) {
    const lead = (thread.sessions || []).some((x) => x.role === 'lead' && x.live);
    return thread.archived ? 'the thread is archived' : (thread.handed_off || thread.handoff_op) ? 'the thread is being handed off' : !lead ? "the lead isn't running" : '';
  }
  // Comment on a spot, on this page: checked at load and again on Send, with no live state in between.
  function offerSpotComment(wrap, thread, spec, cardId) {
    let spotActive = false;
    const viewport = viewportFor(wrap, spec.width, spec.height, () => spotActive);
    const noteEl = $('spot-note'); const sentEl = $('spot-sent');
    const why = cantSendWhy(thread);
    if (why) { noteEl.hidden = false; noteEl.textContent = 'Comments on a spot cannot be sent: ' + why + '.'; }
    const btn = window.WCDiagram.spot(wrap, viewport.viewportEl, spec, {
      toggleCancel: true, touchDrag: true,
      canStart: () => viewport.canStartSpot(),
      canPlace: () => !viewport.consumeSuppressedClick(),
      onToggle: (active, placed) => { spotActive = active; viewport.setHint(active ? viewport.spotHint(placed) : viewport.defaultHint()); },
      key: cardId + '|' + window.WCDiagram.artifactName(spec), inset: true,
      canSend: () => !why,
      send: async (text) => {
        let chat;
        try { chat = await fetchJson(T() + '/chat', 'thread'); } catch (e) { throw new Error(e.message); }
        const now = cantSendWhy(chat.thread);
        if (now) throw new Error(now);
        const res = await fetch(T() + '/messages', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
      },
      onSent: () => { sentEl.hidden = false; },
    });
    $('picture-bar').insertBefore(btn, $('download-html'));
  }

  // Resolve the exact entry before paging; the target also survives when its row is off-page.
  async function showComparison(retryMockup = false) {
    const query = new URLSearchParams({ compact: '1', row: 'comparison:' + comparison + ':' + entry });
    let chat;
    try { chat = await fetchJson(T() + '/chat?' + query, 'comparison'); } catch (e) { return say(e.message); }
    const row = (chat.page?.rows || []).find((r) => r.key === 'comparison:' + comparison);
    const target = chat.comparison_target?.group === comparison ? chat.comparison_target.entry : null;
    const item = row?.comparison?.entries?.find((e) => e.id === entry) || (target?.id === entry ? target : null);
    if (!item) return say('This comparison was not found in the thread.');
    const view = params.get('view');
    const half = view === 'image' ? item.built : view === 'mockup' ? item.mockup : null;
    if (!half || (half.availability !== 'available' && !(retryMockup && view === 'mockup' && half.availability === 'retryable'))) {
      say((view === 'image' ? 'Built image' : 'Mockup') + ' unavailable' + (half && half.reason ? ': ' + half.reason : '.'));
      if (half?.availability === 'retryable') {
        const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Retry';
        retry.addEventListener('click', () => { retry.remove(); showComparison(true); });
        pictureEl.appendChild(retry);
      }
      return;
    }
    if (view === 'image') {
      const card = typeof half.card === 'object' ? half.card : [...(chat.cards || []), ...Object.values(chat.card_bodies || {})].find((c) => c.id === half.card && c.kind === 'image' && !c.retracted_at);
      return card && card.kind === 'image' && card.file && !card.retracted_at ? showImage(card, chat.thread) : say('This picture was not found in the thread.');
    }
    // The public file is the bound identity, not the thread's current gallery selection.
    const match = /^docs\/plans\/([^/]+)\/(artifacts|graphs)\/([^/]+)\.html$/.exec(half.file || '');
    if (!match || !half.width || !half.height) return say('Mockup unavailable.');
    const spec = { plan: match[1], [match[2] === 'graphs' ? 'graph' : 'artifact']: match[3], width: half.width, height: half.height, title: item.name || item.title || match[3] };
    title('Mockup: ' + spec.title); messageEl.hidden = true;
    const src = T() + '/comparison/' + encodeURIComponent(comparison) + '/' + encodeURIComponent(entry) + '/mockup';
    let response;
    try { response = await window.WCDiagram.comparisonHtml(src); } catch { response = { status: 503, ok: false }; }
    if (!response.ok) {
      say(response.status === 404 ? 'Mockup unavailable.' : 'Mockup unavailable. Please try again.');
      if (response.status !== 404 && (response.status >= 500 || response.status === 0)) {
        const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Retry';
        retry.addEventListener('click', () => { retry.remove(); showComparison(true); }); pictureEl.appendChild(retry);
      }
      return;
    }
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', '');
    f.className = 'picture-mockup';
    f.srcdoc = response.html;
    f.title = titleEl.textContent;
    f.style.width = spec.width + 'px'; f.style.height = spec.height + 'px'; f.setAttribute('scrolling', 'no'); f.tabIndex = -1;
    const wrap = document.createElement('div'); wrap.className = 'picture-mockup-wrap'; wrap.appendChild(f);
    offerSpotComment(wrap, chat.thread, spec, 'comparison:' + comparison + ':' + entry + ':' + half.file);
    const htmlEl = $('download-html'); htmlEl.hidden = false; htmlEl.href = T() + '/comparison/' + encodeURIComponent(comparison) + '/' + encodeURIComponent(entry) + '/download';
    if (retryMockup) htmlEl.focus({ preventScroll: true });
    offerPng(half.file, () => window.WCPictureExport.mockupCanvas(src, spec.width, spec.height),
      'This browser could not make a PNG of this mockup. Download HTML instead.');
  }

  async function showCard() {
    let chat;
    try { chat = await fetchJson(T() + '/chat', 'thread'); } catch (e) { return say(e.message); }
    if (params.get('view') === 'image') {
      const shot = (chat.cards || []).find((c) => c.id === cardId && c.kind === 'image' && c.file && !c.retracted_at);
      return shot ? showImage(shot, chat.thread) : say('This picture was not found in the thread.');
    }
    const card = (chat.cards || []).find((c) => c.id === cardId && (c.kind === 'artifact' || c.kind === 'diagram' || (c.kind === 'image' && c.mockup)));
    if (!card) return say('This picture was not found in the thread.');
    const thread = chat.thread;
    const ctx = { id: id, archived: !!thread.archived, worktree: thread.worktree, primary_worktree: thread.primary_worktree };
    if (card.kind === 'image' || card.format === 'mockup') {
      const m = card.kind === 'image' ? card.mockup : card;
      if (card.kind === 'image' && !thread.slug) return say('Mockup not found.');
      title(card.kind === 'image' ? 'Mockup: ' + card.title : (card.title || window.WCDiagram.artifactName(card)));
      messageEl.hidden = true;
      const spec = { plan: card.kind === 'image' ? thread.slug : card.plan, artifact: m.artifact, graph: m.graph };
      const file = window.WCDiagram.artifactName(spec);
      const src = window.WCDiagram.source({ format: 'mockup', id: card.kind === 'image' ? null : card.id, ...spec }, ctx);
      const f = document.createElement('iframe'); f.className = 'picture-mockup'; f.src = src; f.title = titleEl.textContent; f.setAttribute('sandbox', '');
      f.style.width = m.width + 'px'; f.style.height = m.height + 'px'; f.setAttribute('scrolling', 'no'); f.tabIndex = -1;
      const wrap = document.createElement('div'); wrap.className = 'picture-mockup-wrap'; wrap.appendChild(f);
      // Mounts the viewport and moves the wrapper into it.
      offerSpotComment(wrap, thread, { ...spec, width: m.width, height: m.height, title: card.title || file }, card.id);
      const htmlEl = $('download-html'); htmlEl.hidden = false; htmlEl.href = card.kind === 'image' ? src + '&download=1' : T() + '/mockups/' + encodeURIComponent(card.id) + '/download';
      offerPng(file, () => window.WCPictureExport.mockupCanvas(src, m.width, m.height),
        'This browser could not make a PNG of this mockup. Download HTML instead.');
      return;
    }
    const name = window.WCDiagram.artifactName(card);
    title(card.title || name);
    messageEl.hidden = true;
    const src = window.WCDiagram.source(card, ctx);
    if (card.format === 'form') { const cache = new Map(); window.WCDiagram.draw(card, pictureEl, ctx, cache); formPng(cache, card.id, name); }
    else {
      frame(src, card.title || name, card.format === 'html');
      if (card.format === 'html') { dlEl.hidden = false; dlEl.href = src + '&download=1'; }
      else graphPng(name);
    }
  }

  async function showAside() {
    let aside;
    try { aside = await fetchJson(T() + '/asides/' + encodeURIComponent(asideId), 'aside'); } catch (e) { return say(e.message); }
    const quote = String((aside.anchor && aside.anchor.quote) || '');
    const item = /^\d+$/.test(entry) ? (aside.history || [])[Number(entry)] : null;
    if (!item || !item.graph) return say('This aside has no picture at that step.');
    title('Aside: ' + quote.slice(0, 40));
    messageEl.hidden = true;
    frame('/wheelchair/?path=' + encodeURIComponent(item.graph), 'Aside artifact', false);
    graphPng('aside');
  }

  if (!id) say('No thread was given.');
  else if (comparison && entry) showComparison();
  else if (asideId) showAside();
  else if (cardId) showCard();
  else say('No picture was given.');
})();
