(() => {
  'use strict';
  let note = '', chatOn = false, epoch = 0;
  let dialog, thread, opener, base, chat, filteredNote, pending, failures, previewOpen, noteSeq, chatSeq;
  const node = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  async function request(body) {
    const res = await fetch('/wheelchair/api/reports', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `http ${res.status}`);
    return data;
  }
  function unchecked() { return new Set([...(base?.unchecked || []), ...(chatOn ? chat?.unchecked || [] : []), ...(filteredNote?.unchecked || [])]); }
  function joined() {
    if (!base) return '';
    const n = unchecked().size;
    const header = base.parts.header + (n ? `\nKeys saved on ${n} ${n === 1 ? 'machine' : 'machines'} couldn't be checked for.` : '');
    return [header, `What went wrong\n${filteredNote?.text || '(nothing written)'}`, ...(chatOn && chat?.text ? [`Recent chat\n${chat.text}`] : []), base.parts.details, base.parts.browser_errors, base.parts.logs].filter(Boolean).join('\n\n');
  }
  function renderText(target, text) {
    target.replaceChildren();
    const pattern = /\[filtered [^\]\n]+\]/g; let last = 0, match;
    while ((match = pattern.exec(text))) { target.append(document.createTextNode(text.slice(last, match.index)), node('span', 'pr-marker', match[0])); last = pattern.lastIndex; }
    target.append(document.createTextNode(text.slice(last)));
  }
  function refresh() {
    if (!dialog) return;
    const n = unchecked().size;
    dialog.querySelector('.pr-reminder').textContent = n ? `Read the report before sharing. The filter can miss things, and keys saved on ${n} ${n === 1 ? 'machine' : 'machines'} couldn't be checked for.` : 'Read the report before sharing. The filter can miss things.';
    const disabled = !base || Object.values(pending).some(Boolean) || Object.values(failures).some(Boolean);
    dialog.querySelectorAll('.pr-save').forEach(b => { b.disabled = disabled; });
    const notice = dialog.querySelector('.pr-notice'); notice.replaceChildren();
    if (pending.base) notice.textContent = 'Gathering report…';
    else if (base?.missing?.length) {
      notice.append(node('strong', '', 'Some logs are missing'));
      const unreachable = base.missing.filter(x => x.reason === 'unreachable').length;
      const outdated = base.missing.filter(x => x.reason === 'outdated').length;
      if (unreachable) notice.append(node('p', '', unreachable === 1 ? "One machine couldn't be reached. Its logs aren't in this report. You can still save it." : `${unreachable} machines couldn't be reached. Their logs aren't in this report. You can still save it.`));
      if (outdated) notice.append(node('p', '', outdated === 1 ? 'One machine needs a wheelchair update before its logs can be included.' : `${outdated} machines need a wheelchair update before their logs can be included.`));
    }
    const error = dialog.querySelector('.pr-error'); error.replaceChildren();
    for (const part of ['base', 'chat', 'note']) if (failures[part]) {
      error.append(node('p', '', failures[part])); const retry = node('button', '', 'Try again'); retry.type = 'button'; retry.onclick = () => gather(part, true); error.append(retry);
    }
    dialog.querySelector('.pr-empty-chat').hidden = !(chatOn && chat && !chat.text && !pending.chat);
    const preview = dialog.querySelector('.pr-preview'); preview.hidden = !previewOpen || !base; renderText(preview, joined());
  }
  async function gather(part, retry = false) {
    const generation = epoch, sequence = part === 'note' ? ++noteSeq : part === 'chat' ? ++chatSeq : 0;
    if (part === 'note' && !note.trim()) { filteredNote = null; pending.note = false; failures.note = ''; refresh(); return; }
    pending[part] = true; failures[part] = ''; refresh();
    const body = part === 'base' ? { part, ...(thread ? { thread } : {}), ...window.wcBrowserErrors.snapshot(), client: { user_agent: navigator.userAgent, width: innerWidth, height: innerHeight } } : part === 'chat' ? { part, thread } : { part, note, ...(retry ? { retry: true } : {}) };
    try {
      const result = await request(body);
      if (generation !== epoch || (part === 'note' && sequence !== noteSeq) || (part === 'chat' && (!chatOn || sequence !== chatSeq))) return;
      if (part === 'base') base = result; else if (part === 'chat') chat = result; else filteredNote = result;
    } catch (e) {
      if (generation !== epoch || (part === 'note' && sequence !== noteSeq) || (part === 'chat' && (!chatOn || sequence !== chatSeq))) return;
      failures[part] = e.message;
    } finally {
      if (generation === epoch && (part !== 'note' || sequence === noteSeq) && (part !== 'chat' || (chatOn && sequence === chatSeq))) { pending[part] = false; refresh(); }
    }
  }
  function close() { if (!dialog) return; epoch++; dialog.remove(); dialog = null; const target = typeof opener === 'function' ? opener() : opener; if (target?.isConnected) target.focus(); }
  function open(options = {}) {
    if (dialog) close(); thread = options.thread; opener = options.opener; base = chat = filteredNote = null; pending = {}; failures = {}; previewOpen = false; noteSeq = 0; chatSeq = 0; epoch++;
    const shade = node('div', 'pr-shade'); dialog = shade; const box = node('section', 'pr-dialog'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'pr-title');
    const head = node('div', 'pr-head'); const title = node('h1', '', 'Report a problem'); title.id = 'pr-title'; const x = node('button', 'pr-close', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = close; head.append(title, x);
    const body = node('div', 'pr-body'); const label = node('label', '', 'What went wrong?'); label.htmlFor = 'pr-note'; const textarea = node('textarea', 'pr-note'); textarea.id = 'pr-note'; textarea.maxLength = 4000; textarea.placeholder = 'Describe what happened'; textarea.value = note; textarea.oninput = () => { note = textarea.value; gather('note'); }; body.append(label, textarea);
    if (thread) { const row = node('label', 'pr-chat-row'); const desc = node('span'); desc.append(node('strong', '', 'Add recent chat messages'), node('small', '', 'From this thread')); const check = node('input'); check.type = 'checkbox'; check.checked = chatOn; check.setAttribute('role', 'switch'); check.onchange = () => { chatOn = check.checked; if (chatOn) { previewOpen = true; gather('chat'); } else { chatSeq++; chat = null; pending.chat = false; failures.chat = ''; refresh(); } }; row.append(desc, check); body.append(row); }
    const empty = node('p', 'pr-empty-chat', 'No chat messages could be read'); empty.hidden = true; body.append(empty, node('div', 'pr-notice'), node('div', 'pr-error'));
    const included = node('p', 'pr-list'); included.append(node('strong', '', 'Included'), document.createElement('br'), document.createTextNode(`App and machine logs, browser errors, version${thread ? ' and thread details' : ''}.`)); const filtered = node('p', 'pr-list'); filtered.append(node('strong', '', 'Filtered out'), document.createElement('br'), document.createTextNode('Passwords, keys, names, email addresses and folder paths.')); const toggle = node('button', '', 'Preview report'); toggle.type = 'button'; toggle.onclick = () => { previewOpen = !previewOpen; refresh(); }; const preview = node('pre', 'pr-preview'); body.append(included, filtered, toggle, preview);
    const foot = node('div', 'pr-foot'); const reminder = node('div', 'pr-reminder'); const download = node('button', 'primary pr-save', 'Download'); const copy = node('button', 'pr-save', 'Copy'); download.type = copy.type = 'button';
    download.onclick = () => { const date = new Date(), pad = v => String(v).padStart(2, '0'); const name = `wheelchair-report-${date.getFullYear()}${pad(date.getMonth()+1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.txt`; const url = URL.createObjectURL(new Blob([joined()], { type: 'text/plain;charset=utf-8' })); const a = node('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    copy.onclick = async () => { try { if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(joined()); else { const temp = node('textarea'); temp.value = joined(); box.append(temp); temp.select(); const ok = document.execCommand('copy'); temp.remove(); if (!ok) throw new Error('copy failed'); } copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 2000); } catch (_) { dialog.querySelector('.pr-copy-error').textContent = "Couldn't copy. Use Download instead."; } };
    foot.append(reminder, download, copy, node('div', 'pr-copy-error')); box.append(head, body, foot); shade.append(box); document.body.append(shade); shade.onclick = e => { if (e.target === shade) close(); }; shade.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } else if (e.key === 'Tab') { const items = [...box.querySelectorAll('button:not(:disabled), textarea, input')].filter(el => el.offsetParent !== null); const i = items.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); items.at(-1)?.focus(); } else if (!e.shiftKey && i === items.length - 1) { e.preventDefault(); items[0]?.focus(); } } }; x.focus(); gather('base'); if (note.trim()) gather('note'); if (thread && chatOn) gather('chat');
  }
  window.wcProblemReport = { open };
})();
