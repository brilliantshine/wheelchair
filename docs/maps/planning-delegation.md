# Map: planning work, background agents and the sub-lead

Checked against: `5740e2dca56dfffe03eefc73489458154fe2e993` (origin/main).
Files covered: `protocol/app/{lead,sub-lead,mapper,designer,reviewer,cards}.md`, `protocol/templates/PLAN.md`, `viewer/app/{sessions,cards,card,lead-recipient,routes,threads,status,documents,quiet,succession,succession-policy,handoff}.js`, `machine/service.js` (role prompts, git), `machine/lib/build-progress.js`, `connectors/{claude,codex}/machine.js` (launch access only).

## Flow today

```text
user message -> lead queue -> one entry per lead turn
lead: offer -> mode question -> mapper (background) -> IDEA -> PLAN questions -> Spec
      -> reviewers (background) -> lead triages and edits -> approval card
      -> Start building -> lead starts sub-lead -> sub-lead builds -> build result -> lead
agent result or message -> starter's queue -> its next turn
```

1. The lead creates the plan folder, asks the mode question and starts a mapper; it may keep talking meanwhile (`protocol/app/lead.md:305-344`).
2. The lead itself writes IDEA.md and PLAN.md, asks one question card at a time, and writes the final Spec (`protocol/app/lead.md:355-391`). Designer (`:1385-1399`) and researcher (`:331-334`) are the other background helpers before a build; the scout is a built-in helper used for quick lookups (`:326-331`).
3. The lead reserves a review round against a fixed Spec revision, starts fresh reviewers, then triages every finding and edits the Spec itself. It may not decline or downgrade a finding it has not checked (`protocol/app/lead.md:449-458,481-552`).
4. Approval is a lead card; Start building reruns the Ready check, is queued to the lead, and the lead starts the sub-lead (`viewer/app/threads.js:1046-1056`, `protocol/app/lead.md:752-758`).

## Who may start, write and post

- Lead starts mapper, designer, reviewer, sub-lead, verifier, researcher; sub-lead starts only worker, verifier, researcher (`viewer/app/sessions.js:211-214`).
- A second live sub-lead is refused (`viewer/app/sessions.js:2415-2416`). No plan status or approval is checked on any start path read (`:2395-2416`), so the hub allows a sub-lead before a build.
- Lead, mapper, designer, reviewer, sub-lead and researcher all run in the thread's one worktree (`viewer/app/sessions.js:2430-2433`). Workers get their own branch; verifiers a copy (`:2434-2435`).
- Question cards are lead-only (`viewer/app/card.js:44`). A sub-lead can post progress, image, lesson, message and result (`viewer/app/card.js:40-67`).
- A commit needs explicit paths inside the caller's worktree; no per-role path check exists (`machine/service.js:4022-4046`). It runs `git add` on whole files, so it takes whatever is in them then (`:4036`). During a merge it commits without paths (`:4038-4039`). Only researchers are refused git writes (`:4018`).
- Codex starts reviewers and researchers read-only; other roles are workspace-write or unrestricted (`connectors/codex/machine.js:495`). The Claude launch line has no per-role write limit (`connectors/claude/machine.js:336`).
- "Who writes which plan file" is protocol only: lead commits IDEA, PLAN and artifacts (`protocol/app/lead.md:388-391`); mapper MAP and maps (`protocol/app/mapper.md:23-25`); sub-lead owns the whole worktree from Start building to its result (`protocol/app/sub-lead.md:12-13`, `protocol/app/lead.md:757-758`).
- The thread's document page reads the live worktree file, committed or not (`viewer/app/documents.js:22-37`).

## Results and restarts

- A `result` is saved, marks the session finished and is appended to its starter's queue; an ended lead is replaced by the current live lead (`viewer/app/cards.js:698-710`, `viewer/app/lead-recipient.js:18-26`). Reviewer, verifier and researcher reports are lifted from the transcript (`viewer/app/sessions.js:675-724`).
- A non-lead recipient is not rerouted, except a researcher report whose sub-lead starter died (`viewer/app/sessions.js:708-713`).
- A dead child is reported to its starter, with a system card if there is an end reason (`viewer/app/sessions.js:2547-2553`). A child that ends turns without a result or an asking message is chased (`viewer/app/quiet.js:5-10`).
- A finished designer is reopened by a lead message; no other role has this (`viewer/app/sessions.js:1587-1592`).
- Delivery needs a live, ready session whose turn has ended and is not held (`viewer/app/sessions.js:903-945`). User text is appended to the same queue behind earlier entries (`viewer/app/routes.js:1276`, `viewer/app/sessions.js:844-861`). Send now moves a queued user message to the front mid-turn (`viewer/app/sessions.js:1738-1789`).
- The reply to a `[wc:from …]` message is hidden; only a card reaches the user (`protocol/app/lead.md:28-30`).

## Where "a sub-lead" means "the build"

- `sub-lead.md` is a build procedure; its first writing act is `status: implementing` (`protocol/app/sub-lead.md:3-6,57`).
- A restarting lead treats "a sub-lead was already started" as established build ownership (`protocol/app/lead.md:1485-1487`), and in restart recovery a live sub-lead makes a mode change too late (`:1557`).
- A sub-lead commit of one PLAN.md publishes build progress only when `status: implementing` (`machine/service.js:4047-4064`, `machine/lib/build-progress.js:12`). Any build progress card labels the thread Building, ahead of a `planning` status (`viewer/app/status.js:110-111`).
- `task: build` + `done` + a commit from a sub-lead is tagged as a verified build (`viewer/app/cards.js:703-705`, `viewer/app/threads.js:345-350`).
- Build handoff requires the builder to start after the approval (`viewer/app/cards.js:212-227`); succession counts a build owner only if the sub-lead was created after the approval press (`viewer/app/succession.js:112-114`).
- Any live non-lead blocks thread export (`viewer/app/handoff.js:162`).

## Tests anchoring this

- `viewer/test/app-hub-cards.test.js:90` and `viewer/test/app-hub-cards.test.js:117` (progress and sub-lead snapshots), `viewer/test/app-hub-delivery.test.js:24` (result relay), `viewer/test/app-hub-delivery.test.js:147` (lead start roles), `viewer/test/app-hub-sessions.test.js:21` (second sub-lead), `viewer/test/app-hub-sessions.test.js:183` (dead child), `viewer/test/app-hub-cards.test.js:505` (replacement sub-lead stops), `viewer/test/app-hub-threads.test.js:500` (ended-starter routing).
- `viewer/test/app-restart-routing.test.js:63,101,134,362`; `viewer/test/app-lead-succession-routing.test.js:261,272,296`; `viewer/test/app-quiet.test.js`.
- `viewer/test/app-succession-policy.test.js:57-64`, `viewer/test/app-lead-succession.test.js:512` (approval hold and build owner).
- `machine/test/service-core.test.js:505` (plan commit progress), `machine/test/service-worktrees.test.js:247` (Codex access modes).
- `viewer/test/protocol-rules.test.js` asserts wording in the role files (e.g. `:12-34`, `:257`, `:280`, `:294`).

## Not checked

Antigravity, Kimi and OpenRouter launch access; Claude permission-mode behaviour inside the CLI; the Windows machine path; lead-input receipt delivery beyond `canDeliver`; compaction; packages and multi-repo; thread page rendering; no tests were run.
