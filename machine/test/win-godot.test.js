'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { makeTempSync } = require('../../test-support/run-dir');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const godot = require('../lib/win-godot');
const engines = require('../lib/win-engines');
const tmp = makeTempSync('godot-test-');
const repository = path.join(tmp, 'repository');
fs.mkdirSync(repository); execFileSync('git', ['init', '-q', repository]);
test.after(() => fs.rmSync(tmp, {recursive:true, force:true}));
function repo() { for (const entry of fs.readdirSync(repository)) if (entry !== '.git') fs.rmSync(path.join(repository, entry), {recursive:true, force:true}); execFileSync('git', ['reset', '-q'], {cwd:repository}); return repository; }
function put(root, file, text='') { fs.mkdirSync(path.dirname(path.join(root,file)), {recursive:true}); fs.writeFileSync(path.join(root,file),text); }
const projectText = 'config/features=PackedStringArray("4.8", "C#")\n';
test('project search, version, ignore and add-on', () => {
 const p=repo('projects'); assert.equal(godot.findProject(p),null);
 put(p,'addons/example/project.godot',projectText); put(p,'game/project.godot',projectText);
 assert.equal(godot.findProject(p),path.join(p,'game')); assert.deepEqual(godot.readVersion(path.join(p,'game')), {version:'4.8',dotnet:true});
 assert.throws(() => godot.checkProject(p), /Add .godot/); put(p,'.gitignore','.godot/\n'); assert.match(godot.checkProject(p).note,/add-on/);
 put(p,'second/project.godot',projectText); assert.throws(() => godot.findProject(p),/Several Godot projects found/);
 put(p,'project.godot','config/features=PackedStringArray("4.6")'); assert.equal(godot.findProject(p),p); assert.throws(() => godot.readVersion(p),/4.7 or newer/);
 put(p,'project.godot',''); assert.throws(() => godot.readVersion(p),/Open and save/);
});
test('editor classification and boundaries', async () => {
 const root='C:\\copy'; const exe='C:\\Godot.exe';
 assert.equal(godot.interactiveEditor(exe,['-e','--path','game'],root),'C:\\copy\\game');
 assert.equal(godot.interactiveEditor(exe,['game/project.godot'],root),'C:\\copy\\game');
 assert.equal(godot.interactiveEditor(exe,['--path','game','--','-e'],root),null);
 assert.equal(godot.interactiveEditor(exe,['-e','--path','game','--headless'],root),null);
 const lines=['"C:\\Godot.exe" --editor --path "C:\\copy\\game"','C:\\Godot.exe --path C:/copy/game -e res://main.tscn','C:\\Godot.exe --path C:/copy/game --editor-pid 1','C:\\Godot.exe --path C:/copy2 -e','C:\\Godot.exe --project-manager','C:\\Godot.exe -e --path relative','C:\\Godot_console.exe -e --path C:/copy'];
 const rows=lines.map((commandLine,i)=>({name:path.win32.basename(commandLine.split(' ')[0].replaceAll('"','')),pid:i+1,parent:0,created:'1',commandLine,handle:'1',title:i?'': '(*) main.tscn - Game - Godot Engine'}));
 const found=await godot.discover({ps:async()=>({code:0,stdout:JSON.stringify(rows)})},root);
 assert.equal(found.editors.length,2); assert.equal(found.games.length,1); assert.equal(found.ambiguous,true);
 const one=await godot.discover({ps:async()=>({code:0,stdout:JSON.stringify(rows.slice(0,1))})},root); assert.equal(one.editor.state,'open'); assert.equal(one.editor.unsaved,true);
});

