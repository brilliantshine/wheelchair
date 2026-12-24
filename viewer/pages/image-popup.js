(function () {
  'use strict';
  // The image popup (`window.WCImagePopup`): one image over the page it was opened from, in the shared zoom and pan viewport.
  // Every page that shows an image links it with `attach`, so a plain click stays in the app; a modified or middle click keeps the
  // link's own address. A modal <dialog> sits above every sheet and panel, and the browser keeps focus inside it.
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  let current = null;

  // image: {src, title, name (the download's file name)}; opener: the link focus returns to.
  function open(image, opener) {
    if (current) return;
    const dialog = el('dialog', 'ip'); dialog.setAttribute('aria-labelledby', 'ip-title');
    dialog.tabIndex = -1; // a click on its plain parts keeps focus, and so the keys, in the popup
    const head = el('div', 'ip-head');
    const title = el('h2', 'ip-title', image.title || image.name || 'Image'); title.id = 'ip-title';
    const zoom = el('div', 'ip-zoom'); zoom.hidden = true;
    const download = el('a', 'btn small ip-download', 'Download'); download.href = image.src; download.setAttribute('download', image.name || '');
    const close = el('button', 'ip-close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close');
    head.append(title, zoom, download, close);
    const body = el('div', 'ip-body');
    dialog.append(head, body);
    document.body.append(dialog);

    const img = el('img', 'ip-image'); img.alt = image.title || image.name || ''; img.draggable = false;
    img.addEventListener('error', () => {
      zoom.hidden = true; download.hidden = true;
      const note = el('p', 'ip-error', 'This image could not be loaded.'); note.setAttribute('role', 'status');
      body.replaceChildren(note); close.focus();
    });
    img.src = image.src;
    dialog.showModal();
    const viewport = window.WCPictureViewport.attach({ toolbarEl: zoom, bodyEl: body, contentEl: img, popup: true, keyScope: true, wheelPan: true, label: 'Image: ' + title.textContent });
    viewport.viewportEl.focus({ preventScroll: true });

    // The popup is one step in the page's history, so a phone's Back closes it. Every way of closing goes through that step:
    // the popup is taken down when the browser reports it, and the page behind keeps its own scroll position.
    const restoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    history.pushState(history.state, '');
    let leaving = false;
    const leave = () => { if (leaving) return; leaving = true; history.back(); };
    function takeDown() {
      window.removeEventListener('popstate', takeDown);
      history.scrollRestoration = restoration;
      current = null;
      viewport.destroy();
      dialog.close(); dialog.remove();
      // A poll may have redrawn the opener while the popup was open: its replacement has the same address and words
      // (a picture and the "Open full size" beside it share an address).
      const same = (n) => n.getAttribute('href') === opener.getAttribute('href') && n.textContent === opener.textContent && n.getClientRects().length;
      const back = !opener || opener.isConnected ? opener : [...document.querySelectorAll('a[href]')].find(same);
      if (back) back.focus({ preventScroll: true });
    }
    window.addEventListener('popstate', takeDown);
    close.addEventListener('click', leave);
    dialog.addEventListener('cancel', (ev) => { ev.preventDefault(); leave(); });
    dialog.addEventListener('close', () => { if (current) leave(); }); // a browser may close a dialog without asking
    dialog.addEventListener('click', (ev) => { if (ev.target === dialog) leave(); }); // the backdrop
    dialog.addEventListener('keydown', (ev) => ev.stopPropagation()); // the page's own shortcuts wait
    current = dialog;
  }

  function attach(link, image) {
    link.addEventListener('click', (ev) => {
      if (ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      ev.preventDefault(); ev.stopPropagation();
      open(image, link);
    });
    return link;
  }

  // While active, the next popstate is the popup's own step: a page that redraws on popstate leaves that one alone. A page's listener
  // is added when it loads, so it runs before the popup is taken down.
  window.WCImagePopup = { attach, active: () => Boolean(current) };
})();
