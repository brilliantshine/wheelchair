# Remediation 3

> GAP: First-registration catch-up — A restart before the first successful comment poll can silently skip a comment created after the saved activation boundary. The isolated fixture created two post-activation comments three minutes apart. The newer comment reached the linked lead, while the earlier comment never received an offer. The first poll positions at the newest comment, and the next poll reads only from two minutes before that position. The persisted watcher boundary filters what reaches the router but does not extend that initial read. `viewer/app/linear/changes.js:118`, `viewer/app/linear/changes.js:186`, `viewer/app/linear/changes.js:196`. [Reproduction](/tmp/wc-1000/a95b36712b6a/wc-scratch-FEdVAD/delayed-first-position.test.js) · [Failure log](/tmp/wc-1000/a95b36712b6a/wc-scratch-FEdVAD/delayed-first-position.log)

## T9 — Catch up new comment watchers before advancing to regular overlap

Own the shared change feed and the real hub authority fixtures. Keep the pre-activation history suppression from T8, make the first successful complete collection cover the saved boundary, and preserve normal delivery for other watchers. Persist the outstanding catch-up across failure and restart. Add a regression with post-activation comments more than one overlap window apart before first position. Run shared changes, comment authority, and hub checks with isolated fixtures. Put the cause in the commit and report.

**Cause.** The router filters historical rows at fanout, but initial positioning may start the first read later than the activation boundary. Rows outside that read are never seen by the router.
