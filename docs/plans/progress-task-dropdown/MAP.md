# Map: progress task dropdown

The current build card contains only counts, machines and choice state: the validator rejects an added task field until its schema changes (`viewer/app/card.js:145`, `:229`, `:253`). The sub-lead updates the PLAN task table when accepting work and posts counts on dispatch and acceptance; small fixes have no plan (`protocol/app/sub-lead.md:151`, `:203`; `protocol/templates/PLAN.md:122`; `protocol/app/lead.md:201`). The alternatives therefore have different coverage: card payloads need posting rules and validation; reading PLAN requires parsing Markdown and handling absent plans, remote machines and archived threads (`viewer/app/routes.js:1035`; `viewer/app/remote-plan.js:14`).

```text
task dispatch / acceptance -> progress card -> validation -> replace pin
                                              -> chat poll -> pin + conversation card
PLAN task table -> document read -> Markdown
```

`renderCard` draws both copies; replacing a singleton gives the pin a fresh card, and `renderPinned` clears and rebuilds its DOM when its signature changes (`viewer/app/cards.js:68`; `viewer/pages/thread.js:986`, `:1628`, `:2035`, `:2167`). A dropdown needs state outside the replaced DOM and a deliberate rule for the two copies and new card IDs; `ideaOpen` and its render signatures show the existing page-level pattern (`viewer/pages/thread.js:61`, `:1002`, `:1497`, `:2173`). The whole pinned strip independently folds using localStorage; the scrollable pin list is capped at 40dvh, and progress wraps on narrow screens (`viewer/pages/thread.js:63`, `:2057`; `viewer/pages/thread.css:49`, `:66`, `:341`).

Validation, singleton and browser coverage are in `viewer/test/app-hub.test.js:39`, `:69`, and `viewer/test/app-threads.spec.js:461`, `:968`; historical chat copies are exercised in `viewer/test/app-asides.spec.js:95`. The thread spec is in the Firefox list (`viewer/test/firefox-specs.js:29`). The popup does not need a progress renderer for its current conversation types: the hub rejects those cards there (`viewer/app/cards.js:14`, `:123`; `viewer/pages/assistant-popup.js:236`). The lean thread list projects a stage, not task contents (`viewer/app/routes.js:865`; `viewer/pages/threads.js:67`).

See [progress cards](../../maps/app-review-progress.md) for the full checked flow and document access details.

## What I did not look at

Machine transport internals, all existing plan table variants, or browser behavior through a running server.
