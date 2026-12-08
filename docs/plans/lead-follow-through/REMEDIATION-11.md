# Remediation 11 — full browser card fixture

The full run on `b5fbf8f5708dd84ea84a444e51577c1d40f91aba` exposed this failure after both independent verifiers passed.

## Gap

`viewer/test/app-threads.spec.js`, **cards: every kind renders and presses call the press route**, posts a plain follow-up stub after Done. The hub returns HTTP 422.

```text
Error: card refused: {"error":"app-error","detail":"a follow-up needs the linked affirmative decision for this request"}
```

The same exact fixture passes at comparison commit `cee63a8aa6dd8a54e6ae0f47c17f3859c10ece22` across both engines and viewport sizes. The refusal at the failed candidate reflects the approved authority guard. The fixture tests rendering and card presses, using a saved stub as setup.

## R28

Save the existing planned stub before Done in the fixture. Keep the same parent link, contents, viewport coverage, render assertions and press assertions. Production code and the approved authority paths keep the same behavior. Confirm the old 422 in the full browser log, the comparison pass, and the corrected fixture pass.

```bash
npm --prefix viewer run test:browser -- app-threads.spec.js -g 'cards: every kind renders and presses call the press route'
```

The focused corrected fixture passed all four combinations in an isolated checkout. The next independent attempt uses the failed candidate as its picker base and includes this exact retry command.
