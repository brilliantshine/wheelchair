---
slug: faster-local-tests
status: confirmed   # draft | confirmed
mode: thorough   # thorough | two-part | proof-of-concept
created: 2026-11-28
---

# Faster local test runs across multiple threads

## What we're building

Make local test runs stay fast and predictable even when several wheelchair threads are active at the same time. We will stop a single test run from saturating the machine, coordinate full test runs so concurrent threads do not thrash each other, and cut browser test time by reusing one test server per browser spec file instead of restarting it for every test.

## Why — the problem

A single thread verifying now uses roughly 90% of the machine's CPU. When two or more threads verify at the same time, tests slow to a crawl—where three or four threads used to run comfortably side by side. At the same time, browser tests are the slowest part of every full run and keep getting slower as new specs are added because most browser specs start a fresh server for every individual test.

## What good looks like

- One thread running a full test pass leaves noticeable CPU headroom for other threads instead of pegging the machine.
- Running two to four active threads at the same time finishes smoothly without the severe slowdown or load-induced test failures seen today.
- Browser tests run measurably faster than today, and adding new tests to an existing browser spec file adds very little startup time.
- Reusing a test server within a browser spec file does not leak state between tests or introduce flakiness.
- Everything a full test run catches today is still caught.

## Not doing

- Moving test runs to GitHub Actions or another remote CI service.
- Dropping test coverage or removing assertions to make suites faster.
- Rewriting non-browser test suites from scratch.

## Constraints

- Runs locally on Collin's 16-core machine, often with 2–4 wheelchair threads active at the same time.
- Full verification threads must still complete a full run before pushing.
- Must clean up locks and test servers cleanly even if a run is stopped or killed mid-flight.
