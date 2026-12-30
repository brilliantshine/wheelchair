'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { filterText } = require('../app/report-filter');
const guard = require('../pages/credential-guard');
const cases = [
  { name:'27 unterminated double', input:'password="hunter two', expected:'password="[filtered secret]' },
  { name:'27 unterminated single', input:"password='hunter", expected:"password='[filtered secret]" },
  { name:'27 punctuation value', input:'password=ab,cd;ef', expected:'password=[filtered secret]' },
  { name:'27 bare embedded quote', input:'token=abc"def', expected:'token=[filtered secret]' },
  { name:'27 array value', input:'{"password":["abc","d e"],"kept":"xyz"}', expected:'{"password":[filtered secret],"kept":"xyz"}' },
  { name:'27 escaped log siblings', input:String.raw`{\"password\":\"abc\",\"kept\":\"xyz\"}`, expected:String.raw`{\"password\":\"[filtered secret]\",\"kept\":\"xyz\"}` },
  { name:'27 deeply escaped log', input:String.raw`{\\\"password\\\":\\\"abc\\\",\\\"kept\\\":\\\"xyz\\\"}`, expected:String.raw`{\\\"password\\\":\\\"[filtered secret]\\\",\\\"kept\\\":\\\"xyz\\\"}` },
  { name:'27 filtered array with sibling', input:'{"password":[filtered secret],"kept":"xyz"}', expected:'{"password":[filtered secret],"kept":"xyz"}' },
  { name:'27 JSON number', input:'{"password":832,"kept":"xyz"}', expected:'{"password":[filtered secret],"kept":"xyz"}' },
  { name:'27 escaped JSON word', input:String.raw`{\"token\":null,\"kept\":true}`, expected:String.raw`{\"token\":[filtered secret],\"kept\":true}` },
  { name:'27 array at end of line', input:'{"password":["abc", "d e"\nnext line', expected:'{"password":[filtered secret]\nnext line' },
  { name:'27 array absorbs an earlier slot', input:'{"password":["sampleSecret"],"kept":"[filtered email]"}', known:{secrets:['sampleSecret']}, expected:'{"password":[filtered secret],"kept":"[filtered email]"}' },
  { name:'28 raw own URL name', input:'http://localhost:3000/wheelchair/x/田中', known:{person:'田中'}, expected:'/wheelchair/x/[filtered name]' },
  { name:'28 encoded own URL name', input:'http://localhost:3000/wheelchair/x/%e7%94%b0%E4%B8%AD', known:{person:'田中'}, expected:'/wheelchair/x/[filtered name]' },
  { name:'28 own URL with earlier marker', input:'http://localhost:3000/wheelchair/x/sample-secret', known:{secrets:['sample-secret']}, expected:'/wheelchair/x/[filtered secret]' },
  { name:'28 compiler home flags', input:'cc -L/home/mira/lib -I/Users/mira', expected:'cc -L[filtered path] -I[filtered path]' },
  { name:'28 relative home suffix', input:'../../home/mira/x/y ./private/keep', expected:'../..[filtered path] ./private/keep' },
  { name:'28 IPv6 adjacent colons', input:'addr:2001:db8::1 connect 2001:db8::1: refused std::dead 12:34:56 at ::1:', expected:'addr:[filtered address] connect [filtered address]: refused std::dead 12:34:56 at ::1:' },
  { name:'29 root folders', input:String.raw`a/b C:\ D:/ a/b`, known:{homes:['/','C:\\'],projects:['D:/']}, expected:String.raw`a/b C:\ D:/ a/b` },
  { name:'29 private host suffix must be final', input:'settings.local.json a.ts.net.example api.local:443 node.ts.net.', expected:'settings.local.json a.ts.net.example [filtered address]:443 [filtered address].' },
  { name:'29 shorter name when long name fails edge', input:'Ann-Maeve Ann-Mae', known:{names:['Ann-Mae','Ann']}, expected:'[filtered name]-Maeve [filtered name]' },
  { name:'30.01 Node diagnostic uses known secret', input:'Error: handshake rejected sampleHandshake at attempt 2', known:{secrets:['sampleHandshake']}, expected:'Error: handshake rejected [filtered secret] at attempt 2' },
  { name:'30.02 git remote with credentials', input:'fatal: Authentication failed for https://fakeUser:fakePass@forge.invalid/team/repo.git', expected:'fatal: Authentication failed for [filtered link]' },
  { name:'30.03 own URL with credentials', input:'GET http://fakeUser:fakePass@hubbox.invalid:3000/v1/jobs?detail=yes', known:{origins:['http://hubbox.invalid:3000']}, expected:'GET /v1/jobs' },
  { name:'30.04 own URL with protected entries in authority and path', input:'GET http://examplePass@localhost:3000/v1/exampleKey', known:{secrets:['examplePass','exampleKey']}, expected:'GET /v1/[filtered secret]' },
  { name:'30.05 own URL with different protected entries', input:'GET http://examplePass@localhost:3000/v1/person@demo.invalid', known:{secrets:['examplePass']}, expected:'GET /v1/[filtered email]' },
  { name:'30.06 git author', input:'Author: Sample User <sample.user@demo.invalid>', expected:'Author: Sample User <[filtered email]>' },
  { name:'30.07 git object identity', input:'commit 1234567890abcdef1234567890abcdef12345678', known:{commits:['1234567890abcdef1234567890abcdef12345678']}, expected:'commit 1234567890abcdef1234567890abcdef12345678' },
  { name:'30.08 git unexpected long hex', input:'fatal: bad object 2234567890abcdef1234567890abcdef12345678', expected:'fatal: bad object [filtered secret]' },
  { name:'30.09 curl authorization', input:'> Authorization: Basic ZmFrZTpmYWtl', expected:'> Authorization: [filtered secret]' },
  { name:'30.10 curl cookie', input:'< Set-Cookie: visit=dummy; Path=/; Secure', expected:'< Set-Cookie: [filtered secret]' },
  { name:'30.11 structured cookie', input:'{"cookie":"visit=dummy; session=standin","ok":true}', expected:'{"cookie":"[filtered secret]","ok":true}' },
  { name:'30.12 JSON array with quoted bracket', input:'{"password":["left]right","another piece"],"ok":true}', expected:'{"password":[filtered secret],"ok":true}' },
  { name:'30.13 JSON array with nested value', input:'{"token":[["first"], "second"],"ok":true}', expected:'{"token":[filtered secret],"ok":true}' },
  { name:'30.14 bare JSON header value', input:'{"authorization":null,"status":401}', expected:'{"authorization":[filtered secret],"status":401}' },
  { name:'30.15 PowerShell credential flag', input:'PS> run-tool --api-key="made up value"', expected:'PS> run-tool --api-key="[filtered secret]"' },
  { name:'30.16 credential guard in a log', input:'debug rejected ghp_aB9cD8eF7gH6iJ5kL4mN3pQ2', expected:'debug rejected [filtered secret]' },
  { name:'30.17 mixed secret in worker output', input:'worker received QrS123456789012345678901234567890', expected:'worker received [filtered secret]' },
  { name:'30.18 Node stack at an install directory with spaces', input:'    at load (/test workspace/wc/viewer/app/mod.js:77:5)', known:{installs:['/test workspace/wc']}, expected:'    at load (<wheelchair>/viewer/app/mod.js:77:5)' },
  { name:'30.19 Node stack browser script', input:'    at load (http://localhost:3000/wheelchair/assets/mod.js:30:2)', expected:'    at load (/wheelchair/assets/mod.js:30:2)' },
  { name:'30.20 Node ENOENT', input:"Error: ENOENT: open '/made up/demo repo/config.json'", known:{projects:['/made up/demo repo']}, expected:"Error: ENOENT: open '[filtered path]'" },
  { name:'30.21 PowerShell UNC diagnostic', input:String.raw`Get-Item: Cannot find path '\\testnas\share\file.ps1'`, expected:"Get-Item: Cannot find path '[filtered path]'" },
  { name:'30.22 curl IPv4', input:'*   Trying 192.0.2.19:8443...', expected:'*   Trying [filtered address]:8443...' },
  { name:'30.23 Node bracketed IPv6 with embedded IPv4', input:'connect ECONNREFUSED [::ffff:192.0.2.19]:443', expected:'connect ECONNREFUSED [filtered address]:443' },
  { name:'32 mapped IPv4', input:'::ffff:192.0.2.1', expected:'[filtered address]' },
  { name:'32 mapped IPv4 trailing colon', input:'from ::ffff:10.0.0.5: closed', expected:'from [filtered address]: closed' },
  { name:'32 mapped IPv4 port', input:'::ffff:10.0.0.5:443', expected:'[filtered address]:443' },
  { name:'32 bracketed mapped IPv4 port', input:'[::ffff:10.0.0.5]:443', expected:'[filtered address]:443' },
  { name:'32 IPv4 after hex label', input:'dead:10.0.0.5', expected:'dead:[filtered address]' },
  { name:'32 NAT64 IPv4', input:'64:ff9b::192.0.2.1', expected:'[filtered address]' },
  { name:'30.24 JSON private host', input:'{"target":"devbox.example.ts.net","status":"offline"}', expected:'{"target":"[filtered address]","status":"offline"}' },
  { name:'30.25 generic URL with fragment', input:'curl: (22) https://doc.invalid/ticket/73#private returned 500', expected:'curl: (22) [filtered link] returned 500' },
  { name:'30.26 git folder with home after flag', input:'git --git-dir=/home/examplename/project/.git status', expected:'git --git-dir=[filtered path] status' },
  { name:'30.27 JSON known identities', input:'{"owner":"EXAMPLETEAM","worker":"試験太郎です"}', known:{names:['exampleteam'],person:'太郎'}, expected:'{"owner":"[filtered name]","worker":"試験[filtered name]です"}' },
  { name:'30.28 local settings in a stack', input:'    at settings.local.json:41:2', expected:'    at settings.local.json:41:2' },
  { name:'30.29 curl own route with encoded ASCII name', input:'> GET http://localhost/v1/%6D%69%72%61?expand=yes', known:{person:'mira'}, expected:'> GET /v1/[filtered name]' },
  { name:'30.30 Node unrelated marker after credential', input:'{"token":"one sampleKey tail","message":"[filtered email]"}', known:{secrets:['sampleKey']}, expected:'{"token":"[filtered secret]","message":"[filtered email]"}' },
  { name:'31 bare header starts with bracket', input:'Cookie: [dummy] session=standin', expected:'Cookie: [filtered secret]' },
  { name:'31 shell value starts with bracket', input:'token=[dummy]suffix', expected:'token=[filtered secret]' },
  { name:'31 PEM absorbs earlier secret and keeps later marker', input:'-----BEGIN PRIVATE KEY-----\nhandshakePart\n-----END PRIVATE KEY-----\n[filtered name]', known:{secrets:['handshakePart']}, expected:'[filtered secret]\n[filtered name]' },
  { name: '1 known secrets longer first', input: 'bcdxyz bcd', known: { secrets: ['bcd','bcdxyz'] }, expected: '[filtered secret] [filtered secret]' },
  ...[
    '-----BEGIN PRIVATE KEY-----\nQkFTRTY0VGVzdA==\n-----END PRIVATE KEY-----',
    'sk_live_A1b2C3d4E5f6G7h8J9k0', 'sk-proj-AbCdEf1234567890GhIjKl',
    'sk-AbCdEf1234567890GhIjKlMn', 'gho_AbCdEf1234567890GhIjKl',
    'github_pat_AbCdEf1234567890GhIjKl', 'glpat-AbCdEf1234567890GhIjKl',
    'AKIA123456789ABCDEFG', 'AIzaAbCdEf1234567890GhIjKlMnOpQrSt',
    'xoxb-AbCdEf1234567890GhIj', 'hf_AbCdEf1234567890GhIjKl',
    'npm_AbCdEf1234567890GhIjKl', 'pypi-AbCdEf1234567890GhIjKl',
    'lin_api_AbCdEf1234567890GhIjKl', 'lin_oauth_AbCdEf1234567890GhIj_-', 'lin_refresh_AbCdEf1234567890GhIj_-', 'SG.AbCdEf1234567890GhIj.AbCdEf1234567890GhIj',
    'eyJAbCdEf123456.eyJAbCdEf123456.AbCdEf1234567890GhIj',
    'Bearer AbCdEf1234567890GhIjKlMn',
  ].map((input, index) => ({name:`2 credential pattern ${index + 1}`, input, expected:'[filtered secret]'})),
  { name: '2 credential guard', input: 'ghp_aB9cD8eF7gH6iJ5kL4mN3pQ2', expected: '[filtered secret]' },
  ...['token','secret','password','passwd','api_key','api-key','apikey','authorization','cookie'].flatMap(key => ['=',':'].flatMap(sep => ['',"'",'"'].map(q => ({name:`3 ${key} ${sep} ${q || 'bare'}`,input:`${key}${sep} ${q}value${q}`,expected:`${key}${sep} ${q}[filtered secret]${q}`})))),
  ...['access_token','GITHUB_TOKEN','clientSecret','x-api-key'].map(key => ({ name:`3 suffix ${key}`, input:`${key}=abc`, expected:`${key}=[filtered secret]` })),
  { name:'3 JSON escaped', input:'{"password":"a\\"bc"}', expected:'{"password":"[filtered secret]"}' },
  { name:'4 authorization basic', input:'Authorization: Basic abc xyz', expected:'Authorization: [filtered secret]' },
  { name:'5 cookie across earlier secret', input:'Cookie: a=private; b=else', known:{ secrets:['private'] }, expected:'Cookie: [filtered secret]' },
  { name:'5 set-cookie', input:'Set-Cookie: a=one; b=two', expected:'Set-Cookie: [filtered secret]' },
  { name:'6 hex bounds and known', input:'zabcdefabcdefabcdefabcdefabcdefabcdefabcd zabcdefabcdefabcdefabcdefabcdefabcdefabce', known:{commits:['abcdefabcdefabcdefabcdefabcdefabcdefabcd']}, expected:'zabcdefabcdefabcdefabcdefabcdefabcdefabcd z[filtered secret]' },
  { name:'7 mixed', input:'Aa123456789012345678901234567890 gggggggggggggggggggggggggggggggg', expected:'[filtered secret] gggggggggggggggggggggggggggggggg' },
  { name:'8 UUID', input:'12345678-1234-1234-1234-123456789abc', expected:'12345678-1234-1234-1234-123456789abc' },
  { name:'9 email', input:'a@invented.invalid', expected:'[filtered email]' },
  { name:'10 outside link', input:'https://invented.invalid/a?q=z', expected:'[filtered link]' },
  { name:'11 own link stack', input:'at f (http://localhost:3000/wheelchair/assets/pages/thread.js?v=1:10:5)', expected:'at f (/wheelchair/assets/pages/thread.js:10:5)' },
  { name:'11 own link path', input:'http://localhost:3000/home/ada/x', expected:'[filtered path]' },
  { name:'12 known project space', input:'/invented project/name/file', known:{projects:['/invented project/name']}, expected:'[filtered path]' },
  { name:'13 path', input:'/invented/folder/file', expected:'[filtered path]' },
  { name:'13 relative stays', input:'viewer/app/hub.js and/or/maybe 12/24/2026', expected:'viewer/app/hub.js and/or/maybe 12/24/2026' },
  { name:'14 install code', input:'/sample/install/viewer/app/hub.js:42', known:{installs:['/sample/install']}, expected:'<wheelchair>/viewer/app/hub.js:42' },
  { name:'15 route', input:'/v1/thing?key=value', expected:'/v1/thing' },
  { name:'16 ipv4', input:'192.0.2.23 127.0.0.1 0.0.0.0', expected:'[filtered address] 127.0.0.1 0.0.0.0' },
  { name:'16 ipv6', input:'[2001:db8::1]:80 fe80::1%eth0 std::dead 12:34:56', expected:'[filtered address]:80 [filtered address] std::dead 12:34:56' },
  ...['Chrome','Chromium','HeadlessChrome','CriOS','Edg','OPR','Safari','Version','Firefox','FxiOS'].map(browser => ({name:`17 browser ${browser}`, input:`${browser}/123.45.67.89 123.45.67.89`,expected:`${browser}/123.45.67.89 [filtered address]`})),
  { name:'16 unspecified ipv6', input:'::', expected:'[filtered address]' },
  { name:'18 many host labels', input:'a.b.c.d.e.local', expected:'[filtered address]' },
  { name:'18 private domains', input:'invented.ts.net widget.local', expected:'[filtered address] [filtered address]' },
  { name:'19 person words', input:'ALI BO ALI', known:{person:'Ali Bo'}, expected:'[filtered name] [filtered name]' },
  { name:'20 CJK', input:'前田中後', known:{person:'田中'}, expected:'前[filtered name]後' },
  { name:'21 own words', input:'root wheelchair default-cloud', known:{names:['root','wheelchair','default-cloud']}, expected:'root wheelchair default-cloud' },
  { name:'22 routes and code', input:'/wheelchair/assets/ada.js /v1/ada', known:{person:'ada'}, expected:'/wheelchair/assets/ada.js /v1/[filtered name]' },
  { name:'23 word edges', input:'ada7 fada ada', known:{person:'ada'}, expected:'ada7 fada [filtered name]' },
  { name:'3 escaped log JSON', input:String.raw`{\"password\":\"abc\"}`, expected:String.raw`{\"password\":\"[filtered secret]\"}` },
  { name:'5 header already filtered', input:'Authorization: [filtered secret]', expected:'Authorization: [filtered secret]' },
  { name:'7 missing digit or case', input:'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef ghijklmnopqrstuvwxyz123456789000', expected:'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef ghijklmnopqrstuvwxyz123456789000' },
  { name:'11 address from known origin', input:'custom://box.invalid:9000/wheelchair/assets/file.js?z=3:12:8', known:{origins:['custom://box.invalid:9000']}, expected:'/wheelchair/assets/file.js:12:8' },
  ...['127.0.0.1','[::1]'].map(host => ({name:`11 loopback ${host}`,input:`http://${host}:3000/wheelchair/assets/a.js:10:5`,expected:'/wheelchair/assets/a.js:10:5'})),
  { name:'12 known home space', input:'/made up/house/file', known:{homes:['/made up/house']}, expected:'[filtered path]' },
  { name:'13 generic homes', input:'/home/mira /Users/mira ~/file', expected:'[filtered path] [filtered path] [filtered path]' },
  { name:'13 windows root file', input:String.raw`C:\invented`, expected:'[filtered path]' },
  { name:'16 expanded loopback', input:'0:0:0:0:0:0:0:1', expected:'0:0:0:0:0:0:0:1' },
  { name:'13 windows and network', input:String.raw`C:\invented\folder\x \\server\share\item`, expected:'[filtered path] [filtered path]' },
  ...['viewer','machine','connectors','protocol','install','sensitivity','codex'].map(dir => ({name:`14 install ${dir}`,input:`/invented/install/${dir}/thing.js:12`,known:{installs:['/invented/install']}, expected:`<wheelchair>/${dir}/thing.js:12`})),
  { name:'14 other install path', input:'/invented/install/private/file', known:{installs:['/invented/install']}, expected:'[filtered path]' },
  { name:'15 asset route query and earlier marker', input:'/wheelchair/assets/hidden.js?x=7', known:{secrets:['hidden']}, expected:'/wheelchair/assets/[filtered secret].js' },
  { name:'15 wheelchair route query', input:'/wheelchair/api/settings?x=7', expected:'/wheelchair/api/settings' },
  { name:'19 two letter username', input:'Li li', known:{usernames:['LI']}, expected:'[filtered name] [filtered name]' },
  { name:'20 Japanese', input:'前さくら後', known:{person:'さくら'}, expected:'前[filtered name]後' },
  { name:'22 kept install path', input:'<wheelchair>/viewer/ada.js', known:{person:'ada'}, expected:'<wheelchair>/viewer/ada.js' },
  { name:'24 other markers', input:'[filtered line: it may hold a saved key] [too long, left out]', known:{names:['filtered','saved']}, expected:'[filtered line: it may hold a saved key] [too long, left out]' },
  { name:'g1 JSON object', input:'{"token": {"value": "S"}, "kept": true}', expected:'{"token": [filtered secret], "kept": true}' },
  { name:'g1 nested objects', input:'{"password":{"a":{"b":"S"}},"kept":1}', expected:'{"password":[filtered secret],"kept":1}' },
  { name:'g1 bare object', input:"token: { value: 'S', x: 1 } kept", expected:'token: [filtered secret] kept' },
  { name:'g1 quoted closing brace', input:'{"secret":{"v":"a } b S"},"kept":true}', expected:'{"secret":[filtered secret],"kept":true}' },
  { name:'g1 escaped object', input:String.raw`{\"token\": {\"value\": \"S\"}, \"kept\": true}`, expected:String.raw`{\"token\": [filtered secret], \"kept\": true}` },
  { name:'g1 truncated object', input:'{"token": {"value": "S"\nkept', expected:'{"token": [filtered secret]\nkept' },
  { name:'g1 pretty printed object', input:'{\n "token": {\n  "value": "S"\n },\n "kept": true\n}', expected:'{\n "token": [filtered secret],\n "kept": true\n}' },
  { name:'g1 bare array', input:"token: [ 'S two', 'b' ] kept", expected:'token: [filtered secret] kept' },
  { name:'g1 multiline array', input:"token: [\n  'S two'\n]\nkept", expected:'token: [filtered secret]\nkept' },
  { name:'g1 map arrow', input:"Map(1) { 'token' => 'S two' } kept", expected:"Map(1) { 'token' => '[filtered secret]' } kept" },
  { name:'g1 double equals', input:"token == 'S two' kept", expected:"token == '[filtered secret]' kept" },
  { name:'g1 triple equals', input:"token === 'S two' kept", expected:"token === '[filtered secret]' kept" },
  { name:'g1 colon equals', input:'token := "S two" kept', expected:'token := "[filtered secret]" kept' },
  { name:'g1 backtick', input:'token: `S two` kept', expected:'token: `[filtered secret]` kept' },
  { name:'g1 Python unicode string', input:"{'password': u'S two'} kept", expected:"{'password': u'[filtered secret]'} kept" },
  { name:'g1 Python bytes string', input:"password: b'S two' kept", expected:"password: b'[filtered secret]' kept" },
  { name:'g1 Python raw string', input:"password: r'S two' kept", expected:"password: r'[filtered secret]' kept" },
  { name:'g1 typed buffer', input:"secret: Buffer(5) [ 'S' ] kept", expected:'secret: [filtered secret] kept' },
  { name:'g1 typed map', input:"secret: Map(1) { 'a' => { list: ['S'] } } kept", expected:'secret: [filtered secret] kept' },
  { name:'g1 typed headers', input:"secret: Headers { item: 'S' } kept", expected:'secret: [filtered secret] kept' },
  { name:'g1 null prototype', input:"secret: [Object: null prototype] { item: 'S' } kept", expected:'secret: [filtered secret] kept' },
  { name:'g1 angle buffer', input:'secret: <Buffer 5a 71 39> kept', expected:'secret: [filtered secret] kept' },
  { name:'g1 wrapped string', input:"token:\n    'S two',\n  kept: 1", expected:"token:\n    '[filtered secret]',\n  kept: 1" },
  { name:'g1 wrapped array', input:"token:\n    ['S two'],\n  kept: 1", expected:'token:\n    [filtered secret],\n  kept: 1' },
  { name:'g1 authorization object', input:'authorization: { scheme: "Basic", v: "S" }\nkept', expected:'authorization: [filtered secret]\nkept' },
  { name:'g1 cookie array', input:"cookie: [ 'a=S', 'b=S' ]\nkept", expected:'cookie: [filtered secret]\nkept' },
  { name:'g1 structured header with trailing text', input:'cookie={"v":["S"]} kept', expected:'cookie=[filtered secret] kept' },
  { name:'g1 raw header starts with known secret', input:'authorization: S privateTail', known:{secrets:['S']}, expected:'authorization: [filtered secret]' },
  { name:'g1 cookie array before assignment', input:"cookie: [ 'a=S' ] kept=1", expected:'cookie: [filtered secret] kept=1' },
  { name:'g1 triple single quote', input:"password: '''S two''' kept", expected:"password: '''[filtered secret]''' kept" },
  { name:'g1 triple double quote', input:'password: """S two""" kept', expected:'password: """[filtered secret]""" kept' },
  { name:'g1 triple quote across lines', input:"password: '''S 'two'\nS''' kept", expected:"password: '''[filtered secret]''' kept" },
  { name:'g1 empty quoted value', input:'password: "" kept', expected:'password: "" kept' },
  { name:'g1 backtick across lines', input:'token: `S\n two S` kept', expected:'token: `[filtered secret]` kept' },
  { name:'g1 continued quote', input:'token: "S\\\n two S" kept', expected:'token: "[filtered secret]" kept' },
  { name:'g1 continued quote with CRLF', input:"token: 'S\\\r\n two S' kept", expected:"token: '[filtered secret]' kept" },
  { name:'g1 unclosed backtick ends at opening line', input:'token: `S\nkept', expected:'token: `[filtered secret]\nkept' },
  { name:'g1 unclosed continued quote ends at opening line', input:'token: "S\\\nkept', expected:'token: "[filtered secret]\nkept' },
  { name:'g1 ordinary double quote ends at line', input:'token: "S\nkept"', expected:'token: "[filtered secret]\nkept"' },
  { name:'g1 ordinary single quote ends at line', input:"token: 'S\nkept'", expected:"token: '[filtered secret]\nkept'" },
  { name:'g1 truncated indented object', input:"token: {\n  a: 'S',\n  b: 'S'\nkept", expected:'token: [filtered secret]\nkept' },
  { name:'g1 truncated array stops at key indentation', input:"  token: [\n    'S'\n  kept", expected:'  token: [filtered secret]\n  kept' },
  { name:'g1 object followed by attached text', input:'token={"v":"S","w":[1,2]}&kept=1', expected:'token=[filtered secret]&kept=1' },
  { name:'g1 existing marker with header tail', input:'Cookie => [filtered path] kept', expected:'Cookie => [filtered path] kept' },
  { name:'g3 drive before asset path', input:'D:/wheelchair/assets/alice.js', expected:'[filtered path]' },
  { name:'g3 browser function before asset path', input:'fn@/wheelchair/assets/app.js:1:2', known:{usernames:['app']}, expected:'fn@/wheelchair/assets/app.js:1:2' },
  { name:'g3 word before asset path', input:'at:/wheelchair/assets/app.js', expected:'at:/wheelchair/assets/app.js' },
  { name:'g3 assignment before asset path', input:'url=/wheelchair/assets/app.js', known:{usernames:['app']}, expected:'url=/wheelchair/assets/app.js' },
  { name:'g2 marked path with secret', input:'<wheelchair>/viewer/token=my-secret-val', known:{secrets:['my-secret-val']}, expected:'<wheelchair>/viewer/token=[filtered secret]' },
  { name:'g2 marked path with email', input:'<wheelchair>/viewer/bob@example.com', expected:'<wheelchair>/viewer/[filtered email]' },
  { name:'g2 private marked path', input:'<wheelchair>/private/alice/x', expected:'[filtered path]' },
  { name:'g2 marked path traversal', input:'<wheelchair>/viewer/../../home/alice/x', expected:'[filtered path]' },
  { name:'g2 install path traversal', input:'/invented/install/viewer/../../home/alice/x', known:{installs:['/invented/install']}, expected:'[filtered path]' },
  { name:'g2 marked stack path', input:'<wheelchair>/viewer/app/hub.js:12', expected:'<wheelchair>/viewer/app/hub.js:12' },
  { name:'g3 nested asset with no known user', input:'/secretclient/wheelchair/assets/app.js', expected:'[filtered path]' },
  { name:'g3 nested asset with known user', input:'/foo/wheelchair/assets/alice.js', known:{usernames:['alice']}, expected:'[filtered path]' },
  { name:'g3 home-relative asset', input:'~/wheelchair/assets/alice.js', known:{usernames:['alice']}, expected:'[filtered path]' },
  { name:'g3 relative asset', input:'./wheelchair/assets/alice.js', known:{usernames:['alice']}, expected:'./wheelchair/assets/[filtered name].js' },
  { name:'g3 asset traversal', input:'/wheelchair/assets/../../home/alice/f', expected:'[filtered path]' },
  { name:'g3 asset stack path', input:'/wheelchair/assets/app.js:3:4', expected:'/wheelchair/assets/app.js:3:4' },
  { name:'g3 asset stack URL', input:'https://hubbox.invalid/wheelchair/assets/app.js?x=1:3:4', known:{origins:['https://hubbox.invalid']}, expected:'/wheelchair/assets/app.js:3:4' },
];
// Time must grow in step with the input: four times the text may take about four
// times as long, while a scan that starts over at every match takes sixteen.
// The small input grows until it takes 15 ms, because a busy machine interrupts
// long runs but not very short ones. Only five bad tries in a row fail.
// WHEELCHAIR_PERF_TESTS=1 runs the same checks from 256 KiB up.
const startSize = (process.env.WHEELCHAIR_PERF_TESTS === '1' ? 256 : 32) * 1024;
const repeated = (unit, size) => unit.repeat(Math.ceil(size / Buffer.byteLength(unit)));
function growsInStep(run, now = () => performance.now()) {
  const time = size => { const start = now(); run(size); return now() - start; };
  const best = size => Math.min(time(size), time(size), time(size));
  let size = startSize;
  time(size); // The first run also compiles the code.
  while (size < 512 * 1024 && best(size) < 15) size *= 2;
  const tries = [];
  while (tries.length < 5) {
    const small = best(size), large = time(4 * size);
    if (large < 9 * Math.max(small, 2)) return;
    tries.push(`${small.toFixed(1)} -> ${large.toFixed(1)}`);
  }
  assert.fail(`time for ${size} -> ${4 * size} bytes, in ms: ${tries.join(', ')}`);
}

