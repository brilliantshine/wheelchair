// Owns the All screens canvas, its tiles, loading limit and settling.
(function () {
  'use strict';
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  function create({ host, zoomEl, onSelect, onOpen, onChange }) {
    const content = el('div', 'mockup-board');
    const controls = el('div', 'mockup-board-controls');
    content.append(controls);
    const tiles = new Map();
    let screens = [], selected = null, layout = { width: 0, height: 0, items: [] };
    let viewport, active = 0, destroyed = false;
    const media = window.matchMedia('(max-width: 599px)');
    const phone = () => media.matches;
    const chosen = () => Math.max(0, screens.findIndex((screen) => screen.id === selected));
    const size = (screen) => ({ width: screen.width > 0 ? screen.width : 1200, height: screen.height > 0 ? screen.height : 800 });
    const fitPosition = () => {
      const canvas = viewport ? viewport.viewportEl : host.querySelector('.picture-viewport');
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const item = layout.items[chosen()];
      let tx = phone() && item ? w / 2 - (item.picture.x + item.picture.width / 2) : (w - layout.width) / 2;
      let ty = (h - layout.height) / 2;
      if (item && !phone()) {
        tx += item.picture.x + tx < 0 ? -(item.picture.x + tx) : Math.min(0, w - (item.picture.x + item.picture.width + tx));
        ty += item.picture.y + ty < 0 ? -(item.picture.y + ty) : Math.min(0, h - (item.picture.y + item.picture.height + ty));
      }
      return { tx, ty };
    };
    function arrange() {
      const canvas = viewport ? viewport.viewportEl : host;
      const sample = tiles.values().next().value;
      const labelHeight = sample ? sample.label.offsetHeight + 8 : 0;
      const buttonHeight = sample ? sample.open.offsetHeight + 8 : 0;
      layout = window.WCMockupLayout.arrange({ screens: screens.map(size), width: canvas.clientWidth, height: canvas.clientHeight, phone: phone(), labelHeight, buttonHeight });
      content.style.width = layout.width + 'px';
      content.style.height = layout.height + 'px';
      screens.forEach((screen, index) => position(tiles.get(screen.id), layout.items[index]));
      const actual = zoomEl.querySelector('[data-action=zoom-actual]');
      if (actual) actual.hidden = phone();
    }
    function position(tile, item) {
      if (!tile || !item) return;
      tile.item = item;
      const p = item.picture;
      const rect = { left: p.x + 'px', top: p.y + 'px', width: p.width + 'px', height: p.height + 'px' };
      Object.assign(tile.root.style, rect);
      Object.assign(tile.control.style, rect);
      Object.assign(tile.frame.style, { width: tile.dim.width + 'px', height: tile.dim.height + 'px', transform: 'scale(' + item.scale + ')' });
    }
    const isGone = (tile) => tile.data.gone || !tile.data.screen || tile.state === 'gone' || window.WCMockupHtml.isGone(tile.data.screen);
    function paint(tile) {
      const gone = isGone(tile);
      tile.open.disabled = gone;
      tile.root.classList.toggle('is-selected', tile.data.id === selected);
      tile.root.classList.toggle('is-gone', gone);
      tile.mark.hidden = tile.data.id !== selected;
      tile.name.textContent = tile.data.name;
      tile.name.title = tile.data.name;
      tile.meta.textContent = tile.data.size || '';
      tile.root.setAttribute('aria-label', tile.data.name);
      tile.open.setAttribute('aria-label', 'Open screen ' + tile.data.name);
      tile.frame.hidden = gone || tile.state !== 'ok';
      tile.status.hidden = !gone && tile.state === 'ok';
      tile.message.textContent = gone ? 'This screen is no longer available' : tile.state === 'failed' ? 'Mockup unavailable' : 'Loading…';
      tile.retry.hidden = gone || tile.state !== 'failed';
      const state = [tile.data.id === selected, gone, tile.state, tile.data.name, tile.data.size].join('\0');
      if (tile.painted !== state) { tile.painted = state; if (onChange) onChange(); }
    }
    function makeTile(data) {
      const root = el('div', 'mockup-board-tile');
      const control = el('div', 'mockup-board-control');
      const label = el('div', 'mockup-board-label');
      const name = el('span', 'mockup-board-name');
      const meta = el('span', 'mockup-board-size');
      const mark = el('span', 'mockup-board-selected', 'Selected');
      const picture = el('div', 'mockup-board-picture');
      const frame = el('iframe', 'mockup-board-frame');
      frame.setAttribute('sandbox', ''); frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1;
      const status = el('div', 'mockup-board-status');
      const message = el('span', '', 'Loading…');
      const retry = el('button', '', 'Retry'); retry.type = 'button';
      status.append(message, retry); picture.append(frame, status);
      const open = el('button', 'mockup-board-open', 'Open screen'); open.type = 'button';
      label.append(name, meta, mark); root.append(picture); control.append(label, open); content.insertBefore(root, controls); controls.append(control);
      const tile = { root, control, label, name, meta, mark, picture, frame, status, message, retry, open, data, dim: size(data), state: 'idle', request: null };
      const press = (event) => { if ((event.detail === 0 || !viewport.consumeSuppressedClick()) && !isGone(tile)) onOpen(tile.data.id); };
      root.addEventListener('dblclick', (event) => event.stopPropagation());
      control.addEventListener('dblclick', (event) => event.stopPropagation());
      picture.addEventListener('click', press);
      open.addEventListener('click', press);
      open.addEventListener('focus', () => reveal(tile.data.id));
      retry.addEventListener('click', (event) => { event.stopPropagation(); if (viewport.consumeSuppressedClick()) return; tile.state = 'idle'; paint(tile); pump(); });
      return tile;
    }
    function visible(tile, state) {
      const item = tile.item, p = item.picture, v = viewport.viewportEl, margin = 200;
      return item.x * state.scale + state.tx < v.clientWidth + margin && (item.x + item.slotWidth) * state.scale + state.tx > -margin && p.y * state.scale + state.ty - tile.label.offsetHeight - 8 < v.clientHeight + margin && (p.y + p.height) * state.scale + state.ty + tile.open.offsetHeight + 8 > -margin;
    }
    function pump() {
      if (!viewport || destroyed) return;
      const state = viewport.getState();
      const queue = screens.map((screen, index) => ({ tile: tiles.get(screen.id), distance: Math.abs(index - chosen()) }))
        .filter(({ tile }) => tile && tile.item && tile.state === 'idle' && !isGone(tile) && visible(tile, state))
        .sort((a, b) => a.distance - b.distance);
      while (active < 4 && queue.length) load(queue.shift().tile);
    }
    async function load(tile) {
      const request = {};
      tile.request = request;
      tile.state = 'loading'; active++; paint(tile);
      const answer = await window.WCMockupHtml.load(tile.data.screen);
      active--;
      if (!destroyed && tile.request === request) {
        tile.request = null;
        if (request.invalid || isGone(tile)) tile.state = 'idle';
        else {
          tile.state = answer.state;
          if (answer.state === 'ok') tile.frame.srcdoc = answer.html;
        }
        paint(tile);
      }
      pump();
    }
    function render(state) {
      content.style.setProperty('--board-inverse', String(1 / state.scale));
      for (const tile of tiles.values()) if (tile.item) {
        const offset = tile.item.x - tile.item.picture.x;
        tile.label.style.left = offset + 'px';
        tile.label.style.width = tile.item.slotWidth * state.scale + 'px';
        tile.open.style.left = offset + 'px';
      }
      if (viewport) pump();
    }
    function reveal(id) {
      const tile = tiles.get(id);
      if (!tile || !tile.item || !viewport) return;
      const canvas = viewport.viewportEl.getBoundingClientRect();
      const picture = tile.picture.getBoundingClientRect();
      const name = tile.label.getBoundingClientRect();
      const button = tile.open.getBoundingClientRect();
      function movement(start, end, picStart, picEnd, nameStart, nameEnd, limitStart, limitEnd) {
        if (end - start <= limitEnd - limitStart) {
          return start < limitStart ? limitStart - start : end > limitEnd ? limitEnd - end : 0;
        }
        if (picEnd <= limitStart) return limitStart - picEnd + 1;
        if (picStart >= limitEnd) return limitEnd - picStart - 1;
        if (nameEnd - nameStart <= limitEnd - limitStart) {
          if (nameStart < limitStart) return limitStart - nameStart;
          if (nameEnd > limitEnd) return limitEnd - nameEnd;
        }
        return 0;
      }
      const dx = movement(Math.min(picture.left, name.left, button.left), Math.max(picture.right, name.right, button.right), picture.left, picture.right, name.left, name.right, canvas.left, canvas.right);
      const dy = movement(Math.min(picture.top, name.top, button.top), Math.max(picture.bottom, name.bottom, button.bottom), picture.top, picture.bottom, name.top, name.bottom, canvas.top, canvas.bottom);
      if (dx || dy) {
        const state = viewport.getState();
        viewport.setView({ ...state, tx: state.tx + dx, ty: state.ty + dy });
      }
    }
    function settle(event) {
      if (!phone() || !event.atFitScale || !screens.length) return;
      const center = (viewport.viewportEl.clientWidth / 2 - event.tx) / event.scale;
      const ordered = layout.items.map((item, i) => ({ i, center: item.picture.x + item.picture.width / 2 }));
      const direction = Math.abs(event.dx) > Math.abs(event.dy) ? Math.sign(event.dx) : 0;
      const candidates = ordered.filter((item) => direction < 0 ? item.center >= center : direction > 0 ? item.center <= center : true);
      const target = (candidates.length ? candidates : ordered).reduce((a, b) => Math.abs(a.center - center) < Math.abs(b.center - center) ? a : b);
      const stage = content.parentElement;
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        stage.classList.add('mockup-board-settling');
        clearTimeout(settleTimer);
        settleTimer = setTimeout(stopSettling, 220);
      }
      viewport.setView({ scale: event.scale, tx: viewport.viewportEl.clientWidth / 2 - target.center * event.scale, ty: event.ty });
      if (screens[target.i].id !== selected) onSelect(screens[target.i].id);
    }
    viewport = window.WCPictureViewport.attach({ toolbarEl: zoomEl, bodyEl: host, contentEl: content, popup: true, keyScope: true, wheelPan: true, bounds: 'edges', doubleClick: 'fit', label: 'All screens', contentSize: () => layout, fitScale: () => 1, minScale: () => 1, maxScale: () => window.WCPictureViewport.MAX_SCALE / (layout.items[chosen()]?.scale || 1), levelScale: () => layout.items[chosen()]?.scale || 1, fitPosition, fitOnResize: true, onRender: render, onResize: () => { arrange(); viewport.setHint(viewport.defaultHint()); }, onDragEnd: settle, hint: () => phone() ? 'Swipe sideways to see all screens' : 'Drag to move · pinch or use zoom controls to zoom' });
    const stage = content.parentElement;
    let settleTimer;
    const stopSettling = () => { clearTimeout(settleTimer); stage.classList.remove('mockup-board-settling'); };
    const mediaChanged = () => {
      const atFit = viewport.getState().atFitScale;
      arrange();
      viewport.setHint(viewport.defaultHint());
      if (atFit) viewport.fit(); else viewport.refresh();
    };
    media.addEventListener('change', mediaChanged);
    stage.addEventListener('transitionend', stopSettling);
    viewport.viewportEl.addEventListener('pointerdown', stopSettling);
    viewport.viewportEl.addEventListener('wheel', stopSettling, { capture: true });
    viewport.viewportEl.addEventListener('keydown', stopSettling, { capture: true });
    zoomEl.addEventListener('click', stopSettling, { capture: true });
    function update(next) {
      const ids = next.screens.map((screen) => screen.id).join('\0');
      const oldIds = screens.map((screen) => screen.id).join('\0');
      const changed = ids !== oldIds || next.screens.some((screen, i) => {
        const old = screens[i];
        return !old || old.width !== screen.width || old.height !== screen.height || old.screen?.sig !== screen.screen?.sig;
      });
      const keep = new Set(next.screens.map((screen) => screen.id));
      for (const [id, tile] of tiles) if (!keep.has(id)) { tile.request = null; tile.root.remove(); tile.control.remove(); tiles.delete(id); }
      screens = next.screens.map((screen) => ({ ...screen, screen: screen.screen ? { ...screen.screen } : screen.screen }));
      selected = next.selected;
      for (const data of screens) {
        let tile = tiles.get(data.id);
        if (!tile) { tile = makeTile(data); tiles.set(data.id, tile); }
        else if (tile.data.screen?.sig !== data.screen?.sig || tile.data.gone !== data.gone) {
          if (tile.request) tile.request.invalid = true;
          else tile.state = 'idle';
        }
        tile.data = data; tile.dim = size(data); paint(tile);
      }
      if (changed) {
        for (const data of screens) controls.append(tiles.get(data.id).control);
        arrange(); viewport.refresh(); reveal(selected);
      } else viewport.refreshControls();
      pump();
    }
    return { update, reveal, destroy() { destroyed = true; stopSettling(); media.removeEventListener('change', mediaChanged); stage.removeEventListener('transitionend', stopSettling); viewport.viewportEl.removeEventListener('pointerdown', stopSettling); viewport.viewportEl.removeEventListener('wheel', stopSettling, true); viewport.viewportEl.removeEventListener('keydown', stopSettling, true); zoomEl.removeEventListener('click', stopSettling, true); viewport.destroy(); viewport.viewportEl.remove(); zoomEl.textContent = ''; } };
  }
  window.WCMockupBoard = { create };
})();
