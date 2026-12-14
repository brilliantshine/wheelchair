# Map: thread header actions

> **Stale at `7dcea8804446fd83ff06e317b233f5013e7722f8`:** covered files changed. The current overflow is used at every width, not inline wide actions; mobile control seams were rechecked in [mobile-thread-controls/MAP.md](../plans/mobile-thread-controls/MAP.md). Other claims below remain historical.


Checked against: `9023d4dee36b65fb9b746309b015d87119253533` (origin/main).
Files covered: `viewer/pages/thread.js` (header, menu, Files toggle, sticky heights), `viewer/pages/thread.css`, `viewer/pages/thread.html`, `viewer/pages/app.css` (shell columns, buttons), `viewer/pages/aside.js` (header chip), `viewer/app/gallery.js` (Mockups eligibility), `viewer/test/app-thread-header-menu.spec.js`, `viewer/test/app-ui.spec.js`, `viewer/test/app-verification-options.spec.js`.

> An earlier live-restart follow-up is recorded in [restart-live-lead/MAP.md](../plans/restart-live-lead/MAP.md).

## Flow

```text
2s chat poll -> header signature changed? -> renderHead() rebuilds #head
                    | picker focused or pointer down: redraw waits
                    v
        width >= 900px?
           yes -> every control goes in .head-actions, drawn inline, wraps
           no  -> Mockups + Files + "..." in the title row;
                  .head-actions is a hidden popover opened by "..."
                    v
        header height -> --head-h -> offsets for pins and scrolling
```

1. `#head` is one sticky section (`viewer/pages/thread.html:49`, `viewer/pages/thread.css:6-7`). A poll redraws it only when `headSignature()` changes, and defers the redraw while Group or Verification has focus or a pointer is down (`viewer/pages/thread.js:3936-3938`, `4072-4076`, `854-862`). Actions also call `renderHead()` directly.
2. `renderHead()` clears `#head` and appends, in order: Back (hidden on wide, `thread.css:8`); title block (title, status badge, lead chip, package chips, meta line, multi-repo chips) (`thread.js:886-929`); on narrow only, Group (`930-947`); `.head-phone-controls` holding Mockups, Files and `...` (`948-951`, `1008`); then `.head-actions`, which is `id="head-menu"` (`953-956`, `1011`).
3. On wide, `.head-actions` holds, in order: Group, Mockups, `stub`/`archived` badge, `Pull request #N`, Open in terminal, Verification, Agents, Export, Archive (`954-1001`). On narrow the badges and PR link sit in the title line instead (`957-963`).
4. The aside script appends a separate `N asides` chip to the end of `#head`, with its own dropdown (`viewer/pages/aside.js:78-82`, `thread.css:396-398`). `renderHead()` wipes it; it returns on the next page render (`thread.js:4114`).
5. `#head`'s height is measured into `--head-h` by a ResizeObserver (`thread.js:3873-3885`), which places the pins and scroll padding (`thread.css:40-46`).

## Controls and their live state

| Control | Shown when | Live state | Code |
|---|---|---|---|
| Status badge | not special, not a package | `t.status.label`; amber when it needs you | `thread.js:901-904` |
| Lead chip | has `lead_name`, not special | link to Agents while the newest lead is live | `906-911` |
| Group | not archived, not special, project has groups | selected group or Auto; disabled while saving; inline error | `930-947`, save `814-828` |
| Mockups | `data.gallery` exists | appears with the first published mockup; no count or badge | `2920-2925`, `viewer/app/gallery.js:7-9` |
| Pull request | `pr_url`, not special, not multi-repo | link | `962-963` |
| Open in terminal | has a lead, not archived, not special | link to that lead's terminal | `964-969` |
| Verification | not special | select; amber for Quick/Skip; "(default)" when inherited; disabled while saving or locked; error after a failed save. Label has `Verification: ` prefix on wide only | `764-812`, `970-975` |
| Agents | not special | link, same target as the lead chip | `973-975` |
| Export | not special | disabled for multi-repo, no stopping point, archived or handoff; two-step confirm | `977-992`, reason `1014-1016` |
| Archive | not archived, not special | two-step confirm; the warning line is omitted for an unopened stub | `994-1004`, post `1434-1437` |
| asides chip | thread has asides, not special | count, plus "open" | `aside.js:78-82` |
| Files (narrow) | files or "Your copy" exist, not special | amber dot when Your copy needs you; wide uses the right sidebar | `1139-1157` |

