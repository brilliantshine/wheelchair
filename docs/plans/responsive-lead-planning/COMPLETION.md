---
slug: responsive-lead-planning
date: 2026-12-08
implemented-by: Standard (Claude Sonnet 5.5) and sub-lead (GPT-6.2 Sol, integrated fixture and adoption guidance)
verified-by: []
---

# Completion report

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|-----------|--------|----------------|--------------|
| S1.1 Delegate substantial drafting and keep the lead available | this run | `protocol/app/lead.md:395`, `viewer/test/app-planning-experience.test.js:177` | T3, T4 |
| S1.2 Admit the saved planning purpose, input and title | this run | `viewer/app/planning.js:163`, `viewer/app/planning.js:138`, `machine/service.js:4866` | T1, T2, T4 |
| S1.3 Reserve before provisioning, retry the exact attempt and report failures | this run | `viewer/app/planning.js:312`, `viewer/app/planning.js:223`, `viewer/test/app-hub.test.js:4711` | C1, C2 |
| S1.4 Provision single and multi-repo detached snapshots and enforce role limits | this run | `machine/service.js:1112`, `machine/service.js:1276`, `machine/service.js:5000` | T1 |
| S1.5 Settle the planning slot before approval and identify a fresh build | this run | `viewer/app/cards.js:332`, `viewer/app/succession.js:113`, `viewer/test/app-planning-experience.test.js:317` | T2, T4 |
| S2.1 Save one private, bounded planning result with a current-lead lookup | this run | `viewer/app/planning.js:440`, `viewer/app/planning.js:548`, `viewer/app/sessions.js:308` | C3 |
| S2.2 Queue and deduplicate private draft notices in normal order | this run | `viewer/app/planning.js:57`, `viewer/app/planning.js:445`, `viewer/app/follow-through-publication.js:11` | T2, T4 |
| S2.3 Check source once and keep adoption and user decisions with the lead | this run | `protocol/app/lead.md:430`, `viewer/test/app-planning-experience.test.js:221` | T3, T4 |
| S3.1 Preserve substantive corrections and supersede stale work | this run | `protocol/app/lead.md:420`, `viewer/app/planning.js:565`, `viewer/test/app-planning-experience.test.js:213` | T2, T4 |
| S3.2 Resume metadata first, adopt after inherited input and settle child lifecycle | this run | `viewer/app/threads.js:354`, `viewer/app/planning.js:476`, `viewer/app/planning.js:429` | C2, C3, T4 |
| S4.1 Document roles, workflow and the private result | this run | `protocol/app/cards.md:226`, `docs/guide/threads.md:74`, `protocol/app/AGENTS.md:14` | T3 |
| S4.2 Run the specified viewer and machine fixtures | this run | `viewer/test/app-hub.test.js:4685`, `viewer/test/app-hub.test.js:4957`, `machine/test/planning-sub-lead.test.js:289` | Integrated targeted checks |
| S4.3 Exercise the correction, current adoption, restart and build approval | this run | `viewer/test/app-planning-experience.test.js:76`, `viewer/test/app-planning-experience.test.js:246` | T4 |

## Deviations from plan

The S4 conversation used the actual isolated viewer and machine services with a scripted
Claude pane and transcript. The fixture used the machine's legacy input fallback because
the pane shim produces no receipt epochs. The restart-routing fixtures cover receipt ordering
separately. No functional deviation from the approved Spec was identified in the build checks.

## Routers

- `machine/AGENTS.md` routes planning admission, start identity and disposable checkout records.
- `viewer/AGENTS.md` routes planning reservations, private results and recovery.
- `protocol/app/AGENTS.md` names the planning sub-lead prompt and the build sub-lead guidance.

## Validation evidence

### Integrated targeted checks

`npm --prefix viewer test -- test/app-hub.test.js test/app-restart-routing.test.js test/app-follow-through-r18.test.js test/protocol-rules.test.js`

