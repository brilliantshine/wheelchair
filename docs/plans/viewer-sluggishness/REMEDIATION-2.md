# Verification remediation 2 — Viewer sluggishness

Checked commit `e88be065cad8634b60da06e3ce519ee013204ffa` against `43ff7dd6a0daf6193ac13072a083ce24caee880d`.

## Verifier findings

- GAP: Spec 3 transcript freshness — A failed machine transcript check returns an unproved cached 304. An isolated probe reproduced it with both confirmed-empty and populated transcripts. The failure path reuses the previous parsed object, which the cache accepts as fresh evidence. — `viewer/app/chat.js:124-138`, `viewer/app/chat-cache.js:337-350`
- GAP: Spec 3 local action refresh — After a failed **Send now** request, an unchanged 304 leaves the button disabled and labeled **Sending…**. The same isolated Chromium fixture restores the enabled button on comparison commit `43ff7dd6a0daf6193ac13072a083ce24caee880d`. — `viewer/pages/thread.js:1764`, `viewer/pages/thread.js:3201-3214`

## Remediation tasks

| Task | Ownership | Deliverable | Validation |
|---|---|---|---|
| R4 | Viewer chat transcript and response proof | Require a proved transcript revalidation before a conditional cache match | Spec 3 Node suite and healthy/failure/recovery probes |
| R5 | Thread browser Send now controls | Restore settled actions on unchanged refresh while preserving optimistic UI | Exact approved browser pair and focused Send now cases |
| R6 | Guide Source lines after R4 and R5 | Remap shifted final source anchors | Source check, diff check and name guard |
