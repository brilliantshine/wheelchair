---
slug: desktop-header-menu
date: 2026-12-08
implemented-by: Standard Claude Sonnet 5.5
verified-by: []
---

# Completion Report — Less crowded thread header on wide screens

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1 Wide breakpoint, special header, phone controls and Files sidebar | this run | `viewer/pages/thread.js:903`, `viewer/pages/thread.js:974`, `viewer/pages/thread.css:300`, `viewer/pages/thread.css:324` | Phone guard and special-thread checks in T1/T2, including the Files sheet |
| §2 Title ellipsis and full title tooltip | this run | `viewer/pages/thread.js:914`, `viewer/pages/thread.css:306` | T1 probes and T2 dimensions and overflow |
| §2 Scrollable second line, status, lead and package/state chips; repositories below | this run | `viewer/pages/thread.js:917`, `viewer/pages/thread.js:931`, `viewer/pages/thread.js:940`, `viewer/pages/thread.css:308` | T1 geometry, chip ordering and scroll probes, T2 state and layout cases |
| §2 Inline Mockups, menu button and asides; compact header bounds | this run | `viewer/pages/thread.js:973`, `viewer/pages/thread.js:1036`, `viewer/pages/thread.css:303`, `viewer/pages/thread.css:313` | Five approved mockup comparisons and T2 widths of 900, 1100, 1280 and 1920 |
| §2 Sticky height and pin offset | this run | `viewer/pages/thread.js:3909` | T1 observes 73px at all four widths, T2 checks no height or chat movement on open |
| §3 Accessible toggle, amber indication, reserved popover geometry and ordered actions | this run | `viewer/pages/thread.js:883`, `viewer/pages/thread.js:978`, `viewer/pages/thread.css:265`, `viewer/pages/thread.css:317` | T1 probes and T2 menu order, dots, short viewport and accessibility |
| §3 Closing, links, confirmations, failure errors and escape focus | this run | `viewer/pages/thread.js:852`, `viewer/pages/thread.js:873`, `viewer/pages/thread.js:984`, `viewer/pages/thread.js:1007`, `viewer/pages/thread.js:1450`, `viewer/pages/thread.js:1461` | T1 probes and T2 confirmation and close paths |
| §3 Verification and Group saves, focus, redraw deferral and scroll | this run | `viewer/pages/thread.js:782`, `viewer/pages/thread.js:817`, `viewer/pages/thread.js:1040` | T1 probes and T2 save and redraw coverage, including HTTP 500 |
| §3 Asides exclusivity and width transitions | this run | `viewer/pages/thread.js:855`, `viewer/pages/thread.js:907`, `viewer/pages/thread.js:1187`, `viewer/pages/aside.js:109` | T1 probes and T2 both overlay directions, Check Once Built row 1, and crossings of 900px |
| §4 Verification labels, dynamic inherited level, helpers and disabled Export reason | this run | `viewer/pages/thread.js:764`, `viewer/pages/thread.js:999`, `viewer/pages/thread.js:1041`, `viewer/pages/thread.css:278` | T1 probes and T2 options and disabled-state cases |
| §5 Archived and stub state, multi-repo actions and package chips | this run | `viewer/pages/thread.js:929`, `viewer/pages/thread.js:931`, `viewer/pages/thread.js:984`, `viewer/pages/thread.js:1017`, `viewer/pages/thread.js:1024` | T1 probes and T2 state cases |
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

No open build checks. At 900px with Mockups and asides present, the available title space can be about 95px. The title still has its hover text, and the second line scrolls.

## Remediation rounds
