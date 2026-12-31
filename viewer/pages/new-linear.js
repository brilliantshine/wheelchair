'use strict';
// The New thread screen opened from a Linear issue (?linear_issue=): fills the message and the
// category, says who has the issue, and handles an issue that changed before Start.
(() => {
  const params = new URLSearchParams(location.search);
  const id = params.get('linear_issue');
  if (!id) return;
  const machine = params.get('machine');
  const project = params.get('project');
  const message = document.getElementById('nt-message');
  const hint = document.createElement('span');
  hint.className = 'hint issue-hint';
  message.after(hint);
  // The issue's text replaces what is in the box, so nothing is typed before it arrives.
  message.disabled = true;
  let issue = null;
  let category = null;
  let linked = true;

  function unavailable(text = 'Could not load this issue.') {
    message.disabled = false;
    hint.textContent = text;
    const link = document.createElement('a');
    link.href = '/wheelchair/app/new';
    link.textContent = 'Start an ordinary new thread';
    hint.append(' ', link);
  }

  function ownerText(owner) {
    if (!owner) return 'Nobody has this now. Starting assigns it to you.';
    if (owner.me) return 'You have this now.';
    return `${owner.name} has this now. Starting assigns it to you. Saving for later leaves it with ${owner.name.split(/\s+/)[0]}.`;
  }

  // `button` is Start or Save: pressing it again sends what the form holds at that moment.
  function ownerChanged(answer, button) {
    const { owner, identifier, seen } = answer;
    window.WCBoardLinear.takeOn({
      title: `${owner ? owner.name : 'Nobody'} has ${identifier} now`,
      text: owner ? 'Someone took this issue while you were writing. Take it anyway and start your thread?'
        : 'Its owner changed while you were writing. Take it and start your thread?',
      opener: button, cancelText: 'Go back', confirmText: 'Take it anyway',
      proceed: () => { issue.seen = seen; button.click(); }
    });
  }

  function leaveIssue(detail, button, verb) {
    const banner = document.getElementById('form-error');
    banner.textContent = detail + ' ';
    const without = document.createElement('button');
    without.type = 'button';
    without.textContent = verb + ' without the issue';
    without.addEventListener('click', () => {
      linked = false;
      hint.textContent = 'This thread will not be linked to the issue.';
      without.disabled = true;
      button.click();
    });
    banner.append(without);
    banner.hidden = false;
  }

  window.WCNewLinear = {
    project,
    get issue() { return issue; },
    unavailable,
    selectCategory() {
      const select = document.getElementById('new-group');
      if (category !== null && [...select.options].some(option => option.value === category)) select.value = category;
    },
    async load(call) {
      let answer;
      try {
        answer = await call('/linear-board/issues/' + encodeURIComponent(id) + '?' + new URLSearchParams({ machine, project }));
      } catch (error) {
        unavailable(`Could not load this issue: ${error.message.replace(/\.$/, '')}.`);
        return;
      }
      issue = answer.item.issue;
      category = answer.item.group || 'none';
      message.disabled = false;
      message.value = [issue.title, answer.description].filter(Boolean).join('\n\n');
      hint.textContent = `${issue.identifier} · ${ownerText(issue.assignee)}`;
      this.selectCategory();
      message.dispatchEvent(new Event('input'));
    },
    add(body) { if (linked) body.linear = { issue_id: id, seen: issue.seen }; },
    // True when the page has said what to do next about this refusal.
    failure(error, button, verb) {
      const answer = error.body || {};
      if (answer.error === 'owner-changed') { ownerChanged(answer, button); return true; }
      if (answer.error === 'issue-unavailable') { leaveIssue(answer.detail, button, verb); return true; }
      return false;
    }
  };
})();
