# Remediation 3 — lead-account-succession

Verification attempt 3 checked `e878f73c9e67f877cf34c941e672cb94e66b79bf` (verifier `wc-0c86c36989b9-verifier-5`, gpt-6.2-sol; it was placed on GPT despite `--not-provider gpt`, and the lead approved keeping it). VERDICT: FAIL, with 8 gaps. The verifier confirmed both earlier remediations. The gaps are numbered here for reference; the verifier's text is otherwise verbatim.

## Gaps

GAP 1: Spec § Thread context and recovery — Command and sudo card outcomes received during preparation enter the candidate’s queue. I reproduced a later user message overtaking both outcomes after promotion — `viewer/app/cards.js:480`, `viewer/app/cards.js:564`, `viewer/app/succession.js:399`. [Reproduction log](/tmp/wc-1000/c97c608c49fd/wc-scratch-fX0y2x/check-12.log)
GAP 2: Spec § Agents — An eligible current lead loses **Restart lead** after a handoff. The page compares two separately deserialized objects for identity. The browser probe found zero Restart buttons with the chain and one with the same lead data outside the chain — `viewer/pages/agents.js:280`, `viewer/pages/agents.js:459`, `viewer/pages/agents.js:470`. [Browser probe](/tmp/wc-1000/c97c608c49fd/wc-scratch-fX0y2x/capture.log)
GAP 3: Spec § Agents — The same identity check drops the current lead’s open side conversations from the tree. The browser probe found zero with the chain and one with the same lead data outside the chain — `viewer/pages/agents.js:305`. [Browser probe](/tmp/wc-1000/c97c608c49fd/wc-scratch-fX0y2x/capture.log)
GAP 4: Spec § Agents — A Restart on a different account replaces the displayed endpoint of the incoming handoff arrow. The original account survives only in the arrow’s hover title — `viewer/app/agents.js:100`, `viewer/app/agents.js:182`, `viewer/pages/agents.js:355`.
GAP 5: Spec § Desktop v2 mockup — At 1280 × 800 and 100% zoom, the Reviewer card is clipped at the right edge of the tree. The mockup shows the full card alongside Sub-lead. The current lead’s activity map also labels its starter **Lead** where the mockup shows **You** — `viewer/pages/views.css:656`, `viewer/pages/views.css:664`, `viewer/pages/agents.js:193`.
GAP 6: Spec § Phone v2 mockup — At 390 × 844, the current lead lacks the blue outline and filled background, and the taller cards push almost all of Reviewer below the viewport. The mockup shows the entire Reviewer card — `viewer/pages/views.css:351`, `viewer/pages/views.css:352`, `viewer/pages/views.css:643`.
GAP 7: Spec § Thread context and recovery — Handoff context omits `COMPLETION.md` when the checkout is remote, even when the report exists — `viewer/app/succession.js:313`, `machine/service.js:88`.
GAP 8: repo law CONTRIBUTING.md:43 — The model-selection guide still says the thread lead stays with its chosen provider, but succession can change it — `docs/guide/agents-and-models.md:55`, `viewer/app/succession-policy.js:59`, `viewer/app/succession.js:404`.

## Sub-lead judgment

- Gaps 1, 2, 3, 5, 6, 7 and 8 are normal use and go to remediation. Gap 7 was listed in COMPLETION.md as a deviation; remote checkouts are ordinary use, so it is fixed here.
- **Gap 4 is not a gap.** The Spec says: "When Restart uses another account, show the restarted session and its account in that same position without moving the earlier edge endpoint." The build shows the restarted session and its live account in the position. The edge keeps its saved `to_account` snapshot (`viewer/app/agents.js:182`, edge_from_previous), which is never rewritten. The handoff's saved `from` name shows in the side panel ("took over from …", R1). The Spec asks for no visible label of the edge's `to` endpoint, and the mockups show none. Rare paths accepted: 0.

## Tasks

- **R3a** covers gaps 1 and 7 (hub routing, plus the machine read of COMPLETION.md).
- **R3b** covers gaps 2, 3, 5 and 6 (the Agents page). It runs in parallel with R3a, since their boundaries are disjoint.
- **R3c** covers gap 8 and runs after R3a and R3b merge. It makes the guide text fix, then remaps the guide `Source:` line numbers by script from `e878f73c9` to the new head, so the line shifts from R3a and R3b are covered.

# R3a — Route card outcomes and side conversations to the active lead; remote COMPLETION.md (verification attempt 3 remediation)

Plan slug: `lead-account-succession`. Task id: `R3a`. Lead session: `wc-0c86c36989b9-lead-2`.

Read PLAN.md Spec "Thread context and recovery" and `docs/plans/lead-account-succession/REMEDIATION-3.md` (gaps 1 and 7). All the decisions are made below.

## Gap 1: recipients that pick the newest live lead

During preparation the candidate is a live lead session, so code that picks "the newest live lead" sends work to the candidate. The Spec requires arrivals to go to the recorded active lead and never to a non-promoted candidate. Replace each of these picks with `require('./lead-recipient.js').currentLiveLead(thread)` (falling back as the current line does when it returns null, but never to a session with `succession_candidate`):

- `viewer/app/cards.js:480` (sudo outcome) and `viewer/app/cards.js:564` (command outcome): the recipient becomes `currentLiveLead(thread) || leads.find(item => item.name === card.session && !item.succession_candidate) || <last lead that is not a candidate>`.
- `viewer/app/asides.js:80` (side conversation routing).
- `viewer/app/chat-cache.js:46` (current lead for the chat view).

Leave package, assistant and project-lead code (`packages.js`, `assistant*.js`, `project-lead-actions.js`) and the `live-restart.js` "any live lead" checks alone: succession never runs on those threads, and the checks are existence tests, not recipient picks.

