'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { setTimeout: delay } = require('node:timers/promises');
const { call } = require('../../machine/lib/native/runner');

// Provide a disposable Linux terminal. The test only answers cursor position
// queries and exits the UI. Never submit another prompt or accept a dialog.
module.exports = async function takeover(handle, marker, whileManual = async () => {}) {
  const terminal = spawn('python3', ['-uc', `
import os, pty, fcntl, termios, struct, time, select, sys, re
fd, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH',42,140,0,0))
print(os.ttyname(slave))
end = time.monotonic() + 14
data = b''
marker = sys.stdin.readline().strip().encode()
while time.monotonic() < end:
    if not select.select([fd],[],[],.2)[0]: continue
    part = os.read(fd,65536)
    if b'\\x1b[6n' in part: os.write(fd,b'\\x1b[1;1R')
    data = (data + part)[-200000:]
    if marker in re.sub(rb'\\x1b\\[[0-9;?<>:]*[a-zA-Z~]',b'',data):
        time.sleep(1.5)
        print('visible')
        sys.stdin.readline()
        os.write(fd,b'\\x03')
        time.sleep(.25)
        os.write(fd,b'\\x03')
        time.sleep(5)
        break
else:
    print('no marker',len(data),[phrase for phrase in ['trust','workspace','writer','error','approval','sign in','resume','update','permission'] if phrase.encode() in data.lower()])
`]);
  try {
    const lines = createInterface({ input: terminal.stdout })[Symbol.asyncIterator]();
    const { value: tty } = await lines.next();
    terminal.stdin.write(marker + '\n');
    await call(handle, { op: 'takeover', tty });
    assert.equal((await lines.next()).value, 'visible');
    await assert.rejects(call(handle, { op: 'submit', id: 'blocked', text: 'held' }), /manual control/);
    await assert.rejects(call(handle, { op: 'takeover', tty }), /unavailable/);
    await whileManual();
    terminal.stdin.end('exit\n');
    const wait = async work => {
      for (let i = 0; i < 1030; i++) {
        const state = await call(handle, { op: 'inspect' });
        if (state.work === work) return state;
        await delay(100);
      }
      throw Error('Timed out waiting for ' + work);
    };
    const state = await wait('manual_ended');
    await assert.rejects(call(handle, { op: 'return', seq: state.latest - 1 }), /unavailable/);
    await call(handle, { op: 'return', seq: state.latest });
    assert.equal((await wait('idle')).conversation, state.conversation);
  } finally { terminal.kill(); }
};
