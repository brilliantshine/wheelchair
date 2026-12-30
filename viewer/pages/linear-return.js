'use strict';
(() => {
  const values = new URLSearchParams(location.search);
  const state = values.get('state'), code = values.get('code'), error = values.get('error');
  history.replaceState(null, '', location.pathname);
  const fallback = '/wheelchair/app/settings#linear';
  function destination(value) {
    try {
      if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return fallback;
      const rawPath = value.split(/[?#]/, 1)[0];
      if (rawPath !== '/wheelchair/app/projects' && rawPath !== '/wheelchair/app/settings') return fallback;
      const url = new URL(value, location.origin);
      if (url.origin !== location.origin || url.hash !== '#linear') return fallback;
      if (url.pathname === '/wheelchair/app/settings' && !url.search) return fallback;
      if (url.pathname === '/wheelchair/app/projects') return url.pathname + url.search + url.hash;
    } catch { /* Invalid destinations return to Settings. */ }
    return fallback;
  }
  if (!state || (!code && !error)) { location.replace(fallback); return; }
  const body = code ? { state, code } : { state, error };
  async function send() {
    const retry = document.getElementById('retry'); retry.disabled = true;
    try {
      const response = await fetch('/wheelchair/api/settings/linear/return', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json().catch(() => null);
      if (response.status >= 500 || (!(response.status >= 400 && response.status < 500) && (!result || !Object.hasOwn(result, 'outcome')))) throw new Error();
      const next = destination(result?.next);
      if (result?.outcome === 'start-again' && next === fallback) sessionStorage.setItem('wc-linear-return', 'start-again');
      location.replace(next);
    } catch { document.getElementById('status').textContent = 'Could not reach the hub.'; retry.hidden = false; retry.disabled = false; }
  }
  document.getElementById('retry').addEventListener('click', send);
  send();
})();
