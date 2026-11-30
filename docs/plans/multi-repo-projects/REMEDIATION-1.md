# Remediation 1 — `multi-repo-projects`

## Verifier Gaps (Attempt 1, commit `4b4a7fa5`)

Verbatim gaps from `wc-8dde1d84ec1a-verifier-2` (`gpt / gpt-6.2-sol`); `wc-8dde1d84ec1a-verifier` (`claude / claude-opus-5-5`) reported `PASS`:

1. `GAP: §3 Ordered auto-merge — Branch cleanup can delete a remote branch that advanced after the merge. The isolated GitHub fixture recorded a merge at aaaa… and a deletion request at cccc… — viewer/app/auto-merge.js:161–168`
2. `GAP: §2 Primary-repo routing and §3 stubs — An unopened dependent stub inherits the parent’s live checkout path. Plan discovery then assigns the parent’s slug to the stub and serves the parent’s PLAN.md before the stub has a workspace — viewer/app/threads.js:134–137, viewer/app/views.js:104–116`
3. `GAP: §2 Diff size — The command includes every sibling Git checkout it finds. An unrelated fixture repo without the feature and worker branches made the mandatory diff-size check fail with bad revision — viewer/app/wc.js:157–174`
4. `GAP: §1 Alias validation and §2 Git routing — The project validator accepts --web, but wc.js git fetch --repo --web origin refuses it. The diff command also rejects aliases beginning with a single hyphen — viewer/app/multi-repo.js:28, viewer/app/wc.js:54, viewer/app/wc.js:154`
5. `GAP: §6 Multi-PR readiness — A stalled lookup can consume the full ten-minute invocation, preventing later PRs from being checked. The isolated test returned STOP: time limit without querying the second PR, which was closed — viewer/app/pr-wait.py:22–33`
6. `GAP: §6 Check it yourself — The lead protocol requires per-repo COMMITS: but still tells the lead to compare a single COMMIT: with the composite card head and use that head as a Git revision on restart. A valid steps-only report can be discarded — protocol/app/lead.md:617, protocol/app/lead.md:648–661, protocol/app/lead.md:712–715`
7. `GAP: §5 Done-card status — With auto-merge off, manually merging the first PR leaves it marked Ready and the next marked Waiting until the entire set merges. The poller only publishes after every PR is merged — viewer/app/threads.js:581–594, viewer/pages/thread.js:1185–1209`
8. `GAP: §5 Create-project mockup — Each built repository row has both a checkbox and a separate × that perform the same removal. The agreed sheet uses the checkbox alone — viewer/pages/new.js:161–176`
9. `GAP: repo law CONTRIBUTING.md:95 — The new browser spec checks horizontal scroll but is absent from the Firefox list. Default Firefox discovery reports zero tests — viewer/test/app-multi-repo.spec.js:240, viewer/test/firefox-specs.js:3`

(Three additional items from `verifier-2` — remote live artifact read route declined in Review Round 5, Projects Work board "Idea" column label, and 390×844 phone header scroll — were recorded in `PLAN.md` Accepted Risks under `verification-1`.)

## Remediation Tasks

- **R1 (`--provider gpt`, standard):** Fixes Gaps 1–6 and the hub `pr_states` persistence/exposure part of Gap 7 (`viewer/app/auto-merge.js`, `viewer/app/threads.js`, `viewer/app/chat.js`, `viewer/app/wc.js`, `viewer/app/pr-wait.py`, `machine/service.js`, `protocol/app/lead.md`, plus tests).
- **R2 (`--provider claude`, standard):** Fixes the UI part of Gap 7 (`viewer/pages/thread.js` reading `thread.pr_states`), Gap 8 (`viewer/pages/new.js` removing duplicate `×`), and Gap 9 (`viewer/test/firefox-specs.js` adding `'app-multi-repo.spec.js'`), plus `viewer/test/app-multi-repo.spec.js`.
