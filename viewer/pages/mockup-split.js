// The paired view shares one transform while each picture keeps its own loading state.
(function () {
  'use strict';
  function create({ host, zoomEl, built: initialBuilt, screen, base }) {
    let built = initialBuilt, latestBuilt = initialBuilt, checking = false;
    const root = document.createElement('div');
    root.className = 'mockup-split';
    const pane = (label, hint) => {
      const half = document.createElement('section');
      half.className = 'mockup-split-half';
      const head = document.createElement('div');
      head.className = 'mockup-split-label';
      head.append(document.createTextNode(label));
      if (hint) {
        const note = document.createElement('span');
        note.className = 'mockup-split-note';
        note.textContent = hint;
        head.append(note);
      }
      const body = document.createElement('div');
      body.className = 'mockup-split-body';
      half.append(head, body);
      root.append(half);
      return body;
    };
    const left = pane('Built');
    const right = pane('Mockup', 'Comments apply here');
    if (!screen) {
      const empty = document.createElement('div');
      empty.className = 'mockup-split-status';
      empty.textContent = 'No mockup for this screen.';
      right.append(empty);
    }
    const hint = document.createElement('span');
    hint.className = 'mockup-split-hint';
    hint.textContent = 'Scroll or drag to move · pinch to zoom';
    root.append(hint);
    host.replaceChildren(root);
    const content = document.createElement('div');
    const img = document.createElement('img');
    img.alt = 'Built';
    img.draggable = false;
    content.append(img);
    const status = document.createElement('div');
    status.className = 'mockup-split-status';
    left.append(status);
    let width = screen?.spec.width || built?.width || 1;
    let builtHeight = built?.width && built?.height ? built.height * width / built.width : 0;
    let a = null, b = null, dead = false;
    const size = () => ({ width, height: Math.max(screen?.spec.height || 0, builtHeight || 0, 1) });
    function sync(from, to, state) {
      if (!dead && from && to) to.setView(state, { fitted: state.isFitted, silent: true });
    }
    const options = { contentSize: size, popup: true, keyScope: true, wheelPan: true };
    a = window.WCPictureViewport.attach({ ...options, toolbarEl: zoomEl, bodyEl: left, contentEl: content,
      label: 'Built preview', onRender: (state) => sync(a, b, state) });
    function setViewport(viewport) {
      b = viewport;
      if (b && a) sync(a, b, a.getState());
    }
    function failed() {
      status.replaceChildren(document.createTextNode('Built image unavailable. '));
      const retry = document.createElement('button');
      retry.type = 'button'; retry.className = 'btn small'; retry.textContent = 'Retry';
      retry.addEventListener('click', load);
      status.append(retry);
      status.hidden = false;
    }
    function load() {
      img.hidden = false;
      status.hidden = true;
      img.src = base + '/files/' + encodeURIComponent(built.card.file) + '?retry=' + Date.now();
    }
    img.addEventListener('load', () => {
      if (dead) return;
      if (!screen) width = img.naturalWidth;
      builtHeight = img.naturalHeight * width / img.naturalWidth;
      img.style.width = width + 'px';
      img.style.height = builtHeight + 'px';
      status.hidden = true;
      a.refresh();
    });
    img.addEventListener('error', failed);
    if (built?.card?.file) load();
    else {
      img.hidden = true;
      status.textContent = 'Nothing built to compare yet.';
    }
    function updateBuilt(next) {
      latestBuilt = next;
      if (built?.card?.file === next?.card?.file || checking || dead) return;
      if (!built?.card?.file) {
        built = next;
        if (built?.card?.file) load();
        return;
      }
      checking = true;
      const shown = built;
      fetch(base + '/files/' + encodeURIComponent(shown.card.file), { cache: 'no-store' }).then((response) => {
        if (dead || built !== shown || (response.status !== 404 && response.status !== 410)) return;
        built = latestBuilt;
        if (built?.card?.file) load();
        else {
          img.hidden = true;
          builtHeight = 0;
          status.textContent = 'Nothing built to compare yet.';
          status.hidden = false;
          a.refresh();
        }
      }).catch(() => {}).finally(() => { checking = false; });
    }
    return {
      right,
      updateBuilt,
      viewportOptions: { ...options, onRender: (state) => sync(b, a, state) },
      setViewport,
      destroy() { dead = true; a.destroy(); root.remove(); },
    };
  }
  window.WCMockupSplit = { create };
})();