// A simulated clock, so a busy machine cannot change the outcome. A cost gets the
// size, in units of 32 KiB, and how often that size has run.
for (const [name, cost, passes] of [
  ['passes time that grows in step', size => 5 * size, true],
  ['passes when only the fifth try is not interrupted', (size, nth) => size >= 16 && nth < 5 ? 5000 : 5 * size, true],
  ['fails a scan that starts over at every match', size => 5 * size * size, false],
  ['fails a fast scan that starts over', size => size * size / 10, false],
]) test('the timing check ' + name, () => {
  let clock = 0;
  const runs = {};
  const run = size => {
    size /= 32 * 1024;
    runs[size] = (runs[size] ?? 0) + 1;
    clock += cost(size, runs[size]);
  };
  const check = () => growsInStep(run, () => clock);
  if (passes) check(); else assert.throws(check, /time for /);
});

for (const row of cases) test(row.name, () => {
  if (row.name.startsWith('2 credential pattern')) assert.equal(guard.containsCredential(row.input), true);
  const actual = filterText(row.input, row.known);
  assert.equal(actual, row.expected);
  assert.equal(filterText(actual, row.known), actual, '24 idempotent');
});
test('25 unusable known values', () => assert.equal(filterText('ordinary text', {secrets:[null, 4, ''], names:[null, 5], commits:'bad', person:3}), 'ordinary text'));
test('26 hostile input', () => {
  for (const pattern of ['a.a.a.', 'a-a-', ':', '/', '/a', '"', '\\', 'a1bc', 'token ', 'a@']) {
    growsInStep(size => filterText(repeated(pattern, size)));
  }
});

