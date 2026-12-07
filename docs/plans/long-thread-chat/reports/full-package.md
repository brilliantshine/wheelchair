# R4-2: package summary polling fixture

## Changed

- `viewer/test/app-packages.spec.js`: the ordinary thread polling test now counts `/threads?view=list` fetches initiated by `/pages/thread.js`. Sidebar list requests remain observable as requests but do not fail the assertion. The test still waits for two chat polls after the initial chat poll.

## Validation

Command:

```text
npm --prefix viewer run test:browser -- test/app-packages.spec.js -g 'ordinary thread polling does not fetch' --output /tmp/wc-373f4059e53f/package-worker-output
```

Output:

```text
exit 0
Running 1 test using 1 worker
✓ [chromium] test/app-packages.spec.js › ordinary thread polling does not fetch package summaries (5.4s)
1 passed (6.3s)
```

Command:

```text
npm --prefix viewer run test:browser -- test/app-packages.spec.js
```

Output:

```text
exit 0
Running 13 tests using 1 worker
13 passed (16.8s)
```

## Choices

none
