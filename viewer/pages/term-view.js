'use strict';

// Reusable terminal pane. Hosts own the switch placement and status display.
(() => {
  const KEY_GUIDANCE = new Map([
    ['copy_to_chat_and_clear', 'Copy the draft into chat, then clear the terminal composer.'],
    ['owned_draft_pending', 'Wait for the queued message to finish sending before editing the terminal draft.'],
  ]);
  const SEQUENCES = {
    '\r': 'Enter',
    '\n': 'Enter',
    '\x7f': 'BSpace',
    '\b': 'BSpace',
    '\t': 'Tab',
    '\x1b': 'Escape',
    '\x1b[A': 'Up',
    '\x1b[B': 'Down',
    '\x1b[C': 'Right',
    '\x1b[D': 'Left',
    '\x1bOA': 'Up',
    '\x1bOB': 'Down',
    '\x1bOC': 'Right',
    '\x1bOD': 'Left',
    '\x1b[H': 'Home',
    '\x1b[F': 'End',
    '\x1b[3~': 'DC',
    '\x1b[5~': 'PageUp',
    '\x1b[6~': 'PageDown',
    '\x1b[Z': 'BTab',
  };

  // One tmux key name per character. tmux send-keys takes a single key argument here, so
  // a space is `Space` and a semicolon is sent as backslash-semicolon (one argv word), since a bare `;` is tmux's command separator.
  function charKey(char) {
    const code = char.codePointAt(0);
    if (code >= 1 && code <= 26) return `C-${String.fromCharCode(code + 96)}`;
    if (char === ' ') return 'Space';
    if (char === ';') return '\\;';
    return char;
  }

  function keysFor(data) {
    if (SEQUENCES[data]) return [SEQUENCES[data]];
    const keys = [];
    for (const char of data) keys.push(SEQUENCES[char] || charKey(char));
    return keys;
  }

  const mouseReport = /\x1b\[M[\s\S]{3}|\x1b\[<\d+;\d+;\d+[Mm]|\x1b\[\d+;\d+;\d+M|\x1b\[[IO]/g;
  function stripMouseModes(text) {
    return text.replace(/\x1b\[\?([\d;]+)h/g, (sequence, modes) => {
      const kept = modes.split(';').filter(mode => !['1000', '1002', '1003', '1004', '1005', '1006', '1015'].includes(mode));
      return kept.length ? `\x1b[?${kept.join(';')}h` : '';
    });
  }

  function typingId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function mount(container, initial) {
    let options = { ...initial }, term, observer, interval, dataSubscription;
    let generation = 0, active = false, enabled = false, previous = null, polling = false, defaultCursor;
    let sending = Promise.resolve();
    const managed = options.paneField === 'pane';
    const view = managed ? typingId() : null;
    const cleanup = new Set();
    let identity = null, owner = null, acquiring = null, rotating = null;
    let pending = [], batchSeq = 0, draining = null, timer = null;
    let refreshPending = false, echoTimer = null, lagTimer = null, lastPoll = -Infinity;
    let paneRequest = null, suspended = false, reachable = false;
    const encoder = new TextEncoder();
    const REQUEST_TIMEOUT = 5000;
    const DISCONNECTED = 'Connection lost. Turn Typing on again after reconnecting.';
    const common = (op, own = owner) => ({ op, ...own });
    const samePane = (left, right) => left && right && left.epoch === right.epoch
      && left.session_instance === right.session_instance && left.pane_generation === right.pane_generation;
    const confirmsOwner = (input, state) => samePane(input, state) && state.state === 'owned'
      && Number.isSafeInteger(state.revision) && state.revision >= input.revision;
    const lossMessage = state => state === 'expired' ? 'Typing timed out. Turn it on to send keys.'
      : 'Typing control changed. Turn it on again to send keys.';
    const definiteLoss = error => ['typing_expired', 'typing_not_owner', 'typing_stale'].includes(error.code);
    async function operation(payload, base = options.base, keepalive = false) {
      const response = await fetch(`${base}/typing`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT), keepalive,
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(body.error || `typing ${response.status}`);
        error.code = body.code;
        error.guidance = body.guidance;
        error.typing = body.typing;
        throw error;
      }
      return body.typing;
    }
    function showGuidance(message) {
      keyGuidance = message;
      updateGuidance();
    }
    function clearPending() {
      pending = [];
      clearTimeout(timer);
      timer = null;
    }
    function refresh() {
      if (!active || suspended) return;
      if (polling) refreshPending = true;
      else poll();
    }
    function finishCleanup(attempt) {
      if (!cleanup.delete(attempt)) return;
      if (active && options.base === attempt.base) {
        if ([CANCELING, CLEANUP_UNCERTAIN].includes(keyGuidance) && ![...cleanup].some(item => item.base === attempt.base)) {
          showGuidance('Typing control was released. Turn it on again to send keys.');
        }
        refresh();
      }
    }
    const CANCELING = 'Canceling Typing control.';
    const CLEANUP_UNCERTAIN = 'Could not confirm Typing was released. Reconnecting will check control again.';
    function settled(attempt, state, scoped) {
      if (!state || typeof state.epoch !== 'string' || typeof state.session_instance !== 'string'
        || !Number.isSafeInteger(state.pane_generation) || !Number.isSafeInteger(state.revision)) return false;
      if (!samePane(attempt.input, state)) return true;
      // The old revision can still admit an acquire (or a rotation). Merely
      // observing a free pane at that revision does not fence the request.
      const gone = state.state === 'idle' || state.state === 'expired' || (scoped && state.state === 'busy');
      return gone && (attempt.cancel ? state.revision > attempt.input.revision : state.revision >= attempt.input.revision);
    }
    const releasePayload = attempt => ({
      ...common('release', attempt.input), ...(attempt.cancel && { cancel: true }),
    });
    async function retryCleanup(attempt) {
      if (attempt.running || !cleanup.has(attempt)) return;
      attempt.running = true;
      try {
        for (const delay of [0, 150, 600]) {
          if (delay) await new Promise(resolve => setTimeout(resolve, delay));
          if (!cleanup.has(attempt)) return;
          try {
            attempt.releasing = true;
            const reply = await operation(releasePayload(attempt), attempt.base, true);
            if (samePane(attempt.input, reply) && ['idle', 'busy', 'expired'].includes(reply.state)) {
              finishCleanup(attempt);
              return;
            }
          } catch (error) {
            if (settled(attempt, error.typing, true)) { finishCleanup(attempt); return; }
          } finally { attempt.releasing = false; }
          try {
            const state = await operation(common('status', attempt.input), attempt.base);
            if (settled(attempt, state, true)) { finishCleanup(attempt); return; }
          } catch (error) {
            if (settled(attempt, error.typing, true)) { finishCleanup(attempt); return; }
          }
        }
        if (cleanup.has(attempt) && active && options.base === attempt.base) {
          showGuidance(CLEANUP_UNCERTAIN);
          refresh();
        }
      } finally { attempt.running = false; }
    }
    function retire(attempt, cancel = true) {
      if (!attempt) return;
      const item = { ...attempt, cancel };
      cleanup.add(item);
      void retryCleanup(item);
    }
    function release() {
      retire(acquiring);
      retire(rotating);
      if (owner) retire({ base: options.base, input: owner }, false);
      owner = null;
      acquiring = null;
      rotating = null;
      draining = null;
      clearPending();
      clearTimeout(echoTimer);
      clearTimeout(lagTimer);
      echoTimer = lagTimer = null;
    }
    function loseOwner(message) {
      release();
      identity = null;
      setTyping(false);
      showGuidance(message);
    }
    function requestEcho() {
      if (!active || suspended) return;
      if (!echoTimer) {
        echoTimer = setTimeout(() => {
          echoTimer = null;
          refresh();
        }, Math.max(0, 50 - (performance.now() - lastPoll)));
      }
      clearTimeout(lagTimer);
      lagTimer = setTimeout(() => { if (owner && enabled) refresh(); }, 250);
    }
    function takeBatch() {
      const entries = [];
      let bytes = 0;
      while (pending.length && entries.length < 64) {
        const item = pending[0];
        if (item.text === undefined) {
          entries.push(pending.shift());
          continue;
        }
        let length = 0;
        for (const char of item.text) {
          const size = encoder.encode(char).length;
          if (bytes + size > 4096) break;
          bytes += size;
          length += char.length;
        }
        if (!length) break;
        entries.push({ text: item.text.slice(0, length) });
        item.text = item.text.slice(length);
        if (!item.text) pending.shift();
      }
      return entries;
    }
    async function sendManaged(op, payload) {
      const current = owner, base = options.base;
      const flight = {};
      draining = flight;
      try {
        const state = await operation({ ...common(op, current), seq: ++batchSeq, ...payload }, base);
        if (draining !== flight) return;
        if (!confirmsOwner(current, state) || state.revision !== current.revision) throw new Error('unconfirmed typing response');
        showGuidance('');
        requestEcho();
      } catch (error) {
        if (draining !== flight) return;
        clearPending();
        if (definiteLoss(error)) {
          loseOwner(lossMessage(error.code === 'typing_expired' ? 'expired' : null));
          refresh();
          return;
        }
        showGuidance(error.guidance || 'The send may have reached the terminal. Unsent keys were discarded.');
        const next = { ...current, generation: typingId() };
        const attempt = { base, input: next };
        rotating = attempt;
        try {
          const state = await operation({ ...common('rotate', current), next_generation: next.generation }, base);
          if (rotating !== attempt) return;
          if (!confirmsOwner(next, state)) throw new Error('unconfirmed rotation');
          rotating = null;
          owner = { ...next, revision: state.revision };
          batchSeq = 0;
          if (!error.guidance) showGuidance('The send may have reached the terminal. Unsent keys were discarded. Typing is ready again.');
          requestEcho();
        } catch {
          if (rotating !== attempt) return;
          loseOwner(error.guidance || 'The send may have reached the terminal. Turn Typing on again to send keys.');
          refresh();
        }
      } finally {
        if (draining === flight) {
          draining = null;
          if (pending.length) drain();
        }
      }
    }
    function drain() {
      timer = null;
      if (draining || !owner || !enabled || !pending.length) return;
      void sendManaged('batch', { entries: takeBatch() });
    }
    function enqueue(entry) {
      if (!owner || !enabled || rotating) return;
      const last = pending.at(-1);
      if (entry.text !== undefined && last?.text !== undefined) last.text += entry.text;
      else pending.push(entry);
      if (!draining && !timer) timer = setTimeout(drain, 10);
    }
    async function acquire() {
      const base = options.base;
      const unsettled = [...cleanup].filter(attempt => attempt.base === base);
      if (unsettled.length) {
        showGuidance('Checking that previous Typing control was released. Turn Typing on again when ready.');
        for (const attempt of unsettled) void retryCleanup(attempt);
        refresh();
        return;
      }
      if (!identity || !active || suspended || !navigator.onLine) {
        showGuidance('Terminal is not ready for Typing.');
        refresh();
        return;
      }
      const { session_instance, pane_generation, epoch, revision } = identity;
      const candidate = { session_instance, pane_generation, epoch, revision, view, generation: typingId() };
      const attempt = { base, input: candidate };
      acquiring = attempt;
      showGuidance('Requesting Typing control. Choose View only to cancel.');
      try {
        const state = await operation(common('acquire', candidate), base);
        if (acquiring !== attempt) return;
        if (!confirmsOwner(candidate, state)) throw new Error('unconfirmed acquisition');
        acquiring = null;
        owner = { ...candidate, revision: state.revision };
        batchSeq = 0;
        showGuidance('');
        setTyping(true);
      } catch {
        if (acquiring !== attempt) return;
        loseOwner('Could not confirm Typing control. Turn it on again after it is released.');
        refresh();
      }
    }
    let writeSeq = 0;
    let lastLines = null;
    let displayedFrame = { permission_prompt: null, interrupt: null, owned_draft: null, writeSeq: 0 };
    let keyGuidance = '', guidanceRevision = 0;
    const SAFE_NAV_KEYS = new Set([
      'Left', 'Right', 'Up', 'Down',
      'Home', 'End',
      'PageUp', 'PageDown', 'PPage', 'NPage',
      'BLeft', 'BRight',
    ]);
    const PROMPT_ACTION_KEYS = new Set(['Enter', 'C-m', 'KP_Enter', 'Escape', 'Tab', 'Space', 'y', 'n', 'C-c']);
    const INTERRUPT_KEYS = new Set(['Escape', 'C-c']);
    const stripAnsi = line => line.replace(/\x1b\[[0-9;:]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
    const switchEl = document.createElement('button');
    switchEl.type = 'button';
    switchEl.className = 'tv-switch';
    const notice = document.createElement('div');
    notice.className = 'tv-notice';
    const guidanceEl = document.createElement('div');
    guidanceEl.className = 'tv-notice tv-guidance';
    guidanceEl.setAttribute('role', 'status');
    guidanceEl.hidden = true;
    const host = document.createElement('div');
    host.className = 'tv-host';
    const keys = document.createElement('div');
    keys.className = 'tv-keys';
    keys.setAttribute('aria-label', 'Keys');
    for (const [key, label] of [['Escape', 'Esc'], ['Tab', 'Tab'], ['C-c', 'Ctrl-C'], ['Left', '←'], ['Up', '↑'], ['Down', '↓'], ['Right', '→'], ['Enter', 'Enter']]) {
      const button = document.createElement('button');
      button.type = 'button'; button.dataset.key = key; button.textContent = label;
      if (['Left', 'Up', 'Down', 'Right'].includes(key)) button.setAttribute('aria-label', key);
      keys.append(button);
    }
    const back = document.createElement('button');
    back.type = 'button'; back.className = 'tv-back'; back.dataset.back = 'model_picker'; back.textContent = 'Back'; back.hidden = true;
    const isPicker = prompt => Boolean(prompt && prompt.scope === 'model_picker');
    // The machine labels the recognized picker action `Back` and carries it as action `cancel` with the
    // picker's full identity. Anything less is not a Back this page may offer or send.
    const isBackAction = prompt => isPicker(prompt) && prompt.label === 'Back' && prompt.action === 'cancel'
      && typeof prompt.id === 'string' && prompt.id !== ''
      && Number.isInteger(prompt.epoch) && Number.isInteger(prompt.action_row) && Number.isInteger(prompt.pane_generation);
    function updateGuidance() {
      back.hidden = !isBackAction(displayedFrame.permission_prompt);
      let text = keyGuidance;
      if (!text && displayedFrame.owned_draft && !(managed && enabled)) {
        text = displayedFrame.owned_draft.guidance || 'Delivery of a queued message must settle before editing.';
      }
      guidanceEl.textContent = KEY_GUIDANCE.get(text) ?? text;
      guidanceEl.hidden = !text;
    }
    function promptActionRow(prompt) {
      if (!prompt) return null;
      if (typeof prompt.action_line === 'number') return prompt.action_line;
      if (typeof prompt.action_row === 'number') return prompt.action_row;
      return null;
    }
    function locatePromptBufferRows(lines, prompt) {
      const actionLine = promptActionRow(prompt);
      if (actionLine === null) return null;
      if (!term || !Array.isArray(lines) || actionLine < 0 || actionLine >= lines.length) {
        return { invalid: true, startRow: -1, endRow: -1, actionText: '' };
      }
      const expectedText = stripAnsi(lines[actionLine]).trimEnd();
      const buf = term.buffer.active;
      const lastWritten = Math.min(buf.length - 1, buf.baseY + buf.cursorY);
      const logicalLines = [];
      for (let y = 0; y <= lastWritten; y++) {
        const line = buf.getLine(y);
        if (!line) continue;
        const text = line.translateToString(true);
        if (line.isWrapped && logicalLines.length > 0) {
          const prev = logicalLines[logicalLines.length - 1];
          prev.endRow = y;
          prev.text += text;
        } else {
          logicalLines.push({ startRow: y, endRow: y, text });
        }
      }
      const trimmed = Math.max(0, lines.length - logicalLines.length);
      const idx = actionLine - trimmed;
      if (idx < 0 || idx >= logicalLines.length) {
        return { invalid: true, startRow: -1, endRow: -1, actionText: expectedText };
      }
      const entry = logicalLines[idx];
      if (expectedText && entry.text.trimEnd() !== expectedText) {
        return { invalid: true, startRow: -1, endRow: -1, actionText: expectedText };
      }
      return { invalid: false, startRow: entry.startRow, endRow: entry.endRow, actionText: expectedText };
    }
    function isPromptActionKey(key, prompt) {
      if (PROMPT_ACTION_KEYS.has(key)) return true;
      if (Array.isArray(prompt?.action_keys) && prompt.action_keys.includes(key)) return true;
      if (prompt?.action_keys && typeof prompt.action_keys === 'object' && !Array.isArray(prompt.action_keys)) {
        const mapped = prompt.action_keys[prompt.action];
        if (Array.isArray(mapped) && mapped.includes(key)) return true;
      }
      return false;
    }
    function sanitizePromptPayload(prompt) {
      if (!prompt) return null;
      const copy = { ...prompt };
      delete copy._location;
      return copy;
    }
    function isPromptActionVisible(prompt) {
      if (!prompt) return false;
      if (prompt.action_visible === false) return false;
      const actionLine = promptActionRow(prompt);
      if (actionLine === null) return true;
      if (!term) return false;
      const loc = prompt._location;
      if (!loc || loc.invalid) return false;
      const buf = term.buffer.active;
      const viewTop = buf.viewportY;
      const viewBottom = buf.viewportY + term.rows - 1;
      if (loc.startRow < viewTop || loc.endRow > viewBottom) return false;
      if (loc.actionText) {
        let rendered = '';
        for (let y = loc.startRow; y <= loc.endRow; y++) {
          const line = buf.getLine(y);
          if (!line) return false;
          rendered += line.translateToString(true);
        }
        if (rendered.trimEnd() !== loc.actionText) return false;
      }
      return true;
    }
    function setTyping(value) {
      enabled = !!value && active;
      if (!enabled) { generation++; keyGuidance = ''; }
      switchEl.textContent = enabled ? 'Typing' : 'View only';
      switchEl.setAttribute('aria-pressed', String(enabled));
      container.classList.toggle('tv-typing', enabled);
      notice.textContent = enabled ? `Keys and pastes go straight to ${options.label}.` : '';
      if (enabled && managed) notice.textContent += ' Typing pauses queued chat. Leaving Typing resumes it when safe. Typing times out after two minutes of inactivity.';
      notice.hidden = !enabled;
      updateGuidance();
      if (term) {
        if (enabled) {
          // The terminal stays dark in every theme, so the page's --warn would be unreadable here.
          term.options.theme = { ...term.options.theme, cursor: '#d9a441' };
        } else {
          term.options.theme = { ...term.options.theme, cursor: defaultCursor };
        }
        term.write(enabled ? '\x1b[?25h' : '\x1b[?25l');
        if (enabled) term.focus();
      }
    }
    function sendKey(key) {
      const sentGuidanceRevision = ++guidanceRevision;
      if (managed) { enqueue({ key }); return; }
      const queuedGeneration = generation;
      const base = options.base;
      const activePrompt = displayedFrame.permission_prompt;
      const activeInterrupt = displayedFrame.interrupt;
      let capturedPrompt = null;
      let capturedInterrupt = null;
      if (activePrompt) {
        if (isPicker(activePrompt) && !SAFE_NAV_KEYS.has(key)) {
          // The picker takes only its labeled Back (Escape) with the picker's identity; every other key is refused here.
          if (!isBackAction(activePrompt)) {
            keyGuidance = 'Back is not available for this model picker yet. Look at the terminal again in a moment.';
            updateGuidance();
            return;
          }
          if (key !== 'Escape') {
            keyGuidance = 'The model picker only accepts Back. Choose Back to close it.';
            updateGuidance();
            return;
          }
          if (!isPromptActionVisible(activePrompt)) {
            keyGuidance = 'The Back line of the model picker is not in view. Scroll the terminal down to the bottom of the picker, then choose Back.';
            updateGuidance();
            if (active) options.onStatus('picker Back offscreen', false);
            return;
          }
          capturedPrompt = sanitizePromptPayload(activePrompt);
        } else if (!SAFE_NAV_KEYS.has(key) && isPromptActionKey(key, activePrompt)) {
          if (!isPromptActionVisible(activePrompt)) {
            keyGuidance = 'Scroll the permission prompt action into view before confirming.';
            updateGuidance();
            if (active) options.onStatus('prompt action offscreen', false);
            return;
          }
          capturedPrompt = sanitizePromptPayload(activePrompt);
        }
      } else if (INTERRUPT_KEYS.has(key) && activeInterrupt) {
        capturedInterrupt = { ...activeInterrupt };
      }
      sending = sending.then(async () => {
        if (!active || !enabled || queuedGeneration !== generation) return;
        try {
          const payload = { keys: key };
          if (capturedPrompt) payload.permission_prompt = capturedPrompt;
          else if (capturedInterrupt) payload.interrupt = capturedInterrupt;
          const response = await fetch(`${base}/keys`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
          if (!response.ok) {
            const errBody = await response.json().catch(() => ({}));
            if (errBody.guidance && queuedGeneration === generation) {
              keyGuidance = errBody.guidance;
              updateGuidance();
            }
            throw new Error(errBody.error || `keys ${response.status}`);
          }
          if (keyGuidance && guidanceRevision === sentGuidanceRevision && queuedGeneration === generation) {
            keyGuidance = '';
            updateGuidance();
          }
        } catch (failure) {
          if (queuedGeneration === generation) {
            generation++;
            if (active) options.onStatus(`send failed: ${failure.message}`, false);
          }
        }
      });
    }
    function onData(data) {
      if (!enabled) return;
      data = data.replace(mouseReport, '');
      if (!data) return;
      if (!managed) { for (const key of keysFor(data)) sendKey(key); return; }
      if (SEQUENCES[data]) { enqueue({ key: SEQUENCES[data] }); return; }
      for (const char of data) {
        const code = char.codePointAt(0);
        if (SEQUENCES[char]) enqueue({ key: SEQUENCES[char] });
        else if (code >= 1 && code <= 26) enqueue({ key: `C-${String.fromCharCode(code + 96)}` });
        else if (code === 0) enqueue({ key: 'C-@' });
        else if (code >= 28 && code <= 31) enqueue({ key: `C-${String.fromCharCode(code + 64)}` });
        else if (code >= 32 && code !== 127) enqueue({ text: char });
      }
    }
    const onSwitch = () => {
      if (!managed) setTyping(!enabled);
      else if (enabled || acquiring) {
        const pendingAcquire = Boolean(acquiring);
        release();
        identity = null;
        setTyping(false);
        if (pendingAcquire) showGuidance(CANCELING);
        refresh();
      } else void acquire();
    };
    const onBack = () => {
      guidanceRevision++;
      if (!enabled) { keyGuidance = 'Turn on Typing, then choose Back to close the model picker.'; updateGuidance(); return; }
      if (managed) {
        const prompt = displayedFrame.permission_prompt;
        if (!isBackAction(prompt) || !isPromptActionVisible(prompt)) { keyGuidance = 'Scroll the model picker Back action into view first.'; updateGuidance(); return; }
        // Preserve ordering with pending raw input before the scoped action.
        if (pending.length || draining) { keyGuidance = 'Wait for pending keys before choosing Back.'; updateGuidance(); return; }
        void sendManaged('action', { keys: 'Escape', permission_prompt: sanitizePromptPayload(prompt) });
      } else sendKey('Escape');
      term.focus();
    };
    back.addEventListener('click', onBack);
    const onKeys = event => {
      const button = event.target.closest('button[data-key]');
      if (button && enabled) { sendKey(button.dataset.key); term.focus(); }
    };
    switchEl.addEventListener('click', onSwitch);
    keys.addEventListener('click', onKeys);
    function resize() {
      if (!active || !term) return;
      const screen = host.querySelector('.xterm-screen');
      if (!screen) return;
      const cellHeight = screen.getBoundingClientRect().height / term.rows;
      const style = getComputedStyle(host);
      const height = host.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
      const rows = cellHeight ? Math.max(1, Math.floor(height / cellHeight)) : 24;
      if (rows !== term.rows) { term.resize(term.cols, rows); previous = null; }
    }
    async function poll() {
      if (polling || !active || suspended || (managed && !navigator.onLine)) return;
      polling = true;
      lastPoll = performance.now();
      // Typing changes must not invalidate reads; lifecycle is tracked separately.
      const currentTerm = term, polledOwner = owner;
      const polledCleanup = [...cleanup].filter(attempt => attempt.base === options.base);
      const controller = managed ? new AbortController() : null;
      const timeout = controller && setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
      paneRequest = controller;
      try {
        const params = new URLSearchParams();
        if (options.history) params.set('history', options.history);
        if (managed && owner) { params.set('typing_view', view); params.set('typing_generation', owner.generation); }
        const response = await fetch(`${options.base}/pane${params.size ? `?${params}` : ''}`, { signal: controller?.signal });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || String(response.status));
        }
        const body = await response.json();
        if (!active || suspended || controller?.signal.aborted || currentTerm !== term) return;
        if (managed) {
          for (const attempt of polledCleanup) {
            if (settled(attempt, body.typing, false)) finishCleanup(attempt);
          }
          if (!reachable) {
            reachable = true;
            for (const attempt of cleanup) void retryCleanup(attempt);
          }
          if (polledOwner === owner && !rotating) {
            identity = body.typing || null;
            if (owner && (!samePane(owner, identity) || identity.state !== 'owned' || identity.revision !== owner.revision)) {
              const message = lossMessage(identity?.state);
              loseOwner(message);
            }
          }
        }
        const pane = stripMouseModes(String(body[options.paneField] ?? ''));
        const nextFrame = {
          permission_prompt: body.permission_prompt && typeof body.permission_prompt === 'object' ? body.permission_prompt : null,
          interrupt: body.interrupt && typeof body.interrupt === 'object' ? body.interrupt : null,
          owned_draft: body.owned_draft && typeof body.owned_draft === 'object' ? body.owned_draft : (body.owned_draft === true ? { owned: true } : null),
        };
        options.onStatus('live', true);
        if (pane !== previous) {
          const frameSeq = ++writeSeq;
          previous = pane;
          const lines = pane.replace(/\n$/, '').split('\n');
          lastLines = lines;
          const cols = Math.max(80, ...lines.map(line => stripAnsi(line).length));
          const buffer = term.buffer.active;
          const distance = buffer.baseY - buffer.viewportY;
          if (cols !== term.cols) term.resize(cols, term.rows);
          // Clear screen and scrollback in one write, preserving the viewport in its callback.
          term.write(`\x1b[0m\x1b[3J\x1b[2J\x1b[H${lines.join('\r\n')}\x1b[0m${enabled ? '\x1b[?25h' : '\x1b[?25l'}`,  () => {
            if (!active || currentTerm !== term) return;
            if (distance > 0) term.scrollToLine(Math.max(0, term.buffer.active.baseY - distance));
            else term.scrollToBottom();
            if (frameSeq >= displayedFrame.writeSeq) {
              if (nextFrame.permission_prompt) {
                nextFrame.permission_prompt = {
                  ...nextFrame.permission_prompt,
                  _location: locatePromptBufferRows(lines, nextFrame.permission_prompt),
                };
              }
              displayedFrame = { ...nextFrame, writeSeq: frameSeq };
              updateGuidance();
            }
          });
        } else {
          const frameSeq = writeSeq;
          const linesForFrame = lastLines;
          term.write('', () => {
            if (!active || currentTerm !== term) return;
            if (frameSeq === writeSeq && frameSeq >= displayedFrame.writeSeq) {
              if (nextFrame.permission_prompt) {
                nextFrame.permission_prompt = {
                  ...nextFrame.permission_prompt,
                  _location: locatePromptBufferRows(linesForFrame, nextFrame.permission_prompt),
                };
              }
              displayedFrame = { ...nextFrame, writeSeq: frameSeq };
              updateGuidance();
            }
          });
        }
      } catch (failure) {
        if (!active || suspended || currentTerm !== term) return;
        const message = `unreachable: ${failure.message}`;
        if (managed) {
          reachable = false;
          identity = null;
          if (owner || acquiring) loseOwner(draining ? `A send may have reached the terminal. ${DISCONNECTED}` : DISCONNECTED);
        }
        options.onStatus(message, false);
        if (previous !== message) { previous = message; term.write(`\x1b[3J\x1b[2J\x1b[H${message}${enabled ? '\x1b[?25h' : '\x1b[?25l'}`); }
      } finally {
        clearTimeout(timeout);
        paneRequest = null;
        polling = false;
        if (refreshPending) { refreshPending = false; poll(); }
      }
    }
    function start() {
      active = true; previous = null; writeSeq = 0; lastLines = null; keyGuidance = '';
      displayedFrame = { permission_prompt: null, interrupt: null, owned_draft: null, writeSeq: 0 };
      container.classList.add('tv-view');
      container.append(notice, guidanceEl, back, host, keys);
      term = new window.Terminal({ fontSize: 13, cols: 80, rows: 24, scrollback: 2000, cursorBlink: false, convertEol: false,
        theme: { background: '#0c0e10', foreground: '#e6e8ec', cursor: '#e6e8ec' } });
      term.open(host);
      defaultCursor = term.options.theme.cursor;
      dataSubscription = term.onData(onData);
      setTyping(false);
      resize();
      observer = new ResizeObserver(resize); observer.observe(host);
      options.onStatus('connecting', false);
      refresh(); interval = window.wcPoller(poll, 1000);
    }
    function stop() {
      if (managed) release();
      paneRequest?.abort();
      identity = null; reachable = false; refreshPending = false;
      active = false; enabled = false; generation++; writeSeq = 0; lastLines = null; keyGuidance = '';
      displayedFrame = { permission_prompt: null, interrupt: null, owned_draft: null, writeSeq: 0 };
      interval.stop(); observer.disconnect(); dataSubscription.dispose(); term.dispose();
      notice.remove(); guidanceEl.remove(); back.remove(); host.remove(); keys.remove();
      container.classList.remove('tv-view', 'tv-typing');
    }
    function offline() {
      if (!active) return;
      paneRequest?.abort();
      reachable = false;
      identity = null;
      if (owner || acquiring) loseOwner(draining ? `A send may have reached the terminal. ${DISCONNECTED}` : DISCONNECTED);
    }
    function online() {
      for (const attempt of cleanup) void retryCleanup(attempt);
      refresh();
    }
    function pageHide() {
      suspended = true;
      offline();
      // Timers may stop when the page goes away. Send any release currently
      // between attempts as a keepalive before returning from pagehide.
      for (const attempt of cleanup) {
        if (!attempt.releasing) {
          operation(releasePayload(attempt), attempt.base, true).then(reply => {
            if (samePane(attempt.input, reply) && ['idle', 'busy', 'expired'].includes(reply.state)) finishCleanup(attempt);
          }).catch(() => {});
        }
      }
    }
    function pageShow() {
      if (!suspended) return;
      suspended = false;
      online();
    }
    if (managed) {
      window.addEventListener('offline', offline);
      window.addEventListener('online', online);
      window.addEventListener('pagehide', pageHide);
      window.addEventListener('pageshow', pageShow);
    }
    start();
    return {
      switchEl, setTyping, typing: () => enabled,
      retarget(next) { stop(); options = { ...options, ...next }; start(); },
      focus() { if (active) term.focus(); },
      destroy() {
        if (!active) return;
        stop();
        window.removeEventListener('offline', offline);
        window.removeEventListener('online', online);
        window.removeEventListener('pagehide', pageHide);
        window.removeEventListener('pageshow', pageShow);
        switchEl.removeEventListener('click', onSwitch);
        keys.removeEventListener('click', onKeys);
        back.removeEventListener('click', onBack);
        switchEl.remove();
      },
      _onDataForTest: onData,
    };
  }
  window.TermView = { mount };
})();
