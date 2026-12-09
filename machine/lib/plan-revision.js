'use strict';

// The committed state of one plan, read from one fixed commit so that its status and its revision
// can never come from two different heads. `git` runs `git <args>` in the checkout and returns its
// stdout, or throws when git fails.
//
// `revision` is the commit that last changed PLAN.md at `ref`, not the head itself: an unrelated
// commit does not change it. With `since` (a revision an approval was bound to) the answer also
// carries `accepted`: true when PLAN.md is still at that revision, or has moved on only by the
// lead's canonical audit lines inside `## Log`, each in its own commit (see auditOnlySince).
const SHA = /^[0-9a-f]{40}$/;
const CARD = /^[0-9A-Za-z-]{8,64}$/;

// Lead audit entries the protocol requires after an approval card is posted: the card's own id
// (capped candidate) and `Build accepted: approval <card>`. Nothing else is audit-only.
function auditLine(line, card) {
  return new RegExp(`^- (?:\\d{4}-\\d{2}-\\d{2}\\s*[—:-]\\s*)?(?:Build accepted: approval|Approval card:) ${card}\\.?$`).test(line);
}

// One commit's change to PLAN.md is audit-only when it is pure additions, every added line is blank,
// the Log heading, or a canonical audit line for `card`, and each added line sits inside `## Log`.
async function auditOnlyCommit(git, commit, file, card) {
  const diff = await git('diff', '--unified=0', `${commit}^`, commit, '--', file);
  const content = (await git('show', `${commit}:${file}`)).split('\n');
  const logAt = content.findIndex((line) => line === '## Log');
  if (logAt < 0) return false;
  let end = content.findIndex((line, i) => i > logAt && /^## /.test(line));
  if (end < 0) end = content.length;
  let line = 0, added = 0, inHunk = false;
  for (const text of diff.split('\n')) {
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (hunk) { if (hunk[1] === undefined || hunk[1] !== '0') return false; line = Number(hunk[2]) - 1; inHunk = true; continue; }
    if (!inHunk) continue;
    if (!text || /^(?:\\ No newline)/.test(text)) continue;
    if (text.startsWith('-') || !text.startsWith('+')) return false;
    const body = text.slice(1);
    const at = line++; // zero-based index of this added line in the new file
    if (body.trim() === '' || (body === '## Log' && at === logAt)) continue;
    if (at < logAt || at >= end) return false;
    if (!auditLine(body, card)) return false;
    added++;
  }
  return added > 0;
}

// Every PLAN.md-touching commit after `since` must be audit-only: a correction later reverted, or a
// net-zero edit, is still a change of plan.
async function auditOnlySince(git, since, head, file, card) {
  if (!card || !CARD.test(card)) return false;
  const rows = (await git('rev-list', '--parents', '--reverse', '--ancestry-path', `${since}..${head}`, '--', file)).split('\n').filter(Boolean);
  if (!rows.length) return false;
  for (const row of rows) {
    const [commit, ...parents] = row.split(' ');
    if (parents.length !== 1 || !await auditOnlyCommit(git, commit, file, card)) return false;
  }
  return true;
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
          accepted = await auditOnlySince(git, since, head, file, card);
        } catch { accepted = false; }
      }
    }
    state.accepted = accepted;
  }
  return state;
}

module.exports = { planState, auditOnlySince, SHA, CARD };
