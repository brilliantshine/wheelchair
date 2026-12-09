# T13 attempt 5: card description fixes

## Changed
`protocol/app/cards-lead.md` only:
- Gallery paragraph now says each explicitly published designer update is its own designer reply row (none when the ordered set is unchanged), the header Mockups button opens an overlay with the current set and history, and older standalone cards and gallery links keep working (“Earlier mockups” kept; the protocol-rules test requires it).
- `agree-mockups` `files[].path` now states the frozen source path: `artifacts/<name>.html`, or `graphs/<name>.html` for a recovered legacy diagram (matches /tmp/wc-eddd9bc09298-mockup-replies/verify-5-artifacts/legacy-receipt.log).
Agreement/reopen, Decision sequence, handoff allowlist, read-only approval and Decision 19 text untouched.

## Validation
- `npm --prefix viewer test -- test/protocol-rules.test.js`: exit 0, 77 pass, 0 fail (an earlier draft dropping "Earlier mockups" failed test 65; restored).
- `git diff --check`: clean.
- Test picker: see result note.

## Choices
- protocol/app/cards-lead.md gallery paragraph: kept the phrase “Earlier mockups” and placed it in the overlay, because the existing rules test asserts it.