```text
exit 0
# Subtest: C1: the lead answers a question while planning is still being provisioned
ok 190 - C1: the lead answers a question while planning is still being provisioned
# Subtest: C2: a hub restart during provisioning keeps one attempt until its exact retirement
ok 191 - C2: a hub restart during provisioning keeps one attempt until its exact retirement
# Subtest: slow placement for a saved reservation leaves chat free and a stop wins over it
ok 195 - slow placement for a saved reservation leaves chat free and a stop wins over it
# Subtest: a first planning start on a remote machine discovers the plan itself
ok 196 - a first planning start on a remote machine discovers the plan itself
# Subtest: a correction supersedes a draft before or after its result
ok 201 - a correction supersedes a draft before or after its result
# Subtest: C3: a replacement lead reads a stopped drafter's report after inherited input, privately
ok 202 - C3: a replacement lead reads a stopped drafter's report after inherited input, privately
# Subtest: same-thread message to stopped lead routes to current live lead and preserves card.to
ok 206 - same-thread message to stopped lead routes to current live lead and preserves card.to
# Subtest: only the current live lead reads, closes or supersedes a draft after succession
ok 218 - only the current live lead reads, closes or supersedes a draft after succession
1..288
# tests 288
# pass 288
# fail 0
# skipped 0
# duration_ms 104208.971059
```

`node --test machine/test/name-guard.test.js`

```text
exit 0
1..2
# tests 2
# pass 2
# fail 0
# skipped 0
# duration_ms 516.915162
```

`node --test machine/test/planning-sub-lead.test.js`

```text
exit 0
# Subtest: planning input admits only a confirmed, saved plan of this thread
ok 1 - planning input admits only a confirmed, saved plan of this thread
# Subtest: a single-repo drafter starts detached at the input, may only report, and leaves nothing behind
ok 2 - a single-repo drafter starts detached at the input, may only report, and leaves nothing behind
# Subtest: cancelling a start in flight retires it, and a replay joins it
ok 3 - cancelling a start in flight retires it, and a replay joins it
# Subtest: a plain stop, a failed launch and an interrupted start all clean up
ok 4 - a plain stop, a failed launch and an interrupted start all clean up
# Subtest: a multi-repo drafter pins every repository at the admitted revisions
ok 5 - a multi-repo drafter pins every repository at the admitted revisions
# Subtest: archiving settles a start in flight and refuses later ones
ok 6 - archiving settles a start in flight and refuses later ones
1..6
# tests 6
# pass 6
# fail 0
# skipped 0
# duration_ms 2395.137278
```

### Check Once Built

- **C1 passed.** The hub fixture held the unregistered start, delivered the lead input and
  observed completion before release. The S4 fixture held the real isolated machine's checkout
  provisioning before pane registration and observed the scripted reply in browser chat while
  still held.
- **C2 passed.** The isolated hub restarted during a held machine start. Its retry kept the
  same name, token and attempt. A supersession and subsequent 202 retirements kept the slot
  occupied even after the held start settled. One fresh attempt started after the machine
  double returned the exact 200 retirement. The independent machine fixture exercised the
  real retirement fence and cleanup, including a stop before any start request.
- **C3 passed.** The hub fixture saved a distinctive report and the replacement lead read it
  after inherited input. Public chat, thread and agent projections omitted it. The S4 fixture
  saved a draft, removed the retired drafter's real detached checkout, restarted the lead, then
  read the saved report through `wc.js session planning-result`. Browser chat contained no raw
  draft marker.

### S4 conversation

`npm --prefix viewer test -- test/app-planning-experience.test.js`

```text
exit 0
# Subtest: S4 answers during a held draft, adopts the corrected proposal, and resumes after a lead restart
ok 1 - S4 answers during a held draft, adopts the corrected proposal, and resumes after a lead restart
# C1: question reached browser reply in 106 ms while provisioning was held before a pane existed
# paper: adoption 280 ms, question-to-visible-reply 146 ms, one source read
# paper-restart: adoption 175 ms, question-to-visible-reply 148 ms, one source read
1..1
# tests 1
# pass 1
# fail 0
# skipped 0
# duration_ms 25489.763393
```

