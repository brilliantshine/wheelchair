# Map: trying an engineering specialist on one feature with today's roles

Checked against `5f5ef6a524c7c559560e5d37ced7a71830df3384` (origin/main). Narrow integration map, not a codebase audit. It reuses `docs/maps/planning-delegation.md` and `docs/maps/research-agent-runtime.md`, whose key claims I re-checked below at current line numbers.

## Flow a manual pilot would follow (nothing new is needed to start it)

```text
lead has IDEA.md + MAP.md + PLAN.md (status planning)
  -> lead picks a carrier, writes a brief naming slug, question, files to read
  -> specialist reads the code, compares approaches, recommends owner + boundaries
  -> report returns to the lead as text (never edits the plan)
  -> lead checks it, decides, writes the Spec itself
  -> independent reviewers -> approval -> Start building -> sub-lead/workers -> verifier
```

## The three carriers that exist today

| | Researcher | Planning sub-lead (`--purpose planning`) | Mapper |
|---|---|---|---|
| Started by | lead or sub-lead (`viewer/app/sessions.js:223-224`) | lead only (`viewer/app/planning.js:255`) | lead |
| Runs where | thread worktree, read-only by rule (`viewer/app/sessions.js:3104`; `protocol/app/researcher.md:7`) | disposable checkout of a named commit, text only (`protocol/app/lead.md:430-432`; `machine/service.js:1339-1349`) | thread worktree, commits only MAP/maps |
| Returns | last assistant message, lifted from transcript (`viewer/app/sessions.js:1086-1100`) | `result` card, `task: planning`, report is the text, at most 24 KiB (`viewer/app/planning-contract.js:5`, `viewer/app/planning.js:712`; `protocol/app/cards.md`) | `result` card, commits docs |
| Persists | the session's result summary only; the lead must copy anything it wants kept | result saved by id; `session planning-result <id>` re-reads it after lead restart; closed `--as adopted` or `--as set-aside` (`protocol/app/lead.md:449-466`) | committed in `docs/` |
| Gate | none: any plan status | plan must be `planning` or `ready-for-review`, no open approval, no live sub-lead (`viewer/app/planning.js:272-277`) | none |
| Model setting | own `researcher` role, Settings → Models (`viewer/app/settings.js:14`) | the sub-lead slot (lead tier), not separately configurable | `mapper`, Other agents |
| Restart | dead one is started fresh; a live one's report routes to the new lead (`protocol/app/lead.md:1590,1610`) | recovery rules in lead.md "Planning assignments after a restart" (`:1616`) | fresh |

## What each can and cannot do for the pilot

- **Researcher** matches "read, compare, report" with zero code change. Its brief can carry the specialist's instructions (role file is generic: investigate, report conclusions with `file:line` evidence, open gaps; `protocol/app/researcher.md:7-13`). Costs: it has no card, so no private-result store (the report lands as a hub result, not a saved planning result); the read-only rule is prompt-level on Claude — only Codex forces a read-only sandbox (`connectors/codex/machine.js:520`), and the machine refuses git writes only for researchers (`machine/service.js:4940`). It cannot be sent a follow-up that reopens it; a second round is a new attempt.
- **Planning sub-lead** is the only path with a stored, id-addressed draft, supersede/close lifecycle and a disposable checkout (so it cannot disturb the lead's worktree). Its role file is a *drafting* contract: "Send exactly one result", no git, no sessions, no cards except result (`protocol/app/planning-sub-lead.md:15-58`). It would suit "write a recommendation with approaches, owner and boundaries" well. Costs: it takes the single sub-lead slot, so it must be closed/stopped before approval and cannot run beside a build; no other planning assignment can run concurrently (`viewer/app/planning.js:271`).
- **Mapper** explains existing code; it writes `docs/`, not recommendations. It could supply the code understanding the specialist reads, nothing more.
- All three keep the lead as the owner: only the lead edits the Spec and Decision Log, asks questions, triages and calls review (`protocol/app/lead.md:414-420,457-459`). Reviewers (`reviewer.md`) and verifiers are started separately and never read a specialist's draft by rule; independence is preserved as long as the lead does not pass the draft to them as authority.

## If the specialist became its own named role

Bounded, from `docs/maps/research-agent-runtime.md` and re-checked in code: a new role touches `SESSION_ROLES` and `ALLOWED_START` (`viewer/app/sessions.js:211-225`), `ROLES` and lesson/held-back lists (`viewer/app/settings.js:14,20-23,243-249,361`), a role file plus `ROLE_CARDS` (`machine/service.js:414`), result delivery (`viewer/app/sessions.js:1089`), quiet reminders (`viewer/app/quiet.js:5-6`), Codex read-only list (`connectors/codex/machine.js:520`), git-write refusal (`machine/service.js:4940`), card `for:` lists (`viewer/app/card.js:135`), and Settings and Agents UI tables. That is many files and tests; it is not a pilot-sized change. A `role_prompt` override exists for the prompt only, and it is skipped for planning starts (`machine/service.js:419-424`).

## Things a plan must respect

1. No hub check ties a start to plan status except for planning assignments; the lead's rules are the gate.
2. Researchers: a lead must stop each one after its result and may not pass `--round` or provider flags (`protocol/app/lead.md:148,160`).
3. A planning sub-lead is not a build: it must not set `status: implementing`; the lead must close it before approval and before Start building (`protocol/app/lead.md:475-478,789-791`).
4. A draft's size cap is 24 KiB; cut detail before reasons.
5. Facts in a draft must be checked by the lead against source before use (`protocol/app/lead.md:455-457`).
6. Changing role files or adding a role means protocol-rules tests (`viewer/test/protocol-rules.test.js`) and hub/settings tests move too.

## Not checked

Provider placement and balancer details for a new role; the Settings and Agents pages' rendering; Claude's runtime behaviour on a read-only brief (no live run); multi-repo planning snapshots; the reviewer and verifier contracts beyond their independence rules; whether a researcher can be reopened with a follow-up (I found none, not exhaustively); no tests were run.
