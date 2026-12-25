/* Capture errors before the rest of the page starts. */
(() => {
  'use strict';
  const key = 'wc-browser-errors';
  let state = { errors: [], dropped: 0 };
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (saved && Array.isArray(saved.errors) && Number.isSafeInteger(saved.dropped) && saved.dropped >= 0 && saved.errors.every(e => e && ['at', 'page', 'message', 'stack'].every(k => typeof e[k] === 'string'))) {
      state = { errors: saved.errors.slice(-30), dropped: saved.dropped + Math.max(0, saved.errors.length - 30) };
    }
  } catch (_) { /* Storage can be unavailable or corrupt. */ }
  function capture(message, stack) {
    try {
      const limit = (value, max) => {
        const text = String(value || '');
        return text.length > max ? '[too long, left out]' : text;
      };
      state.errors.push({ at: new Date().toISOString(), page: location.pathname, message: limit(message, 2000), stack: limit(stack, 8000) });
      if (state.errors.length > 30) { state.errors.shift(); state.dropped++; }
      try { sessionStorage.setItem(key, JSON.stringify(state)); } catch (_) { /* Keep collecting in memory. */ }
    } catch (_) { /* Never interfere with the original error. */ }
  }
  window.addEventListener('error', event => capture(event.message, event.error && event.error.stack));
  window.addEventListener('unhandledrejection', event => {
    try { capture(event.reason && event.reason.message || event.reason, event.reason && event.reason.stack); } catch (_) { /* Ignore hostile values. */ }
  });
  window.wcBrowserErrors = {
    snapshot() {
      try {
        const errors = state.errors.slice();
        let dropped = state.dropped;
        const encoder = new TextEncoder();
        while (errors.length && encoder.encode(JSON.stringify(errors)).length > 128 * 1024) { errors.shift(); dropped++; }
        return { browser_errors: errors, browser_errors_dropped: dropped };
      } catch (_) { return { browser_errors: [], browser_errors_dropped: 0 }; }
    }
  };
})();