test('29 long log with 200 known names', () => {
  const names = Array.from({length: 200}, (_, index) => 'invented-account-' + index);
  growsInStep(size => {
    const log = repeated('2026-12-24T10:00:00Z INFO job finished status=200 worker=idle bytes=512\n', size);
    assert.equal(filterText(log + '\ninvented-account-199', {names}), log + '\n[filtered name]');
  });
});

for (const [prefix, opener] of [['token:', '{'], ['"token":', '[']]) {
  test('g1 linear ' + opener, () => growsInStep(size =>
    assert.equal(filterText(repeated(prefix + opener, size) + '\nkept'), prefix + '[filtered secret]\nkept')));
}

for (const [name, opening, filteredPair, tail = '', filteredTail = ''] of [
  ['triple quote', "token:'''", "token:'''[filtered secret]'''"],
  ['backtick', 'token:`', 'token:`[filtered secret]`', 'token: `S\nS`', 'token: `[filtered secret]`'],
  ['continued quote', 'token:"\\\n', 'token:"[filtered secret]"\\\n'],
  ['indented block', 'token: {\n  ', null],
]) {
  test('g1 linear ' + name, () => growsInStep(size => {
    const pairs = Math.ceil(size / (2 * opening.length));
    const input = opening.repeat(2 * pairs) + tail + '\nkept';
    const expected = (filteredPair?.repeat(pairs) ?? 'token: [filtered secret]') + filteredTail + '\nkept';
    assert.equal(filterText(input), expected);
  }));
}