Test (in `viewer/test/app-lead-succession-routing.test.js`): with a candidate prepared, a command outcome and a sudo outcome are queued on the predecessor (the active lead), and after promotion they are delivered in order before a later user message. This is the verifier's reproduction: before the fix the order was `queued work, later user message, [card command]…, [card sudo]…`, and it must become `queued work, [card command]…, [card sudo]…, later user message`. Also test that a side-conversation reply during preparation goes to the predecessor. Mutation-check both tests.

## Gap 7: COMPLETION.md on remote checkouts

- `machine/service.js:94` (`validReadFile`): also allow reading `COMPLETION.md`. Do not add it to `PLAN_FILES` (that list also drives discover/list at `:126`).
- `viewer/app/succession.js:315` (`planContext`): when `remotePlan` is true, read `COMPLETION.md` through the same `read` helper and include it in `files` when the read is non-null. A machine that refuses the read (older machine) gives null, so it is omitted as today.
- Tests: a machine test (in the existing machine plan-file tests; find them with `grep -n "plan request\|action: 'read'" machine/test/*.test.js`) shows `COMPLETION.md` can be read and is still absent from `list`. A hub test (in `viewer/test/app-lead-succession.test.js`, beside the existing handoff-context test near line 1090) shows a remote thread's handoff `plan_files` includes `COMPLETION.md` when the remote read returns it.
- In `docs/plans/lead-account-succession/COMPLETION.md` change nothing; the sub-lead updates it.

## Ownership boundary

`viewer/app/cards.js` (the two recipient lines only), `viewer/app/asides.js:80`, `viewer/app/chat-cache.js:46`, `viewer/app/succession.js` (`planContext` only), `machine/service.js` (`validReadFile` only), `viewer/test/app-lead-succession-routing.test.js`, `viewer/test/app-lead-succession.test.js` (the new remote handoff test only), the machine plan-file test file, and your report.

## Validation

```
node --test viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-chat.test.js viewer/test/app-lead-messages.test.js
node --test viewer/test/*aside*.test.js viewer/test/*sudo*.test.js viewer/test/*command*.test.js
node --test <the machine plan-file test file>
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


# R3b — Agents succession view: current-lead identity, highlight and layout (verification attempt 3 remediation)

Plan slug: `lead-account-succession`. Task id: `R3b`. Lead session: `wc-0c86c36989b9-lead-2`.

Read PLAN.md Spec "Agents", the mockups `docs/plans/lead-account-succession/artifacts/mockup-agents-desktop-v2.html` (1280 × 800) and `mockup-agents-phone-v2.html` (390 × 844), `reports/T2.md`, `reports/R1.md` and `docs/plans/lead-account-succession/REMEDIATION-3.md` (gaps 2, 3, 5 and 6). The verifier's screenshots: built `/tmp/wc-1000/c97c608c49fd/wc-scratch-fX0y2x/built-desktop.png` vs mockup `.../mockup-desktop.png`, and built `.../built-phone.png` vs `.../mockup-phone.png`.

## Root cause for gaps 2, 3 and part of 5

With a succession chain, `allNodes` (`viewer/pages/agents.js:280`) is built from `lead.succession[*].session`, which are separately deserialized copies of the session objects. So `node === lead.session` is never true for the current lead's node. This drops the Restart button (`:459`, `:470`), drops the current lead's open side conversations from the tree (`:305` `kidsOf`), and labels its activity-map starter "Lead" instead of "You" (`:193`). Fix every `=== lead.session` / `!== lead.session` comparison in `viewer/pages/agents.js` to compare by session name (`node.name === lead.session.name`). Grep for them all; there may be more than these four.

## Layout gaps (5, 6)

1. **Desktop, 1280 × 800 at 100%**: the current lead's child tree must not run off the right edge. As in the mockup, centre the current position's children under that position and let them extend left beneath earlier positions (which hold few or no children). The verifier's fixture is three positions with lead 1 → mapper, and lead 3 → sub-lead (two workers) + reviewer; all of it must be visible at 100% with no horizontal scroll. Implement it in `viewer/pages/agents.js` (succession content) and `viewer/pages/views.css` (succession rules).
2. **Current position highlight**: the current (last) position's card always gets the accent outline and soft fill (`border-color: var(--accent-vis); background: var(--accent-soft)`, as `.agents-box.selected` does), on desktop and phone, even when it is not selected.
3. **Phone, 390 × 844**: in the succession view, child cards use the compact height of the mockup (role, title, status; no extra padding), so the whole Reviewer card is visible in the verifier's fixture without scrolling. Change only succession-view rules.

## Tests

Add these to `viewer/test/app-views.spec.js` in the succession test:
1. With a succession chain, the current lead's Restart button is shown when `restart_eligible` is true.
2. Its open side conversations show in the tree.
3. The activity map labels its starter "You".
4. At 1280 × 800, every child card's bounding box is inside the tree's visible area.
5. At 390 × 844, the Reviewer card is fully inside the viewport.
6. The current position card has the accent border without being selected.

Use a fixture shaped like the verifier's. Mutation-check 1 and 4. Capture `docs/plans/lead-account-succession/reports/R3b-desktop.png` and `R3b-phone.png` with that fixture, using the existing `R1_SCREENSHOTS` gate (rename it to `SUCCESSION_SCREENSHOTS`), and name each beside its mockup in the report.

## Ownership boundary

`viewer/pages/agents.js`, `viewer/pages/views.css` (succession and Agents tree rules only), `viewer/test/app-views.spec.js` (succession tests only), `viewer/test/app-agents.test.js` if needed, your report and screenshots. Do not touch `docs/guide/` (a later task remaps line numbers).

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


