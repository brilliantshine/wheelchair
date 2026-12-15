'use strict';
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
test('popup switches and closes lists, and fits phone',async({page})=>{await page.setViewportSize({width:390,height:844}); await page.goto(`${ctx.server.url}/app/thread?id=${source.id}`); await page.locator('.wc-asst-float').click(); await expect(page.locator('.wc-asst-follow-btn')).toBeVisible(); await page.locator('.wc-asst-follow-btn').click(); await page.locator('.wc-asst-panel .schedule-toggle').click(); await expect(page.locator('.wc-asst-follow-list')).toBeHidden(); await expect(page.locator('.wc-asst-panel .schedule-panel')).toBeVisible(); await page.locator('.lead-switch').getByRole('button',{name:'Assistant',exact:true}).click(); await page.locator('.lead-switch').getByRole('button',{name:/schedule-ui lead/}).click(); await expect(page.locator('.wc-asst-panel .schedule-panel')).toBeHidden(); await page.locator('.wc-asst-panel .schedule-toggle').click(); expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true); await page.locator('.wc-asst-close').click(); await page.locator('.wc-asst-float').click(); await expect(page.locator('.wc-asst-panel .schedule-panel')).toBeHidden();});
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
  await ctx.patch(lead,t=>{t._project_delegations.d2={delegation_id:'d2',thread_id:second.id,status:'active',schedule_id:'s1'};});
  await page.locator('.schedule-confirm').getByRole('button',{name:'Cancel schedule'}).click();
  await expect(page.locator('.schedule-confirm')).toContainText('Second thread'); await expect(page.locator('.schedule-confirm')).toContainText('Confirm again');
  await page.locator('.schedule-confirm').getByRole('button',{name:'Cancel schedule'}).click(); await expect(page.locator('#head .schedule-panel')).toContainText('No scheduled work yet');
});
test('schedule rows show waiting, running, stopped thread and long text without overflow',async({page})=>{
  await ctx.patch(source.id,t=>{t.title='T'.repeat(80);});
  await ctx.patch(lead,t=>{const original=t._project_schedules.s1; original.title='Long '.repeat(16); original.threads=[{thread_id:source.id,target_finish:'pr_built',target_finish_label:'Built PR',boundary_note:'Ask before pushing',stopped_at:'2026-01-01T00:00:00Z'}]; original.next_at='2020-01-01T09:00:00Z'; t._project_schedules.s2={...original,schedule_id:'s2',title:'Running item',threads:[]}; t._project_schedule_runs={r:{schedule_id:'s2',state:'running'}};});
  await page.setViewportSize({width:390,height:844}); await openThread(page); await page.locator('#head .schedule-toggle').click();
  await expect(page.locator('#head .schedule-panel')).toContainText('Waiting to run'); await expect(page.locator('#head .schedule-panel')).toContainText('Running'); await expect(page.locator('#head .schedule-panel')).toContainText('Stopped until you agree again');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('capture scheduled list and form at the mockup sizes',async({page},testInfo)=>{
  test.skip(testInfo.project.name!=='chromium' || !process.env.WC_SCHEDULE_CAPTURES,'captures requested separately');
  const dir=process.env.WC_SCHEDULE_CAPTURES;
  await ctx.patch(source.id,t=>{t.title='Fix mobile header wrapping';});
  await ctx.patch(lead,t=>{const s=t._project_schedules.s1; Object.assign(s,{title:'Check the release notes for gaps',instruction:'Check the release notes for gaps',days:null,next_at:'2099-01-05T17:00:00.000Z',time:'17:00'}); t._project_schedules.s2={...s,schedule_id:'s2',title:'Summarize project activity',instruction:'Summarize project activity and highlight anything that needs my attention.',days:[1,2,3,4,5],next_at:'2099-01-06T09:00:00.000Z',time:'09:00'}; t._project_schedules.s3={...s,schedule_id:'s3',title:'Pick up the mobile header fix',next_at:'2099-01-09T10:00:00.000Z',time:'10:00',threads:[{thread_id:source.id,target_finish:'pr_built',target_finish_label:'PR ready',boundary_note:'Ask before pushing',stopped_at:null}]};});
  await page.clock.setFixedTime(new Date('2099-01-05T12:00:00Z'));
  await page.setViewportSize({width:1280,height:800}); await openThread(page); await page.locator('#head .schedule-toggle').click(); await expect(page.locator('#head .schedule-row')).toHaveCount(3); await page.screenshot({path:dir+'/built-desktop.png'});
  await page.setViewportSize({width:390,height:844}); await page.goto(`${ctx.server.url}/app/thread?id=${source.id}`); await page.locator('.wc-asst-float').click(); await page.locator('.wc-asst-panel .schedule-toggle').click(); await expect(page.locator('.wc-asst-panel .schedule-row')).toHaveCount(3); await page.screenshot({path:dir+'/built-popup-phone.png'});
  await page.locator('.wc-asst-panel .schedule-row').nth(1).getByRole('button',{name:'Change'}).click(); await page.screenshot({path:dir+'/built-change-phone.png'});
});