const saved = 'invented-key-id-77';
const marker = '[filtered secret]';
function savedByteRange(input, key) {
  const start = input.indexOf(key);
  assert.ok(start >= 0, 'fixture contains the saved key');
  return [Buffer.byteLength(input.slice(0, start)), Buffer.byteLength(input.slice(0, start + key.length))];
}

function savedCase(name, input, expected, keys = [saved], known) {
  test(name, () => {
    const actual = filterText(input, known, keys.map(key => savedByteRange(input, key)));
    assert.equal(actual, expected);
    assert.equal(filterText(actual, known), actual);
  });
}

for (const [name, render] of [
  ['Authorization', v => `Authorization: ${v}\nkept`],
  ['Cookie', v => v === marker ? `Cookie: ${v}\nkept` : `Cookie: ${v}=1; second=TAILPASS\nkept`],
  ['bare token', v => `token=${v} kept`],
  ['quoted password', v => `password: "${v}" kept`],
  ['JSON token', v => `{"token":"${v}","kept":1}`],
  ['object token', v => v === marker ? `token: ${v} kept` : `token: { a: '${v}', b: 'TAILPASS' } kept`],
  ['wrapped token', v => `token:\n    '${v}'\nkept`],
  ['triple-quoted password', v => `password: '''${v}''' kept`],
]) {
  const spaced = ['quoted password', 'JSON token', 'wrapped token', 'triple-quoted password'].includes(name);
  const tail = name === 'triple-quoted password' ? 'TAIL\nPASS' : spaced ? 'TAIL PASS' : 'TAILPASS';
  for (const [position, value] of [['start', saved + tail], ['middle', tail + saved + tail], ['end', tail + saved]]) {
    savedCase(`R3.1 ${name} at ${position}`, render(value), render(marker));
  }
}

const guardShape = ['sk-', 'abcdefghijklmnopqrstuvw0123456789'].join('');
for (const [name, value] of [
  ['guard credential', guardShape],
  ['hex run', '1234567890abcdef'.repeat(2) + '12345678'],
  ['mixed run', 'Qz9-hK8_mP7-rX6_jV5-sD4_nW3-fB2_yG1'],
]) {
  for (const [position, start] of [['start', 0], ['middle', 12], ['end', value.length - 13]]) {
    savedCase(`R3.2 ${name} at ${position}`, `${value} kept`, `${marker} kept`, [value.slice(start, start + 13)]);
  }
}

