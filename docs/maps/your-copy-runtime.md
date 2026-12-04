# Map: Your copy runtime

Checked against: `31803e85bf7ab77e948f954669fd979b4bfd9d1a` (worktree HEAD); compared with `dfe58d6e24d4f31d145b0ee109cfe22b7337ffa1` (origin/main). Covered files differ, so line references below are to worktree HEAD.
Files covered: `machine/lib/try.js`, `machine/service.js`, `machine/test/try.test.js`, `viewer/app/routes.js`, `viewer/app/machine-client.js`, `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/test/app-try.test.js`, `viewer/test/app-try.spec.js`.

```text
Files panel -> hub thread route -> authenticated machine /v1/try -> folder lock and checks
  -> accepted -> durable pending and Git switch -> judge HEAD and files -> durable last/status
  -> poll status -> panel actions, files and saved commits
```

The page loads status, sends an action and polls every three seconds while busy (`viewer/pages/thread.js:792-826`). The hub uses the stored thread's machine, project and id, adds the active thread title, rejects multi-repo threads and prevents switching the hub's own checkout (`viewer/app/routes.js:946-987`). Its machine client sends the machine secret and races Try calls against five seconds (`viewer/app/machine-client.js:73-99`). The machine route requires hub authorization and rejects multi-repo inputs (`machine/service.js:2872-2877`).

`TryService` keys locks and records by real folder; the `tries/<sha256>.json` record has `identity`, random `version`, `active`, `pending`, `last`, and `kept`, and a separate NUL-delimited `.protected` list of ignored paths. Writes use a mode-600 temporary file and rename (`machine/lib/try.js:27-45,115-125`). Locks are in memory; `pending` is written before a switch and status interprets it as interrupted when no lock is held (`machine/lib/try.js:27-31,250-255,341-345,372-398`). Git runs detached in a process group with a deadline and waits for the group to disappear, but the pending record does not store a process group (`machine/lib/try.js:57-78,250-253,341-342`).

Try checks the clean scan and gitlinks, captures ignored paths and a return point/ref on first use, pins commits made while trying, switches detached, rescans and judges the result (`machine/lib/try.js:223-279`). Back scans and refuses changed files, pins trial commits, switches to the earlier branch or detached commit, and clears the return pin and protected list on success (`machine/lib/try.js:319-370`). Dismiss reconciles selected pending HEAD cases or retains a return pin; it does not run an automatic recovery switch (`machine/lib/try.js:281-317`). Status prioritizes mismatch, busy, interrupted, stale, moved, then trying-this/other; it returns file counts, refusal, lock, last and kept entries (`machine/lib/try.js:372-398`).

The panel is mounted in the Files area, hides when nothing is new, and provides Try, Get newest, Back, Dismiss, Done and saved-commit deletion according to status (`viewer/pages/thread.js:668-676,678-695,703-781`). It rereads on initial render, new cards, visibility and while busy (`viewer/pages/thread.js:804-811,2344-2350`); phone and panel styling is in `viewer/pages/thread.css:344,510-526`. Machine fixtures cover switch, restart, identity, dirty files and Git failure cases (`machine/test/try.test.js:80-103,224-239,257-310,388-404,494-565`); hub and browser coverage is in `viewer/test/app-try.test.js:16` and `viewer/test/app-try.spec.js:53-276`.

## What I did not look at

Live user folders, actual service restart or process behavior, every Git platform and configuration, and unrelated thread or machine flows. No tests were run for this documentation-only map.
