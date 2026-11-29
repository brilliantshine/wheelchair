'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const palette = require('../pages/theme-palette');
const theme = require('../app/theme');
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
    let r=await call(), initial=await r.json(); assert.deepEqual(initial,{mode:'dark',preset:'default',accent:null,custom:[],revision:0}); assert.equal(r.headers.get('cache-control'),'no-store');
    await fs.writeFile(file,JSON.stringify({theme:{bad:true}})); r=await call(); assert.deepEqual(await r.json(),initial);
    r=await call('PUT',JSON.stringify({mode:'light',preset:'forest',accent:'#ABCDEF',revision:0})); assert.equal(r.status,200); const saved=await r.json(); assert.deepEqual(saved,{mode:'light',preset:'forest',accent:'#abcdef',custom:[],revision:1});
    const before=await fs.readFile(file,'utf8'); r=await call('PUT',JSON.stringify(saved)); assert.deepEqual(await r.json(),saved); assert.equal(await fs.readFile(file,'utf8'),before);
    r=await call('PUT',JSON.stringify({...saved,revision:0})); assert.equal(r.status,409); assert.deepEqual(await r.json(),{error:'Theme changed elsewhere',...saved});
    for (const bad of [{...saved,mode:'blue'},{...saved,accent:'#fff'},{...saved,revision:-1},[]]) { r=await call('PUT',JSON.stringify(bad)); assert.equal(r.status,400); assert.ok((await r.json()).error); }
    r=await call('PUT',' '.repeat(32769)); assert.equal(r.status,413); assert.deepEqual(await r.json(),{error:'Request body too large'});
    const settings=require('../app/settings'); let stored=JSON.parse(before); await settings.update({state:{updateSettings: async change => { stored=await change(stored); }}}, value => { value.user_name='Test'; }); assert.deepEqual(stored.theme,saved); assert.equal(stored.user_name,'Test');
    await fs.writeFile(file,'{broken'); for (const method of ['GET','PUT']) { r=await call(method,method==='PUT'?JSON.stringify(saved):undefined); assert.equal(r.status,500); assert.deepEqual(await r.json(),{error:'Could not read settings.json'}); assert.equal(await fs.readFile(file,'utf8'),'{broken'); }
  } finally { await ctx.stop(); }
});


const darkCore = {bg:'#14161a',panel:'#1c1f25',ink:'#e6e8ec',line:'#2a2f38',accent:'#5b9dd9'};
const lightCore = {bg:'#f6f7f9',panel:'#ffffff',ink:'#161b22',line:'#d8dee6',accent:'#5b9dd9'};
const customTheme = (id = 'custom-test') => ({id,name:'Example',dark:{...darkCore},light:{...lightCore}});
const metadata = overrides => ({mode:'dark',preset:'default',accent:null,custom:[],revision:0,...overrides});

test('normalizeTheme validates and clones custom metadata', () => {
  const legacy = {mode:'light',preset:'forest',accent:'#abcdef',revision:7};
  assert.deepEqual(theme.normalizeTheme(legacy), {...legacy,custom:[]});
  const entry = customTheme();
  const input = metadata({mode:'system',preset:'custom-missing',accent:'#abcdef',custom:[entry],revision:9});
  const normalized = theme.normalizeTheme(input);
  assert.deepEqual(normalized, {...input,preset:'default'});
  normalized.custom[0].dark.bg = '#000000'; normalized.custom.push(customTheme('custom-other'));
  assert.equal(entry.dark.bg, darkCore.bg); assert.equal(input.custom.length, 1);
  const invalid = [null, {}, Array.from({length:25}, (_,i) => customTheme(`custom-${i}`)),
    [entry,entry], [{...entry,extra:true}], [{...entry,dark:{...entry.dark,extra:'#000000'}}],
    ...['', '  ', ' untrimmed', 'x'.repeat(41), 'bad\u0000name', 'bad\u007fname'].map(name => [{...entry,name}]),
    [{...entry,dark:{...entry.dark,bg:'#ABCDEF'}}], [{...entry,light:{...entry.light,line:'#fff'}}]];
  for (const custom of invalid) {
    const result = theme.normalizeTheme(metadata({custom}));
    assert.deepEqual(result, theme.DEFAULT);
    assert.notEqual(result, theme.DEFAULT); assert.notEqual(result.custom, theme.DEFAULT.custom);
    result.custom.push(entry); assert.deepEqual(theme.DEFAULT.custom, []);
  }
});

