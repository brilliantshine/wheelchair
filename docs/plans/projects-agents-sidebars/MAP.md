# Map: collapsible sidebars on Projects and Agents

Checked against: `12aa1f274923d48f056c0355d2d228b7b1456302` (origin/main).
Area maps: [Projects screen](../../maps/projects-screen.md), [Agents screen](../../maps/app-agents-screen.md).

```text
desktop (>= 900px) -> restore per-browser localStorage state -> apply collapse classes
                   -> hover divider / :focus-visible / touch tap -> reveal .col-toggle
                   -> click toggle -> hide/show sidebar, keep selection, dispatch resize
                   -> below 900px: .col-edge hidden, phone layouts unchanged
```

## 1. Threads precedent (how the existing hover tabs work)

On Threads, `.col-edge-list` and `.col-edge-side` sit outside the panels they collapse in logical Tab order (`viewer/pages/thread.html:22-26,81-86`). At `>= 900px`, `.col-edge` is a `position: fixed; top: var(--nav-h); bottom: 0; z-index: 10;` strip (`8px` wide at the divider when open, `20px` at the viewport edge when collapsed) containing a `17×34px` `.col-toggle` button at `top: 105px` with `opacity: 0; pointer-events: none;` at rest (`viewer/pages/thread.css:536-565`).

The tab reveals only on `.col-edge:hover`, `.col-toggle:focus-visible`, `.col-edge.touch-reveal` (toggled by a document `pointerdown` listener when `pointerType === 'touch'`), or `@media (min-width: 900px) and (hover: none)` (`opacity: 0.7`) (`viewer/pages/thread.css:560-565`, `viewer/pages/thread.js:74-83`). `thread.js` persists `'1'`/`'0'` in `localStorage` (`wheelchair.listCollapsed`, `wheelchair.sideCollapsed`) inside `try/catch`, updates `aria-expanded`, `title`, and `aria-label`, and dispatches `window.dispatchEvent(new Event('resize'))` on expand (`viewer/pages/thread.js:91-123`).

## 2. Projects sidebar & layout (`projects.html`, `projects.js`, `views.css`)

- **Container & tracks**: `.home` is `display: flex; align-items: stretch;` with `.home-side` at `flex: 0 0 240px; border-right: 1px solid var(--line);` and `.home-main` at `flex: 1; min-width: 0;` (`viewer/pages/projects.html:19-27`, `viewer/pages/views.css:18-19,35`). There is no drag-to-resize handle.
- **States & selection**: `selection` (`null` for All projects) and `tab` (`work`/`board`/`settings`) live in JS and URL query params; `#side-projects` rows disable only when `locked()` (`busy || Boolean(removing)`) (`viewer/pages/projects.js:62-66,86,258`). Collapsing `.home-side` keeps `selection` and `tab` intact.
- **Stage overflow**: `#stages-scroll` and `#groups` are observed by `ResizeObserver(updateOverflowControls)` (`viewer/pages/projects.js:1281-1285`), so freeing the 240px sidebar automatically updates `#stages-overflow` and `.overflow-fade`.
- **Responsive**: Below `900px`, `.home` stacks vertically (`order: 2` puts `.home-side` below `.home-main`); at `<= 600px`, `.home-side` is hidden and `#project-picker` takes over (`viewer/pages/views.css:233-234,267-269`). Collapse rules must stay inside `@media (min-width: 900px)` so `601–899px` keeps `.home-side` visible.

## 3. Agents lead list & details panes (`agents.html`, `agents.js`, `views.css`)

