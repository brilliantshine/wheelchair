# Viewer polling index map

```text
startup sweep and committed writes -> compact state candidates
browser polls -> reconcile directory and file identity -> route projections
                                           -> status, package, board and visibility joins
```

The current full-record scan and cache, route dependencies, write/delete/startup seams, external-file and race guarantees, adjacent indexes, and realistic read-count test seams are mapped in [viewer polling and thread persistence](../../maps/viewer-polling-index.md). Checked against worktree `2a2285e4856f9ce3f92e5f15143935e876ac2e9e`.

The key constraint is that `?view=list` spreads remaining public thread fields, while agents and status derive answers from ordered cards and sessions; a projection needs an explicit compatible contract and cannot replace mutable records in write paths (`viewer/app/routes.js:995`, `viewer/app/agents.js:75`, `viewer/app/status.js:6`). External changes have no hub write event and require membership and identity reconciliation (`viewer/app/state.js:465`, `viewer/app/state.js:548`).

Not checked: every field of every non-poll scan consumer, all browser rendering fields, and production data distribution; see the area map for the complete limitations.
