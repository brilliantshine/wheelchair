# Map: keeping the lead free during planning

Checked against `5740e2dca56dfffe03eefc73489458154fe2e993`. Full flow, file pointers, tests and unchecked areas: [planning-delegation](../../maps/planning-delegation.md). Ordinary Send is out of scope and described only as a constraint.

## What happens today

```text
                 lead's turn (user waits in the queue)
idea -> mapper* -> IDEA -> questions -> write Spec -> reserve round -> reviewers*
     -> triage + edit Spec -> repeat -> approval -> Start building -> sub-lead*
* = already runs in the background
```

Mapping, mockups, research, review reading and the build already run beside the lead. What stays in the lead's own turns before a build is drafting and revising IDEA/PLAN, triaging findings and editing the Spec (`protocol/app/lead.md:355-391,526-552`). I did not measure how long any of these take, so which one actually keeps Collin waiting is unconfirmed.

## What matters for this change

**1. The hub would allow a planning sub-lead; the rules would not cope with one.** Starting one is permitted at any plan status (`viewer/app/sessions.js:211-214,2395-2416`). But:

- Its role file would set `status: implementing` as its first act (`protocol/app/sub-lead.md:57`).
- A restarted lead would read "a sub-lead was already started" as "the build was accepted" (`protocol/app/lead.md:1485-1487`); restart recovery also treats a live one as making a mode change "too late" (`:1557`).
- There is one live sub-lead slot (`viewer/app/sessions.js:2415`), so a planning one must be stopped before the build, and it blocks export while live (`viewer/app/handoff.js:162`).
- Reusing the same session for the build breaks build handoff and build-owner detection, which require a start after the approval (`viewer/app/cards.js:224-227`, `viewer/app/succession.js:112-114`).
- A build-stage progress card from it would show the thread as Building (`viewer/app/status.js:110`); a `task: build` result would be recorded as a verified build (`viewer/app/cards.js:703-705`).
- It cannot start mappers, designers or reviewers, or ask Collin anything (`viewer/app/sessions.js:213`, `viewer/app/card.js:44`).

**2. A background drafter shares the lead's files with nothing enforcing who writes.** Both would sit in one worktree (`viewer/app/sessions.js:2433`). Commits are limited to named paths but not by role, and take the whole file as it is (`machine/service.js:4022-4046`). PLAN.md holds status, Spec, Decision Log and Review Rounds in one file (`protocol/templates/PLAN.md:3,36,44,83`). Collin's document page shows the live file, so half-written drafts are visible (`viewer/app/documents.js:22-37`). A Spec edit while a review round is running changes what that round was briefed on (`protocol/app/lead.md:449-458,1582-1586`).

**3. A finished background job costs the lead a turn of its own.** Its result queues for the lead (`viewer/app/cards.js:698-710`) and is delivered only when the lead's turn has ended (`viewer/app/sessions.js:903-945`). A message Collin sends meanwhile waits behind whatever is ahead of it, unless they press Send now (`:844-861,1738-1789`). Whatever the lead replies to that result is hidden from Collin; only a card reaches them (`protocol/app/lead.md:28-30`). So reading and judging a returned draft still occupies the lead for that turn.

## Revisions and restarts

- A finished designer can be sent revisions and is reopened (`viewer/app/sessions.js:1587-1592`). This is the closest existing "draft, feedback, redraft" loop. A finished sub-lead gets no such reopening.
- A result survives a lead restart by routing to the new lead (`viewer/app/lead-recipient.js:18-26`). Feedback sent to a dead sub-lead stays queued on it (only lead recipients are rerouted).
- A researcher already investigates options and reports back; its report is its last message and Codex runs it read-only (`viewer/app/sessions.js:675-724`, `connectors/codex/machine.js:495`). It cannot commit (`machine/service.js:4018`).

## Decisions for the lead

1. **Which work should leave the lead**: option research, first drafts, revisions after Collin's answers, review triage, or the Spec edits after triage. Triage verdicts currently require the lead to have checked the evidence (`protocol/app/lead.md:538`).
2. **Which agent**: the `sub-lead` role as asked, with its build assumptions above changed, or a separate role or the existing researcher. Research alone is already possible with no code change.
3. **Who writes IDEA/PLAN during drafting**, and whether the drafter writes those files, separate draft files, or only returns text. The Decision Log and status writes have named owners today (`protocol/app/lead.md:1700-1712`).
4. **Planning drafter to build sub-lead**: always a fresh session, or continuity (which current hub checks reject, point 1).
5. **How restart recovery tells a planning session from a build**, since both the lead rules and hub checks infer it from the role and timing.
6. **What Collin sees while it runs and when it returns**: there is no planning-draft progress stage (`progress` has build, review, verify only, `protocol/app/cards.md:98`).

## Not checked

See the area map's list. Also not checked: `docs/guide/` pages that would need updating, and how long current planning turns take.
