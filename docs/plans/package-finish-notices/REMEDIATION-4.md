# Package finish notices remediation 4

Failed Full candidate `b4bd7335ac3af17d279fb8b7d7cc5f11cee0d63a`. Independent verification passed, then the repository-wide run found additional affected cases.

| Finding | Fix |
|---------|-----|
| `viewer/test/app-command-card.test.js` archive guards | Preserve stale-start settlement against the current cards after reconciliation reloads the coordinator. The test exercises the prepared archive dispatch boundary. |
| `viewer/test/app-handoff-import.test.js` last merged member catch-up | The fixture supplies a matching Done import boundary so its existing legacy merge marker is attributable. |
| `viewer/test/project-board.test.js` restart lane | Seed the saved member link before checking the linked package retry's Board lane. |
| `viewer/test/app-threads.spec.js` package search | Seed an accepted Done and attributable merge for the displayed Merged member. The failure affected Chromium and Firefox. |

Retry the affected files in the verifier as well as the approved Spec:

```sh
node --test viewer/test/app-command-card.test.js viewer/test/app-handoff-import.test.js viewer/test/project-board.test.js
npm --prefix viewer run test:browser -- app-asides.spec.js app-hidden-tabs.spec.js app-threads.spec.js background-rendering.spec.js --grep 'archiving makes all aside controls|an aside poll pauses|a double tap sends one press|package searches use displayed|Features groups Needs you'
```

Full output on the checked commit:

```text
commit b4bd7335ac3af17d279fb8b7d7cc5f11cee0d63a
suite viewer-browser exit 1 seconds 1387
suite viewer-node exit 1 seconds 382
suite machine exit 0 seconds 310
suite test-support exit 0 seconds 51
suite sensitivity exit 0 seconds 20
suite codex exit 0 seconds 69
suite install exit 0 seconds 208
suite sudo-helper exit 0 seconds 12
```

The comparison commit `816d4642a2308738e718f5247bfe1638819355b8` reproduced the following existing failures with the same errors:

- Node snapshot `list matches the captured response without rereading unchanged files`: returned `board_lane` and `show_in_threads` fields absent from the captured fixture.
- Chromium aside archive: 30-second timeout with `page.unrouteAll: Target page, context or browser has been closed`.
- Chromium hidden aside poll: 30-second click timeout where the Threads group button intercepts pointer events.
- Chromium phone double tap: expected `You picked Not quite`, received `Answered`.
- Chromium and Firefox Features panels, 1280px and 390px: expected eight groups, received nine.