for (const [name, input, key, expected] of [
  ['field name', 'password=abcTAILPASS kept', 'password=abc', `${marker} kept`],
  ['opening quote', 'password: "abc TAILPASS" kept', '"abc', `password: ${marker}" kept`],
  ['space', 'password: "abc TAILPASS" kept', 'abc TAIL', `password: "${marker}" kept`],
  ['closing brace', "token: { a: 'abcTAILPASS' } kept", "' }", `token: ${marker} kept`],
  ['line break', "token: '''abc\nTAILPASS''' kept", 'abc\nTAIL', `token: '''${marker}''' kept`],
]) savedCase(`R3.3 saved key spans ${name}`, input, expected, [key]);

savedCase('R3.4 saved key in plain text', `before ${saved} after`, `before ${marker} after`);
savedCase('R3.5 overlapping and touching saved ranges', 'before abcdefghi kept', `before ${marker} kept`, ['abcd', 'cdef', 'ghi']);
savedCase('R3.6 UTF-8 prefix and key', '測試 😀 clé測試 kept', `測試 😀 ${marker} kept`, ['clé測試']);
savedCase('R3.7 old marker and a new range', `token: ${marker} kept\nbefore ${saved}`, `token: ${marker} kept\nbefore ${marker}`);
savedCase('R3.7 partial range preserves an old marker', 'prefix[filtered path] kept',
  `${marker}[filtered path] kept`, ['prefix[filtered']);
savedCase('R3.8 saved key inside a path', `/invented/${saved}/file kept`, '[filtered path] kept');
savedCase('R3.8 saved key inside a link', `https://invented.invalid/${saved}/file kept`, '[filtered link] kept');
const savedCommit = 'abcde01234abcde56789f012345678f098765432';
savedCase('R3.9 saved key inside an exempt commit', `${savedCommit} kept`,
  `${savedCommit.slice(0, 10)}${marker}${savedCommit.slice(30)} kept`, [savedCommit.slice(10, 30)], { commits: [savedCommit] });

test('R3.13 many saved ranges', () => {
  const prefix = '測試 😀 fixture key ';
  const line = `${prefix}${saved}\n`;
  const lineBytes = Buffer.byteLength(line);
  const rangeStart = Buffer.byteLength(prefix);
  growsInStep(size => {
    const ranges = Array.from({ length: size / 512 }, (_, index) => {
      const start = index * lineBytes + rangeStart;
      return [start, start + Buffer.byteLength(saved)];
    });
    const padding = repeated('kept line\n', size - ranges.length * lineBytes);
    assert.equal(filterText(line.repeat(ranges.length) + padding, {}, ranges), `${prefix}${marker}\n`.repeat(ranges.length) + padding);
  });
});

const awsFixture = 'AKIA' + 'QWERTYUIOPASDFGH';
const skFixture = 'sk-' + 'aB3'.repeat(9);
const fixtureInstall = '/opt/fixture/wheelchair';
const fixtureCode = '<wheelchair>/viewer/a.js';
const fixtureCommit = '0123456789abcdef'.repeat(2) + '01234567';
const fixtureShortCommit = 'a1b2c3d';
const fixtureUuid = '550e8400-e29b-41d4-a716-446655440000';
const boundaryKnown = {
  secrets: ['hubstandinvalue'], usernames: ['alice'], names: ['moonbase'],
  person: 'Zora Quill', installs: [fixtureInstall], projects: ['/work/fixture'],
  homes: ['/home/fixture'], commits: [fixtureCommit, fixtureShortCommit],
};

const fullIPv6 = 'fd7a:115c:a1e0:ab12:4843:cd96:6258:b240';
const shortIPv6 = 'fd7a:115c:a1e0::6258:b240';
const portForms = [fullIPv6, shortIPv6].flatMap(address => [7374, 41234].flatMap(port =>
  [address, '[' + address + ']'].map(host => [host, port])));
const boundaryStarts = [
  '', ' ', '\n', '\t', '=', ':', '"', "'", '`', '(', '[', '{', '<', ',', ';', '|', '**',
  '_', '- ', 'fn@', '->', '2>', '&', '\\n', '\\\\n', '\\'.repeat(4) + 'n', '\\t',
  '\\r\\n', '\\u0000', '\x1b[31m', '\\u001b[31m', '\\x1b[1;32m', '\\033[0m',
  '-I', '-L', '路径', '\u00a0', '…', '/wheelchair/assets/a.js\\n',
  '/wheelchair/app/thread\\n', fixtureCommit + ' ',
  String.raw`\u2018`, String.raw`\u201c`, String.raw`\u003c`, String.raw`\u0027`, String.raw`\x27`,
  String.raw`\u{201c}`, String.raw`\\u201c`, '“', '‘', ':-', ' -', '...', '~~',
  ...[fixtureCode, fixtureInstall + '/viewer/a.js'].flatMap(code =>
    ['\\n', ',', ':3:4)', '|'].map(end => code + end)),
];
const boundaryEnds = ['', ' kept', '\nkept', '\\nkept', '\x1b[0m kept', '" kept', ', kept', '. kept', ': kept', String.raw`\u2019`, '”', '}'];

for (const [kind, value, privatePart, options = {}] of [
  ['absolute path', '/opt/privatepart/app/run.sh', /privatepart/],
  ['tilde path', '~/privatepart/x', /privatepart/],
  ['home folder', '/home/fixture/privatepart/x', /privatepart/],
  ['project folder', '/work/fixture/privatepart', /privatepart/],
  ['Windows path', String.raw`C:\new\privatepart\x`, /privatepart/],
  ['UNC path', String.raw`\\nas\privatepart\x`, /privatepart/],
  ['IPv4', '10.2.3.4', /10\.2\.3/],
  ['IPv6', 'fd00:12::9', /fd00/],
  ...portForms.map(([host, port]) => ['IPv6 ' + host + ':' + port, host + ':' + port, /fd7a/]),
  ['IPv4 with port', '10.2.3.4:7374', /10\.2\.3/],
  ['curly quoted password', 'password: “privatepart two”', /privatepart|two/],
  ['email', 'privatepart@corp.invalid', /privatepart/],
  ['outside link', 'https://privatepart.invalid/a', /privatepart/],
  ['host name', 'moonbase', /moonbase/, { omitUnderscore: true }],
  ['user name', 'alice', /alice/, { omitUnderscore: true }],
  ['Settings name', 'Zora Quill', /Zora|Quill/, { omitUnderscore: true }],
  ['AKIA shape', awsFixture, /QWERTY/, { omitUnderscore: true }],
  ['sk shape', skFixture, /aB3/, { omitUnderscore: true }],
  ['hub token', boundaryKnown.secrets[0], /hubstandinvalue/],
  ['hex run', '0f'.repeat(20), /0f0f/],
  ['mixed run', 'Qz9hK8mP7rX6jV5sD4nW3fB2yG1cT0kLm', /Qz9/],
  ['token field', 'token=privatepart', /privatepart/],
  ['Authorization', 'Authorization: Basic privatepart', /privatepart/, { wholeLine: true }],
  ['quoted Authorization', '"authorization": Basic privatepart', /privatepart/, { wholeLine: true }],
  ['backtick Cookie', '`Cookie`: a=1; b=privatepart', /privatepart/, { wholeLine: true }],
  ['backtick password', '`password`: ab,privatepart', /ab,|privatepart/],
]) {
  test('R4.1 boundary matrix for ' + kind, () => {
    for (const start of boundaryStarts) {
      if (start === '_' && options.omitUnderscore) continue;
      for (const end of boundaryEnds) {
        const input = 'before! ' + start + value + end + '\n!after';
        const actual = filterText(input, boundaryKnown);
        const label = JSON.stringify(start + value + end);
        assert.doesNotMatch(actual, privatePart, label);
        assert.ok(actual.startsWith('before! ') && actual.endsWith('\n!after'), label);
        if (end.endsWith(' kept') && !options.wholeLine) assert.ok(actual.endsWith(' kept\n!after'), label);
        if (end === '\nkept') assert.ok(actual.endsWith('\nkept\n!after'), label);
        const code = start.replace(fixtureInstall, '<wheelchair>').match(/^<wheelchair>\/viewer\/a\.js(?::3:4\))?/);
        if (code) assert.ok(actual.startsWith('before! ' + code[0]), label);
        assert.equal(filterText(actual, boundaryKnown), actual, label);
      }
    }
  });
}

