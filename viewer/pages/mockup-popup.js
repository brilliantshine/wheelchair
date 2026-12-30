(function () {
  'use strict';
  // The viewer inside the Mockups popup: one original mockup at its declared size in the shared zoom and pan viewport,
  // with the "Comment on a spot" composer under it. thread/mockup-overlay.js owns the popup around it (head, history, screens, Files);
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
  const PNG_FAILED = 'This browser could not make a PNG of this mockup. Download HTML instead.';

  function actionsFor(s, available) {
    return { id: s.id, htmlHref: s.htmlHref, name: s.fileName, available,
      async png() {
        const canvas = await window.WCPictureExport.mockupCanvas(s.pngSrc, s.spec.width, s.spec.height);
        await window.WCPictureExport.save(canvas, window.WCPictureExport.fileName(s.spec.title, s.fileName));
      } };
  }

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
        if (opts.onViewport) opts.onViewport(null);
        m.viewport.destroy();
        m.btn.remove();
        m.viewport.viewportEl.remove();
      }
      host.textContent = '';
      if (opts.onComment) opts.onComment(false);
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

    // content: {html} draws fetched HTML; {ghost: true} draws an empty frame of the declared size for an
    // original that is gone: it is never fetched, and exists so an unsent draft can still be shown where it was placed.
    function build(screen, content) {
      unmount();
      const spec = screen.spec;
      const ghost = !!content.ghost;
      const frame = el(ghost ? 'div' : 'iframe', 'picture-mockup' + (ghost ? ' mp-ghost' : ''));
      if (!ghost) {
        frame.setAttribute('sandbox', '');
        frame.title = spec.title;
        frame.srcdoc = content.html;
        frame.setAttribute('scrolling', 'no');
      }
      frame.style.width = spec.width + 'px'; frame.style.height = spec.height + 'px';
      const wrap = el('div', 'picture-mockup-wrap'); wrap.appendChild(frame);
      host.classList.add('mp-has-viewer');
      let moving = false; let unavailable = false; let api = null; let centerEl = null; let veil = null; let btn = null; let ready = false;
      const placing = () => { const st = api && api.state(); return !!(st && st.active && (!st.placed || moving)); };
      const blocked = () => unavailable;
      const hintDefault = () => viewport.defaultHint();
      function centerInside() {
        const r = frame.getBoundingClientRect(); const v = viewport.viewportEl.getBoundingClientRect();
        if (!r.width || !v.width) return null;
        const cx = v.left + v.width / 2; const cy = v.top + v.height / 2;
        return cx >= r.left && cx < r.right && cy >= r.top && cy < r.bottom ? { x: cx, y: cy } : null;
      }
      function refresh() {
        if (!viewport) return;
        const on = placing();
        if (opts.onComment) opts.onComment(!!(api && api.state().active));
        const interactive = !ghost && !unavailable && opts.mode() === 'use' && !(api && api.state().active);
        host.classList.toggle('mp-interactive', interactive);
        if (!ghost) frame.tabIndex = interactive ? 0 : -1;
        host.classList.toggle('mp-placing', on);
        if (centerEl) { centerEl.hidden = !on; centerEl.classList.toggle('off', !centerInside()); }
        // The toolbar button starts a comment; once one is open the composer carries its own Cancel, so the button steps aside.
        if (api) api.repaint();
        if (btn) { const open = !!(api && api.state().active); btn.hidden = open; btn.disabled = unavailable && !open; }
      }
      function hint() {
        const st = api && api.state();
        if (!st || !st.active) viewport.setHint(!ghost && !unavailable && opts.mode() === 'use' ? 'Use links and simple controls · scripts do not run' : hintDefault());
        else if (placing()) viewport.setHint((isCoarse() ? 'Tap' : 'Click') + ' or drag to mark a spot or area, or use Place pin at center');
        else viewport.setHint('Drag to pan · pinch to zoom');
      }
      const viewport = window.WCPictureViewport.attach({
        toolbarEl: opts.zoomEl, bodyEl: host, contentEl: wrap, width: spec.width, height: spec.height,
        popup: true, keyScope: true, wheelPan: true, label: 'Mockup preview: ' + spec.title,
        getSpotActive: () => placing(),
        ...opts.viewportOptions,
        onRender: (state) => { if (mounted || api) { refresh(); hint(); } opts.viewportOptions?.onRender?.(state); },
      });
      if (opts.onViewport) opts.onViewport(viewport);
      viewport.setHint(hintDefault());
      centerEl = el('div', 'mp-center'); centerEl.hidden = true; centerEl.setAttribute('aria-hidden', 'true');
      veil = el('div', 'mp-veil', 'This screen is no longer available.'); veil.hidden = true; veil.setAttribute('role', 'status');
      viewport.viewportEl.append(centerEl, veil);
      btn = window.WCDiagram.spot(wrap, viewport.viewportEl, spec, {
        popup: true, toggleCancel: true, touchDrag: true, inset: true, label: opts.commentLabel, panelHost: opts.panelHost,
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
      mounted = { screen, viewport, api, btn, ghost, refreshMode() {
        refresh();
        hint();
      }, routeGone: !!content.routeGone, dataGone: ghost && !content.routeGone, checkedAt: Date.now(), checking: false, setUnavailable(flag) {
        unavailable = !!flag; veil.hidden = !unavailable; host.classList.toggle('mp-unavailable', unavailable);
        if (unavailable) api.cancelDrag();
        refresh();
        hint();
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
      const response = await window.WCMockupHtml.load(screen);
      if (destroyed || mine !== token) return; // A later screen or closed popup owns the canvas now.
      pending = null;
      if (response.state === 'gone' && opts.hasDraft && opts.hasDraft(screen)) {
        // Keep the draft read-only on an empty frame for its original.
        build(screen, { ghost: true, routeGone: true });
        opts.onLoadSettled?.();
        return;
      }
      if (response.state !== 'ok') {
        failure = { id: screen.id, sig: screen.sig };
        const retryable = response.state === 'failed';
        message(retryable ? 'Mockup unavailable. Please try again.' : 'Mockup unavailable.', retryable ? () => {
          if (!destroyed && mine === token) {
            failure = null;
            load(screen, ++token);
          }
        } : null);
        opts.onLoadSettled?.();
        return;
      }
      build(screen, { html: response.html });
      opts.onLoadSettled?.();
    }

    // The original's route answered 404 while the popup sits on it (or on opening it): keep its name, draft and unavailable state.
    // The popup's own timer drives this, so it keeps running when the thread's polls answer 304 and never call show().
    function schedule(m) {
      clearTimeout(timer); timer = null;
      if (destroyed || mounted !== m || !m.screen.htmlHref || m.dataGone) return;
      timer = setTimeout(() => { timer = null; if (!destroyed && mounted === m) recheck(m, true); }, Math.max(0, RECHECK_MS - (Date.now() - m.checkedAt)));
    }
    function recheck(m, force) {
      if (!m.screen.htmlHref || m.checking || m.dataGone || (!force && Date.now() - m.checkedAt < RECHECK_MS)) return;
      m.checking = true;
      clearTimeout(timer); timer = null;
      (m.ghost ? window.WCMockupHtml.load(m.screen) : window.WCMockupHtml.check(m.screen)).then(({ state, html }) => {
        m.checking = false;
        if (destroyed || mounted !== m) return;
        m.checkedAt = Date.now();
        if (state === 'gone' && !m.routeGone) {
          m.routeGone = true;
          m.setUnavailable(true);
        }
        else if (state === 'ok' && m.routeGone) {
          m.routeGone = false;
          // A gone original is drawn again only from a confirmed success on the exact source, and never when the thread's own data says it is gone.
          if (m.ghost && !m.dataGone) {
            token += 1;
            build(m.screen, { html });
            return;
          }
          m.setUnavailable(m.dataGone);
        }
        schedule(m);
        opts.onChange();
      });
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
      if (pending) opts.onLoadSettled?.();
      pending = null; failure = null;
      const mine = ++token;
      if (gone) { build(screen, { ghost: true }); return; }
      load(screen, mine);
    }

    return {
      show,
      setMode() { if (mounted) mounted.refreshMode(); },
      // A screen the popup never saw and cannot find: keep it identified, say so, and draw nothing that could belong to another original.
      markUnavailable(id, text) {
        if (mounted && mounted.screen.id === id) { mounted.setUnavailable(true); opts.onChange(); return; }
        const existing = !mounted && host.querySelector('.mp-message[data-id="' + CSS.escape(id) + '"]');
        const reason = text || 'This screen is no longer available. It may have been retracted or removed. The other screens still open.';
        if (existing && existing.textContent === reason) return;
        if (pending) opts.onLoadSettled?.();
        token += 1; pending = null; failure = null;
        const box = message(reason);
        box.dataset.id = id;
      },
      empty(text) { if (pending) opts.onLoadSettled?.(); token += 1; pending = null; failure = null; message(text); },
      // Whether the canvas is drawing (or holding the draft of) this original right now.
      mounts: (id) => !!(mounted && mounted.screen.id === id),
      // What the Files view can offer for the selected original; null when there is none to act on.
      actions() {
        if (!mounted) return null;
        const s = mounted.screen;
        const gone = host.classList.contains('mp-unavailable');
        return actionsFor(s, !gone);
      },
      destroy() { if (pending) opts.onLoadSettled?.(); destroyed = true; token += 1; pending = null; unmount(); },
    };
  }

  window.WCMockupPopup = { create, actionsFor, PNG_FAILED, RECHECK_MS };
})();
