# Map: reliable thread status

Checked against `1954d23b63506510e9392cb692b10ad3dae3c185` (origin/main). Current status paths and test entry points are in [thread status flow](../../maps/thread-status-flow.md); older area maps cover adjacent behavior at their stated commits.

```text
PLAN / progress / done -> separate status projections -> Threads, Projects, Agents, roadmap
PR states -> merge poll -> merged card and package dependencies
```

The projections disagree at important transitions: a planned thread's clean verification remains Verifying until PLAN says done, whereas a small fix can show Verified; Agents defaults every no-plan thread to Idea (`viewer/app/views.js:13-20`; `viewer/app/routes.js:870-878`; `viewer/app/agents.js:139-142`). PLAN becomes done before the done card and PR readiness, and after-done fixes can change work while the prior done remains (`protocol/app/lead.md:569-579,591-593`). List and package done detection includes retracted done cards, unlike `currentDone` (`viewer/app/routes.js:869-878`; `viewer/app/packages.js:85-91`; `viewer/app/cards.js:116-118,212-229`).

Merged is another signal, not a PLAN stage: the poll emits a merged card only after all current multi-repo PRs merge; archived non-package threads are excluded. Package states use merge notices and remote merge records, and their dependency and completion rules differ (`viewer/app/threads.js:679-719,726-745`; `viewer/app/packages.js:24-33,45-53`). Remote plan status refresh is asynchronous and can retain cached status after failure (`viewer/app/remote-plan.js:25-46`). Threads, Projects, Agents and package roadmap each assemble or display stages separately (`viewer/pages/threads.js:68-71,117`; `viewer/pages/projects.js:294-330`; `viewer/pages/agents.js:159`; `viewer/pages/thread.js:2093`).

Not checked: all edge-case tests, machine-side plan-file implementation, scheduler intervals, and external GitHub behavior.
