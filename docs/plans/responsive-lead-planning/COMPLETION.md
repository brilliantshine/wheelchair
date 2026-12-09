---
slug: responsive-lead-planning
date: 2026-12-08
implemented-by: Standard (Claude Sonnet 5.5) and sub-lead (GPT-6.2 Sol, integrated fixture and adoption guidance)
verified-by: []
---

# Completion report

The latest independent check failed on `1b200fb343ecf41f08efe9680388b64424bf001b`.
[REMEDIATION-3.md](REMEDIATION-3.md) records the remaining required gaps and the decision
pending under the two-attempt rule.

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|-----------|--------|----------------|--------------|
| S1.1 Delegate substantial drafting and keep the lead available | this run | `protocol/app/lead.md:395`, `viewer/test/app-planning-experience.test.js:177` | T3, T4 |
| S1.2 Admit the saved planning purpose, input and title | this run | `viewer/app/planning.js:171`, `viewer/app/planning.js:146`, `machine/service.js:4866` | T1, T2, T4 |
| S1.3 Reserve before provisioning, retry the exact attempt and report failures | this run | `viewer/app/planning.js:320`, `viewer/app/planning.js:231`, `viewer/test/app-hub.test.js:4712` | C1, C2 |
| S1.4 Provision single and multi-repo detached snapshots and enforce role limits | this run | `machine/service.js:1112`, `machine/service.js:1276`, `machine/service.js:5000` | T1 |
| S1.5 Settle the planning slot before approval and identify a fresh build | this run | `viewer/app/cards.js:332`, `viewer/app/planning.js:131`, `viewer/app/succession.js:113`, `viewer/test/app-planning-experience.test.js:339` | T2, T4 |
| S2.1 Save one private, bounded planning result with a current-lead lookup | this run | `viewer/app/planning.js:448`, `viewer/app/planning.js:556`, `viewer/app/sessions.js:308` | C3 |
| S2.2 Queue and deduplicate private draft notices in normal order | this run | `viewer/app/planning.js:57`, `viewer/app/planning.js:453`, `viewer/app/follow-through-publication.js:87` | T2, T4 |
| S2.3 Check source once and keep adoption and user decisions with the lead | this run | `protocol/app/lead.md:430`, `viewer/test/app-planning-experience.test.js:229` | T3, T4 |
| S3.1 Preserve substantive corrections and supersede stale work | this run | `protocol/app/lead.md:420`, `viewer/app/planning.js:573`, `viewer/test/app-planning-experience.test.js:221` | T2, T4 |
| S3.2 Resume metadata first, adopt after inherited input and settle child lifecycle | this run | `viewer/app/threads.js:354`, `viewer/app/planning.js:484`, `viewer/app/planning.js:437` | C2, C3, T4 |
| S4.1 Document roles, workflow and the private result | this run | `protocol/app/cards.md:226`, `docs/guide/threads.md:74`, `protocol/app/AGENTS.md:14` | T3 |
| S4.2 Run the specified viewer and machine fixtures | this run | `viewer/test/app-hub.test.js:4686`, `viewer/test/app-hub.test.js:4958`, `machine/test/planning-sub-lead.test.js:289` | Integrated targeted checks |
| S4.3 Exercise the correction, current adoption, restart and build approval | this run | `viewer/test/app-planning-experience.test.js:76`, `viewer/test/app-planning-experience.test.js:254` | T4 |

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


### Attempt 2

Claude Opus 5.5 passed and GPT-6.2 Sol reproduced two remaining cases at
`e13a1c79b10bdd2ca705267549b7e276d2bbef0b`. [REMEDIATION-2.md](REMEDIATION-2.md)
records both probes.

- T8 checks the current canonical plan before a fresh build starts in a delegated
  thread. A previously accepted press cannot start a builder once a correction sends
  the plan back to review. The focused tests cover local and remote status, a stale
  cached status, a valid new approval and recovery of a builder that already began
  under the same press.
- T9 compares public tool details with the saved planning report. The tests cover
  extracted report text, quoted and clipped output, and full and compact browser
  responses. The comparison tool output and user messages still appear. S4 now also
  checks a visible reply while the drafter has a running pane and the draft is held.

### Integrated rerun after remediation 2

`npm --prefix viewer test -- --test-name-pattern 'C[123]:|a press that follows an unhandled correction|a delegated build|a builder replacement|once a replacement lead has finished|a promoted lead finishes' test/app-hub.test.js test/app-lead-succession.test.js`

