'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const sessions = require('../app/sessions');
const schedules = require('../app/project-schedule');
const follow = require('../app/project-follow');
const { dispatch } = require('../app/project-lead-actions');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const { api } = require('./helpers/app');

let ctx, lead, source;
const project = '/tmp/schedule-ui';
const endpoint = () => `/threads/${lead}/project-lead-schedules`;
async function seed() {
  source = await ctx.make({cli:'claude',project,title:'A thread to drive'});
  await api(ctx,'/settings/preferences',{method:'PUT',body:{project_leads:'on',assistant:'on'}});
  lead = (await api(ctx,'/project-leads',{method:'POST',body:{machine:'hub',path:project}})).body.thread;
  await ctx.patch(lead,t=>{t._project_schedules={s1:{schedule_id:'s1',revision:'r1',status:'active',title:'Original title',instruction:'Original instruction',days:[1,2,3,4,5],date:'2099-01-01',time:'09:00',zone:'UTC',next_at:'2099-01-05T09:00:00.000Z',threads:[],created_at:'2026-01-01T00:00:00.000Z',updated_at:'2026-01-01T00:00:00.000Z'}};});
}
async function openThread(page) { await page.goto(`${ctx.server.url}/app/thread?id=${lead}`); await expect(page.locator('#head .schedule-toggle')).toBeVisible(); }
async function edit(page) { await page.locator('#head .schedule-toggle').click(); await page.locator('#head .schedule-panel').getByRole('button',{name:'Change',exact:true}).click(); }
const requestBody = page => page.waitForRequest(r=>r.method()==='PATCH' && r.url().includes('/project-lead-schedules/'));
test.beforeAll(async()=>{ctx=await startWorld({allowReset:true});});
test.afterAll(async()=>{await ctx?.close();});
test.beforeEach(async({page})=>{await ctx.reset(); await seed(); await signIn(page,ctx);});
test.afterEach(async({page})=>{await page.unrouteAll({behavior:'ignoreErrors'});});

