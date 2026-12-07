# Remediation 1

Checked commit `e13fbc2dacc58f38ea57443b3adeb10d9ee370de`. Comparison commit
`b5a18f17a1ffee19c474666bf0eb84d30bd7b5a2`. Verifier verdict FAIL.

> GAP: Spec 2, lean Threads payload compatibility — a saved thread with asides: null loses the field in GET /threads?view=list — the isolated dispatch returned undefined on the checked commit and null on the comparison commit.

All targeted commands succeeded. The verifier reproduced the response difference in
isolated dispatch. An unset property and an explicit null have different JSON shapes
and the approved Spec preserves the existing spread contract.

## T5 — Preserve explicit legacy aside values

Keep the presence and value of a saved falsy `asides` field, and project existing public
aside arrays with the established serializer. Exercise explicit null and a missing field
through lean Threads dispatch. Strengthen the same-size/same-mtime fixture so it pins a
settled file to a fixed time before the first poll and proves equality in nanoseconds
before the edited poll. No other route or State changes.

Validation: `npm --prefix viewer test -- test/app-polling-index.test.js`.
