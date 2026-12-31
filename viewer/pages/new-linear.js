'use strict';
(() => {
  const params = new URLSearchParams(location.search);
  const id = params.get('linear_issue');
  if (!id) return;
  let issue = null;
  let category = null;
  const machine = params.get('machine');
  const project = params.get('project');
  const message = document.getElementById('nt-message');
  const hint = document.createElement('span');
  hint.className = 'hint issue-hint';
  message.after(hint);
  function ordinary(text) {
    hint.textContent = text;
    const link = document.createElement('a');
    link.href = '/wheelchair/app/new';
    link.textContent = 'Start an ordinary new thread';
    hint.append(' ', link);
  }
  window.WCNewLinear = {
    id, machine, project,
    get issue() { return issue; },
    selectCategory() {
      const select = document.getElementById('new-group');
      if (category !== null && [...select.options].some(option => option.value === category)) select.value = category;
    },
    async load(call) {
      try {
        const answer = await call('/linear-board/issues/' + encodeURIComponent(id) + '?' + new URLSearchParams({ machine, project }));
        issue = answer.item.issue;
        category = answer.item.group || 'none';
        message.value = [issue.title, answer.description].filter(Boolean).join('\n\n');
        const owner = issue.assignee;
        hint.textContent = issue.identifier + ' · ' + (owner?.me ? 'You have this now.' : owner ? owner.name + ' has this now. Starting assigns it to you. Saving for later leaves it with ' + owner.name.split(/\s+/)[0] + '.' : 'Nobody has this now. Starting assigns it to you.');
        this.selectCategory();
        message.dispatchEvent(new Event('input'));
      } catch (error) { ordinary('Could not load this issue: ' + error.message + '.'); }
    },
    add(body) { if (issue) body.linear = { issue_id: id, seen: issue.seen }; },
    failure(error, body, opener, retry) {
      const answer = error.body || {};
      if (answer.error === 'owner-changed') {
        window.WCBoardLinear.takeOn({ title: (answer.owner?.name || 'Nobody') + ' has ' + answer.identifier + ' now', text: 'Someone took this issue while you were writing. Take it anyway and start your thread?', opener, cancelText: 'Go back', confirmText: 'Take it anyway', proceed: () => { body.linear.seen = answer.seen; retry(); } });
        return true;
      }
      if (answer.error === 'issue-unavailable') {
        const banner = document.getElementById('form-error');
        banner.textContent = answer.detail;
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Start without the issue';
        button.addEventListener('click', () => { delete body.linear; button.disabled = true; retry(); });
        banner.append(' ', button);
        banner.hidden = false;
        return true;
      }
      return false;
    }
  };
})();