test('interactive redirect resolves a pathless editor to the copy root', () => {
 assert.equal(godot.interactiveEditor('Godot.exe',['-e'],'C:\\copy'),'C:\\copy');
 assert.equal(godot.interactiveEditor('Custom.exe',['--editor'],'C:\\copy',['custom.exe']),'C:\\copy');
 assert.equal(godot.interactiveEditor('Godot.exe',['-e','--headless'],'C:\\copy'),null);
});
test('candidate choice and saved location are freshly checked', async () => {
 const p=repo('location'), state=path.join(tmp,'state'); put(p,'project.godot',projectText);
 let rows=[{path:'C:\\Godot.exe',productName:'Godot Engine',productVersion:'4.8.stable.official',fileVersion:'4.8',build:1},{path:'C:\\Godot_mono.exe',productName:'Godot Engine',productVersion:'4.8.stable.mono.official',fileVersion:'4.8',build:0}];
 const env={ps:async()=>({code:0,stdout:JSON.stringify(rows)}),toWindows:x=>x};
 assert.equal(await godot.resolveEditor(env,state,{version:'4.8',dotnet:true}),'C:\\Godot_mono.exe');
 await godot.location({winEnv:env,stateDir:state,project:p,action:'save',location:'C:\\Godot.exe'});
 assert.equal(fs.statSync(path.join(state,'godot.json')).mode & 0o777,0o600);
 assert.equal(await godot.resolveEditor(env,state,{version:'4.8',dotnet:true}),'C:\\Godot_mono.exe');
 rows[0].productVersion='4.9.stable.official'; assert.equal(await godot.resolveEditor(env,state,{version:'4.8',dotnet:true}),'C:\\Godot_mono.exe');
 rows=[]; await assert.rejects(godot.resolveEditor(env,state,{version:'4.8'}),/saved Godot was not found/);
 await godot.location({winEnv:env,stateDir:state,project:p,action:'clear'}); assert.equal(godot.readSaved(state),null);
});
test('engine selection and gate rules', () => {
 const p=repo('engines'); assert.equal(engines.toolEngine(['godot-ai','attach']),'godot'); assert.equal(engines.toolEngine(['mcp-for-unity']),'unity');
 put(p,'project.godot',projectText); assert.equal(engines.engineFor(p,{}),null); assert.equal(engines.engineFor(p,{editor_tools:['godot']}),'godot');
 assert.deepEqual(engines.gateEngines({key:'a',worktree:p,state:{godot_tool:true},apps:[{copyKey:'a',running:true,kind:'editor'}]}),['unity','godot']);
 put(p,'ProjectSettings/ProjectVersion.txt',''); assert.equal(engines.engineFor(p,{}),'unity'); assert.deepEqual(engines.gateEngines({key:'a',worktree:p,state:{},apps:[]},{marker:true}),['unity']);
});
test('scan rejects malformed identities and classifies batches and custom editor names', async () => {
 const row = (pid, commandLine) => ({name:path.win32.basename(commandLine.split(' ')[0]),pid,parent:1,created:'12',commandLine,handle:'0',title:''});
 const rows=[row(1,'C:\\Godot.exe -e --path C:/copy --import'),row(2,'C:\\Godot.exe --path C:/copy ++ --editor'),row(3,'C:\\Renamed.exe "C:\\copy\\project.godot"'),row(4,'C:\\NotGodot.exe --flag')];
 const scan=await godot.discover({ps:async()=>({code:0,stdout:JSON.stringify(rows)})},'C:\\copy',['Renamed.exe']);
 assert.equal(scan.batch.length,1); assert.equal(scan.games.length,1); assert.equal(scan.editor.state,'starting');
 await assert.rejects(godot.discover({ps:async()=>({code:0,stdout:'[{"pid":1}]'})},'C:\\copy'),/unreadable process identity/);
});
test('search prefers standard, stable, then patch and preserves search order', async () => {
 const row=(path, productVersion, build=0)=>({path,productName:'Godot Engine',productVersion,fileVersion:'4.8',build});
 const rows=[row('C:\\Godot_mono.exe','4.8.stable.mono',9),row('C:\\Godot_beta.exe','4.8.beta',8),row('C:\\Godot_old.exe','4.8.stable',1),row('C:\\Godot_new.exe','4.8.stable',3),row('C:\\Godot_same.exe','4.8.stable',3),row('C:\\Godot_console.exe','4.8.stable',10),row('C:\\Godot_bad.exe','')];
 const candidates=await godot.findCandidates({ps:async()=>({code:0,stdout:JSON.stringify(rows)})});
 assert.equal(godot.choose(candidates,{version:'4.8'}).path,'C:\\Godot_new.exe');
 assert.equal(godot.choose(candidates,{version:'4.8',dotnet:true}).path,'C:\\Godot_mono.exe');
 assert.equal(godot.choose(candidates,{version:'4.9'}),null);
 await assert.rejects(godot.findCandidates({ps:async()=>({code:0,stdout:'[{}]'})}),/invalid output/);
});