test('derived surfaces match reference colors and contrast floors', () => {
  const reference = {
    dark:{'--panel-2':'#24272d','--panel-3':'#181b20','--band':'#171a1e','--line-2':'#393e46','--ink-2':'#c4c6ca','--dim':'#8e9094','--figure':'#111216','--code-bg':'#24272d','--idle':'#75777b'},
    light:{'--panel-2':'#eceef2','--panel-3':'#f0f2f5','--band':'#edeff3','--line-2':'#c5cbd2','--ink-2':'#474b51','--dim':'#676a6f','--figure':'#e7ebf0','--code-bg':'#eceef2','--idle':'#797c81'}
  };
  for (const [mode, core] of [['dark',darkCore],['light',lightCore]]) {
    const actual = palette.deriveSurfaces(core,mode);
    assert.deepEqual(actual, {'--bg':core.bg,'--panel':core.panel,'--line':core.line,'--ink':core.ink,...reference[mode]});
  }
  const fixtures = [];
  for (const preset of palette.PRESETS) for (const mode of ['dark','light']) fixtures.push([preset.id,mode,palette.extractCoreColors(preset.id,[],mode)]);
  fixtures.push(['white','dark',{bg:'#ffffff',panel:'#ffffff',ink:'#767676',line:'#cccccc',accent:'#7aa8d9'}],
    ['reverse','dark',{bg:'#b0b0b0',panel:'#b0b0b0',ink:'#454545',line:'#cccccc'}]);
  for (const [name,mode,core] of fixtures) {
    const v = palette.deriveSurfaces(core,mode);
    for (const [fg,floor] of [['--ink-2',4.5],['--dim',4.5],['--idle',3]]) for (const bg of ['--bg','--panel','--panel-2'])
      assert.ok(palette.contrast(v[fg],v[bg]) >= floor, `${name} ${mode} ${fg} on ${bg}`);
  }
});

test('custom palettes resolve with accessible accent and graph colors', () => {
  const entry=customTheme(); entry.dark={bg:'#ffffff',panel:'#ffffff',ink:'#767676',line:'#cccccc',accent:'#7aa8d9'};
  const resolved=palette.resolveTheme(metadata({preset:entry.id,custom:[entry]}));
  const v=resolved.vars;
  assert.equal(resolved.preset, entry.id); assert.equal(Object.keys(v).length,68);
  for (const bg of ['--bg','--panel','--accent-chip']) assert.ok(palette.contrast(v['--accent-text'],v[bg]) >= 4.5, bg);
  for (const bg of ['--bg','--panel']) assert.ok(palette.contrast(v['--graph-child-stroke'],v[bg]) >= 3, bg);
  assert.notEqual(v['--graph-child-stroke'],v['--ink']); assert.equal(v['--bad-text'],'#a32626');
  for (const preset of palette.PRESETS) for (const mode of ['dark','light']) {
    const base=metadata({preset:preset.id,mode});
    assert.deepEqual(palette.resolveTheme({...base,custom:[entry]}),palette.resolveTheme(base));
  }
  assert.deepEqual(palette.resolveTheme(metadata({preset:'custom-missing',custom:[entry]})),palette.resolveTheme(metadata()));
});

test('custom mid-tone status text meets contrast floor', () => {
  const entry=customTheme(); entry.dark={bg:'#b0b0b0',panel:'#b0b0b0',ink:'#454545',line:'#cccccc',accent:'#7aa8d9'};
  const v=palette.resolveTheme(metadata({preset:entry.id,custom:[entry]})).vars;
  for (const key of ['--good-text','--warn','--bad-text']) for (const bg of ['--bg','--panel','--panel-2'])
    assert.ok(palette.contrast(v[key],v[bg]) >= 4.5, `${key} on ${bg}: ${palette.contrast(v[key],v[bg])}`);
});

test('core extraction returns independent values and contrast warnings use both surfaces', () => {
  const entry=customTheme();
  for (const mode of ['dark','light']) {
    for (const preset of palette.PRESETS) {
      const expected={bg:preset[mode]['--bg'],panel:preset[mode]['--panel'],ink:preset[mode]['--ink'],line:preset[mode]['--line'],accent:preset.defaultAccent};
      const core=palette.extractCoreColors(preset.id,[entry],mode); assert.deepEqual(core,expected);
      core.bg='#000001'; assert.deepEqual(palette.extractCoreColors(preset.id,[entry],mode),expected);
    }
    assert.deepEqual(palette.extractCoreColors('missing',[],mode),palette.extractCoreColors('default',[],mode));
    const core=palette.extractCoreColors(entry.id,[entry],mode); assert.deepEqual(core,entry[mode]);
    core.bg='#000001'; assert.notEqual(core.bg,entry[mode].bg);
  }
  const result=palette.evaluateCustomContrast(darkCore);
  assert.equal(result.bgInk,palette.contrast(darkCore.bg,darkCore.ink));
  assert.equal(result.panelInk,palette.contrast(darkCore.panel,darkCore.ink));
  assert.equal(result.lineBg,Math.min(palette.contrast(darkCore.line,darkCore.bg),palette.contrast(darkCore.line,darkCore.panel)));
  assert.ok(result.lineBg < 1.3); assert.deepEqual(result.warnings,{bg:false,panel:false,ink:false,line:true});
  const warning=palette.evaluateCustomContrast({bg:'#ffffff',panel:'#000000',ink:'#ffffff',line:'#777777'});
  assert.deepEqual(warning.warnings,{bg:true,panel:false,ink:true,line:false});
});

