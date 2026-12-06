# Package finish notices remediation 5

Checked commit `603b6ffaec65f7a34f3c22999768427a9147a94a`.

- GAP: Archived-member finish identity — When the merge sweep later sees a different PR head for an already archived member, reconciliation replaces the package’s finish timestamp even though the member stays archived. The hub emits a second finish notice, invalidates the accepted closing summary, and returns 409 on coordinator archive. The comparison commit kept the original finish and allowed archive.

| Task | Scope | Validation |
|------|-------|------------|
| Preserve a finish satisfied by archive alone | In `viewer/app/packages.js`, keep polling and recording PR evidence for archived members. A conflicting observation for a member that was already archived only invalidates the finish if it takes away previously accepted merge evidence or another existing invalidation applies. Keep the saved completion and reopen rules. | In `viewer/test/app-packages.test.js`, archive a member before recording a merge, accept the coordinator closing card, then poll a conflicting PR head. Reconciliation keeps the original finish and the single notice, and the coordinator can archive. |

The regression failed on the checked code because the finish stamp changed after the poll. It passed with the archive-only fix.

The previous Full retry commands remain in REMEDIATION-4.md. The verifier at `603b6ffa` passed all Spec checks and confirmed the affected archive, handoff, Board and browser package-search cases. The snapshot and remaining browser errors matched the comparison commit `816d4642a2308738e718f5247bfe1638819355b8`.
