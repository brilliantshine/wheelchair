# Map: desktop header menu

Full reference (flow, every control and its state, thread types, menu mechanics, measurements): [thread-header-actions.md](../../maps/thread-header-actions.md). Checked against `9023d4dee36b65fb9b746309b015d87119253533`.

## Flow

```text
renderHead()
  title block ------------------ title, badges, chips, meta
  .head-phone-controls --------- Mockups, Files, "..."        (hidden >=900px)
  .head-actions (#head-menu) --- Group, Mockups, badge, PR,   (inline >=900px,
                                 terminal, Verification,       popover <900px)
                                 Agents, Export, Archive
  asides chip (added by aside.js)
```

(`viewer/pages/thread.js:886-1017`, `viewer/pages/aside.js:78-82`)

## What matters for this change

1. **It is worse than "may wrap".** With default sidebars the header is already two rows at 1280px with no optional controls (105px), three with Group, PR and Mockups (151px), and 270px at 900px. Only around 1920px do plain actions sit beside the title.
2. **Moving buttons alone will not give one row on narrower desktops.** At 900px the header column is 400px, the title block asks for 280px (`viewer/pages/thread.css:10`) and its meta line wraps to several lines (title block 85px tall). The phone gets one row by also forcing no-wrap and one-line title and meta (`thread.css:269-280`). The design has to say what the title and meta do on wide.
3. **The phone menu is reusable but gated to narrow.** Open/close, confirmations, Escape, redraw and focus survival, and the amber dot work at any width. The `...` placement, popover CSS, outside-click close and failed-save reopening are all switched off at >=900px (`thread.css:261-319`, `thread.js:792`, `808`, `865`, `982`, `1436`). `.head-actions` is one container for everything, so a split between inline and menu needs a second one.

## Things the plan has to settle

- **Group** is in no menu on phones: it is its own second row (`thread.js:946`, `thread.css:264-268`). In a wide menu, its save error (`thread.js:942`) needs the reopen-on-failure treatment Verification has, and a focused picker defers redraws (`thread.js:841`, `849`).
- **Verification** option text carries a `Verification: ` prefix on wide (`thread.js:769`); under the menu's own label it would repeat.
- **PR link, `stub`/`archived` badges, asides chip** also take room on wide and are not in the idea's list. The PR link is 140px.
- **Agents** is already reachable from the live lead chip (`thread.js:906-911`), only while a lead is live.
- **Special threads** have no actions, so no `...` (`thread.js:1008`). Archived threads would have a menu with Verification, Agents and a disabled Export.
- **This reverses an earlier decision.** `docs/plans/thread-header-menu/PLAN.md` decision 4 and Spec section 1 keep desktop inline. `docs/guide/threads.md:80` says so to users and must change with the code (`CONTRIBUTING.md:43`); `docs/guide/asides-diagrams-mockups.md:39-41` covers the Mockups button and cites `thread.js` lines.

## Tests

Existing tests that assume wide-screen controls are inline, so expect to change them if those controls move:

- `viewer/test/app-thread-header-menu.spec.js:180-187` (wide Verification label), `237-249` (desktop inline, `...` hidden, badges and PR inside `#head-menu`).
- `viewer/test/app-ui.spec.js:440-441` (first `#head select` clear of the sidebar), `449-482` (Archive in view and terminal/Agents links at 1280).
- `viewer/test/app-verification-options.spec.js:145-147` (opens the menu only below 900).
- `viewer/test/app-threads.spec.js:933` (same pattern), `viewer/test/app-assistant.spec.js:102`, `189` (Agents and terminal visible).
- `viewer/test/app-handoff.spec.js` (Export clicked directly at some widths, e.g. `26-28`, `174-179`, `280`).

Other coverage: `app-mockups.spec.js` (shortcut), `app-project-lead.spec.js:128`, `app-multi-repo.spec.js:262-277`, `app-packages.spec.js`, `app-files.spec.js`, `app-private-secret-card.spec.js:158-170`. `app-thread-header-menu`, `app-ui`, `app-threads`, `app-verification-options`, `app-mockups`, `app-assistant`, `app-multi-repo`, `app-files` and `app-private-secret-card` also run in Firefox (`viewer/test/firefox-specs.js`); `app-handoff`, `app-project-lead` and `app-packages` do not.

Targeted run:

```bash
npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js app-ui.spec.js app-mockups.spec.js app-verification-options.spec.js app-threads.spec.js app-handoff.spec.js app-assistant.spec.js app-project-lead.spec.js app-multi-repo.spec.js app-packages.spec.js app-files.spec.js app-private-secret-card.spec.js
npm --prefix viewer test -- test/protocol-rules.test.js   # after guide edits
```

`AGENTS.md` has a `Test picker and full run` heading: `node test-support/pick-tests.js --base <commit>` picks the commands, and `bash test-support/full-run.sh <log-dir>` covers a pushed commit on `full` verification threads. A change under `viewer/pages/` has no mapped specs, so the picker should fall back to the whole viewer Node and browser suites (`test-support/pick-tests.js:116-120`).

## Not checked

No tests run and the picker not run on a real diff. No usage data on which actions are used often. Handoff spec widths not read case by case.
