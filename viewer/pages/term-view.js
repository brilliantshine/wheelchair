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

  function mount(container, initial) {
    let options = { ...initial }, term, observer, interval, dataSubscription;
    let generation = 0, active = false, enabled = false, previous = null, polling = false, defaultCursor;
    let sending = Promise.resolve();
    const managed = options.paneField === 'pane';
    const view = crypto.randomUUID();
    let identity = null, owner = null, acquiring = false, pending = [], batchSeq = 0, draining = null, timer = null;
    let refreshPending = false, echoTimer = null;
    const encoder = new TextEncoder();
    const common = (op, own = owner) => ({ op, ...own });
    async function operation(payload, base = options.base) {
      const response = await fetch(`${base}/typing`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { const error = new Error(body.error || `typing ${response.status}`); error.code = body.code; error.guidance = body.guidance; throw error; }
      return body.typing;
    }
    function clearPending() { pending = []; clearTimeout(timer); timer = null; }
    function loseOwner(message) {
      const old = owner; owner = null; identity = null; clearPending(); if (old) operation(common('release', old)).catch(() => {}); setTyping(false); keyGuidance = message; updateGuidance(); options.onStatus(message, false);
      if (active) { if (polling) refreshPending = true; else poll(); }
    }
    function requestEcho() {
      if (!active) return;
      if (polling) refreshPending = true; else poll();
      clearTimeout(echoTimer); echoTimer = setTimeout(() => { if (active && enabled) { if (polling) refreshPending = true; else poll(); } }, 250);
    }
    async function drain() {
      timer = null;
      if (draining || !owner || !enabled || !pending.length) return;
      const current = owner, version = generation;
      const entries = []; let bytes = 0;
      while (pending.length && entries.length < 64) {
        const item = pending[0];
        if (item.text !== undefined) {
          let part = '';
          for (const ch of item.text) { const size = encoder.encode(ch).length; if (bytes + size > 4096) break; bytes += size; part += ch; }
          if (!part) break;
          entries.push({ text: part }); item.text = item.text.slice(part.length); if (!item.text) pending.shift();
        } else { entries.push(pending.shift()); }
      }
      const flight = {}; draining = flight;
      try {
        await operation({ ...common('batch', current), seq: ++batchSeq, entries });
        if (active && version === generation && owner === current) requestEcho();
      } catch (error) {
        if (active && version === generation && owner === current) {
          clearPending();
          if (['typing_expired', 'typing_not_owner', 'typing_stale'].includes(error.code)) {
            loseOwner(error.code === 'typing_expired' ? 'Typing timed out. Turn it on to send keys.' : 'Typing control changed. Turn it on again to send keys.');
          } else {
            keyGuidance = error.guidance || 'The send may have reached the terminal. Unsent keys were discarded.'; updateGuidance();
            const next = crypto.randomUUID();
            try {
              const state = await operation({ ...common('rotate', current), next_generation: next });
              if (version === generation && owner === current) { owner = { ...current, generation: next, revision: state.revision }; batchSeq = 0; clearPending(); options.onStatus('Send uncertain; typing is ready again.', false); }
            } catch { if (version === generation && owner === current) loseOwner('Send uncertain. Turn Typing on again to send keys.'); }
          }
        }
      } finally { if (draining === flight) { draining = null; if (pending.length && enabled && owner) drain(); } }
    }
    function enqueue(entry) {
      if (!owner || !enabled) return;
      const last = pending[pending.length - 1];
      if (entry.text !== undefined && last?.text !== undefined) last.text += entry.text; else pending.push(entry);
      if (!draining && !timer) timer = setTimeout(drain, 10);
    }
    async function acquire() {
      if (!identity || !active) { keyGuidance = 'Terminal is not ready for Typing.'; updateGuidance(); return; }
      const version = ++generation, base = options.base; acquiring = true;
      const candidate = { session_instance: identity.session_instance, pane_generation: identity.pane_generation, epoch: identity.epoch, revision: identity.revision, view, generation: crypto.randomUUID() };
      try {
        const state = await operation(common('acquire', candidate), base);
        candidate.revision = state.revision;
        if (!active || version !== generation) { operation(common('release', candidate), base).catch(() => {}); return; }
        owner = candidate; batchSeq = 0; setTyping(true);
      } catch (error) { if (active && version === generation) { loseOwner('Could not confirm Typing control. Refresh and turn it on again.'); poll(); } } finally { if (version === generation) acquiring = false; }
    }
    function release() {
      const old = owner, base = options.base; owner = null; draining = null; clearPending();
      if (old) operation(common('release', old), base).catch(() => {});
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
      if (!text && displayedFrame.owned_draft) {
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
      notice.textContent = enabled ? `Keys and pastes go straight to ${options.label}. Typing pauses queued chat; leaving Typing resumes it when safe. Typing times out after two minutes of inactivity.` : '';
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
    const onSwitch = () => { if (!managed) setTyping(!enabled); else if (enabled || acquiring) { acquiring = false; release(); setTyping(false); } else acquire(); };
    const onBack = () => {
      guidanceRevision++;
      if (!enabled) { keyGuidance = 'Turn on Typing, then choose Back to close the model picker.'; updateGuidance(); return; }
      if (managed) {
        const prompt = displayedFrame.permission_prompt;
        if (!isBackAction(prompt) || !isPromptActionVisible(prompt)) { keyGuidance = 'Scroll the model picker Back action into view first.'; updateGuidance(); return; }
        // Preserve ordering with pending raw input before the scoped action.
        if (pending.length || draining) { keyGuidance = 'Wait for pending keys before choosing Back.'; updateGuidance(); return; }
        const current = owner, version = generation;
        const flight = {}; draining = flight;
        operation({ ...common('action', current), seq: ++batchSeq, keys: 'Escape', permission_prompt: sanitizePromptPayload(prompt) }).then(() => requestEcho()).catch(error => {
          if (version === generation && owner === current) loseOwner(error.guidance || 'Action failed. Turn Typing on again.');
        }).finally(() => { if (draining === flight) { draining = null; if (pending.length) drain(); } });
      } else sendKey('Escape'); term.focus();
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
      if (polling || !active) return;
      polling = true;
      // Typing changes must not invalidate reads; lifecycle is tracked separately.
      const currentTerm = term, polledOwner = owner;
      try {
        const params = new URLSearchParams();
        if (options.history) params.set('history', options.history);
        if (managed && owner) { params.set('typing_view', view); params.set('typing_generation', owner.generation); }
        const response = await fetch(`${options.base}/pane${params.size ? `?${params}` : ''}`);
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || String(response.status));
        }
        const body = await response.json();
        if (!active || currentTerm !== term) return;
        if (managed) {
          if (polledOwner === owner) identity = body.typing || null;
          if (owner && owner === polledOwner && (!identity || identity.state !== 'owned' || identity.epoch !== owner.epoch || identity.session_instance !== owner.session_instance || identity.pane_generation !== owner.pane_generation)) {
            loseOwner(identity?.state === 'expired' ? 'Typing timed out. Turn it on to send keys.' : 'Typing control changed. Turn it on again to send keys.');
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
        if (!active || currentTerm !== term) return;
        const message = `unreachable: ${failure.message}`;
        if (managed && owner) loseOwner('Connection lost. Turn Typing on again after reconnecting.');
        options.onStatus(message, false);
        if (previous !== message) { previous = message; term.write(`\x1b[3J\x1b[2J\x1b[H${message}${enabled ? '\x1b[?25h' : '\x1b[?25l'}`); }
      } finally { if (currentTerm === term) { polling = false; if (refreshPending) { refreshPending = false; poll(); } } }
    }
    function start() {
      active = true; previous = null; polling = false; writeSeq = 0; lastLines = null; keyGuidance = '';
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
      poll(); interval = window.wcPoller(poll, 1000);
    }
    function stop() {
      if (managed) release(); acquiring = false; clearTimeout(echoTimer); identity = null; refreshPending = false;
      active = false; enabled = false; generation++; writeSeq = 0; lastLines = null; keyGuidance = '';
      displayedFrame = { permission_prompt: null, interrupt: null, owned_draft: null, writeSeq: 0 };
      interval.stop(); observer.disconnect(); dataSubscription.dispose(); term.dispose();
      notice.remove(); guidanceEl.remove(); back.remove(); host.remove(); keys.remove();
      container.classList.remove('tv-view', 'tv-typing');
    }
    start();
    return {
      switchEl, setTyping, typing: () => enabled,
      retarget(next) { stop(); options = { ...options, ...next }; start(); },
      focus() { if (active) term.focus(); },
      destroy() { if (!active) return; stop(); switchEl.removeEventListener('click', onSwitch); keys.removeEventListener('click', onKeys); back.removeEventListener('click', onBack); switchEl.remove(); },
      _onDataForTest: onData,
    };
  }
  window.TermView = { mount };
})();
