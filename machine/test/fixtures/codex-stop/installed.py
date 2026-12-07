#!/usr/bin/env python3
"""Explicit installed Codex integration; retains isolated state for service replay."""
import errno
import fcntl
import http.server
import json
import os
from pathlib import Path
import pty
import re
import select
import signal
import struct
import subprocess
import tempfile
import termios
import threading
import time
import tomllib
import unicodedata

ROOT = Path(__file__).resolve().parents[4]
base = Path(tempfile.mkdtemp(prefix='wc-codex-stop-', dir=os.environ.get('TMPDIR', '/tmp')))
os.chmod(base, 0o700)
home, work, state = (base / name for name in ('home', 'work', 'state'))
for directory in (home, work, state):
    directory.mkdir(mode=0o700)
env = {k: os.environ[k] for k in ('PATH', 'USER', 'LOGNAME', 'LANG') if k in os.environ}
env.update(HOME=str(home), CODEX_HOME=str(home), TERM='xterm-256color', NO_PROXY='127.0.0.1',
           WHEELCHAIR_STATE_DIR=str(state), WHEELCHAIR_SESSION_TOKEN='fixture-token',
           WHEELCHAIR_ACCOUNT='fixture-account', WHEELCHAIR_PANE_GENERATION='1')
version = subprocess.run(['codex', '--version'], env=env, text=True, capture_output=True, check=True).stdout.strip()
if version != 'codex-cli 0.172.0':
    raise RuntimeError('fixture requires codex-cli 0.172.0, found ' + version)

class Model(http.server.BaseHTTPRequestHandler):
    calls = 0
    def do_POST(self):
        self.rfile.read(int(self.headers.get('Content-Length', '0')))
        if self.path != '/v1/responses':
            self.send_error(404)
            return
        Model.calls += 1
        n = Model.calls
        answer = 'fixture answer ' + str(n)
        item = {'type':'message','role':'assistant','id':f'message-{n}','phase':'final_answer',
                'content':[{'type':'output_text','text':answer}]}
        usage = {'input_tokens':3,'input_tokens_details':None,'output_tokens':3,'output_tokens_details':None,'total_tokens':6}
        events = [{'type':'response.created','response':{'id':f'response-{n}'}},
                  {'type':'response.output_item.added','item':item},
                  {'type':'response.output_item.done','item':item},
                  {'type':'response.completed','response':{'id':f'response-{n}','usage':usage}}]
        body = ''.join('event: '+e['type']+'\ndata: '+json.dumps(e)+'\n\n' for e in events).encode()
        self.send_response(200)
        self.send_header('Content-Type','text/event-stream')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *args):
        pass

node_script = r'''
const adapter = require('./connectors/codex/machine');
const [work, home, resume, name] = process.argv.slice(1);
const session = {name:name || 'wc-fixture-worker', role:'worker', worktree:work, account_dir:home,
  codex_mode:'sandboxed', ...(resume ? {codex_thread_id:resume} : {})};
(async () => {
  const input = {role:'worker'};
  const extra = await adapter.launchContext({}, input, session);
  const built = adapter.command(input, session, work, {...extra, resume:!!resume, tools:false});
  if (built.hook_transport !== 'structured-stop') throw Error('structured Stop unavailable');
  const first = adapter.firstMessage({role:'worker', brief:'Fixture startup.'}, '/tmp/wc-fixture-worker.md');
  process.stdout.write(JSON.stringify({argv:built.argv, first}));
})().catch(e => { console.error(e.message); process.exit(1); });
'''
def launch(thread=None, name='wc-fixture-worker'):
    args = ['node', '-e', node_script, str(work), str(home), thread or '', name]
    return json.loads(subprocess.run(args, cwd=ROOT, env=env, capture_output=True, text=True, check=True).stdout)

def render_terminal(data):
    # Reconstruct the fixed-size terminal, including cursor-addressed redraws.
    screen = [[' '] * 110 for _ in range(32)]
    row = col = 0
    text = data.decode('utf-8', 'replace')
    tokens = re.findall(r'\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x1b]*(?:\x1b\\\\|\x07)|.|\n', text, re.S)
    for token in tokens:
        if token.startswith('\x1b['):
            command = token[-1]; args = token[2:-1]
            if command in 'Hf':
                parts = args.split(';'); row = max(0, min(31, int(parts[0] or 1)-1)); col = max(0, min(109, int(parts[1] or 1)-1)) if len(parts) > 1 else 0
            elif command == 'K':
                for x in range(col, 110): screen[row][x] = ' '
            elif command == 'J' and args == '2': screen = [[' '] * 110 for _ in range(32)]
        elif token.startswith('\x1b'): continue
        elif token == '\r': col = 0
        elif token == '\n': row = min(31, row + 1)
        elif token >= ' ':
            screen[row][col] = token
            col = min(109, col + (2 if unicodedata.east_asian_width(token) in 'WF' else 1))
    return '\n'.join(''.join(line) for line in screen)

