# Remediation 3 · project-lead attachments

Checked commit 973b8103612da9fd9fa96365b767fac3e22b2d2d. GPT returned FAIL, Gemini returned PASS, and both passed C1 and the symlinked upload recheck.

## Verbatim gap

GAP: Exact queued body and durable take-back — When Collin sends an attachment with a message beginning with the literal text `[wc:project-lead]`, both composers strip the prefix, label the message “From your project lead,” and hide **Take back**. The real hub returned `409 this message cannot be taken back` for the still-unsent message ID. [Chromium and HTTP reproduction](/tmp/wc-1000/45d296cf08c9/wc-scratch-5zQx3i/literal-queued-browser-retry.log:3) · [Hub take-back predicate](viewer/app/sessions.js#L2773) · [Full chat](viewer/pages/thread.js#L2927) · [Popup](viewer/pages/assistant-popup.js#L643)

## Task brief

### T17

Project-lead-attachments T17, remediation of verification attempt 3. Lead wc-e2825bec7f77-lead. Own the structured project-lead queued message interpretation in viewer/app/sessions.js, viewer/pages/thread.js, viewer/pages/assistant-popup.js and narrow related hub and browser regressions. Check the shared projection and delivery paths for the same mistake. Update directly shifted guide citations where necessary. No mockups.

Fix exact queued body and durable take-back for user project-lead drafts with files. A real user sends an attachment with text beginning with literal [wc:project-lead]. Both views strip the text, wrongly attribute it and hide Take back. The real hub rejects by-ID recovery even while it is still queued. Use trusted project-lead conversation or structured queue metadata and explicit attribution, never the body prefix, to identify an eligible user entry. Preserve the literal body across queued and sent views and recovery, with exact attachments restored once. Keep the existing attributed handoff restrictions, the ordinary and personal-assistant legacy interpretation where the trusted structured fields are absent, terminal transfer and submission fences, and hub-side rejection of non-user or attributed entries. Do not let a text prefix confer queue privileges. Consider both literal [wc:project-lead] and [wc:assistant] within the approved project-lead data path. Check locally pending or sent variants wherever the same legacy prefix decoder still touches exact structured body.

Reproduce the before behavior against the real hub or server fixture and both composers. Prove exact text and attachment visibility, absence of false attribution, a visible Take back action, and exact durable recovery and re-send or ACK using the actual message ID. Keep true attributed receiving-thread rows covered, and C1. The verifier reproduction is under /tmp/wc-1000/45d296cf08c9/wc-scratch-5zQx3i if still available. Run npm --prefix viewer test -- test/project-lead.test.js test/project-lead-known-paths.test.js test/app-uploads-archive.test.js test/protocol-rules.test.js and npm --prefix viewer run test:browser -- test/app-project-lead.spec.js test/app-diagrams-uploads.spec.js test/app-take-back.spec.js, plus git diff --check. If a gate fails twice, stop and report. Record choices, evidence, and the full 40-char checked result revision.
