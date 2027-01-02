# Remediation 2

Verification on `03434d6a013bd1b09aa32323036f6e82f54b2651` confirmed the eight earlier repairs. One new gap remains.

> GAP: First-registration baseline — The first workspace watcher offered a day-old comment to the linked lead. The shared feed saved the latest timestamp, then replayed the baseline comment in its overlap window. The new router accepted that replay as fresh. The isolated probe confirmed that both the historical comment and a newly added control comment received offers. `viewer/app/linear/changes.js:164`, `viewer/app/linear/changes.js:174`, `viewer/app/linear-comments/index.js:154`. [Probe log](/tmp/wc-1000/79d63352dae8/wc-scratch-bzK2Go/first-registration.log)

## T8 — Baseline new comment watchers

Scope is shared change fanout, the comment watcher registration, and the real fake-Linear hub fixtures. The change feed overlaps reads by design. The new watcher needs a durable registration boundary that excludes pre-registration comment revisions from its delivery, including after an account reset. Existing consumers keep their shared cursor and overlap behavior. Preserve eligible pending work on restart and prove the next fresh comment still routes. Write the cause note before editing and include it in the commit and report. Run the real first-registration reproduction, shared changes tests, and the full set of comment authority and hub tests. Use only the saved probe and isolated fixtures.

**Cause.** The shared feed stores a cursor for its first positioned record but overlaps it, and watchers have no per-consumer timestamp boundary. The comment router treats replay of an unknown baseline revision as new.
