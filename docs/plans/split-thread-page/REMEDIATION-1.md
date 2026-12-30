# Remediation 1

Verification attempt 1 checked `49d9aa679`. Both verifiers reported FAIL. Neither found a fault in how the page behaves.

## Gaps

- **G1** (both verifiers). GAP: repo law CONTRIBUTING.md:43 — Eight guide citations still point to the old `thread.html` line numbers after the split inserted 30 lines — For example, `docs/guide/threads.md:270` cites lines 50 and 125, which now show the navigation module tag and the cards section. The cited thread-list and attachment markup moved to lines 80 and 155. Also `:122`, `:128`, `:282`, `:318`. **Fix: T7.**
- **G2.** GAP: repo law CONTRIBUTING.md:122 — The Node test uses regex to scrape frontend HTML and counts commented-out tags as live scripts — Commenting out the `stub.js` module tag still passed all three tests. `viewer/test/thread-modules.test.js:35-49`. **Fix: T8.**
- **G3.** GAP: S8 — The module test misses a cross-file read during initialization inside a `findIndex` callback — A top-level initializer in `cards.js` that reads `sendAsUser` from `messages.js` inside that callback still passed all three tests. `viewer/test/thread-modules.test.js:91-105`. **Fix: T8.**
- **G4.** GAP: S7 — The generator and independent comparison both accept a top-level effect inside an initializer — Adding `console.log` to the base `POLL_MS` initializer in a disposable clone produced a split that both scripts accepted with exit 0. `split.js:514-516`, `compare.js:603-650`. **Accepted as a rare path (lead); see PLAN.md, Accepted Risks.**

## Tasks

| Task | Gaps | Owns | Must show |
|---|---|---|---|
| T7 | G1 | `docs/guide/`, `remap-guide.js` | All eight references open on the same text as at the base; the shift is worked out from the two pages; a rerun changes nothing |
| T8 | G2, G3 | `viewer/test/thread-modules.test.js`, `viewer/test/app-popup-loader.spec.js` | The tag check reads the live page and fails for a commented-out tag; the callback of any array method counts as run while loading |
