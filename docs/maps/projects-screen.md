# Map: Projects screen

Checked against: `12aa1f274923d48f056c0355d2d228b7b1456302` (origin/main).
Files covered: `viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/views.css` (Projects rules), `viewer/pages/assistant-popup.css`, `viewer/test/app-ui.spec.js`, `viewer/test/app-views.spec.js`, `viewer/test/helpers/app-views-setup.js`, `viewer/test/firefox-specs.js`.

```text
load /app/projects -> fetch features, threads, sessions, settings
                   -> render #side-projects + #side-machines (desktop) / #project-picker (<=600px)
                   -> pick project -> sync URL + dispatch wc-project-change -> render Work / Board / Settings
                   -> ResizeObserver on #stages-scroll -> update overflow controls
```

The page wraps `<nav class="home-side">` and `<main class="view home-main">` in `.home`, a flex row (`display: flex; min-height: calc(100dvh - var(--nav-h)); align-items: stretch;`) (`viewer/pages/projects.html:19-27`, `viewer/pages/views.css:18`). On desktop (`>= 900px`), `.home-side` is a fixed `240px` column (`flex: 0 0 240px`) with `border-right: 1px solid var(--line)`, and `.home-main` takes `flex: 1; min-width: 0;` (`viewer/pages/views.css:19,35`).

`renderSideProjects()` renders "All projects" plus each discovered/saved/multi-repo project into `#side-projects`, disabling rows while `locked()` (`busy || Boolean(removing)`) (`viewer/pages/projects.js:86,247-272`). `renderSideMachines()` renders machine links into `#side-machines` (`viewer/pages/projects.js:292-308`). Selecting a project updates `selection` (`null` for All projects), `tab` (`work`, `board`, or `settings`), URL query params (`?machine=&project=&tab=`), and dispatches `wc-project-change` for the floating assistant/project-lead popup (`viewer/pages/projects.js:62-66,103-137`, `viewer/pages/nav.js:286`).

In the Work tab, `#stages-wrap` and `#stages-scroll` use a `ResizeObserver` on `$('stages-scroll')` and `$('groups')` plus a `window` `resize` listener to toggle `#stages-overflow` and `.overflow-fade` at `>= 900px` (`viewer/pages/projects.js:1240-1285`). When `.wc-asst-float:not([hidden])` is visible at `>= 900px`, `.home-main` gets `padding-bottom: 84px` (`viewer/pages/assistant-popup.css:12`).

Below `900px`, `.home` stacks vertically (`flex-direction: column`) and `.home-side` moves below `.home-main` (`order: 2; border-top: 1px solid var(--line);`) (`viewer/pages/views.css:233-234`). At `600px` and below, `.home-side` is hidden and `.proj-picker` (`<select id="project-picker">`) replaces it (`viewer/pages/views.css:267-269`, `viewer/pages/projects.js:274-290`).

`viewer/test/app-ui.spec.js:632-775` and `viewer/test/app-views.spec.js:28-101` exercise Projects layout, stages, needs, and sidebar counts at desktop and phone widths using `viewer/test/helpers/app-views-setup.js`; both specs run in Chromium and Firefox (`viewer/test/firefox-specs.js:21,26`).

## What I did not look at

I did not read `viewer/pages/project-board.js`, `viewer/pages/project-tools.js`, `viewer/pages/new.js`, or run the Projects node or browser tests.
