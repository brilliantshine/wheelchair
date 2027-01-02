# Verification attempt 1 remediation

Checked commit `c6957fbd2e39a6a2e34b5f7d11a8582ab70ec783`. Full verifier verdict FAIL. Code checks, 4 Node tests, 184 browser tests and the three approved mockup comparisons passed.

> GAP: Package list, active members and item states ("count local open members that are neither unopened stubs nor blocked … as active. Always show active members"; "Keep the backend item states … as the source of truth") — A local package member with a Done card whose pull request is not merged yet is counted as done and hidden behind the disclosure, although the backend still reports it as `open`.

The independent probe used an unmerged Done card in the six-item Vivarium fixture. The real list response held `state: "open", stage: "done", owned: true`. The sidebar dropped the member, showed one instead of two active threads, and displayed three of six done while the roadmap displayed two of six. The ordinary thread rule for Done receipts does not govern package completion.

## T2 · Keep locally open package members visible until their backend state changes

Own `viewer/pages/thread-list-rules.js`, `viewer/test/thread-list-rules.test.js`, and the relevant existing `viewer/test/app-project-index.spec.js` fixture or scenario. Make the pure package classifier follow backend item states. Preserve the display label for an unmerged Done card, both ordinary Done semantics and the reopened-merge exception. Regress with the real list endpoint and compare sidebar and roadmap counts. Run the project code, focused Node and browser gates. Record the cause note before the edit and add it to the commit and report.
