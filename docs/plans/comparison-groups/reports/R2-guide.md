# R2 displaced guide citations

Remapped source line references in eight guide files, preserving prose and the three corrected `protocol/app/sub-lead.md:326`, `:332`, `:450` references in threads.md. Input pin: `36e5c14e725b882a49330bbcadf76c8fb850c69a`; candidate source tested: `7108f6f52` (original approved main base `be105cff311f4e3129934264e79c6c69a27b378f`). The starter script reported 62 remapped references and one manual review. Against the candidate guide, 25 Source rows changed, with 67 old references replaced by 66 new references.

Manually checked gallery title, selection, history and action controls at `viewer/pages/thread.js:3086-3101`, `:3123-3129`, `:3134-3159`, `:3167-3175`, and spot interaction at `viewer/pages/diagram.js:104-109`, `:117`, `:181-182`, `:201-207`, `:212-218`. Checked comparison status, selection, pane, retry, full-size and spot controls at `viewer/pages/thread.js:3382-3390`, `:3391-3413`, `:3426-3509`, `:3549-3578`.

Exact changed references (before → after):

- docs/guide/agents-and-models.md:65: `viewer/pages/thread.js:4102` → `viewer/pages/thread.js:4126`
- docs/guide/asides-diagrams-mockups.md:29: `viewer/pages/thread.js:4261` → `viewer/pages/thread.js:4285`
- docs/guide/asides-diagrams-mockups.md:35: `viewer/pages/thread.js:3086-3090`, `viewer/pages/thread.js:3115-3120`, `viewer/pages/thread.js:3106-3110`, `viewer/pages/thread.js:3134-3153`, `viewer/pages/thread.js:3161-3167`, `viewer/pages/thread.js:4251-4253`, `viewer/pages/thread.js:4263-4266`, `viewer/pages/diagram.js:98-103`, `viewer/pages/diagram.js:111`, `viewer/pages/diagram.js:175-176`, `viewer/pages/diagram.js:195-201`, `viewer/pages/diagram.js:206-212` → `viewer/pages/thread.js:3086-3101`, `viewer/pages/thread.js:3123-3129`, `viewer/pages/thread.js:3134-3159`, `viewer/pages/thread.js:3167-3175`, `viewer/pages/thread.js:4275-4277`, `viewer/pages/thread.js:4287-4290`, `viewer/pages/diagram.js:104-109`, `viewer/pages/diagram.js:117`, `viewer/pages/diagram.js:181-182`, `viewer/pages/diagram.js:201-207`, `viewer/pages/diagram.js:212-218`
- docs/guide/asides-diagrams-mockups.md:41: `viewer/pages/thread.js:3701-3705`, `viewer/pages/thread.js:3749-3758` → `viewer/pages/thread.js:3725-3729`, `viewer/pages/thread.js:3773-3782`
- docs/guide/asides-diagrams-mockups.md:47: `viewer/pages/thread.js:3580-3586`, `viewer/pages/thread.js:3597-3605`, `viewer/pages/thread.js:3641-3648`, `viewer/pages/thread.js:3684-3685`, `viewer/pages/thread.js:3718-3724`, `viewer/pages/thread.js:3740`, `viewer/pages/thread.js:3771-3776`, `viewer/pages/thread.js:3786`, `viewer/pages/thread.js:3780`, `viewer/pages/thread.js:3670-3677` → `viewer/pages/thread.js:3604-3610`, `viewer/pages/thread.js:3621-3629`, `viewer/pages/thread.js:3665-3672`, `viewer/pages/thread.js:3708-3709`, `viewer/pages/thread.js:3742-3748`, `viewer/pages/thread.js:3764`, `viewer/pages/thread.js:3795-3800`, `viewer/pages/thread.js:3810`, `viewer/pages/thread.js:3804`, `viewer/pages/thread.js:3694-3701`
- docs/guide/asides-diagrams-mockups.md:55: `viewer/pages/thread.js:3431-3489`, `viewer/pages/thread.js:3525-3554` → `viewer/pages/thread.js:3426-3509`, `viewer/pages/thread.js:3549-3578`
- docs/guide/assistant-and-project-lead.md:49: `viewer/pages/thread.js:4710` → `viewer/pages/thread.js:4734`
- docs/guide/assistant-and-project-lead.md:69: `viewer/pages/thread.js:4950-4958` → `viewer/pages/thread.js:4974-4982`
- docs/guide/assistant-and-project-lead.md:73: `viewer/pages/thread.js:4759-4839`, `viewer/pages/thread.js:4933-4938`, `viewer/pages/thread.js:4950-4958` → `viewer/pages/thread.js:4783-4863`, `viewer/pages/thread.js:4957-4962`, `viewer/pages/thread.js:4974-4982`
- docs/guide/assistant-and-project-lead.md:103: `viewer/pages/thread.js:4848-4850` → `viewer/pages/thread.js:4872-4874`
- docs/guide/assistant-and-project-lead.md:113: `viewer/pages/thread.js:4710` → `viewer/pages/thread.js:4734`
- docs/guide/cards.md:9: `viewer/pages/thread.js:4201-4208` → `viewer/pages/thread.js:4225-4232`
- docs/guide/cards.md:21: `viewer/pages/thread.js:5264-5275` → `viewer/pages/thread.js:5288-5299`
- docs/guide/cards.md:51: `viewer/pages/thread.js:4062`, `viewer/pages/thread.js:4076` → `viewer/pages/thread.js:4086`, `viewer/pages/thread.js:4100`
- docs/guide/cards.md:57: `viewer/pages/thread.js:4201-4208` → `viewer/pages/thread.js:4225-4232`
- docs/guide/plan-modes.md:15: `viewer/pages/thread.js:3854`, `viewer/pages/thread.js:3856` → `viewer/pages/thread.js:3878`, `viewer/pages/thread.js:3880`
- docs/guide/review-and-verification.md:41: `viewer/pages/thread.js:4193-4200` → `viewer/pages/thread.js:4217-4224`
- docs/guide/review-and-verification.md:47: `viewer/pages/thread.js:4193-4206` → `viewer/pages/thread.js:4217-4230`
- docs/guide/sudo.md:9: `viewer/pages/thread.js:4377`, `viewer/pages/thread.js:4378`, `viewer/pages/thread.js:4381`, `viewer/pages/thread.js:4383` → `viewer/pages/thread.js:4401`, `viewer/pages/thread.js:4402`, `viewer/pages/thread.js:4405`, `viewer/pages/thread.js:4407`
- docs/guide/sudo.md:17: `viewer/pages/thread.js:4391-4407`, `viewer/pages/thread.js:4413-4434` → `viewer/pages/thread.js:4415-4431`, `viewer/pages/thread.js:4437-4458`
- docs/guide/sudo.md:23: `viewer/pages/thread.js:4392`, `viewer/pages/thread.js:4393`, `viewer/pages/thread.js:4396`, `viewer/pages/thread.js:4402`, `viewer/pages/thread.js:4406`, `viewer/pages/thread.js:4414`, `viewer/pages/thread.js:4418`, `viewer/pages/thread.js:4419`, `viewer/pages/thread.js:4422` → `viewer/pages/thread.js:4416`, `viewer/pages/thread.js:4417`, `viewer/pages/thread.js:4420`, `viewer/pages/thread.js:4430`, `viewer/pages/thread.js:4438`, `viewer/pages/thread.js:4442`, `viewer/pages/thread.js:4443`, `viewer/pages/thread.js:4446`, `viewer/pages/thread.js:4450`
- docs/guide/threads.md:32: `viewer/pages/thread.js:5409`, `viewer/pages/thread.js:5419`, `viewer/pages/thread.js:5421`, `viewer/pages/thread.js:5476` → `viewer/pages/thread.js:5433`, `viewer/pages/thread.js:5443`, `viewer/pages/thread.js:5445`, `viewer/pages/thread.js:5500`
- docs/guide/threads.md:70: `viewer/pages/thread.js:5136-5148`, `viewer/pages/thread.js:5223-5237` → `viewer/pages/thread.js:5160-5172`, `viewer/pages/thread.js:5247-5261`
- docs/guide/threads.md:134: `viewer/pages/thread.js:5287` → `viewer/pages/thread.js:5311`
- docs/guide/threads.md:198: `viewer/pages/thread.js:4092` → `viewer/pages/thread.js:4116`

