# Machine service split: partial map

Checked against `6f25a05755ea52d8dfaad79ad7d024495d552aef` (origin/main). This is an incomplete starting point, not a complete basis for planning the split.

```text
service entry -> constructor -> init and recovery -> listen -> authenticated requests
                                   |                  |
                                   -> periodic work   -> spool retries and archive tick
```

The process entry parses `process.argv`, constructs `MachineService`, then calls `listen`; the module also exports the class and four helpers (`machine/service.js:9370-9374`). `listen` awaits `init` before binding the HTTP server, then starts spool, structured hook, sudo, command and archive timers; its close handlers clear timers and watchers (`machine/service.js:9328-9367`). `init` loads config and durable state, backfills session identities, loads archive and native ownership records, recovers message-start records under session and hook locks, recovers tmux and worktrees, and starts further recovery and periodic work (`machine/service.js:1224-1352`). Ordering inside these steps needs a fuller trace.

The class constructor passes the service itself to several existing components, including native ownership, sudo, confirmed archive, commands, screens and Windows; terminal control instead receives a set of callbacks (`machine/service.js:618-620`, `machine/service.js:690-718`). Instance and prototype compatibility matter: tests construct objects with `Object.create(MachineService.prototype)` (`machine/test/kimi.test.js:75`, `viewer/test/start-problems.test.js:12`), while production compares `this.emitEvent` with the prototype method (`machine/service.js:4058`, `machine/service.js:7092`). `machine/lib/native/lead.js:579` lazily requires the service's `commandAsync` export, a load-order consideration. Installers launch `machine/service.js` by path (`install.sh:381`, `install.sh:471`); guide Source references also contain its line numbers, for example `docs/guide/handoffs.md:53` and `docs/guide/machines.md:45`.

`machine/service.js` has 275 class method declarations by a line-oriented search; this is not yet an exhaustive parsed inventory. The named large methods start at `createWorktree:1817`, `start:2507`, `startIn:2788`, `submitFollowUpdate:4769`, `pollStructuredHooks:4932`, `getSubmissionStatus:5479`, `hook:7034`, `handoffAction:8100` and `handle:8413` in that file. No own-line sizes or seam analysis have been established.

The size law subtracts each directly nested multiline function's full span from the outer function's inclusive span. A named function moved to another changed file may match a removed function of the same name one-to-one; a new file over 1,000 lines receives no move allowance (`docs/plans/lint-and-size-limits/PLAN.md:78-123`, `CONTRIBUTING.md:79-85`). The test map explicitly adds suites for the service, including message-start and comparison (`test-support/test-map.json:93-97`, `test-support/test-map.json:128-131`); machine paths also have a picker fallback (`test-support/pick-tests.js:178`).

Existing maps are historical and must not be treated as fully current: service changes since the recorded lifecycle, spool, submit, archive and handoff snapshots range from hundreds to thousands of changed lines. The message-delivery snapshot uses a short commit ID and was not compared in this pass. Open PR [#437](https://github.com/brilliantshine/wheelchair/pull/437) also modifies `machine/service.js`; the open PR list returned by GitHub contained that PR only at this check.

## Not checked

The requested exhaustive responsibility and field inventories, inter-group call graph and cycles, complete outside-consumer/stub inventory, large-function own-line counts and route order, complete startup/shutdown ordering, extraction-pattern survey, group-specific test coverage and cache/lint/update behavior, 60-day churn by group, and full revalidation of the six named maps remain unfinished. The partial evidence above must not be used to claim those areas are complete.
