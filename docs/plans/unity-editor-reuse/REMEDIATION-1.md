# Remediation 1

Verification attempt 1 passed (a43bc91ea). The full run on that commit then failed in the `machine` suite.

Failed commit (picker base for the retry): a43bc91ea7bc82801690e1ec4f8a1d84349f898c
Retry command: `node --test machine/test/connectors-char.test.js`

## Gaps

GAP: [full-run-connectors-char] machine/test/connectors-char.test.js passes on e94871488 and fails on a43bc91ea.
- "Windows bridge denies sandboxed Codex and reports status for new and recovered sessions": `TypeError: The "paths[0]" argument must be of type string. Received undefined`, from win-sync.js:378 through win.js:178 (syncLocked).
- "Unity launch guidance restricts only sandboxed Codex across all five CLIs": the expected text is the old `wc.js win start -- ...Unity.exe` line.

## Tasks

R1: bring both tests in line with the approved Spec without weakening what they check. Test file only, unless the cause turns out to be in the product.
