// Ids, elements, requests, small builders; imports nothing

export const tools = window.WHEELCHAIR_TOOLS || [];
export const PROVIDER_LABEL = Object.fromEntries(tools.map((t) => [t.provider, t.label]));
export const splitProviders = new Set(tools.filter(tool => tool.usage?.splitQuotas).map(tool => tool.provider));
export const API = '/wheelchair/api';
export const id = new URLSearchParams(location.search).get('id') || '';
export const T = API + '/threads/' + encodeURIComponent(id);

export const $ = (x) => document.getElementById(x);
export const errorEl = $('error'); export const headEl = $('head');
export const deadEl = $('dead'); export const pinnedEl = $('pinned');
export const delegationBarEl = el('section', 'delegation-bar');
export const filesEl = $('files'); export const filesPanel = $('files-panel'); export const chatEl = $('chat'); export const queuedNote = $('queued-note');
export const msgEl = $('msg'); export const sendBtn = $('send');
export const filesSheet = $('files-sheet'); export const filesClose = $('files-close'); export const asidePanel = $('aside-panel');

// The thread list (left) and files panel (right) collapse on wide screens. Like the
// pinned strip, a per-viewer convenience kept in this browser only.
export const shellEl = document.querySelector('.shell');

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
export function button(label, cls, onclick, disabled) {
  const b = el('button', cls || '', label);
  b.type = 'button';
  if (disabled) b.disabled = true;
  if (onclick) b.addEventListener('click', onclick);
  return b;
}
const SVG = 'http://www.w3.org/2000/svg';
// A fixed-path line icon, built as nodes.
export function icon(d, size) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('width', String(size || 14)); svg.setAttribute('height', String(size || 14));
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const part of d.split('|')) {
    const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', part); svg.appendChild(p);
  }
  return svg;
}
export const ICON = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6z|M12 13v7',
  pr: 'M6 3v12|M18 9v12|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M15 6h-3a3 3 0 0 0-3 3',
};
// Markdown into a container, the lead's text and card body text alike.
export function prose(cls, text) {
  const n = el('div', 'md ' + (cls || ''));
  window.WCMarkdown.render(text, n, id);
  return n;
}
export function base(p) { return String(p || '').split('/').filter(Boolean).pop() || String(p || ''); }
export function safeUrl(u) { return /^https?:\/\//i.test(String(u)) ? String(u) : '#'; }

export async function post(path, body, headers = {}) {
  const res = await fetch(path, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body || {}),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(out.detail || out.error || 'http ' + res.status); err.status = res.status; err.body = out; throw err; }
  return out;
}

export async function put(path, body) {
  const res = await fetch(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { const error = new Error(out.detail || out.error || 'http ' + res.status); error.status = res.status; error.body = out; throw error; }
  return out;
}

export const wideScreen = window.matchMedia('(min-width: 900px)');

export const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;

export const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);
export const things = (n) => n + (n === 1 ? ' thing' : ' things');

// The pinned strip sticks just under the thread header, whose height changes as it wraps;
// the strip's own height and the composer's tell scrolling (a #card- link) where the open
// middle of the screen is, so a card is never scrolled in underneath either.
export const composerEl = $('composer');
