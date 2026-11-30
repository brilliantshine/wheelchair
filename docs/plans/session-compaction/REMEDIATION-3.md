# Remediation 3 — session-compaction

Attempt 3 verified commit (full-run failed commit): `72bb1467e987d6b9960752fcdb107598e3244309`
Full-run retry command: `node --test machine/test/accounts.test.js`

## Gaps (verbatim)

- `Full-run failure (suite machine, exit 1) at commit 72bb1467e987d6b9960752fcdb107598e3244309: machine/test/accounts.test.js:123 ('Antigravity screens, hooks, binding and command') failed with AssertionError deepStrictEqual: actual { context_tokens: 9430 } vs expected {}. Spec §4 updated connectors/agy/machine.js onTurnEnded() to return { context_tokens } when the transcript contains a PLANNER_RESPONSE.`

## Remediation tasks

### R3-1 (Full-run failure — update `accounts.test.js` expectation for `onTurnEnded` `context_tokens`)
- **Provider / tier:** `--provider gpt --tier light` (same provider that built T1)
- **Ownership boundary:** `machine/test/accounts.test.js`, `docs/plans/session-compaction/reports/R3-1.md`
- **Fix:** Update `machine/test/accounts.test.js:123` to expect `{ context_tokens: 9430 }` from `a.onTurnEnded(session, a.hookEvent(raw('stop-role.json')))` (matching Spec §4's `onTurnEnded` contract for `stop-role.json`'s fixture transcript).
- **Validation:** `node --test machine/test/accounts.test.js machine/test/session-compaction.test.js`