test('wording-only edit sends only revision and instruction',async({page})=>{await openThread(page); await edit(page); await page.getByLabel('What should the project lead do?').fill('Updated wording'); const req=requestBody(page); await page.getByRole('button',{name:'Save changes'}).click(); expect((await req).postDataJSON()).toEqual({revision:'r1',instruction:'Updated wording'}); await expect(page.locator('.schedule-row strong')).toHaveText('Updated wording');});
test('repeat to once sends shown date; changing a repeat date sends date',async({page})=>{await openThread(page); await edit(page); await page.getByLabel('Repeats').selectOption('once'); let req=requestBody(page); await page.getByRole('button',{name:'Save changes'}).click(); expect((await req).postDataJSON()).toEqual({revision:'r1',days:null,date:'2099-01-05'}); await expect(page.locator('.schedule-row')).toContainText('Once'); await page.locator('.schedule-row').getByRole('button',{name:'Change'}).click(); await page.getByLabel('Repeats').selectOption('weekdays'); await page.getByLabel('Next date').fill('2099-01-12'); req=requestBody(page); await page.getByRole('button',{name:'Save changes'}).click(); expect((await req).postDataJSON()).toMatchObject({days:[1,2,3,4,5],date:'2099-01-12'}); await expect(page.locator('.schedule-row')).toContainText('Every weekday');});
test('conflict keeps typed text and saves over the current revision',async({page})=>{await openThread(page); await edit(page); await page.getByLabel('What should the project lead do?').fill('My draft'); const changed=await api(ctx,`${endpoint()}/s1`,{method:'PATCH',body:{revision:'r1',instruction:'Other change'}}); expect(changed.status).toBe(200); await page.getByRole('button',{name:'Save changes'}).click(); await expect(page.getByText('This changed since you opened it')).toBeVisible(); await expect(page.getByLabel('What should the project lead do?')).toHaveValue('My draft'); await expect(page.locator('.schedule-conflict')).toContainText('Other change'); const req=requestBody(page); await page.getByRole('button',{name:'Save over it'}).click(); expect((await req).postDataJSON()).toEqual({revision:changed.body.schedule.revision,instruction:'My draft'}); await expect(page.locator('.schedule-row')).toContainText('My draft');});
test('list toggles, empty state, retry, and open and run line API',async({page})=>{await openThread(page); await page.locator('.follow-toggle').click(); await expect(page.locator('.follow-list')).toBeVisible(); await page.locator('#head .schedule-toggle').click(); await expect(page.locator('.follow-list')).toBeHidden(); await expect(page.locator('#head .schedule-count')).toHaveText('1'); await page.locator('.follow-toggle').click(); await expect(page.locator('#head .schedule-panel')).toBeHidden(); await page.evaluate(()=>window.wcThreadSchedules.open('s1')); await expect(page.locator('.schedule-row.highlighted')).toHaveCount(1); expect(await page.evaluate(()=>window.wcThreadSchedules.has('s1'))).toBe(true); await page.route('**/project-lead-schedules',r=>r.fulfill({status:500,body:'{}'})); await page.evaluate(()=>window.wcThreadSchedules.noteRunLines(['new-run'])); await expect(page.locator('#head .schedule-panel')).toContainText('Could not load'); await page.unrouteAll({behavior:'ignoreErrors'}); await page.getByRole('button',{name:'Retry'}).click(); await expect(page.locator('.schedule-row')).toHaveCount(1); await api(ctx,`${endpoint()}/s1/cancel`,{method:'POST',body:{handoffs:[]}}); await page.evaluate(()=>window.wcThreadSchedules.load()); await expect(page.locator('#head .schedule-panel')).toContainText('No scheduled work yet');});
test('popup switches and closes lists, and fits phone',async({page})=>{await page.setViewportSize({width:390,height:844}); await page.goto(`${ctx.server.url}/app/thread?id=${source.id}`); await page.locator('.wc-asst-float').click(); await expect(page.locator('.wc-asst-follow-btn')).toBeVisible(); await page.locator('.wc-asst-follow-btn').click(); await page.locator('.wc-asst-panel .schedule-toggle').click(); await expect(page.locator('.wc-asst-follow-list')).toBeHidden(); await expect(page.locator('.wc-asst-panel .schedule-panel')).toBeVisible(); await page.locator('.wc-asst-follow-btn').click(); await expect(page.locator('.wc-asst-panel .schedule-panel')).toBeHidden(); await page.locator('.wc-asst-panel .schedule-toggle').click(); await page.locator('.lead-switch').getByRole('button',{name:'Assistant',exact:true}).click(); await page.locator('.lead-switch').getByRole('button',{name:/schedule-ui lead/}).click(); await expect(page.locator('.wc-asst-panel .schedule-panel')).toBeHidden(); await page.locator('.wc-asst-panel .schedule-toggle').click(); expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true); await page.locator('.wc-asst-close').click(); await page.locator('.wc-asst-float').click(); await expect(page.locator('.wc-asst-panel .schedule-panel')).toBeHidden();});
test('discard a conflict and preserve a custom set on a wording edit',async({page})=>{
  await ctx.patch(lead,t=>{t._project_schedules.s1.days=[1,3,5];});
  await openThread(page); await edit(page);
  await expect(page.getByLabel('Repeats')).toHaveValue('custom');
  await expect(page.getByLabel('Repeats')).toContainText('Monday, Wednesday, Friday');
  await page.getByLabel('What should the project lead do?').fill('Draft');
  const other=await api(ctx,`${endpoint()}/s1`,{method:'PATCH',body:{revision:'r1',instruction:'Changed elsewhere'}}); expect(other.status).toBe(200);
  await page.getByRole('button',{name:'Save changes'}).click(); await expect(page.getByText('This changed since you opened it')).toBeVisible();
  await page.getByRole('button',{name:'Discard'}).click(); await expect(page.locator('#head .schedule-row')).toContainText('Changed elsewhere');
  await page.locator('#head .schedule-row').getByRole('button',{name:'Change'}).click();
  await page.getByLabel('What should the project lead do?').fill('Final words'); const req=requestBody(page); await page.getByRole('button',{name:'Save changes'}).click();
  expect((await req).postDataJSON()).toEqual({revision:other.body.schedule.revision,instruction:'Final words'});
  await expect(page.locator('#head .schedule-row')).toContainText('Monday, Wednesday, Friday');
});
test('cancel reconfirms when another handoff appears',async({page})=>{
  const second=await ctx.make({cli:'claude',project,title:'Second thread'});
  await ctx.patch(lead,t=>{t._project_delegations={d1:{delegation_id:'d1',thread_id:source.id,status:'active',schedule_id:'s1'}};});
  await openThread(page); await page.locator('#head .schedule-toggle').click(); await page.locator('#head .schedule-row').getByRole('button',{name:'Cancel schedule'}).click();
  await expect(page.locator('.schedule-confirm')).toContainText('A thread to drive');
  const refresh=page.waitForResponse(r=>r.url().includes('/project-lead-schedules') && r.request().method()==='GET');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus'))); await refresh;
  await expect(page.locator('.schedule-confirm')).toContainText('A thread to drive');
  await ctx.patch(lead,t=>{t._project_delegations.d2={delegation_id:'d2',thread_id:second.id,status:'active',schedule_id:'s1'};});
  await page.locator('.schedule-confirm').getByRole('button',{name:'Cancel schedule'}).click();
  await expect(page.locator('.schedule-confirm')).toContainText('Second thread'); await expect(page.locator('.schedule-confirm')).toContainText('Confirm again');
  await page.locator('.schedule-confirm').getByRole('button',{name:'Cancel schedule'}).click(); await expect(page.locator('#head .schedule-panel')).toContainText('No scheduled work yet');
});
test('schedule rows show waiting, running, stopped thread and long text without overflow',async({page})=>{
  await ctx.patch(source.id,t=>{t.title='T'.repeat(80);});
  await ctx.patch(lead,t=>{const original=t._project_schedules.s1; original.title='Long '.repeat(16); original.threads=[{thread_id:source.id,target_finish:'pr_built',target_finish_label:'Built PR',boundary_note:'Ask before pushing'}]; t._project_stopped_threads={[source.id]:'2026-01-01T00:00:00Z'}; original.next_at='2020-01-01T09:00:00Z'; t._project_schedules.s2={...original,schedule_id:'s2',title:'Running item',threads:[]}; t._project_schedule_runs={r:{schedule_id:'s2',state:'running'}};});
  await page.setViewportSize({width:390,height:844}); await openThread(page); await page.locator('#head .schedule-toggle').click();
  await expect(page.locator('#head .schedule-panel')).toContainText('Waiting for the project lead to start.'); await expect(page.locator('#head .schedule-panel')).toContainText('Running'); await expect(page.locator('#head .schedule-panel')).toContainText('Stopped until you agree again');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test.describe('mockup captures',()=>{
  test.use({timezoneId:'America/Los_Angeles'});
  test('capture scheduled list and form at the mockup sizes',async({page},testInfo)=>{
  test.skip(testInfo.project.name!=='chromium' || !process.env.WC_SCHEDULE_CAPTURES,'captures requested separately');
  const dir=process.env.WC_SCHEDULE_CAPTURES;
  await ctx.patch(source.id,t=>{t.title='Fix mobile header wrapping';});
  await ctx.patch(lead,t=>{const s=t._project_schedules.s1; Object.assign(s,{title:'Check the release notes for gaps',instruction:'Check the release notes for gaps',days:null,zone:'America/Los_Angeles',next_at:'2099-01-06T01:00:00.000Z',time:'17:00'}); t._project_schedules.s2={...s,schedule_id:'s2',title:'Summarize project activity',instruction:'Summarize project activity and highlight anything that needs my attention.',days:[1,2,3,4,5],next_at:'2099-01-06T17:00:00.000Z',time:'09:00'}; t._project_schedules.s3={...s,schedule_id:'s3',title:'Pick up the mobile header fix',next_at:'2099-01-09T18:00:00.000Z',time:'10:00',threads:[{thread_id:source.id,target_finish:'pr_built',target_finish_label:'PR ready',boundary_note:'Ask before pushing',stopped_at:null}]};});
  await page.clock.setFixedTime(new Date('2099-01-05T20:00:00Z'));
  await page.setViewportSize({width:1280,height:800}); await openThread(page); await page.locator('#head .schedule-toggle').click(); await expect(page.locator('#head .schedule-row')).toHaveCount(3); await page.screenshot({path:dir+'/built-desktop.png'});
  await page.setViewportSize({width:390,height:844}); await page.goto(`${ctx.server.url}/app/thread?id=${source.id}`); await page.locator('.wc-asst-float').click(); await page.locator('.wc-asst-panel .schedule-toggle').click(); await expect(page.locator('.wc-asst-panel .schedule-row')).toHaveCount(3); await page.screenshot({path:dir+'/built-popup-phone.png'});
  await page.locator('.wc-asst-panel .schedule-row').nth(1).getByRole('button',{name:'Change'}).click(); await expect(page.locator('.wc-asst-panel .schedule-edit')).toBeVisible(); await page.screenshot({path:dir+'/built-change-phone.png'});
  });
});

test('weekly next date moves the weekday and reload preserves the form', async ({page}) => {
  await ctx.patch(lead,t=>{t._project_schedules.s1.days=[2];});
  await openThread(page); await edit(page);
  await page.getByLabel('What should the project lead do?').fill('Text in progress');
  const refresh=page.waitForResponse(r=>r.url().includes('/project-lead-schedules') && r.request().method()==='GET');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus'))); await refresh;
  await expect(page.getByLabel('What should the project lead do?')).toHaveValue('Text in progress');
  await page.getByLabel('Next date').fill('2099-01-07');
  const req=requestBody(page); await page.getByRole('button',{name:'Save changes'}).click();
  expect((await req).postDataJSON()).toEqual({revision:'r1',instruction:'Text in progress',days:[3],date:'2099-01-07'});
  await expect(page.locator('#head .schedule-row')).toContainText('Every week on Wednesday');
});

test('unsorted weekdays remain weekdays and read-only thread notice appears once', async ({page}) => {
  const second=await ctx.make({cli:'claude',project,title:'Another thread'});
  await ctx.patch(lead,t=>{const s=t._project_schedules.s1; s.days=[5,3,1,4,2]; s.threads=[{thread_id:source.id,target_finish_label:'Built PR',boundary_note:'Ask first'},{thread_id:second.id,target_finish_label:'Done',boundary_note:'No push'}];});
  await openThread(page); await edit(page);
  await expect(page.getByLabel('Repeats')).toHaveValue('weekdays');
  await expect(page.locator('#head .schedule-edit')).toContainText('Built PR · Ask first');
  await expect(page.getByText('Ask the project lead to change this',{exact:true})).toHaveCount(1);
  await page.getByLabel('What should the project lead do?').fill('Changed');
  const req=requestBody(page); await page.getByRole('button',{name:'Save changes'}).click();
  expect((await req).postDataJSON()).toEqual({revision:'r1',instruction:'Changed'});
});

test('start error from the list response is shown', async ({page}) => {
  await page.route('**/project-lead-schedules',async route=>{const response=await route.fetch(); const body=await response.json(); body.schedules[0].start_error='Machine unavailable'; await route.fulfill({response,json:body});});
  await openThread(page); await page.locator('#head .schedule-toggle').click();
  await expect(page.locator('#head .schedule-row')).toContainText('Could not start: Machine unavailable');
});

test('run line ids cause only one reload per new id', async ({page}) => {
  await openThread(page);
  let count=0; await page.route('**/project-lead-schedules',async route=>{count++; await route.continue();});
  await page.evaluate(()=>window.wcThreadSchedules.noteRunLines(['one']));
  await expect.poll(()=>count).toBe(1);
  await page.evaluate(()=>window.wcThreadSchedules.noteRunLines(['one']));
  await page.evaluate(()=>window.wcThreadSchedules.noteRunLines(['one','two']));
  await expect.poll(()=>count).toBe(2);
});

test('popup remains usable when the schedule script fails', async ({page}) => {
  await page.route('**/pages/project-schedule.js',route=>route.abort());
  await page.goto(`${ctx.server.url}/app/thread?id=${source.id}`);
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-panel')).toBeVisible();
  await expect(page.locator('.wc-asst-follow-btn')).toBeVisible();
  await expect(page.locator('.wc-asst-panel .schedule-toggle')).toHaveCount(0);
});

for (const deviceZone of ['UTC','America/Los_Angeles']) {
  test.describe(`schedule in ${deviceZone}`,()=>{
    test.use({timezoneId:deviceZone});
    test('names the default zone only when it differs from the device',async({page})=>{
      const defaultZone=(await api(ctx,endpoint())).body.zone;
      await openThread(page); await page.locator('#head .schedule-toggle').click();
      const label=await page.evaluate(z=>z===Intl.DateTimeFormat().resolvedOptions().timeZone ? 'Local time' : (new Intl.DateTimeFormat('en-US',{timeZone:z,timeZoneName:'longGeneric'}).formatToParts(new Date()).find(p=>p.type==='timeZoneName')?.value || z),defaultZone);
      await expect(page.locator('#head .schedule-meta')).toContainText(label);
    });
  });
}

test('mixed zones label the other schedule and its form without overflow on phone',async({page})=>{
  const defaultZone=(await api(ctx,endpoint())).body.zone;
  const otherZone=defaultZone==='America/New_York'?'America/Los_Angeles':'America/New_York';
  await ctx.patch(lead,t=>{const s=t._project_schedules.s1; s.zone=defaultZone; s.title='Default zone'; t._project_schedules.s2={...s,schedule_id:'s2',title:'Other zone',zone:otherZone,next_at:'2099-01-05T14:00:00.000Z'};});
  await page.setViewportSize({width:390,height:844}); await openThread(page); await page.locator('#head .schedule-toggle').click();
  const otherName=await page.evaluate(z=>new Intl.DateTimeFormat('en-US',{timeZone:z,timeZoneName:'longGeneric'}).formatToParts(new Date()).find(p=>p.type==='timeZoneName')?.value || z,otherZone);
  const defaultName=await page.evaluate(z=>new Intl.DateTimeFormat('en-US',{timeZone:z,timeZoneName:'longGeneric'}).formatToParts(new Date()).find(p=>p.type==='timeZoneName')?.value || z,defaultZone);
  const rows=page.locator('#head .schedule-row');
  const deviceZone=await page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone);
  if (deviceZone===defaultZone) await expect(rows.nth(0)).not.toContainText(defaultName); else await expect(rows.nth(0)).toContainText(defaultName);
  await expect(rows.nth(1)).toContainText(otherName);
  const expectedTime=await page.evaluate(z=>new Intl.DateTimeFormat('en-US',{timeZone:z,hour:'numeric',minute:'2-digit'}).format(new Date('2099-01-05T14:00:00.000Z')),otherZone);
  await expect(rows.nth(1)).toContainText(expectedTime);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(await page.locator('#head .schedule-panel').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await rows.nth(1).getByRole('button',{name:'Change'}).click();
  await expect(page.locator('#head .schedule-edit')).toContainText('Times are in '+otherName+'.');
  expect((await page.locator('#head .schedule-panel').innerText()).split(otherName)).toHaveLength(2);
  await expect(page.getByLabel('Time')).toHaveValue('09:00');
  expect(await page.locator('#head .schedule-panel').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
});

test('long titles fit the panel and page at phone and desktop sizes',async({page})=>{
  await ctx.patch(source.id,t=>{t.title='T'.repeat(80);});
  await ctx.patch(lead,t=>{t._project_schedules.s1.title='L'.repeat(80);t._project_schedules.s1.threads=[{thread_id:source.id,target_finish_label:'Built',boundary_note:'Ask before pushing'}];});
  for(const size of [{width:390,height:844},{width:1280,height:800}]) {
    await page.setViewportSize(size); await openThread(page); await page.locator('#head .schedule-toggle').click();
    await expect(page.locator('#head .schedule-row')).toContainText('T'.repeat(80));
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    expect(await page.locator('#head .schedule-panel').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  }
});

test('changing next date while a repeat stays a repeat sends the date',async({page})=>{
  await openThread(page); await edit(page);
  await page.getByLabel('Next date').fill('2099-01-12');
  const req=requestBody(page); await page.getByRole('button',{name:'Save changes'}).click();
  expect((await req).postDataJSON()).toEqual({revision:'r1',date:'2099-01-12'});
  await expect(page.locator('#head .schedule-row')).toContainText('Every weekday');
});

async function openPopup(page) {
  await page.goto(`${ctx.server.url}/app/thread?id=${source.id}`);
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-panel .schedule-toggle')).toBeVisible();
}

test('8. live run titles open the listed row and become plain text after cancellation on both surfaces', async ({ page }) => {
  await page.clock.install();
  for (const [open, scope] of [[openThread, 'body'], [openPopup, '.wc-asst-panel']]) await test.step(scope, async () => {
    await ctx.patch(lead, thread => {
      thread._project_schedules.s1.status = 'active';
      thread._project_schedules.s1.next_at = '2099-01-05T09:00:00.000Z';
      thread._project_schedule_runs = {};
    });
    let loads = 0;
    page.on('request', countList);
    function countList(request) {
      if (request.method() === 'GET' && new URL(request.url()).pathname.endsWith(endpoint())) loads++;
    }
    try {
      const initial = page.waitForResponse(r => r.ok() && r.url().endsWith(endpoint()));
      await open(page);
      await initial;
      const pane = page.locator(scope);
      await expect(pane.locator('.schedule-count')).toHaveText('1');
      const baseline = loads;
      const rows = pane.locator('.scheduled-run-notice');
      await expect(rows).toHaveCount(0);
      await ctx.patch(lead, thread => {
        const times = ['09:00', '10:00', '11:00'];
        thread._project_schedule_runs = Object.fromEntries(times.map((time, i) => [`run-${i}`, {
          run_id: `run-${i}`, schedule_id: 's1', title: 'Original title', state: 'settled', outcome: 'finished',
          sent_at: `2026-12-15T${time}:00.000Z`, settled_at: `2026-12-15T${time}:30.000Z`,
        }]));
      });
      await page.clock.fastForward(3000);
      await expect(rows).toHaveCount(3);
      await expect.poll(() => loads).toBe(baseline + 1);
      for (let i = 0; i < 3; i++) {
        const chatPoll = page.waitForResponse(r => r.url().includes(`/threads/${lead}/chat`));
        await page.clock.fastForward(3000);
        await chatPoll;
      }
      expect(loads).toBe(baseline + 1);

      const title = rows.first().getByRole('button', { name: 'Original title' });
      await title.click();
      const panel = page.locator(scope === 'body' ? '#head .schedule-panel' : '.wc-asst-panel .schedule-panel');
      const row = panel.locator('.schedule-row.highlighted');
      await expect(row.locator('strong')).toHaveText('Original title');
      await page.evaluate(() => { window.scheduleTestPage = true; });
      await row.getByRole('button', { name: 'Cancel schedule' }).click();
      const cancelled = page.waitForResponse(r => r.url().endsWith(`${endpoint()}/s1/cancel`));
      await panel.locator('.schedule-confirm').getByRole('button', { name: 'Cancel schedule' }).click();
      expect((await cancelled).status()).toBe(200);
      await expect(panel).toContainText('No scheduled work yet');
      await expect(rows.getByRole('button')).toHaveCount(0);
      await expect(rows.first().getByText('Original title', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => window.scheduleTestPage)).toBe(true);
    } finally {
      page.off('request', countList);
    }
  });
});

async function runProducer() {
  // The browser hub reads copies of the producer's saved records. The producer has its own
  // directory and clock, so both hubs exercise real code without concurrent writes.
  const stateDir = await makeTemp('scheduled-run-producer-');
  await fs.copyFile(path.join(ctx.state, 'machines.json'), path.join(stateDir, 'machines.json'));
  await fs.writeFile(path.join(stateDir, 'settings.json'), JSON.stringify({
    project_leads: 'on', saved_dirs: [{ machine: 'hub', path: project }],
  }));
  const hub = new Hub({ stateDir, now: () => now });
  let now = Date.now(), submitted;
  await hub.init();
  const record = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${lead}.json`), 'utf8'));
  const name = `wc-${lead}-lead`;
  const session = {
    name, role: 'lead', machine: 'hub', cli: 'claude', provider: 'claude', status: 'ready',
    live: true, ready: true, turn_ended: true, created_at: record.created_at,
    worktree: path.join(stateDir, `project-lead-${lead}`), queue: [],
    account: 'default-claude', session_instance: 'schedule-browser', pane_generation: 1,
    follow_update_protocol: 2, _lead_input_enrollment: { state: 'committed', id: 'schedule-browser' },
  };
  record.sessions = [session];
  record.active_lead = name;
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return { follow_update_protocol: 2 };
    if (method === 'POST' && route.endsWith('/submit')) {
      submitted = body;
      return { id: body.id, session_instance: session.session_instance, pane_generation: 1, account: session.account,
        disposition: 'accepted', follow_update: { state: 'consumed', turn_ended: false } };
    }
    return {};
  };
  await hub.save(record);
  const snapshot = () => hub.thread(lead);
  return {
    close: () => hub.close(),
    async start({ scheduleId, title, dueAt, sentAt, zone = 'UTC', days = [0, 1, 2, 3, 4, 5, 6] }) {
      submitted = null;
      now = Date.parse(sentAt);
      await hub.withCoordinatedThread(lead, async () => {
        const thread = await snapshot();
        thread._project_schedules[scheduleId] = {
          ...record._project_schedules.s1, schedule_id: scheduleId, title, zone, instruction: 'Send a report',
          date: dueAt.slice(0, 10), next_at: dueAt, days,
          time: new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(new Date(dueAt)),
        };
        follow.authorizeFollowWrite(thread);
        await hub.save(thread);
      });
      await schedules.tick(hub);
      await expect.poll(async () => schedules.unsettledRun(await snapshot())?.state).toBe('running');
      expect(submitted.text).toContain('[wc:follow-through]');
      return submitted.text;
    },
    async settle(quiet) {
      if (quiet) await dispatch(hub, { action: 'schedule-quiet', calling_session: name, follow_update_submit_id: submitted.id }, 'hub');
      await hub.withCoordinatedThread(lead, async () => {
        const thread = await snapshot();
        await sessions.event(hub, { type: 'turn-ended', thread_id: lead, session: name, submission: { id: submitted.id } },
          new Date(now).toISOString(), { thread, deliver: false });
      });
      expect(schedules.unsettledRun(await snapshot())).toBeNull();
    },
    async publish(transcript) {
      const generated = await snapshot();
      const selected = generated.sessions[0];
      ctx.machine.sessions.set(name, { name, thread_id: lead, role: 'lead', cli: 'claude', status: 'ready', running: true,
        session_instance: selected.session_instance, pane_generation: selected.pane_generation, account: selected.account, transcript });
      await ctx.patch(lead, thread => Object.assign(thread, {
        sessions: generated.sessions, active_lead: name, follow_publication: generated.follow_publication,
        _follow_update_publications: generated._follow_update_publications, _project_schedules: generated._project_schedules,
        _project_schedule_runs: generated._project_schedule_runs,
      }));
    },
  };
}

const transcriptRow = (role, text, timestamp) => ({
  type: role, timestamp, ...(role === 'user' ? { origin: { kind: 'human' } } : {}),
  message: { role, content: typeof text === 'string' ? [{ type: 'text', text }] : text },
});
const transcriptText = rows => rows.map(row => JSON.stringify(row)).join('\n') + '\n';

test('T4 2. the live popup and thread list preview consume only published run replies', async ({ page }) => {
  const prefs = await api(ctx, '/settings/preferences', { method: 'PUT', body: { tool_steps: 'show' } });
  expect(prefs.status).toBe(200);
  const producer = await runProducer();
  try {
    const sentAt = '2026-12-15T10:00:00.000Z';
    const day = { dueAt: '2026-12-15T09:00:00.000Z', sentAt };
    const baseline = 'Public conversation before the run';
    const reply = 'Visible only after settlement';
    const tool = 'private-run-tool';
    const rows = [transcriptRow('user', 'Any news?', day.dueAt), transcriptRow('assistant', baseline, day.dueAt)];
    const consumers = [
      ['popup', openPopup, () => page.locator('.wc-asst-chat')],
      ['threads preview', async () => {
        await page.evaluate(id => sessionStorage.removeItem('wheelchair.preview:' + id), lead);
        await page.goto(`${ctx.server.url}/app/threads`);
      }, () => page.locator('.lead-row .assistant-preview')],
    ];
    async function check(visible) {
      await producer.publish(transcriptText(rows));
      for (const [name, open, read] of consumers) await test.step(name, async () => {
        await open(page);
        const surface = read();
        await expect(surface).toContainText(visible ? reply : baseline);
        if (!visible) await expect(surface).not.toContainText(reply);
        await expect(surface).not.toContainText('[wc:follow-update');
        if (!visible) await expect(surface).not.toContainText(tool);
      });
    }
    for (const quiet of [true, false]) {
      const input = await producer.start({ ...day, scheduleId: quiet ? 'quiet' : 'report', title: quiet ? 'Quiet check' : 'Report' });
      rows.push(transcriptRow('user', input, sentAt), transcriptRow('assistant', [
        { type: 'text', text: reply }, { type: 'tool_use', id: quiet ? 'quiet-tool' : 'report-tool', name: 'Bash', input: { command: tool } },
      ], sentAt));
      await check(false);
      await producer.settle(quiet);
      await check(!quiet);
    }
  } finally {
    await producer.close();
  }
});

for (const [device, note] of [['America/Los_Angeles', ''], ['Asia/Tokyo', ' · Pacific Time']]) test.describe(`run line on a device in ${device}`, () => {
  test.use({ timezoneId: device });
  test(`R10 2. a run line ${note ? 'names its time zone' : 'leaves out the local time zone'} (${device})`, async ({ page }) => {
    const producer = await runProducer();
    try {
      const at = new Date(Math.floor(Date.now() / 60000) * 60000).toISOString();
      const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' }).format(new Date(at)).replace(/\u202f/g, ' ');
      await producer.start({ scheduleId: 'zoned', title: 'Zoned run', dueAt: at, sentAt: at, zone: 'America/Los_Angeles' });
      await producer.settle(true);
      await producer.publish(transcriptText([]));
      await openThread(page);
      const detail = scope => page.locator(`${scope} .scheduled-run-detail`);
      await expect(detail('#chat')).toHaveText(`Today at ${clock}, nothing new${note}`);
      await openPopup(page);
      await expect(detail('.wc-asst-panel')).toHaveText(`Today at ${clock}, nothing new${note}`);
    } finally {
      await producer.close();
    }
  });
});

test('R11 2. choosing another repeat and then the custom days again saves those days', async ({ page }) => {
  await ctx.patch(lead, t => { t._project_schedules.s1.days = [2, 4]; });
  await openThread(page); await edit(page);
  const repeats = page.getByLabel('Repeats');
  await expect(repeats).toHaveValue('custom');
  await repeats.selectOption('daily'); await repeats.selectOption('custom');
  await page.getByLabel('What should the project lead do?').fill('Keep the days');
  const req = requestBody(page); await page.getByRole('button', { name: 'Save changes' }).click();
  const sent = (await req).postDataJSON();
  if ('days' in sent) expect(sent.days).toEqual([2, 4]);
  await expect(page.locator('#head .schedule-row')).toContainText('Tuesday, Thursday');
  expect((await api(ctx, endpoint())).body.schedules[0].days).toEqual([2, 4]);
});

test('R12 2. a redraw while another repeat is chosen keeps the custom days', async ({ page }) => {
  await ctx.patch(lead, t => { t._project_schedules.s1.days = [2, 4]; });
  await openThread(page); await edit(page);
  const repeats = page.getByLabel('Repeats');
  await expect(repeats).toHaveValue('custom');
  await repeats.selectOption('daily');
  const listed = page.waitForResponse(r => r.request().method() === 'GET' && r.url().includes('/project-lead-schedules'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await listed;
  await expect(repeats).toHaveValue('daily');
  await expect(repeats.locator('option[value="custom"]')).toHaveText('Tuesday, Thursday');
  await repeats.selectOption('custom');
  await page.getByLabel('What should the project lead do?').fill('Keep the days');
  const req = requestBody(page); await page.getByRole('button', { name: 'Save changes' }).click();
  const sent = (await req).postDataJSON();
  if ('days' in sent) expect(sent.days).toEqual([2, 4]);
  expect((await api(ctx, endpoint())).body.schedules[0].days).toEqual([2, 4]);
});

test.describe('R12 3. a device in another zone than the hub', () => {
  test.use({ timezoneId: 'America/New_York' });
  test('R12 3. rows name their zone against the device, not the hub', async ({ page }) => {
    await ctx.patch(lead, t => { const s = t._project_schedules.s1; s.zone = 'America/New_York'; s.title = 'Eastern'; t._project_schedules.s2 = { ...s, schedule_id: 's2', title: 'Pacific', zone: 'America/Los_Angeles' }; });
    await page.route('**/project-lead-schedules', async route => { const response = await route.fetch(); const json = await response.json(); await route.fulfill({ response, json: { ...json, zone: 'America/Los_Angeles' } }); });
    await openThread(page); await page.locator('#head .schedule-toggle').click();
    await expect(page.locator('#head .schedule-meta')).toContainText('Pacific Time');
    const rows = page.locator('#head .schedule-row');
    await expect(rows.filter({ hasText: 'Pacific' }).filter({ hasText: 'Pacific Time' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Eastern' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Eastern' })).not.toContainText('Eastern Time');
  });
});

test.describe('R11 3. two names for one time zone', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('R11 3. a zone named US/Pacific counts as the device and hub zone America/Los_Angeles', async ({ page }) => {
    const producer = await runProducer();
    try {
      const at = new Date(Math.floor(Date.now() / 60000) * 60000).toISOString();
      const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' }).format(new Date(at)).replace(/\u202f/g, ' ');
      await producer.start({ scheduleId: 'zoned', title: 'Zoned run', dueAt: at, sentAt: at, zone: 'US/Pacific' });
      await producer.settle(true);
      await producer.publish(transcriptText([]));
      await ctx.patch(lead, t => { t._project_schedules.s1.zone = 'US/Pacific'; });
      // The list compares each schedule with the hub's zone, which is the host's; answer as a hub in Los Angeles.
      await page.route('**/project-lead-schedules', async route => { const response = await route.fetch(); const json = await response.json(); await route.fulfill({ response, json: { ...json, zone: 'America/Los_Angeles' } }); });
      await openThread(page);
      await expect(page.locator('#chat .scheduled-run-detail')).toHaveText(`Today at ${clock}, nothing new`);
      await page.locator('#head .schedule-toggle').click();
      await expect(page.locator('#head .schedule-meta')).toContainText('Local time');
      await expect(page.locator('#head .schedule-row').first()).not.toContainText('Pacific');
      await page.locator('#head .schedule-row').first().getByRole('button', { name: 'Change' }).click();
      await expect(page.locator('#head .schedule-edit')).toContainText('Times are in your local time.');
    } finally {
      await producer.close();
    }
  });
});

test.describe('scheduled run phone comparison', () => {
  test.use({ timezoneId: 'America/Los_Angeles', colorScheme: 'dark', viewport: { width: 390, height: 844 } });
  test('capture the late reply and quiet line from live hub chat', { tag: '@firefox' }, async ({ page }, testInfo) => {
    const dir = process.env.WC_RUN_CAPTURE;
    test.skip(!dir || testInfo.project.name !== 'chromium', 'capture requested separately');
    const producer = await runProducer();
    try {
      const zone = 'America/Los_Angeles';
      const date = new Intl.DateTimeFormat('en-CA', { timeZone: zone, dateStyle: 'short' }).format(new Date());
      const dateParts = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(new Date());
      const offset = dateParts.find(part => part.type === 'timeZoneName').value.slice(3);
      const time = local => new Date(`${date}T${local}:00${offset}`).toISOString();
      const late = await producer.start({ scheduleId: 'summary', title: 'Summarize project activity', dueAt: time('09:00'), sentAt: time('10:32'), zone });
      await producer.settle(false);
      const quiet = await producer.start({ scheduleId: 'notes', title: 'Check the release notes for gaps', dueAt: time('17:00'), sentAt: time('17:00'), zone });
      await producer.settle(true);
      await producer.publish(transcriptText([
        transcriptRow('user', 'Every weekday morning, summarize project activity and highlight anything that needs my attention.', time('08:45')),
        transcriptRow('assistant', 'Scheduled for 9:00 AM every weekday. I’ll post the summary here.', time('08:46')),
        transcriptRow('user', late, time('10:32')),
        transcriptRow('assistant', 'Good morning. Here’s what changed in wheelchair:\n\n**Mobile header wrapping** is in review. The fix is ready for a look.\n\n**Dark-mode card contrast** has an approved plan and is ready to build.\n\nNothing needs your decision right now.', time('10:33')),
        transcriptRow('user', quiet, time('17:00')),
        transcriptRow('assistant', 'Quiet scratch text stays hidden.', time('17:00')),
      ]));
      await openPopup(page);
      const lines = page.locator('.wc-asst-panel .scheduled-run-notice');
      await expect(lines).toHaveCount(2);
      await expect(lines.first()).toContainText('Today at 10:32 AM, late (due 9:00 AM)');
      await expect(lines.last()).toContainText('Today at 5:00 PM, nothing new');
      await expect(page.getByText('Nothing needs your decision right now.')).toBeVisible();
      await page.screenshot({ path: path.join(dir, 'built-run-phone.png') });
      const mockup = path.resolve(__dirname, '../../docs/plans/project-lead-schedule/artifacts/mockup-scheduled-run-phone-v3.html');
      await page.goto(pathToFileURL(mockup).href);
      await page.screenshot({ path: path.join(dir, 'mockup-run-phone.png') });
    } finally {
      await producer.close();
    }
  });
});

async function busyHeader() {
  await ctx.patch(lead, t => {
    t.title = 'A project lead title that is much too long to fit on any phone';
    follow.ensureFollowActiveInPlace(t, source);
  });
}
async function openBusyHeader(page, width, height = 844) {
  await page.setViewportSize({ width, height });
  await openThread(page);
  await expect(page.locator('#head .follow-count')).toHaveText('1');
  await expect(page.locator('#head .schedule-count')).toHaveText('1');
}
const headerParts = page => ({
  title: page.locator('#head h1'),
  memory: page.locator('#head').getByRole('button', { name: 'Memory' }),
  search: page.locator('#head').getByRole('button', { name: 'Search this thread' }),
  follow: page.locator('#head .follow-toggle'),
  schedule: page.locator('#head .schedule-toggle'),
});
async function insideScreen(page, locator, label) {
  await expect(locator, label).toBeVisible();
  const box = await locator.boundingBox();
  const width = page.viewportSize().width;
  expect(box.x, `${label} left edge`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${label} right edge`).toBeLessThanOrEqual(width);
  return box;
}

test('R2 1. the project lead header fits a phone', async ({ page }) => {
  await busyHeader();
  for (const width of [320, 360, 390, 700]) {
    await openBusyHeader(page, width);
    const boxes = {};
    for (const [name, locator] of Object.entries(headerParts(page))) boxes[name] = await insideScreen(page, locator, `${name} at ${width}`);
    expect(boxes.title.width, `title at ${width}`).toBeGreaterThanOrEqual(60);
    const names = Object.keys(boxes);
    for (const [i, a] of names.entries()) for (const b of names.slice(i + 1)) {
      const apart = boxes[a].x + boxes[a].width <= boxes[b].x || boxes[b].x + boxes[b].width <= boxes[a].x
        || boxes[a].y + boxes[a].height <= boxes[b].y || boxes[b].y + boxes[b].height <= boxes[a].y;
      expect(apart, `${a} and ${b} overlap at ${width}`).toBe(true);
    }
    expect(Math.abs(boxes.follow.y - boxes.schedule.y), `one row at ${width}`).toBeLessThan(4);
    expect(boxes.follow.y, `second row at ${width}`).toBeGreaterThanOrEqual(boxes.title.y + boxes.title.height);
  }
});

test('R2 2. both lists stay on a phone screen', async ({ page }) => {
  await busyHeader();
  for (const width of [320, 360, 390]) {
    await openBusyHeader(page, width);
    await page.locator('#head .follow-toggle').click();
    await insideScreen(page, page.locator('#head .follow-list'), `follow list at ${width}`);
    await page.locator('#head .schedule-toggle').click();
    const panel = page.locator('#head .schedule-panel');
    await insideScreen(page, panel, `schedule list at ${width}`);
    await panel.getByRole('button', { name: 'Change', exact: true }).click();
    await insideScreen(page, panel, `form at ${width}`);
    for (const name of ['Keep as is', 'Save changes']) await insideScreen(page, panel.getByRole('button', { name }), `${name} at ${width}`);
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

test('R2 3. the wide header is unchanged', { tag: '@firefox' }, async ({ page }) => {
  await busyHeader();
  await openBusyHeader(page, 1280, 800);
  const head = await page.locator('#head').boundingBox();
  for (const [name, locator] of Object.entries(headerParts(page)).filter(([name]) => ['title', 'follow', 'schedule'].includes(name))) {
    const box = await locator.boundingBox();
    expect(box.y, name).toBeLessThan(head.y + head.height / 2);
    expect(box.y + box.height, name).toBeGreaterThan(head.y + head.height / 2 - 12);
  }
  const follow = await page.locator('#head .follow-toggle').boundingBox();
  const schedule = await page.locator('#head .schedule-toggle').boundingBox();
  expect(Math.abs(follow.y - schedule.y)).toBeLessThan(4);
  expect(await page.locator('#head .schedule-wrap').evaluate(el => getComputedStyle(el).position)).toBe('relative');
});

test('R2 4. the block under a taller phone header has no gap or overlap', { tag: '@firefox' }, async ({ page }) => {
  await busyHeader();
  await openBusyHeader(page, 390);
  // Everything that sticks under the header is placed by --head-h. A project lead has no pins of its own, so read the place they would take.
  const seam = () => page.evaluate(() => {
    const head = document.querySelector('#head').getBoundingClientRect();
    const block = document.querySelector('#pinned');
    const hidden = block.hidden;
    block.hidden = false;
    const top = parseFloat(getComputedStyle(block).top);
    block.hidden = hidden;
    return { overlap: head.bottom - top, height: head.height };
  });
  await expect.poll(async () => (await seam()).overlap).toBeLessThanOrEqual(2);
  const { overlap, height } = await seam();
  expect(overlap).toBeGreaterThanOrEqual(0);
  expect(height).toBeGreaterThan(80);
});

test('R3 1. a one-off leaves the open page as soon as its run settles, with no reload', async ({ page }) => {
  const surfaces = [['page', openThread, '#head', 'body'], ['pop-up', openPopup, '.wc-asst-panel', '.wc-asst-panel']];
  const day = { dueAt: '2026-12-15T09:00:00.000Z', sentAt: '2026-12-15T10:00:00.000Z' };
  for (const [name, open, controls, scope] of surfaces) await test.step(name, async () => {
    const producer = await runProducer();
    try {
      const input = await producer.start({ ...day, scheduleId: 'once', title: 'One time check', days: null });
      const rows = [transcriptRow('user', input, day.sentAt), transcriptRow('assistant', 'The answer', day.sentAt)];
      await producer.publish(transcriptText(rows));
      await open(page);
      const line = page.locator(`${scope} .scheduled-run-notice`);
      await expect(line.getByRole('button', { name: 'One time check' })).toBeVisible();
      await expect(page.locator(`${controls} .schedule-count`)).toHaveText('2');
      await page.locator(`${controls} .schedule-toggle`).click();
      await expect(page.locator(`${controls} .schedule-row`)).toHaveCount(2);
      await producer.settle(false);
      await producer.publish(transcriptText(rows));
      await expect(page.locator(`${controls} .schedule-row`)).toHaveCount(1, { timeout: 15000 });
      await expect(page.locator(`${controls} .schedule-count`)).toHaveText('1');
      await expect(line.getByRole('button')).toHaveCount(0);
      await expect(line).toContainText('One time check');
    } finally {
      await producer.close();
    }
    await ctx.reset();
    await seed();
    await signIn(page, ctx);
  });
});

test('R3 2. the change form names the time zone once', async ({ page }) => {
  await openThread(page);
  await page.locator('#head .schedule-toggle').click();
  await expect(page.locator('#head .schedule-meta')).not.toHaveText('×');
  await page.locator('#head .schedule-panel').getByRole('button', { name: 'Change', exact: true }).click();
  await expect(page.locator('#head .schedule-edit > p')).toContainText('Times are in');
  await expect(page.locator('#head .schedule-meta')).toHaveText('×');
  await page.locator('#head .schedule-panel').getByRole('button', { name: 'Keep as is' }).click();
  await expect(page.locator('#head .schedule-meta')).not.toHaveText('×');
});

test('R4 1. saving over a conflict keeps the other change to every field left alone', async ({ page }) => {
  const other = body => api(ctx, `${endpoint()}/s1`, { method: 'PATCH', body });
  await openThread(page);
  await edit(page);
  await page.getByLabel('What should the project lead do?').fill('My wording');
  const first = await other({ revision: 'r1', time: '10:00', days: [2], date: '2099-01-06' });
  expect(first.status).toBe(200);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('This changed since you opened it')).toBeVisible();
  // The form now shows what would be saved.
  await expect(page.getByLabel('What should the project lead do?')).toHaveValue('My wording');
  await expect(page.getByLabel('Time')).toHaveValue('10:00');
  await expect(page.getByLabel('Next date')).toHaveValue('2099-01-06');
  await expect(page.getByLabel('Repeats')).toHaveValue('weekly');
  // The same button does not save over the conflict, even after a second change elsewhere.
  const second = await other({ revision: first.body.schedule.revision, time: '11:00' });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByLabel('Time')).toHaveValue('11:00');
  await expect(page.getByText('This changed since you opened it')).toBeVisible();
  const req = requestBody(page);
  await page.getByRole('button', { name: 'Save over it' }).click();
  expect((await req).postDataJSON()).toEqual({ revision: second.body.schedule.revision, instruction: 'My wording' });
  await expect(page.locator('#head .schedule-row')).toContainText('11:00 AM');
  await expect(page.locator('#head .schedule-row')).toContainText('Every week on Tuesday');
});

test('R4 2. saving over a conflict sends a field changed on both sides', async ({ page }) => {
  await openThread(page);
  await edit(page);
  await page.getByLabel('Time').fill('08:30');
  const other = await api(ctx, `${endpoint()}/s1`, { method: 'PATCH', body: { revision: 'r1', time: '10:00', instruction: 'Their wording' } });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('.schedule-conflict')).toContainText('10:00 AM');
  await expect(page.getByLabel('Time')).toHaveValue('08:30');
  await expect(page.getByLabel('What should the project lead do?')).toHaveValue('Their wording');
  const req = requestBody(page);
  await page.getByRole('button', { name: 'Save over it' }).click();
  expect((await req).postDataJSON()).toEqual({ revision: other.body.schedule.revision, time: '08:30' });
  await expect(page.locator('#head .schedule-row')).toContainText('8:30 AM');
});

test('R6 1. a conflict shows the threads and handoffs as they are now', async ({ page }) => {
  const second = await ctx.make({ cli: 'claude', project, title: 'The thread driven now' });
  await ctx.patch(lead, t => {
    t._project_schedules.s1.threads = [{ thread_id: source.id, target_finish_label: 'Built', boundary_note: 'Ask before pushing' }];
    t._project_delegations = { d1: { delegation_id: 'd1', thread_id: source.id, status: 'active', schedule_id: 's1' } };
  });
  await openThread(page);
  await edit(page);
  const threads = page.locator('#head .schedule-thread');
  await expect(threads).toHaveText(['A thread to drive · Built · Ask before pushing']);
  await page.getByLabel('What should the project lead do?').fill('My wording');
  await ctx.patch(lead, t => {
    Object.assign(t._project_schedules.s1, { revision: 'r2', threads: [{ thread_id: second.id, target_finish_label: 'Pull request merged', boundary_note: '' }] });
    t._project_delegations = { d2: { delegation_id: 'd2', thread_id: second.id, status: 'active', schedule_id: 's1' } };
  });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('This changed since you opened it')).toBeVisible();
  await expect(threads).toHaveText(['The thread driven now · Pull request merged']);
  await page.locator('#head .schedule-edit').getByRole('button', { name: 'Cancel schedule' }).click();
  await expect(page.locator('#head .schedule-confirm li')).toHaveText(['The thread driven now']);
});

test('R7 2. leaving the form or the prompt after a change elsewhere shows the schedule as it is now', async ({ page }) => {
  const changeTo = (revision, title) => ctx.patch(lead, t => {
    Object.assign(t._project_schedules.s1, { revision, title, threads: [{ thread_id: source.id, target_finish_label: title + ' finish', boundary_note: '' }] });
  });
  const form = page.locator('#head .schedule-edit');
  const title = page.locator('#head .schedule-row > strong');
  await openThread(page);
  await edit(page);
  await page.getByLabel('What should the project lead do?').fill('My wording');
  await changeTo('r2', 'Second');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('This changed since you opened it')).toBeVisible();
  await form.getByRole('button', { name: 'Keep as is' }).click();
  await expect(title).toHaveText('Second');
  await page.locator('#head .schedule-row').getByRole('button', { name: 'Change', exact: true }).click();
  await expect(page.locator('#head .schedule-thread')).toHaveText(['A thread to drive · Second finish']);
  await page.getByLabel('What should the project lead do?').fill('My wording');
  await changeTo('r3', 'Third');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('This changed since you opened it')).toBeVisible();
  await form.getByRole('button', { name: 'Cancel schedule' }).click();
  await page.locator('#head .schedule-confirm').getByRole('button', { name: 'Keep schedule' }).click();
  await expect(title).toHaveText('Third');
});
