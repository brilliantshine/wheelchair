// Picks the drawing function; pictures, files, small cards
import { PROVIDER_LABEL, id, chatEl, el, prose } from './page.js';
import { sigs, thread, isMulti, planRoot, isArtifact, frozen, canSendNow, cantSendWhy, agentName, live } from './thread-data.js';
import { sendAsUser } from './messages.js';
import { imageHref, pictureHref, REMOVED, humanSize, sentImageLink, sentUrl, sentAvailable, previewAvailable, sentPreview } from './files.js';
import { cardErrors, pressing, answeredTag, head, press } from './card-actions.js';
import { drawOffer, drawPoints, drawQuestion, drawApproval } from './cards-plan.js';
import { drawRound, drawNextRound, drawProgress } from './cards-progress.js';
import { drawNeeds, drawMerged, drawPackageDone, drawDone, drawPostVerify, drawCheck } from './cards-finish.js';
import { drawReach, drawPermit, drawSudo, drawCommand, drawPrivateSecret } from './cards-requests.js';
import { popupClick } from './mockup-overlay.js';
import { render, poll } from './refresh.js';

const LESSON_ROLE_PLURAL = { lead: 'leads', 'sub-lead': 'sub-leads', worker: 'workers', reviewer: 'reviewers', verifier: 'verifiers', mapper: 'mappers', designer: 'designers', researcher: 'researchers' };

const formCache = new Map();

// A mockup's "Comment on a spot" button. Its drafts are kept outside the card's DOM (WCDiagram), keyed by card and file.
// `file` holds the card's own `artifact` or legacy `graph` field, so the comment names the right directory.
// `owner` names the group occurrence that shows the card, so two controls on one screen never share a draft.
export function spotButton(frame, card, plan, file, width, height, title, owner) {
  const btn = window.WCDiagram.spot(frame, frame, { plan, artifact: file.artifact, graph: file.graph, width, height, title }, {
    key: (owner ? owner + '|' : '') + card.id + '|' + window.WCDiagram.artifactName(file),
    canSend: canSendNow,
    send: async (text) => {
      const why = cantSendWhy();
      if (why) throw new Error(why);
      await sendAsUser(text);
      sigs.chat = null; render(); // the pending bubble shows now; the draft clears when this returns
      poll();                     // refresh in the background; poll() handles its own errors
    },
  });
  return btn;
}

// A stored project key's name: a folder's last part, or a multi-repo project's name.
let groupNames = null; // key -> name, read once the first time a multi-repo key is shown
export let groupNamesRead = false; // part of the lesson and reach cards' signatures: they redraw once
export function keyName(project) {
  const key = String(project);
  if (!key.startsWith('multi:')) return key.split('/').filter(Boolean).pop() || key;
  const t = thread();
  if (t.project === key && isMulti(t)) return t.multi_repo.name;
  if (!groupNames) {
    groupNames = {};
    fetch('/wheelchair/api/multi-repo-projects').then((r) => r.json()).then((body) => {
      for (const g of body.multi_repo_projects || []) groupNames['multi:' + g.id] = g.name;
      groupNamesRead = true;
      render();
    }).catch(() => { groupNames = null; });
  }
  return (groupNames && groupNames[key]) || 'a multi-repo project';
}

let linearCreateLoading = false;
function ensureLinearCreateCard() {
  if (window.WCLinearCreateCard || linearCreateLoading) return Boolean(window.WCLinearCreateCard);
  linearCreateLoading = true;
  const s = document.createElement('script');
  s.src = '/wheelchair/assets/pages/linear-create-card.js';
  s.onload = () => { linearCreateLoading = false; sigs.chat = null; sigs.pinned = null; render(); };
  s.onerror = () => { linearCreateLoading = false; };
  document.head.appendChild(s);
  return false;
}