def run_turn(resume, count):
    built = launch(resume)
    pid, fd = pty.fork()
    if pid == 0:
        fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack('HHHH', 32, 110, 0, 0))
        os.chdir(work)
        os.execvpe(built['argv'][0], built['argv'], env)
    capture = bytearray()
    sent = False
    dismissed = False
    try:
        deadline = time.monotonic() + 35
        while time.monotonic() < deadline:
            ready, _, _ = select.select([fd], [], [], .15)
            if ready:
                try:
                    chunk = os.read(fd, 65536)
                except OSError as error:
                    if error.errno == errno.EIO:
                        break
                    raise
                capture.extend(chunk)
                if b'\x1b[6n' in chunk:
                    os.write(fd, b'\x1b[1;1R')
                if b'\x1b[c' in chunk or b'\x1b[0c' in chunk:
                    os.write(fd, b'\x1b[?1;2c')
                # Ask the product method to recognize the exact overlay from terminal output.
                pane = render_terminal(bytes(capture))
                check = "const a=require('./connectors/codex/machine'); const p=process.argv[1]; process.stdout.write(JSON.stringify({answer:a.answerPrompts({},p),ready:a.readyText({},p)}));"
                decision = json.loads(subprocess.run(['node', '-e', check, pane], cwd=ROOT, env=env, capture_output=True, text=True, check=True).stdout)
                if not dismissed and decision['answer'] == {'keys':['Escape']}:
                    os.write(fd, b'\x1b')
                    dismissed = True
                    capture.clear()
                if not sent and dismissed and decision['ready']:
                    text = built['first'] if not resume else 'Fixture resumed turn.'
                    os.write(fd, b'\x1b[200~' + text.encode() + b'\x1b[201~')
                    time.sleep(.2)
                    os.write(fd, b'\r')
                    sent = True
            spool = state / 'spool' / 'structured-hooks'
            files = sorted(spool.glob('*.json')) if spool.exists() else []
            if len(files) >= count:
                payload = json.loads(files[-1].read_text())
                assert dismissed, 'product did not dismiss hook review overlay'
                assert payload['session'] == 'wc-fixture-worker'
                assert payload['origin'] == {'account':'fixture-account','generation':1}
                assert payload['payload']['hook_event_name'] == 'Stop'
                turn_id = payload['payload']['turn_id']
                for rollout in home.glob('sessions/**/*.jsonl'):
                    for line in rollout.read_text().splitlines():
                        row = json.loads(line)
                        item = row.get('payload', {})
                        if row.get('type') == 'event_msg' and item.get('type') == 'task_complete' and item.get('turn_id') == turn_id:
                            return payload['payload']['session_id']
        raise RuntimeError('interactive turn timed out; inspect retained fixture state')
    finally:
        (base / ('resume.log' if resume else 'start.log')).write_bytes(capture)
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        os.waitpid(pid, 0)
        os.close(fd)

try:
    with http.server.ThreadingHTTPServer(('127.0.0.1', 0), Model) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        (home / 'config.toml').write_text(f'''model = "gpt-5.4"
model_provider = "local-proof"
approval_policy = "never"
sandbox_mode = "read-only"
web_search = "disabled"
check_for_update_on_startup = false
[analytics]
enabled = false
[model_providers.local-proof]
name = "Local proof"
base_url = "http://127.0.0.1:{server.server_port}/v1"
wire_api = "responses"
request_max_retries = 0
stream_max_retries = 0
[features]
hooks = true
[hooks.state."/unrelated/config.toml:stop:0:0"]
trusted_hash = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
''')
        hook_file = home / 'hooks.json'
        marker = base / 'untrusted-ran'
        hook_file.write_text(json.dumps({'hooks': {'Stop': [{'hooks': [{'type': 'command', 'command': 'touch ' + str(marker)}]}]}}))
        before_config = (home / 'config.toml').read_bytes()
        before_hook = hook_file.read_bytes()
        # Discovery and command construction must leave all account files untouched.
        launch()
        assert (home / 'config.toml').read_bytes() == before_config
        assert hook_file.read_bytes() == before_hook
        before_settings = tomllib.loads(before_config.decode())
        thread = run_turn(None, 1)
        assert run_turn(thread, 2) == thread
        # Two concurrent launches share one account but must spool to their own panes.
        processes = []
        for name in ('wc-shared-a', 'wc-shared-b'):
            built = launch(name=name)
            processes.append((name, subprocess.Popen(built['argv'] + ['exec', '--skip-git-repo-check', 'Shared account fixture.'],
                                                     cwd=work, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)))
        for name, process in processes:
            stdout, stderr = process.communicate(timeout=40)
            assert process.returncode == 0, (name, stderr.decode(errors='replace')[-3000:])
        items = [json.loads(p.read_text()) for p in (state / 'spool' / 'structured-hooks').glob('*.json')]
        for name in ('wc-shared-a', 'wc-shared-b'):
            own = [item for item in items if item['session'] == name]
            assert len(own) == 1, (name, len(own))
            assert own[0]['origin'] == {'account':'fixture-account','generation':1}
        assert len({item['payload']['session_id'] for item in items if item['session'] in ('wc-shared-a', 'wc-shared-b')}) == 2
        assert not marker.exists(), 'untrusted hook ran'
        after_settings = tomllib.loads((home / 'config.toml').read_text())
        for key in ('model', 'model_provider', 'approval_policy', 'sandbox_mode', 'features', 'model_providers', 'hooks'):
            assert after_settings.get(key) == before_settings.get(key), key
        assert hook_file.read_bytes() == before_hook
        print('PASS interactive start and resume, concurrent shared account; real Wheelchair structured Stop spool')
finally:
    print('Retained private fixture state:', base, flush=True)