The scripted lead answered during the hold, committed a paper-first correction before the
old online-only result was released, and rejected that old result. It looked up a proposal
for the current commit, checked the idea and one source file, then adopted it in one turn.
The user question sent during adoption was the first input taken after that turn and got
a visible reply explaining the current design. After the lead restarted, the fixture
settled inherited user input before an adoption notice, then repeated the current adoption
and reply. The review session read the current paper-first plan. A new build started after
the separate approval and Start building press.

## Known gaps / residual risks

Live provider responsiveness, actual interpretation of the draft, and the ability to explain
or redirect its design in the model's own words require a live run. The recorded times measure
the isolated services with scripted turns. T1's Windows copy cleanup was checked by the
existing Windows fixtures, with no live Windows planning session.

## Remediation rounds

### Attempt 1

Claude Opus 5.5 passed and GPT-6.2 Sol reported four gaps at
`2ff339f231fcc15deb3399a4e1c343c166fe87c0`. [REMEDIATION-1.md](REMEDIATION-1.md)
records the findings and their fixes.

- T5 requires an accepted Start building press on the latest approval after delegated
  planning. It tracks the restart context and the last inherited user or card turn
  through receipt settlement. A new user message, a draft result, and the next user
  message now keep that order after inheritance ends. Tests cover ordinary restart,
  gated restart, late-arriving predecessor input, and promoted lead succession.
- T6 protects planning lookup calls and results in all five provider transcript
  parsers, including follow-up polling of yielded calls. The lookup output also
  carries a privacy marker, so reading its saved JSON in a separate tool step stays
  private. S4 now runs with Tool steps set to Show and checks the actual lookup JSON
  from two tool steps in the replacement lead's transcript. An ordinary tool result
  remains visible in the same turn.
- T7 uses the shared result-card contract in the drafter prompt. Its role guidance
  covers the substance of the draft and when to return it.

### Integrated rerun after remediation



`npm --prefix viewer test -- test/app-hub.test.js test/app-restart-routing.test.js test/app-follow-through-r18.test.js test/protocol-rules.test.js`

```text
exit 0
ok 190 - C1: the lead answers a question while planning is still being provisioned
ok 191 - C2: a hub restart during provisioning keeps one attempt until its exact retirement
ok 202 - C3: a replacement lead reads a stopped drafter's report after inherited input, privately
ok 206 - a press accepts only the plan it was pressed on, and threads without planning keep the old start
ok 207 - once a replacement lead has finished what it inherited, a result keeps its place between new messages
# tests 295
# pass 295
# fail 0
```

`npm --prefix viewer test -- test/app-chat.test.js test/app-planning-experience.test.js`

```text
exit 0
ok 74 - keeps a planning-result lookup and its report out of every provider's tool steps
ok 75 - keeps a planning report out of Codex calls that poll a yielded lookup
ok 76 - keeps tool steps that only mention the planning-result command in their output
ok 77 - S4 answers during a held draft, adopts the corrected proposal, and resumes after a lead restart
# C1: question reached browser reply in 109 ms while provisioning was held before a pane existed
# paper: adoption 293 ms, question-to-visible-reply 152 ms, one source read
# paper-restart: adoption 171 ms, question-to-visible-reply 144 ms, one source read
# tests 77
# pass 77
# fail 0
```

`npm --prefix viewer test -- test/app-lead-succession.test.js test/app-lead-succession-init.test.js test/app-lead-succession-routing.test.js test/app-live-restart.test.js test/app-restart-queue.test.js test/app-lead-receipt-limits.test.js`

```text
exit 0
ok 79 - a promoted lead finishes inherited user and card input before it is told of a waiting draft
# tests 135
# pass 135
# fail 0
```

`node --test machine/test/name-guard.test.js machine/test/planning-sub-lead.test.js`

```text
exit 0
ok 7 - a multi-repo drafter pins every repository at the admitted revisions
ok 8 - archiving settles a start in flight and refuses later ones
# tests 8
# pass 8
# fail 0
```
