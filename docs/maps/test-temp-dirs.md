# Map: test temporary directories

Checked against: `5d097be234b7ed2f93ef31c4885a56813f217434` (origin/main)
Files covered: `test-support/run-dir.js`, `test-support/test/run-dir.test.js`, `viewer/test/helpers/server.js`.

## Flow

An allocation sweeps old runs, creates an owner-recorded per-process directory and registers exit cleanup; tracked server children are recorded for cleanup (`test-support/run-dir.js:73-107,121-144`; `viewer/test/helpers/server.js:70-95`).

```text
allocation -> sweep stale owners -> run directory -> child registry -> exit cleanup
```

A sweep only kills a recorded surviving child when its process start identity matches; ambiguous identity prevents cleanup (`test-support/run-dir.js:85-99`). Server startup allocates separate cache and state roots, uses an explicit port, and retries recognized port collisions (`viewer/test/helpers/server.js:70-101`). The cleanup mechanism is not a full-run admission lock (`test-support/run-dir.js:126-144`).

Not checked: every test's child ownership, live leaked processes, or cleanup on every platform.
