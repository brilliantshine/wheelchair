(function () {
  'use strict';
  // The viewer inside the Mockups popup: one original mockup at its declared size in the shared zoom and pan viewport,
  // with the "Comment on a spot" composer under it. thread.js owns the popup around it (head, history, screens, Files);
  // this module owns what is drawn in the canvas and every listener that belongs to it. Each `show()` builds a fresh
  // viewport for that one original and `destroy()`s the last, so nothing of a previous screen can answer a later one.
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const isCoarse = () => window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 600;
  // How long an exact source route's status is trusted while the popup stays on it; unchanged polls inside this window fetch nothing.
  const RECHECK_MS = 15000;
  // A screen with an exact source to re-check: its own route, or (a bound comparison original) the exact fetch that drew it.
  const hasSource = (screen) => !!(screen.load || screen.src);
  // The exact original route's status: 'gone' for a 404 or 410, 'ok' for a success, 'unknown' for anything else (a 503, a network error).
  // An unknown answer never changes what is known: a first mount draws the frame as before, and an original already known to be gone
  // stays unavailable until a real success.
  // needHtml: the caller will draw the body (a ghost coming back); otherwise a screen that offers `check` validates the same route and drops the body.
  async function probe(screen, needHtml) {
    if (screen.load && screen.check && !needHtml) {
      try { const r = await screen.check(); if (r.body) r.body.cancel().catch(() => {}); return { res: r.status === 404 || r.status === 410 ? 'gone' : r.ok ? 'ok' : 'unknown' }; } catch { return { res: 'unknown' }; }
    }
    if (screen.load) {
      // A comparison original is drawn from its exact authorized fetch; the check is that same fetch, and its body is only read on success.
      try { const r = await screen.load(); return { res: r.status === 404 || r.status === 410 ? 'gone' : r.ok ? 'ok' : 'unknown', html: r.html }; } catch { return { res: 'unknown' }; }
    }
    return { res: await probeRoute(screen) };
  }
  async function probeRoute(screen) {
    try {
      const r = await fetch(screen.src, { cache: 'no-store', credentials: 'same-origin' });
      if (r.body) r.body.cancel().catch(() => {});
      return r.status === 404 || r.status === 410 ? 'gone' : r.ok ? 'ok' : 'unknown';
    } catch { return 'unknown'; }
  }
  // Exact routes confirmed gone (404/410), kept across popups: only a confirmed success on the same route clears one, so a 503 on reopening
  // cannot revive an original already known to be gone. Nothing here is shared with any other route.
  const goneRoutes = new Set();
  // A bound comparison original has no src: its exact identity is its draft key (card and file) plus its authorized route.
  const goneKeys = new Set();
  const goneKey = (screen) => (screen.load ? [screen.draftKey, screen.pngSrc].join('|') : null);
  function noteGone(screen, res) {
    const k = goneKey(screen); if (k === null) return;
    if (res === 'gone') goneKeys.add(k); else if (res === 'ok') goneKeys.delete(k);
  }
  const PNG_FAILED = 'This browser could not make a PNG of this mockup. Download HTML instead.';

  // opts: {canvasHost, zoomEl (the zoom controls go here), spotHostEl (where the Comment on a spot button goes), canSend() -> bool, send(text) -> Promise,
  //        onDraft(screen, active) (a draft on that original starts or ends), onChange() (selection, availability or actions changed: repaint the Files view)}
  function create(opts) {
    let mounted = null; // {screen, viewport, api, wrap, ghost, ...}
    let token = 0; let destroyed = false;
    let pending = null; // the screen whose original is being fetched
    let failure = null; // the screen whose original could not be fetched
    let timer = null; // the one pending exact-route recheck of the mounted original
    const host = opts.canvasHost;

    function unmount() {
      clearTimeout(timer); timer = null;
      const m = mounted; mounted = null;
      if (m) {
        if (m.api) m.api.release();
        m.viewport.destroy();
        m.btn.remove();
        m.viewport.viewportEl.remove();
      }
      host.textContent = '';
      host.classList.remove('mp-placing', 'mp-unavailable', 'mp-has-viewer');
      opts.zoomEl.textContent = ''; opts.zoomEl.hidden = true;
    }
    function message(text, retry) {
      unmount();
      const box = el('div', 'mp-message'); box.setAttribute('role', 'status');
      box.append(el('p', '', text));
      if (retry) { const b = el('button', 'btn small', 'Retry'); b.type = 'button'; b.addEventListener('click', retry); box.append(b); }
      host.append(box);
      opts.onChange();
      return box;
    }

    // content: {html} draws fetched HTML, {} draws the screen's own route, {ghost: true} draws an empty frame of the declared size for an
    // original that is gone: it is never fetched, and exists so an unsent draft can still be shown where it was placed.
    function build(screen, content) {
      unmount();
      const spec = screen.spec;
      const ghost = !!content.ghost;
      const frame = el(ghost ? 'div' : 'iframe', 'picture-mockup' + (ghost ? ' mp-ghost' : ''));
      if (!ghost) {
        frame.setAttribute('sandbox', '');
        frame.title = spec.title;
        if (content.html === undefined) frame.src = screen.src; else frame.srcdoc = content.html;
        frame.setAttribute('scrolling', 'no'); frame.tabIndex = -1;
      }
      frame.style.width = spec.width + 'px'; frame.style.height = spec.height + 'px';
      const wrap = el('div', 'picture-mockup-wrap'); wrap.appendChild(frame);
      host.classList.add('mp-has-viewer');
      let moving = false; let unavailable = false; let api = null; let centerEl = null; let veil = null; let btn = null; let ready = false;
      const placing = () => { const st = api && api.state(); return !!(st && st.active && (!st.placed || moving)); };
      const blocked = () => unavailable;
      const hintDefault = () => (isCoarse() ? 'Drag to pan · pinch to zoom' : 'Scroll or drag to move · pinch to zoom');
      function centerInside() {
        const r = frame.getBoundingClientRect(); const v = viewport.viewportEl.getBoundingClientRect();
        if (!r.width || !v.width) return null;
        const cx = v.left + v.width / 2; const cy = v.top + v.height / 2;
        return cx >= r.left && cx < r.right && cy >= r.top && cy < r.bottom ? { x: cx, y: cy } : null;
      }
      function refresh() {
        if (!viewport) return;
        const on = placing();
        host.classList.toggle('mp-placing', on);
        if (centerEl) { centerEl.hidden = !on; centerEl.classList.toggle('off', !centerInside()); }
        // The toolbar button starts a comment; once one is open the composer carries its own Cancel, so the button steps aside.
        if (btn) { const open = !!(api && api.state().active); btn.hidden = open; btn.disabled = unavailable && !open; }
        if (api) api.repaint();
      }
      function hint() {
        const st = api && api.state();
        if (!st || !st.active) viewport.setHint(hintDefault());
        else if (placing()) viewport.setHint((isCoarse() ? 'Tap' : 'Click') + ' or drag to mark a spot or area, or use Place pin at center');
        else viewport.setHint('Drag to pan · pinch to zoom');
      }
      const viewport = window.WCPictureViewport.attach({
        toolbarEl: opts.zoomEl, bodyEl: host, contentEl: wrap, width: spec.width, height: spec.height,
        popup: true, keyScope: true, wheelPan: true, label: 'Mockup preview: ' + spec.title,
        getSpotActive: () => placing(),
        onRender: () => { if (mounted || api) refresh(); },
      });
      viewport.setHint(hintDefault());
      centerEl = el('div', 'mp-center'); centerEl.hidden = true; centerEl.setAttribute('aria-hidden', 'true');
      veil = el('div', 'mp-veil', 'This screen is no longer available.'); veil.hidden = true; veil.setAttribute('role', 'status');
      viewport.viewportEl.append(centerEl, veil);
      btn = window.WCDiagram.spot(wrap, viewport.viewportEl, spec, {
        popup: true, toggleCancel: true, touchDrag: true, inset: true,
        key: screen.draftKey,
        canStart: () => !blocked() && placing() && viewport.canStartSpot(),
        canPlace: () => !blocked() && !viewport.consumeSuppressedClick(),
        canSend: opts.canSend,
        blocked,
        isMoving: () => moving,
        centerEnabled: () => !blocked() && !!centerInside(),
        onToggle: (active) => {
          if (!active) moving = false;
          if (opts.onDraft) opts.onDraft(screen, active);
          refresh(); hint();
          if (!ready || !btn) return;
          // A comment started or ended by the reader: the toolbar button hides while one is open, so focus goes with the work.
          if (active) api.focusFirst();
          else if (api.hasFocus() || host.ownerDocument.activeElement === host.ownerDocument.body) btn.focus({ preventScroll: true });
        },
        onMark: () => { moving = false; refresh(); hint(); },
        onMovePin: () => { moving = true; refresh(); hint(); },
        onCenter: () => {
          const at = centerInside();
          if (!at || !api.placeAtClient(at.x, at.y)) return;
          api.focusText();
        },
        send: opts.send,
      });
      api = btn.spot;
      mounted = { screen, viewport, api, btn, ghost, routeGone: !!content.routeGone, dataGone: ghost && !content.routeGone, checkedAt: Date.now(), checking: false, setUnavailable(flag) {
        unavailable = !!flag; veil.hidden = !unavailable; host.classList.toggle('mp-unavailable', unavailable);
        if (unavailable) api.cancelDrag();
        refresh();
      } };
      opts.spotHostEl.append(btn);
      ready = true;
      schedule(mounted);
      // The wrapper is now in the document: the first fit happens inside attach(); refresh once the draft state is painted.
      refresh(); hint();
      if (ghost) mounted.setUnavailable(true);
      opts.onChange();
    }

    async function load(screen, mine) {
      pending = { id: screen.id, sig: screen.sig };
      message('Loading mockup…');
      let response;
      try { response = await screen.load(); } catch { response = { status: 503, ok: false }; }
      if (destroyed || mine !== token) return; // a later screen, or a closed popup, owns the canvas now
      pending = null;
      noteGone(screen, response.ok ? 'ok' : response.status === 404 || response.status === 410 ? 'gone' : 'unknown');
      const knownGone = response.status === 404 || (!response.ok && response.status !== 404 && goneKeys.has(goneKey(screen)));
      if (!response.ok && knownGone && opts.hasDraft && opts.hasDraft(screen)) {
        // An original that is gone but has an unsent draft: show the draft where it was placed, read-only, on an empty frame.
        build(screen, { ghost: true, routeGone: true });
        return;
      }
      if (!response.ok) {
        const retryable = response.status !== 404;
        failure = { id: screen.id, sig: screen.sig };
        message(retryable ? 'Mockup unavailable. Please try again.' : 'Mockup unavailable.', retryable ? () => { if (!destroyed && mine === token) { failure = null; load(screen, ++token); } } : null);
        return;
      }
      build(screen, { html: response.html });
    }

    // The original's route answered 404 while the popup sits on it (or on opening it): keep its name, draft and unavailable state.
    // The popup's own timer drives this, so it keeps running when the thread's polls answer 304 and never call show().
    function schedule(m) {
      clearTimeout(timer); timer = null;
      if (destroyed || mounted !== m || !hasSource(m.screen) || m.dataGone) return;
      timer = setTimeout(() => { timer = null; if (!destroyed && mounted === m) recheck(m, true); }, Math.max(0, RECHECK_MS - (Date.now() - m.checkedAt)));
    }
    function recheck(m, force) {
      if (!hasSource(m.screen) || m.checking || m.dataGone || (!force && Date.now() - m.checkedAt < RECHECK_MS)) return;
      m.checking = true;
      clearTimeout(timer); timer = null;
      const src = m.screen.src;
      probe(m.screen, m.ghost).then(({ res, html }) => {
        m.checking = false;
        if (destroyed || mounted !== m) return;
        m.checkedAt = Date.now();
        noteGone(m.screen, res);
        if (src) { if (res === 'gone') goneRoutes.add(src); else if (res === 'ok') goneRoutes.delete(src); }
        if (res === 'gone' && !m.routeGone) { m.routeGone = true; m.setUnavailable(true); }
        else if (res === 'ok' && m.routeGone) {
          m.routeGone = false;
          // A gone original is drawn again only from a confirmed success on the exact source, and never when the thread's own data says it is gone.
          if (m.ghost && !m.dataGone) { token += 1; build(m.screen, m.screen.load ? { html } : {}); return; }
          m.setUnavailable(m.dataGone);
        }
        schedule(m);
        opts.onChange();
      });
    }
    async function mountRoute(screen, mine) {
      pending = { id: screen.id, sig: screen.sig };
      message('Loading mockup…');
      const { res } = await probe(screen);
      if (destroyed || mine !== token) return;
      pending = null;
      if (res === 'gone') goneRoutes.add(screen.src); else if (res === 'ok') goneRoutes.delete(screen.src);
      build(screen, res === 'gone' || (res === 'unknown' && goneRoutes.has(screen.src)) ? { ghost: true, routeGone: true } : {});
    }

    // state: {gone} — the original is no longer reachable. Calling show() again for the screen already drawn only refreshes its
    // availability, so the thread's polls never rebuild or move a viewer; an exact source route is re-checked at most every RECHECK_MS.
    function show(screen, state = {}) {
      if (destroyed) return;
      const gone = !!state.gone;
      const same = (x) => x && x.id === screen.id && x.sig === screen.sig;
      if (mounted && same(mounted.screen) && !(mounted.ghost && !gone && !mounted.routeGone)) {
        const m = mounted; m.screen = screen; m.dataGone = gone;
        m.setUnavailable(gone || m.routeGone); recheck(m); if (!timer && !m.checking) schedule(m); opts.onChange(); return;
      }
      if (!mounted && !gone && (same(pending) || same(failure))) return;
      pending = null; failure = null;
      const mine = ++token;
      if (gone) { build(screen, { ghost: true }); return; }
      if (!screen.load) { if (hasSource(screen)) mountRoute(screen, mine); else build(screen, {}); return; }
      load(screen, mine);
    }

    return {
      show,
      // A screen the popup never saw and cannot find: keep it identified, say so, and draw nothing that could belong to another original.
      markUnavailable(id, text) {
        if (mounted && mounted.screen.id === id) { mounted.setUnavailable(true); opts.onChange(); return; }
        if (!mounted && host.querySelector('.mp-message[data-id="' + CSS.escape(id) + '"]')) return;
        token += 1; pending = null; failure = null;
        const box = message(text || 'This screen is no longer available. It may have been retracted or removed. The other screens still open.');
        box.dataset.id = id;
      },
      empty(text) { token += 1; pending = null; failure = null; message(text); },
      // Whether the canvas is drawing (or holding the draft of) this original right now.
      mounts: (id) => !!(mounted && mounted.screen.id === id),
      // What the Files view can offer for the selected original; null when there is none to act on.
      actions() {
        if (!mounted) return null;
        const s = mounted.screen;
        const gone = host.classList.contains('mp-unavailable');
        return { id: s.id, htmlHref: s.htmlHref, name: s.fileName, available: !gone,
          async png() {
            const canvas = await window.WCPictureExport.mockupCanvas(s.pngSrc, s.spec.width, s.spec.height);
            await window.WCPictureExport.save(canvas, window.WCPictureExport.fileName(s.spec.title, s.fileName));
          } };
      },
      destroy() { destroyed = true; token += 1; unmount(); },
    };
  }

  window.WCMockupPopup = { create, PNG_FAILED };
})();
