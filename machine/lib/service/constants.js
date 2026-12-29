'use strict';
const path = require('node:path');
const os = require('node:os');

const COMPARISON_ROLES = new Set(['sub-lead', 'worker', 'verifier']);
const COMPARISON_TMUX_INSTANCE = 'WHEELCHAIR_COMPARISON_INSTANCE';
const COMPARISON_SCOPE_ENTERED = 'wheelchair entered tmux launch';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const DEFAULT_STATE = path.join(os.homedir(), '.local', 'state', 'wheelchair');
const HUB_HEADER = 'x-wheelchair-machine-secret';
const TOKEN_HEADER = 'x-wheelchair-session-token';
const UPLOAD_LIMIT = 25 * 1024 * 1024;
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const PREVIEW_TIMEOUT_MS = 60_000;

const INSTALL_POLL_MS = 1000;
const INSTALL_WAIT_LIMIT_MS = 45000;
module.exports = { ROOT, DEFAULT_STATE, HUB_HEADER, TOKEN_HEADER, UPLOAD_LIMIT, IMAGE_TYPES, COMPARISON_ROLES, COMPARISON_TMUX_INSTANCE, COMPARISON_SCOPE_ENTERED, PREVIEW_TIMEOUT_MS, INSTALL_POLL_MS, INSTALL_WAIT_LIMIT_MS };