for (const [input, expected] of [
  ['`Authorization`: Basic aW52OlRBSUxQQVNT', '`Authorization`: [filtered secret]'],
  ['"Authorization": Basic aW52OlRBSUxQQVNT', '"Authorization": [filtered secret]'],
  ['"Cookie": a=1; session=TAILPASS', '"Cookie": [filtered secret]'],
  [String.raw`Error: {"error":"failed\n/opt/privclient/x.sh missing"}`,
    String.raw`Error: {"error":"failed\n[filtered path] missing"}`],
  [String.raw`{"level":"error","stderr":"x\n10.2.3.4 refused\n"}`,
    String.raw`{"level":"error","stderr":"x\n[filtered address] refused\n"}`],
  ...[['alice', 'name'], ['Zora Quill', 'name'], ['~/privdir/x', 'path'], [awsFixture, 'secret']]
    .map(([value, type]) => [`{"level":"error","stderr":"x\\n${value} refused\\n"}`,
      `{"level":"error","stderr":"x\\n[filtered ${type}] refused\\n"}`]),
  [String.raw`cmd: 'fixture\\n/opt/privclient/app/run.sh: not found\\n10.2.3.4 refused\\nmoonbase offline\\n` + awsFixture + " bad'",
    String.raw`cmd: 'fixture\\n[filtered path]: not found\\n[filtered address] refused\\n[filtered name] offline\\n[filtered secret] bad'`],
  ['cc -I/opt/TAIL/include -L/srv/TAIL/lib', 'cc -I[filtered path] -L[filtered path]'],
  [String.raw`x\t/opt/privclient/x`, String.raw`x\t[filtered path]`],
  ...['\\r', '\\b', '\\f', '\\v', '\\0', '\\x1f', '\\u001f', '\\u{0}', '\\u{1f}']
    .map(separator => ['x' + separator + '192.2.3.4', 'x' + separator + '[filtered address]']),
  ['路径alice路径', '路径[filtered name]路径'],
  ['fixture -ualice', 'fixture -u[filtered name]'],
  ['example.local example.ts.net', '[filtered address] [filtered address]'],
  [String.raw`C:\new\table\x \\nas\team\x /Users\nadia\x`, '[filtered path] [filtered path] [filtered path]'],
  ...[String.raw`\\nas\team\x`, String.raw`\\nalice\share\x`, String.raw`\\n10.2.3.4\share\x`]
    .map(input => [input, '[filtered path]']),
  [String.raw`\\nZora Quill\nkept`, String.raw`\\n[filtered name]\nkept`],
  [String.raw`\\nfd00:12::9\nkept`, String.raw`\\n[filtered address]\nkept`],
  [String.raw`\\n[filtered secret]\nkept`, '[filtered path]'],
]) {
  test('R4.2 exact output for ' + JSON.stringify(input), () => {
    assert.equal(filterText(input, boundaryKnown), expected);
    assert.equal(filterText(expected, boundaryKnown), expected);
  });
}
savedCase('R4.2 backtick Authorization with a saved key',
  '`Authorization`: Basic ' + saved + ':TAILPASS', '`Authorization`: [filtered secret]');

for (const [input, expected = input] of [
  ['and/or/not'], ['text/html/x'], [String.raw`x\nkept`],
  ...['550e8400-e29b-41d4-a716-446655440000', fixtureCommit].map(value => ['x\\n' + value]),
  [String.raw`Chrome/120.0.0.0\nkept`], [String.raw`12:30:45\n13:00:01`],
  ['<wheelchair>/viewer/new/table.js:3:4'], ['/wheelchair/assets/a.js:1:2'],
  ['{"cookie":null,"kept":1}', '{"cookie":[filtered secret],"kept":1}'],
  ["{ 'set-cookie': undefined, kept: 1 }", "{ 'set-cookie': [filtered secret], kept: 1 }"],
  ['{"token":abc,"kept":1}', '{"token":[filtered secret],"kept":1}'],
  ['re-/x'], ['--no-/x'],
]) {
  test('R4.3 kept text ' + JSON.stringify(input), () => {
    assert.equal(filterText(input, boundaryKnown), expected);
    assert.equal(filterText(expected, boundaryKnown), expected);
  });
}

for (const [name, unit] of [
  ['ordinary log', 'INFO command finished\n'], ['written breaks', '\\n'],
  ['backslashes', '\\'], ['short flags', '-I'], ['color codes', '\x1b[31m'], ['Han text', '路'],
]) {
  test('R4.4 long run of ' + name, () => growsInStep(size => filterText(repeated(unit, size), boundaryKnown)));
}

const ordinaryReportLog = [
  ['INFO service started on 127.0.0.1:7374'],
  ['INFO configuration loaded'],
  ['INFO cache opened'],
  ['INFO app commit ' + fixtureCommit],
  ['INFO known browser Chrome/120.0.0.0'],
  ['INFO another browser Firefox/121.0'],
  ['GET /wheelchair/app/thread 200'],
  ['GET /wheelchair/assets/app.js 200'],
  ['GET /v1/status 200'],
  ['GET /v1/status?refresh=1 200', 'GET /v1/status 200'],
  ['DEBUG request id 550e8400-e29b-41d4-a716-446655440000'],
  ['DEBUG owner alice', 'DEBUG owner [filtered name]'],
  ['INFO session wc-0123456789ab-worker-3 ready'],
  ['INFO connected to 10.2.3.4', 'INFO connected to [filtered address]'],
  ['INFO job queued'],
  ['INFO job started at 2026-12-24T10:00:00Z'],
  ['DEBUG next check at 12:30:45'],
  ['DEBUG options re-run --no-cache'],
  ['DEBUG output type text/html'],
  ["INFO Read the token, secret and password labels if you're editing the form."],
  ['DEBUG checking branch and/or/not'],
  ['git status --short'],
  ['git log -1 --oneline'],
  [fixtureCommit + ' fixture commit'],
  ['npm run build'],
  ['> build'],
  ['> node viewer/build.js'],
  ['INFO built 7 modules'],
  ['WARN background job finished with exit code 1'],
  ['Error: fixture startup failed'],
  ['    at start (' + fixtureInstall + '/viewer/app/hub.js:156:7)', '    at start (<wheelchair>/viewer/app/hub.js:156:7)'],
  ['    at run (/wheelchair/assets/app.js:3:4)'],
  [String.raw`{"level":"error","stderr":"failed\n/opt/privclient/x.sh missing"}`,
    String.raw`{"level":"error","stderr":"failed\n[filtered path] missing"}`],
  ['"Authorization": Basic fixturetail', '"Authorization": [filtered secret]'],
  ['WARN retry scheduled'],
  ['INFO reset complete'],
  ['GET /v1/status 200'],
  ['INFO job ended'],
  ['INFO cache closed'],
  ['INFO service stopped'],
];

test('R4.1 ordinary service log preserves context around filtered values', () => {
  const input = ordinaryReportLog.map(([line]) => line).join('\n');
  const expected = ordinaryReportLog.map(([line, filtered = line]) => filtered).join('\n');
  const actual = filterText(input, boundaryKnown);
  assert.equal(actual, expected);
  assert.equal(filterText(actual, boundaryKnown), actual);
});

for (const [name, item, options = {}] of [
  ['short commit', fixtureShortCommit, { uncWord: true }],
  ['long commit', fixtureCommit, { uncWord: true, joinsFlag: true, joinsHex: true }],
  ['UUID', fixtureUuid, { uncWord: true, joinsFlag: true }],
  ['marked code path', '<wheelchair>/viewer/app/hub.js:156:7', { uncWord: true }],
  ['code path in install', fixtureInstall + '/viewer/app/hub.js:156:7', { uncWord: true }],
  ['asset path', '/wheelchair/assets/app.js:3:4', { uncWord: true }],
  ['app route', '/wheelchair/app/thread', { uncPath: true }],
  ['API route', '/v1/status', { uncPath: true }],
  ['Chrome version', 'Chrome/120.0.0.0', { uncPath: true }],
  ['Firefox version', 'Firefox/121.0', { uncPath: true }],
  ['ISO timestamp', '2026-12-24T10:00:00Z'],
  ['clock time', '12:30:45'],
  ['IPv6 loopback and port', '[::1]:7374'],
  ['local connection annotation', 'Local (:::0)'],
  ['colon-separated numbers', '1:2:3'],
  ['Node internal frame', 'node:internal/x:95:5'],
  ['hyphen before a relative path', 're-/x/y', { uncPath: true }],
  ['dots within a word', 'a...b', { uncWord: true }],
  ['loopback and port', '127.0.0.1:7374'],
  ['session name', 'wc-0123456789ab-worker-3', { uncWord: true }],
  ['exit code', 'exit code 1'],
  ['relative path', 'and/or/not', { uncPath: true }],
  ['MIME type', 'text/html', { uncPath: true }],
  ['hyphenated word', 're-run', { uncWord: true }],
  ['long flag', '--no-cache', { uncWord: true }],
  ['ordinary prose', "Read the token, secret and password labels if you're editing the form."],
]) {
  test('R4.1 survivor matrix for ' + name, () => {
    for (const start of boundaryStarts) {
      for (const end of boundaryEnds) {
        const combined = start + item + end;
        const input = 'before! ' + combined + '\n!after';
        const expected = 'before! ' + combined.replaceAll(fixtureInstall, '<wheelchair>') + '\n!after';
        const actual = filterText(input, boundaryKnown);
        const label = JSON.stringify(combined);
        // These combinations already match a rule that spans into the surrounding
        // text. Exercise their output and second pass without requiring raw text.
        const unc = start === '\\'.repeat(4) + 'n' ||
          (start === String.raw`\\n` && (options.uncPath || (options.uncWord && end === String.raw`\nkept`))) ||
          (options.joinsHex && start === String.raw`\\u201c` && end === String.raw`\nkept`);
        const mixed = options.joinsFlag && ['-I', '-L'].includes(start);
        const hex = options.joinsHex && /\\(?:u[0-9a-f]{4}|x[0-9a-f]{2})$/i.test(start);
        if (unc || mixed || hex) {
          assert.ok(actual === expected || actual.includes(unc ? '[filtered path]' : marker), label);
          assert.ok(actual.startsWith('before! ') && actual.endsWith('\n!after'), label);
        } else {
          assert.equal(actual, expected, label);
        }
        assert.equal(filterText(actual, boundaryKnown), actual, label);
      }
    }
  });
}

