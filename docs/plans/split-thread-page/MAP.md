# Thread page split: partial map

Checked against `5083936befc89a19a4137e219c7745f2e13da4cb` (origin/main). This is incomplete and is not a basis for assigning the split.

```text
thread.html -> deferred page helpers -> thread.js -> poll -> render chat and cards
```

`thread.html` loads `thread.js` after mockup helpers and before `aside.js` (`viewer/pages/thread.html:30-47`). The script has 7,695 lines; `renderCard` spans 5465–6395 and has 836 own lines, and `renderHead` spans 1724–1928 and has 202 own lines, measured using the direct-nested-function subtraction in `test-support/code-size.js:112-140`. The enclosing IIFE has 635 own lines by the same measure. An espree and eslint-scope pass found 136 IIFE-scope `let` bindings, so the approximate count in the idea is low.

The older thread map covers changed files: comparing its checked commit `635c45f07991f31191f2ab1443b52b4ee76559d5` to the base shows substantial changes in `viewer/pages/thread.js`, `thread.html`, `thread.css` and `server.js`; its line references are not a current inventory (`docs/maps/app-thread-page.md:3-6`).

## Not checked

- Complete section ranges and sizes, and every mutable const and writer/reader/owner. The parser pass does not yet resolve alias mutations or provide a complete inventory.
- Cross-group calls, cycles, and detailed decomposition of long functions.
- All load-time side effects and order dependencies.
- Complete script globals, serving, cache and CSP behavior.
- Prior split patterns and lessons.
- Complete source-coupled tests, browser coverage, test selection, caching, lint and size documentation.
