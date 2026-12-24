(() => {
  'use strict';
  let note = '',
    chatOn = false,
    epoch = 0;
  let dialog,
    thread,
    opener,
    send,
    base,
    chat,
    filteredNote,
    pending,
    failures,
    previewOpen,
    noteSeq,
    chatSeq,
    noteTimer;
  const node = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  function unchecked() {
    return new Set([
      ...(base?.unchecked || []),
      ...(chatOn ? chat?.unchecked || [] : []),
      ...(filteredNote?.unchecked || []),
    ]);
  }
  function joined() {
    if (!base) return '';
    const n = unchecked().size;
    const header =
      base.parts.header +
      (n ? `\nKeys saved on ${n} ${n === 1 ? 'machine' : 'machines'} couldn't be checked for.` : '');
    return [
      header,
      `What went wrong\n${filteredNote?.text || '(nothing written)'}`,
      ...(chatOn && chat?.text ? [`Recent chat\n${chat.text}`] : []),
      base.parts.details,
      base.parts.browser_errors,
      base.parts.logs,
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  function renderText(target, text) {
    target.replaceChildren();
    const pattern = /\[filtered [^\]\n]+\]/g;
    let last = 0,
      match;
    while ((match = pattern.exec(text))) {
      target.append(
        document.createTextNode(text.slice(last, match.index)),
        node('span', 'pr-marker', match[0]),
      );
      last = pattern.lastIndex;
    }
    target.append(document.createTextNode(text.slice(last)));
  }
  function refresh() {
    if (!dialog) return;
    const box = dialog.querySelector('.pr-dialog');
    const active = document.activeElement;
    const n = unchecked().size;
    dialog.querySelector('.pr-reminder').textContent = n
      ? `Read the report before sharing. The filter can miss things, and keys saved on ${n} ${n === 1 ? 'machine' : 'machines'} couldn't be checked for.`
      : 'Read the report before sharing. The filter can miss things.';
    const disabled = !base || Object.values(pending).some(Boolean) || Object.values(failures).some(Boolean);
    dialog.querySelectorAll('.pr-save').forEach((b) => {
      b.disabled = disabled;
    });
    const notice = dialog.querySelector('.pr-notice');
    notice.replaceChildren();
    if (pending.base) notice.textContent = 'Gathering report…';
    else if (base?.missing?.length) {
      notice.append(node('strong', '', 'Some logs are missing'));
      const unreachable = base.missing.filter((x) => x.reason === 'unreachable').length;
      const outdated = base.missing.filter((x) => x.reason === 'outdated').length;
      if (unreachable)
        notice.append(
          node(
            'p',
            '',
            unreachable === 1
              ? "One machine couldn't be reached. Its logs aren't in this report. You can still save it."
              : `${unreachable} machines couldn't be reached. Their logs aren't in this report. You can still save it.`,
          ),
        );
      if (outdated)
        notice.append(
          node(
            'p',
            '',
            outdated === 1
              ? 'One machine needs a wheelchair update before its logs can be included.'
              : `${outdated} machines need a wheelchair update before their logs can be included.`,
          ),
        );
    }
    const error = dialog.querySelector('.pr-error');
    error.replaceChildren();
    for (const part of ['base', 'chat', 'note'])
      if (failures[part]) {
        error.append(node('p', '', failures[part]));
        const retry = node('button', '', 'Try again');
        retry.type = 'button';
        retry.onclick = async () => {
          const generation = epoch;
          box.focus();
          await gather(part, true);
          if (generation === epoch && dialog && failures[part])
            dialog.querySelector(`.pr-error button[data-part="${part}"]`)?.focus();
        };
        retry.dataset.part = part;
        error.append(retry);
      }
    dialog.querySelector('.pr-empty-chat').hidden = !(chatOn && chat && !chat.text && !pending.chat);
    dialog.querySelectorAll('.pr-list').forEach((item) => {
      item.hidden = previewOpen;
    });
    const preview = dialog.querySelector('.pr-preview');
    preview.hidden = !previewOpen || !base;
    renderText(preview, joined());
    dialog.querySelector('.pr-toggle').setAttribute('aria-expanded', String(previewOpen));
    if (active !== document.body && (!active.isConnected || active.disabled || active.hidden)) box.focus();
  }
  async function gather(part, retry = false) {
    const generation = epoch,
      sequence = part === 'note' ? ++noteSeq : part === 'chat' ? ++chatSeq : 0;
    if (part === 'note' && !note.trim()) {
      filteredNote = null;
      pending.note = false;
      failures.note = '';
      refresh();
      return;
    }
    pending[part] = true;
    failures[part] = '';
    refresh();
    const body =
      part === 'base'
        ? {
            part,
            ...(thread ? { thread } : {}),
            ...window.wcBrowserErrors.snapshot(),
            client: { user_agent: navigator.userAgent, width: innerWidth, height: innerHeight },
          }
        : part === 'chat'
          ? { part, thread }
          : { part, note, ...(retry ? { retry: true } : {}) };
    try {
      const result = await send(body);
      if (
        generation !== epoch ||
        (part === 'note' && sequence !== noteSeq) ||
        (part === 'chat' && (!chatOn || sequence !== chatSeq))
      )
        return;
      if (part === 'base') base = result;
      else if (part === 'chat') chat = result;
      else filteredNote = result;
    } catch (e) {
      if (
        generation !== epoch ||
        (part === 'note' && sequence !== noteSeq) ||
        (part === 'chat' && (!chatOn || sequence !== chatSeq))
      )
        return;
      failures[part] = e.message;
    } finally {
      if (
        generation === epoch &&
        (part !== 'note' || sequence === noteSeq) &&
        (part !== 'chat' || (chatOn && sequence === chatSeq))
      ) {
        pending[part] = false;
        refresh();
      }
    }
  }
  function close() {
    if (!dialog) return;
    clearTimeout(noteTimer);
    epoch++;
    document.removeEventListener('focusin', keepFocus);
    dialog.remove();
    dialog = null;
    const target = typeof opener === 'function' ? opener() : opener;
    if (target?.isConnected) target.focus();
  }
  function keepFocus(event) {
    if (dialog && !dialog.contains(event.target)) dialog.querySelector('.pr-dialog').focus();
  }
  function buildHead() {
    const head = node('div', 'pr-head');
    const title = node('h1', '', 'Report a problem');
    title.id = 'pr-title';
    const x = node('button', 'pr-close', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.onclick = close;
    head.append(title, x);
    return head;
  }
  function buildBody() {
    const body = node('div', 'pr-body');
    const label = node('label', '', 'What went wrong?');
    label.htmlFor = 'pr-note';
    const textarea = node('textarea', 'pr-note');
    textarea.id = 'pr-note';
    textarea.maxLength = 4000;
    textarea.placeholder = 'Describe what happened';
    textarea.value = note;
    textarea.oninput = () => {
      note = textarea.value;
      noteSeq++;
      clearTimeout(noteTimer);
      failures.note = '';
      pending.note = !!note.trim();
      if (!pending.note) filteredNote = null;
      refresh();
      if (pending.note) noteTimer = setTimeout(() => gather('note'), 400);
    };
    body.append(label, textarea);
    if (thread) {
      const row = node('label', 'pr-chat-row');
      const desc = node('span');
      desc.append(node('strong', '', 'Add recent chat messages'), node('small', '', 'From this thread'));
      const check = node('input');
      check.type = 'checkbox';
      check.checked = chatOn;
      check.setAttribute('role', 'switch');
      check.onchange = () => {
        chatOn = check.checked;
        if (chatOn) {
          previewOpen = true;
          gather('chat');
        } else {
          chatSeq++;
          chat = null;
          pending.chat = false;
          failures.chat = '';
          refresh();
        }
      };
      row.append(desc, check);
      body.append(row);
    }
    const empty = node('p', 'pr-empty-chat', 'No chat messages could be read');
    empty.hidden = true;
    body.append(empty, node('div', 'pr-notice'), node('div', 'pr-error'));
    const included = node('p', 'pr-list');
    included.append(
      node('strong', '', 'Included'),
      document.createElement('br'),
      document.createTextNode(
        `App and machine logs, browser errors, version${thread ? ' and thread details' : ''}.`,
      ),
    );
    const filtered = node('p', 'pr-list');
    filtered.append(
      node('strong', '', 'Filtered out'),
      document.createElement('br'),
      document.createTextNode('Passwords, keys, names, email addresses and folder paths.'),
    );
    const toggle = node('button', 'pr-toggle', 'Preview report');
    toggle.type = 'button';
    toggle.onclick = () => {
      previewOpen = !previewOpen;
      refresh();
    };
    const preview = node('pre', 'pr-preview');
    preview.tabIndex = 0;
    preview.setAttribute('aria-label', 'Report preview');
    body.append(included, filtered, toggle, preview);
    return body;
  }
  function buildFoot(box) {
    const foot = node('div', 'pr-foot');
    const reminder = node('div', 'pr-reminder');
    const download = node('button', 'primary pr-save', 'Download');
    const copy = node('button', 'pr-save', 'Copy');
    download.type = copy.type = 'button';
    download.onclick = () => {
      const date = new Date(),
        pad = (v) => String(v).padStart(2, '0');
      const name = `wheelchair-report-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.txt`;
      const url = URL.createObjectURL(new Blob([joined()], { type: 'text/plain;charset=utf-8' }));
      const a = node('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    copy.onclick = async () => {
      const generation = epoch;
      dialog.querySelector('.pr-copy-error').textContent = '';
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(joined());
        else {
          const temp = node('textarea');
          temp.value = joined();
          box.append(temp);
          temp.select();
          const ok = document.execCommand('copy');
          temp.remove();
          copy.focus();
          if (!ok) throw new Error('copy failed');
        }
        if (generation !== epoch) return;
        copy.textContent = 'Copied';
        setTimeout(() => {
          if (generation === epoch) copy.textContent = 'Copy';
        }, 2000);
      } catch (_) {
        if (generation === epoch)
          dialog.querySelector('.pr-copy-error').textContent = "Couldn't copy. Use Download instead.";
      }
    };
    foot.append(reminder, download, copy, node('div', 'pr-copy-error'));
    return foot;
  }
  function open(options = {}) {
    if (dialog) close();
    thread = options.thread;
    opener = options.opener;
    send = options.send;
    base = chat = filteredNote = null;
    pending = {};
    failures = {};
    previewOpen = false;
    noteSeq = 0;
    chatSeq = 0;
    epoch++;
    const shade = node('div', 'pr-shade');
    dialog = shade;
    const box = node('section', 'pr-dialog');
    box.tabIndex = -1;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'pr-title');
    const head = buildHead();
    const body = buildBody();
    const foot = buildFoot(box);
    box.append(head, body, foot);
    shade.append(box);
    document.body.append(shade);
    document.addEventListener('focusin', keepFocus);
    shade.onmousedown = (e) => {
      if (e.target !== shade && !e.target.closest('button, textarea, input, [tabindex]')) box.focus();
    };
    shade.onclick = (e) => {
      if (e.target === shade) close();
    };
    shade.onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === 'Tab') {
        const items = [
          ...box.querySelectorAll('button:not(:disabled), textarea, input, .pr-preview[tabindex]'),
        ].filter((el) => el.offsetParent !== null);
        const i = items.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) {
          e.preventDefault();
          items.at(-1)?.focus();
        } else if (!e.shiftKey && (i === -1 || i === items.length - 1)) {
          e.preventDefault();
          items[0]?.focus();
        }
      }
    };
    head.querySelector('.pr-close').focus();
    gather('base');
    if (note.trim()) gather('note', true);
    if (thread && chatOn) {
      previewOpen = true;
      gather('chat');
    }
  }
  window.wcProblemReport = { open };
})();
