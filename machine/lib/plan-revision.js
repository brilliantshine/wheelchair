'use strict';

// The committed state of one plan, read from one fixed commit so that its status and its revision
// can never come from two different heads. `git` runs `git <args>` in the checkout and returns its
// stdout, or throws when git fails.
//
// `revision` is the commit that last changed PLAN.md at `ref`, not the head itself: an unrelated
// commit does not change it. Any change to PLAN.md, including a later restore, is a new revision.

async function planState(git, ref, slug) {
  const head = (await git('rev-parse', '--verify', `${ref}^{commit}`)).trim();
  const file = `docs/plans/${slug}/PLAN.md`;
  let content = null;
  try { content = await git('show', `${head}:${file}`); } catch { content = null; }
  const status = content === null ? null : (content.match(/^status:\s*([^\s#]+)/m)?.[1] || null);
  const revision = content === null ? null : ((await git('log', '-1', '--format=%H', head, '--', file)).trim() || null);
  const state = { head, status, revision };
  return state;
}

module.exports = { planState };
