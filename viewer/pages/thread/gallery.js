// Gallery row, comparison groups
import { id, T, chatEl, el, button } from './page.js';
import { data, thread, planRoot } from './thread-data.js';
import { headControl } from './head-menu.js';
import { sentName, sentAvailable } from './files.js';
import { spotButton, renderCard } from './cards.js';
import { groupPicks, screenLabels, chip } from './mockups.js';
import { popupClick, openMockups } from './mockup-overlay.js';

let gallerySelection = null;
export function setGallerySelection(value) { return gallerySelection = value; }

export function galleryDefault(gallery) {
  return { version: gallery.current || 'earlier', index: 0 };
}
function gallerySet(gallery) {
  if (!gallerySelection) gallerySelection = galleryDefault(gallery);
  return gallerySelection.version === 'earlier' ? gallery.earlier : gallery.versions.find((v) => v.id === gallerySelection.version);
}
function galleryMember() {
  const gallery = data?.gallery;
  if (!gallery) return null;
  const set = gallerySet(gallery);
  return set && gallery.members[set.members[gallerySelection.index]];
}
export function gallerySignature() { return JSON.stringify(galleryMember()); }
export function galleryShortcut() {
  const shortcut = headControl(button('▣ Mockups', 'btn small gallery-shortcut', () => openMockups({ opener: shortcut })), 'gallery');
  return shortcut;
}
function selectGallery(version, index) {
  gallerySelection = { version, index };
  updateGallery(true, true);
}
export function renderGallery() {
  const box = el('section', 'gallery');
  box.setAttribute('aria-label', 'Mockup gallery');
  const top = el('div', 'gallery-top');
  const titles = el('div');
  const heading = el('h2', 'gallery-heading', 'Mockups'); heading.tabIndex = -1;
  titles.append(heading, el('div', 'gallery-title'));
  top.append(titles, el('span', 'gallery-count'));
  const preview = el('div', 'gallery-preview');
  const version = el('div', 'gallery-version');
  const controls = el('div', 'gallery-controls');
  const prev = button('‹ Previous', 'btn small gallery-previous', () => { if (prev.getAttribute('aria-disabled') !== 'true') selectGallery(gallerySelection.version, gallerySelection.index - 1); });
  const next = button('Next ›', 'btn small gallery-next', () => { if (next.getAttribute('aria-disabled') !== 'true') selectGallery(gallerySelection.version, gallerySelection.index + 1); });
  controls.append(prev, next, el('span', 'gallery-spacer'), el('span', 'gallery-actions'));
  const history = el('details', 'gallery-history');
  history.append(el('summary'), el('div', 'gallery-history-list'), el('p', 'gallery-note', 'Spot comments are attached to the version shown.'));
  history.addEventListener('toggle', () => updateGalleryHistorySummary(box));
  const live = el('div', 'gallery-live'); live.setAttribute('aria-live', 'polite');
  box.append(top, preview, version, controls, history, live);
  populateGallery(box, true, false);
  return box;
}
export function historyDate(iso, latest) {
  const d = new Date(iso), now = new Date();
  if (Number.isNaN(d.getTime())) return String(iso);
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const day = d.toDateString() === now.toDateString() ? 'Today' : d.toDateString() === yesterday.toDateString() ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'short' });
  const text = day + ', ' + time;
  return latest ? 'Updated ' + text[0].toLowerCase() + text.slice(1) : text;
}
function updateGalleryHistorySummary(box) {
  const history = box.querySelector('.gallery-history'), gallery = data?.gallery, card = galleryMember();
  if (!gallery || !card) return;
  history.querySelector('summary').textContent = history.open ? 'Version history · ' + card.title : 'Version history (' + (gallery.versions.length + (gallery.earlier ? 1 : 0)) + ')';
}
function populateGallery(box, replacePreview, announce) {
  const gallery = data?.gallery; if (!gallery) return;
  // The row key is stable for paging, but a new anchor card can move the row in chat.
  box.dataset.galleryAnchor = gallery.anchor;
  const set = gallerySet(gallery), card = galleryMember(); if (!set || !card) return;
  box.querySelector('.gallery-title').textContent = card.title;
  box.querySelector('.gallery-count').textContent = (gallerySelection.index + 1) + ' of ' + set.members.length;
  const number = gallery.versions.findIndex((v) => v.id === gallerySelection.version) + 1;
  const label = gallerySelection.version === 'earlier' ? (gallery.versions.length ? 'Earlier mockups' : '') : (set.label || 'Version ' + number);
  box.querySelector('.gallery-version').textContent = gallerySelection.version === 'earlier' ? label : (gallerySelection.version === gallery.current ? label + ' · Latest' : (set.label ? label : 'Viewing version ' + number) + ' · Earlier version');
  for (const [selector, disabled] of [['.gallery-previous', gallerySelection.index === 0], ['.gallery-next', gallerySelection.index >= set.members.length - 1]]) {
    const control = box.querySelector(selector);
    if (disabled) control.setAttribute('aria-disabled', 'true'); else control.removeAttribute('aria-disabled');
  }
  const history = box.querySelector('.gallery-history');
  updateGalleryHistorySummary(box);
  const historySig = JSON.stringify([gallery.versions, gallery.earlier, gallery.current, gallerySelection.version]);
  if (history.dataset.sig !== historySig) {
    history.dataset.sig = historySig;
    const list = history.querySelector('.gallery-history-list');
    const focusedVersion = list.contains(document.activeElement) ? document.activeElement.dataset.version : null;
    const focusedReturn = list.contains(document.activeElement) && document.activeElement.matches('.gallery-return');
    list.textContent = '';
    const sets = [...gallery.versions].reverse(); if (gallery.earlier) sets.push({ ...gallery.earlier, id: 'earlier' });
    for (const v of sets) {
      const n = gallery.versions.findIndex((x) => x.id === v.id) + 1;
      const name = v.label || (v.id === 'earlier' ? 'Earlier mockups' : 'Version ' + n);
      const row = el('div', 'gallery-history-row');
      const item = button('', 'gallery-history-item', () => selectGallery(v.id, 0));
      item.dataset.version = v.id;
      const heading = el('span', 'gallery-history-heading');
      heading.append(el('strong', '', name));
      if (v.id === gallery.current) heading.append(el('span', 'gallery-tag', 'Latest'));
      item.append(heading);
      if (v.created_at) item.append(el('small', '', historyDate(v.created_at, v.id === gallery.current)));
      row.append(item);
      if (v.id === gallerySelection.version) row.append(el('span', 'gallery-tag', 'Viewing'));
      else if (v.id === gallery.current) {
        const latest = button('Return to latest', 'btn small gallery-return', () => selectGallery(gallery.current, 0));
        latest.dataset.version = gallery.current;
        row.append(latest);
      }
      list.append(row);
    }
    const restore = focusedReturn && list.querySelector('.gallery-return');
    if (restore) restore.focus();
    else if (focusedVersion) list.querySelector('.gallery-history-item[data-version="' + CSS.escape(focusedVersion) + '"]')?.focus();
  }
  if (replacePreview) {
    const preview = box.querySelector('.gallery-preview');
    const actions = box.querySelector('.gallery-actions');
    const focusedAction = actions.contains(document.activeElement) ? (document.activeElement.matches('.spot-btn') ? '.spot-btn' : 'a.btn') : null;
    // Open full size opens the popup on this version's order and this screen, and closing returns to this row's own link.
    const rendered = renderCard(card, { popupFor: () => ({ version: gallerySelection.version, member: card.id, reopen: () => chatEl.querySelector('[data-key="gallery"] .gallery-actions a.btn') }) });
    preview.replaceChildren(rendered);
    const bar = rendered.querySelector('.diagram-bar');
    actions.replaceChildren(...[bar?.querySelector('a.btn'), bar?.querySelector('.spot-btn')].filter(Boolean));
    bar?.remove();
    if (focusedAction) actions.querySelector(focusedAction)?.focus();
    box._sig = gallerySignature();
  }
  if (announce) box.querySelector('.gallery-live').textContent = card.title + ', ' + (gallerySelection.index + 1) + ' of ' + set.members.length;
}
export function updateGallery(replacePreview = false, announce = false) {
  const box = chatEl.querySelector('[data-key="gallery"]');
  if (box && data?.gallery) populateGallery(box, replacePreview || box._sig !== gallerySignature(), announce);
}

