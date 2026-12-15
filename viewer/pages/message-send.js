(function () {
  'use strict';
  // Keep only unresolved sends. A deliberate repeat after a receipt gets a fresh ID.
  // The tab can recover a lost response after reload without storing another draft.
  const pending = new Map();
  window.wcSendMessage = async function (post, path, payload, source) {
    const content = JSON.stringify(payload);
    const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    const digest = crypto.subtle && hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))));
    const key = 'wc-send:' + path + ':' + source;
    let previous = pending.get(key);
    if (!previous && digest) {
      try { previous = JSON.parse(sessionStorage.getItem(key)); } catch {}
    }
    const client_id = previous && previous.digest === (digest || content)
      ? previous.id : hex(crypto.getRandomValues(new Uint8Array(16)));
    const record = { id: client_id, digest: digest || content };
    pending.set(key, record);
    if (digest) {
      try { sessionStorage.setItem(key, JSON.stringify(record)); } catch {}
    }
    const receipt = await post(path, payload, { 'Idempotency-Key': client_id });
    if (receipt?.queued !== true && receipt?.ok !== true && (!receipt?.id || !receipt.at)) throw new Error('Missing message receipt. Retry to check delivery.');
    if (pending.get(key) === record) {
      pending.delete(key);
      try { sessionStorage.removeItem(key); } catch {}
    }
    return receipt;
  };
})();
