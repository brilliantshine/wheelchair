(function () {
  'use strict';
  // How an `artifact` (or legacy `diagram`) card's picture is found and drawn, shared by the thread page (inline in the
  // card) and the picture page (full size). ctx is {id, archived, worktree, primary_worktree?}; a multi-repo
  // thread's plan files are in its primary repo's checkout.
  const API = '/wheelchair/api';
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  // Canonical cards name an `artifact` under artifacts/; legacy `diagram` cards and `image.mockup`
  // name a `graph` under graphs/. The two directories never stand in for each other.
  function artifactName(card) { return card.artifact || card.graph; }
  function artifactDir(card) { return card.artifact || card.kind === 'artifact' ? 'artifacts' : 'graphs'; }
  function source(card, ctx) {
    if (card.format === 'mockup' && card.id) return API + '/threads/' + encodeURIComponent(ctx.id) + '/mockups/' + encodeURIComponent(card.id) + '/html';
    const root = ctx.primary_worktree || ctx.worktree;
    const name = artifactName(card); const dir = artifactDir(card);
    const T = API + '/threads/' + encodeURIComponent(ctx.id);
    if (card.format === 'form' || card.format === 'html' || card.format === 'mockup') {
      const html = card.format !== 'form';
      const file = name + (html ? '.html' : '.json');
      if (ctx.archived) return T + (html ? '/artifact-html?file=' : '/artifact?file=') + encodeURIComponent(file) + '&dir=' + encodeURIComponent(dir);
      const path = root + '/docs/plans/' + card.plan + '/' + dir + '/' + file;
      return '/wheelchair/artifact-' + (html ? 'html' : 'form') + '?path=' + encodeURIComponent(path);
    }
    if (ctx.archived) {
      return '/wheelchair/?archive=' + encodeURIComponent(ctx.id) + '&file=' + encodeURIComponent(name + '.json') + '&dir=' + encodeURIComponent(dir);
    }
    return '/wheelchair/?path=' + encodeURIComponent(root + '/docs/plans/' + card.plan + '/' + dir + '/' + name + '.json');
  }
  // The file a card draws, the key pictures are deduplicated by.
  function fileKey(card) { return card.plan + '/' + artifactDir(card) + '/' + artifactName(card) + (card.format === 'html' || card.format === 'mockup' ? '.html' : '.json'); }
  function drawForm(value) {
    const str = (v) => typeof v === 'string';
    const optional = (v) => v === undefined || str(v);
    const items = (v) => Array.isArray(v) && v.every(str);
    if (!value || typeof value !== 'object' || !str(value.explanation)) throw new Error('Expected an explanation string');
    const out = el('div', 'diagram-form');
    out.appendChild(el('p', 'form-explanation', value.explanation));
    const body = el('div', 'form-body form-' + value.form);
    if (value.form === 'timeline') {
      if (!Array.isArray(value.events) || !value.events.length || !value.events.every((e) => e && str(e.when) && str(e.label) && optional(e.detail))) throw new Error('Invalid timeline events');
      for (const e of value.events) {
        const row = el('div', 'form-event'); row.append(el('div', 'form-when', e.when), el('strong', '', e.label));
        if (e.detail !== undefined) row.appendChild(el('div', 'form-detail', e.detail)); body.appendChild(row);
      }
    } else if (value.form === 'layers') {
      if (!Array.isArray(value.layers) || !value.layers.length || !value.layers.every((e) => e && str(e.label) && optional(e.detail))) throw new Error('Invalid layers');
      for (const e of value.layers) { const row = el('div', 'form-layer'); row.appendChild(el('strong', '', e.label)); if (e.detail !== undefined) row.appendChild(el('div', 'form-detail', e.detail)); body.appendChild(row); }
    } else if (value.form === 'before-after' || value.form === 'side-by-side') {
      const cols = value.form === 'before-after' ? [value.before, value.after] : value.columns;
      if (!Array.isArray(cols) || (value.form === 'side-by-side' && (cols.length < 2 || cols.length > 4)) || !cols.every((c) => c && items(c.items) && (value.form === 'side-by-side' ? str(c.title) : optional(c.title)))) throw new Error('Invalid columns');
      cols.forEach((c, i) => {
        if (i === 1 && value.form === 'before-after') body.appendChild(el('div', 'form-arrow', '↓'));
        const col = el('div', 'form-column'); col.appendChild(el('strong', '', c.title === undefined ? (i ? 'After' : 'Before') : c.title));
        const ul = el('ul'); c.items.forEach((item) => ul.appendChild(el('li', '', item))); col.appendChild(ul); body.appendChild(col);
      });
    } else throw new Error('Missing or unknown form');
    out.appendChild(body); return out;
  }
  // Draws a form picture into box; cache (a Map) shares one fetch per key across redraws.
  function formInto(box, src, cache, key) {
    const target = el('div', 'form-content'); box.appendChild(target);
    if (!cache.has(key)) {
      const promise = fetch(src).then(async (res) => {
        if (!res.ok) { const body = await res.json().catch(() => ({})); throw new Error(body.error || 'HTTP ' + res.status); }
        return res.json();
      });
      cache.set(key, promise);
    }
    cache.get(key).then((value) => { target.appendChild(drawForm(value)); }).catch((e) => {
      target.append(el('strong', '', 'This artifact could not be drawn'), el('div', 'form-detail', e.message));
    });
  }
  // A mockup: the screen's HTML in an iframe at its true width x height, scaled down (never up) to fit
  // the box's width, so the whole screen shows with no inner scrolling. spec is {plan, artifact, graph, width, height, title}.
  function mockup(spec, box, ctx, inlineHtml) {
    const frame = el('div', 'mockup-box');
    frame.style.aspectRatio = spec.width + ' / ' + spec.height; // final height from the first paint
    frame.style.maxWidth = spec.width + 'px'; // the border marks the screen's own edge, not the card's
    const f = el('iframe', 'mockup-frame');
    f.setAttribute('sandbox', '');
    f.title = spec.title || artifactName(spec);
    if (inlineHtml === undefined) {
      f.src = source({ format: 'mockup', id: spec.id, plan: spec.plan, artifact: spec.artifact, graph: spec.graph }, ctx);
    } else {
      f.srcdoc = inlineHtml;
    }
    f.style.width = spec.width + 'px'; f.style.height = spec.height + 'px'; f.scrolling = 'no';
    frame.appendChild(f); box.appendChild(frame);
    const fit = () => {
      const s = Math.min(1, frame.clientWidth / spec.width);
      if (!(s > 0)) return;
      f.style.transform = 'scale(' + s + ')';
    };
    fit();
    if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(frame);
    return frame;
  }
  // Card previews are pictures; the frame is not a Tab stop because the existing link is the keyboard entry point.
  function preview(frame, link) {
    const iframe = frame.querySelector('iframe');
    iframe.tabIndex = -1;
    iframe.style.pointerEvents = 'none';
    if (!link) return;
    const cover = el('a', 'mockup-preview-link');
    cover.tabIndex = -1;
    cover.setAttribute('aria-hidden', 'true');
    cover.style.cssText = 'position:absolute;inset:0;cursor:pointer';
    const sync = () => { cover.href = link.href; };
    sync();
    cover.addEventListener('pointerdown', sync);
    cover.addEventListener('click', (event) => {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const forwarded = new MouseEvent('click', { bubbles: true, cancelable: true });
      if (!link.dispatchEvent(forwarded)) event.preventDefault();
    });
    frame.appendChild(cover);
  }
  // ---- Comment on a spot (mockups only) ----
  // The text a spot comment is sent as. `plan` and `artifact` (or legacy `graph`) name the mockup's file, which carries its version.
  function spotText(spec, selection, comment) {
    const location = selection.kind === 'point' ? selection.x + ', y=' + selection.y
      : selection.x1 + '..' + selection.x2 + ', y=' + selection.y1 + '..' + selection.y2;
    return 'Comment on mockup "' + spec.title + '" (docs/plans/' + spec.plan + '/' + artifactDir(spec) + '/' + artifactName(spec) + '.html, ' + spec.width + 'x' + spec.height
      + ') at x=' + location + ': ' + comment;
  }
  // Drafts survive card redraws; each overlay cancels its gesture before rebinding.
  const drafts = new Map();
  function spot(host, after, spec, opts) {
    let d = drafts.get(opts.key);
    if (d && d.cancelDrag) d.cancelDrag();
    let drag = null;
    const btn = el('button', 'btn small spot-btn', opts.label || 'Comment on a spot'); btn.type = 'button';
    btn.style.visibility = opts.canSend() ? '' : 'hidden';
    const layer = el('div', 'spot-layer'); layer.hidden = true; if (opts.inset) layer.classList.add('inset');
    const pin = el('div', 'spot-pin'); pin.hidden = true;
    const rect = el('div', 'spot-rect'); rect.hidden = true; layer.append(pin, rect);
    host.appendChild(layer);
    const panel = el('div', 'spot-box'); panel.hidden = true;
    const coarse = !opts.touchDrag && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const hint = el('p', 'dim spot-hint', coarse ? 'Tap the mockup to mark a spot (open full size to drag an area).' : 'Click or drag on the mockup to mark a spot or area.');
    // The Mockups popup asks for a status line, Move pin and keyboard-reachable center placement (opts.popup).
    const status = opts.popup ? el('span', 'dim spot-status') : null; if (status) status.setAttribute('role', 'status');
    const heading = opts.popup ? el('div', 'spot-head') : null; if (heading) heading.append(el('span', 'spot-title', 'Comment on a spot'), status);
    const text = el('textarea', 'spot-text'); text.rows = 3; text.placeholder = 'Your comment on this spot or area'; text.setAttribute('aria-label', 'Comment on this spot or area');
    const row = el('div', 'actions');
    const send = el('button', 'btn small primary', opts.popup ? 'Send comment' : 'Send'); send.type = 'button';
    const cancel = el('button', 'btn small', 'Cancel'); cancel.type = 'button';
    const movePin = opts.popup ? el('button', 'btn small spot-move', 'Move pin') : null; if (movePin) movePin.type = 'button';
    const center = opts.popup ? el('button', 'btn small spot-center', 'Place pin at center') : null; if (center) center.type = 'button';
    const err = el('span', 'spot-error'); err.setAttribute('role', 'alert');
    // The shared composer keeps Send then Cancel; the popup's reads Move pin, Cancel, Send comment (Place pin at center first while unplaced).
    row.append(...(opts.popup ? [center, movePin, cancel, send, err] : [send, cancel, err]).filter(Boolean)); panel.append(...[heading, hint, text, row].filter(Boolean)); if (opts.panelHost) opts.panelHost.append(panel); else after.after(panel);
    let told = 'false,false';
    function paint() {
      const on = !!(d && d.active); const placed = on && d.selection !== null;
      layer.hidden = !on; panel.hidden = !on;
      if (opts.toggleCancel) {
        btn.textContent = on ? 'Cancel spot comment' : (opts.label || 'Comment on a spot');
        btn.classList.toggle('active', on); btn.disabled = !!(on && d.pending);
      }
      const state = on + ',' + placed;
      if (state !== told) { told = state; if (opts.onToggle) opts.onToggle(on, placed); }
      pin.hidden = true; rect.hidden = true;
      if (!on) return;
      const selection = drag && drag.moved && drag.rect ? drag.rect : d.selection;
      if (selection && selection.kind === 'point') {
        pin.hidden = false; pin.style.left = (selection.x / spec.width * 100) + '%'; pin.style.top = (selection.y / spec.height * 100) + '%';
      } else if (selection) {
        rect.hidden = false; rect.style.left = (selection.x1 / spec.width * 100) + '%'; rect.style.top = (selection.y1 / spec.height * 100) + '%';
        rect.style.width = ((selection.x2 - selection.x1 + 1) / spec.width * 100) + '%'; rect.style.height = ((selection.y2 - selection.y1 + 1) / spec.height * 100) + '%';
      }
      const blocked = !!(opts.blocked && opts.blocked());
      const moving = !!(opts.isMoving && opts.isMoving());
      hint.hidden = placed; text.hidden = false; send.hidden = false;
      if (text.value !== d.text) text.value = d.text;
      // A draft on an original that has gone stays readable and copyable but cannot be changed or sent; Cancel still discards it.
      text.disabled = d.pending || !placed; text.readOnly = blocked; send.disabled = d.pending || blocked || !placed || !d.text.trim(); cancel.disabled = d.pending;
      if (movePin) { movePin.hidden = !placed; movePin.disabled = d.pending || blocked || moving; }
      if (center) { center.hidden = placed && !moving; center.disabled = d.pending || blocked || !(opts.centerEnabled && opts.centerEnabled()); }
      // A live region: written only when its words change, so panning and zooming do not make it announce the same line again.
      if (status) { const next = blocked ? 'This original is no longer available · your draft is kept, not sent' : placed ? (moving ? 'Placing again · your last mark stays until you place a new one' : (d.selection.kind === 'point' ? 'Pin placed' : 'Area marked') + ' · stays put as you pan') : 'Click, tap or drag on the mockup, or pan the center mark over a spot'; if (status.textContent !== next) status.textContent = next; }
      layer.classList.toggle('pending', d.pending); err.textContent = d.error || '';
    }
    if (d) d.paint = paint;
    function cancelDrag() {
      const cur = drag; drag = null;
      if (d) d.cancelDrag = null;
      if (cur) { try { if (layer.hasPointerCapture(cur.id)) layer.releasePointerCapture(cur.id); } catch (e) { /* pointer already gone */ } }
      paint();
    }
    function discard() { if (!d || d.pending) return; cancelDrag(); drafts.delete(opts.key); d.active = false; paint(); }
    btn.addEventListener('click', () => {
      if (d && d.active) { if (opts.toggleCancel) discard(); return; }
      d = { active: true, selection: null, text: '', pending: false, error: '', paint, cancelDrag: null }; drafts.set(opts.key, d); paint();
    });
    function point(ev) {
      const r = layer.getBoundingClientRect(); const sx = r.width / spec.width; const sy = r.height / spec.height;
      if (!(sx > 0 && sy > 0)) return null;
      const clamp = (v, max) => Math.max(0, Math.min(max - 1, Math.round(v)));
      return { x: clamp((ev.clientX - r.left) / sx, spec.width), y: clamp((ev.clientY - r.top) / sy, spec.height) };
    }
    function rectangle(cur, p) {
      return { kind: 'rect', x1: Math.min(cur.startX, p.x), y1: Math.min(cur.startY, p.y), x2: Math.max(cur.startX, p.x), y2: Math.max(cur.startY, p.y) };
    }
    layer.addEventListener('pointerdown', (ev) => {
      if (!d || !d.active || d.pending || !layer.isConnected || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
      if (drag && drag.id !== ev.pointerId) { cancelDrag(); return; }
      if (opts.canStart && !opts.canStart()) return;
      const p = point(ev); if (!p) return;
      const allowDrag = ev.pointerType === 'mouse' || !!opts.touchDrag;
      drag = { id: ev.pointerId, startClientX: ev.clientX, startClientY: ev.clientY, startX: p.x, startY: p.y, allowDrag, moved: false, rect: null };
      d.cancelDrag = cancelDrag;
      if (allowDrag) { try { layer.setPointerCapture(ev.pointerId); } catch (e) { /* pointer already gone */ } }
    });
    layer.addEventListener('pointermove', (ev) => {
      if (!drag || ev.pointerId !== drag.id || !layer.isConnected) return;
      const distance = Math.hypot(ev.clientX - drag.startClientX, ev.clientY - drag.startClientY);
      if (!drag.allowDrag) { if (distance >= 6) cancelDrag(); return; }
      if (ev.pointerType === 'mouse' && (ev.buttons & 1) === 0) { cancelDrag(); return; }
      if (distance >= 6) drag.moved = true;
      if (drag.moved) { const p = point(ev); if (p) { drag.rect = rectangle(drag, p); paint(); } }
    });
    const cancelPointer = (ev) => { if (drag && ev.pointerId === drag.id) cancelDrag(); };
    layer.addEventListener('pointercancel', cancelPointer); layer.addEventListener('lostpointercapture', cancelPointer);
    layer.addEventListener('pointerup', (ev) => {
      if (!drag || ev.pointerId !== drag.id) return;
      const cur = drag; drag = null; d.cancelDrag = null;
      try { if (layer.hasPointerCapture(ev.pointerId)) layer.releasePointerCapture(ev.pointerId); } catch (e) { /* pointer already gone */ }
      if (!layer.isConnected || (opts.canPlace && !opts.canPlace())) { paint(); return; }
      const isDrag = cur.moved || Math.hypot(ev.clientX - cur.startClientX, ev.clientY - cur.startClientY) >= 6;
      const p = point(ev); if (!p || (!cur.allowDrag && isDrag)) { paint(); return; }
      if (cur.allowDrag && isDrag) {
        const area = rectangle(cur, p);
        d.selection = area.x1 === area.x2 && area.y1 === area.y2 ? { kind: 'point', x: area.x1, y: area.y1 } : area;
      } else d.selection = { kind: 'point', x: p.x, y: p.y };
      d.error = ''; d.paint();
      if (opts.onMark) opts.onMark(d.selection);
    });
    text.addEventListener('input', () => { if (!d) return; d.text = text.value; send.disabled = d.pending || d.selection === null || !d.text.trim() || !!(opts.blocked && opts.blocked()); });
    cancel.addEventListener('click', discard);
    if (movePin) movePin.addEventListener('click', () => { if (opts.onMovePin) opts.onMovePin(); if (d) d.paint(); });
    if (center) center.addEventListener('click', () => { if (opts.onCenter) opts.onCenter(); });
    send.addEventListener('click', async () => {
      if (d && d.cancelDrag) d.cancelDrag();
      const mine = d; const comment = mine && mine.text.trim();
      if (!mine || mine.pending || !comment || mine.selection === null || (opts.blocked && opts.blocked())) return;
      mine.pending = true; mine.error = ''; mine.paint();
      try {
        await opts.send(spotText(spec, mine.selection, comment));
        drafts.delete(opts.key); mine.active = false; mine.pending = false; mine.paint();
        if (opts.onSent) opts.onSent();
      } catch (e) { mine.pending = false; mine.error = 'Comment not sent: ' + (e && e.message ? e.message : String(e)); mine.paint(); }
    });
    // Marks a point from client coordinates (the popup's center placement); false when there is no open, idle draft.
    btn.spot = {
      placeAtClient(clientX, clientY) {
        if (!d || !d.active || d.pending) return false;
        const p = point({ clientX, clientY }); if (!p) return false;
        d.selection = { kind: 'point', x: p.x, y: p.y }; d.error = ''; d.paint();
        if (opts.onMark) opts.onMark(d.selection);
        return true;
      },
      repaint() { paint(); },
      state: () => ({ active: !!(d && d.active), placed: !!(d && d.selection), pending: !!(d && d.pending), selection: d ? d.selection : null }),
      focusText() { text.focus({ preventScroll: true }); },
      cancelDrag() { if (d && d.cancelDrag) d.cancelDrag(); },
      // Focus goes to the first control of an open composer that can take it: placing at the center, the text, then Cancel.
      focusFirst() { for (const n of [center, text, cancel]) if (n && !n.hidden && !n.disabled) { n.focus({ preventScroll: true }); return; } },
      hasFocus: () => panel.contains(document.activeElement),
      // Leaves the draft in the store and stops this instance's gesture; a later spot() with the same key picks it up.
      release() { if (d && d.cancelDrag) d.cancelDrag(); layer.remove(); panel.remove(); if (d && d.paint === paint) d.paint = () => {}; },
    };
    paint(); return btn;
  }
  // The picture itself, as a card draws it: a form, or an iframe (html sandboxed).
  function draw(card, box, ctx, cache, frameClass) {
    const src = source(card, ctx);
    if (card.format === 'form') formInto(box, src, cache, card.id);
    else if (card.format === 'mockup') mockup({ id: card.id, plan: card.plan, artifact: card.artifact, graph: card.graph, width: card.width, height: card.height, title: card.title }, box, ctx);
    else {
      const f = el('iframe', frameClass || 'diagram'); f.src = src; f.title = card.title;
      if (card.format === 'html') f.setAttribute('sandbox', '');
      box.appendChild(f);
    }
  }
  async function comparisonHtml(url) {
    const response = await fetch(url, { cache: 'no-store', headers: { 'x-wheelchair-inline': '1' } });
    return { status: response.status, ok: response.ok, html: response.ok ? await response.text() : '' };
  }
  function legacyPreview(spec, host, ctx, url, href, open, makeSpot, setAvailable) {
    const frame = mockup(spec, host, ctx, '');
    const link = el('a', 'btn small', 'Open full size');
    link.href = href;
    link.addEventListener('click', (event) => open(event, link, false));
    const previewLink = el('a');
    previewLink.href = href;
    previewLink.addEventListener('click', (event) => open(event, previewLink, true));
    preview(frame, previewLink);
    const row = el('div', 'mockup-links');
    row.append(link, makeSpot(frame));
    host.appendChild(row);
    loadPreview(url, frame, row, setAvailable);
  }
  // Keep the preview and its composer mounted while the download is retried.
  function loadPreview(url, frame, controls, setAvailable) {
    const iframe = frame.querySelector('iframe');
    const cover = frame.querySelector('.mockup-preview-link');
    const message = el('div', 'mockup-load-error');
    const retry = el('button', 'btn small', 'Retry');
    retry.type = 'button';
    message.append(el('p'), retry);
    frame.appendChild(message);
    function showFailure(missing) {
      setAvailable(false);
      iframe.hidden = true;
      cover.hidden = true;
      if (missing) cover.remove();
      controls.hidden = missing;
      message.hidden = false;
      message.firstChild.textContent = missing ? 'Mockup not found' : 'Mockup unavailable.';
      retry.hidden = missing;
      retry.disabled = false;
      if (retryWasFocused && !missing && focusUnmoved()) retry.focus({ preventScroll: true });
      retryWasFocused = false;
    }
    function loaded(response) {
      if (!frame.isConnected) return;
      if (!response.ok) { showFailure(response.status === 404); return; }
      iframe.srcdoc = response.html;
      iframe.hidden = false;
      cover.hidden = false;
      controls.hidden = false;
      message.hidden = true;
      setAvailable(true);
      if (retryWasFocused && focusUnmoved()) controls.querySelector('a').focus({ preventScroll: true });
      retryWasFocused = false;
    }
    let retryWasFocused = false;
    const focusUnmoved = () => document.activeElement === document.body || document.activeElement === retry;
    function load() {
      retryWasFocused = document.activeElement === retry;
      retry.disabled = true;
      comparisonHtml(url).then(loaded, () => { if (frame.isConnected) showFailure(false); });
    }
    message.hidden = true;
    retry.addEventListener('click', load);
    load();
  }
  window.WCDiagram = { legacyPreview, comparisonHtml, artifactName, artifactDir, source, fileKey, mockup, preview, spot, drawForm, formInto, draw };
})();