function comparisonFile(path) {
  const match = /^docs\/plans\/([^/]+)\/(artifacts|graphs)\/([^/]+)\.html$/.exec(path || '');
  if (!match) return null;
  const [, plan, dir, name] = match;
  return { plan, [dir === 'artifacts' ? 'artifact' : 'graph']: name };
}
function comparisonStatus(entry) {
  if (!entry.mockup) return null;
  const count = entry.gap_count || 0;
  if (entry.status === 'gaps') return chip(count + (count === 1 ? ' gap' : ' gaps'), 'comparison-gap');
  if (entry.status === 'difference') return chip('Difference reported', 'comparison-gap');
  if (entry.status === 'matches') return chip('Matches', 'ok');
  return chip('Unreported', 'mut');
}
export function renderComparison(group, key) {
  const occ = key;
  let entries = group.entries;
  const outer = el('div', 'mockup-reply comparison-reply');
  const byline = el('div', 'lead-by'), avatar = el('span', 'lead-avatar'), reporter = el('span', 'lead-by-name');
  byline.append(avatar, reporter);
  const summary = el('p', 'mg-caption');
  outer.append(byline, summary);
  const box = el('section', 'mgroup mgroup-comparison');
  box.dataset.group = occ;
  box.setAttribute('aria-label', 'Built versus mockup');
  const top = el('div', 'mg-top'), titles = el('div', 'mg-titles');
  const title = el('div', 'mg-title'), position = chip('', 'blue');
  const singleStatus = el('span', 'comparison-single-status');
  titles.append(el('div', 'mg-eyebrow', 'Built vs mockup'), title, singleStatus);
  top.append(titles, position);
  const main = el('div', 'comparison-main'), pair = el('div', 'comparison-pair');
  const note = el('div', 'comparison-note'), list = el('ol', 'mg-list'), controls = el('div', 'comparison-controls');
  list.setAttribute('aria-label', 'Screens');
  const live = el('div', 'mg-live');
  live.setAttribute('aria-live', 'polite');
  main.append(pair, note, list, controls);
  box.append(top, main, live);
  outer.append(box);
  const mounted = {};
  const recovered = new Set();
  const selected = () => entries.find((entry) => entry.id === groupPicks.get(occ)) || entries[0];
  const pickButton = (entryId) => list.querySelector('.mg-item[data-member="' + CSS.escape(entryId) + '"]');
  const media = (entry, action) => T + '/comparison/' + encodeURIComponent(group.id) + '/' + encodeURIComponent(entry.id) + '/' + action;
  function picture(entry, side) {
    const params = new URLSearchParams({ thread: id, comparison: group.id, entry: entry.id, view: side === 'built' ? 'image' : 'mockup' });
    return '/wheelchair/app/picture?' + params;
  }
  function target(entry, view) {
    const screens = entries.map((item) => {
      const x = 'comparison:' + group.id + ':' + item.id, m = item.mockup;
      const file = comparisonFile(m?.file);
      return { id: x, format: 'mockup', title: item.name, ...file, width: m?.width, height: m?.height,
        missing: !m, popup: { kind: 'comparison', group: group.id, entry: item.id, file: m?.file }, built: item.built };
    });
    const member = 'comparison:' + group.id + ':' + entry.id;
    return { fixed: { ids: screens.map((s) => s.id), screens, eyebrow: 'Built vs mockup' }, member, openingView: view,
      reopen: () => chatEl.querySelector('[data-group="' + CSS.escape(occ) + '"] .comparison-half:last-child a.btn') };
  }
  function pictureTarget(entry) {
    const view = window.WCMockupViews.pictureView(mounted.built?.available(), mounted.mockup?.available());
    return view && target(entry, view);
  }
  function pane(entry, side, info, identity, accessible) {
    const built = side === 'built', label = built ? 'Built' : 'Mockup';
    const host = el('div', 'comparison-half'), sideControls = el('div', 'comparison-side-controls');
    const stage = el('div', 'mg-stage comparison-stage'), actions = el('div', 'mg-actions');
    host.append(el('div', 'mg-eyebrow', label), stage);
    sideControls.append(actions);
    const { card, width, height } = info || {};
    let available = false;
    const paneResult = { node: host, controls: sideControls, available: () => available };
    const file = !built && comparisonFile(info?.file);
    const url = built ? card?.file && accessible && T + '/files/' + encodeURIComponent(card.file)
      : file && width > 0 && height > 0 && media(entry, 'mockup');
    function unavailable(retryable) {
      available = false;
      const reason = el('p', 'mg-unavailable', info?.reason || (built ? 'Built image unavailable.' : 'Mockup unavailable.'));
      stage.replaceChildren(reason);
      actions.replaceChildren();
      if (!retryable || !url) return;
      const retry = button('Retry', 'btn small', async () => {
        retry.disabled = true;
        try {
          const response = built ? await fetch(url, { cache: 'reload' }) : await window.WCDiagram.comparisonHtml(url);
          if (!stage.isConnected) return;
          if (response.status === 404 && !built) {
            unavailable(false);
            return;
          }
          if (!response.ok) throw new Error('Media unavailable');
          recovered.add(identity);
          if (!built) {
            mounted[side].sig = availableSignature(entry, info);
            showMedia(response.html);
            actions.querySelector('a')?.focus({ preventScroll: true });
            return;
          }
          mounted[side].sig = null;
          mount();
          mounted[side]?.controls.querySelector('a')?.focus({ preventScroll: true });
        } catch {
          if (!stage.isConnected) return;
          reason.textContent = 'Still unavailable. Please try again.';
          retry.disabled = false;
        }
      });
      retry.setAttribute('aria-label', 'Retry ' + label.toLowerCase());
      actions.append(retry);
    }
    if (!url || (info.availability !== 'available' && !recovered.has(identity))) {
      unavailable(info?.availability === 'retryable');
      return paneResult;
    }
    available = true;
    if (!built) {
      window.WCDiagram.comparisonHtml(url).then((response) => {
        if (!stage.isConnected) return;
        if (!response.ok) { unavailable(response.status !== 404); return; }
        recovered.add(identity);
        showMedia(response.html);
      }).catch(() => { if (stage.isConnected) unavailable(true); });
      return paneResult;
    }
    showMedia();
    function showMedia(html) {
      available = true;
      stage.replaceChildren();
      actions.replaceChildren();
      const link = el('a', 'btn small', 'Open ' + label);
      link.href = picture(entry, side);
      link.setAttribute('aria-label', 'Open full size — ' + label);
      const shown = built && { src: url, title: entry.name + ' · ' + label, name: sentName(card) };
      if (built) window.WCImagePopup.attach(link, shown);
      else link.addEventListener('click', (ev) => popupClick(ev, link, () => target(entry, 'one')));
      actions.append(link);
      if (built) {
        const img = el('img', 'comparison-image');
        img.alt = entry.name + ' built';
        if (width > 0 && height > 0) { img.width = width; img.height = height; }
        img.addEventListener('error', () => { recovered.delete(identity); unavailable(true); });
        const open = el('a', 'comparison-open');
        open.addEventListener('click', (ev) => popupClick(ev, open, () => pictureTarget(entry)));
        window.WCImagePopup.attach(open, shown); open.href = link.href; open.tabIndex = -1; // the button below is the keyboard's way in
        img.src = url; open.append(img); stage.append(open);
      } else {
        const frame = window.WCDiagram.mockup({ ...file, width, height, title: 'Mockup: ' + entry.name }, stage, { id, worktree: planRoot(thread()) }, html);
        frame.style.setProperty('--mw', width + 'px');
        frame.style.setProperty('--ar', String(width / height));
        const previewLink = el('a');
        previewLink.href = link.href;
        previewLink.addEventListener('click', (ev) => popupClick(ev, previewLink, () => pictureTarget(entry)));
        window.WCDiagram.preview(frame, previewLink);
        const spot = spotButton(frame, { id: JSON.stringify([info.member, info.file]) }, file.plan, file, width, height, entry.name, JSON.stringify([occ, entry.id]));
        actions.append(spot);
        sideControls.append(frame.nextElementSibling);
      }
    }
    return paneResult;
  }
  function availableSignature(entry, info) {
    return JSON.stringify([entry.id, entry.name, info.card?.id, info.card?.file, info.member, info.file, info.width, info.height]);
  }
  function mount() {
    const entry = selected();
    if (!entry) return;
    const index = entries.indexOf(entry);
    title.textContent = entry.name;
    position.textContent = (index + 1) + ' of ' + entries.length;
    note.textContent = entry.note || '';
    note.hidden = !entry.note;
    const badge = entries.length === 1 && comparisonStatus(entry);
    singleStatus.replaceChildren(...(badge ? [badge] : []));
    for (const side of ['built', 'mockup']) {
      const info = entry[side];
      const accessible = side !== 'built' || !info?.card || sentAvailable(info.card);
      const identity = JSON.stringify([entry.id, side, info, accessible]);
      const available = accessible && (info?.availability === 'available' || recovered.has(identity));
      // When retry succeeds, the server's next available projection describes the same mounted media.
      const sig = available ? availableSignature(entry, info) : JSON.stringify([identity, entry.name]);
      const previous = mounted[side];
      if (previous?.sig === sig) continue;
      const next = info || side === 'built' ? pane(entry, side, info, identity, accessible) : null;
      previous?.node.remove();
      previous?.controls.remove();
      if (next && side === 'built') { pair.prepend(next.node); controls.prepend(next.controls); }
      if (next && side === 'mockup') { pair.append(next.node); controls.append(next.controls); }
      mounted[side] = next ? { ...next, sig } : null;
    }
    for (const item of list.querySelectorAll('.mg-item')) {
      if (item.dataset.member === entry.id) item.setAttribute('aria-current', 'true');
      else item.removeAttribute('aria-current');
    }
  }

  function scrollSelection() {
    const item = list.querySelector('.mg-item[aria-current="true"]')?.parentElement;
    if (!item || list.hidden) return;
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
  }

  function paintList() {
    const focused = list.contains(document.activeElement) && document.activeElement.dataset.member;
    const labels = screenLabels(entries.map((entry) => ({
      ...entry, chips: [entry.device, entry.state].filter(Boolean),
    })), [
      (entry) => { const { width, height } = entry.mockup || entry.built || {}; return width && height ? width + '×' + height : ''; },
      (entry) => entry.mockup?.file?.split('/').at(-1) || entry.built?.card?.title,
    ]);
    list.replaceChildren(...labels.map((entry, i) => {
      const li = el('li', 'mg-row');
      const b = button('', 'mg-item', () => {
        groupPicks.set(occ, entry.id);
        mount();
        b.focus({ preventScroll: true });
        scrollSelection();
        live.textContent = entry.name + ', ' + (i + 1) + ' of ' + entries.length;
      });
      b.dataset.member = entry.id;
      const label = el('span', 'mg-label');
      label.append(el('span', 'mg-num', String(i + 1)), el('span', 'mg-name', entry.name));
      for (const value of entry.chips) label.append(chip(value, 'mut'));
      b.append(label);
      const badge = comparisonStatus(entry);
      if (badge) b.append(badge);
      li.append(b);
      return li;
    }));
    list.hidden = entries.length < 2;
    if (focused && !list.hidden) (pickButton(focused) || pickButton(selected()?.id))?.focus({ preventScroll: true });
  }

  let listSig;
  outer._updateComparison = (next) => {
    group = next;
    entries = group.entries;
    reporter.textContent = group.byline || '';
    avatar.textContent = Array.from(group.byline || '')[0] || '';
    byline.hidden = !group.byline;
    summary.textContent = group.summary || '';
    summary.hidden = !group.summary;
    const nextListSig = JSON.stringify(entries.map(({ note, ...entry }) => entry));
    if (listSig !== nextListSig) { listSig = nextListSig; paintList(); }
    mount();
    scrollSelection();
  };
  outer._updateComparison(group);
  queueMicrotask(scrollSelection);
  return outer;
}