## Validation

`npm --prefix viewer test -- test/protocol-rules.test.js`

```
exit 0
ok 66 - lead hands off planning on a committed input and ends the turn
  ---
  duration_ms: 0.606653
  type: 'test'
  ...
# Subtest: lead supersedes a corrected draft and adopts a current one in one turn
ok 67 - lead supersedes a corrected draft and adopts a current one in one turn
  ---
  duration_ms: 0.648833
  type: 'test'
  ...
# Subtest: approval waits for the sub-lead slot and the build starts fresh
ok 68 - approval waits for the sub-lead slot and the build starts fresh
  ---
  duration_ms: 1.229547
  type: 'test'
  ...
# Subtest: a replacement lead recovers planning metadata and adopts after inherited input
ok 69 - a replacement lead recovers planning metadata and adopts after inherited input
  ---
  duration_ms: 0.624307
  type: 'test'
  ...
# Subtest: planning result contract is private and bounded
ok 70 - planning result contract is private and bounded
  ---
  duration_ms: 0.286199
  type: 'test'
  ...
# Subtest: full-run coverage has one definition and no blanket plan-file exemption
ok 71 - full-run coverage has one definition and no blanket plan-file exemption
  ---
  duration_ms: 0.891158
  type: 'test'
  ...
# Subtest: the reuse query is opted into in AGENTS.md as the shared rule runs it
ok 72 - the reuse query is opted into in AGENTS.md as the shared rule runs it
  ---
  duration_ms: 0.161629
  type: 'test'
  ...
# Subtest: a later edit that selects any focused command invalidates all earlier focused results
ok 73 - a later edit that selects any focused command invalidates all earlier focused results
  ---
  duration_ms: 0.560304
  type: 'test'
  ...
# Subtest: verifier may run a focused whole suite and cannot pass without it
ok 74 - verifier may run a focused whole suite and cannot pass without it
  ---
  duration_ms: 0.138435
  type: 'test'
  ...
# Subtest: planned build gates the final tip and limits publication recovery to before done
ok 75 - planned build gates the final tip and limits publication recovery to before done
  ---
  duration_ms: 0.824931
  type: 'test'
  ...
# Subtest: both restart entry points send only a Full saved build to first publication
ok 76 - both restart entry points send only a Full saved build to first publication
  ---
  duration_ms: 1.490748
  type: 'test'
  ...
# Subtest: mockup replies, exact agreement and reopen are specified once across the lead, designer and card rules
ok 77 - mockup replies, exact agreement and reopen are specified once across the lead, designer and card rules
  ---
  duration_ms: 0.860099
  type: 'test'
  ...
1..77
# tests 77
# suites 0
# pass 77
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 114.498563
```

`git diff --check`

```
exit 0
```

## Choices

- `docs/guide/asides-diagrams-mockups.md`: replaced five gallery ranges with four ranges that directly cover the asserted gallery controls, since the existing date and focus ranges did not establish those claims.
- `docs/guide/asides-diagrams-mockups.md`: expanded the comparison pane range to `3426-3509` to include moved full-size and spot controls.