- **5-second polling re-render**: `render()` calls `root.replaceChildren()` on `#agents` every 5 seconds (`viewer/pages/agents.js:170-175,312-313`). Placing `.col-edge` toggles **outside** `#agents` (siblings inside `.agents-view`, `viewer/pages/agents.html:18-24`) prevents polling re-renders from destroying focus or `.touch-reveal` state.
- **Grid tracks & empty state**: `.agents-layout` is `display: grid; grid-template-columns: 270px minmax(0,1fr) 380px;` (`viewer/pages/views.css:288`). When `live.length + archived.length === 0` (`!lead`), `render()` appends only `.agents-sidebar`, shows `#empty`, and returns early without `.agents-main` or `.agents-side` (`viewer/pages/agents.js:194-195`).
- **Selections, archived, tree & popovers**: `?lead=`, `?agent=`, and `?internal=` live in the URL (`viewer/pages/agents.js:42,181-188`); `archivedOpen` lives in JS across re-renders (`viewer/pages/agents.js:6,193`). `ResizeObserver(redrawPaths)` observes `sizer` and `main` (`viewer/pages/agents.js:260`), so collapsing either pane redraws question paths automatically. Dispatching `window` `resize` on toggle also keeps an open `.deck-pop` aligned (`viewer/pages/agents.js:44,289-304`).
- **Terminal**: `#agents-terminal` has `position: fixed; z-index: 21; bottom: 0; left: 270px; right: 0;` (`viewer/pages/views.css:373`). Collapsing `.agents-sidebar` must also set `#agents-terminal` `left: 0` (when not `.full`) so the docked terminal spans the freed space.
- **Responsive**: Below `900px`, `.agents-layout` is `display: block` and `.has-lead` / `.has-agent` / `.package-item-selected` switch views (`viewer/pages/views.css:383-404,487`). Collapse rules must apply only at `@media (min-width: 900px)`.

## 4. Reuse opportunities

- **Shared CSS**: `.col-edge`, `.col-toggle`, `:focus-visible`, `.touch-reveal`, `@media (prefers-reduced-motion: reduce)`, and `@media (min-width: 900px) and (hover: none)` currently live in `viewer/pages/thread.css:536-565`. Moving those generic rules into `viewer/pages/app.css` (loaded by `thread.html`, `projects.html`, `agents.html`) avoids duplicating the tab styling and reveal mechanics.
- **Shared JS / storage**: `viewer/pages/nav.js` loads first on every app page; a small helper there (or following `viewer/pages/thread.js:74-123`) can handle `.touch-reveal`, `localStorage` persistence, `aria-expanded`/`title`/`aria-label`, and `resize` dispatch. Projects and Agents need their own `localStorage` keys separate from `wheelchair.listCollapsed` / `wheelchair.sideCollapsed`.

## 5. Guide entries & source links affected

- `docs/guide/projects-and-tools.md:11-19` (`### What can I see on the Projects page?`) and its `Source:` line (`projects.html`, `projects.js`, `views.css`).
- `docs/guide/agents-and-models.md:35-53` (`### Where can I see agents and their terminals?` and `Source:` lines into `agents.html`, `agents.js`).
- `docs/guide/threads.md:78`, `docs/guide/pull-requests.md:9`, `docs/guide/settings.md:15` (`Source:` line numbers into `projects.html`, `projects.js`, `agents.js` if lines shift).

## 6. Browser fixtures & targeted test commands

- **Fixtures**: `viewer/test/helpers/app-views-setup.js` (`setupViews`, `closeViews`, `openPage`).
- **Specs (Chromium + Firefox via `viewer/test/firefox-specs.js:4,21,26,29`)**: `viewer/test/app-ui.spec.js:630-783`, `viewer/test/app-views.spec.js`, `viewer/test/app-agents-decks.spec.js`, `viewer/test/app-packages.spec.js`, `viewer/test/app-assistant-popup.spec.js`.
- **Targeted commands**:
  - `node --test machine/test/name-guard.test.js`
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-ui.spec.js viewer/test/app-views.spec.js viewer/test/app-agents-decks.spec.js viewer/test/app-packages.spec.js viewer/test/app-assistant-popup.spec.js`

## What I did not look at

- I did not run any Node or Playwright test suites.
- I did not read `viewer/pages/project-board.js`, `viewer/pages/project-tools.js`, `viewer/pages/new.js`, `viewer/pages/term-view.js`, or `viewer/test/app-agents.test.js`.