test('saved location decisions and API responses agree', async () => {
 const p=repo(), state=path.join(tmp,'locations'); fs.rmSync(state,{recursive:true,force:true}); put(p,'project.godot','config/features=PackedStringArray("4.8")');
 const row=(version, mono=false)=>({path:'C:\\Godot.exe',productName:'Godot Engine',productVersion:`${version}.stable${mono?'.mono':''}`,fileVersion:version,build:0});
 let rows=[row('4.9')]; const env={ps:async()=>({code:0,stdout:JSON.stringify(rows)}),toWindows:x=>x};
 const args={winEnv:env,stateDir:state,project:p};
 assert.equal((await godot.location({...args,action:'read'})).message,'Godot 4.8 was not found on this PC. Install it, or set its location under Projects → Settings → Tools.');
 let body=await godot.location({...args,action:'save',location:'C:\\Godot.exe'});
 assert.equal(body.message,'The saved Godot is 4.9, but this project uses 4.8, and 4.8 was not found.');
 await assert.rejects(godot.resolveEditor(env,state,{version:'4.8'}),{message:body.message});
 rows=[row('4.8')]; put(p,'project.godot',projectText); body=await godot.location({...args,action:'read'});
 assert.equal(body.message,'The saved Godot has no .NET support, which this C# project needs, and no .NET build was found.');
 rows=[row('4.9')]; body=await godot.location({...args,action:'read'}); assert.equal(body.message,'The saved Godot is 4.9, but this project uses 4.8, and 4.8 was not found.');
 rows=[]; body=await godot.location({...args,action:'read'}); assert.equal(body.message,'The saved Godot was not found: C:\\Godot.exe.');
 body=await godot.location({...args,action:'clear'}); assert.equal(body.saved,null); assert.equal(body.found,null);
 fs.rmSync(path.join(p,'project.godot')); rows=[row('4.8')]; body=await godot.location({...args,action:'save',location:'C:\\Godot.exe'}); assert.equal(body.project_version,null); assert.equal(body.message,'No Godot project was found.');
 body=await godot.location({...args,action:'clear'}); assert.equal(body.message,'No Godot project was found.');
 for (const [action,location,message] of [['bad',null,'Invalid Godot location action.'],['save','','Enter a Godot executable path.'],['save','C:\\foo','The Godot location must be an .exe file.'],['save','C:\\Godot_console.exe','Choose the Godot editor, not the console executable.'],['save','C:\\missing.exe','The Godot executable is missing or unreadable: C:\\missing.exe.']]) await assert.rejects(godot.location({...args,action,location}),{status:400,message});
 rows=[row('4.6')]; await assert.rejects(godot.location({...args,action:'save',location:'C:\\Godot.exe'}),{status:400,message:'Godot AI needs Godot 4.7 or newer.'});
});
test('metadata, process names, console redirect, and engine adapters', async () => {
 const p=repo(), state=path.join(tmp,'adapters'); fs.rmSync(state,{recursive:true,force:true}); put(p,'project.godot','config/features=PackedStringArray("4.8")'); put(p,'.gitignore','.godot/\n');
 const rows=[{path:'C:\\Godot_v4.8_mono.exe',productName:'Godot Engine',productVersion:'4.9.stable',fileVersion:'4.9',build:0},{path:'C:\\Godot_game.exe',productName:'My game',productVersion:'4.8',fileVersion:'4.8',build:0},{path:'C:\\Godot_v4.8.exe',productName:'',productVersion:'',fileVersion:'',build:0}];
 let script; const env={ps:async text=>{script=text; return {code:0,stdout:JSON.stringify(rows)}},toLinux:()=>path.join(p,'unity.exe')};
 const candidates=await godot.findCandidates(env,['C:\\private.exe']); assert.deepEqual(candidates.map(x=>[x.version,x.dotnet]),[['4.9',false],['4.8',false]]); assert.match(script,/^# wc:godotfind /); assert.ok(!script.includes('C:\\private.exe'));
 assert.equal(godot.interactiveEditor('Godot_console.exe',['-e','--path','.'],'C:\\copy'),'C:\\copy');
 const scanrow={name:'Renamed.exe',pid:1,parent:0,created:'1',commandLine:'C:\\other.exe -e --path C:\\copy',handle:'0',title:''};
 const scan=await godot.discover({ps:async()=>({code:0,stdout:JSON.stringify([scanrow])})},'C:\\copy',['Renamed.exe']); assert.equal(scan.editors.length,1);
 assert.throws(()=>engines.gateEngines({}),/Copy key is required/); assert.equal(engines.engineOf({}),'unity');
 const ctx={winEnv:env,worktree:p,copy:{windows:'C:\\copy',linux:p},stateDir:state};
 const g=await engines.engines.godot.prepareOpen(ctx); assert.equal(g.projectPath,'C:\\copy'); assert.deepEqual(g.argv,['--editor','--path','C:\\copy']); assert.deepEqual(g.env,[['GODOT_AI_DISABLE_TELEMETRY','true']]);
 put(p,'ProjectSettings/ProjectVersion.txt','m_EditorVersion: 2022.3.1f1'); put(p,'unity.exe'); const u=await engines.engines.unity.prepareOpen(ctx); assert.equal(u.projectPath,g.projectPath); assert.deepEqual(u.argv,['-projectPath','C:\\copy']);
 for (const engine of Object.values(engines.engines)) for (const name of ['discover','prepareOpen','identityAlive','requestQuit']) assert.equal(typeof engine[name],'function');
});
test('deleted tracked projects and git check-ignore failures', () => {
 const p=repo(); put(p,'old/project.godot',projectText); execFileSync('git',['add','old/project.godot'],{cwd:p}); fs.rmSync(path.join(p,'old'),{recursive:true}); assert.equal(godot.findProject(p),null);
 put(p,'project.godot',projectText); fs.rmSync(path.join(p,'.git'),{recursive:true}); assert.throws(()=>godot.checkProject(p),/git check-ignore failed:/); fs.mkdirSync(path.join(p,'.git')); fs.rmSync(path.join(p,'.git'),{recursive:true}); execFileSync('git',['init','-q',p]);
});
for (const scenario of [
 {name:'saved wrong version', project:'config/features=PackedStringArray("4.8")', saved:'4.9', current:'4.9', message:'The saved Godot is 4.9, but this project uses 4.8, and 4.8 was not found.'},
 {name:'saved standard build for C#', project:projectText, saved:'4.8', current:'4.8', message:'The saved Godot has no .NET support, which this C# project needs, and no .NET build was found.'},
 {name:'saved executable upgraded in place', project:'config/features=PackedStringArray("4.8")', saved:'4.8', current:'4.9', message:'The saved Godot is 4.9, but this project uses 4.8, and 4.8 was not found.'},
 {name:'saved executable missing', project:'config/features=PackedStringArray("4.8")', saved:'4.8', current:null, message:'The saved Godot was not found: C:\\Godot.exe.'},
]) test(scenario.name, async () => {
 const p=repo(), state=path.join(tmp,'scenario-state'); fs.rmSync(state,{recursive:true,force:true}); fs.mkdirSync(state); put(p,'project.godot',scenario.project);
 fs.writeFileSync(path.join(state,'godot.json'),JSON.stringify({path:'C:\\Godot.exe',version:scenario.saved,dotnet:false}));
 const rows=scenario.current ? [{path:'C:\\Godot.exe',productName:'Godot Engine',productVersion:scenario.current+'.stable',fileVersion:scenario.current,build:0}] : [];
 const env={ps:async()=>({code:0,stdout:JSON.stringify(rows)})};
 const result=await godot.location({winEnv:env,stateDir:state,project:p,action:'read'}); assert.equal(result.found,null); assert.equal(result.message,scenario.message);
 await assert.rejects(godot.resolveEditor(env,state,godot.readVersion(p)),{message:scenario.message});
});
test('location bodies, saved preference, corrupt state and internal failures', async () => {
 const p=repo(), state=path.join(tmp,'complete'); fs.rmSync(state,{recursive:true,force:true}); put(p,'project.godot','config/features=PackedStringArray("4.8")');
 const row=(name,build=0)=>({path:`C:\\${name}.exe`,productName:'Godot Engine',productVersion:'4.8.stable',fileVersion:'4.8',build});
 const rows=[row('Godot_best',9),row('Godot_saved',0)]; let scripts=[];
 const env={ps:async s=>{scripts.push(s); return {code:0,stdout:JSON.stringify(rows)}},toWindows:x=>x==='/mnt/c/Godot_saved.exe'?'C:\\Godot_saved.exe':x};
 const args={winEnv:env,stateDir:state,project:p};
 assert.deepEqual(await godot.location({...args,action:'read'}),{supported:true,project_version:'4.8',saved:null,found:{path:'C:\\Godot_best.exe',version:'4.8'}});
 assert.deepEqual(await godot.location({...args,action:'save',location:'  "/mnt/c/Godot_saved.exe"  '}),{supported:true,project_version:'4.8',saved:{path:'C:\\Godot_saved.exe',version:'4.8'},found:{path:'C:\\Godot_saved.exe',version:'4.8'}});
 assert.equal(await godot.resolveEditor(env,state,{version:'4.8'}),'C:\\Godot_saved.exe');
 assert.deepEqual(await godot.location({...args,action:'clear'}),{supported:true,project_version:'4.8',saved:null,found:{path:'C:\\Godot_best.exe',version:'4.8'}});
 assert.deepEqual(await godot.location({...args,action:'read',supported:false}),{supported:false,project_version:null,saved:null,found:null});
 fs.writeFileSync(path.join(state,'godot.json'),'{');
 assert.equal((await godot.location({...args,action:'read'})).saved,null);
 await assert.rejects(godot.resolveEditor(env,state,{version:'4.8'}),/saved Godot location could not be read/);
 await godot.location({...args,action:'save',location:'C:\\Godot_saved.exe'});
 fs.writeFileSync(path.join(state,'godot.json'),'{'); assert.equal((await godot.location({...args,action:'clear'})).saved,null);
 await assert.rejects(godot.location({...args,winEnv:{ps:async()=>({code:1,stderr:'secret internal error'})},action:'read'}), e=>e.message==='secret internal error' && e.status===undefined);
 assert.match(scripts[0],/Get-Item -LiteralPath \$p -Force/); assert.match(scripts[0],/LinkType -eq 'SymbolicLink'/); assert.doesNotMatch(scripts[0],/Get-ChildItem -LiteralPath \$p -Force/);
});
test('process names and engine discover adapters', async () => {
 const state=path.join(tmp,'names'); fs.mkdirSync(state,{recursive:true}); fs.writeFileSync(path.join(state,'godot.json'),JSON.stringify({path:'C:\\Custom.exe',version:'4.8',dotnet:false}));
 const row=name=>({name,pid:2,parent:0,created:'1',commandLine:'C:\\other.exe -e --path C:\\copy',handle:'0',title:''});
 const env={ps:async()=>({code:0,stdout:JSON.stringify([row('Godot.exe')])})};
 assert.equal((await godot.discover(env,'C:\\copy')).editors.length,1);
 const custom={ps:async()=>({code:0,stdout:JSON.stringify([row('CUSTOM.exe')])})};
 assert.equal((await godot.discover(custom,'C:\\copy',[],state)).editors.length,1);
 assert.equal(godot.interactiveEditor('custom.exe',['-e','--path','.'],'C:\\copy',['CUSTOM']),'C:\\copy');
 for (const [name,winEnv] of [['godot',custom],['unity',{ps:async()=>({code:0,stdout:'[]'})}]]) {
  const result=await engines.engines[name].discover({winEnv,copy:{windows:'C:\\copy'},stateDir:state,names:[]});
  assert.deepEqual(result.games,[]); assert.equal(result.editors.length,name==='godot'?1:0);
 }
 const candidates=await godot.findCandidates({ps:async()=>({code:0,stdout:JSON.stringify([{path:'C:\\Godot.exe',productName:'Godot Engine (Console)',productVersion:'4.8',fileVersion:'4.8',build:0}])})}); assert.deepEqual(candidates,[]);
});
test('gates require all inputs and honor only live records for this copy', () => {
 const base={key:'a',state:{},apps:[],worktree:'/no/such/folder'};
 for (const field of ['key','state','apps','worktree']) { const copy={...base}; delete copy[field]; assert.throws(()=>engines.gateEngines(copy)); }
 const record={engine:'godot',kind:'editor',running:true,copyKey:'a'};
 assert.deepEqual(engines.gateEngines({...base,apps:[{...record,running:false}]}),[]);
 assert.deepEqual(engines.gateEngines({...base,apps:[{...record,copyKey:'b'}]}),[]);
 assert.deepEqual(engines.gateEngines({...base,state:{godot_used:true}}),['godot']);
 assert.deepEqual(engines.gateEngines({...base,apps:[record]}),['godot']);
 assert.deepEqual(engines.gateEngines(base,{marker:true}),[]);
});
test('a project that cannot be determined gives a user error', () => {
  const root = makeTempSync('godot-nogit-');
  assert.throws(() => godot.findProject(root), e => e instanceof godot.UserError && /^Git could not list this checkout's files: [^\n]+$/.test(e.message));
});
