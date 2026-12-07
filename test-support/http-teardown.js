'use strict';

const trackedSockets = new WeakMap();

/**
 * Track open TCP and upgraded sockets on an http.Server for deterministic teardown.
 */
function trackHttpConnections(server) {
  if (!server || trackedSockets.has(server)) return server;
  const sockets = new Set();
  const track = (socket) => {
    if (!socket) return;
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  };
  server.on('connection', track);
  server.on('upgrade', (_req, socket) => track(socket));
  trackedSockets.set(server, sockets);
  return server;
}

/**
 * Stop accepting new HTTP connections, dispose of remaining sockets, and await close with a bounded timeout.
 */
function closeHttpServer(server, { timeoutMs = 2000 } = {}) {
  if (!server) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    try {
      if (server.listening) {
        server.close(finish);
      } else {
        finish();
      }
      if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      const sockets = trackedSockets.get(server);
      if (sockets) {
        for (const socket of [...sockets]) {
          try { socket.destroy(); } catch {}
        }
        sockets.clear();
      }
    } catch {
      finish();
    }
  });
}

/**
 * Perform fetch() and read its response text under a single bounded timeout.
 */
async function fetchTextWithTimeout(url, options = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error(`HTTP request timed out after ${timeoutMs}ms: ${url}`)),
    timeoutMs,
  );
  if (typeof timer.unref === 'function') timer.unref();
  const callerSignal = options.signal;
  const onCallerAbort = () => controller.abort(callerSignal.reason);
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort(callerSignal.reason);
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const text = await response.text();
    return { response, text };
  } finally {
    clearTimeout(timer);
    if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
  }
}

module.exports = {
  closeHttpServer,
  fetchTextWithTimeout,
  trackHttpConnections,
};
