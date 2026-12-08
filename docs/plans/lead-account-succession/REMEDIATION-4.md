# Remediation 4 — lead-account-succession

Verification attempt 4 checked `4a30ebe0bebb38e956976fb7e9de9f8e5d713072` (verifier `wc-0c86c36989b9-verifier-6`, gpt-6.2-sol; placed on GPT despite `--not-provider gpt` and kept under the lead's ruling). VERDICT: FAIL, with 8 gaps. CW1, CW2 and every Spec command passed. The gaps are numbered for reference; the verifier's text is otherwise verbatim.

## Gaps

GAP 1: Spec § Handoff lifecycle — A successor can post work while its initialization gate is pending. An isolated hub accepted its message card and queued the message for a reviewer before initialization completed. [Card admission](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-verifier-6/viewer/app/cards.js:138) · [Probe log](/tmp/wc-1000/2fb66e24c9a7/wc-scratch-7e2lpd/init-card.log)
GAP 2: Spec § Thread context and recovery — A credential-card outcome received during preparation goes to the candidate. A later user message overtakes it on promotion, and an abort leaves it on the retired candidate. [Recipient selection](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-verifier-6/viewer/app/private-secrets.js:135) · [Queue-order probe](/tmp/wc-1000/2fb66e24c9a7/wc-scratch-7e2lpd/credential-outcome.log)
GAP 3: Spec § Thread context and recovery — While the credential broker is confirming a decline, history sorts the decision by when the card opened. The probe placed the decline before a message that was sent before the user declined. [Decline handling](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-verifier-6/viewer/app/private-secrets.js:549) · [History probe](/tmp/wc-1000/2fb66e24c9a7/wc-scratch-7e2lpd/credential-history.log)
GAP 4: Spec § Agents — A superseded lead’s tree card keeps the saved account name, but selecting that lead shows the renamed account in the details panel. [Details rendering](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-verifier-6/viewer/pages/agents.js:481) · [Browser probe](/tmp/wc-1000/2fb66e24c9a7/wc-scratch-7e2lpd/historical-account.log)
GAP 5: Spec § Agents — Child cards from two earlier leads overlap after two handoffs. The desktop probe found three overlapping pairs across the earlier branches. [Layout code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-verifier-6/viewer/pages/agents.js:399) · [Overlap capture](/tmp/wc-1000/2fb66e24c9a7/wc-scratch-7e2lpd/overlap-desktop.png)
GAP 6: Spec § Desktop v2 mockup — At 1280 × 800, the mockup aligns Mapper, Sub-lead and Reviewer on one row. The build puts Sub-lead and Reviewer 106 px below Mapper and shifts both workers left of their mockup columns. [Built desktop](/tmp/wc-1000/2fb66e24c9a7/wc-scratch-7e2lpd/built-desktop.png) · [Desktop mockup](/tmp/wc-1000/2fb66e24c9a7/wc-scratch-7e2lpd/mockup-desktop.png)
GAP 7: Spec § Desktop v2 mockup — The promoted lead lacks **Read its brief**. Succession stores the handoff context in the initialization queue, while the detail action requires a stored brief or brief reference. [Candidate record](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-verifier-6/viewer/app/succession.js:159) · [Brief action](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-verifier-6/viewer/pages/agents.js:496)
GAP 8: Spec § Phone v2 mockup — At 390 × 844, the connector from the current lead stops short of the child rail. The mockup joins the current lead to Sub-lead and Reviewer with an unbroken line. [Built phone](/tmp/wc-1000/2fb66e24c9a7/wc-scratch-7e2lpd/built-phone.png) · [Phone mockup](/tmp/wc-1000/2fb66e24c9a7/wc-scratch-7e2lpd/mockup-phone.png)

## Sub-lead judgment

- All 8 are normal use. Rare paths accepted: 0.
- Gap 2 is the same kind of fault as attempt 3's gap 1, at a site R3a's brief did not list. R4a sweeps every remaining recipient pick, not just this one.
- Gaps 5 and 6 (desktop layout): sent to the lead with options, because the lead asked to hear about any fix that needs a general layout redesign. The R4b brief follows the lead's answer.

## Tasks

- **R4a** covers gaps 1, 2, 3 and 7 (hub). It is dispatched now.
- **R4b** covers gaps 4 and 8, plus 5 and 6 as the lead decides (Agents page). It runs after the lead's answer and can run in parallel with R4a, since their boundaries are disjoint.

# R4a — Initialization gate for card posts, remaining recipient picks, credential decision time, brief for promoted leads (verification attempt 4 remediation)

Plan slug: `lead-account-succession`. Task id: `R4a`. Lead session: `wc-0c86c36989b9-lead-2`.

Read PLAN.md Spec "Handoff lifecycle" bullet 3 and "Thread context and recovery", `reports/R3a.md`, and `docs/plans/lead-account-succession/REMEDIATION-4.md` (gaps 1, 2, 3 and 7). Everything below is decided.

## Gap 1: no lead work while the initialization gate is closed

`viewer/app/cards.js` `acceptCard` (~138): when the posting session has `init_gate` and `require('./succession.js').gateClosed(session)` is true, refuse every card kind except `lesson` with 409 `Lead initialization is still gated: finish the context-only turn first.`. Do the same for session actions in the hub's session action handler (`viewer/app/sessions.js`, where `start`, `stop`, `list`, `leads`, `history` are handled): refuse `start` and `stop`, and allow `list`, `leads` and `history`. Also refuse `wc.js git` writes from a gated lead: find the hub route for git operations (`grep -n "git" viewer/app/routes.js | grep -i "calling_session\|session"`) and apply the same check there. Tests in `viewer/test/app-lead-succession-init.test.js`:
- a gated successor's `message` card and `start` are refused;
- after the gate opens, both are accepted.

## Gap 2: every lead-recipient pick must skip candidates

Use `require('./lead-recipient.js').currentLiveLead(thread)` (falling back, never to a session with `succession_candidate` or `succession_failed`) at these sites. Open each one and fix it if it picks a recipient for new input or work:
- `viewer/app/private-secrets.js:135` (credential outcome notice; keep its same-run preference, but drop candidates from `pool` first);
- `viewer/app/asides.js:56`;
- `viewer/app/routes.js:271`;
- `viewer/app/sessions.js:1623` and `:2300`.

Then run `grep -n "role === 'lead'" viewer/app/*.js` yourself and list every other site in the report with one line each: recipient pick (fixed) or existence/history check (left). Package, assistant and project-lead modules are out of scope.

Test in `viewer/test/app-lead-succession-routing.test.js`: during preparation, a credential-card outcome goes to the predecessor; after promotion it is delivered before a later user message; and after an abort it is delivered to the predecessor, not left on the retired candidate. Mutation-check it.

## Gap 3: credential decline decision time

`viewer/app/private-secrets.js:549-551`: set `card.answered_at = new Date().toISOString()` in the same assignment as `answered_action: 'decline'`. Check the retract path there too: the timestamp comes from `retractCard`'s `retracted_at`. Test in `viewer/test/app-session-history.test.js`: a declined credential card sorts at its decline time, after a message sent before the decline.

## Gap 7: Read its brief for a promoted lead

At promotion (`viewer/app/succession.js` `promote`, in the same `beforeCommit` where `initialization.text` is built), store the handoff context text on the successor as its readable brief. Use the existing brief storage, the same way other sessions keep `brief` or `brief_ref` (read `viewer/app/sessions.js` `startSession` and the brief route to see which one fits). This makes `has_brief` true in `viewer/app/agents.js:119`, and `GET /wheelchair/api/sessions/<name>/brief` returns the context. It must not change what the session is started with, or the restart context. Do the same for a gated recovery lead with its restart context. Test in `viewer/test/app-lead-succession.test.js`: after promotion, the successor's Agents node has `has_brief: true` and the brief route returns text starting with `[wc:init]`.

## Ownership boundary

`viewer/app/cards.js` (`acceptCard` gate only), `viewer/app/sessions.js` (the session action gate and the listed recipient lines), the git route gate in `viewer/app/routes.js` plus `routes.js:271`, `viewer/app/private-secrets.js` (lines 130-136 and 545-552), `viewer/app/asides.js:56`, `viewer/app/succession.js` (brief storage at promotion and gated recovery only), and the four test files named above, plus your report.

## Validation

```
node --test viewer/test/app-lead-succession*.test.js viewer/test/app-session-history.test.js viewer/test/app-chat.test.js viewer/test/app-lead-messages.test.js viewer/test/*private*.test.js viewer/test/*aside*.test.js viewer/test/app-agents.test.js
node --test --test-concurrency=4 viewer/test/*.test.js   # from the repository root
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

## Lead decision on gaps 5 and 6

Option B. Keep the approved lead row, the connectors and the offset approach, applied across all displayed positions including finished children. Keep rows aligned when they fit, and place a colliding later subtree below the content it intersects, with a clear path to its parent. Require pairwise non-intersection and clickability in a dense two-handoff fixture, and keep the standard fixture's 1280 × 800 bounds check. Record the row and column deviation from the desktop mockup in COMPLETION.md with screenshots. No absolute-positioned layout rewrite in this PR.

# R4b — Agents: saved account name in the details panel, phone connector, non-overlapping child rows (verification attempt 4 remediation)

Plan slug: `lead-account-succession`. Task id: `R4b`. Lead session: `wc-0c86c36989b9-lead-2`.

Read PLAN.md Spec "Agents", the mockups `docs/plans/lead-account-succession/artifacts/mockup-agents-desktop-v2.html` (1280 × 800) and `mockup-agents-phone-v2.html` (390 × 844), `reports/R1.md`, `reports/R3b.md` and `docs/plans/lead-account-succession/REMEDIATION-4.md` (gaps 4, 5, 6, 8). The verifier's captures are `/tmp/wc-1000/2fb66e24c9a7/wc-scratch-7e2lpd/overlap-desktop.png`, `built-desktop.png`, `mockup-desktop.png`, `built-phone.png` and `mockup-phone.png`. Everything below is decided, including the lead's ruling on the layout.

## Gap 4: details panel for a superseded lead

In the side panel (`viewer/pages/agents.js` ~481, the `Account:` line), when the selected session is a superseded position in `lead.succession`, show that position's `account_name` (the name saved at handoff, as its card already does), not the node's live `account_name`. The current position and ordinary leads keep the live name. Browser test: rename the account, select the superseded lead, and the panel shows the saved name.

## Gap 8: phone connector

At 390 × 844 the line from the current lead card must reach the child rail unbroken, as in the phone mockup. Fix it in the succession phone CSS in `viewer/pages/views.css` (rules near `.agents-succession-children:not(:empty)::before`). Browser test: the connector element's bottom edge meets the rail's top edge (within 1px).

## Gaps 5 and 6: child rows (lead decision: option B)

Keep the approved lead row, the connectors, R3b's right-aligned current row and its vertical-offset approach. Do not do an absolute-positioned layout rewrite.
- Apply the offset approach consistently across all displayed positions, including finished children when Show finished is on. Generalise R3b's check (which only compares earlier children with the current subtree, `viewer/pages/agents.js` ~392-420) to process the positions left to right. When a position's child subtree would intersect any already-placed child content from another position, move that later subtree down below the intersecting content.
- Keep child rows aligned when they fit, with no offset when nothing intersects.
- Keep each moved subtree's connector path to its own parent clear: the vertical line from its parent must not cross another subtree's cards. If a straight drop would cross one, extend the line beside the blocking content (the existing connector element's height or left offset), not through it.
- Denser trees may grow vertically and use the existing vertical scroll.
- Tests in `viewer/test/app-views.spec.js`:
  1. **Dense fixture:** three positions; Lead 1 has two finished children; Lead 2 has a sub-lead with two workers; Lead 3 has a sub-lead with two workers plus a reviewer; Show finished is on. At 1280 × 800, every pair of child cards is non-intersecting (`boundingBox` pairwise), each card's centre is hit-testable (`elementFromPoint` returns that card), and no connector segment crosses a card it does not belong to.
  2. **Standard fixture (R3b's):** keep its existing 1280 × 800 bounds, non-intersection and hit-test checks.
  3. Mutation-check test 1.
- Screenshots, behind the `SUCCESSION_SCREENSHOTS` gate: `docs/plans/lead-account-succession/reports/R4b-desktop-standard.png` (standard fixture), `R4b-desktop-dense.png` (dense fixture) and `R4b-phone.png`. Name each in the report beside the mockup it relates to.

## Ownership boundary

`viewer/pages/agents.js` (succession layout and side panel only), `viewer/pages/views.css` (succession rules only), `viewer/test/app-views.spec.js` (succession tests only), your report and screenshots. Do not touch `docs/guide/`.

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
