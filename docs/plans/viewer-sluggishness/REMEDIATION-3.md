# Verification remediation 3 — Viewer sluggishness

Checked commit `5aa39fb49421d2fc708dfaa0b34ebfc15672c83a` against `43ff7dd6a0daf6193ac13072a083ce24caee880d`.

## Verifier findings

- GAP: Spec 3 optimistic Send now — When the transcript shows a successfully sent message before the POST reply arrives, the next matching 304 inserts a duplicate **sent** bubble. Chromium and Firefox each showed two bubbles after two successive 304s. The same isolated HTTP fixture showed one bubble in both browsers on the comparison commit. — `viewer/pages/thread.js:1825–1836`, [candidate log](/tmp/wc-1000/8abfef93e239/wc-scratch-9jpogV/send-order-http.log), [comparison log](/tmp/wc-1000/8abfef93e239/wc-scratch-9jpogV/send-order-http-main.log)
- GAP: Guide Source references — The uploaded-draft recovery citation in `docs/guide/threads.md:48` was remapped to the closing brace of the image-preview branch. Draft attachment persistence and reload are implemented at `viewer/pages/thread.js:3335–3346` and `viewer/pages/thread.js:3422–3434`. — [Guide citation](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-115b92458eb3-verifier-3/docs/guide/threads.md:48)

## Remediation tasks

| Task | Ownership | Deliverable | Validation |
|---|---|---|---|
| R7 | Thread browser and focused cases | Avoid creating an optimistic duplicate when the transcript arrives before a successful Send now reply | Approved browser pair, existing Send now tests and real-HTTP 304 race |
| R8 | Guide Source lines after R7 | Point to uploaded-draft persistence and reload, then verify shifted anchors | Source review, diff check and name guard |
