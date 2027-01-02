# Remediation 4

> GAP: Shared comment catch-up — A failure confined to the widened catch-up query blocks ordinary watchers even when their regular overlap query succeeds. The probe returned `later` from the regular query, but the registered watcher received `[]`. The same probe passed at `23f3ff6d740d076e3d64c6b7cb902ae5f0de4a65`.

> GAP: Workspace sign-out regression test — `tick delivers results and resumes unreadable sign-out, rechecking its fence` throws `Cannot read properties of undefined (reading 'clear')`. The fixture constructs a `Workspace` without the notification reader that `tick()` now requires. The file passed 20/20 at the comparison commit and failed 19/20 here.

> GAP: Board disable regression test — `tick unwatches on off and refreshes after an hour` expects one `unwatch` call and observes two. The fixture counts all watcher names, including the new comment watcher. The file passed 32/32 at the comparison commit and failed 31/32 here.

The two fixture findings were independently reproduced. All earlier gaps and Check Once Built rows passed.

- **T10.** Restrict a wider query failure to the watchers that require catch-up and prove the successful ordinary overlap still fans out today. Catch-up must remain pending and later deliver both early and previously seen ordinary-window changes to the new watcher without duplicate delivery elsewhere. **Cause:** The wider read was the only query, and a global seen key could suppress later catch-up delivery.
- **T11.** Update the partial workspace fixture at its owner and verify that the sign-out tick clears notification state while retaining its existing sign-out fence. **Cause:** The fixture bypasses the workspace constructor that creates the notification reader.
- **T12.** Update the board-disable fixture to verify both distinct watchers are removed. **Cause:** The previous fixture counted all removals as if the board were the only consumer.

Run the exact picker failures, delayed-first-position, first-registration, and shared-overlap-outage reproductions, plus the Spec checks. Use isolated fixtures only. Prior scheduling returned a January 4 launch for the original worker provider. The sub-lead is applying these repairs in the integrated checkout.
