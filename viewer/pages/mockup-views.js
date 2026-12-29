// Owns the popup view choice, interaction mode and built comparison.
// The popup supplies the set, selection and callbacks.
(function () {
  'use strict';
  function openingView(opts, member) {
    return opts.openingView || (member || opts.card ? 'one' : 'all');
  }
  function popupScreen(card, ctx, T) {
    const file = window.WCDiagram.artifactName(card);
    const spec = {
      plan: card.plan,
      artifact: card.artifact,
      graph: card.graph,
      width: card.width,
      height: card.height,
      title: card.title || file,
    };
    const base = {
      id: card.id,
      card,
      spec,
      fileName: file,
      draftKey: 'popup|' + card.id + '|' + file,
      sig: JSON.stringify([card.id, card.plan, file, card.width, card.height, card.title]),
    };
    const x = card.popup;
    if (x && x.kind === 'comparison') {
      const url = T + '/comparison/' + encodeURIComponent(x.group) + '/' + encodeURIComponent(x.entry);
      return { ...base, draftKey: 'popup|' + card.id + '|' + x.file, htmlHref: url + '/download', pngSrc: url + '/mockup' };
    }
    if (x && x.kind === 'image') {
      const src = window.WCDiagram.source({ format: 'mockup', id: null, plan: card.plan, artifact: card.artifact, graph: card.graph }, ctx);
      return { ...base, htmlHref: src + '&download=1', pngSrc: src };
    }
    const src = window.WCDiagram.source(
      { format: 'mockup', id: card.id, plan: card.plan, artifact: card.artifact, graph: card.graph },
      ctx,
    );
    return { ...base, htmlHref: T + '/mockups/' + encodeURIComponent(card.id) + '/download', pngSrc: src };
  }
  function selectedActions(o) {
    if (!o) return null;
    if (o.views.view() !== 'all') return o.viewer?.actions();
    const selected = o.boardScreens?.find((screen) => screen.id === o.state.member);
    if (!selected?.screen) return null;
    return window.WCMockupPopup.actionsFor(selected.screen, !selected.gone && !window.WCMockupHtml.isGone(selected.screen));
  }
  async function downloadPng(o, current) {
    const a = selectedActions(o);
    if (!o || !a || !a.available || a.id !== o.state.member) return;
    // PNG progress belongs to the original that started it, even if the selection changes.
    const mine = o.png.get(a.id) || { busy: false, failed: false };
    if (mine.busy) return;
    o.png.set(a.id, mine);
    mine.busy = true;
    mine.failed = false;
    paintFilesView(o);
    try {
      await a.png();
    } catch {
      mine.failed = true;
    }
    mine.busy = false;
    if (current() === o) paintFilesView(o);
  }
  function paintFilesView(o) {
    if (!o) return;
    o.filesBtn.setAttribute('aria-expanded', String(o.filesOpen));
    o.filesView.hidden = !o.filesOpen;
    const sel = o.state?.member;
    const a = selectedActions(o);
    const live = !!(a && a.id === sel && a.available);
    if (live) {
      o.htmlLink.href = a.htmlHref;
      o.htmlLink.setAttribute('download', (a.name || 'mockup') + '.html');
      o.htmlLink.removeAttribute('aria-disabled');
    } else {
      o.htmlLink.removeAttribute('href');
      o.htmlLink.removeAttribute('download');
      o.htmlLink.setAttribute('aria-disabled', 'true');
    }
    o.htmlLink.classList.toggle('disabled', !live);
    const mine = (sel && o.png.get(sel)) || { busy: false, failed: false };
    o.pngBtn.disabled = !live || mine.busy;
    o.pngBtn.setAttribute('aria-busy', String(mine.busy));
    o.filesNote.textContent = window.WCMockupPopup.PNG_FAILED;
    o.filesNote.hidden = !(o.filesOpen && mine.failed);
  }
  function showSelected(o, cardId, deps) {
    if (deps.current() !== o || !o.stage) return;
    if (!o.viewer)
      o.viewer = window.WCMockupPopup.create({
        canvasHost: o.split ? o.split.right : o.stage,
        zoomEl: o.split ? o.splitZoom : o.zoomEl,
        viewportOptions: o.split?.viewportOptions,
        onViewport: (viewport) => {
          o.split?.setViewport(viewport);
          if (viewport && o.focusCanvas) {
            if (document.activeElement === document.body || document.activeElement === o.focusCanvas) viewport.viewportEl.focus({ preventScroll: true });
            o.focusCanvas = null;
          }
        },
        onLoadSettled: () => { o.focusCanvas = null; },
        panelHost: o.split ? o.stage : null,
        commentLabel: o.split ? 'Comment on mockup' : null,
        spotHostEl: o.spotHostEl,
        canSend: deps.canSend,
        send: deps.send,
        hasDraft: (screen) => deps.drafts.has(screen.id),
        onDraft: (screen, active) => {
          if (active) deps.drafts.set(screen.id, screen.card);
          else deps.drafts.delete(screen.id);
        },
        onChange: () => paintFilesView(deps.current()),
        onComment: (active) => o.views.setDisabled(active),
        mode: () => o.split ? 'move' : o.views.mode(),
      });
    if (!cardId) {
      o.focusCanvas = null;
      o.viewer.empty('There are no screens to show.');
      return;
    }
    // Resolve fresh on every call so a poll cannot change the identity being drawn.
    const result = deps.resolve(o, cardId);
    // Draw a gone original only when it is mounted or holds the reader’s draft.
    if (result.missing) {
      o.focusCanvas = null;
      o.viewer.markUnavailable(cardId, 'No mockup for this screen.');
    } else if (!result.card || (result.gone && !deps.drafts.has(cardId) && !o.viewer.mounts(cardId))) {
      o.focusCanvas = null;
      o.viewer.markUnavailable(cardId);
    }
    else o.viewer.show(popupScreen(result.card, deps.context, deps.base), { gone: result.gone });
  }
  // Gallery pictures and future comparison-entry pictures are selected here.
  function builtFor(o, deps) {
    const fixed = o.screens.get(o.state.member);
    if (!fixed?.popup) return deps.built?.[o.state.member] || null;
    const built = fixed.built, image = built?.card, x = fixed.popup;
    if (!image || built.availability !== 'available' || !deps.sentAvailable(image)) return null;
    if (x.kind === 'comparison') {
      const group = deps.comparisonGroup(x.group);
      if (group) {
        const live = group.comparison.entries.find((entry) => entry.id === x.entry)?.built;
        if (live?.availability !== 'available' || live.card?.id !== image.id || live.card?.file !== image.file) return null;
      }
    } else if (x.kind === 'image') {
      const live = deps.imageCard(x.card);
      if (live && (live.retracted_at || live.replaced || live.file !== image.file)) return null;
    }
    return built;
  }
  function clearSplit(o) {
    if (!o.split) return;
    o.viewer?.destroy();
    o.viewer = null;
    o.split.destroy();
    o.split = null;
  }
  function showView(o, deps) {
    if (!o.stage || !o.stage.isConnected) return;
    const choices = [{ id: 'one', label: 'One screen' }];
    if (o.ids.length > 1) choices.push({ id: 'all', label: 'All screens' });
    if (builtFor(o, deps) || o.views.view() === 'split') choices.push({ id: 'split', label: 'Built vs mockup' });
    const focusedCanvas = document.activeElement;
    const canvasFocused = o.stage.contains(focusedCanvas);
    const switchFocused = o.views.views.contains(document.activeElement);
    const previousView = o.renderedView;
    o.views.setOffered(choices);
    if (o.openingView) {
      const initial = o.openingView;
      o.openingView = null;
      o.views.setView(initial);
    }
    const all = o.views.view() === 'all';
    const split = o.views.view() === 'split';
    if (o.split && (!split || o.splitMember !== o.state.member)) clearSplit(o);
    if (canvasFocused && previousView === 'split' && o.views.view() === 'one') o.focusCanvas = focusedCanvas;
    if ((canvasFocused && previousView && (previousView !== 'split' || all) && previousView !== o.views.view()) || (switchFocused && o.views.views.hidden)) {
      const target = all || split ? o.views.views.querySelector('[aria-pressed="true"]') : o.views.modes.querySelector('button');
      target?.focus();
    }
    o.renderedView = o.views.view();
    o.dialog.classList.toggle('mo-all', all);
    o.dialog.classList.toggle('mo-split', split);
    o.views.modes.hidden = all || split;
    o.spotHostEl.hidden = all;
    o.prevBtn.hidden = o.nextBtn.hidden = all || o.ids.length < 2;
    o.nameEl.hidden = all;
    if (!all) {
      if (o.board) {
        o.board.destroy();
        o.board = null;
      }
      if (split && !o.split) {
        o.viewer?.destroy();
        o.viewer = null;
        const card = deps.resolve(o, o.state.member).card;
        o.splitMember = o.state.member;
        o.splitZoom = document.createElement('div');
        o.split = window.WCMockupSplit.create({ host: o.stage, zoomEl: o.zoomEl,
          built: builtFor(o, deps), screen: card && !card.missing ? popupScreen(card, deps.context, deps.base) : null, fileUrl: deps.sentUrl });
        if (canvasFocused) { o.split.focus(); o.focusCanvas = null; }
      }
      if (split) o.split.updateBuilt(builtFor(o, deps), { invalidate: !!o.fixed?.screens });
      showSelected(o, o.state.member, deps);
      return;
    }
    if (o.viewer) {
      o.viewer.destroy();
      o.viewer = null;
    }
    const boardKey = o.fixed ? JSON.stringify(o.fixed.ids) : o.state.version;
    if (o.board && o.boardKey !== boardKey) {
      o.board.destroy();
      o.board = null;
    }
    if (!o.board) {
      o.boardKey = boardKey;
      o.board = window.WCMockupBoard.create({
        host: o.stage, zoomEl: o.zoomEl,
        onSelect: (id) => o.group.pick(id, { announce: true, fromBoard: true }),
        onOpen: (id) => {
          o.group.pick(id, { announce: true });
          o.views.setView('one');
          o.views.views.querySelector('[aria-pressed="true"]')?.focus();
        },
        onChange: () => paintFilesView(deps.current()),
      });
      o.zoomEl.hidden = false;
    }
    const screens = o.ids.map((id) => {
      const result = deps.resolve(o, id);
      const card = result.card;
      return { id, name: card?.title || 'Unavailable screen', width: card?.width, height: card?.height,
        size: card?.width && card?.height ? card.width + ' × ' + card.height : '',
        screen: card && !result.missing && !card.missing ? popupScreen(card, deps.context, deps.base) : null, missing: result.missing, gone: result.gone };
    });
    o.boardScreens = screens;
    o.board.update({ screens, selected: o.state.member });
  }
  function destroy(o) {
    o.viewer?.destroy();
    o.board?.destroy();
    o.split?.destroy();
  }
  function reveal(o, id) {
    o.board?.reveal(id);
  }
  function picked(o, id, how) {
    if (!how.fromBoard) reveal(o, id);
  }
  function paintHeading(o, count, version) {
    if (o.views.view() === 'split') {
      const full = 'Built vs mockup · ' + count + (count === 1 ? ' screen' : ' screens');
      o.title.textContent = o.phone.matches ? 'Built vs mockup' : full;
      if (o.phone.matches) o.title.setAttribute('aria-label', full);
      else o.title.removeAttribute('aria-label');
      o.title.removeAttribute('title');
      return;
    }
    if (!o.phone.matches || o.views.view() !== 'all') return;
    o.title.textContent = count + (count === 1 ? ' screen' : ' screens') + (version ? ' · V' + version : '');
    o.title.removeAttribute('title');
    o.title.removeAttribute('aria-label');
  }
  function create(onMode, onView = () => {}) {
    let mode = 'use';
    let view = 'one';
    let offered = [];
    const initial = [{ id: 'one', label: 'One screen' }];
    let keys = null;
    const views = document.createElement('div');
    views.className = 'mo-views';
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', 'Mockup view');
    const modes = document.createElement('div');
    modes.className = 'mo-modes';
    modes.setAttribute('role', 'group');
    modes.setAttribute('aria-label', 'Mockup interaction');
    const buttons = ['move', 'use'].map((value) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = value === 'move' ? 'Move' : 'Use it';
      button.addEventListener('click', () => {
        mode = value;
        refresh();
        onMode(mode);
      });
      modes.append(button);
      return button;
    });
    function setView(id) {
      if (!offered.some((item) => item.id === id) || id === view) return;
      view = id;
      refresh();
      onView(view);
    }
    function refresh() {
      Array.from(views.children).forEach((button, i) => button.setAttribute('aria-pressed', String(offered[i].id === view)));
      views.hidden = offered.length < 2;
      buttons.forEach((button, i) => button.setAttribute('aria-pressed', String((i === 0 ? 'move' : 'use') === mode)));
      if (keys)
        keys.textContent =
          view !== 'one' || mode === 'move' ? 'Esc closes. Arrow keys pan, + and − zoom, 0 fits.' : 'Click outside the mockup first, then Esc closes.';
    }
    function setOffered(list) {
      if (list.length === offered.length && list.every((item, i) => item.id === offered[i].id && item.label === offered[i].label)) return;
      const focused = Array.from(views.children).indexOf(document.activeElement);
      const focusedId = offered[focused]?.id;
      offered = list.slice();
      views.replaceChildren();
      for (const item of offered) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = item.label;
        button.addEventListener('click', () => {
          button.focus({ preventScroll: true });
          setView(item.id);
        });
        views.append(button);
      }
      const changed = !offered.some((item) => item.id === view);
      if (changed) view = offered[0]?.id;
      refresh();
      if (changed) onView(view);
      if (focusedId) {
        const index = offered.findIndex((item) => item.id === focusedId);
        if (!views.hidden) views.children[index >= 0 ? index : 0]?.focus();
      }
    }
    setOffered(initial);
    return {
      views,
      modes,
      mode: () => mode,
      view: () => view,
      setView,
      setOffered,
      setKeys: (element) => {
        keys = element;
        refresh();
      },
      setDisabled: (disabled) =>
        buttons.forEach((button) => {
          button.disabled = disabled;
        }),
    };
  }
  window.WCMockupViews = { openingView, showSelected, showView, destroy, reveal, picked, paintHeading, downloadPng, paintFilesView, create };
})();
