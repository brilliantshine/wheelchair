# Remediation 4 · project-lead attachments

Checked commit 8cc2c31e788835a5dc6f7321c43a05517b495d31. GPT returned FAIL, Gemini returned PASS. Both passed C1 and confirmed the literal queued message remediation.

## Verbatim gap

GAP: Exact sent body — The project-lead popup removes trailing spaces and a final newline from a delivered file message. A Chromium probe seeded a durable sent row and confirmed that full chat preserved the exact body and the popup trimmed it. Both views showed the attachment. The popup applies `.trim()` even when the row has structured attachments. [Renderer](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-e2825bec7f77-verifier-7/viewer/pages/assistant-popup.js:612) · [Probe log](/tmp/wc-1000/70646a6c606f/wc-scratch-xH8pLQ/exact-sent.log)

## Task brief

### T18

Project-lead-attachments T18, remediation of verification attempt 4. Lead wc-e2825bec7f77-lead. Own delivered human message rendering in viewer/pages/assistant-popup.js and the focused test in viewer/test/app-project-lead.spec.js. No mockups. The verifier confirmed full chat already carries the exact body, but popup renderer trims delivered project-lead file messages after parsing. Preserve the exact server body for project-lead and structured attachment records including leading/trailing spaces and newlines, with separate file links and any trusted attribution. Review file-only and text-only cases, preserve personal assistant legacy trailer and card handling, and ensure pre-wrap or existing popup CSS displays the intended text. The reproduction uses a durable sent row; verifier log is /tmp/wc-1000/70646a6c606f/wc-scratch-xH8pLQ/exact-sent.log if still available.

Use a browser regression with exact DOM textContent, including trailing spaces/newline, in both views after reload, plus the attachment URL. An existing fixture can be extended, preferably seeding the durable sent path or clearly noting the fixture seam. Show it fails before this fix and passes after. Run npm --prefix viewer run test:browser -- test/app-project-lead.spec.js test/app-diagrams-uploads.spec.js test/app-take-back.spec.js and git diff --check. Also run the isolated popup exact text regression. If the gate fails twice after edits, stop and report. Record choices and exact evidence. Cite the full 40-char checked revision. Update directly shifted guide citations if necessary.
