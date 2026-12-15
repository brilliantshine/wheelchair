'use strict';

const { execFile } = require('node:child_process');
const { access, readFile, realpath } = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { promisify } = require('node:util');
const { piVersionStatus } = require('../../../connectors/pi/machine');

async function installedEditor() {
  try {
    let executable;
    for (const dir of (process.env.PATH || '').split(path.delimiter)) {
      const candidate = path.resolve(dir, 'pi');
      try { await access(candidate, constants.X_OK); } catch { continue; }
      executable = await realpath(candidate);
      break;
    }
    if (!executable) throw new Error('pi is missing from PATH');
    let root = path.dirname(executable);
    while (true) {
      let metadata;
      try {
        metadata = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (metadata?.name === '@earendil-works/pi-coding-agent') break;
      if (root === path.dirname(root)) throw new Error(`Pi package root missing above ${executable}`);
      root = path.dirname(root);
    }
    const { stdout } = await promisify(execFile)(executable, ['--version'], { timeout: 5000 });
    const version = stdout.trim().replace(/^v/, '');
    const status = piVersionStatus(version, { logged_in: true });
    if (status.tool_observation !== 'ready') throw new Error(`unsupported Pi version ${version || '(unknown)'}`);
    const modulePath = path.join(root, 'node_modules/@earendil-works/pi-tui/dist/components/editor.js');
    const { Editor } = await import(pathToFileURL(modulePath));
    if (typeof Editor !== 'function') throw new Error(`Editor export missing in ${modulePath}`);
    return Editor;
  } catch (error) {
    throw new Error(`real Pi editor coverage is blocked: ${error.message}`, { cause: error });
  }
}

let editor;
async function piEditorSubmit(payload) {
  const Editor = await (editor ||= installedEditor());
  const input = new Editor({ requestRender() {} }, {});
  let submitted;
  input.onSubmit = text => { submitted = text.trim(); };
  // machine/service.js uses tmux paste-buffer -p without -r.
  input.handleInput('\x1b[200~' + payload.replace(/\n/g, '\r') + '\x1b[201~');
  input.handleInput('\r');
  if (submitted === undefined) throw new Error('real Pi editor coverage is blocked: Enter did not submit');
  return submitted;
}

module.exports = { piEditorSubmit };
