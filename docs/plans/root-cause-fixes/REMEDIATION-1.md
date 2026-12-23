# Remediation 1

Verification attempt 1 on `55b725955` (verifier wc-b206865f28a7-verifier, claude-opus-5-5): FAIL, 2 gaps, both normal-use (misplaced text this change introduced), none rare.

## Gaps (verbatim)

GAP: S6 guide `Source:` references (CONTRIBUTING.md:47) — The new cause and shortcut paragraph sits between the existing "**Full** checks…" paragraph and the `Source:` line that backed it. That old `Source:` line (lead.md:254-268, verification levels) now comes after the "For quick…" paragraph. The Full/Quick/Skip claims are now followed directly by a `Source:` line citing realism.md:49-61, verifier.md:50-54, verifier.md:141-146 and lead.md:369-372, none of which say what that paragraph says. This is the same defect T5 fixed in four other places; T5's check only looked for two `Source:` lines in a row, so it missed this one. — `docs/guide/review-and-verification.md:19` (Full paragraph), `:21` (new paragraph), `:23` (its Source), `:25`/`:27` (the old Source, after the quick paragraph)

GAP: S2 placement of "Too-big causes" in step 1 — The new `#### Too-big causes` heading was added in the middle of step 1. So the existing package rule ("An ask needing several pull requests … is too big for one planned feature", the `package: true` offer, the coordinator hand-off) and "Not sure which? A few files and nothing parallel is small" now sit under the Too-big causes heading. They have nothing to do with causes, and the words "too big" make the mix-up worse. The subsection should come at the end of step 1, or those paragraphs should move back above it. — `protocol/app/lead.md:322` (heading), `:374-385` (old step-1 text now under it), `:387` (next heading, `### 2. Ideation`)

Not a gap (verifier noted, sub-lead confirmed): about 40 older guide citations point at blank lines; checked lead.md:27, :93, :293 — blank at the merge-base 3fffafc33 too, so pre-existing drift (D13).

Order: R1 then R2 (both touch docs/guide/review-and-verification.md). Both fixes are scripted line moves the sub-lead tested on a scratch copy: /tmp/rcf/r1.py, /tmp/rcf/r2.py.

## R1 brief

# Task R1 — remediation for gap 1: guide Source line under its own paragraph

Plan slug: `root-cause-fixes`, task R1 (verification attempt 1, gap 1). Lead session: `wc-b206865f28a7-lead`.

Gap (verbatim from the verifier): "S6 guide `Source:` references (CONTRIBUTING.md:47) — The new cause and shortcut paragraph sits between the existing "**Full** checks…" paragraph and the `Source:` line that backed it. That old `Source:` line (lead.md:254-268, verification levels) now comes after the "For quick…" paragraph. The Full/Quick/Skip claims are now followed directly by a `Source:` line citing realism.md:49-61, verifier.md:50-54, verifier.md:141-146 and lead.md:369-372, none of which say what that paragraph says. — `docs/guide/review-and-verification.md:19`, `:21`, `:23`, `:25`/`:27`"

Ownership boundary: `docs/guide/review-and-verification.md`, plus your report `docs/plans/root-cause-fixes/reports/R1.md`. Never delete files.

Steps:
1. Write the cause note first (rules below): what went wrong (not the symptom), where, why the fix goes there.
2. Make the fix by running exactly, from your worktree root: `python3 -I /tmp/rcf/r1.py`. It asserts the expected layout, then moves the "For a fix, the checker reads the cause note…" paragraph and its `Source:` line to just after the Source line that starts ``Source: `protocol/app/lead.md:254-268` ``. If an assertion fails, stop and report its output; do not edit by hand.
3. Commit with `node /home/collin/projects/personal/wheelchair/viewer/app/wc.js git commit --paths docs/guide/review-and-verification.md -m "<subject>" -m "Cause: <your cause note>"` (the body after a line `Cause:`), then `git status --short`. If the commit tool fails, report the exact error and stop.
4. Write `docs/plans/root-cause-fixes/reports/R1.md` with a **Cause** section (the cause note), what changed, the pasted validation output and a **Choices** section; commit it the same way.

Validation (paste output):
- `sed -n 15,32p docs/guide/review-and-verification.md` — the order is: Full paragraph, quick paragraph, the lead.md:254-268 Source line, then the cause paragraph and its realism.md Source line.
- `git diff HEAD~2 -- docs/guide | grep '^[-+][^-+]' | cut -c2- | sort | uniq -c` (or the right range for your commits) — every line count 2 (moves only).
- `git diff --check origin/main...HEAD`
### Fixing the cause (from the Spec, S1; this build's own rule)