// A character escaped by a shell or by a JSON writer is still part of the path or link.
for (const [input, expected, known] of [
  [String.raw`cd /work/My\ Fixture/app && ls`, 'cd [filtered path] && ls', { projects: ['/work/My Fixture/app'] }],
  [String.raw`cd /work/My\\ Fixture/app/sub && ls`, 'cd [filtered path] && ls', { projects: ['/work/My Fixture/app'] }],
  [String.raw`open /srv/private\ folder/a\ b/file kept`, 'open [filtered path] kept'],
  [String.raw`open ~/private\ folder/file kept`, 'open [filtered path] kept'],
  [String.raw`{"file":"\/srv\/private\/file","kept":1}`, '{"file":"[filtered path]","kept":1}'],
  [String.raw`{"dir":"\/work\/fixture\/app","kept":1}`, '{"dir":"[filtered path]","kept":1}', { projects: ['/work/fixture/app'] }],
  [String.raw`{"url":"https:\/\/invented.invalid\/a","kept":1}`, '{"url":"[filtered link]","kept":1}'],
  [String.raw`{"route":"\/wheelchair\/app\/thread","kept":1}`, String.raw`{"route":"\/wheelchair\/app\/thread","kept":1}`],
  ['C:\\new\\ kept', '[filtered path] kept'],
  ['ls /srv/${USER}/fixture kept', 'ls [filtered path] kept'],
  ['ls /srv/{a,b}.d/fixture kept', 'ls [filtered path] kept'],
  ['open /Volumes/Ada’s_disk/fixture kept', 'open [filtered path] kept'],
  ['cd ${ROOT:-/srv/fixture/app}/sub kept', 'cd ${ROOT:-[filtered path] kept'],
  ['{"a":{"p":/srv/fixture/app}} kept', '{"a":{"p":[filtered path]}} kept'],
  [String.raw`either\/or and\/or kept`, String.raw`either\/or and\/or kept`],
]) savedCase(`escaped characters in ${JSON.stringify(input)}`, input, expected, [], known);
for (const unit of ['\\ ', '/a\\ ', '\\/', 'a:\\/\\/', '/a\\ b/']) test(`long run of ${JSON.stringify(unit)}`, () =>
  growsInStep(size => filterText(repeated(unit, size), { projects: ['/work/My Fixture/app'] })));


const escapedQuoteLog = String.raw`{"m":"to \u2018/opt/priv/x\u2019 \u201cmoonbase\u201d \u201810.2.3.4\u2019 \u201c` + awsFixture + String.raw`\u201d"}`;
const escapedAngleLog = String.raw`{"msg":"from \u003cmoonbase\u003e at \u003c/opt/priv/x\u003e"}`;
for (const [input, expected = input] of [
  [`connect ENETUNREACH ${fullIPv6}:7374 - Local (:::0)`, 'connect ENETUNREACH [filtered address]:7374 - Local (:::0)'],
  [`connect ENETUNREACH ${shortIPv6}:41234 - x`, 'connect ENETUNREACH [filtered address]:41234 - x'],
  ...portForms.map(([host, port]) => [host + ':' + port,
    host === shortIPv6 && port === 7374 ? '[filtered address]' : '[filtered address]:' + port]),
  ['10.2.3.4:7374', '[filtered address]:7374'],
  [fullIPv6 + ':', '[filtered address]:'],
  ['[::1]:7374'], ['::1'], ['Local (:::0)'], ['12:30:45'], ['1:2:3'], ['node:internal/x:95:5'],
  [escapedQuoteLog, String.raw`{"m":"to \u2018[filtered path]\u2019 \u201c[filtered name]\u201d \u2018[filtered address]\u2019 \u201c[filtered secret]\u201d"}`],
  [escapedAngleLog, String.raw`{"msg":"from \u003c[filtered name]\u003e at \u003c[filtered path]\u003e"}`],
  ['cd "${ROOT:-/opt/priv/app}"', 'cd "${ROOT:-[filtered path]}"'],
  ['${ROOT:-~/priv/app}', '${ROOT:-[filtered path]}'],
  ...[':-', ' -', '(-', 'Reading...', 'Reading.....', '~~'].flatMap(start =>
    ['/opt/x/y', '~/priv/x', String.raw`C:\priv\x`, String.raw`\\nas\priv\x`].map(path =>
      [start + path, start + '[filtered path]'])),
  ['re-/x/y'], ['--no-/x/y'], ['a--/x/y'], ['a...b'],
  ...[['password: ', '“', '”'], ['token=', '‘', '’'],
    ['token=', String.raw`\u201c`, String.raw`\u201d`],
    ['token=', String.raw`\u0022`, String.raw`\u0022`],
    ['token=', String.raw`\u0027`, String.raw`\u0027`],
    ['token=', String.raw`\\u{201c}`, String.raw`\\u201d`],
    ['token=', String.raw`\x27`, String.raw`\u0027`],
  ].map(([key, open, close]) => [key + open + 'S two' + close + ' kept', key + open + marker + close + ' kept']),
  ['Authorization: “S two\nkept”', 'Authorization: “' + marker + '\nkept”'],
  [String.raw`Cookie: \u2018S two` + '\nkept', String.raw`Cookie: \u2018` + marker + '\nkept'],
  ['token=“S two\nkept”', 'token=' + marker + ' two\nkept”'],
  [String.raw`token=\u0022S two` + '\nkept', 'token=' + marker + ' two\nkept'],
  [String.raw`\u0061lice-like`],
  [String.raw`\u0061alice-like`],
  [String.raw`\u00e9alice-like`],
  [String.raw`\u{0031}alice-like`],
  [String.raw`alice\u00e9-like`],
  [String.raw`\x61alice-like`],
  [String.raw`\u{8def}alice-like`, String.raw`\u{8def}[filtered name]-like`],
  [String.raw`\u{0061}` + awsFixture],
  [String.raw`\u{0061}10.2.3.4`],
  [String.raw`\u{0061}/opt/priv/x`],
  [String.raw`\u{0061}fd00:12::9`],
  [String.raw`\\u0028/opt/priv/x`, String.raw`\\u0028[filtered path]`],
  [String.raw`\\\\\u0028\\nas\priv\x`, String.raw`\\\\\u0028[filtered path]`],
  [String.raw`\\u0061\priv\x`, '[filtered path]'],
]) savedCase('R5.2–3 exact output for ' + JSON.stringify(input), input, expected, [], boundaryKnown);

for (const unit of ['service ready\n', String.raw`\u201c`, ':-', 'fd7a:', '1:', 'token=“']) {
  test('R5.4 long run of ' + JSON.stringify(unit), () => growsInStep(size => filterText(repeated(unit, size), boundaryKnown)));
}

const fieldValue = 'Zq7inventedValue/ab+cd';
for (const [before, after = ''] of [
  ['AWS_SECRET_ACCESS_KEY='], ['aws_secret_access_key = '], ['{"SecretAccessKey": "', '"}'],
  ['SECRET_KEY='], ['SECRET_KEY_BASE='], ['PRIVATE_KEY='], ['private-key: '],
  ['DB_PASSWORD='], ['GITHUB_TOKEN='], ['MYSQL_PWD='], ['passphrase: '], ['SSH_PASSPHRASE="', '"'],
  ['password：'], ['token＝'],
]) test('secret field ' + JSON.stringify(before), () => {
  const expected = before + marker + after;
  assert.equal(filterText(before + fieldValue + after), expected);
  assert.equal(filterText(expected), expected);
});
for (const scheme of ['postgres', 'postgresql', 'mysql', 'redis', 'mongodb', 'mongodb+srv', 'amqp']) {
  test('connection string ' + scheme, () => {
    for (const login of ['user', '']) {
      assert.equal(filterText(`DATABASE_URL=${scheme}://${login}:${fieldValue}@db.fixture.test:1234/app`), 'DATABASE_URL=[filtered link]');
    }
  });
}
for (const text of ['tokens: 1532', 'max_tokens=4096', 'secret keys: 3', 'private key missing', 'pwd: none', 'no passphrase given']) {
  test('kept beside secret fields ' + text, () => assert.equal(filterText(text), text));
}
test('a working folder is a path', () => assert.equal(filterText('PWD=/srv/fixture OLDPWD=/srv/fixture/app'), 'PWD=[filtered path] OLDPWD=[filtered path]'));

