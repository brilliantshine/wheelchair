# Map: user command and archive surfaces

Checked against: `1954d23b63506510e9392cb692b10ad3dae3c185` (origin/main)
Files covered: `machine/lib/commands.js`, `machine/service.js`, `viewer/app/cards.js`, `viewer/app/threads.js`, `viewer/app/hub.js`, `viewer/app/routes.js`, `viewer/app/machine-client.js`, `viewer/pages/thread.js`, `viewer/pages/thread.css`, `protocol/app/cards-lead.md`, `protocol/app/lead.md`, `protocol/app/cards.md`, `docs/guide/sudo.md`, `docs/guide/README.md`, `machine/test/commands.test.js`, `viewer/test/app-command-card.test.js`, `viewer/test/app-command-card.spec.js`, `viewer/test/firefox-specs.js`, `docs/plans/command-card-solid/PLAN.md`.

## Run and outcome

```text
lead posts waiting card -> user confirms Run -> hub saves starting -> machine starts group
                                                   |                      |
                                           uncertain reply          running output -> card
                                                   |                      |
                                          retry or decline          finish -> card -> lead
```

A lead's card starts `waiting`; the user confirms Run in two taps, or can decline or talk. Run persists `starting` before the machine request; an uncertain reply leaves retry, decline and talk available, while definitive refusal becomes failure (`viewer/app/cards.js:331`, `viewer/pages/thread.js:1969`, `viewer/app/threads.js:434`, `viewer/app/threads.js:454`). The machine's hub-authorized start and decline endpoints deduplicate IDs; decline records an unseen ID or returns the existing state. There is no command status or cancel endpoint in this route block (`machine/service.js:2905`, `machine/lib/commands.js:67`, `machine/lib/commands.js:85`).

The serialized mode-600 store reserves a running entry, then spawns a detached shell with stdin closed, merged output, and `WHEELCHAIR_*` environment variables removed. It retains the first and last 32 KiB, sends changed snapshots on its poll, and retries terminal delivery until 2xx or 409; its bounded finished-ID history omits output (`machine/lib/commands.js:38`, `machine/lib/commands.js:76`, `machine/lib/commands.js:106`, `machine/lib/commands.js:131`, `machine/service.js:3074`). Timeout sends SIGTERM, schedules SIGKILL after the grace period, and finalization cleans the group and drains output before recording the result. Loading after machine restart asynchronously cleans tracked running groups and records failure; live output exists in memory, not the persisted running entry (`machine/lib/commands.js:30`, `machine/lib/commands.js:49`, `machine/lib/commands.js:111`, `machine/lib/commands.js:116`, `machine/lib/commands.js:129`).

The hub ranks `waiting`, `starting`, `running`, then the terminal states `ran`, `declined`, `failed`, `expired`. It sanitizes output, ignores equal or older terminal updates, and queues the first terminal message to a lead unless archived; machine outcomes have a separate allowlist (`viewer/app/cards.js:448`, `viewer/app/cards.js:465`, `viewer/app/cards.js:489`, `viewer/app/cards.js:500`). Waiting expiry runs on hub initialization, every minute, and on press, with settings rechecked under the thread lock (`viewer/app/hub.js:118`, `viewer/app/hub.js:128`, `viewer/app/hub.js:319`, `viewer/app/threads.js:436`). Retract only accepts waiting; command presses check archive and assistant restrictions before state and withdrawn checks (`viewer/app/cards.js:212`, `viewer/app/threads.js:443`, `viewer/app/threads.js:490`).

The page renders live output and its cut marker while running, and output for ran or failed; it restores output scroll when replacing a card. It has no running action today (`viewer/pages/thread.js:1019`, `viewer/pages/thread.js:1956`, `viewer/pages/thread.js:1992`, `viewer/pages/thread.css:462`). The protocol and user guide describe these controls and states (`protocol/app/cards-lead.md:322`, `protocol/app/cards.md:251`, `protocol/app/lead.md:1008`, `docs/guide/sudo.md:11`, `docs/guide/README.md:110`).

## Archive

```text
archive request -> hub command guard -> machine command guard -> archive work
```

The hub refuses archive for running or recently starting cards, and uses a per-thread lock for archive, press and outcome. The machine independently serializes its archive guard against command starts and refuses a running entry (`viewer/app/threads.js:265`, `viewer/app/threads.js:275`, `viewer/app/hub.js:315`, `viewer/app/hub.js:318`, `viewer/app/cards.js:509`, `machine/lib/commands.js:96`, `machine/service.js:1764`).

Not checked: root sudo helper internals, all archive callers and worktree cleanup details, process behavior outside the command group, or unrelated card kinds.
