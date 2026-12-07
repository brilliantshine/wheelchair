# Remediation 3

Verifier checked `ade043a9141331e58ceb2943fdec5160ddf33428` and reported FAIL.

> GAP: Spec 4 validation — project-lead.test.js still injects a handoff on the second readSnapshot call. The compact list leaves one authoritative read, so the fixture fails with Missing expected rejection. The same test passes on comparison commit b5a18f17a1ffee19c474666bf0eb84d30bd7b5a2. A separate probe committed a handoff before the remaining read and confirmed HTTP 404.

The implementation picker ran 1,474 viewer Node tests and found only this
failure. The failing file reproduced it on the branch, and all 101 tests passed
at the comparison commit. The fault injection relied on the retired bulk
snapshot refresh. The package scoped detail probe confirmed the current
authoritative snapshot still rejects an exported member.

## T7 — Exercise package handoff at the authoritative read

Keep the package test’s sibling state and late-chat authorization assertions.
Before the authoritative snapshot of the member, commit its handoff and require
404. Restore the local fixture member before testing the late-chat check.
Use a one-shot gate or hook on the authority boundary. No production changes.

Validation: `npm --prefix viewer test -- test/project-lead.test.js`.
