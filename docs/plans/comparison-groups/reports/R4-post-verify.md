# R4-3: legacy post-verification cancellation

Changed `viewer/app/sessions.js` (`hasUnansweredBuild`): `unanswered_start.body?.comparison_build`, so a worker or verifier whose saved start has no body (legacy or lead-started post-verification, `unanswered_start: {}`) is not classified as an unanswered comparison launch and no longer throws on cancel or `pollDead`. Sub-lead guard and genuine comparison bodies are unchanged.

## Validation

`npm --prefix viewer test -- <the six named files>`: exit 0, tests 37, pass 37, fail 0.
`git diff --check`: exit 0, no output.

## Choices

none
