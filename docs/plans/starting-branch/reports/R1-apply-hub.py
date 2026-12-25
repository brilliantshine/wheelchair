# Run by R1-apply.py, which provides replace().
H = 'viewer/app/base-switch.js'

# Phase 1.
replace(H, r"""      Object.assign(saved, { step: 'moved', before: reply.before, tip: reply.tip, remote_tip: reply.remote_tip });
    });
    const changed = reply.nothing_to_replay ? 'The thread had no changes of its own, so it now starts' : 'Your changes are moved';
    if (reply.remote_tip) {
      return answer(true, 'moved', `${changed} onto""", r"""      Object.assign(saved, { step: 'moved', before: reply.before, tip: reply.tip, remote_tip: reply.remote_tip,
        ...(reply.nothing_to_replay ? { nothing: true } : {}) });
    });
    if (reply.remote_tip) {
      const changed = movedText(thread._base_switch[key]);
      return answer(true, 'moved', `${changed} onto""")
replace(H, r"""    // Never pushed: nothing on GitHub to finish.
    const cleared = await ask(hub, thread, key, mark, 'clear');
    if (cleared.outcome !== 'cleared') return unanswered(mark, cleared.reason || 'the switch could not be closed');
    return end(hub, id, key, mark, answer(true, 'moved', `${changed} onto \`${mark.to}\`. The branch was never pushed, so the switch is finished.`, { tip: reply.tip }));
  }""", r"""    return closeUnpushed(hub, thread, key, thread._base_switch[key]);
  }""")
replace(H, r"""// Phase 1: `start` (also resuming it) or `continue`.""", r"""const movedText = mark => mark.nothing ? 'The thread had no changes of its own, so it now starts' : 'Your changes are moved';

// The end of phase 1 for a branch that was never pushed: there is nothing on GitHub to finish. Every
// command that still finds the moved mark comes here, so a lost `clear` is sent again.
async function closeUnpushed(hub, thread, key, mark, ended) {
  const cleared = await ask(hub, thread, key, mark, 'clear');
  if (cleared.outcome !== 'cleared') return unanswered(mark, cleared.reason || 'the switch could not be closed');
  return end(hub, thread.id, key, mark, answer(true, 'moved', `${movedText(mark)} onto \`${mark.to}\`. The branch was never pushed, so the switch is finished.`, { tip: mark.tip }), ended);
}

// Phase 1: `start` (also resuming it) or `continue`.""")
replace(H, r"""function alreadyMoved(thread, key, mark) {
  return""", r"""function alreadyMoved(hub, thread, key, mark) {
  if (!mark.remote_tip) return closeUnpushed(hub, thread, key, mark);
  return""")
replace(H, r"""    return PHASE_ONE.includes(mark.step) ? move(hub, id, key, 'start') : alreadyMoved(thread, key, mark);""",
        r"""    return PHASE_ONE.includes(mark.step) ? move(hub, id, key, 'start') : alreadyMoved(hub, thread, key, mark);""")
replace(H, r"""  if (!PHASE_ONE.includes(mark.step)) return alreadyMoved(thread, key, mark);""",
        r"""  if (!PHASE_ONE.includes(mark.step)) return alreadyMoved(hub, thread, key, mark);""")

# Finish.
replace(H, r"""first.`);
  const done = async note => {""", r"""first.`);
  if (!mark.remote_tip) return closeUnpushed(hub, thread, key, mark, { commit });
  const done = async note => {""")
replace(H, r"""  if (why) return no(`Not finished: ${why}. The switch is still pending.`);
  const url""", r"""  if (why) return no(`Not finished: ${why}. The switch is still pending.`);
  // Everything the machine refuses a push for is asked before anything is saved or changed.
  const checked = await ask(hub, thread, key, mark, 'check', { commit });
  if (checked.outcome === 'unanswered') return unanswered(mark, checked.reason);
  if (checked.outcome !== 'ready' && checked.outcome !== 'pushed') return notPushed(thread, key, checked);
  const url""")
replace(H, r"""  // Saved before the pull request changes; the base it had first is the one an abort puts back.
  thread = await update(hub, id, key, mark.operation, (fresh, saved) => {
    Object.assign(saved, { step: 'finishing', commit });
    if (view && !saved.pr) saved.pr = { url, base: view.baseRefName };
  });
  mark = thread._base_switch[key];
  const landed""", r"""  const landed""")
