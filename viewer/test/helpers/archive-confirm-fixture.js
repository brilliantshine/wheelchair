'use strict';

// A browser-side stand-in for the hub's confirmed Archive, for the Playwright specs of the thread page.
// The real hub behind the world serves the thread; this routes only what the page reads and sends:
// each chat read gets the fixture's thread fields laid over it (as the hub would project them) and
// POST /archive-confirmed records the body and answers like the hub: 202 pending, 200 complete.
// Callers must `page.unrouteAll({ behavior: 'ignoreErrors' })` in afterEach.
const { isChatPoll, fetchUnconditionalChat } = require('./app-threads-world');

const RECEIPT_STATUS = (revision = 1) => ({ phase: 'pending', revision, last_confirmed: '2030-01-01T00:00:10Z', pending: [{ code: 'machine_offline', message: 'Waiting for the machine to come back' }], attention: [] });

// `fields` is mutable: change it between steps to change what the next read shows. `reply(route, body, state)`
// overrides the POST answer (abort, 404, a delay). `held` collects reads this fixture was told to hold.
async function archiveFixture(page, id, options = {}) {
  const state = options.state || {
    fields: { archive_incarnation: 'inc-1', archive_warnings: [], archive_status: null, archived_queue: [], ...(options.fields || {}) },
    posts: [], holdChat: null, chatReads: 0,
  };
  const accept = async (route, body) => {
    Object.assign(state.fields, { archived: true, archived_at: '2030-01-01T00:00:00Z', archive_status: RECEIPT_STATUS(1) });
    await route.fulfill({ status: 202, json: { operation_id: 'op-1', archived_at: '2030-01-01T00:00:00Z', incarnation: body.incarnation, status: RECEIPT_STATUS(1) } });
  };
  // Chat and the list are the same hub's view of this incarnation. The list's archived bit stays
  // with the real fixture so a stale active row can still exercise the receipt floor.
  await page.route((url) => url.pathname.endsWith('/api/threads') && url.searchParams.get('view') === 'list', async (route) => {
    // Close the proxy socket: the server's five-second keep-alive can expire a reused one (ECONNRESET).
    const upstream = await route.fetch({ headers: { ...route.request().headers(), connection: 'close' } });
    const json = await upstream.json();
    const row = json.threads?.find((thread) => thread.id === id);
    if (row) row.archive_incarnation = state.fields.archive_incarnation;
    const headers = { ...upstream.headers() };
    delete headers['content-length']; delete headers['content-encoding']; delete headers.etag;
    await route.fulfill({ status: upstream.status(), headers, json }).catch(() => {});
  });
  await page.route((url) => isChatPoll(url, id), async (route) => {
    state.chatReads++;
    const hold = state.holdChat, hold304 = state.hold304; state.hold304 = null;
    if (hold304) {
      // A read that was out before the Archive and comes back "not modified" afterwards.
      const etag = route.request().headers()['if-none-match'];
      await hold304();
      return route.fulfill({ status: 304, headers: etag ? { etag } : {} }).catch(() => {});
    }
    const url = new URL(route.request().url());
    // Preserve compact pagination and request a complete snapshot instead of a pending-only delta.
    url.searchParams.delete('pending');
    url.searchParams.delete('pending_at');
    const requestHeaders = { ...route.request().headers(), connection: 'close' };
    delete requestHeaders['if-none-match'];
    const upstream = await route.fetch({ url: url.toString(), headers: requestHeaders });
    if (!upstream.ok()) return route.fulfill({ response: upstream }).catch(() => {});
    const json = await upstream.json();
    if (json && !json.thread && url.searchParams.has('compact')) {
      const snapshot = await fetchUnconditionalChat(route);
      json.thread = snapshot.json?.thread;
    }
    if (!json?.thread) return route.fulfill({ response: upstream }).catch(() => {});
    // A read taken now shows the fields as they are now, which is what makes a held one stale later.
    const shown = JSON.parse(JSON.stringify(state.fields));
    if (hold) { state.holdChat = null; await hold(route, upstream); }
    Object.assign(json.thread, shown);
    const headers = { ...upstream.headers() };
    delete headers['content-length']; delete headers['content-encoding']; headers.etag = '"fixture"';
    await route.fulfill({ status: upstream.status(), headers, json }).catch(() => {});
  });
  await page.route(`**/api/threads/${id}/archive-confirmed`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON();
    state.posts.push(body);
    if (options.reply) return options.reply(route, body, state, accept);
    return accept(route, body);
  });
  // Nothing in these specs may reach the legacy route: a confirmed Archive never falls back to it.
  await page.route(`**/api/threads/${id}/archive`, async (route) => {
    state.legacy = (state.legacy || 0) + 1; await route.fulfill({ status: 500, json: { error: 'legacy archive must not be called' } });
  });
  return state;
}

module.exports = { archiveFixture, RECEIPT_STATUS };
