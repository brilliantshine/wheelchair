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
    const { toolbarEl, bodyEl, contentEl, width, height, getSpotActive } = opts;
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
    const fitBtn = control('zoom-fit', 'Center / Fit');
    toolbarEl.textContent = ''; toolbarEl.append(hintEl, group); toolbarEl.hidden = false;
    // The page's viewport-only layout (picture.css) must not reach forms, plain HTML or graphs.
    const pageEl = bodyEl.closest('.picture-page');
    if (pageEl) pageEl.classList.add('has-viewport');
    bodyEl.classList.add('is-viewport');
    bodyEl.appendChild(viewportEl);

    // ---- Transform math ----
    const contentW = () => contentEl.offsetWidth || width || 0;
    const contentH = () => contentEl.offsetHeight || height || 0;
    function fitScale() {
      const vpW = viewportEl.clientWidth; const vpH = viewportEl.clientHeight;
      const w = contentW(); const h = contentH();
      if (vpW <= 0 || vpH <= 0 || w <= 0 || h <= 0) return 1;
      const pad = vpW <= 600 ? 8 : 16;
      return Math.min(1, Math.max(1, vpW - 2 * pad) / w, Math.max(1, vpH - 2 * pad) / h);
    }
    const minScale = () => Math.min(0.1, fitScale());

    function render() {
      stage.style.transform = 'translate(' + tx + 'px, ' + ty + 'px) scale(' + scale + ')';
      stage.style.setProperty('--spot-inv-scale', String(1 / scale));
      viewportEl.dataset.zoom = scale.toFixed(4);
      viewportEl.dataset.tx = tx.toFixed(2);
      viewportEl.dataset.ty = ty.toFixed(2);
      levelBtn.textContent = Math.round(scale * 100) + '%';
      outBtn.disabled = !ready || scale <= minScale() + 0.001;
      inBtn.disabled = !ready || scale >= MAX_SCALE - 0.001;
      levelBtn.disabled = fitBtn.disabled = !ready;
    }
    function clampPan() {
      const w = contentW() * scale; const h = contentH() * scale;
      const keepX = Math.min(48, w / 2); const keepY = Math.min(48, h / 2);
      tx = clamp(tx, keepX - w, viewportEl.clientWidth - keepX);
      ty = clamp(ty, keepY - h, viewportEl.clientHeight - keepY);
    }
    function centerAt(target) {
      if (!ready) return;
      scale = clamp(target, minScale(), MAX_SCALE);
      tx = (viewportEl.clientWidth - contentW() * scale) / 2;
      ty = (viewportEl.clientHeight - contentH() * scale) / 2;
      render();
    }
    function fit() { isFitted = true; centerAt(fitScale()); }
    function showAt(target) { isFitted = false; centerAt(target); }
    // Zoom keeping the content under the viewport-inner point (px, py) where it is.
    function zoomAt(px, py, factor) {
      if (!ready) return;
      const next = clamp(scale * factor, minScale(), MAX_SCALE);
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
    const defaultHint = () => isCoarse() ? 'Drag to pan · pinch to zoom' : 'Drag to pan · scroll to zoom';
    const spotHint = (placed) => (isCoarse() ? 'Tap' : 'Click') + (placed ? ' or drag to move the selection' : ' or drag to mark a spot or area');
    const setHint = (text) => { hintEl.textContent = text; };
    setHint(defaultHint());
    outBtn.addEventListener('click', () => zoomCentre(1 / STEP));
    inBtn.addEventListener('click', () => zoomCentre(STEP));
    fitBtn.addEventListener('click', fit);
    levelBtn.addEventListener('click', () => {
      if (Math.abs(scale - 1) > 0.01) showAt(1);
      else if (fitScale() < 0.99) fit();
      else { isFitted = true; centerAt(1); }
    });

    // Native focus scrolling must never move an overflow:hidden canvas away from tx/ty.
    viewportEl.addEventListener('scroll', () => { viewportEl.scrollTop = 0; viewportEl.scrollLeft = 0; });

    viewportEl.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaMode === 2 ? ev.deltaY * viewportEl.clientHeight : ev.deltaY;
      const p = inner(ev.clientX, ev.clientY);
      zoomAt(p.x, p.y, clamp(Math.exp(-delta * (ev.ctrlKey ? 0.01 : 0.0025)), 0.5, 2));
    }, { passive: false });

    // ---- Drag and pinch ----
    const pointers = new Map();
    let pinchIds = null; let prevMid = null; let prevDist = 0;
    let dragMoved = false; let pinching = false; let suppressNextClick = false; let spaceHeld = false;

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
      // A spot gesture stays with the layer until a pinch takes over.
      const onSpot = Boolean(getSpotActive && getSpotActive() && ev.target && ev.target.closest && ev.target.closest('.spot-layer') && !(ev.pointerType === 'mouse' && (ev.button === 1 || spaceHeld)));
      pointers.set(ev.pointerId, { button: ev.button, onSpot, x: ev.clientX, y: ev.clientY, startX: ev.clientX, startY: ev.clientY, lastX: ev.clientX, lastY: ev.clientY });
      if (pointers.size === 2) {
        pinching = true; suppressNextClick = true;
        basePinch();
        pinchIds.forEach(capture);
      }
    });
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
          const next = clamp(scale * (now.dist / prevDist), minScale(), MAX_SCALE);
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
    });
    const preventMiddle = (ev) => { if (ev.button === 1) ev.preventDefault(); };
    viewportEl.addEventListener('mousedown', preventMiddle);
    viewportEl.addEventListener('auxclick', preventMiddle);
    const onPointerEnd = (ev) => endPointer(ev.pointerId);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);

    viewportEl.addEventListener('dblclick', (ev) => {
      if (getSpotActive && getSpotActive()) return;
      const f = fitScale();
      if (Math.abs(scale - f) < 0.02) {
        const p = inner(ev.clientX, ev.clientY);
        zoomAt(p.x, p.y, Math.min(MAX_SCALE, Math.max(1, f * 2)) / scale);
      } else fit();
    });

    const keys = {
      '+': () => zoomCentre(STEP), '=': () => zoomCentre(STEP), '-': () => zoomCentre(1 / STEP), '_': () => zoomCentre(1 / STEP),
      '0': fit, '1': () => showAt(1),
    };
    const onKey = (ev) => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const t = ev.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (ev.code === 'Space') {
        if (getSpotActive && getSpotActive()) { ev.preventDefault(); spaceHeld = true; }
        return;
      }
      if (!Object.prototype.hasOwnProperty.call(keys, ev.key)) return;
      ev.preventDefault(); keys[ev.key]();
    };
    const onKeyUp = (ev) => { if (ev.code === 'Space' && spaceHeld) { ev.preventDefault(); spaceHeld = false; } };
    const onBlur = () => { spaceHeld = false; };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    // ---- Opening and resizing ----
    const observer = new ResizeObserver(() => {
      const vpW = viewportEl.clientWidth; const vpH = viewportEl.clientHeight;
      const dw = vpW - prevW; const dh = vpH - prevH;
      prevW = vpW; prevH = vpH;
      if (!ready) return;
      if (isFitted) { centerAt(fitScale()); return; }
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
    if (isImage && !(contentEl.complete && contentEl.naturalWidth > 0)) contentEl.addEventListener('load', open, { once: true });
    else open();
    observer.observe(viewportEl);

    return {
      viewportEl,
      setHint,
      defaultHint,
      spotHint,
      canStartSpot: () => pointers.size === 0 && !pinching && !spaceHeld,
      consumeSuppressedClick() { const was = suppressNextClick; suppressNextClick = false; return was; },
      getState: () => ({ scale, tx, ty, fitScale: fitScale(), isFitted }),
      destroy() {
        observer.disconnect();
        window.removeEventListener('pointerup', onPointerEnd);
        window.removeEventListener('pointercancel', onPointerEnd);
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
        viewportEl.removeEventListener('mousedown', preventMiddle);
        viewportEl.removeEventListener('auxclick', preventMiddle);
        if (pageEl) pageEl.classList.remove('has-viewport');
        bodyEl.classList.remove('is-viewport');
      },
    };
  }

  window.WCPictureViewport = { attach };
})();
