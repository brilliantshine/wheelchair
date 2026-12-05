# Verification attempt 2 remediation

Checked commit `04dbfd0dd5aaa4ed1d9e6add6171bac3f48ab740`. Comparison commit `fa073ec815d6dca839bf80b7d9cdac625a4e2d44`.

- GAP: Spec 2, in-flight auto-merge — A failed multi-PR attempt can create an unanswered “Not merged automatically” need after a replacement Done has already confirmed the earlier set merged. An isolated run recorded both the earlier merge notice and the stale failure notice.
- GAP: Spec 2 and Remediation R1, durable legacy observations — Rare path: A usable multi-repo Done behind a malformed Done loses confirmed heads between partial sweeps. An isolated run observed both matching heads on separate polls and produced neither a merged card nor a raw marker. Both effects appeared when both PRs responded in one poll.
- GAP: Spec 3 and Remediation R2, away package rows — A handed-off member’s saved verification stage can override the package’s remote merge marker. With real hub status, Chromium displayed Verified for an item with owned: false and state: merged. The same fixture displayed Merged at the comparison commit.
- GAP: Spec 3, old progress fixture — The existing viewer Node fixture at `viewer/test/app-hub.test.js:2587` expected a progress card dated after Done and merge to be hidden and removed. This contradicts the approved newer progress behavior. The starter updated the fixture to check separately that stale progress is hidden and newer progress remains visible.

The legacy observations gap combines a malformed pre-upgrade record with multiple complementary GitHub lookup failures. A later complete successful poll still records the legacy effects. Accepted as a rare path. The other three items are fixed in this pass.

## R3 — Suppress auto-merge needs for the attempt's confirmed completion

Owner GPT Standard. Own `viewer/app/auto-merge.js`, `viewer/test/app-auto-merge.test.js` and `reports/R3.md`. A failure or held result for a multi-PR attempt whose exact completion is confirmed merged must save its outcome without a new need, including when the current Done is different and the earlier completion was confirmed by an accepted replacement or earlier sweep. Bind new attempts to their accepted completion identity. For persisted attempts lacking that field, use exact accepted member URLs and heads to attribute saved matching merge proof where possible. Preserve the existing held need with partial outcomes when the earlier attempt is unconfirmed and a different Done interrupts it. The lookup must reject proof from a different set or known wrong head. Add an in-flight or reconciliation test with known earlier proof and unmerged newer Done, asserting outcome recorded and no need. Include unchanged unconfirmed partial regression in the multi-repo suite. Existing initial late-check guard remains scoped to the current completion.

Exact validation:

```sh
node --test viewer/test/app-auto-merge.test.js viewer/test/multi-repo-projects.test.js
```

## R4 — Keep remote member package state in Threads

Owner GPT Standard. Own `viewer/pages/threads.js`, `viewer/test/app-packages.spec.js` and `reports/R4.md`. Restrict the new active canonical stage precedence to the coordinator's owned item as supplied by itemStates, in addition to the existing guard for active, non-archived member and a Done boundary. Do not change package state, dependencies or archive. Add a browser test with a handed-off member whose saved newer Verified progress loses to the carried remote Merged marker. Retain the two local stages and existing no-boundary and archived search tests.

Exact validation:

```sh
npm --prefix viewer run test:browser -- app-packages.spec.js
npm --prefix viewer run test:browser -- app-threads.spec.js -g 'package searches use displayed member status'
```

## R5 — Verify the stale and newer progress fixtures

Starter integration. Changed `viewer/test/app-hub.test.js` to exercise the old and new timing cases separately. The focused test failed as expected on the checked commit and passed after correcting the fixtures.

```sh
node --test --test-name-pattern='shownPins hides stale progress' viewer/test/app-hub.test.js
```