```text
exit 0
ok 1 - C1: the lead answers a question while planning is still being provisioned
ok 2 - C2: a hub restart during provisioning keeps one attempt until its exact retirement
ok 3 - C3: a replacement lead reads a stopped drafter's report after inherited input, privately
ok 4 - a press that follows an unhandled correction starts no build once the plan returns to review
ok 5 - a delegated build is refused when the plan status cannot be read
ok 6 - a delegated build on a remote machine reads the plan status from that machine
ok 7 - a builder replacement under the same press may find the build under way
ok 8 - once a replacement lead has finished what it inherited, a result keeps its place between new messages
ok 9 - a promoted lead finishes inherited user and card input before it is told of a waiting draft
# tests 9
# pass 9
# fail 0
```

`npm --prefix viewer test -- test/app-chat.test.js test/app-planning-experience.test.js test/protocol-rules.test.js`

```text
exit 0
ok 77 - keeps a saved planning report out of tool steps that repeat its text
ok 78 - S4 answers during a held draft, adopts the corrected proposal, and resumes after a lead restart
# C1: question reached browser reply in 108 ms while provisioning was held before a pane existed
# S4: question reached browser reply in 90 ms with the drafter running and its result held
# paper: adoption 309 ms, question-to-visible-reply 158 ms, one source read
# paper-restart: adoption 173 ms, question-to-visible-reply 148 ms, one source read
# tests 148
# pass 148
# fail 0
```

`npm test -- test/app-chat-*.test.js test/app-compaction.test.js test/app-follow-through*.test.js test/connectors*.test.js (from viewer/)`

```text
exit 0
# tests 207
# pass 207
# fail 0
```

`node --test machine/test/name-guard.test.js machine/test/planning-sub-lead.test.js`

```text
exit 0
# tests 8
# pass 8
# fail 0
```

### Attempt 3

Both verifiers confirmed that the earlier correction returned the plan to review and
the stale press launched no builder. C1, C2 and the scripted S4 conversation passed.
C3's standalone-line extraction still appeared in full and compact chat. GPT also
reproduced remote multi-repo admission failing before provisioning. See
[REMEDIATION-3.md](REMEDIATION-3.md) for the evidence.

### Remediation 3

Collin selected Fix both on card `73c220f8-c048-4566-80c5-cd6c645410bb`. Public
tool-step projection now checks the normalized saved reports for recognizable
excerpts wherever they occur, including full standalone lines of 12 or more
characters and shared runs of 24 characters. Collin accepted hiding unrelated tool
output if it repeats recognizable draft text. The fixture keeps a comparison
whose text differs.

The S4 fixture uses the replacement lead's actual private lookup response after
the drafter is stopped and its checkout is gone. With Tool steps Show, it
exercises the lookup itself, saved JSON, extracted report, a standalone line,
numbered grep output and clipped excerpts in both full and compact chat. The
differing comparison remains visible. The chat regression also covers a
short standalone multiword line and a distinctive filename-and-line-prefixed tag.

`npm --prefix viewer test -- test/app-chat.test.js test/app-planning-experience.test.js test/app-follow-through-r18.test.js`

```text
exit 0
# C1: question reached browser reply in 106 ms while provisioning was held before a pane existed
# S4: question reached browser reply in 88 ms with the drafter running and its result held
# paper: adoption 288 ms, question-to-visible-reply 151 ms, one source read
# paper-restart: adoption 178 ms, question-to-visible-reply 149 ms, one source read
# tests 97
# pass 97
# fail 0
```

These are queueing and visibility measurements from scripted panes with
legacy input admission. The scenario checks a committed correction before
the stale draft becomes usable, a current adoption before the next queued
question, and repeat adoption after restart. A live provider's response time,
draft interpretation, and ability to explain or redirect the design still
need live confirmation.

The remote multi-repo admission fixture runs a real isolated hub and machine
with Git repositories and stand-in tmux and model CLI. Slug discovery and status
run through the machine's plan-files route for the primary repository. Committed
planning status admits the assignment even when the working copy says approved.
Committed approved status refuses it even when the working copy says planning.
The hub reserves both revisions. The fixture submits those revisions to the
real machine start route and checks that both detached HEADs match and that the
primary checkout contains the committed plan. Provider placement in this
remote multi-repo fixture is bypassed by starting from the reserved snapshot.
The separate S4 fixture exercises automatic provider placement using its
scripted provider.

| Validation | Result |
|---|---|
| Remote-multi fixture and hub suite on T10 | Exit 0, 195 passed |
| Remote-multi fixture after integration | Exit 0, 2 passed |
| Machine name guard and planning sub-lead suite | Exit 0, 8 passed |

