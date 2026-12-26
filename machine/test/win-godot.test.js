'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const godot = require('../lib/win-godot');
const engines = require('../lib/win-engines');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'godot-test-'));
test.after(() => fs.rmSync(tmp, {recursive:true, force:true}));
function repo(name) { const p=path.join(tmp,name); fs.mkdirSync(p); execFileSync('git',['init','-q',p]); return p; }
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
 const rows=lines.map((commandLine,i)=>({pid:i+1,parent:0,created:'1',commandLine,handle:'1',title:i?'': '(*) main.tscn - Game - Godot Engine'}));
 const found=await godot.discover({ps:async()=>({code:0,stdout:JSON.stringify(rows)})},root);
 assert.equal(found.editors.length,2); assert.equal(found.games.length,1); assert.equal(found.ambiguous,true);
 const one=await godot.discover({ps:async()=>({code:0,stdout:JSON.stringify(rows.slice(0,1))})},root); assert.equal(one.editor.state,'open'); assert.equal(one.editor.unsaved,true);
});
test('candidate choice and saved location are freshly checked', async () => {
 const p=repo('location'), state=path.join(tmp,'state'); put(p,'project.godot',projectText);
 let rows=[{path:'C:\\Godot.exe',productVersion:'4.8.stable.official',fileVersion:'4.8',build:1},{path:'C:\\Godot_mono.exe',productVersion:'4.8.stable.mono.official',fileVersion:'4.8',build:0}];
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
 put(p,'ProjectSettings/ProjectVersion.txt',''); assert.equal(engines.engineFor(p,{}),'unity'); assert.deepEqual(engines.gateEngines({worktree:p,state:{}},{marker:true}),['unity']);
});
test('scan rejects malformed identities and classifies batches and custom editor names', async () => {
 const row = (pid, commandLine) => ({pid,parent:1,created:'12',commandLine,handle:'0',title:''});
 const rows=[row(1,'C:\\Godot.exe -e --path C:/copy --import'),row(2,'C:\\Godot.exe --path C:/copy ++ --editor'),row(3,'C:\\Renamed.exe "C:\\copy\\project.godot"'),row(4,'C:\\NotGodot.exe --flag')];
 const scan=await godot.discover({ps:async()=>({code:0,stdout:JSON.stringify(rows)})},'C:\\copy',['Renamed.exe']);
 assert.equal(scan.batch.length,1); assert.equal(scan.games.length,1); assert.equal(scan.editor.state,'starting');
 await assert.rejects(godot.discover({ps:async()=>({code:0,stdout:'[{"pid":1}]'})},'C:\\copy'),/unreadable process identity/);
});
test('search prefers standard, stable, then patch and preserves search order', async () => {
 const row=(path, productVersion, build=0)=>({path,productVersion,fileVersion:'4.8',build});
 const rows=[row('C:\\Godot_mono.exe','4.8.stable.mono',9),row('C:\\Godot_beta.exe','4.8.beta',8),row('C:\\Godot_old.exe','4.8.stable',1),row('C:\\Godot_new.exe','4.8.stable',3),row('C:\\Godot_same.exe','4.8.stable',3),row('C:\\Godot_console.exe','4.8.stable',10),row('C:\\Godot_bad.exe','')];
 const candidates=await godot.findCandidates({ps:async()=>({code:0,stdout:JSON.stringify(rows)})});
 assert.equal(godot.choose(candidates,{version:'4.8'}).path,'C:\\Godot_new.exe');
 assert.equal(godot.choose(candidates,{version:'4.8',dotnet:true}).path,'C:\\Godot_mono.exe');
 assert.equal(godot.choose(candidates,{version:'4.9'}),null);
 await assert.rejects(godot.findCandidates({ps:async()=>({code:0,stdout:'[{}]'})}),/invalid output/);
});
