# Remediation 2 — lead-account-succession

Verification attempt 2 checked `2bb0f9d99603a6a96600c9e60569932abf2d9a3e` (verifier `wc-0c86c36989b9-verifier-2`, claude-opus-5-5): VERDICT FAIL with one gap. Both attempt-1 gaps were confirmed fixed. Rare paths accepted: 0.

## Gaps (verbatim)

GAP: repo law CONTRIBUTING.md:43 — R1 added 4 lines to the Agents side panel in `viewer/pages/agents.js` (around lines 450–454). That moved the Restart code down, and the guide's `Source:` references to it were not updated. They now point at the wrong lines. — `docs/guide/agents-and-models.md:19` cites `viewer/pages/agents.js:455`, `:490` and `:503`. At HEAD those lines are the `Report` line, `actions.append(` and a closing `}`. The Restart code they were remapped to at `b8901cebc` is now at `:459` (`restart_eligible === true) {`), `:494` (the "Restarting ends the current turn…" text) and `:507` (`agents-restart-error`). I compared `git show b8901cebc:viewer/pages/agents.js | sed -n '455p;490p;503p'` with `sed -n '455p;459p;490p;494p;503p;507p' viewer/pages/agents.js`. No other guide reference to a file R1 touched is affected: the other edits in `viewer/pages/agents.js` and `viewer/app/agents.js` replace lines in place, and the `views.css` rules are added at the end of the file.

## Tasks

# R2 — Re-point three guide Source references after R1 (verification attempt 2 remediation)

Plan slug: `lead-account-succession`. Task id: `R2`. Lead session: `wc-0c86c36989b9-lead-2`.

R1 added four lines to the Agents side panel in `viewer/pages/agents.js`, which moved the Restart code down by four lines. Three `Source:` references in `docs/guide/agents-and-models.md` line 19 now point four lines too early. Make exactly these three edits on that line, and nothing else:

- `viewer/pages/agents.js:455` → `viewer/pages/agents.js:459` (current line: `restart_eligible === true) {`)
- `viewer/pages/agents.js:490` → `viewer/pages/agents.js:494` (the "Restarting ends the current turn…" text)
- `viewer/pages/agents.js:503` → `viewer/pages/agents.js:507` (`agents-restart-error`)

The sub-lead mapped every guide reference into `viewer/pages/agents.js`, `viewer/app/agents.js` and `viewer/pages/views.css` from `b8901cebc` to HEAD with difflib; only these three moved.

## Ownership boundary

`docs/guide/agents-and-models.md` (line 19 only), plus your report.

## Validation

Paste the output of each:

```
sed -n '459p;494p;507p' viewer/pages/agents.js
git diff docs/guide
```

## Rules for this task

- Lead session (for questions the brief does not settle): `wc-0c86c36989b9-lead-2`. Send it a `message` card; do not guess on a scope question.
- Stay inside your ownership boundary. If a change outside it is needed, message the sub-lead (`wc-0c86c36989b9-sub-lead`) instead of making it.
- Commit through `node /home/collin/projects/personal/wheelchair/viewer/app/wc.js git commit -m "<msg>" --paths <path>` (commit paths one at a time if needed and check `git status --short` afterwards). Your own `wc.js` and `card.js` calls are always allowed.
- Repo law is `CONTRIBUTING.md` at the repo root; read it and the `AGENTS.md` routers for the directories you change.
- If you are a GPT worker: if the same gate fails twice, stop and report rather than iterating.
- Every test you add must fail when the behaviour it covers breaks: break the code once, watch it fail, restore it, and say so in the report. Polling tests stop at a deadline and then assert. Timer budgets around spawned processes are at least one second.
- Report: write `docs/plans/lead-account-succession/reports/<task id>.md` on your branch and commit it. Include, with pasted command output, every validation command below; a table mapping each numbered test in this brief to the test name and file:line; and the file:line of each implemented behaviour.
- List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.
- Finish with a `result` card (`task` = your task id).
