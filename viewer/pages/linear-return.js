'use strict';
(() => {
  const values = new URLSearchParams(location.search);
  const state = values.get('state'), code = values.get('code'), error = values.get('error');
  history.replaceState(null, '', location.pathname);
  const next = () => location.replace('/wheelchair/app/settings#linear');
  if (!state || (!code && !error)) { next(); return; }
  const body = code ? { state, code } : { state, error };
  async function send() {
    const retry = document.getElementById('retry'); retry.disabled = true;
    try {
      const response = await fetch('/wheelchair/api/settings/linear/return', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json().catch(() => null);
      if (response.status >= 500 || (!(response.status >= 400 && response.status < 500) && (!result || !Object.hasOwn(result, 'outcome')))) throw new Error();
      next();
    }
    catch { document.getElementById('status').textContent = 'Could not reach the hub.'; retry.hidden = false; retry.disabled = false; }
  }
  document.getElementById('retry').addEventListener('click', send);
  send();
})();
