(function installVoice(globalScope) {
  'use strict';

  // Pure helpers
  const DEFAULTS = Object.freeze({
    'voice-spoken': false,
    'voice-review': true,
    'voice-shortcut': 'Ctrl+Shift+Space',
    'voice-voice': '',
    'voice-rate': 1,
  });

  function hasFileExtension(token) {
    return /\.[A-Za-z][A-Za-z0-9]{0,9}$/.test(token);
  }

  function stripProse(markdown) {
    let text = String(markdown == null ? '' : markdown);
    let dropped = false;
    const before = text;
    text = text.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, ' ');
    if (text !== before) dropped = true;
    const lines = text.split(/\r?\n/);
    const kept = [];
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const trimmed = line.trim();
      const next = (lines[index + 1] || '').trim();
      if (trimmed.includes('|') && /^\|?\s*:?-{3,}/.test(next) &&
          next.includes('|')) {
        dropped = true;
        index += 1;
        while (index + 1 < lines.length && lines[index + 1].trim().includes('|')) {
          index += 1;
        }
        continue;
      }
      if (/^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line)) {
        dropped = true;
        continue;
      }
      const heading = line.match(/^\s{0,3}#{1,6}\s+(.*)$/);
      if (heading) {
        const headingText = heading[1];
        kept.push(/[.!?:]$/.test(headingText) ? headingText : headingText + '.');
      } else {
        kept.push(line);
      }
    }
    text = kept.join(' ');
    const withoutInline = text.replace(/`[^`]*`/g, ' ');
    if (withoutInline !== text) dropped = true;
    text = withoutInline;
    const withoutLinks = text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
    if (withoutLinks !== text) dropped = true;
    text = withoutLinks;
    const withoutUrls = text.replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ');
    if (withoutUrls !== text) dropped = true;
    text = withoutUrls;
    const withoutPaths = text.replace(/(?:^|\s)\S*(?:\/\S*|\.[A-Za-z][A-Za-z0-9]{0,9})(?=[.,;:!?)]*(?:\s|$))/g, ' ');
    if (withoutPaths !== text) dropped = true;
    text = withoutPaths;
    text = text.replace(/<[^>]+>/g, ' ');
    text = text.replace(/[>*_~]+/g, ' ');
    text = text.replace(/\[[^\]]+\]/g, ' ');
    text = text.replace(/\s+/g, ' ').trim();
    text = text.replace(/\s+([.,;:!?])/g, '$1');
    return { text, dropped };
  }

  function sentenceList(text) {
    return text.replace(/([.!?]+)\s+/g, '$1\n').split('\n').map(trimSentence).filter(Boolean);
  }

  function trimSentence(sentence) {
    return sentence.trim();
  }

  function wordList(text) {
    return text.match(/\S+/g) || [];
  }

  function spokenForm(markdown) {
    const clean = stripProse(markdown);
    const sentences = sentenceList(clean.text);
    if (!sentences.length) return 'New reply. More on screen.';
    const selected = sentences.slice(0, 2);
    let text = selected.join(' ');
    let words = wordList(text);
    let cut = sentences.length > selected.length;
    if (words.length > 40) {
      text = words.slice(0, 40).join(' ');
      text = text.replace(/[,:;—-]+$/, '');
      cut = true;
    }
    if (clean.dropped || cut) text += ' More on screen.';
    return text;
  }

  function storageFor(storage) {
    if (storage) return storage;
    try {
      if (typeof localStorage === 'object') return localStorage;
    } catch (error) {
      return null;
    }
    return null;
  }

  function storedValue(key, storage) {
    const source = storageFor(storage);
    if (!source || typeof source.getItem !== 'function') return null;
    try {
      return source.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function readBoolean(key, raw) {
    if (raw === '0') return false;
    if (raw === '1') return true;
    return DEFAULTS[key];
  }

  function readRate(raw) {
    if (typeof raw !== 'string' || raw.trim() === '') return DEFAULTS['voice-rate'];
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0.75 || value > 1.5) {
      return DEFAULTS['voice-rate'];
    }
    return value;
  }

  function readSetting(key, storage) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) return undefined;
    const raw = storedValue(key, storage);
    if (raw == null) return DEFAULTS[key];
    if (key === 'voice-spoken' || key === 'voice-review') {
      return readBoolean(key, raw);
    }
    if (key === 'voice-rate') return readRate(raw);
    if (key === 'voice-shortcut') {
      return validShortcut(raw) ? canonicalShortcut(raw) : DEFAULTS[key];
    }
    return raw;
  }

  function writeSetting(key, value, storage) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) return false;
    const source = storageFor(storage);
    if (!source || typeof source.setItem !== 'function') return false;
    let stored = value;
    if (key === 'voice-spoken' || key === 'voice-review') {
      if (typeof value !== 'boolean') return false;
      stored = value ? '1' : '0';
    } else if (key === 'voice-rate') {
      const rate = Number(value);
      if (!Number.isFinite(rate) || rate < 0.75 || rate > 1.5) return false;
      stored = String(rate);
    } else if (key === 'voice-shortcut') {
      if (!validShortcut(value)) return false;
      stored = canonicalShortcut(value);
    } else if (typeof value !== 'string') {
      return false;
    }
    try {
      source.setItem(key, stored);
      return true;
    } catch (error) {
      return false;
    }
  }

  function normalizeKey(key) {
    const raw = String(key || '').trim();
    if (!raw) return null;
    if (/^space$/i.test(raw)) return 'Space';
    if (/^key[a-z]$/i.test(raw)) return 'Key' + raw.slice(-1).toUpperCase();
    if (/^digit[0-9]$/i.test(raw)) return 'Digit' + raw.slice(-1);
    if (/^numpad[a-z0-9]+$/i.test(raw)) {
      return 'Numpad' + raw.charAt(6).toUpperCase() + raw.slice(7).toLowerCase();
    }
    if (/^f(?:[1-9]|1[0-2])$/i.test(raw)) return raw.toUpperCase();
    if (/^arrow(?:up|down|left|right)$/i.test(raw)) {
      return 'Arrow' + raw.charAt(5).toUpperCase() + raw.slice(6).toLowerCase();
    }
    if (/^escape$/i.test(raw)) return 'Escape';
    if (/^enter$/i.test(raw)) return 'Enter';
    if (/^tab$/i.test(raw)) return 'Tab';
    if (/^backspace$/i.test(raw)) return 'Backspace';
    return null;
  }

  function parseShortcut(shortcut) {
    if (typeof shortcut !== 'string') return null;
    const parts = shortcut.split('+').map(trimSentence);
    if (parts.length < 2 || parts.some(emptyPart)) return null;
    const parsed = { ctrl: false, alt: false, meta: false, shift: false, key: '' };
    const modifiers = new Set();
    const keys = [];
    for (const part of parts) {
      const modifier = modifierName(part);
      if (modifier) {
        if (modifiers.has(modifier)) return null;
        modifiers.add(modifier);
        parsed[modifier] = true;
      } else {
        keys.push(part);
      }
    }
    if (keys.length !== 1) return null;
    parsed.key = normalizeKey(keys[0]);
    return parsed.key ? parsed : null;
  }

  function emptyPart(part) {
    return !part;
  }

  function modifierName(part) {
    const value = part.toLowerCase();
    if (value === 'ctrl' || value === 'control') return 'ctrl';
    if (value === 'alt' || value === 'option') return 'alt';
    if (value === 'meta' || value === 'cmd' || value === 'command') return 'meta';
    if (value === 'shift') return 'shift';
    return null;
  }

  function validShortcut(shortcut) {
    const parsed = parseShortcut(shortcut);
    return Boolean(parsed && (parsed.ctrl || parsed.alt || parsed.meta));
  }

  function keyLabel(code) {
    if (code === 'Space') return 'Space';
    return code;
  }

  function canonicalShortcut(shortcut) {
    const parsed = parseShortcut(shortcut);
    if (!parsed) return '';
    const parts = [];
    if (parsed.ctrl) parts.push('Ctrl');
    if (parsed.alt) parts.push('Alt');
    if (parsed.meta) parts.push('Meta');
    if (parsed.shift) parts.push('Shift');
    parts.push(keyLabel(parsed.key));
    return parts.join('+');
  }

  function shortcutFromEvent(event) {
    const key = normalizeKey(event && event.code);
    if (!key || isModifierCode(event.code)) return null;
    const parsed = {
      ctrl: Boolean(event.ctrlKey),
      alt: Boolean(event.altKey),
      meta: Boolean(event.metaKey),
      shift: Boolean(event.shiftKey),
      key,
    };
    if (!(parsed.ctrl || parsed.alt || parsed.meta)) return null;
    return canonicalShortcutFromParsed(parsed);
  }

  function isModifierCode(code) {
    return ['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft',
      'ShiftRight', 'MetaLeft', 'MetaRight'].includes(code);
  }

  function canonicalShortcutFromParsed(parsed) {
    const parts = [];
    if (parsed.ctrl) parts.push('Ctrl');
    if (parsed.alt) parts.push('Alt');
    if (parsed.meta) parts.push('Meta');
    if (parsed.shift) parts.push('Shift');
    parts.push(keyLabel(parsed.key));
    return parts.join('+');
  }

  const helpers = {
    DEFAULTS,
    spokenForm,
    readSetting,
    writeSetting,
    parseShortcut,
    shortcutFromEvent,
    validShortcut,
    cardSpeechKind,
  };

  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!globalScope || !globalScope.document) return;

  // Browser engines
  function browserListen(handlers) {
    const Constructor = globalScope.SpeechRecognition ||
      globalScope.webkitSpeechRecognition;
    if (!Constructor) return null;
    let recognition;
    try {
      recognition = new Constructor();
    } catch (error) {
      handlers.onError(shortError(error));
      return null;
    }
    recognition.lang = 'en-US';
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.onresult = function handleResult(event) {
      forwardResults(event, handlers);
    };
    recognition.onerror = function handleRecognitionError(event) {
      handlers.onError(event && event.error ? event.error : 'unknown');
    };
    recognition.onend = function handleRecognitionEnd() {
      handlers.onEnd();
    };
    recognition.onsoundstart = function handleSoundStart() {
      handlers.onLevel(1);
    };
    recognition.onspeechstart = function handleSpeechStart() {
      handlers.onLevel(1);
    };
    recognition.onsoundend = function handleSoundEnd() {
      handlers.onLevel(0);
    };
    recognition.onspeechend = function handleSpeechEnd() {
      handlers.onLevel(0);
    };
    try {
      recognition.start();
    } catch (error) {
      handlers.onError(shortError(error));
      return null;
    }
    return recognitionHandle(recognition);
  }

  function forwardResults(event, handlers) {
    const results = event && event.results ? event.results : [];
    const start = Number.isInteger(event.resultIndex) ? event.resultIndex : 0;
    const unfinished = [];
    let finished = false;
    for (let index = 0; index < results.length; index += 1) {
      const result = results[index];
      const transcript = result && result[0] ? result[0].transcript.trim() : '';
      if (!transcript) continue;
      if (!result.isFinal) unfinished.push(transcript);
      else if (index >= start) {
        finished = true;
        handlers.onFinal(transcript);
      }
    }
    // An update with no words takes nothing back: recognition may end without sending them again.
    if (!finished && !unfinished.length) return;
    handlers.onPartial(unfinished);
    if (unfinished.length) handlers.onLevel(0.65);
  }

  function recognitionHandle(recognition) {
    let ended = false;
    return {
      stop: function stopRecognition() {
        if (ended) return;
        try {
          recognition.stop();
        } catch (error) {
          ended = true;
        }
      },
      abort: function abortRecognition() {
        if (ended) return;
        ended = true;
        try {
          recognition.abort();
        } catch (error) {
          return;
        }
      },
    };
  }

  function browserSpeak(text, options) {
    const synthesis = globalScope.speechSynthesis;
    const Utterance = globalScope.SpeechSynthesisUtterance;
    if (!synthesis || !Utterance) return null;
    let utterance;
    try {
      utterance = new Utterance(String(text));
    } catch (error) {
      if (options.onError) options.onError(shortError(error));
      return null;
    }
    utterance.rate = options.rate || DEFAULTS['voice-rate'];
    utterance.volume = options.volume == null ? 1 : options.volume;
    utterance.lang = 'en-US';
    if (options.voice) utterance.voice = findVoice(options.voice);
    utterance.onstart = function handleSpeechStart() {
      if (options.onStart) options.onStart();
    };
    utterance.onend = function handleSpeechEnd() {
      if (options.onEnd) options.onEnd();
    };
    utterance.onerror = function handleSpeechError(event) {
      if (options.onError) options.onError(event && event.error ? event.error : 'unknown');
    };
    try {
      synthesis.speak(utterance);
    } catch (error) {
      if (options.onError) options.onError(shortError(error));
      return null;
    }
    return {
      stop: function stopSpeech() {
        try {
          synthesis.cancel();
        } catch (error) {
          return;
        }
      },
    };
  }

  function findVoice(name) {
    if (!globalScope.speechSynthesis || !name) return null;
    let voices = [];
    try {
      voices = globalScope.speechSynthesis.getVoices();
    } catch (error) {
      return null;
    }
    return voices.find(matchVoiceName) || null;

    function matchVoiceName(voice) {
      return voice.name === name || voice.voiceURI === name;
    }
  }

  function shortError(error) {
    return error && error.message ? error.message : String(error || 'unknown');
  }

  const browserEngines = Object.freeze({
    listen: browserListen,
    speak: browserSpeak,
  });

  // How long a stopped session waits for the browser's last correction before keeping what is on screen.
  const STOP_WAIT_MS = 1500;

  // Controller: state, queue, listening
  let controller = null;

  function supported() {
    return {
      recognition: Boolean(globalScope.SpeechRecognition ||
        globalScope.webkitSpeechRecognition),
      speech: Boolean(globalScope.speechSynthesis &&
        globalScope.SpeechSynthesisUtterance),
    };
  }

  function makeController(api) {
    return {
      api,
      composers: [],
      switches: [],
      listening: null,
      queue: [],
      speech: null,
      speechGate: false,
      speechAttempt: 0,
      speechRow: null,
      interactionPrimed: false,
      keySession: null,
      isInstalled: false,
    };
  }

  function ensureController(api) {
    if (!controller) controller = makeController(api);
    if (!controller.isInstalled) installControllerListeners(controller);
    return controller;
  }

  function installControllerListeners(state) {
    state.isInstalled = true;
    globalScope.document.addEventListener('pointerdown', primeOnInteraction, true);
    globalScope.document.addEventListener('keydown', primeOnInteraction, true);
    globalScope.document.addEventListener('keydown', handleKeyDown, true);
    globalScope.document.addEventListener('keyup', handleKeyUp, true);
    globalScope.document.addEventListener('visibilitychange', handleVisibilityChange);
    globalScope.addEventListener('blur', handleWindowBlur);

    function primeOnInteraction() {
      if (state.interactionPrimed) return;
      state.interactionPrimed = true;
      primeSpeech(state);
    }

  }

  function useEngines(engines) {
    const api = {
      listen: engines && typeof engines.listen === 'function'
        ? engines.listen
        : browserEngines.listen,
      speak: engines && typeof engines.speak === 'function'
        ? engines.speak
        : browserEngines.speak,
    };
    if (controller) {
      controller.api = api;
      refreshComposerControls(controller);
    } else {
      pendingEngines = api;
    }
  }

  let pendingEngines = browserEngines;

  function currentSetting(key) {
    return readSetting(key);
  }

  function primeSpeech(state) {
    if (!supported().speech) return;
    try {
      state.api.speak('', {
        voice: currentSetting('voice-voice'),
        rate: currentSetting('voice-rate'),
        volume: 0,
        onStart: ignoreSpeechEvent,
        onEnd: ignoreSpeechEvent,
        onError: ignoreSpeechEvent,
      });
    } catch (error) {
      return;
    }
  }

  function ignoreSpeechEvent() {
    return;
  }

  function attachComposer(options) {
    const state = ensureController(pendingEngines);
    const registration = makeRegistration(options);
    state.composers.push(registration);
    registration.textarea.addEventListener('beforeinput', handleBeforeTyping);
    registration.textarea.addEventListener('input', handleTyping);
    buildComposerControls(registration);
    refreshComposerControls(state);
    return { detach: detachComposer };

    function handleBeforeTyping() {
      if (!state.listening || state.listening.registration !== registration) return;
      const { selectionStart, selectionEnd } = registration.textarea;
      state.listening.selected = [selectionStart, selectionEnd];
    }

    function handleTyping() {
      if (!state.listening || state.listening.registration !== registration) return;
      takeTypedEdits(state.listening);
      state.listening.selected = null;
    }

    function detachComposer() {
      if (registration.detached) return;
      registration.textarea.removeEventListener('beforeinput', handleBeforeTyping);
      registration.textarea.removeEventListener('input', handleTyping);
      registration.detached = true;
      if (state.listening && state.listening.registration === registration) {
        stopListening('normal');
      }
      removeQueuedFor(registration);
      if (state.composers.includes(registration)) {
        state.composers.splice(state.composers.indexOf(registration), 1);
      }
      removeComposerControls(registration);
    }
  }

  function makeRegistration(options) {
    return {
      textarea: options.textarea,
      controlsHost: options.controlsHost,
      conversationRoot: options.conversationRoot,
      micBefore: options.micBefore || null,
      submit: options.submit,
      isOpen: options.isOpen || alwaysOpen,
      isThread: Boolean(options.controlsHost &&
        (options.controlsHost.id === 'composer' ||
          options.controlsHost.closest('#composer'))),
      detached: false,
      pointerStart: 0,
      pointerClick: false,
      pointerWasListening: false,
      nodes: null,
      noteTimer: null,
      noteLines: [],
      level: 0,
    };
  }

  function alwaysOpen() {
    return true;
  }

  function speakReply(markdown, anchor) {
    enqueueSpeech('reply', spokenForm(markdown), anchor);
  }

  function readQuestion(card, anchor) {
    enqueueSpeech('question', questionSpeech(card), anchor);
  }

  function announceCard(card, anchor) {
    const title = card && (card.title || card.question) || 'A card needs your attention';
    enqueueSpeech('card', 'A card needs you on screen: ' + title, anchor);
  }

  function questionSpeech(card) {
    const question = card && (card.question || card.title) || 'A new question';
    const options = Array.isArray(card && card.options) ? card.options : [];
    const parts = [question, 'Choices:'];
    options.forEach(addQuestionOption);
    parts.push('Tap a choice on screen.');
    return parts.join(' ');

    function addQuestionOption(option, index) {
      const label = optionLabel(option, index);
      const choice = card && card.mockup_approval
        ? label
        : String.fromCharCode(65 + (index % 26)) + ', ' + label;
      parts.push(choice);
    }
  }

  function optionLabel(option, index) {
    if (option && typeof option.label === 'string' && option.label.trim()) {
      return option.label.trim();
    }
    if (option && typeof option.title === 'string' && option.title.trim()) {
      return option.title.trim();
    }
    return 'Option ' + String(index + 1);
  }

  function enqueueSpeech(kind, text, anchor) {
    const state = ensureController(pendingEngines);
    if (!currentSetting('voice-spoken') || globalScope.document.visibilityState !== 'visible') {
      return;
    }
    if (!supported().speech) return;
    const item = {
      kind,
      text,
      anchor: anchor || null,
      root: null,
      cardId: anchor && anchor.dataset ? anchor.dataset.card : '',
      messageId: anchor && anchor.dataset ? anchor.dataset.messageId : '',
      voiceKey: anchor && anchor.dataset ? anchor.dataset.voiceKey : '',
    };
    item.root = anchor && anchor.closest ? anchor.closest('.col-main') : null;
    item.registration = state.composers.find(ownsAnchor) || null;
    if (!item.root && item.registration) item.root = item.registration.conversationRoot;
    state.queue.push(item);
    pumpSpeech(state);

    function ownsAnchor(registration) {
      return anchor && registration.conversationRoot &&
        registration.conversationRoot.contains(anchor);
    }
  }

  function pumpSpeech(state) {
    if (state.speech || !state.queue.length || state.speechGate) return;
    const item = state.queue[0];
    const attempt = { id: ++state.speechAttempt, item, handle: null, started: false };
    state.speech = attempt;
    attempt.timer = globalScope.setTimeout(speechStartTimedOut, 2000);
    try {
      attempt.handle = state.api.speak(item.text, {
        voice: currentSetting('voice-voice'),
        rate: currentSetting('voice-rate'),
        onStart: handleSpeechStarted,
        onEnd: handleSpeechEnded,
        onError: handleSpeechError,
      });
      if (!attempt.handle) handleSpeechError('unavailable');
    } catch (error) {
      handleSpeechError(shortError(error));
    }

    function speechStartTimedOut() {
      if (state.speech !== attempt || attempt.started) return;
      attempt.stale = true;
      stopSpeechHandle(attempt);
      state.speech = null;
      state.speechGate = true;
      updateSpeechUI(state);
    }

    function handleSpeechStarted() {
      if (attempt.stale || state.speech !== attempt) {
        stopSpeechHandle(attempt);
        return;
      }
      attempt.started = true;
      globalScope.clearTimeout(attempt.timer);
      state.speechGate = false;
      updateSpeechUI(state);
    }

    function handleSpeechEnded() {
      if (attempt.stale || state.speech !== attempt) return;
      globalScope.clearTimeout(attempt.timer);
      state.speech = null;
      removeSpeechItem(state, item);
      updateSpeechUI(state);
      pumpSpeech(state);
    }

    function handleSpeechError(error) {
      if (attempt.stale || state.speech !== attempt) return;
      globalScope.clearTimeout(attempt.timer);
      state.speech = null;
      if (error === 'not-allowed') {
        attempt.stale = true;
        stopSpeechHandle(attempt);
        state.speechGate = true;
      } else {
        removeSpeechItem(state, item);
      }
      updateSpeechUI(state);
      if (!state.speechGate) pumpSpeech(state);
    }
  }

  function removeSpeechItem(state, item) {
    if (state.queue[0] === item) state.queue.shift();
    else {
      const index = state.queue.indexOf(item);
      if (index >= 0) state.queue.splice(index, 1);
    }
  }

  function stopSpeechHandle(attempt) {
    if (attempt && attempt.handle && typeof attempt.handle.stop === 'function') {
      attempt.handle.stop();
    }
  }

  function stopSpeaking() {
    if (!controller) return;
    clearSpeech(controller, false);
  }

  function clearSpeech(state, keepGate) {
    state.queue.length = 0;
    if (state.speech) {
      const attempt = state.speech;
      attempt.stale = true;
      globalScope.clearTimeout(attempt.timer);
      stopSpeechHandle(attempt);
      state.speech = null;
    }
    if (!keepGate) state.speechGate = false;
    updateSpeechUI(state);
  }

  function removeQueuedFor(registration) {
    if (!controller) return;
    controller.queue = controller.queue.filter(keepSpeechItem);
    if (controller.speech && controller.speech.item.registration === registration) {
      clearSpeech(controller, false);
    } else {
      pumpSpeech(controller);
    }

    function keepSpeechItem(item) {
      return item.registration !== registration;
    }
  }

  function primeAndPlay() {
    if (!controller) return;
    primeSpeech(controller);
    controller.speechGate = false;
    updateSpeechUI(controller);
    pumpSpeech(controller);
  }

  function startListening(registration, source, shortcut) {
    const state = ensureController(pendingEngines);
    if (state.listening) {
      const previous = state.listening;
      stopListening('normal');
      if (state.listening === previous) finishListening(previous, 'normal');
    }
    clearSpeech(state, false);
    if (!supported().recognition) {
      showNote(registration, [
        "Voice input isn't available.",
        "This browser doesn't support voice input.",
        'You can keep typing below.',
      ]);
      return false;
    }
    clearNote(registration);
    const session = makeListeningSession(registration, source, shortcut);
    state.listening = session;
    updateComposerControls(state);
    try {
      session.handle = state.api.listen({
        onPartial: handlePartial,
        onFinal: handleFinal,
        onLevel: handleLevel,
        onError: handleRecognitionError,
        onEnd: handleRecognitionEnd,
      });
      if (!session.handle && state.listening === session) {
        state.listening = null;
        updateComposerControls(state);
        showRecognitionError(registration, 'unknown');
        return false;
      }
    } catch (error) {
      state.listening = null;
      updateComposerControls(state);
      showRecognitionError(registration, shortError(error));
      return false;
    }
    return true;

    // `phrases` is everything the browser is still working on, oldest first.
    function handlePartial(phrases) {
      if (state.listening !== session) return;
      takeTypedEdits(session);
      hearPhrases(session, phrases);
    }

    function handleFinal(text) {
      if (state.listening !== session) return;
      takeTypedEdits(session);
      hearFinishedPhrase(session, String(text || '').trim());
    }

    function handleLevel(level) {
      if (state.listening !== session) return;
      registration.level = Math.max(0, Math.min(1, Number(level) || 0));
      updateComposerControls(state);
    }

    function handleRecognitionError(error) {
      if (state.listening !== session) return;
      session.error = String(error || 'unknown');
      if (session.handle) session.handle.stop();
      finishListening(session, 'error');
    }

    function handleRecognitionEnd() {
      if (state.listening !== session) return;
      finishListening(session, session.requestedStop || 'normal');
    }
  }

  // `value` is what this session last saw in the box and `spoken` marks which of its characters came
  // from speech. `live` holds the phrases still being recognised, oldest first: where each sits in
  // `value`, the words last heard for it, and whether the person has edited it.
  function makeListeningSession(registration, source, shortcut) {
    const value = registration.textarea.value;
    return {
      registration,
      source,
      shortcut: shortcut || null,
      value,
      spoken: new Array(value.length).fill(false),
      live: [],
      absorbed: false,
      selected: null,
      caret: null,
      typed: false,
      heard: false,
      handle: null,
      startedAt: Date.now(),
      requestedStop: '',
      error: '',
    };
  }

  // Typing, pasting, deleting or sending while the mic is on: keep the box as the person left it.
  // Runs on every input event, so each call sees one edit in one place.
  function takeTypedEdits(session) {
    const before = session.value;
    const now = session.registration.textarea.value;
    if (now === before) return;
    const { start, end } = findEdit(session, before, now);
    replaceText(session, start, end, now.slice(start, now.length - (before.length - end)), false);
    session.typed = true;
  }

  // Which characters of `before` the edit replaced. Text alone cannot tell a typed letter from an
  // equal spoken one beside it, so the caret, which an edit leaves right after itself, decides.
  function findEdit(session, before, now) {
    const caret = session.registration.textarea.selectionEnd;
    const byCaret = before.length - (now.length - caret);
    if (byCaret >= 0 && before.slice(byCaret) === now.slice(caret)) {
      let start = matchingStart(before.slice(0, byCaret), now.slice(0, caret));
      const { selected } = session;
      if (selected && selected[0] < selected[1] && selected[1] === byCaret) {
        start = Math.min(start, selected[0]);
      }
      return { start, end: byCaret };
    }
    const start = matchingStart(before, now);
    let end = before.length;
    let nowEnd = now.length;
    while (end > start && nowEnd > start && before[end - 1] === now[nowEnd - 1]) {
      end -= 1;
      nowEnd -= 1;
    }
    return { start, end };
  }

  function matchingStart(first, second) {
    const shorter = Math.min(first.length, second.length);
    let same = 0;
    while (same < shorter && first[same] === second[same]) same += 1;
    return same;
  }

  // The one place that changes `value`, so the spoken marks, phrase positions and caret follow it.
  // `own` is the phrase being rewritten; without it the edit is someone typing or a removal.
  function replaceText(session, start, end, text, isSpeech, own) {
    const newEnd = start + text.length;
    const shift = newEnd - end;
    const ownIndex = session.live.indexOf(own);
    session.value = session.value.slice(0, start) + text + session.value.slice(end);
    session.spoken = session.spoken.slice(0, start)
      .concat(new Array(text.length).fill(isSpeech), session.spoken.slice(end));
    session.live.forEach(followEdit);
    if (session.caret) session.caret = session.caret.map(moveCaret);

    function followEdit(phrase, index) {
      if (phrase === own) {
        phrase.end += shift;
      } else if (own ? index > ownIndex : phrase.start >= end) {
        phrase.start += shift;
        phrase.end += shift;
      } else if (phrase.end > start) {
        phrase.edited = true;
        if (phrase.start > start) phrase.start = newEnd;
        phrase.end = phrase.end >= end ? phrase.end + shift : newEnd;
      }
    }

    // A caret parked right before the phrase stays put for someone who is typing there.
    function moveCaret(position) {
      if (position < start || (position === start && session.typed)) return position;
      return position < end ? newEnd : position + shift;
    }
  }

  function hearPhrases(session, phrases) {
    readCaret(session);
    phrases.forEach((words, index) => {
      if (!session.live[index]) session.live.push(newPhrase(session));
      writePhrase(session, session.live[index], words);
    });
    // The browser stopped mentioning the rest. If an earlier phrase just gained words, it was folded
    // into that one; otherwise it was dropped, and words already on screen stay.
    if (session.absorbed) {
      session.live.splice(phrases.length).reverse().forEach((phrase) => {
        if (!phrase.edited) replaceText(session, phrase.start, phrase.end, '', true);
      });
    }
    if (!phrases.length) session.live = [];
    session.absorbed = false;
    showSessionText(session);
  }

  function hearFinishedPhrase(session, words) {
    if (!words) return;
    readCaret(session);
    if (!session.live.length) session.live.push(newPhrase(session));
    writePhrase(session, session.live[0], words);
    session.live.shift();
    showSessionText(session);
  }

  function newPhrase(session) {
    const last = session.live[session.live.length - 1];
    const at = last ? last.end : session.value.length;
    return { start: at, end: at, heard: '', edited: false };
  }

  function writePhrase(session, phrase, words) {
    session.heard = true;
    if (phrase.edited) {
      // The person's version of this phrase stands; only words spoken since are added to it.
      const more = words.startsWith(phrase.heard + ' ') ? words.slice(phrase.heard.length) : '';
      if (more) {
        session.absorbed = true;
        phrase.heard = words;
        replaceText(session, phrase.end, phrase.end, more, true, phrase);
      }
      return;
    }
    if (phrase.heard && saysMore(words, phrase.heard)) session.absorbed = true;
    const current = session.value.slice(phrase.start, phrase.end);
    let spaceBefore = /^\s/.test(current);
    let spaceAfter = /\s$/.test(current);
    if (!phrase.heard) {
      // Only a new phrase is spaced from its neighbours: anything typed against it since, such as
      // a "!", stays attached.
      spaceBefore = /\S$/.test(session.value.slice(0, phrase.start));
      spaceAfter = /^\S/.test(session.value.slice(phrase.end));
    }
    phrase.heard = words;
    const text = (spaceBefore ? ' ' : '') + words + (spaceAfter ? ' ' : '');
    if (text !== current) {
      replaceText(session, phrase.start, phrase.end, text, true, phrase);
    }
  }

  // More words, or numbers now written as digits: "costs twenty" + "five" becomes "costs 25".
  function saysMore(words, before) {
    return countOf(/\S+/g, words) > countOf(/\S+/g, before) ||
      countOf(/\d/g, words) > countOf(/\d/g, before);
  }

  function countOf(pattern, text) {
    return (text.match(pattern) || []).length;
  }

  function readCaret(session) {
    const textarea = session.registration.textarea;
    session.caret = globalScope.document.activeElement === textarea
      ? [textarea.selectionStart, textarea.selectionEnd] : null;
  }

  function showSessionText(session) {
    const textarea = session.registration.textarea;
    const caret = session.caret;
    session.caret = null;
    if (textarea.value === session.value) return;
    setTextarea(textarea, session.value);
    if (caret) textarea.setSelectionRange(caret[0], caret[1]);
  }

  function removeSpokenWords(session) {
    takeTypedEdits(session);
    let kept = '';
    let removed = '';
    session.value.split('').forEach((letter, index) => {
      if (session.spoken[index]) {
        removed += letter;
        return;
      }
      // The space that joined the speech to typed words still has to separate them, but closing
      // punctuation goes against the word it now follows.
      if (/^\s|\s$/.test(removed) && /\S$/.test(kept) &&
          /[^\s.,!?;:)\]}…]/.test(letter)) kept += ' ';
      removed = '';
      kept += letter;
    });
    if (kept !== session.value) setTextarea(session.registration.textarea, kept);
  }

  function setTextarea(textarea, value) {
    textarea.value = value;
    textarea.dispatchEvent(new globalScope.Event('input', { bubbles: true }));
  }

  function stopListening(reason) {
    if (!controller || !controller.listening) return;
    const session = controller.listening;
    session.requestedStop = reason;
    if (session.handle && (reason === 'discard' || reason === 'quick')) {
      session.handle.abort();
      finishListening(session, reason);
      return;
    }
    if (session.handle) session.handle.stop();
    if (reason === 'hidden') {
      finishListening(session, reason);
      return;
    }
    if (!session.handle) finishListening(session, reason);
    else {
      globalScope.clearTimeout(session.stopTimer);
      session.stopTimer = globalScope.setTimeout(finishStoppedSession, STOP_WAIT_MS,
        session, reason);
    }
  }

  function finishStoppedSession(session, reason) {
    finishListening(session, reason);
  }

  function finishListening(session, reason) {
    if (!controller || controller.listening !== session) return;
    globalScope.clearTimeout(session.stopTimer);
    controller.listening = null;
    session.registration.level = 0;
    if (session.source === 'shortcut') controller.keySession = null;
    if (reason === 'discard' || reason === 'quick') {
      removeSpokenWords(session);
      updateComposerControls(controller);
      return;
    }
    if (reason === 'hidden') {
      updateComposerControls(controller);
      return;
    }
    if (reason === 'error') {
      showRecognitionError(session.registration, session.error);
      updateComposerControls(controller);
      return;
    }
    if (!session.heard) {
      showNote(session.registration, ["I didn't catch that"]);
      updateComposerControls(controller);
      return;
    }
    updateComposerControls(controller);
    if (!currentSetting('voice-review')) session.registration.submit();
  }

  function showRecognitionError(registration, error) {
    if (error === 'not-allowed' || error === 'service-not-allowed') {
      showNote(registration, [
        "Voice input isn't available.",
        'Your browser blocked microphone access.',
        'You can keep typing below.',
      ]);
      return;
    }
    showNote(registration, ['Voice input stopped: ' + humanError(error)]);
  }

  function humanError(error) {
    const text = String(error || 'unknown').replace(/[-_]+/g, ' ');
    return text.length > 50 ? text.slice(0, 50) : text;
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape' && controller && controller.listening) {
      event.preventDefault();
      stopListening('discard');
      return;
    }
    if (event.repeat || !controller) return;
    const shortcut = currentSetting('voice-shortcut');
    if (!shortcutMatches(event, shortcut)) return;
    const registration = shortcutTarget(controller);
    if (!registration) return;
    event.preventDefault();
    clearSpeech(controller, false);
    if (startListening(registration, 'shortcut', parseShortcut(shortcut))) {
      controller.keySession = controller.listening;
    }
  }

  function shortcutMatches(event, shortcut) {
    const parsed = parseShortcut(shortcut);
    if (!parsed || normalizeKey(event.code) !== parsed.key || isModifierCode(event.code)) return false;
    return Boolean(event.ctrlKey) === parsed.ctrl && Boolean(event.altKey) === parsed.alt &&
      Boolean(event.metaKey) === parsed.meta && Boolean(event.shiftKey) === parsed.shift;
  }

  function shortcutTarget(state) {
    const focused = globalScope.document.activeElement;
    const open = state.composers.filter(isRegisteredOpen);
    const containing = open.find(hasFocusedConversation);
    if (containing) return containing;
    const popup = open.find(isPopupComposer);
    if (popup) return popup;
    return open.find(isThreadComposer) || null;

    function hasFocusedConversation(registration) {
      return registration.conversationRoot &&
        registration.conversationRoot.contains(focused);
    }

    function isPopupComposer(registration) {
      return !registration.isThread;
    }

    function isThreadComposer(registration) {
      return registration.isThread;
    }
  }

  function isRegisteredOpen(registration) {
    if (registration.detached) return false;
    try {
      return Boolean(registration.isOpen());
    } catch (error) {
      return false;
    }
  }

  function handleKeyUp(event) {
    if (!controller || !controller.keySession) return;
    if (!releasedShortcutPart(event, controller.keySession.shortcut)) return;
    const session = controller.keySession;
    const elapsed = Date.now() - session.startedAt;
    stopListening(elapsed < 200 ? 'quick' : 'normal');
  }

  function releasedShortcutPart(event, shortcut) {
    if (!shortcut) return false;
    if (normalizeKey(event.code) === shortcut.key) return true;
    return modifierReleased(event, shortcut);
  }

  function modifierReleased(event, shortcut) {
    const key = String(event.key || '').toLowerCase();
    if (shortcut.ctrl && (key === 'control' || /^control/.test(event.code))) return true;
    if (shortcut.alt && (key === 'alt' || /^alt/.test(event.code))) return true;
    if (shortcut.meta && (key === 'meta' || /^meta/.test(event.code))) return true;
    if (shortcut.shift && (key === 'shift' || /^shift/.test(event.code))) return true;
    return false;
  }

  function handleWindowBlur() {
    if (!controller || !controller.keySession) return;
    stopListening('normal');
  }

  function handleVisibilityChange() {
    if (!controller || globalScope.document.visibilityState !== 'hidden') return;
    if (controller.listening) stopListening('hidden');
    clearSpeech(controller, false);
  }

  function setSpokenReplies(enabled) {
    writeSetting('voice-spoken', Boolean(enabled));
    if (enabled && controller) primeSpeech(controller);
    if (!enabled && controller) clearSpeech(controller, false);
    if (controller) updateComposerControls(controller);
  }

  function updateComposerControls(state) {
    state.composers.forEach(updateOneComposer);
    state.switches = state.switches.filter((button) => button.isConnected);
    state.switches.forEach(updateSpokenSwitch);

    function updateOneComposer(registration) {
      if (registration.detached || !registration.nodes) return;
      const listening = state.listening &&
        state.listening.registration === registration;
      const nodes = registration.nodes;
      const micName = listening ? 'Finish voice input' : 'Start voice input';
      nodes.mic.setAttribute('aria-label', micName);
      nodes.mic.title = micName;
      nodes.mic.classList.toggle('is-listening', Boolean(listening));
      nodes.micIcon.textContent = '';
      nodes.micIcon.appendChild(makeVoiceIcon(listening ? 'finish' : 'mic'));
      nodes.listen.hidden = !listening;
      nodes.listen.setAttribute('aria-hidden', String(!listening));
      nodes.meter.style.setProperty('--voice-level', String(registration.level));
      nodes.unlock.hidden = !state.speechGate;
      nodes.unlock.disabled = !supported().speech;
      if (registration.noteLines.length) renderNote(registration);
      else nodes.note.hidden = true;
    }
  }

  function updateSpeechUI(state) {
    state.composers.forEach(refreshRegistration);
    removeSpeechRow(state);
    if (!state.speech || !state.speech.started) return;
    const item = state.speech.item;
    const anchor = resolveSpeechAnchor(item);
    if (!anchor) {
      const owner = item.registration && !item.registration.detached
        ? item.registration
        : state.composers.find((entry) => !entry.detached && entry.isOpen()) ||
          state.composers.find((entry) => !entry.detached);
      if (!owner || !owner.nodes) return;
      owner.nodes.above.appendChild(makeSpeechRow(item.kind));
      state.speechRow = owner.nodes.above.lastElementChild;
      return;
    }
    const row = makeSpeechRow(item.kind);
    anchor.appendChild(row);
    state.speechRow = row;

    function refreshRegistration(registration) {
      if (registration.nodes) {
        registration.nodes.unlock.hidden = !state.speechGate;
      }
    }
  }

  function resolveSpeechAnchor(item) {
    if (item.anchor && item.anchor.isConnected) return item.anchor;
    if (!item.root || !item.root.isConnected) return null;
    if (item.cardId) {
      return item.root.querySelector('[data-card="' + escapeAttribute(item.cardId) + '"]');
    }
    if (item.messageId) {
      return item.root.querySelector('[data-message-id="' + escapeAttribute(item.messageId) + '"]');
    }
    if (item.voiceKey) {
      return item.root.querySelector('[data-voice-key="' + escapeAttribute(item.voiceKey) + '"]');
    }
    return null;
  }

  function escapeAttribute(value) {
    return String(value).replace(/["\\]/g, '\\$&');
  }

  function makeSpeechRow(kind) {
    const row = globalScope.document.createElement('div');
    row.className = 'voice-speech-row';
    const button = globalScope.document.createElement('button');
    button.type = 'button';
    button.className = 'voice-stop-speaking';
    button.append(makeVoiceIcon('pause'), 'Stop speaking');
    button.addEventListener('click', stopSpeaking);
    const label = globalScope.document.createElement('span');
    label.textContent = speechLabel(kind);
    row.append(button, label);
    return row;
  }

  function speechLabel(kind) {
    if (kind === 'reply') return 'Reading short reply';
    if (kind === 'question') return 'Reading question and choices';
    return 'Reading card';
  }

  function removeSpeechRow(state) {
    if (state.speechRow && state.speechRow.isConnected) state.speechRow.remove();
    state.speechRow = null;
  }

  function refreshComposerControls(state) {
    updateComposerControls(state);
    updateSpeechUI(state);
  }

  // Composer controls: DOM
  function buildComposerControls(registration) {
    const doc = globalScope.document;
    const textarea = registration.textarea;
    const host = registration.controlsHost;
    const box = host.querySelector('.composer-box') || host;
    const aboveHost = box === host ? host.parentElement : host;
    const sendRow = textarea.closest('.send-row') || textarea.parentElement;
    const above = doc.createElement('div');
    above.className = 'voice-above';
    const listen = makeListeningStrip(registration);
    above.appendChild(listen);
    const note = makeNoteRegion();
    above.appendChild(note);
    aboveHost.insertBefore(above, box);
    const mic = makeMicButton(registration);
    const unlock = makeUnlockButton();
    above.appendChild(unlock);
    if (registration.micBefore && registration.micBefore.parentElement === sendRow) {
      sendRow.insertBefore(mic, registration.micBefore);
    } else {
      sendRow.insertBefore(mic, textarea.nextSibling);
    }
    registration.nodes = {
      above,
      listen,
      meter: listen.querySelector('.voice-meter'),
      note,
      mic,
      micIcon: mic.querySelector('.voice-mic-icon'),
      unlock,
    };
  }

  // A Spoken replies switch for a page's own menu; null where the browser cannot speak.
  function makeSpokenSwitch() {
    if (!supported().speech) return null;
    const state = ensureController(pendingEngines);
    const button = globalScope.document.createElement('button');
    button.type = 'button';
    button.className = 'voice-toggle';
    button.setAttribute('role', 'switch');
    const label = globalScope.document.createElement('span');
    label.textContent = 'Spoken replies';
    const track = globalScope.document.createElement('span');
    track.className = 'voice-switch-track';
    track.setAttribute('aria-hidden', 'true');
    button.append(label, track);
    button.addEventListener('click', toggleSpokenReplies);
    updateSpokenSwitch(button);
    state.switches.push(button);
    return button;

    function toggleSpokenReplies() {
      setSpokenReplies(!currentSetting('voice-spoken'));
      updateSpokenSwitch(button);
    }
  }

  function updateSpokenSwitch(button) {
    button.setAttribute('aria-checked', String(currentSetting('voice-spoken')));
  }

  function makeListeningStrip(registration) {
    const strip = globalScope.document.createElement('div');
    strip.className = 'voice-listening';
    strip.hidden = true;
    strip.setAttribute('aria-live', 'polite');
    const dot = globalScope.document.createElement('span');
    dot.className = 'voice-listening-dot';
    dot.setAttribute('aria-hidden', 'true');
    const micOn = globalScope.document.createElement('strong');
    micOn.textContent = 'Mic on';
    const label = globalScope.document.createElement('span');
    label.textContent = 'Listening';
    const meter = makeMeter();
    const discard = globalScope.document.createElement('button');
    discard.type = 'button';
    discard.className = 'voice-discard';
    discard.title = 'Discard spoken words';
    discard.setAttribute('aria-label', discard.title);
    discard.appendChild(makeVoiceIcon('discard'));
    discard.addEventListener('click', discardSpokenWords);
    strip.append(dot, micOn, label, meter, discard);
    return strip;

    function discardSpokenWords() {
      if (controller && controller.listening &&
          controller.listening.registration === registration) stopListening('discard');
    }
  }

  function makeMeter() {
    const meter = globalScope.document.createElement('span');
    meter.className = 'voice-meter';
    meter.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < 12; index += 1) {
      const bar = globalScope.document.createElement('i');
      meter.appendChild(bar);
    }
    return meter;
  }

  function makeNoteRegion() {
    const note = globalScope.document.createElement('div');
    note.className = 'voice-note';
    note.setAttribute('role', 'status');
    note.setAttribute('aria-live', 'polite');
    note.hidden = true;
    return note;
  }

  function makeMicButton(registration) {
    const button = globalScope.document.createElement('button');
    button.type = 'button';
    button.className = 'voice-mic';
    button.style.touchAction = 'manipulation';
    button.style.userSelect = 'none';
    button.style.webkitUserSelect = 'none';
    button.style.webkitTouchCallout = 'none';
    button.setAttribute('aria-label', 'Start voice input');
    const icon = globalScope.document.createElement('span');
    icon.className = 'voice-mic-icon';
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon);
    button.addEventListener('pointerdown', handlePointerDown);
    button.addEventListener('pointerup', handlePointerUp);
    button.addEventListener('pointercancel', handlePointerCancel);
    button.addEventListener('click', handleMicClick);
    return button;

    function handlePointerDown() {
      registration.pointerStart = Date.now();
      registration.pointerClick = true;
      const current = controller && controller.listening;
      registration.pointerWasListening = Boolean(current &&
        current.registration === registration);
      if (!registration.pointerWasListening) {
        startListening(registration, 'pointer', null);
      }
    }

    function handlePointerUp() {
      const elapsed = Date.now() - registration.pointerStart;
      if ((elapsed >= 400 || registration.pointerWasListening) &&
          controller && controller.listening &&
          controller.listening.registration === registration) {
        stopListening('normal');
      }
      registration.pointerWasListening = false;
      globalScope.setTimeout(clearPointerClick, 0);
    }

    function clearPointerClick() {
      registration.pointerClick = false;
    }

    function handlePointerCancel() {
      if (controller && controller.listening &&
          controller.listening.registration === registration) {
        stopListening('normal');
      }
      registration.pointerWasListening = false;
      registration.pointerClick = false;
    }

    function handleMicClick(event) {
      if (registration.pointerClick || event.detail > 0) {
        registration.pointerClick = false;
        return;
      }
      const current = controller && controller.listening;
      if (current && current.registration === registration) stopListening('normal');
      else startListening(registration, 'keyboard', null);
    }
  }

  function makeVoiceIcon(name) {
    const svg = globalScope.document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    if (name === 'discard') {
      addSvgPath(svg, 'M6 6l12 12M18 6L6 18');
    } else if (name === 'pause') {
      addSvgPath(svg, 'M9 6v12M15 6v12');
    } else if (name === 'finish') {
      addSvgPath(svg, 'M5 12.5l4.5 4.5L19 7.5');
    } else {
      addSvgRect(svg, 9, 2, 6, 12, 3);
      addSvgPath(svg, 'M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8');
    }
    return svg;
  }

  function addSvgPath(svg, data) {
    const path = globalScope.document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', data);
    svg.appendChild(path);
  }

  function addSvgRect(svg, x, y, width, height, radius) {
    const rect = globalScope.document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', String(width));
    rect.setAttribute('height', String(height));
    rect.setAttribute('rx', String(radius));
    svg.appendChild(rect);
  }

  function makeUnlockButton() {
    const button = globalScope.document.createElement('button');
    button.type = 'button';
    button.className = 'voice-unlock';
    button.textContent = 'Tap to turn on spoken replies';
    button.hidden = true;
    button.addEventListener('click', primeAndPlay);
    return button;
  }

  function removeComposerControls(registration) {
    if (!registration.nodes) return;
    registration.nodes.above.remove();
    registration.nodes.mic.remove();
    registration.nodes = null;
  }

  function showNote(registration, lines) {
    clearNote(registration);
    registration.noteLines = lines.slice();
    renderNote(registration);
    if (lines.length === 1 && lines[0] === "I didn't catch that") {
      registration.noteTimer = globalScope.setTimeout(clearNote, 3000, registration);
    }
  }

  function clearNote(registration) {
    if (registration.noteTimer) globalScope.clearTimeout(registration.noteTimer);
    registration.noteTimer = null;
    registration.noteLines = [];
    if (registration.nodes) registration.nodes.note.hidden = true;
  }

  function renderNote(registration) {
    if (!registration.nodes) return;
    const node = registration.nodes.note;
    node.textContent = '';
    registration.noteLines.forEach(appendNoteLine);
    node.hidden = registration.noteLines.length === 0;

    function appendNoteLine(line, index) {
      if (index) node.appendChild(globalScope.document.createElement('br'));
      node.appendChild(globalScope.document.createTextNode(line));
    }
  }

  function updateComposerControlsPublic() {
    if (controller) { stopClosedListening(controller); refreshComposerControls(controller); }
  }

  function alwaysVisible() {
    return globalScope.document.visibilityState === 'visible';
  }

  const api = {
    DEFAULTS,
    spokenForm,
    readSetting,
    writeSetting,
    parseShortcut,
    shortcutFromEvent,
    validShortcut,
    cardSpeechKind,
    speakCard,
    engines: { browser: browserEngines },
    supported,
    useEngines,
    attachComposer,
    speakReply,
    readQuestion,
    announceCard,
    stopSpeaking,
    setSpokenReplies,
    makeSpokenSwitch,
    refresh: updateComposerControlsPublic,
    isVisible: alwaysVisible,
  };

  function cardSpeechKind(card) {
    if (!card || card.answered || card.retracted_at || card.replaced) return '';
    if (card.kind === 'question') return 'question';
    if (card.kind === 'needs') return card.system === true ? '' : 'card';
    if (['approval', 'permit', 'reach', 'private_secret'].includes(card.kind)) return 'card';
    if (card.kind === 'sudo') return card.state === 'waiting' ? 'card' : '';
    if (card.kind === 'command') return ['waiting', 'starting'].includes(card.state) ? 'card' : '';
    if (card.kind === 'check' && (card.steps || []).some((step) => step && step.agent === 'broken')) return 'card';
    return '';
  }

  function speakCard(card, anchor) {
    const kind = cardSpeechKind(card);
    if (kind === 'question') readQuestion(card, anchor);
    else if (kind === 'card') announceCard(card, anchor);
  }

  function stopClosedListening(state) {
    if (state.listening && !isRegisteredOpen(state.listening.registration)) stopListening('hidden');
  }

  globalScope.WCVoice = api;
})(typeof window === 'object' ? window : null);