C2 remains covered by the hub restart fixture with a machine double and the
separate real-machine retirement and cleanup tests.

### Attempt 4

The verifier passed both remediation 3 cases. It also ran a real-machine C2
probe: the isolated hub restarted before pane registration with the same
planning attempt, supersession remained pending, and only the replacement
reached a pane after retirement. The established hub-double and real-machine
retirement tests also passed. C3's actual standalone line, numbered and clipped
tool output remained hidden in both public chat views.

The independent verifier found that a never-launched builder could incorrectly
start on a capacity retry after a committed correction sent the plan to review.
See [REMEDIATION-4.md](REMEDIATION-4.md).

### Remediation 4

When placement can start a waiting builder, the hub checks the approval card
and press that reserved it and reads the current plan before sending the
first machine start. A committed correction back to review stops the
reservation. A newer press also stops the old reservation. A new request
under the new press starts a new builder. A stale reservation cannot count
as a previously launched builder for recovery. Machine requests already
sent retain their replay path.

```text
Independent capacity probe before patch: plan ready-for-review, machine session exists: true, exit 1
Independent capacity probe after patch: stopped, machine session exists: false, exit 0, 1/1 passed
```

| Validation | Result |
|---|---|
| Worker hub, restart-routing, follow-through R18 and protocol rules | Exit 0, 301 passed |
| Integrated rerun of those four files | Exit 1, 300 passed. Fresh Done rows failed during unrelated thread setup with no sessions array |
| Rerun of the failing test, then all of follow-through R18 | Exit 0, 1 passed and 19 passed |
| Integrated chat, planning experience, remote multi-repo and lead succession | Exit 0, 138 passed |
| Machine name guard and planning sub-lead | Exit 0, 8 passed |
| Real machine C2 restart probe rerun | Exit 0, 1 passed. Same start replayed, supersession pending, only replacement reached a pane |

The C1 reply was visible in 110 ms while provisioning was held. The reply
with a live drafter and its result held appeared in 89 ms. The current draft
adoptions took 292 ms and 177 ms after lead restart, with the waiting
question's reply visible in 151 ms and 150 ms, respectively. These were
scripted pane measurements using isolated services and legacy input admission.

The follow-up worker commit added a positive capacity-retry case for a
replacement under an already started build. After merging that case, all
four focused waiting-builder and replacement cases passed.

### Attempt 5

Both independent verifiers ran the combined Spec command (302 passed each),
machine name guard (2 passed each), planning sub-lead (6 passed each),
remote multi-repo fixture (2 passed each), S4 (1 passed each), and the chat,
S4 and succession command (136 passed each). The picker commands passed
1,054 viewer and 43 machine tests each. Both verified the original
REMEDIATION-3 fixes and the waiting-builder cases for a plan still under
review, a newer press, and recovery of a build that had already started.

The real-machine C2 probe confirmed the same attempt after hub restart,
pending supersession, and only the replacement pane. S4's scripted turns
preserved the correction before the stale draft became usable, current draft
adoption, and the next user question and reply before and after lead restart.
The live provider's responsiveness and ability to interpret the draft still
need confirmation.

The verifiers found three launch and review cases that still need a decision.
A stale press can start a waiting builder after the revised plan has been
saved as approved and before its new card is posted. An old answered approval
can hold delegation after a return to review. A failed status read can stop an
otherwise approved waiting builder permanently. See
[REMEDIATION-5.md](REMEDIATION-5.md). The required full run is awaiting a
passing independent verification.

### Remediation 5

Collin approved all three fixes on card `4a311243-3b20-4e9d-a5c1-3d4e2135ea58`.
An approval in a delegated thread records the committed primary PLAN.md
revision at posting. The latest unanswered card can be pressed while that
revision is still current and reads approved. A first launch checks it
again before the machine request, including after waiting for capacity.
A later restore is a separate plan revision. Unrelated commits do not
change the revision. The lead records delegated approval audit entries in
IDEA.md, preserving the approved PLAN.md revision and its exact comparison.

A superseded answered approval no longer holds an unbuilt thread at
reopened review. A temporary remote plan read failure keeps the same
reservation and pending launch until it can be verified. A machine request
already sent retains its existing replay path. Recovery of an actually
started build still works while the build is implementing or verifying.

The new S1 fixture uses the real isolated hub and machine with scripted
panes and actual Git commits. It reserves an approved builder with no
provider capacity, commits a substantive correction at ready-for-review,
then commits the revised plan as approved before its next card. Restoring
capacity stops the old reservation before a start request reaches the
machine. A new card and press reaches a fresh builder pane. The same
fixture reproduced a stale first launch on the prior code.

