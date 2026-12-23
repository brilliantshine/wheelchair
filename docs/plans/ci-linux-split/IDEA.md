---
slug: ci-linux-split
status: draft   # draft | confirmed
mode: thorough   # thorough | two-part | proof-of-concept (pending Collin's answer)
created: 2026-12-23
---

# Fast Linux checks alongside the Mac CI job

## What we're building

Pull-request CI that runs the portable test suites on a Linux machine, so they report
within minutes even when GitHub has no Mac free. The Mac job stays for the checks that
only mean something on a real Mac. When Apple Silicon Macs are scarce, CI can fall back to
a supported Intel Mac without losing Apple Silicon coverage.

## Why — the problem

All CI runs in one Mac job. When GitHub is short of Apple Silicon Macs, the job waits in
the queue or is cancelled before any step runs. PR #415 hit this repeatedly, so a pull
request can sit for a long time with no test signal at all.

## What good looks like

- On a new pull request, a Linux check reports its result within minutes, even while the
  Mac job is still queued.
- The Mac install and service checks still run on a real Mac.
- A shortage of Apple Silicon runners no longer leaves a PR with no Mac result at all, and
  Apple Silicon is still tested.
- Wheelchair's "ready to merge" decision and auto-merge still behave correctly with more
  than one check.

## Not doing

- Self-hosted runners or paid larger runners.
- Changing which test suites exist or what they check.

## Constraints

- GitHub-hosted runners only.
- The portable suites deliberately run under macOS's bash 3.2 and BSD tools today; that
  portability coverage must not be lost.
