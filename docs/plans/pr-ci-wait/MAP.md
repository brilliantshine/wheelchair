# Map: no-checks PR wait

Checked against `cfb0c1de40a3ca7acaaf9138a3857b3e8b187602` (origin/main), with current worktree references. Detailed flow and covered files: [PR readiness and project configuration](../../maps/pr-ci-readiness.md).

```text
project setting -> hub storage -> lead session -> PR poller -> done gate -> optional merge recheck
                                               -> each changed repo in a multi-repo thread
```

The five-minute delay is in both single and multi branches of the foreground poller, measured from the shared window start, not from the first empty result (`viewer/app/pr-wait.py:54`, `viewer/app/pr-wait.py:93`). The lead protocol requires it and resets the window after a push (`protocol/app/lead.md:759`, `protocol/app/lead.md:767`, `protocol/app/lead.md:786`). The done gate independently reads GitHub but has no delay; auto-merge reads it again and requires a stricter merge state (`viewer/app/hub.js:261`, `viewer/app/pr-gate.js:25`, `viewer/app/auto-merge.js:73`). Observations of an empty rollup are per PR and cannot by themselves establish that a repository has no CI (`viewer/app/pr-wait.py:29`, `viewer/app/pr-gate.js:36`).

Project verification offers an existing settings path: Projects UI -> validated PUT -> normalized hub `settings.json` -> effective value in session role layers (`viewer/pages/projects.js:531`, `viewer/app/routes.js:438`, `viewer/app/settings.js:360`, `viewer/app/sessions.js:403`). Its key is the normalized project path, shared across machines at the same path; multi-repo uses a `multi:<id>` group key, while member definitions store alias and path only (`viewer/pages/projects.js:511`, `viewer/app/multi-repo.js:5`, `viewer/app/multi-repo.js:24`, `viewer/app/threads.js:75`). The current poller receives URLs, commits and a window start, not project settings (`viewer/app/pr-wait.py:4`). Mixed-CI members need per-repo information if their waits differ.

Tests and documentation touchpoints are in the detailed map. Existing overlapping maps changed since their checked commits and were rechecked for this focused map; unrelated historical claims were not revalidated. Not checked: external GitHub CI discovery semantics, full browser behavior, or all other settings and migration paths.
