'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const palette = require('../pages/theme-palette');
const { startServer } = require('./helpers/server');
const edges = ['#000000','#696969','#6f6f6f','#777777','#8a8a8a','#8d8d8d','#8f8f8f','#ffffff','#ffff00','#ff0000','#00ff00','#5b9dd9','#d6a53b'];
test('parse colors and contrast inks', () => {
  assert.equal(palette.parseHexColor(' AbC '), '#aabbcc'); assert.equal(palette.parseHexColor('#A1B2C3'), '#a1b2c3');
  for (const bad of ['', '#abcd', 'xyz', null, 12]) assert.equal(palette.parseHexColor(bad), null);
  for (const color of edges) assert.ok(palette.contrast(color, palette.pickContrastInk(color)) >= 4.5);
});
test('palette contrast matrix', () => {
  for (const preset of palette.PRESETS) for (const mode of ['dark','light']) for (const accent of edges) {
    const v = palette.resolveTheme({ preset: preset.id, mode, accent }, false).vars;
    const check = (fg, bg, floor = 4.5) => assert.ok(palette.contrast(v[fg],v[bg]) >= floor, `${preset.id} ${mode} ${accent} ${fg} on ${bg}: ${palette.contrast(v[fg],v[bg])}`);
    for (const fg of ['--ink','--ink-2','--dim']) for (const bg of ['--bg','--panel','--panel-2']) check(fg,bg);
    check('--ink','--term-bg'); check('--bad-text','--figure'); check('--good-ink','--good');
    for (const fg of ['--ink','--dim','--good-text','--warn','--bad-text']) for (const bg of ['--bg','--panel','--panel-2','--accent-soft']) check(fg,bg);
    check('--accent-ink','--accent'); check('--accent-hover-ink','--accent-hover');
    for (const fg of ['--accent-text','--accent-hi']) for (const bg of ['--bg','--panel','--panel-2','--accent-soft','--accent-chip','--human']) check(fg,bg);
    for (const fg of ['--ink','--ink-2']) check(fg,'--human');
    for (const bg of ['--bg','--panel','--panel-2','--panel-3','--figure','--line-2','--accent-soft']) check('--accent-vis',bg,3);
  }
});
test('default dark tokens and spinner colors', () => {
  const v=palette.resolveTheme({mode:'dark',preset:'default',accent:null},false).vars;
  const expected={'--accent':'#5b9dd9','--accent-ink':'#0e1114','--accent-hover':'#a9cdf0','--accent-hover-ink':'#0e1114','--accent-vis':'#5b9dd9','--accent-soft':'#1a2230','--accent-line':'#3a5778','--accent-text':'#7fb4e6','--accent-hi':'#a9cdf0','--accent-chip':'#1f2b3a','--human':'#23303f'};
  for (const [k,value] of Object.entries(expected)) assert.equal(v[k],value);
  for (const k of ['--spinner-svg','--spinner-svg-reduced']) for (const c of [v['--ink'],v['--idle'],v['--accent-vis']]) assert.ok(v[k].includes(c.replace('#','%23')));
});
const defaultGraph = {
  '--graph-stroke':'#6b7280', '--graph-node-bg':'#21252c', '--graph-node-selected-bg':'#2b3140',
  '--graph-child-bg':'#2c3340', '--graph-child-stroke':'#5b9dd9', '--graph-child-text':'#5b9dd9', '--graph-child-disabled-bg':'#2c3340',
  '--graph-warn':'#d8b45f', '--graph-btn-hover':'#2b3542', '--graph-select-active-ink':'#14161a', '--graph-select-active-border':'#5b9dd9',
  '--graph-select-active-hover-bg':'#2b3542', '--graph-select-active-hover-ink':'#14161a', '--graph-select-active-hover-border':'#5b9dd9',
  '--graph-err-bg':'#3a1f1f', '--graph-err-ink':'#f2d4d1', '--graph-poll-bg':'#2a2a1f', '--graph-poll-line':'#8a8a4a', '--graph-poll-ink':'#e6e4c8',
  '--graph-marquee-bg':'rgba(91, 157, 217, .12)', '--graph-seq-opacity':'.85', '--graph-handle-opacity':'.9', '--graph-leader-opacity':'.8', '--graph-edge-leader-opacity':'.6',
  '--graph-detail-shadow':'rgba(0, 0, 0, .7)', '--graph-status-in-progress':'#5b9dd9', '--graph-status-done':'#4ea87b', '--graph-group-border':'#2a2f38',
};
test('graph default dark tokens and custom accents', () => {
  for (const accent of [null, '#5b9dd9']) {
    const v=palette.resolveTheme({preset:'default',mode:'dark',accent}).vars;
    for (const [key,value] of Object.entries(defaultGraph)) assert.equal(v[key],value,key);
  }
  for (const accent of ['#ffffff','#000000','#10b981']) {
    const v=palette.resolveTheme({preset:'default',mode:'dark',accent}).vars;
    const rgb=[1,3,5].map(i=>parseInt(accent.slice(i,i+2),16));
    assert.equal(v['--graph-marquee-bg'],`rgba(${rgb.join(', ')}, 0.12)`);
    assert.equal(v['--graph-select-active-border'],v['--accent-vis']);
    for (const key of ['--graph-seq-opacity','--graph-handle-opacity','--graph-leader-opacity','--graph-edge-leader-opacity']) assert.equal(v[key],'1');
  }
});
test('graph token and contrast matrix', () => {
  for (const preset of palette.PRESETS) for (const mode of ['dark','light']) for (const accent of [...edges, '#f8ffff']) {
    const v=palette.resolveTheme({preset:preset.id,mode,accent}).vars;
    const literal=preset.id==='default' && mode==='dark' && accent==='#5b9dd9';
    for (const key of Object.keys(defaultGraph)) assert.ok(Object.hasOwn(v,key),`${preset.id} ${mode} ${accent} missing ${key}`);
    const check=(fg,bg,floor=4.5)=>assert.ok(palette.contrast(v[fg],v[bg])>=floor,`${preset.id} ${mode} ${accent} ${fg} on ${bg}: ${palette.contrast(v[fg],v[bg])}`);
    for (const fg of ['--ink','--dim','--graph-warn','--graph-status-in-progress','--graph-status-done','--bad-text']) {
      check(fg,'--graph-node-bg');
      if (!literal || !['--dim','--graph-status-in-progress','--graph-status-done'].includes(fg)) check(fg,'--graph-node-selected-bg');
    }
    assert.notEqual(v['--graph-node-selected-bg'],v['--graph-node-bg']);
    if (!literal) check('--graph-node-selected-bg','--graph-node-bg',1.05);
    if (!literal) { check('--dim','--graph-child-disabled-bg'); check('--graph-child-text','--graph-child-bg'); }
    for (const bg of ['--bg','--graph-node-bg','--graph-child-bg']) check('--graph-child-stroke',bg,3);
    for (const bg of ['--bg','--graph-node-bg','--graph-node-selected-bg','--panel']) check('--accent-vis',bg,3);
    check('--ink','--graph-btn-hover'); check('--graph-select-active-ink','--accent'); check('--graph-select-active-border','--panel',3);
    if (!literal) { check('--graph-select-active-hover-ink','--graph-select-active-hover-bg'); check('--graph-select-active-hover-border','--panel',3); }
    check('--graph-err-ink','--graph-err-bg'); check('--graph-poll-ink','--graph-poll-bg');
    for (const fg of ['--graph-stroke','--good','--bad']) for (const bg of ['--bg','--graph-node-bg']) check(fg,bg,3);
  }
});
test('theme API saves, conflicts, validates and preserves settings', async () => {
  const ctx=await startServer(), file=path.join(ctx.stateDir,'settings.json');
  async function call(method='GET', body) { const url=new URL(`${ctx.url}/api/settings/theme`); if(method==='GET') url.searchParams.set('token',ctx.token); return fetch(url,{method,headers:{'x-graph-token':ctx.token,origin:new URL(ctx.url).origin,'content-type':'application/json'},body}); }
  try {
    let r=await call(), initial=await r.json(); assert.deepEqual(initial,{mode:'dark',preset:'default',accent:null,revision:0}); assert.equal(r.headers.get('cache-control'),'no-store');
    await fs.writeFile(file,JSON.stringify({theme:{bad:true}})); r=await call(); assert.deepEqual(await r.json(),initial);
    r=await call('PUT',JSON.stringify({mode:'light',preset:'forest',accent:'#ABCDEF',revision:0})); assert.equal(r.status,200); const saved=await r.json(); assert.deepEqual(saved,{mode:'light',preset:'forest',accent:'#abcdef',revision:1});
    const before=await fs.readFile(file,'utf8'); r=await call('PUT',JSON.stringify(saved)); assert.deepEqual(await r.json(),saved); assert.equal(await fs.readFile(file,'utf8'),before);
    r=await call('PUT',JSON.stringify({...saved,revision:0})); assert.equal(r.status,409); assert.deepEqual(await r.json(),{error:'Theme changed elsewhere',...saved});
    for (const bad of [{...saved,mode:'blue'},{...saved,accent:'#fff'},{...saved,revision:-1},[]]) { r=await call('PUT',JSON.stringify(bad)); assert.equal(r.status,400); assert.ok((await r.json()).error); }
    r=await call('PUT',' '.repeat(4097)); assert.equal(r.status,413); assert.deepEqual(await r.json(),{error:'Request body too large'});
    const settings=require('../app/settings'); let stored=JSON.parse(before); await settings.update({state:{updateSettings: async change => { stored=await change(stored); }}}, value => { value.user_name='Test'; }); assert.deepEqual(stored.theme,saved); assert.equal(stored.user_name,'Test');
    await fs.writeFile(file,'{broken'); for (const method of ['GET','PUT']) { r=await call(method,method==='PUT'?JSON.stringify(saved):undefined); assert.equal(r.status,500); assert.deepEqual(await r.json(),{error:'Could not read settings.json'}); assert.equal(await fs.readFile(file,'utf8'),'{broken'); }
  } finally { await ctx.stop(); }
});
