# Remediation 1 — lead-account-succession

Verification attempt 1 checked `b8901cebc96883e76090bbd9cb0c5ec9a2bc92c3` (verifier `wc-0c86c36989b9-verifier`, claude-opus-5-5): VERDICT FAIL. Rare paths accepted: 0.

## Gaps (verbatim)

GAP: Spec › Agents ("Snapshot the IDs and display names of both endpoint accounts on each handoff edge. Historical labels use the names at handoff even if the accounts are renamed or removed.") — Each superseded lead's card shows the account's current settings name. If the account was renamed it shows the new name, and if it was removed it shows "a removed account". The name saved at handoff only appears in the `title` tooltip of the connector, which is `aria-hidden` and cannot be hovered on a phone. — `viewer/app/agents.js:182` sets `account_name: nodes.get(p.session.name).account_name`, which comes from `accountLabels` and the live account list. `viewer/pages/agents.js:361` renders that value. The saved names are used only at `viewer/pages/agents.js:355` (`link.title`). I ran `buildAgents` on a two-lead thread whose edge saved `from_account: {name:'Work A'}`. With account `a` renamed to "Renamed A", position 0 showed `'Renamed A'`. With account `a` removed, it showed `'a removed account'`. The new test `viewer/test/app-agents.test.js:303-336` sets up this rename case but never checks `succession[0].account_name`.
GAP: Spec › Mockups `artifacts/mockup-agents-desktop-v2.html` (1280×800) — The current lead's side panel is missing two parts of the mockup. There is no "Current" badge beside the LEAD role (mockup line 561), and the account line has no "took over from claude-work-2" (mockup line 565). The built panel shows only "Account: claude-work-3". The mockup's "Took over from Lead 2 (claude-work-2)" Latest row (line 616) has no source in the build. In both the desktop and phone mockups the account line on each lead card sits between the title and the status. The build puts it after the status (`viewer/pages/agents.js:361` appends it last). — I compared `/tmp/wc-1000/3cecc9fc47fa/wc-scratch-nxX7Z5/mock-desktop.png` with `/tmp/wc-1000/3cecc9fc47fa/wc-scratch-nxX7Z5/sel-desktop.png`, and `/tmp/wc-1000/3cecc9fc47fa/wc-scratch-nxX7Z5/mock-phone.png` with `/tmp/wc-1000/3cecc9fc47fa/wc-scratch-nxX7Z5/sel-phone.png`.

## Tasks

Both gaps share one ownership boundary (the Agents projection and page), so they run as one task, R1, which covers gap 1 and gap 2. The verifier's "not a gap" note (a leftover debug screenshot write in `viewer/test/app-views.spec.js:284`) is folded into R1.

# R1 — Agents succession labels and side panel (verification attempt 1 remediation)

Plan slug: `lead-account-succession`. Task id: `R1`. Lead session: `wc-0c86c36989b9-lead-2`.

Read PLAN.md Spec "Agents" and the mockups `docs/plans/lead-account-succession/artifacts/mockup-agents-desktop-v2.html` (1280 × 800) and `mockup-agents-phone-v2.html` (390 × 844), plus `reports/T2.md`. The verifier found the two gaps quoted in `docs/plans/lead-account-succession/REMEDIATION-1.md`. Fix exactly these (all decided):

## Gap 1: historical account names on superseded positions

- `viewer/app/agents.js:182` (full builder) and the polling-facts path at `viewer/app/agents.js:~92` (`position.account_name = position.session.account_name`): for every position except the last, `account_name` must be the saved name at handoff, `positions[i + 1].edge.from_account.name` (in the projection: the next position's `edge_from_previous.from_account_name`). Fall back to the live label only when that saved name is absent (legacy edges). The last (current) position keeps the live account label. Do not change `session.account_name` on the node itself (the side panel for a selected superseded lead shows its live session data; leave it).
- Test in `viewer/test/app-agents.test.js` (extend the case at ~303-336): with account renamed, `succession[0].account_name` is the saved `'Work A'`; with the account removed, it is still `'Work A'`; the current position shows the live name. Cover both the full builder and the polling-facts path (the existing test file shows how each is called).

## Gap 2: mockup parts missing

1. **Side panel of a lead in a succession chain** (`viewer/pages/agents.js` ~450, where the panel renders `agents-role` and the `Account:` line):
   - Next to the role, add a badge `Current` (class `lead-badge current`, as in mockup line 561) when the selected session is the last position, or `Superseded` when it is an earlier position. Add no badge for leads without a succession chain.
   - The account line for a position that has an `edge_from_previous` reads `Account: <account_name> · took over from <edge_from_previous.from_account_name>` (mockup line 565). Keep the existing `· moved from …` suffix when present, after it.
   - In the Latest list, add one row `✓ <hh:mm of edge_from_previous.at> Took over from Lead <i> (<from_account_name>)`, where `<i>` is the 1-based position number of the previous lead. Merge it with `activity.latest` by time, newest first, still showing at most 4 rows. Render it client-side from the lead's `succession` data, in the existing `agents-latest-row` / `latest-done` markup.
2. **Account line position on succession cards** (`viewer/pages/agents.js:361`): insert the `agents-account` span after the card's title element and before its status element, not at the end, on both desktop and phone.
3. Add the matching CSS only if needed, in `viewer/pages/views.css` (reuse the existing badge styles from the succession head where possible).
4. In `viewer/test/app-views.spec.js`, extend the succession test: the side panel shows `Current` and `took over from`, the Latest list has the took-over row, and the account line sits between the title and the status. Remove the leftover debug screenshot line `page.screenshot({ path: `/tmp/wc-t2-${label}.png` })` (~284).
5. Capture screenshots at 1280 × 800 and 390 × 844 of the Agents page in the spec's succession fixture with the current lead selected. Save them under `docs/plans/lead-account-succession/reports/R1-desktop.png` and `R1-phone.png`, and name them in the report beside the mockup they match.

## Ownership boundary

`viewer/app/agents.js` (succession projection only), `viewer/pages/agents.js` (succession card and side-panel lead parts only), `viewer/pages/views.css` (succession rules only), `viewer/test/app-agents.test.js`, `viewer/test/app-views.spec.js` (the succession test only), your report and the two screenshots.

## Validation

```
node --test viewer/test/app-agents.test.js
npm --prefix viewer run test:browser -- test/app-views.spec.js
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