// Shapes taken from the real output of curl, git, Node, Python, bash, psql, mysql,
// Docker Compose and Markdown chat replies, with invented values.
for (const [input, expected] of [
  [String.raw`X-Api-Key: Zq7\r\nAuthorization: Basic Wnh6Olpx\r\n`, 'X-Api-Key: [filtered secret] [filtered secret]'],
  [String.raw`{"stderr":"API_TOKEN=Zq7\nDB_PASSWORD=\"Zq7 two\"\n"}`, '{"stderr":"API_TOKEN=[filtered secret]"}'],
  ['password=Zq7,token="Zq7 two"', 'password=[filtered secret]"'],
  ['"Env": ["DB_PASSWORD=Zq7 two", "PORT=1"]', '"Env": ["DB_PASSWORD=[filtered secret]", "PORT=1"]'],
  ["+ export 'DB_PASSWORD=Zq7 two'", "+ export 'DB_PASSWORD=[filtered secret]'"],
  ['- **Password:** Zq7', '- **Password:** [filtered secret]'],
  ['- **Password**: Zq7', '- **Password**: [filtered secret]'],
  ['__Token:__ `Zq7 two`', '__Token:__ `[filtered secret]`'],
  ['**`API_TOKEN`**: `Zq7`', '**`API_TOKEN`**: `[filtered secret]`'],
  ['API key: Zq7', 'API key: [filtered secret]'],
  ['Secret access key: Zq7', 'Secret access key: [filtered secret]'],
  ['The password is `Zq7 two`', 'The password is `[filtered secret]`'],
  ['| Password | Zq7 two |', '| Password | [filtered secret] |'],
  ['| Name | Value |\n|---|---|\n| **API key** | `Zq7` |\n| Port | 5432 |', '| Name | Value |\n|---|---|\n| **API key** | [filtered secret] |\n| Port | 5432 |'],
  ['| Service | Password |\n|---|---|\n| db | Zq7 |\n\nport | 5432', '| Service | Password |\n|---|---|\n| db | [filtered secret] |\n\nport | 5432'],
  [' name | password \n------+----------\n bob  | Zq7\n(1 row)', ' name | password \n------+----------\n bob  | [filtered secret]\n(1 row)'],
  ['Command failed: deploy --token Zq7 --port 80', 'Command failed: deploy --token [filtered secret] --port 80'],
  ["Command '['deploy', '--token', 'Zq7']' returned", "Command '['deploy', '--token', '[filtered secret]']' returned"],
  ['command:\n  - --password\n  - Zq7\n  - --port', 'command:\n  - --password\n  - [filtered secret]\n  - --port'],
  ["[('Set-Cookie', 'sid=Zq7; Path=/'), ('Date', 'now')]", "[('Set-Cookie', '[filtered secret]'), ('Date', 'now')]"],
  ['curl -u bob:Zq7 https://api.fixture.test/x', 'curl -u bob:[filtered secret] [filtered link]'],
  ['curl -u "bob:Zq7 two" x', 'curl -u "bob:[filtered secret]" x'],
  ["mysql -h db -p'Zq7' app", "mysql -h db -p'[filtered secret]' app"],
  ['sshpass -p Zq7 ssh box', 'sshpass -p [filtered secret] ssh box'],
  ['bob:Zq7@tcp(db:3306)/app', 'bob:[filtered secret]@tcp(db:3306)/app'],
  ['**API key:**\n\n`Zq7 two`\nport 5432', '**API key:**\n\n`[filtered secret]`\nport 5432'],
  ['> Password:\n> `Zq7`\nport 5432', '> Password:\n> `[filtered secret]`\nport 5432'],
  ['Token:\r\n`Zq7`\r\nport 5432', 'Token:\r\n`[filtered secret]`\r\nport 5432'],
  ['password =\n`Zq7\\`two`', 'password =\n`[filtered secret]`'],
  ['const password =\n  `Zq7\\`two\n  Zq7`;\nport 5432', 'const password =\n  `[filtered secret]`;\nport 5432'],
  ['const password =\n  `[filtered secret]Zq7`;', 'const password =\n  `[filtered secret]`;'],
  ['Token:\n``Zq7 ` two``', 'Token:\n``[filtered secret]``'],
  ['**Password:** ``Zq7 ` two`` is new', '**Password:** ``[filtered secret]`` is new'],
  ['password=``Zq7``', 'password=``[filtered secret]``'],
  ['os.environ["API_TOKEN"] = "Zq7 two"', 'os.environ["API_TOKEN"] = "[filtered secret]"'],
  ["process.env['API_TOKEN'] = 'Zq7'", "process.env['API_TOKEN'] = '[filtered secret]'"],
  ['headers["Authorization"] = "Basic Wnh6Olpx"', 'headers["Authorization"] = "[filtered secret]"'],
  ["$cfg['Servers'][$i]['password'] = 'Zq7';", "$cfg['Servers'][$i]['password'] = '[filtered secret]';"],
  ['STRIPE_KEY=Zq7 SMTP_PASS=Zq7 _auth=Zq7', 'STRIPE_KEY=[filtered secret] SMTP_PASS=[filtered secret] _auth=[filtered secret]'],
]) test('real output ' + JSON.stringify(input), () => {
  assert.equal(filterText(input), expected);
  assert.equal(filterText(expected), expected);
});
for (const text of [
  '| Tokens | 1532 |', '| Model | Tokens |\n|---|---|\n| a | 5 |', 'cache_key: 12', 'the token is expired',
  'password is required', '"code":"bad token","status":401', 'error: token, expired', 'docker run -u 1000:1000 image',
  'git push -u origin main', 'ps aux | grep token | wc -l', 'mysql -h db -P 3306 -p', 'first pass: 12',
  'let token = ``;\nconst count = 5;\nlet other = ``;', '```\nTOKEN=``\nnpm test\n```\nkept', 'token: ``, user: ``, state: ``',
  'The token:\n`npm test` prints it', 'The token:\n`abc\nuseful `npm test` end', 'cache_key:\n`abc`',
  'See the token:\nport is 5432', 'Run this:\n```\nnpm test\n```', 'Run ``npm test`` now', 'Run:\n~~~~ sh title="x"\nnpm test\n~~~~', '> Run:\n> ```\n> npm test\n> ```', 'if (process.env["API_TOKEN"]) start()', 'row["name"] = "app"',
]) test('kept beside real output ' + JSON.stringify(text), () => assert.equal(filterText(text), text));
test('a JSON key after the word token keeps its own value rule', () =>
  assert.equal(filterText('{"error":"bad token","token":"Zq7"}'), '{"error":"bad token","token":"[filtered secret]"}'));
test('a failed command and raw headers as Node prints them', async t => {
  const { exec } = require('node:child_process');
  const http = require('node:http');
  const { inspect } = require('node:util');
  const failure = await new Promise(resolve => exec('exit 3 --token Zq7tok --password="Zq7 two"', resolve));
  assert.match(inspect(failure), /Zq7tok/);
  assert.doesNotMatch(filterText(inspect(failure)), /Zq7| two/);
  const server = http.createServer((request, response) => response.writeHead(200, { 'Set-Cookie': 'sid=Zq7cookie; Path=/' }).end());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const headers = await new Promise((resolve, reject) => http.get({ port: server.address().port, host: '127.0.0.1', agent: false },
    response => { response.resume(); resolve([response.rawHeaders, response.headers]); }).on('error', reject));
  assert.match(inspect(headers), /Zq7cookie/);
  assert.doesNotMatch(filterText(inspect(headers)), /Zq7/);
});
for (const unit of ['"token=a ', "'token', ", '--token ', '| token | x |\n', '\\', 'token:\n`', 'token:\n', 'token:\n\n> ', 'token: ``', 'token: ``a', '"token"] = ']) test('long run of real output shape ' + JSON.stringify(unit), () =>
  growsInStep(size => filterText(repeated(unit, size))));


test('Linear OAuth and refresh credentials match complete tokens and reject near misses', () => {
  for (const prefix of ['lin_oauth_', 'lin_refresh_']) {
    const token = prefix + 'AbCdEf1234567890GhIj_-';
    assert.equal(guard.stripCredentials(token), '[credential removed]');
    for (const near of [prefix + 'AbCd12', 'x' + token, prefix + 'placeholder123456789012']) assert.equal(guard.containsCredential(near), false);
  }
});
