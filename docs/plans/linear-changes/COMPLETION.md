---
slug: linear-changes
date: 2026-12-30
implemented-by: standard workers (gpt-6.1-terra; effort high for T2 and T4); sub-lead claude
verified-by:
  - round: 1
    lane: gemini-4-neon
    checks: gpt-6.1-terra
---

# Completion Report — Notice changes made in Linear

Service paths are under `viewer/app/linear/`, test paths under `viewer/test/`. `changes.test` means `linear-changes.test.js`. Built and checked at `9c51dd1ce`.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| 1. `watch`: validation, resolves in memory, second call replaces the handler | this run | `index.js:95` | `changes.test:32`, `:435` |
| 1. `unwatch`: memory first, then every file; a failed save rejects and can be repeated | this run | `index.js:103`; `changes.js:83` | `changes.test:529` |
| 1. Registrations: one shared map | this run | `index.js:16`, `:101` | `changes.test:170` |
| 1. Event fields and stable key | this run | `changes.js:136` | `changes.test:67` |
| 1. `current()`, false for good once false | this run | `changes.js:104`; `left` ids `:71-83` | `changes.test:503`, `:599`, `:647`; true across a handler change `:435` |
| 1. `reset` first; at least once; every issue and comment; archived, trashed, `agent_written`; no orphan comments | this run | `changes.js:122`, `:190` | `changes.test:100`, `:132`, `:227` |
| 2. File, serialized queue, atomic save, memory after the save | this run | `changes.js:34-57` | `changes.test:190`, `:227`, `:486` |
| 2. Unreadable or wrong shape counts as absent, nothing else affected | this run | `changes.js:18`, `:33` | `changes.test:245` (broken), `:330`, `:389` |
| 2. A change nobody waits for leaves the file | this run | `changes.js:42-43` | `changes.test:170` |
| 3. Here: uses the workspace and not disconnected; settings loaded once per tick; a failed load does nothing | this run | `changes.js:84`, `:220` | `changes.test:546` |
| 3. Join in one save; a saved watcher resumes and collects before `watch` | this run | `changes.js:94` | `changes.test:32`, `:208` |
| 3. Leave on move and forget; a failed drop repairs itself within a tick | this run | `projects.js:70`, `:99`; `changes.js:82`, `:88`; `index.js:45` | `changes.test:295`, `:306`, `:317`, `:517` |
| 3. Sign-out clears the file and discards a check in flight | this run | `signin.js:127`; `changes.js:63` | `changes.test:582`, `:503` |
| 3. Sign-in with no previous person, and owner cleanup, clear it first | this run | `attempts.js:132`; `signin.js:42` | `changes.test:361` |
| 3. Last watcher leaving clears positions and stops checks | this run | `changes.js:76-78` | `changes.test:317` |
| 3. An ended sign-in keeps the file; the same person catches up without a `reset` | this run | `workspace.js:59`; `changes.js:86` | `changes.test:569` |
| 4. Tick is last, not awaited, never overlaps | this run | `workspace.js:62`; `changes.js:216` | `changes.test:688` |
| 4. Due after 60 s, only with a watcher, a working sign-in and readable projects | this run | `changes.js:217`, `:225-227` | `changes.test:45`, `:53` |
| 4. Ordinary signed-in requests: one renewal, shared pause | this run | `changes.js:148`; `client.js` unchanged | `changes.test:663`, `:675` |
| 4. First position before any `reset` | this run | `changes.js:158`, `:116` | `changes.test:100`, `:145` |
| 4. Overlap, seen keys, position never earlier, a save per kind | this run | `changes.js:168-207` | `changes.test:115`, `:190` |
| 4. A newer change replaces a waiting one, not one being handled | this run | `changes.js:195-204` | `changes.test:156`, `:472` |
| 4. No replay limit; an interrupted read begins again | this run | `changes.js:148`, `:211` | `changes.test:619`, `:630` |
| 5. One call per watcher, watchers independent, checked again before each call | this run | `changes.js:115-138` | `changes.test:421`, `:170` |
| 5. Finished keys kept in memory, shared saves | this run | `changes.js:58`, `:111` | `changes.test:486`, `:630` |
| 5. Retry 10 s to 5 min; a failed `reset` holds its watcher; an older failed change yields | this run | `changes.js:139-144` | `changes.test:448`, `:472` |
| 5. A handler left over does not hold up or confirm for the new watcher | this run | `changes.js:138-139` | `changes.test:599` |
| 6. Two reads and `trashed`; not on project handles | this run | `reads.js:11-12`, `:80`, `:87-94` | `linear-client.test.js:474-523` |
| 7. Close stops, waits for the check and queue, not handlers; nothing written after | this run | `workspace.js:64`; `changes.js:232`, `:36`, `:45` | `changes.test:347`, `:647`; `linear-hub.test.js:377` |
| 8. Owners and lock order | this run | `changes.js` calls no projects or writes queue | read by the sub-lead |
| 9. Not included | this run | none was added | read by the sub-lead |
| 10. `API.md`, `viewer/AGENTS.md`, `docs/maps/linear-runtime.md` | this run | `viewer/app/API.md:431-447`, `:463`; `viewer/AGENTS.md:168`, `:249`; the map | scout check of every citation |
| 11. Fake operations, tests and test map | this run | `helpers/linear.js`; `test-support/test-map.json:2`, `:6-7` | `linear-fake.test.js:48`, `:64`; `pick-tests.test.js` |

