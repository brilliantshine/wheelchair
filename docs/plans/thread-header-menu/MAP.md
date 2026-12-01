# Map: thread header menu

Current behavior and test pointers are in [thread header actions](../../maps/thread-header-actions.md), checked against `69dc43d49aa6ba6d85d09eb05460b6cb9bb76ccc`.

```text
chat poll -> header data -> actions and confirmations -> action request -> poll
                    |
                    v
             measured header height -> sticky dead banner and pins
```

The header is rebuilt on a changed poll signature and directly on confirmation or verification changes; confirmation flags survive in JavaScript, but the DOM and focus do not have a header-specific preservation mechanism (`viewer/pages/thread.js:72-75`, `viewer/pages/thread.js:283-301`, `viewer/pages/thread.js:311-315`, `viewer/pages/thread.js:363-380`, `viewer/pages/thread.js:1887`). Menu state and focus therefore need explicit handling across those redraws. Verification is a native select with an optimistic save and a poll race guard, and export/archive each have their own confirmation and eligibility (`viewer/pages/thread.js:265-303`, `viewer/pages/thread.js:361-391`, `viewer/pages/thread.js:1941-1947`).

Phone Files is currently outside `#head`, with its own panel, count and copy-status behavior; changing its location affects both layout and existing panel tests (`viewer/pages/thread.html:32-35`, `viewer/pages/thread.js:499-512`, `viewer/pages/thread.js:708-718`, `viewer/test/app-files.spec.js:102-137`). Header height feeds sticky offsets; nav is measured separately, and mobile action ordering already differs from desktop (`viewer/pages/thread.js:1814-1825`, `viewer/pages/nav.js:106-111`, `viewer/pages/thread.css:27-43`, `viewer/pages/thread.css:260-277`). PR, badges, package/lead chips and special, stub and archived states also affect what appears (`viewer/pages/thread.js:321-328`, `viewer/pages/thread.js:349-380`).

Existing browser coverage directly targets visible header controls and will need to reflect any menu interaction: sticky positioning and links (`viewer/test/app-ui.spec.js:168-194`), verification and polling (`viewer/test/app-verification-options.spec.js:144-231`), export (`viewer/test/app-handoff.spec.js:21-52`), archive (`viewer/test/app-threads.spec.js:700-707`), Files (`viewer/test/app-files.spec.js:102-137`) and special threads (`viewer/test/app-assistant.spec.js:71-101`, `viewer/test/app-project-lead.spec.js:128`). Firefox coverage is selected by `viewer/test/firefox-specs.js:3-36`.

Not checked: server internals for these actions, unrelated thread content and tests outside the header-related searches.