- **What counts as a fix:** any change made because something behaves wrong. Resolving a merge conflict is not a fix.
- **The cause note**, written before the edit: what actually went wrong (not the symptom); where (`file:line` or the rule); and why the fix goes there rather than where the symptom showed. One line for an obvious fix, a few lines otherwise. It goes in full in the fix commit's message body after a line `Cause:`.
- **Band-aid:** a fix whose note names a symptom rather than a cause, or whose change leaves the named cause in place.
- **Named shortcuts** a change must not introduce: (1) a rule or decision written in a second place instead of using its owner; (2) logic placed in a caller instead of the owner the Spec names or the code already has; (3) a special case for one input or state that exists to dodge a bug rather than express a Spec rule; (4) a retry, sleep, broad catch, default or fallback that hides a failure whose cause is in this project's code.
- **Scope is not quality.** The realism bar decides which cases are handled; it never permits handling a case with a band-aid or shortcut.

When the cause of a problem or the right home for a rule is outside your ownership boundary, message the lead naming it; never patch around it inside your files.

Owners list: the Spec's "Owners" table in PLAN.md. Approved stopgaps: none.

Closing request: List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

If you are on GPT: if the same gate fails twice, stop and report rather than iterating.

## R2 brief

# Task R2 — remediation for gap 2: Too-big causes placement in lead.md step 1

Plan slug: `root-cause-fixes`, task R2 (verification attempt 1, gap 2). Lead session: `wc-b206865f28a7-lead`.

Gap (verbatim from the verifier): "S2 placement of "Too-big causes" in step 1 — The new `#### Too-big causes` heading was added in the middle of step 1. So the existing package rule ("An ask needing several pull requests … is too big for one planned feature", the `package: true` offer, the coordinator hand-off) and "Not sure which? A few files and nothing parallel is small" now sit under the Too-big causes heading. They have nothing to do with causes, and the words "too big" make the mix-up worse. The subsection should come at the end of step 1, or those paragraphs should move back above it. — `protocol/app/lead.md:322` (heading), `:374-385` (old step-1 text now under it), `:387` (next heading, `### 2. Ideation`)"

Task R1 (gap 1) is already merged into the branch you were cut from.

Ownership boundary: `protocol/app/lead.md`, the `Source:` lines in `docs/guide/*.md` that cite `protocol/app/lead.md`, plus your report `docs/plans/root-cause-fixes/reports/R2.md`. Never delete files.

Steps:
1. Write the cause note first (rules below): what went wrong (not the symptom), where, why the fix goes there.
2. Make the fix by running exactly, from your worktree root: `python3 -I /tmp/rcf/r2.py`. It asserts the expected layout, moves the three step-1 paragraphs (package rule, package press, "Not sure which?") from below the Too-big causes subsection to just above its `#### Too-big causes` heading, so the subsection ends step 1, and renumbers every guide `Source:` citation into the shifted lead.md lines. Paste its printed output. If an assertion fails, stop and report its output; do not edit by hand.
3. Commit lead.md and each changed guide file with `node /home/collin/projects/personal/wheelchair/viewer/app/wc.js git commit --paths <path> -m "<subject>" -m "Cause: <your cause note>"` (one path per call), then `git status --short`. If the commit tool fails, report the exact error and stop.
4. Write `docs/plans/root-cause-fixes/reports/R2.md` with a **Cause** section, what changed, the pasted validation output and a **Choices** section; commit it the same way.

Validation (paste output):
- `grep -n "^#### Too-big causes\|^An ask needing several\|^Not sure which\|^### 2. Ideation" protocol/app/lead.md` — package and "Not sure which" lines come before the Too-big causes heading, which comes before `### 2. Ideation`.
- For each rewritten citation the script printed, `sed -n '<N>p' protocol/app/lead.md` for its first line, showing it states the claim (e.g. 337 starts `**When.**`, 382 is the Labels text).
- `npm --prefix viewer test -- test/protocol-rules.test.js`
- `git diff --check origin/main...HEAD`

### Fixing the cause (from the Spec, S1; this build's own rule)

- **What counts as a fix:** any change made because something behaves wrong. Resolving a merge conflict is not a fix.
- **The cause note**, written before the edit: what actually went wrong (not the symptom); where (`file:line` or the rule); and why the fix goes there rather than where the symptom showed. One line for an obvious fix, a few lines otherwise. It goes in full in the fix commit's message body after a line `Cause:`.
- **Band-aid:** a fix whose note names a symptom rather than a cause, or whose change leaves the named cause in place.
- **Named shortcuts** a change must not introduce: (1) a rule or decision written in a second place instead of using its owner; (2) logic placed in a caller instead of the owner the Spec names or the code already has; (3) a special case for one input or state that exists to dodge a bug rather than express a Spec rule; (4) a retry, sleep, broad catch, default or fallback that hides a failure whose cause is in this project's code.
- **Scope is not quality.** The realism bar decides which cases are handled; it never permits handling a case with a band-aid or shortcut.

When the cause of a problem or the right home for a rule is outside your ownership boundary, message the lead naming it; never patch around it inside your files.

Owners list: the Spec's "Owners" table in PLAN.md. Approved stopgaps: none.

Closing request: List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

If you are on GPT: if the same gate fails twice, stop and report rather than iterating.