test('theme API validates custom themes, legacy saves and body boundaries', async () => {
  const ctx=await startServer();
  async function put(value) {
    const body=typeof value==='string'?value:JSON.stringify(value);
    return fetch(`${ctx.url}/api/settings/theme`,{method:'PUT',headers:{'x-graph-token':ctx.token,origin:new URL(ctx.url).origin,'content-type':'application/json'},body});
  }
  try {
    const entry=customTheme(); entry.name='  Ocean  '; entry.dark.bg='#ABCDEF'; entry.light.accent='#ABCDEF';
    let r=await put(metadata({preset:entry.id,custom:[entry]})); assert.equal(r.status,200);
    let saved=await r.json(); assert.equal(saved.revision,1); assert.equal(saved.preset,entry.id);
    assert.equal(saved.custom[0].name,'Ocean'); assert.equal(saved.custom[0].dark.bg,'#abcdef'); assert.equal(saved.custom[0].light.accent,'#abcdef');
    const file=path.join(ctx.stateDir,'settings.json'), before=await fs.readFile(file,'utf8');
    r=await put(JSON.parse(JSON.stringify(saved))); assert.equal(r.status,200); assert.deepEqual(await r.json(),saved); assert.equal(await fs.readFile(file,'utf8'),before);
    r=await put({...saved,revision:0}); assert.equal(r.status,409); assert.deepEqual(await r.json(),{error:'Theme changed elsewhere',...saved});
    r=await put({mode:'light',preset:entry.id,accent:null,revision:saved.revision}); assert.equal(r.status,200); saved=await r.json();
    assert.equal(saved.mode,'light'); assert.equal(saved.revision,2); assert.equal(saved.custom[0].name,'Ocean');
    r=await put({mode:'dark',preset:'custom-missing',accent:null,revision:saved.revision}); assert.equal(r.status,400);
    const invalid = [Array.from({length:25},(_,i)=>customTheme(`custom-${i}`)),[entry,entry],
      ...['','   ','x'.repeat(41),'bad\u0000name','bad\u007fname'].map(name=>[{...entry,name}])];
    for (const custom of invalid) { r=await put({...saved,preset:'default',custom}); assert.equal(r.status,400,JSON.stringify(custom)); }
    const many=Array.from({length:24},(_,i)=>({...customTheme(`custom-${i}`),name:'x'.repeat(40)}));
    const body=JSON.stringify({...saved,preset:'default',custom:many});
    assert.ok(Buffer.byteLength(body)<32768);
    r=await put(body+' '.repeat(32768-Buffer.byteLength(body))); assert.equal(r.status,200); saved=await r.json(); assert.equal(saved.custom.length,24);
    r=await put(' '.repeat(32769)); assert.equal(r.status,413); assert.deepEqual(await r.json(),{error:'Request body too large'});
  } finally { await ctx.stop(); }
});

test('theme API reports a conflict when a stale preset was deleted', async () => {
  const ctx=await startServer();
  async function put(value) {
    return fetch(`${ctx.url}/api/settings/theme`,{method:'PUT',headers:{'x-graph-token':ctx.token,origin:new URL(ctx.url).origin,'content-type':'application/json'},body:JSON.stringify(value)});
  }
  try {
    const entry=customTheme();
    let r=await put(metadata({preset:entry.id,custom:[entry]})); assert.equal(r.status,200);
    const saved=await r.json(); assert.equal(saved.revision,1);
    r=await put({...saved,preset:'default',custom:[]}); assert.equal(r.status,200);
    const current=await r.json(); assert.deepEqual(current,metadata({revision:2}));
    r=await put({mode:saved.mode,preset:entry.id,accent:saved.accent,revision:saved.revision});
    assert.equal(r.status,409); assert.deepEqual(await r.json(),{error:'Theme changed elsewhere',...current});
  } finally { await ctx.stop(); }
});
