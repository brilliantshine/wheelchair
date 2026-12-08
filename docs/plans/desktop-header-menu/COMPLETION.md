---
slug: desktop-header-menu
date: 2026-12-08
implemented-by: Standard Claude Sonnet 5.5
verified-by:
  - round: 1
    lane: GPT-6.2-sol
    checks: Standard Claude Sonnet 5.5
  - round: 2
    lane: GPT-6.2-sol
    checks: Standard Claude Sonnet 5.5
  - round: 3
    lane: GPT-6.2-sol
    checks: Standard Claude Sonnet 5.5
---

# Completion Report — Less crowded thread header on wide screens

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1 Wide breakpoint, special header, phone controls and Files sidebar | this run | `viewer/pages/thread.js:909`, `viewer/pages/thread.js:980`, `viewer/pages/thread.css:300`, `viewer/pages/thread.css:348` | Phone guard and special-thread checks in T1/T2, including the Files sheet |
| §2 Title ellipsis and full title tooltip | this run | `viewer/pages/thread.js:920`, `viewer/pages/thread.css:306` | T1 probes and T2 dimensions and overflow |
| §2 Scrollable second line, status, lead and package/state chips; repositories below | this run | `viewer/pages/thread.js:923`, `viewer/pages/thread.js:937`, `viewer/pages/thread.js:946`, `viewer/pages/thread.css:308` | T1 geometry, chip ordering and scroll probes, T2 state and layout cases |
| §2 Inline Mockups, menu button and asides; compact header bounds | this run | `viewer/pages/thread.js:979`, `viewer/pages/thread.js:1042`, `viewer/pages/thread.css:303`, `viewer/pages/thread.css:313` | Five approved mockup comparisons and T2 widths of 900, 1100, 1280 and 1920 |
| §2 Sticky height and pin offset | this run | `viewer/pages/thread.js:3915` | T1 observes 73px at all four widths, T2 checks no height or chat movement on open |
| §3 Accessible toggle, amber indication, reserved popover geometry and ordered actions | this run | `viewer/pages/thread.js:889`, `viewer/pages/thread.js:984`, `viewer/pages/thread.css:265`, `viewer/pages/thread.css:317` | T1 probes and T2 menu order, dots, short viewport and accessibility |
| §3 Closing, links, confirmations, failure errors and escape focus | this run | `viewer/pages/thread.js:853`, `viewer/pages/thread.js:879`, `viewer/pages/thread.js:990`, `viewer/pages/thread.js:1013`, `viewer/pages/thread.js:1456`, `viewer/pages/thread.js:1467` | T1 probes and T2 confirmation and close paths |
| §3 Verification and Group saves, focus, redraw deferral and scroll | this run | `viewer/pages/thread.js:783`, `viewer/pages/thread.js:818`, `viewer/pages/thread.js:1046` | T1 probes and T2 save and redraw coverage, including HTTP 500 |
| §3 Asides exclusivity and width transitions | this run | `viewer/pages/thread.js:856`, `viewer/pages/thread.js:913`, `viewer/pages/thread.js:1193`, `viewer/pages/aside.js:109` | T1 probes and T2 both overlay directions, Check Once Built row 1, and crossings of 900px |
| §4 Verification labels, dynamic inherited level, helpers and disabled Export reason | this run | `viewer/pages/thread.js:765`, `viewer/pages/thread.js:1005`, `viewer/pages/thread.js:1047`, `viewer/pages/thread.css:278` | T1 probes and T2 options and disabled-state cases |
| §5 Archived and stub state, multi-repo actions and package chips | this run | `viewer/pages/thread.js:935`, `viewer/pages/thread.js:937`, `viewer/pages/thread.js:990`, `viewer/pages/thread.js:1023`, `viewer/pages/thread.js:1030` | T1 probes and T2 state cases |
| §6 Guide answers, index and shifted Source references | this run | `docs/guide/threads.md:80`, `docs/guide/projects-and-tools.md:47`, `docs/guide/agents-and-models.md:62`, `docs/guide/asides-diagrams-mockups.md:41`, `docs/guide/README.md:16` | T4 source remap audit and 65 passing protocol checks |
| §7 Wide header regression coverage, retained phone cases and existing spec updates | this run | `viewer/test/app-thread-header-menu.spec.js:405`, `viewer/test/app-chat-stability.spec.js:373` | Spec browser command and Check Once Built, detailed below and in T2/T3 reports |

## Deviations from plan

