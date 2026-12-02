# Remediation 1 — progress-task-dropdown

## Verifier gaps (verbatim)

- GAP: S2.3 / Mockup `mockup-desktop-v2.html` (1280×800) — on desktop the collapsed pinned build card is about twice as tall as the mockup, so the pinned bar is not "compact as in the v2 mockups" (S2.3, Decision 6, and IDEA's "pinned bar stays compact"). — I measured it with Playwright Chromium at 1280×800 against an isolated `startWorld` server:
  - With `tasks`, the collapsed `#pinned .card-progress` is **82.8px** tall and `.progress-head` is 62.8px (top 219, bottom 282).
  - The tallest thing in that head, `.progress-toggle`, takes only 36px (233–269), so about 13px sits empty above and below it. The toggle's computed `min-height`/`height` is 36px, although `viewer/pages/thread.css:603` sets it to 20px.
  - The same pinned card without `tasks` is **38.8px**, and the mockup's collapsed card is about 45px.
  - Screenshots compared: `/tmp/claude-1000/-home-collin--local-state-wheelchair-worktrees-wheelchair-wc-4801fc85c67c-verifier/c8a11254-6cbf-4b69-8f26-33f0dae3a486/scratchpad/shots/mock-desktop.png` against `.../shots/built-desktop-collapsed.png` and `.../shots/built-desktop-expanded.png`. The expanded summary row has the same extra space above and below.
  - Phone is fine: 74px against the mockup's ~68px (`mock-phone.png` against `built-phone-collapsed.png` and `built-phone-expanded.png`). The only other difference is the `T<n>` id prefix, which Decision 5 agreed to.

## Remediation tasks

### R1: Fix desktop collapsed pinned building progress card height

- **Plan slug:** `progress-task-dropdown`
- **Task id:** `R1`
- **Lead session:** `wc-4801fc85c67c-lead`
- **Ownership boundary:** `viewer/pages/thread.css`, `viewer/test/app-threads.spec.js`, `docs/plans/progress-task-dropdown/reports/R1.md`
- **Mockups:** `docs/plans/progress-task-dropdown/artifacts/mockup-desktop-v2.html` (`1280×800`), `docs/plans/progress-task-dropdown/artifacts/mockup-phone-v2.html` (`390×844`)
- **Objective:** Inspect why `#pinned .card-progress.has-tasks` renders at ~82.8px tall (`.progress-head` 62.8px) on desktop (`1280×800`) instead of matching the compact ~39–45px height of the v2 desktop mockup and non-task progress card, and fix `viewer/pages/thread.css`.
  - Check both `app.css:68` (`button, .btn { min-height: 36px; }` overriding `.progress-toggle`'s `height: 20px` because `min-height: 0` is missing) AND whatever causes the remaining vertical bloat in `.progress-head` (check computed styles of `.progress-head`, `.card-progress.has-tasks`, `.progress-toggle`, and `.progress-toggle::before` at `1280×800` in Playwright).
  - Keep `.progress-toggle`'s invisible 44×44 px hit area (`::before`), arrow-only transparent styling, `:focus-visible` outline, and phone layout (`390×844`) intact.
  - Add a Playwright assertion in `viewer/test/app-threads.spec.js` verifying that on desktop (`1280×800`), the collapsed `#pinned .card-progress.has-tasks` bounding box height is compact (`<= 48px`, matching the non-task card / v2 mockup) and remains compact in `.progress-head` when expanded.
- **Validation:**
  ```bash
  npm --prefix viewer run test:browser -- app-threads.spec.js --grep "pinned build tasks|progress without eligible|phone task list fits"
  ```
- **Guardrail:** If the same gate fails twice, stop and report rather than iterating.
- **Closing:** List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.
