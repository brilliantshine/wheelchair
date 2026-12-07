# Verification remediation 1 — Viewer sluggishness

Checked commit `f8c715aa2bdb19ac80a1f3efccb82ee0f2f4fa9e` against `43ff7dd6a0daf6193ac13072a083ce24caee880d`.

## Verifier findings

- GAP: Spec 3 browser validation — Three assistant-popup fixtures decode empty 304 responses as JSON and fail in both Chromium and Firefox — `viewer/test/app-assistant-popup.spec.js:92`, `:697`, and `:732` report `SyntaxError: Unexpected end of JSON input`. All six cases pass at the comparison commit.
- GAP: Spec 3 idle chat work — A historical lead with a confirmed empty transcript makes every idle poll assemble, serialize, and hash the full chat before sending 304 — an isolated 1,000-item chat rebuilt on all three unchanged polls. The machine can return an empty transcript normally at `machine/service.js:2825`, but `viewer/app/chat.js:66` records parsed identity only for nonempty data and `viewer/app/chat-cache.js:272` requires it for every lead.
- GAP: Guide Source references — The project-lead queue answer cites `viewer/pages/thread.js:3104`, which updates the jump button. The queued count and waiting text are at lines 3105–3107 — `docs/guide/assistant-and-project-lead.md:103`.

## Remediation tasks

| Task | Ownership | Deliverable | Validation |
|---|---|---|---|
| R1 | Viewer Playwright chat response fixtures | Keep intentional conditional cases intact and let test fixtures that transform a response obtain upstream JSON without a validator | Exact two approved browser specs and all additional changed browser specs |
| R2 | Chat transcript/cache and server tests | Cache confirmed empty transcript identity, retain late writes and fallback, and prove large mixed-history idle requests skip full work | Exact approved Spec 3 Node suite |
| R3 | Guide Source lines after R2 | Cite the queue text and count, then remap any anchors moved by R2 | Source check, diff check and name guard |