No known differences from the written Spec. The scrollable information line and viewport-capped menu follow the written rules. Mockups aligns with the 32px menu button. The isolated fixture differs in navigation and chat/sidebar content. The Archive warning wraps onto an extra line in the mockup render with its fallback font. The complete comparisons are in [T1's report](reports/T1.md).

## Routers

The feature stays in the existing thread and aside modules. Their routing entries still describe their ownership.

## Validation evidence

- Syntax checks passed for `viewer/pages/thread.js` and `viewer/pages/aside.js`.
- The selected unchanged header cases passed in both engines. Output `56 passed (58.0s)`.
- I reran the live browser probe in Chromium and Firefox on the merged implementation. Each printed `70/70 checks ok`. The closed header was 73px high with zero overflow at 900, 1100, 1280 and 1920. The open menu did not change its height.
- `npm --prefix viewer test -- test/protocol-rules.test.js` passed with `# tests 65`, `# pass 65` and `# fail 0`.

The Spec's 13-file command ran on the revised implementation and the reviewed test snapshot.

```bash
npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js app-ui.spec.js app-mockups.spec.js app-verification-options.spec.js app-threads.spec.js app-handoff.spec.js app-assistant.spec.js app-project-lead.spec.js app-multi-repo.spec.js app-packages.spec.js app-files.spec.js app-private-secret-card.spec.js app-chat-stability.spec.js
```

```
4 skipped
761 passed (11.6m)
```

The final T2 commit added two assertions to the existing stub/archived case. I reran that case and Check Once Built row 1 on the merged T2 commit in both browsers. Output `4 passed (13.9s)`. The worker also ran all 146 header cases against revised T1 with those final assertions.

`git diff --check b8de69ff2 HEAD` passed for the build. Comparing against the main merge-base also reports trailing whitespace already present in the approved mockup HTML.

### Check Once Built

| Row | Verdict | Evidence |
|---|---|---|
| 1 | Pass | At 1280px in both engines, clicking the asides chip with Archive confirmation open closed the menu and cleared the confirmation. The list survived another header redraw and an entry opened its aside. The live probe reported `chip with archive confirm: menu closed, confirm cleared, list visible`, `list still visible after redraw` and `list item opens the aside`. The dedicated browser case `wide asides chip closes the Archive confirmation and its list stays usable` exercises these steps. |

## Known gaps / residual risks

At 900px with both sidebars resized to 320px, the title has about 59px of visible space, with full hover text. The asides chip shortens visually in that layout and retains its accessible name.

## Remediation rounds

### Remediation 1

The first independent verification on `d4d1f761f` passed Check Once Built row 1 in Chromium and Firefox and found three gaps. The verifier's Spec commands returned `761 passed`, `4 skipped`, and `65` passing protocol checks. The picked machine name-guard file passed both tests.

| Gap | Fix | Validation evidence |
|---|---|---|
| The title disappeared and the asides chip clipped with both sidebars widened | Shrink horizontal spacing and tighten the bar controls with the actual header width. Preserve the full accessible asides name. `viewer/pages/thread.css:327` | The new `viewer/test/app-ui.spec.js:481` cases fail on the old CSS. With both sidebars at 320px, the 900px case keeps 59px for the title and reports zero header overflow. At 1100px both sidebars can reach 400px and the title and controls still fit. |
| The 900px layout used the wrong insets | Restore the approved 16px insets at 900px and retain the 24px insets at 1280px. `viewer/pages/thread.css:333` | Both geometry tests fail at 900px when the 16px inset is removed. The focused rerun passed `12 passed (8.6s)`. |
| Save completion could swallow a pressed Archive action | Defer the menu redraw through a wide pointer press on an action. `viewer/pages/thread.js:874` | The held-save cases at `viewer/test/app-chat-stability.spec.js:429` failed on the first candidate and passed with the fix in both browsers. The chat spec returned `56 passed (1.5m)` and the focused menu and redraw rerun returned `44 passed (50.3s)`. |

The integrated rerun of `npm --prefix viewer run test:browser -- app-ui.spec.js app-thread-header-menu.spec.js` returned `208 passed (2.3m)`. Check Once Built row 1 passed again in both browsers at `viewer/test/app-thread-header-menu.spec.js:722`. After remapping shifted guide citations, `npm --prefix viewer test -- test/protocol-rules.test.js` returned `# pass 65` and `# fail 0`.

### Remediation 2

The second independent verification on `b27f2c0df` confirmed all three prior fixes, matched the five mockups, and passed Check Once Built row 1. The verifier ran `769` passing browser tests with four existing skips, `65` passing protocol checks and `2` passing machine name-guard checks.

The remaining gap was a wide menu close click interrupted by a Verification or Group save redraw. The guard at `viewer/pages/thread.js:870` now holds the redraw through the menu toggle and outside presses within the header while the menu is open. The new tests at `viewer/test/app-chat-stability.spec.js:438` cover both saves and both close interactions, alongside the Archive cases. I reran the chat spec and focused header cases in Chromium and Firefox. They returned `64 passed (1.5m)` and `44 passed (48.2s)`, including Check Once Built row 1.

## Independent verification and full repository run

The third independent verification passed on `59a9082707c93fd56891dfaa273e43a3b78e9336`. The five agreed mockups matched in both engines. Check Once Built row 1 passed in Chromium and Firefox. The menu and Archive click passed while either save completed, and the resulting picker retained the saved value. The browser command returned `777 passed (10.6m)` and `4 skipped` (the existing Verification screenshot cases). The protocol and picked machine tests passed `65/65` and `2/2`. No risks were accepted.

The initial full run's Viewer Node suite hit a localhost port collision while restarting an isolated hub fixture in `viewer/test/app-codex-missed-turn-end.test.js`. The same file passed 15/15 in isolated reruns on both the candidate and comparison commit `9e5a320bfbd6f18bf2f8d794fb9b40bba467e38a`. The first run was stopped after the fixture failure. Subsequent launcher attempts received termination signals before their summaries. The completed run used the repository's supported `WHEELCHAIR_NODE_CONCURRENCY=2` setting and a background launcher with its own logs. No code changed across these runs. The affected hub restart case passed in the completed run.

```
commit 59a9082707c93fd56891dfaa273e43a3b78e9336
suite viewer-browser exit 0 seconds 1120
suite viewer-node exit 0 seconds 609
suite machine exit 0 seconds 867
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 15
suite install exit 0 seconds 36
suite sudo-helper exit 0 seconds 8
suite secret-helper exit 0 seconds 33
```

The full browser suite reported `2983 passed (18.7m)` and `49 skipped`.
