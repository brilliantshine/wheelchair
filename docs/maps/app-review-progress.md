# Map: progress cards

Checked against: `29c4c34ea6bfde2d3600f033b6ba9333596d5fe4` (origin/main)
Files covered: `protocol/app/cards.md`, `protocol/app/sub-lead.md`, `protocol/app/lead.md`, `protocol/templates/PLAN.md`, `viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/chat.js`, `viewer/app/documents.js`, `viewer/app/remote-plan.js`, `viewer/app/routes.js`, `viewer/app/peers.js`, `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/pages/threads.js`, `viewer/pages/assistant-popup.js`, `viewer/test/app-hub-cards.test.js`, `viewer/test/app-hub-delivery.test.js`, `viewer/test/app-hub-planning.test.js`, `viewer/test/app-hub-runtime.test.js`, `viewer/test/app-hub-sessions.test.js`, `viewer/test/app-hub-threads.test.js`, `viewer/test/app-threads.spec.js`, `viewer/test/app-asides.spec.js`, `viewer/test/app-thread-list.test.js`, `viewer/test/firefox-specs.js`.

## Flow

The sub-lead decomposes the Spec into PLAN's Implementation Tasks, posts build counts on dispatch and acceptance, and marks an accepted task done in the table. After verifying starts, it posts verify progress instead (`protocol/app/sub-lead.md:73`, `:151`, `:203`; `protocol/templates/PLAN.md:122`). The lead posts build progress for small fixes, which have no plan, review progress for reviewers, and repeats the current fields while a user choice is pending (`protocol/app/lead.md:201`, `:405`, `:536`).

```text
PLAN task rows -> sub-lead dispatch / accept -> progress counts
small fix -> lead progress counts
progress JSON -> validate -> replace pin -> chat poll -> pin and chat copies
PLAN.md -> document endpoint -> Markdown content
```

The shared validator accepts only defined fields, checks role and stage-specific counts, and has no task list field; the hub validates again, marks the previous progress card replaced and stores a new singleton pin (`viewer/app/card.js:46`, `:145`, `:229`, `:250`; `viewer/app/cards.js:16`, `:68`, `:118`, `:135`). Chat returns unreplaced cards and pins (`viewer/app/chat.js:82`, `:164`). The thread renders the same progress card in both pin and conversation; build shows counts and up to 24 segments, review/verify use stage words (`viewer/pages/thread.js:986`, `:1068`, `:1628`, `:2000`). The list endpoint projects only a stage for small fixes without a slug, while planned threads use plan status; peer lead summaries separately format progress (`viewer/app/routes.js:865`, `viewer/pages/threads.js:67`, `viewer/app/peers.js:32`).

The pin strip is sticky, scrolls at 40dvh, and folds as a whole; its browser-local setting survives reload. Rendering rebuilds the pin when its signature changes, whereas unchanged chat entries retain their DOM nodes. Idea/deferred open flags live outside the DOM and participate in render signatures, an existing pattern for retaining state across redraws (`viewer/pages/thread.css:35`, `:49`; `viewer/pages/thread.js:60`, `:1002`, `:1009`, `:1497`, `:2035`, `:2167`). Phone rules reduce pin padding; progress wraps and its text can break anywhere (`viewer/pages/thread.css:66`, `:68`, `:341`). Assistant and project-lead conversations reject progress cards, and the popup has no dedicated progress renderer (`viewer/app/cards.js:14`, `:123`; `viewer/pages/assistant-popup.js:236`).

PLAN.md is raw Markdown, with an objective and status column per worker brief, not a structured task API (`protocol/templates/PLAN.md:122`). Local live document access checks slug, primary worktree, allowed filenames, regular file, containment and 2 MiB limit; archived and remote reads take different paths, and remote discovery caches a file list rather than task data (`viewer/app/documents.js:10`, `:14`, `:35`; `viewer/app/routes.js:1035`; `viewer/app/remote-plan.js:14`, `:25`). A small fix has no PLAN.md, so document-only task data cannot cover every build progress card (`protocol/app/lead.md:201`).

Tests cover stage validation and pin replacement, stages and folding in the browser, retained historical chat copies, and small-fix list projection (`viewer/test/app-hub-cards.test.js`, `viewer/test/app-hub-delivery.test.js`, `viewer/test/app-hub-planning.test.js`, `viewer/test/app-hub-runtime.test.js`, `viewer/test/app-hub-sessions.test.js`, `viewer/test/app-hub-threads.test.js`, `:69`; `viewer/test/app-threads.spec.js:461`, `:968`; `viewer/test/app-asides.spec.js:95`; `viewer/test/app-thread-list.test.js:48`). The thread spec also runs in Firefox (`viewer/test/firefox-specs.js:29`).

## What I did not look at

Machine transport internals, every historical plan's task formatting, or browser behavior through a running server.
