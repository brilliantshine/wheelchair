'use strict';

// Seeds an app-server world for the Threads / thread page browser suite: the real hub behind a
// real viewer server, one fake machine service, thread files and transcript copies on disk.
const fs = require('node:fs/promises');
const path = require('node:path');
const { card, close, setup, thread } = require('./app.js');

function rows(list) { return list.map((r) => JSON.stringify(r)).join('\n') + '\n'; }
function human(text) {
  return { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: text } };
}
function reply(...parts) {
  return { type: 'assistant', message: { role: 'assistant', content: parts } };
}
const say = (text) => ({ type: 'text', text });

const TRANSCRIPT = rows([
  human('[wc:role] lead instructions'),
  reply(say('ROLE-REPLY-HIDDEN')),
  human('Please add a dark mode.'),
  reply(say('Looking at it now.'), { type: 'tool_use', name: 'Read', input: {} }),
  human('[wc:from wc-x-worker] result: done'),
  reply(say('HIDDEN-WORKER-REPLY')),
  human('[card c1] picked: Option B'),
  reply(say('Good, going with B.')),
  human('[wc:context restart] saved state'),
  reply(say('Back at work.')),
]);

async function patch(ctx, id, fn) {
  const file = path.join(ctx.state, 'threads', `${id}.json`);
  const value = JSON.parse(await fs.readFile(file, 'utf8'));
  fn(value);
  // Pretty-printed on purpose: the hub writes compact JSON, so this edit always changes the file
  // size and the hub's stat identity sees it even within one coarse timestamp tick.
  await fs.writeFile(file, JSON.stringify(value, null, 2));
}

async function post(ctx, id, value) {
  const made = await card(ctx, id, ctx.lead(id).name, value);
  if (made.status !== 202) throw new Error(`card refused: ${JSON.stringify(made.body)}`);
  return made.body;
}

async function startWorld(options = {}) {
  const ctx = await setup(options);
  const appReset = ctx.reset;
  const leads = {};
  ctx.reset = async () => {
    for (const key of Object.keys(leads)) delete leads[key];
    await appReset();
  };
  ctx.lead = (id) => leads[id];
  ctx.make = async (input) => {
    const made = await thread(ctx, { project: '/tmp/project', ...input });
    leads[made.id] = made.sessions[0];
    return made;
  };
  ctx.post = (id, value) => post(ctx, id, value);
  ctx.patch = (id, fn) => patch(ctx, id, fn);
  ctx.close = () => close(ctx);
  ctx.enrollForSendNow = (lead) => {
    ctx.machine.leadInputs.set(lead.name, {
      status: {
        protocol: 1, enrolled: true, enrollment_id: 'fixture-enrollment',
        session_instance: 'fixture-session', pane_generation: 1, account: 'default-claude', turn_id: 'fixture-active-turn',
      },
      receipts: new Map(),
    });
  };
  ctx.transcript = async (id) => {
    const file = path.join(ctx.state, `${id}.jsonl`);
    await fs.writeFile(file, TRANSCRIPT);
    await patch(ctx, id, (t) => { t.sessions[0].transcript_path = file; t.sessions[0].cli = 'claude'; });
  };
  // A transcript whose lines carry the given ISO times: [[type, text, iso], ...] with type human|assistant.
  ctx.timedTranscript = async (id, lines) => {
    const file = path.join(ctx.state, `${id}.jsonl`);
    const all = [human('[wc:role] lead instructions'), reply(say('ROLE-REPLY-HIDDEN'))];
    for (const [type, text, timestamp] of lines) {
      all.push({ ...(type === 'human' ? human(text) : reply(say(text))), timestamp });
    }
    await fs.writeFile(file, rows(all));
    await patch(ctx, id, (t) => { t.sessions[0].transcript_path = file; t.sessions[0].cli = 'claude'; });
  };
  return ctx;
}

// A Playwright page that has signed in (remember cookie set by the token redirect).
// Sets the cookie without rendering the heavy landing Threads page, then lands on the tiny
// same-origin /whoami response (~5ms) so pre-navigation fetch/localStorage calls still work.
async function signIn(page, ctx) {
  await page.context().request.get(`${ctx.server.url}/?token=${ctx.server.token}`, { maxRedirects: 0 });
  await page.goto(`${ctx.server.url}/whoami`);
}

// Fetches GET /threads/:id/chat unconditionally (without If-None-Match) so a route fixture
// can sample or decorate the JSON body even during conditional polling.
async function fetchUnconditionalChat(route) {
  const headers = { ...route.request().headers() };
  delete headers['if-none-match'];
  const url = new URL(route.request().url());
  url.searchParams.delete('compact');
  url.searchParams.delete('pending');
  url.searchParams.delete('pending_at');
  const response = await route.fetch({ url: url.toString(), headers });
  const json = await response.json();
  return { response, json };
}

// Fulfills a rewritten chat JSON response without the upstream ETag or stale content-length
// so the browser does not cache the original body validator for test-modified bytes.
function fulfillChatJson(route, response, json) {
  const headers = { ...response.headers() };
  delete headers.etag;
  delete headers['content-length'];
  delete headers['content-encoding'];
  return route.fulfill({ status: response.status(), headers, json });
}

// Match a normal poll, excluding compact older/row/card lookups and notice requests.
function isChatPoll(url, id) {
  url = new URL(url.toString());
  return (id ? url.pathname.endsWith(`/api/threads/${id}/chat`) : /\/api\/threads\/[^/]+\/chat$/.test(url.pathname)) &&
    [...url.searchParams.keys()].every((key) => key === 'compact' || key === 'pending' || key === 'pending_at');
}

module.exports = { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson, TRANSCRIPT };
