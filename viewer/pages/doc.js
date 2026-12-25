(function () {
  'use strict';
  // The app's plan document page: one of a thread's MAP.md, IDEA.md or PLAN.md, rendered in
  // the app. Live and archived threads are both read through the hub's /doc route.
  const API = '/wheelchair/api';
  const FILES = ['MAP.md', 'IDEA.md', 'PLAN.md'];
  const params = new URLSearchParams(location.search);
  const path = params.get('path');
  const legacy = path !== null && !params.has('thread') && !params.has('file');
  const owner = params.get('owner') || '';
  const id = legacy ? '' : params.get('thread') || '';
  const file = legacy ? '' : params.get('file') || '';
  const slug = params.get('slug') || '';
  const slugQuery = (value) => value ? '&slug=' + encodeURIComponent(value) : '';

  const $ = (x) => document.getElementById(x);
  const messageEl = $('message'); const contentEl = $('content');
  $('doc-name').textContent = file;
  const backThread = legacy ? owner : id;
  if (backThread) $('back').href = '/wheelchair/app/thread?id=' + encodeURIComponent(backThread);
  const dl = $('doc-download');
  if (id && FILES.includes(file)) {
    dl.href = API + '/threads/' + encodeURIComponent(id) + '/doc?file=' + encodeURIComponent(file) + '&download=1' + slugQuery(slug);
    dl.hidden = false;
  }
  document.title = (file || 'Plan document') + ' · wheelchair';

  const retry = $('doc-retry');
  const unavailable = 'This document is unavailable.';

  function say(text, pending = false) {
    retry.hidden = !pending;
    if (pending) dl.hidden = true;
    contentEl.textContent = '';
    messageEl.hidden = false;
    messageEl.textContent = text;
  }

  // Where a link in the document goes: MAP.md, IDEA.md and PLAN.md of this thread stay in the
  // app; any other relative link is plain text; http(s) opens in a new tab; other schemes are dead.
  function resolveLink(href) {
    if (!href) return null;
    if (/^https?:\/\//i.test(href)) return { href: href, external: true, newTab: true };
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href) || href.charAt(0) === '/') return null;
    const hash = href.indexOf('#');
    const clean = hash === -1 ? href : href.slice(0, hash);
    if (!clean) return null;
    const stack = [];
    for (const part of clean.split('/')) {
      if (part === '' || part === '.') continue;
      if (part === '..') { if (!stack.length) return null; stack.pop(); } else stack.push(part);
    }
    const name = stack.join('/');
    if (!FILES.includes(name)) return null;
    return { href: docHref(id, name, slug), external: false };
  }

  function docHref(thread, name, roundSlug) {
    return '/wheelchair/app/doc?thread=' + encodeURIComponent(thread) + '&file=' + encodeURIComponent(name) + slugQuery(roundSlug);
  }

  async function bind() {
    if (!owner || !path) return say(unavailable);
    try {
      const res = await fetch(API + '/threads/' + encodeURIComponent(owner) + '/doc-link?path=' + encodeURIComponent(path));
      if (!res.ok) return say(unavailable);
      const result = await res.json();
      if (result.pending === true) return say(unavailable, true);
      if (!result.thread || !FILES.includes(result.file)) return say(unavailable);
      location.replace(docHref(result.thread, result.file, result.slug));
    } catch { say(unavailable); }
  }

  async function load() {
    if (legacy) return bind();
    if (!id) return say('No thread was given.');
    if (!FILES.includes(file)) return say('“' + file + '” is not one of MAP.md, IDEA.md or PLAN.md.');
    const missing = 'No ' + file + ' in this thread yet';
    let thread;
    try {
      const res = await fetch(API + '/threads/' + encodeURIComponent(id) + '/chat');
      if (!res.ok) return say(res.status === 404 ? 'This thread was not found.' : 'Could not load this thread (status ' + res.status + ').');
      thread = (await res.json()).thread;
    } catch (e) { return say('Could not load this thread.'); }

    let raw;
    try {
      if (!slug && !thread.slug) {
        return thread.plan_discovery_pending === true ? say(unavailable, true) : say(missing);
      }
      const res = await fetch(API + '/threads/' + encodeURIComponent(id) + '/doc?file=' + encodeURIComponent(file) + slugQuery(slug));
      if (res.status === 404 || res.status === 403) return say(missing);
      if (!res.ok) return say('Could not load ' + file + ' (status ' + res.status + ').');
      raw = (await res.json()).content;
    } catch (e) { return say('Could not load ' + file + '.'); }

    retry.hidden = true;
    dl.hidden = false;
    messageEl.hidden = true;
    contentEl.textContent = '';
    contentEl.appendChild(window.renderMarkdown(String(raw), resolveLink));
  }
  retry.addEventListener('click', async () => {
    retry.disabled = true;
    try { await load(); }
    finally { retry.disabled = false; }
  });
  load();
})();