export function renderCard(card, { inPinned = false, owner = '', popupFor = null } = {}) {
  const box = el('div', 'card card-' + card.kind);
  // The app resolves links to mockup previews through their gallery or group, so only standalone cards own fragment IDs.
  if (!owner && !popupFor) box.id = 'card-' + card.id;
  box.dataset.card = card.id; box.dataset.kind = card.kind;
  const off = card.answered || card.retracted_at || thread().archived || frozen();
  if (card.answered) box.classList.add('is-answered');
  if (card.retracted_at) box.classList.add('is-retracted');
  if (card.kind === 'question' && card.resolved_by) box.classList.add('is-resolved');
  switch (card.kind) {
    case 'round': drawRound(card, box); break;
    case 'next_round': drawNextRound(card, box, off, inPinned); break;
    case 'offer': drawOffer(card, box, off); break;
    case 'idea':
    case 'deferred': drawPoints(card, box, inPinned); break;
    case 'question': drawQuestion(card, box, off, inPinned); break;
    case 'reach': drawReach(card, box, off); break;
    case 'permit': drawPermit(card, box, off); break;
    case 'linear_create':
      if (ensureLinearCreateCard()) window.WCLinearCreateCard.draw(card, box, { off: off || Boolean(pressing[card.id]), onPick: (value) => press(live(card), 'picked', value) });
      break;
    case 'approval': drawApproval(card, box, off); break;
    case 'progress': drawProgress(card, box, inPinned); break;
    case 'needs':
      drawNeeds(card, box);
      if (card.reason === 'linear_setup' && !card.answered && !card.retracted_at && ensureLinearCreateCard()) {
        window.WCLinearCreateCard.addSetupLink(box, thread());
      }
      break;
    case 'merged': drawMerged(card, box, off); break;
    case 'package_done': drawPackageDone(card, box); break;
    case 'done': drawDone(card, box); break;
    case 'post_verify': drawPostVerify(card, box); break;
    case 'check': drawCheck(card, box, off); break;
    case 'artifact':
    case 'diagram': drawArtifact(card, box, owner, popupFor); break;
    case 'image': drawImage(card, box); break;
    case 'file': drawFile(card, box); break;
    case 'stub': drawStub(card, box); break;
    case 'sudo': drawSudo(card, box); break;
    case 'command': drawCommand(card, box); break;
    case 'private_secret': drawPrivateSecret(card, box); break;
    case 'lesson': drawLesson(card, box); break;
    default:
      return null;
  }
  if (card.retracted_at || ['offer', 'question', 'reach', 'permit', 'approval'].includes(card.kind) || (card.kind === 'check' && Boolean(agentName(card.answered_by))) || card.kind === 'merged' || (card.kind === 'needs' && card.resolved_by)) {
    const t = answeredTag(card); if (t) box.appendChild(t);
  }
  if (cardErrors[card.id]) box.appendChild(el('div', 'card-error', (card.kind === 'sudo' || card.kind === 'command' || card.kind === 'private_secret' ? '' : 'Could not send: ') + cardErrors[card.id]));
  if (card.kind === 'command') {
    const error = box.querySelector(':scope > .card-error');
    const actions = box.querySelector(':scope > .actions');
    if (error && actions) box.insertBefore(error, actions);
  }
  if (frozen() && !isArtifact(card) && card.kind !== 'image') box.querySelectorAll('button, input, textarea, select').forEach((n) => { n.disabled = true; });
  return box;
}

function drawArtifact(card, box, owner, popupFor) {
  const bar = el('div', 'diagram-bar');
  bar.appendChild(el('h3', '', card.title));
  const link = el('a', 'btn small', 'Open full size'); link.href = pictureHref(card); bar.appendChild(link);
  // A gallery row passes its own opener (version and row); any other plain mockup card opens as that one screen.
  if (card.format === 'mockup' && (popupFor || !owner)) link.addEventListener('click', (ev) => popupClick(ev, link, popupFor || (() => ({ card: card.id }))));
  box.appendChild(bar);
  // An archived thread's worktree is gone: the graph page draws the committed JSON the hub reads from the branch, read-only.
  if (thread().archived) {
    // archive_retained_worktree is the hub's verified retained checkout, or null when none is kept. Only then is the
    // branch label the whole truth; a retained checkout is named, and the old label stays for a hub that does not say.
    const retained = typeof thread().archive_retained_worktree === 'string' && thread().archive_retained_worktree ? thread().archive_retained_worktree : '';
    const note = el('p', 'dim diagram-note', retained ? 'Artifact kept in the retained checkout ' : 'Artifact kept on branch ' + (thread().branch || ''));
    if (retained) { note.appendChild(el('code', '', retained)); if (thread().branch) note.appendChild(document.createTextNode(' (branch ' + thread().branch + ')')); note.dataset.retained = 'true'; }
    box.appendChild(note);
  }
  window.WCDiagram.draw(card, box, { id: id, archived: thread().archived, worktree: planRoot(thread()) }, formCache);
  if (card.format === 'mockup') {
    if (Number.isFinite(card.width) && card.width > 0) {
      box.classList.add('card-mockup');
      box.style.setProperty('--mockup-w', card.width + 'px');
    }
    const m = box.querySelector('.mockup-box');
    if (m && !owner) window.WCDiagram.preview(m, link);
    if (m) bar.appendChild(spotButton(m, card, card.plan, card, card.width, card.height, card.title, owner));
  }
}

