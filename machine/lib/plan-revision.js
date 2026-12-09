'use strict';

// The committed state of one plan, read from one fixed commit so that its status and its revision
// can never come from two different heads. `git` runs `git <args>` in the checkout and returns its
// stdout, or throws when git fails.
//
// `revision` is the commit that last changed PLAN.md at `ref`, not the head itself: an unrelated
// commit does not change it. With `since` (a revision an approval was bound to) the answer also
// carries `accepted`: true when PLAN.md is still at that revision, or has moved on only by the
// lead's acceptance bookkeeping (a Log line `Build accepted: approval <card>` and nothing else).
const SHA = /^[0-9a-f]{40}$/;
const CARD = /^[0-9A-Za-z-]{8,64}$/;

function bookkeepingOnly(diff, card) {
  if (!card || !CARD.test(card)) return false;
  const lines = diff.split('\n').filter((line) => line && !/^(?:diff |index |--- |\+\+\+ |@@ )/.test(line) && !/^\+\s*$/.test(line));
  // A different revision with the same text is still not the revision that was approved.
  if (!lines.some((line) => line !== '+## Log')) return false;
  // Only added lines: the Log heading, if the Log is new, and the acceptance entry itself.
  const entry = new RegExp(`^\\+\\s*[-*]\\s.*Build accepted: approval ${card}(?![0-9A-Za-z-])`);
  return lines.every((line) => line === '+## Log' || entry.test(line));
}

async function planState(git, ref, slug, { since, card } = {}) {
  const head = (await git('rev-parse', '--verify', `${ref}^{commit}`)).trim();
  const file = `docs/plans/${slug}/PLAN.md`;
  let content = null;
  try { content = await git('show', `${head}:${file}`); } catch { content = null; }
  const status = content === null ? null : (content.match(/^status:\s*([^\s#]+)/m)?.[1] || null);
  const revision = content === null ? null : ((await git('log', '-1', '--format=%H', head, '--', file)).trim() || null);
  const state = { head, status, revision };
  if (since !== undefined) {
    let accepted = false;
    if (SHA.test(since) && revision) {
      if (revision === since) accepted = true;
      else {
        try {
          await git('merge-base', '--is-ancestor', since, head);
          accepted = bookkeepingOnly(await git('diff', '--unified=0', since, head, '--', file), card);
        } catch { accepted = false; }
      }
    }
    state.accepted = accepted;
  }
  return state;
}

module.exports = { planState, bookkeepingOnly, SHA, CARD };
