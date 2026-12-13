# Map: in-thread history search

Current worktree and origin/main: `bf1eb3150e30618012ea6a2d364c184764c3229b`. Detailed flow, boundaries and test seams: [thread history search runtime](../../maps/thread-history-search-runtime.md).

```text
search input -> authenticated public conversation projection -> matching row keys
                                                    -> surrounding row page -> focus message
```

The current chat API has no search mode. It assembles public lead transcript rows before compact projection; compact pages apply the import cutoff and renderer visibility before slicing to 50 rows (`viewer/app/routes.js:1305`, `viewer/app/chat.js:325`, `viewer/app/compact.js:83`, `viewer/app/compact.js:164`, `viewer/app/compact.js:172`). Reuse that public projection and its row keys rather than matching raw transcripts: private turns, internal messages, hidden tool steps and private results are filtered upstream (`connectors/hub-common.js:237`, `viewer/app/chat-sent.js:41`, `viewer/app/chat.js:410`, `viewer/app/chat.js:447`). The projection also has explicit imported gallery exceptions and a separate assistant notice stream, so the search scope needs a deliberate definition (`viewer/app/compact.js:109`, `viewer/app/compact.js:127`, `viewer/app/routes.js:1310`).

The parent-owned `row` page and `focusChatTarget` already open and focus an unloaded target with revision, cutoff and navigation race checks; content-derived and duplicate-suffixed keys can change after historical edits (`viewer/app/compact.js:46`, `viewer/app/compact.js:175`, `viewer/pages/thread.js:252`, `viewer/pages/thread.js:284`). Server-side row assembly still covers the whole history even though the response is bounded (`viewer/app/compact.js:114`, `viewer/app/compact.js:192`). Header controls redraw during polling and differ by viewport, while the existing sidebar search filters threads (`viewer/pages/thread.js:1050`, `viewer/pages/thread.js:1109`, `viewer/pages/thread.js:5554`, `viewer/pages/threads.js:224`).

The earlier proposal calls for visible conversation search across the current import boundary and opening a surrounding window without loading intervening rows (`891d9aa50:docs/plans/long-thread-chat/PLAN.md:45`); its phone and desktop mockups place a result panel above the chat (`4836c75ed:docs/plans/long-thread-chat/artifacts/mockup-phone-search.html:1`, `4836c75ed:docs/plans/long-thread-chat/artifacts/mockup-desktop-search.html:1`). These are prior context, not current functionality.

Relevant checks include compact projection and response tests, historical target and import-race browser tests, and responsive header tests (`viewer/test/app-chat.test.js:1279`, `viewer/test/app-chat.test.js:1990`, `viewer/test/app-chat-stability.spec.js:960`, `viewer/test/app-chat-stability.spec.js:1054`, `viewer/test/app-chat-stability.spec.js:1172`, `viewer/test/app-thread-header-menu.spec.js:38`).

Not looked at: every provider parser, machine transcript copy internals, all card renderers, or performance under a live long history.