## Deviations from plan

- When the last watcher leaves, or a sign-out clears the file, the next check is due at once rather than after the rest of the minute. A new watcher starts sooner; nothing else changes.
- While a sign-in is not working, a disconnected project is not counted as having left. The first tick after reconnecting decides. Section 3 says such a project "simply carries on".

## Routers

`viewer/AGENTS.md`: the Linear transport row names `app/linear/changes.js` and the Linear test row names `test/linear-changes.test.js`. No ownership moved.

## Validation evidence

`Check Once Built` is empty, so no row needs evidence. Run by the sub-lead on `9c51dd1ce`:

```text
linear-changes.test.js                                             # tests 47  # pass 47  # fail 0
linear-client, linear-fake, linear-hub                             # tests 63  # pass 63  # fail 0
linear-isolation, -signin, -workspaces, -writes, -privacy, -upgrade  # tests 187 # pass 187 # fail 0
multi-repo-projects.test.js                                        # tests 46  # pass 46  # fail 0
test:browser project-linear.spec.js linear-settings.spec.js        50 passed
node test-support/code-checks.js                                   code checks: passed (pyflakes not installed)
```

The Linear and multi-repo suites also passed three times in a row on T4's commit `043e1d949` (343 of 343 each). Reports in `reports/` list the deliberate break that made each new test fail.

### Full run and later checks

Full run on the verified commit (the second on that commit; the runner's default cache reused every result that had already passed, so it re-ran only the few files without one):

```text
commit 661759430e8f0f164201499b17a464c548331a0a
suite viewer-browser exit 0 seconds 0
suite viewer-node exit 0 seconds 47
suite machine exit 0 seconds 8
suite test-support exit 0 seconds 64
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 1
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 29
```

The first full run on the same commit, with the machine at a load of about 27 on 16 cores, failed in four test files:

```text
commit 661759430e8f0f164201499b17a464c548331a0a
suite viewer-browser exit 0 seconds 926
suite viewer-node exit 1 seconds 517
suite machine exit 1 seconds 58
suite test-support exit 0 seconds 121
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 1
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 1
suite code-checks exit 0 seconds 57
```

- `linear-privacy.test.js`, "Timed out waiting for second renewal request". Also on main: copies run in parallel at `aa5dbfc4f` fail with the same test and error (3 of 24, 10 of 40, 12 of 40), as do copies of this build (4 and 7 of 24, 14 and 12 of 40). Alone it passes on both. From reading the test: it asks for a second check without waiting for the first to end, and the service ignores a check while one is running.
- `app-hub-planning-typing.test.js` and `app-follow-through-http.test.js`: one failing test each, whose name the shortened log did not keep. Both files passed alone on this commit (57 of 57, 53 of 53) and in the second run.
- `machine/test/switch-http.test.js`: one test cancelled, none failed. It passed in the second run. This build changes nothing under `machine/`.

The last three were not reproduced on main; they are covered by passing in the second full run.

Focused checks on later commits: None. Later commits change only `docs/plans/`.

## Known gaps / residual risks

- `linear-privacy.test.js` can time out on a busy machine, on main as well. Not fixed here.
- The plan's Accepted Risks.
- Linear's real ordering and timing were read from its published schema, never tried: no agent called the real Linear.
- A saved file grows with undelivered changes and is rewritten whole on each save (two a minute per watched workspace). Accepted by the plan: no replay limit.

## Remediation rounds

None.