By thread type: assistant and project-lead threads get no Group, PR, terminal, Verification, Agents, Export, Archive or `...`. Archived threads keep Verification (locked), Agents and a disabled Export, plus the badge and PR link. Unopened stubs have no terminal. Multi-repo threads add repo chips, drop the PR link and disable Export. Package threads drop the status badge; package children get a `Part of ...` chip.

## The narrow-screen menu

- State is `menuOpen`, `archiveAsk`, `exportAsk` outside the DOM (`thread.js:477-488`). `setMenuOpen` toggles classes; closing also clears both confirmations, and opening closes the Files sheet (`842-853`).
- Closes on outside click (`863-868`), Escape (`1424-1432`), terminal/Agents click (`869-870`), width crossing 900px (`1160-1165`), Export completion (`980-982`), archive.
- Stays open for Export/Archive confirmations and Verification changes; a failed save reopens it (`808`). Focus and scroll position survive redraws (`889-892`, `1013`).
- Popover styling: `thread.css:288-319`, `366`, `374`; menu-only labels and helper text are hidden on wide (`thread.css:261`). The `...` button gets an amber dot and label for Quick/Skip (`thread.js:873-884`).

**What stops it working on wide today** (each is a deliberate width gate):

- `...` lives in `.head-phone-controls`, `display: none !important` at >=900px (`thread.css:261`).
- All popover CSS is inside `@media (max-width: 899px)` (`thread.css:263-375`).
- Outside-click close is skipped on wide (`thread.js:865`); so are reopen-on-failed-save (`808`), focus parking (`792`), the archive/export failure handling (`982`, `1436`).
- There is one container: `.head-actions` is both the wide inline row and the whole menu. Showing some controls inline and others in a menu needs a second container or moving nodes by width.

Open/close, confirmations, Escape, redraw survival and the amber dot do not depend on width and can be reused.

## Layout and wrapping

- Wide: `.thread-head` wraps; the title block is `flex: 1 1 280px`; `.head-actions` is content-sized and wraps inside itself (`thread.css:6-18`). Title and meta wrap freely.
- The header gets only the middle column: the list (310px) and Files sidebar (320px) take the rest, 250px each between 900 and 1099px (`viewer/pages/app.css:123-125`, `241-244`); both can be resized or hidden (`thread.css:538-543`). Special threads have no Files column (`thread.css:581-586`).
- Narrow: one non-wrapping row, one-line title and meta (`thread.css:269-285`); a Group picker adds a second row (`264-268`).

Measured in headless Chromium with default sidebars, title "Move less-used header actions into a menu", one live lead, export disabled, no asides. "All" adds Group, PR link and Mockups.

| Window | Header column | Header height, plain | Header height, all |
|---|---|---|---|
| 900 | 400px | 186px (actions 2 rows) | 270px (actions 4 rows) |
| 1100 | 470px | 159px (2) | 205px (3) |
| 1280 | 650px | 105px (1, below title) | 151px (2) |
| 1440 | 810px | 105px (1, below title) | 151px (2) |
| 1920 | 1290px | 67px (beside title) | 113px (1, below title) |

Control widths: Group 171, Verification 184, PR 140, terminal 117, Mockups 90, Archive 68, Agents 63, Export 61px.

## Not checked

Server code for archive, export, verification and groups; whether a special thread can ever have a gallery (the Mockups button has no `special` guard, `thread.js:949`, `955`); Firefox or screenshots; no test suite was run.
