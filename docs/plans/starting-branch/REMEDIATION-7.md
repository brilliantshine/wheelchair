# Remediation 7 — Choose the branch threads start from

Attempt 7 checked `92668ea4d`. The Claude verifier's extra check said FAIL. The complete check gave no verdict:
OpenAI's safety filter (`cyber_policy`) stopped its GPT sessions three times (verifier-14, -16 and -17). That is a
setup problem, not a gap.

## Gap

**abort-keeps-named** (Claude verifier; reproduced by the sub-lead) — S7: an abort takes back a commit made by name
during the switch, but not the permission it gave. After the recovery `protocol/app/lead.md` names for a private file
(`--abort`, then switch again), a folder commit takes the file, its note does not name it, `check` answers `ready` and
the push publishes it. The same happens with a new round instead of the second switch.

In the same area, a naming attempt that commits nothing still gives the permission: when a raw commit already held the
file and the switch was then aborted (Claude verifier), and when a commit hook rejected the commit (a note of
verifier-17 before it was stopped, not a verdict).

Cause: `stage` (`machine/lib/base-switch.js`) saves the name in the member's record before the commit is made, whatever
becomes of it. `restore` never takes it back, and the next switch copies it.

## Task

R11. The lead decided: an abort restores the names exactly as they were when that switch began, and a name is recorded
only when the branch's tip holds that file once the command is done. Naming a file a raw commit already added still
clears it. Names carry over between rounds: that file was shared on purpose and nobody took it back.
