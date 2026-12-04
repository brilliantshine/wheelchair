# Map: test temporary directories

Checked against: `e556cd1e6a54a5677f4a64b2bfb1658e5627e387` (origin/main)
Files covered: `test-support/run-dir.js`, `test-support/test/run-dir.test.js`, `viewer/test/helpers/server.js`.

## Flow

An allocation sweeps old runs, creates an owner-recorded per-process directory and registers exit cleanup; tracked server children are recorded for cleanup (`test-support/run-dir.js:73-107,121-165`; `viewer/test/helpers/server.js:70-103`).

```text
allocation -> sweep stale owners -> run directory -> child registry -> exit cleanup
```

A sweep only kills a recorded surviving child when its process start identity matches; ambiguous identity prevents cleanup (`test-support/run-dir.js:85-99`). Server startup allocates separate cache and state roots, uses an explicit port, and retries recognized port collisions; stop terminates the child (`viewer/test/helpers/server.js:70-103,119-124`). The cleanup mechanism is not a full-run admission lock (`test-support/run-dir.js:126-144`).

Not checked: every test's child ownership, live leaked processes, or cleanup on every platform.