function drawImage(card, box) {
  box.appendChild(el('h3', '', card.title));
  const target = (view) => {
    const x = 'image:' + card.id;
    const screen = { id: x, format: 'mockup', title: card.title, plan: thread().slug, artifact: card.mockup.artifact, graph: card.mockup.graph,
      width: card.mockup.width, height: card.mockup.height, popup: { kind: 'image', card: card.id }, built: { card, availability: 'available' } };
    return { fixed: { ids: [x], screens: [screen], eyebrow: 'Mockup' }, member: x, openingView: view,
      reopen: () => chatEl.querySelector('[data-card="' + CSS.escape(card.id) + '"] .image-half:last-child a.btn') };
  };
  let mockupAvailable = !!(card.mockup && thread().slug);
  const previewBuilt = () => previewAvailable(bshot.querySelector('img'));
  const shot = () => {
    const part = el('div', 'image-part');
    if (!sentAvailable(card)) { part.appendChild(el('p', 'dim', 'Image removed when the thread was archived')); return part; }
    const a = el('a');
    if (card.mockup && thread().slug) a.addEventListener('click', (ev) => popupClick(ev, a, () => {
      const view = window.WCMockupViews.pictureView(previewBuilt(), mockupAvailable);
      return view && target(view);
    }));
    sentImageLink(a, card); a.href = imageHref(card); const img = el('img', 'card-image'); img.src = sentUrl(card); img.alt = card.title; a.appendChild(img); part.appendChild(a);
    return part;
  };
  if (!card.mockup) { box.appendChild(shot().firstChild); return; }
  const pair = el('div', 'image-pair');
  const built = el('div', 'image-half'); built.appendChild(el('div', 'image-label', 'Built'));
  const bshot = shot(); built.appendChild(bshot);
  if (sentAvailable(card)) { const l = el('a', 'btn small', 'Open full size'); l.href = imageHref(card); built.appendChild(sentImageLink(l, card)); }
  const mock = el('div', 'image-half'); mock.appendChild(el('div', 'image-label', 'Mockup'));
  if (!thread().slug) mock.appendChild(el('p', 'dim', 'Mockup not found'));
  else {
    const spec = { plan: thread().slug, artifact: card.mockup.artifact, graph: card.mockup.graph, width: card.mockup.width, height: card.mockup.height, title: 'Mockup: ' + card.title };
    const context = { id, archived: thread().archived, worktree: planRoot(thread()) };
    const url = window.WCDiagram.source({ ...spec, format: 'mockup' }, context) + '&download=1';
    window.WCDiagram.legacyPreview(spec, mock, context, url, pictureHref(card),
      (ev, link, picture) => popupClick(ev, link, () => target(picture ? window.WCMockupViews.pictureView(previewBuilt(), mockupAvailable) : 'one')),
      (frame) => spotButton(frame, card, thread().slug, card.mockup, card.mockup.width, card.mockup.height, card.title),
      (available) => { mockupAvailable = available; });
  }
  const halves = el('div', 'image-halves'); halves.append(built, mock); pair.appendChild(halves); box.appendChild(pair);
}

function drawFile(card, box) {
  box.appendChild(el('h3', '', card.title));
  box.appendChild(el('p', 'dim', [card.name || card.file, humanSize(card.size)].filter(Boolean).join(' \u00b7 ')));
  if (!sentAvailable(card)) box.appendChild(el('p', 'dim', REMOVED));
  else {
    if (sentPreview(card)) { const p = el('a', 'btn small', 'Preview'); p.href = window.WCFilePreview.href(id, card.file); box.appendChild(p); }
    const d = el('a', 'btn small', 'Download'); d.href = sentUrl(card); d.setAttribute('download', card.name || card.file); box.appendChild(d); }
}

function drawStub(card, box) {
  if (card.adds_to) {
    head(box, card.duplicate ? 'Already a thread for this' : 'Added to another thread', '', card.target_title);
  } else head(box, 'Another thread', '', card.title);
  box.appendChild(prose('', card.summary));
  const a = el('div', 'actions');
  const link = el('a', 'btn primary', 'Go to it');
  link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(card.thread_id || '');
  a.appendChild(link); box.appendChild(a);
}

function drawLesson(card, box) {
  const snap = card.snapshot || {};
  const plural = LESSON_ROLE_PLURAL[card.for] || (card.for + 's');
  const verb = card.action === 'remove' ? 'Removed a lesson for ' : card.action === 'replace' ? 'Updated a lesson for ' : 'Saved a lesson for ';
  const marks = [];
  if (snap.provider) marks.push('only on ' + (PROVIDER_LABEL[snap.provider] || snap.provider));
  if (snap.project) marks.push('only in ' + keyName(snap.project));
  const line = el('p', 'lesson-line');
  line.appendChild(el('span', 'lesson-text', verb + plural + ': ' + (snap.text || '')));
  if (card.why) line.appendChild(el('span', 'lesson-why', card.why));
  for (const m of marks) line.appendChild(el('span', 'lesson-mark', m));
  const link = el('a', 'lesson-link', 'Open in Settings');
  link.href = '/wheelchair/app/settings#behavior/lessons/' + encodeURIComponent(card.for);
  line.appendChild(link);
  box.appendChild(line);
}
