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
    let writeSeq = 0;
    let lastLines = null;
    let displayedFrame = { permission_prompt: null, interrupt: null, owned_draft: null, writeSeq: 0 };
    let keyGuidance = '';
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
      notice.textContent = enabled ? `Keys and pastes go straight to ${options.label}.` : '';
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
          if (keyGuidance && queuedGeneration === generation) {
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
      for (const key of keysFor(data)) sendKey(key);
    }
    const onSwitch = () => setTyping(!enabled);
    const onBack = () => {
      if (!enabled) { keyGuidance = 'Turn on Typing, then choose Back to close the model picker.'; updateGuidance(); return; }
      sendKey('Escape'); term.focus();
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
      const currentTerm = term;
      try {
        const response = await fetch(`${options.base}/pane${options.history ? `?history=${options.history}` : ''}`);
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || String(response.status));
        }
        const body = await response.json();
        if (!active || currentTerm !== term) return;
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
        options.onStatus(message, false);
        if (previous !== message) { previous = message; term.write(`\x1b[3J\x1b[2J\x1b[H${message}${enabled ? '\x1b[?25h' : '\x1b[?25l'}`); }
      } finally { if (currentTerm === term) polling = false; }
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
