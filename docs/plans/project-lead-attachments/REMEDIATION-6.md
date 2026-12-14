# Remediation 6 · project-lead attachments

Checked commit f449304cab17d71e35fb77cbc04418da2f591075. GPT returned FAIL and Gemini returned PASS. Both verified C1 and the T19/T20 full-run repairs. The tracker for the prior full-run failure remains in REMEDIATION-5.md.

## Verbatim gap

GAP: Delivered attachment transcript — A user file message beginning with literal `[wc:role]` hides the lead’s recorded reply. A message beginning with literal `[wc:context restart]` adds a false “Lead restarted” notice. Both chat endpoints reproduced the problem. The transcript parser interprets the prefix before the hub matches the turn to its structured send receipt. [Parser](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-e2825bec7f77-verifier-11/connectors/hub-common.js:237) · [HTTP probe output](/tmp/wc-1000/5e92d3b240b8/wc-scratch-X3o1pR/literal-control-chat-http.log:2)

## Task brief

### T21

Project-lead-attachments T21, remediation of verification attempt 6. Lead wc-e2825bec7f77-lead. Own the shared connector transcript parser's interaction with trusted structured sent receipts, narrow hub chat/cache glue to carry the match, and focused transcript/HTTP tests. Consult connectors/README.md, viewer/AGENTS.md and repo law. No mockups. Executable bug verified on normal and compact chat, independent of the two previous full-run repairs.

For a proven structured user file message, decide literal interpretation before any shared transcript control-prefix handling can hide a real lead reply or synthesize context. Cover the whole existing family of reserved-looking prefixes at that boundary, not only the two examples. Match on trusted session identity and transcript record evidence already used by durable send reconciliation, or use an equivalently trustworthy existing binding in delivery and parsing. Preserve already stored receipts and inline/spilled, fallback and incremental cache correctness when a receipt first appears or is unavailable. Do not disable actual role, private, follow-through, restart, card or attributed behavior for unrelated turns. Keep established publication/secret boundaries; text or an attachment trailer alone must not override internal privacy. Keep exact raw user body, one structured row with files, real replies and real context notes on full and compact. Consider each connector using shared snapshotTurn and cache identity. Avoid unrelated parser changes.

Exact verifier probe: /tmp/wc-1000/5e92d3b240b8/wc-scratch-X3o1pR/literal-control-chat-http.cjs and .log. Reproduce before. Assert exact literal body/files plus neighboring genuine hidden/control and assistant-reply behavior through both HTTP chat routes, cold and after the warm cache receives a receipt whenever relevant. Add focused test(s) in viewer and router entry if a new file needs it. Run the required Spec hub gate, affected viewer connector/chat/cache tests and git diff --check. List exact validation and choices. Run affected browser checks when projection shape changes. Stop if the same gate fails twice; no full run as worker.