| Integrated check | Result |
|---|---|
| Hub, restart-routing, R18, protocol rules, real-machine approval, remote multi-repo, S4, chat and lead succession | 451 of 453 passed. Two unrelated fixtures failed on thread setup or delivery timeout in this combined run |
| Focused isolated retry of both failures | Exit 0, 2 passed |
| Machine name guard, planning sub-lead and plan-files | Exit 0, 12 passed |
| Machine handoff status revision fixture | Exit 0, 1 passed |

The temporary combined-run failures were “multi-repo build handoff
transfers exactly changed members” and “refuses a card a role may not emit.”
Neither fixture delegates planning.

### Attempt 6 and remediation

Both independent verifiers passed all three REMEDIATION-5 cases on
`372278d14d8e48b570e81c0423dee615a49ec7fd`. Each four-file Spec gate
passed 314 tests. GPT independently passed all 453 tests in the combined
gate at concurrency 2. The earlier setup and timing failures did not recur.

The verifiers found inconsistent capped approval receipts in lead guidance
and a remote single-repo plan read that required an unnecessary origin.
The lead now records and recovers the delegated approval receipt and
acceptance entries from IDEA.md. For remote planning and approval, both
repository arrangements now use the same committed plan-files read.

The independent no-origin baseline probe reproduced the prior 503.
The corrected real-machine test removed origin after making the lead
checkout, launched a planning assignment, and exercised a bound approval
press. A second test refused a stale press. The existing build checkout
path uses origin, so this fixture ends at the accepted press. The separate
stale-approval fixture exercises the full fresh builder launch.

| Check | Result |
|---|---|
| Independent T15 real-machine approval and remote route tests | Exit 0, 5 passed |
| Integrated real-machine approval, both remote route files, S4 and protocol rules | Exit 0, 76 passed |
| Machine name guard, planning and plan-files | Exit 0, 12 passed |

### Independent verification 7

Claude Opus 5.5 and GPT-6.2 Sol both passed
`9e4c64848c3f372110ab8db3250de32c3e09504e`. Each passed the combined
viewer Spec gate with 314 tests. Name guard and planning sub-lead passed
eight machine tests, and the plan-files suite passed four more. The real
approval and remote fixtures passed five tests, and the standalone S4 test
passed. The chat, S4 and lead-succession gate passed 136 tests.

The real-machine restart probe replayed the same unreconciled planning
attempt, held its slot through pending retirement, and launched only the
replacement after retirement. The real-machine approval fixture blocked
the stale first launch after the corrected plan was committed as approved
and started a new builder after a new card and press. Capped approval
receipt and acceptance records committed in IDEA.md preserved the exact
approved revision and allowed a fresh builder.

The scripted C1 reply appeared after 114 ms before pane registration.
S4 delivered the committed correction before the stale report became
usable, adopted a current report in one turn, then delivered the queued
question and reply. After lead replacement it repeated adoption and reply.
Adoption took 307 ms and 171 ms, with the queued replies browser-visible
after 155 ms and 151 ms. C3 checked the stopped drafter's actual report
lookup and hiding of extracted excerpts in both chat views while unrelated
output stayed visible. These fixtures used scripted panes with legacy
input admission. Separate fixtures covered receipt-based ordering. Live
provider responsiveness, draft interpretation, and explanation still need
live confirmation.

### Full run

`bash test-support/full-run.sh <scratch-log-dir>` ran on the exact verified
commit. The runner exited 1 with eight baseline browser failures. Its
summary follows.

```text
commit 9e4c64848c3f372110ab8db3250de32c3e09504e
suite viewer-browser exit 1 seconds 1079
suite viewer-node exit 0 seconds 334
suite machine exit 0 seconds 681
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 14
suite install exit 0 seconds 36
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 33
```

Viewer Node passed 2,422 tests. Browser passed 2,879 with 49 skipped and eight
failures. The four “lead waiting line” assertions in
`viewer/test/app-accounts.spec.js` at 747, 755, 762 and 770 failed in Chromium
and Firefox. Each expects a digit immediately after “about”, but the refill
crosses midnight and the displayed time begins with a weekday.

I reran that describe block in Chromium and Firefox from clean sources for
comparison commit `5740e2dca56dfffe03eefc73489458154fe2e993`.
The focused command used `--project chromium --project firefox --workers 2
--grep 'lead waiting line' test/app-accounts.spec.js`. The comparison had
the same eight failing test identities, expected regexes and received
weekday-first labels; two other tests passed. The current full run satisfies
the repo gate under its documented rule for failures confirmed on main.
