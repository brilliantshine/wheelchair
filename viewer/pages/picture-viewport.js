(function () {
  'use strict';
  // Zoom, pan and center for one fixed-size picture (a mockup or a screenshot) on the app's picture page.
  // The picture keeps its own pixel size; only `.picture-stage` is transformed.
  const MAX_SCALE = 4;
  const STEP = 1.25;
  const DRAG_PX = 6;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const isCoarse = () => window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 600;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function attach(opts) {
    // The Mockups popup passes `popup` (explicit Fit and actual-size controls, the hint inside the canvas), `keyScope` (true, or an element: keys act only
    // while focus is in the canvas or that element and never on the window), `wheelPan` (a plain wheel moves the view; ctrl or pinch zooms) and
    // `onRender`. The picture page passes none of them and keeps its window-wide keys and wheel zoom.
    const { toolbarEl, bodyEl, contentEl, width, height, getSpotActive, keyScope, wheelPan, popup, onRender, label } = opts;
    const listeners = new AbortController();
    const isImage = contentEl.tagName === 'IMG';
    let scale = 1; let tx = 0; let ty = 0;
    let isFitted = true;
    let ready = false;
    let prevW = 0; let prevH = 0;

    // ---- DOM ----
    const viewportEl = el('div', 'picture-viewport');
    const stage = el('div', 'picture-stage');
    stage.appendChild(contentEl); viewportEl.appendChild(stage);

    const hintEl = el('span', 'picture-hint');
    const group = el('div', 'picture-zoom-controls');
    group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'Zoom controls');
    function control(action, text, label) {
      const b = el('button', '', text); b.type = 'button'; b.dataset.action = action;
      if (label) b.setAttribute('aria-label', label);
      group.appendChild(b); return b;
    }
    const outBtn = control('zoom-out', '−', 'Zoom out');
    const levelBtn = control('zoom-reset', '100%', 'Reset zoom');
    const inBtn = control('zoom-in', '+', 'Zoom in');
    const fitBtn = control('zoom-fit', popup ? 'Fit' : 'Center / Fit', popup ? 'Fit to view' : undefined);
    const actualBtn = popup ? control('zoom-actual', '100%', 'Actual size') : null;
    toolbarEl.textContent = ''; toolbarEl.append(...(popup ? [group] : [hintEl, group])); toolbarEl.hidden = false;
    if (popup) { hintEl.classList.add('mp-hint'); hintEl.setAttribute('aria-hidden', 'true'); }
    // The page's viewport-only layout (picture.css) must not reach forms, plain HTML or graphs.
    const pageEl = bodyEl.closest('.picture-page');
    if (pageEl) pageEl.classList.add('has-viewport');
    bodyEl.classList.add('is-viewport');
    bodyEl.appendChild(viewportEl);
    if (popup) viewportEl.appendChild(hintEl);
    if (keyScope) {
      viewportEl.tabIndex = 0;
      viewportEl.setAttribute('role', 'group');
      viewportEl.setAttribute('aria-roledescription', 'zoomable preview');
      viewportEl.setAttribute('aria-label', label || 'Preview');
    }

    // ---- Transform math ----
    const contentW = () => opts.contentSize ? opts.contentSize().width : contentEl.offsetWidth || width || 0;
    const contentH = () => opts.contentSize ? opts.contentSize().height : contentEl.offsetHeight || height || 0;
    function fitScale() {
      if (opts.fitScale) return opts.fitScale();
      const vpW = viewportEl.clientWidth; const vpH = viewportEl.clientHeight;
      const w = contentW(); const h = contentH();
      if (vpW <= 0 || vpH <= 0 || w <= 0 || h <= 0) return 1;
      const pad = vpW <= 600 ? 8 : 16;
      // The popup's wide canvas leaves a breathing margin on each side (8.5% of its width, at most 97px); narrow views keep the small pad.
      const padX = popup && vpW > 600 ? Math.min(97, Math.round(vpW * 0.085)) : pad;
      return Math.min(1, Math.max(1, vpW - 2 * padX) / w, Math.max(1, vpH - 2 * pad) / h);
    }
    const minScale = () => opts.minScale ? opts.minScale() : Math.min(0.1, fitScale());
    const maxScale = () => opts.maxScale ? opts.maxScale() : MAX_SCALE;
    const levelScale = () => opts.levelScale ? opts.levelScale() : 1;
    const atFitScale = () => Math.abs(scale - fitScale()) < 0.005;

    function render(silent = false) {
      stage.style.transform = 'translate(' + tx + 'px, ' + ty + 'px) scale(' + scale + ')';
      stage.style.setProperty('--spot-inv-scale', String(1 / scale));
      viewportEl.dataset.zoom = scale.toFixed(4);
      viewportEl.dataset.tx = tx.toFixed(2);
      viewportEl.dataset.ty = ty.toFixed(2);
      levelBtn.textContent = Math.round(scale * levelScale() * 100) + '%';
      outBtn.disabled = !ready || scale <= minScale() + 0.001;
      inBtn.disabled = !ready || scale >= maxScale() - 0.001;
      levelBtn.disabled = fitBtn.disabled = !ready;
      if (actualBtn) {
        // The popup marks which of Fit and actual size the view is at.
        actualBtn.disabled = !ready;
        const onFit = isFitted, onActual = Math.abs(scale * levelScale() - 1) < 0.005;
        fitBtn.classList.toggle('on', onFit); fitBtn.setAttribute('aria-pressed', String(onFit));
        actualBtn.classList.toggle('on', onActual); actualBtn.setAttribute('aria-pressed', String(onActual));
      }
      if (onRender && !silent) onRender({ scale, tx, ty, isFitted });
    }
    function clampPan() {
      const w = contentW() * scale; const h = contentH() * scale;
      if (opts.bounds === 'edges') {
        tx = w <= viewportEl.clientWidth ? (viewportEl.clientWidth - w) / 2 : clamp(tx, viewportEl.clientWidth - w, 0);
        ty = h <= viewportEl.clientHeight ? (viewportEl.clientHeight - h) / 2 : clamp(ty, viewportEl.clientHeight - h, 0);
        return;
      }
      const keepX = Math.min(48, w / 2); const keepY = Math.min(48, h / 2);
      tx = clamp(tx, keepX - w, viewportEl.clientWidth - keepX);
      ty = clamp(ty, keepY - h, viewportEl.clientHeight - keepY);
    }
    function centerAt(target) {
      if (!ready) return;
      scale = clamp(target, minScale(), maxScale());
      tx = (viewportEl.clientWidth - contentW() * scale) / 2;
      ty = (viewportEl.clientHeight - contentH() * scale) / 2;
      render();
    }
    function fit() {
      if (!ready) return;
      isFitted = true;
      if (!opts.fitPosition) { centerAt(fitScale()); return; }
      scale = clamp(fitScale(), minScale(), maxScale());
      ({ tx, ty } = opts.fitPosition());
      clampPan(); render();
    }
    function showAt(target) { isFitted = false; centerAt(target); }
    // Zoom keeping the content under the viewport-inner point (px, py) where it is.
    function zoomAt(px, py, factor) {
      if (!ready) return;
      const next = clamp(scale * factor, minScale(), maxScale());
      tx = px - (px - tx) * (next / scale);
      ty = py - (py - ty) * (next / scale);
      scale = next; isFitted = false;
      clampPan(); render();
    }
    const zoomCentre = (factor) => zoomAt(viewportEl.clientWidth / 2, viewportEl.clientHeight / 2, factor);
    // Client coordinates to the stage's coordinate space: inside the viewport's border.
    function inner(clientX, clientY) {
      const r = viewportEl.getBoundingClientRect();
      return { x: clientX - r.left - viewportEl.clientLeft, y: clientY - r.top - viewportEl.clientTop };
    }

    // ---- Toolbar ----
    const defaultHint = () => opts.hint !== undefined ? (typeof opts.hint === 'function' ? opts.hint() : opts.hint) : isCoarse() ? 'Drag to pan · pinch to zoom' : wheelPan ? 'Scroll or drag to move · pinch to zoom' : 'Drag to pan · scroll to zoom';
    const spotHint = (placed) => (isCoarse() ? 'Tap' : 'Click') + (placed ? ' or drag to move the selection' : ' or drag to mark a spot or area');
    const setHint = (text) => { hintEl.textContent = text; };
    setHint(defaultHint());
    outBtn.addEventListener('click', () => zoomCentre(1 / STEP), { signal: listeners.signal });
    inBtn.addEventListener('click', () => zoomCentre(STEP), { signal: listeners.signal });
    fitBtn.addEventListener('click', fit, { signal: listeners.signal });
    if (actualBtn) actualBtn.addEventListener('click', () => showAt(1 / levelScale()), { signal: listeners.signal });
    function panBy(dx, dy) {
      if (!ready) return;
      tx += dx; ty += dy; isFitted = false;
      clampPan(); render();
    }
    levelBtn.addEventListener('click', () => {
      if (Math.abs(scale * levelScale() - 1) > 0.01) showAt(1 / levelScale());
      else if (Math.abs(fitScale() * levelScale() - 1) > 0.01) fit();
      else { isFitted = true; centerAt(1 / levelScale()); }
    }, { signal: listeners.signal });

    // Native focus scrolling must never move an overflow:hidden canvas away from tx/ty.
    viewportEl.addEventListener('scroll', () => { viewportEl.scrollTop = 0; viewportEl.scrollLeft = 0; }, { signal: listeners.signal });

    viewportEl.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      if (wheelPan && !ev.ctrlKey) {
        const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? viewportEl.clientHeight : 1;
        let dx = ev.deltaX * unit; let dy = ev.deltaY * unit;
        if (ev.shiftKey && dx === 0) { dx = dy; dy = 0; }
        panBy(-dx, -dy);
        return;
      }
      const delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaMode === 2 ? ev.deltaY * viewportEl.clientHeight : ev.deltaY;
      const p = inner(ev.clientX, ev.clientY);
      zoomAt(p.x, p.y, clamp(Math.exp(-delta * (ev.ctrlKey ? 0.01 : 0.0025)), 0.5, 2));
    }, { passive: false, signal: listeners.signal });


    // ---- Drag and pinch ----
    const pointers = new Map();
    let pinchIds = null; let prevMid = null; let prevDist = 0;
    let dragMoved = false; let pinching = false; let suppressNextClick = false; let spaceHeld = false; let spaceUsed = false;

    function capture(pointerId) { try { viewportEl.setPointerCapture(pointerId); } catch (e) { /* the pointer is already gone */ } }
    function pair() {
      const a = pinchIds && pointers.get(pinchIds[0]); const b = pinchIds && pointers.get(pinchIds[1]);
      if (!a || !b) return null;
      return { mid: inner((a.lastX + b.lastX) / 2, (a.lastY + b.lastY) / 2), dist: Math.hypot(b.lastX - a.lastX, b.lastY - a.lastY) };
    }
    function basePinch() {
      pinchIds = Array.from(pointers.keys()).slice(0, 2);
      const now = pair();
      prevMid = now.mid; prevDist = now.dist;
    }
    function endPointer(pointerId) {
      if (!pointers.has(pointerId)) return;
      pointers.delete(pointerId);
      if (pinching && pointers.size >= 2 && !pinchIds.every((i) => pointers.has(i))) basePinch();
      if (pointers.size === 0) {
        dragMoved = false; pinching = false; pinchIds = null; prevMid = null; prevDist = 0;
        viewportEl.classList.remove('is-panning');
        // suppressNextClick stays until the click consumes it or the next pointerdown resets it.
      }
    }

    viewportEl.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0 && ev.button !== 1) return;
      if (ev.pointerType === 'mouse' && ev.button === 1) ev.preventDefault();
      if (pointers.size === 0) { dragMoved = false; pinching = false; pinchIds = null; suppressNextClick = false; }
      if (keyScope && document.activeElement !== viewportEl && !(ev.target.closest && ev.target.closest('textarea, input, button'))) viewportEl.focus({ preventScroll: true });
      // A spot gesture stays with the layer until a pinch takes over.
      const onSpot = Boolean(getSpotActive && getSpotActive() && ev.target && ev.target.closest && ev.target.closest('.spot-layer') && !(ev.pointerType === 'mouse' && (ev.button === 1 || spaceHeld)));
      if (spaceHeld && ev.pointerType === 'mouse' && ev.button === 0) spaceUsed = true;
      pointers.set(ev.pointerId, { button: ev.button, onSpot, x: ev.clientX, y: ev.clientY, startX: ev.clientX, startY: ev.clientY, lastX: ev.clientX, lastY: ev.clientY });
      if (pointers.size === 2) {
        pinching = true; suppressNextClick = true;
        basePinch();
        pinchIds.forEach(capture);
      }
    }, { signal: listeners.signal });
    viewportEl.addEventListener('pointermove', (ev) => {
      const p = pointers.get(ev.pointerId);
      if (!p) return;
      if (ev.pointerType === 'mouse' && (ev.buttons & (p.button === 1 ? 4 : 1)) === 0) { endPointer(ev.pointerId); return; }
      p.lastX = ev.clientX; p.lastY = ev.clientY;
      if (pinching) {
        p.x = ev.clientX; p.y = ev.clientY;
        if (!pinchIds || !pinchIds.includes(ev.pointerId)) return;
        const now = pair();
        if (!now) return;
        if (ready && prevDist > 0 && now.dist > 0) {
          const next = clamp(scale * (now.dist / prevDist), minScale(), maxScale());
          tx = prevMid.x - (prevMid.x - tx) * (next / scale) + (now.mid.x - prevMid.x);
          ty = prevMid.y - (prevMid.y - ty) * (next / scale) + (now.mid.y - prevMid.y);
          scale = next; isFitted = false;
          clampPan(); render();
        }
        prevMid = now.mid; prevDist = now.dist;
        return;
      }
      if (pointers.size !== 1 || p.onSpot) return;
      if (!dragMoved) {
        // p.x/p.y stay at the start until the threshold, so the first pan includes that travel.
        if (Math.hypot(ev.clientX - p.startX, ev.clientY - p.startY) < DRAG_PX) return;
        dragMoved = true; suppressNextClick = true;
        viewportEl.classList.add('is-panning');
        capture(ev.pointerId);
      }
      if (!ready) return;
      tx += ev.clientX - p.x; ty += ev.clientY - p.y;
      p.x = ev.clientX; p.y = ev.clientY;
      isFitted = false;
      clampPan(); render();
    }, { signal: listeners.signal });
    const preventMiddle = (ev) => { if (ev.button === 1) ev.preventDefault(); };
    viewportEl.addEventListener('mousedown', preventMiddle);
    viewportEl.addEventListener('auxclick', preventMiddle);
    const onPointerEnd = (ev) => {
      const p = pointers.get(ev.pointerId);
      if (ev.type === 'pointerup' && p && dragMoved && !pinching && opts.onDragEnd) {
        opts.onDragEnd({ dx: ev.clientX - p.startX, dy: ev.clientY - p.startY, tx, ty, scale, isFitted, atFitScale: atFitScale(), pointerType: ev.pointerType });
      }
      endPointer(ev.pointerId);
    };
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);

    viewportEl.addEventListener('dblclick', (ev) => {
      if (getSpotActive && getSpotActive()) return;
      if (opts.doubleClick === 'fit') { fit(); return; }
      const f = fitScale();
      if (Math.abs(scale - f) < 0.02) {
        const p = inner(ev.clientX, ev.clientY);
        zoomAt(p.x, p.y, Math.min(maxScale(), Math.max(1 / levelScale(), f * 2)) / scale);
      } else fit();
    }, { signal: listeners.signal });

    const keys = {
      '+': () => zoomCentre(STEP), '=': () => zoomCentre(STEP), '-': () => zoomCentre(1 / STEP), '_': () => zoomCentre(1 / STEP),
      '0': fit, '1': () => showAt(1 / levelScale()),
    };
    const ARROWS = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    // Space held while placing turns a drag into a pan. On a button (the placement controls beside the canvas) a plain Space keeps its own job:
    // it is not stopped here and the button activates on release, unless the Space was used to drag.
    function onSpace(ev) {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const t = ev.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (!(getSpotActive && getSpotActive())) return;
      if (!(t && t.tagName === 'BUTTON')) ev.preventDefault();
      if (!spaceHeld) spaceUsed = false;
      spaceHeld = true;
    }
    const onBodyKey = (ev) => { if (ev.code === 'Space' && !viewportEl.contains(ev.target)) onSpace(ev); };
    const onBodyFocusOut = (ev) => { if (!ev.relatedTarget || !bodyEl.contains(ev.relatedTarget)) { spaceHeld = false; spaceUsed = false; } };
    const onKey = (ev) => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const t = ev.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (ev.code === 'Space') { onSpace(ev); return; }
      if (keyScope && Object.prototype.hasOwnProperty.call(ARROWS, ev.key)) {
        const step = ev.shiftKey ? 192 : 48;
        ev.preventDefault(); panBy(ARROWS[ev.key][0] * step, ARROWS[ev.key][1] * step);
        return;
      }
      if (!Object.prototype.hasOwnProperty.call(keys, ev.key)) return;
      ev.preventDefault(); keys[ev.key]();
    };
    const onKeyUp = (ev) => {
      if (ev.code !== 'Space' || !spaceHeld) return;
      if (spaceUsed || !(ev.target && ev.target.tagName === 'BUTTON')) ev.preventDefault();
      spaceHeld = false; spaceUsed = false;
    };
    const onBlur = () => { spaceHeld = false; spaceUsed = false; };
    const keyTarget = keyScope === true ? viewportEl : keyScope || window;
    keyTarget.addEventListener('keydown', onKey);
    if (keyScope === true) { bodyEl.addEventListener('keydown', onBodyKey); bodyEl.addEventListener('focusout', onBodyFocusOut); }
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    // ---- Opening and resizing ----
    const observer = new ResizeObserver(() => {
      if (opts.onResize) opts.onResize();
      const vpW = viewportEl.clientWidth; const vpH = viewportEl.clientHeight;
      const dw = vpW - prevW; const dh = vpH - prevH;
      prevW = vpW; prevH = vpH;
      if (!ready) return;
      if (isFitted || (opts.fitOnResize && atFitScale())) { fit(); return; }
      tx += dw / 2; ty += dh / 2;
      clampPan(); render();
    });
    function open() {
      if (isImage) {
        if (!contentEl.naturalWidth) return; // broken image: nothing to fit
        contentEl.style.width = contentEl.naturalWidth + 'px';
        contentEl.style.height = contentEl.naturalHeight + 'px';
      }
      ready = true;
      prevW = viewportEl.clientWidth; prevH = viewportEl.clientHeight;
      fit();
    }
    render();
    if (isImage && !(contentEl.complete && contentEl.naturalWidth > 0)) contentEl.addEventListener('load', open, { once: true, signal: listeners.signal });
    else open();
    observer.observe(viewportEl);

    return {
      viewportEl,
      setHint,
      defaultHint,
      spotHint,
      canStartSpot: () => pointers.size === 0 && !pinching && !spaceHeld,
      consumeSuppressedClick() { const was = suppressNextClick; suppressNextClick = false; return was; },
      getState: () => ({ scale, tx, ty, fitScale: fitScale(), isFitted, atFitScale: atFitScale() }),
      fit,
      setView(view, { fitted = false, silent = false } = {}) {
        scale = clamp(view.scale, minScale(), maxScale());
        tx = view.tx; ty = view.ty; isFitted = fitted;
        prevW = viewportEl.clientWidth; prevH = viewportEl.clientHeight;
        clampPan(); render(silent);
      },
      refresh() { if (isFitted) fit(); else { clampPan(); render(); } },
      refreshControls() { render(true); },
      destroy() {
        listeners.abort();
        observer.disconnect();
        window.removeEventListener('pointerup', onPointerEnd);
        window.removeEventListener('pointercancel', onPointerEnd);
        keyTarget.removeEventListener('keydown', onKey);
        bodyEl.removeEventListener('keydown', onBodyKey); bodyEl.removeEventListener('focusout', onBodyFocusOut);
        spaceHeld = false; spaceUsed = false;
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
        viewportEl.removeEventListener('mousedown', preventMiddle);
        viewportEl.removeEventListener('auxclick', preventMiddle);
        if (pageEl) pageEl.classList.remove('has-viewport');
        bodyEl.classList.remove('is-viewport');
      },
    };
  }

  window.WCPictureViewport = { attach, MAX_SCALE };
})();
