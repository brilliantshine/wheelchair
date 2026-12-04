# Your copy hardening: map

Checked against worktree HEAD `31803e85bf7ab77e948f954669fd979b4bfd9d1a`; compared with origin/main `dfe58d6e24d4f31d145b0ee109cfe22b7337ffa1`, which differs in some covered files. Line references are to worktree HEAD. The end-to-end runtime and record shapes are in [Your copy runtime](../../maps/your-copy-runtime.md). The older [local checkout map](../../maps/local-checkout-handoff.md) predates this panel and its covered files changed; use it only as historical context.

```text
phone confirmation -> hub -> machine checks -> accepted and folder lock
  -> pending record -> Git switch -> inspect HEAD and files -> last + active record
  -> status polling -> result, Done, Switch back or saved commits
```

## Recovery and backup

- **D1:** Back refuses any unprotected changes after scanning, without clearing them (`machine/lib/try.js:319-330`). The protected list is captured on first Try as Git's NUL-delimited ignored paths, then compared against decoded status paths (`machine/lib/try.js:80-99,234-239`). The prior reviewed backup design is in `docs/plans/local-checkout-handoff/PLAN.md` at `45b21ec`; it is not the current implementation.
- **D2–D3:** First Try and Back journal `pending` before running Git; a failed or unjudged switch leaves it for Status and Done (`machine/lib/try.js:250-279,281-317,341-370`). `runGit` owns a detached process group only in the running service, with no persisted pgid or start time (`machine/lib/try.js:57-78`). After restart the fresh in-memory lock is absent and pending reads as interrupted (`machine/service.js:309`; `machine/lib/try.js:27-31,372-398`). There is no `recover` action in validation (`machine/lib/try.js:159-169`); the earlier outcome/reconciliation design is in the prior plan at `ab0e5c7`.

## Deferred findings against current code

The original detailed reproductions and design notes are in `docs/plans/local-checkout-handoff/PLAN.md` under `## Deferred`. These are source comparisons, not fresh reproductions.

| Finding | Current evidence |
|---|---|
| D4 | Forget deletes a non-old-identity ref before folder identity validation (`machine/lib/try.js:175-185`). |
| D5 | Back resolves the branch tip before scanning gitlinks, then switches by branch name (`machine/lib/try.js:204-211,324-345`). |
| D6 | Acceptance waits for full Status, including a later ancestry lookup; the hub races the machine at five seconds (`machine/lib/try.js:193-219,372-382`; `viewer/app/machine-client.js:89-99`). |
| D7 | Same-HEAD Try still journals pending and performs the post-switch scan and judgment (`machine/lib/try.js:250-258`). |
| D8 | Real folder is compared with unresolved `stateDir/worktrees` (`machine/lib/try.js:32,130-135`). |
| D9 | Back confirmation reads the current rendered status version, not a version captured when opening (`viewer/pages/thread.js:741,746-756`). |
| D10 | Loads increment `copy.seq`; writes do not, so an older load can still win (`viewer/pages/thread.js:792-826`). |
| D11 | **Already capped in PR #130:** `wayPaths` limits parsed paths to 50 and adds a remaining count (`machine/lib/try.js:8-20`); the same code is present at merge `dbdc97c54`. Parsing limitations remain D18. |
| D12 | Mismatch line and `refused` are both rendered (`machine/lib/try.js:145-149,383-385`; `viewer/pages/thread.js:630-647`). |
| D13 | POST forwards `status`, then dereferences `answer.status` in title enrichment although machine status itself has no `status` field (`viewer/app/routes.js:961-965,983-987`; `machine/lib/try.js:163,171,394-398`). |
| D14 | Judge matches removal warnings anywhere in stderr, including hook output (`machine/lib/try.js:106-110`). |
| D15 | Status and protected NUL lists decode as UTF-8 before exact comparison (`machine/lib/try.js:80-99`). |
| D16 | A signal exit can yield null code; target/clean nonzero other than `killed` becomes warning (`machine/lib/try.js:60-77,106-113`). |
| D17 | Dismiss leaves `last` untouched and the page displays its reason regardless of current state (`machine/lib/try.js:281-317`; `viewer/pages/thread.js:648-657`). |
| D18 | Obstruction parser splits stderr on newline and trims listed paths (`machine/lib/try.js:8-20`). |
| D19 | Protected entries compare exact decoded paths from Git's ignored list to untracked status entries (`machine/lib/try.js:80-99,234-238`); the original nested-repository reproduction needs explicit coverage. |
| D20 | A failed quiet reread overwrites an existing write error (`viewer/pages/thread.js:792-801,813-826`). Successful quiet rereads now preserve write errors (`viewer/pages/thread.js:799`), but failure still overwrites them. |
| D21 | An unreadable POST JSON body becomes `{}`, and neither accepted nor refused branch triggers reread (`viewer/pages/thread.js:813-826`). |
| D22 | `head()` treats every failed `symbolic-ref` as detached, including metadata timeout (`machine/lib/try.js:46-55,101-104`). |
| D23 | Try button checks archived, but an already-open confirmation and hub route do not recheck it (`viewer/pages/thread.js:738-756`; `viewer/app/routes.js:946-987`). |
| D24 | In-progress markers omit `sequencer` (`machine/lib/try.js:138-144`). |

Since PR #130 merge `dbdc97c54`, `try.js` added multi-repo rejection and `nothing_new`; the route also rejects multi-repo, and the panel moved into Files and gained new-card/visibility refresh and result retention (`machine/lib/try.js:162,380-395`; `viewer/app/routes.js:946-948`; `viewer/pages/thread.js:668-695,792-805,2344-2350`). The machine client's generic response handling now catches aborted responses (`viewer/app/machine-client.js:31-45`), while the five-second Try race remains (`viewer/app/machine-client.js:89-99`). These changes do not remove the remaining mechanisms above.

## Tests and boundaries

Targeted commands: `bash machine/test/run.sh machine/test/try.test.js`, `node --test viewer/test/app-try.test.js`, and `npm --prefix viewer run test:browser -- test/app-try.spec.js`. Existing machine tests exercise actual isolated repositories, pinning, interrupted reload and group deadline (`machine/test/try.test.js:80-103,224-239,257-310,494-565`); hub forwarding tests and browser panel tests are at `viewer/test/app-try.test.js:16` and `viewer/test/app-try.spec.js:53-276`. The repository-wide commands are in the root `AGENTS.md` Verification section.

Not checked: live checkout contents, real service restart timing, platform-specific Git behavior, all tests outside these surfaces, or fresh reproductions of D1–D24. No tests were run for this documentation-only map.