replace(H, r"""follow the merged path.`);
  }
""", r"""follow the merged path.`);
  }
  // Saved before the pull request changes; the base it had first is the one an abort puts back.
  thread = await update(hub, id, key, mark.operation, (fresh, saved) => {
    Object.assign(saved, { step: 'finishing', commit });
    if (view && !saved.pr) saved.pr = { url, base: view.baseRefName };
  });
  mark = thread._base_switch[key];
""")
replace(H, r"""  const pushes = `run \`wc.js session switch-base --finish <commit>${flag(thread, key)}\` again`;
  if (reply.outcome === 'not_pushed' && reply.remote === 'unreadable') {
    return no(`The push failed and the branch on GitHub could not be read (${reply.reason}). Nothing more changed and the switch is still pending; ${pushes}.`, { remote: 'unreadable' });
  }
  if (reply.outcome === 'not_pushed' && reply.remote === 'other') {
    return no(`Someone else moved the thread's branch on GitHub. Nothing more changed and the switch is still pending: run \`${abortCommand(thread, key)}\`, merge their commits in and switch again.`, { remote: 'other' });
  }
""", r"""  if (reply.outcome === 'not_pushed' && ['unreadable', 'other'].includes(reply.remote)) return notPushed(thread, key, reply);
""")
replace(H, r"""  return no(`The push did not happen: ${reply.reason}.${restored} The switch is still pending; fix that and ${pushes}.`, reply.remote ? { remote: reply.remote } : {});
}""", r"""  return notPushed(thread, key, reply, restored);
}
// Why a push, or the check before it, did not go through.
function notPushed(thread, key, reply, restored = '') {
  const pushes = `run \`wc.js session switch-base --finish <commit>${flag(thread, key)}\` again`;
  if (reply.remote === 'unreadable') {
    return no(`The push failed and the branch on GitHub could not be read (${reply.reason}). Nothing more changed and the switch is still pending; ${pushes}.`, { remote: 'unreadable' });
  }
  if (reply.remote === 'other') {
    return no(`Someone else moved the thread's branch on GitHub. Nothing more changed and the switch is still pending: run \`${abortCommand(thread, key)}\`, merge their commits in and switch again.`, { remote: 'other' });
  }
  return no(`The push did not happen: ${reply.reason}.${restored} The switch is still pending; fix that and ${pushes}.`, reply.remote ? { remote: reply.remote } : {});
}""")

# Abort.
replace(H, r"""  const still = 'The switch is still pending; run the same command again.';
  let changed = false;
  if (mark.pr) {
    let view;
    try { view = await readPr(mark.pr.url); }
    catch { return no(`Couldn't reach GitHub to put the pull request's base back. ${still}`); }
    if (view.state === 'OPEN' && view.baseRefName === mark.to && mark.pr.base !== mark.to) {
      try { await editBase(mark.pr.url, mark.pr.base); changed = true; }
      catch (error) { return no(`Couldn't put the pull request's base back (${firstLine(error)}). ${still}`); }
    }
  }
  const reply = await ask(hub, thread, key, mark, 'abort', archive && !mark.commit ? { offline_ok: true } : {});
""", r"""  const still = 'The switch is still pending; run the same command again.';
  const offline = archive && !mark.commit ? { offline_ok: true } : {};
  // Everything the machine refuses an abort for is asked before the pull request changes.
  let reply = await ask(hub, thread, key, mark, 'check', offline);
  if (reply.outcome === 'ready') {
    if (mark.pr) {
      let view;
      try { view = await readPr(mark.pr.url); }
      catch { return no(`Couldn't reach GitHub to put the pull request's base back. ${still}`); }
      if (view.state === 'OPEN' && view.baseRefName === mark.to && mark.pr.base !== mark.to) {
        try { await editBase(mark.pr.url, mark.pr.base); }
        catch (error) { return no(`Couldn't put the pull request's base back (${firstLine(error)}). ${still}`); }
      }
    }
    reply = await ask(hub, thread, key, mark, 'abort', offline);
  }
""")
replace(H, r"""  if (reply.code === 'pushed') {
    // GitHub has the moved branch, so the pull request stays on the new base.
    if (changed) {
      try { await editBase(mark.pr.url, mark.to); }
      catch (error) { return no(`GitHub has the moved branch, but the pull request's base could not be set to \`${mark.to}\` again (${firstLine(error)}). ${still}`); }
    }
    return""", r"""  // GitHub has the moved branch, so the pull request stays on the new base.
  if (reply.code === 'pushed') {
    return""")
