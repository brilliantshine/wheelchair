// The paired view shares one transform while each picture keeps its own loading state.
(function () {
  'use strict';
  function create({ host, zoomEl, built: initialBuilt, fixed, screen, fileUrl }) {
    let built = initialBuilt, latestBuilt = initialBuilt, checking = false, checkedAt = 0, timer = null;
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
    const right = pane('Mockup', screen ? 'Comments apply here' : null);
    const hint = document.createElement('span');
    hint.className = 'picture-hint mp-hint';
    hint.setAttribute('aria-hidden', 'true');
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
    let a = null, b = null, dead = false, syncing = false;
    const size = () => ({ width: width + 2, height: Math.max(screen?.spec.height || 0, builtHeight || 0, 1) + 2 });
    function sync(from, to, state) {
      if (dead || syncing || !from || !to) return;
      syncing = true;
      try { to.setView(state, { fitted: state.isFitted }); } finally { syncing = false; }
    }
    const options = { contentSize: size, popup: true, keyScope: true, wheelPan: true, hintEl: hint,
      hint: () => screen && window.innerWidth <= 599 ? 'Comments apply to Mockup' : undefined };
    a = window.WCPictureViewport.attach({ ...options, toolbarEl: zoomEl, bodyEl: left, contentEl: content,
      label: 'Built preview', onRender: (state) => sync(a, b, state) });
    function setViewport(viewport) {
      b = viewport;
      if (b && a) sync(a, b, a.getState());
    }
    function failed() {
      if (dead || !built?.card?.file) return;
      img.hidden = true;
      status.replaceChildren(document.createTextNode((built.reason || 'Built image unavailable.') + ' '));
      const retry = document.createElement('button');
      retry.type = 'button'; retry.className = 'btn small'; retry.textContent = 'Retry';
      retry.addEventListener('click', () => load(true));
      status.append(retry);
      status.hidden = false;
    }
    function load(retry = false) {
      img.hidden = false;
      status.hidden = true;
      img.src = fileUrl(built.card) + (retry ? '?retry=' + Date.now() : '');
    }
    img.addEventListener('load', () => {
      if (dead || !built?.card?.file || img.hidden) return;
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
      status.textContent = fixed ? (built?.reason || 'Built image unavailable.') : 'Nothing built to compare yet.';
    }
    function schedule() {
      clearTimeout(timer); timer = null;
      if (dead || !built?.card?.file || built.card.file === latestBuilt?.card?.file) return;
      timer = setTimeout(check, Math.max(0, window.WCMockupPopup.RECHECK_MS - (Date.now() - checkedAt)));
    }
    async function check() {
      if (dead || checking || !built?.card?.file || built.card.file === latestBuilt?.card?.file) return;
      checking = true;
      const shown = built;
      let response;
      try { response = await fetch(fileUrl(shown.card), { cache: 'no-store' }); }
      catch { checking = false; checkedAt = Date.now(); schedule(); return; }
      response.body?.cancel().catch(() => {});
      checking = false;
      checkedAt = Date.now();
      if (dead || built !== shown) return;
      if (response.status === 404 || response.status === 410) {
        built = latestBuilt;
        checkedAt = 0;
        if (built?.card?.file) load();
        else {
          img.hidden = true;
          builtHeight = 0;
          status.textContent = 'Nothing built to compare yet.';
          status.hidden = false;
          a.refresh();
        }
      }
      schedule();
    }
    function updateBuilt(next, { invalidate = false } = {}) {
      if (dead) return;
      if (fixed && built && !built.card?.file) return;
      latestBuilt = next;
      if (invalidate && !next && built) {
        built = null;
        clearTimeout(timer); timer = null;
        img.hidden = true;
        builtHeight = 0;
        status.textContent = 'Built image unavailable.';
        status.hidden = false;
        a.refresh();
        return;
      }
      if (!built?.card?.file) {
        built = next;
        if (built?.card?.file) load();
      } else if (!checking) schedule();
    }
    return {
      right,
      updateBuilt,
      focus() { a.viewportEl.focus({ preventScroll: true }); },
      viewportOptions: { ...options, onRender: (state) => sync(b, a, state) },
      setViewport,
      destroy() { dead = true; clearTimeout(timer); a.destroy(); root.remove(); },
    };
  }
  window.WCMockupSplit = { create };
})();
