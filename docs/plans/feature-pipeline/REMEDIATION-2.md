# Remediation 2

Checked commit `ff8ebfbec26f2836831a09624da97a5ec3f20eca`. Both Remediation 1 items passed.

## Verifier gap

GAP: Crowded mockups and thread-card links — The shared `.waiting` rule centers and shrinks the link inside short waiting cards. At 390 × 844, “Show internal subagents on Agents” starts 56.5 px from the card edge versus 12 px in the approved mockup. The link spans 243 px of the 334 px card, and a tap 10 px inside the edge misses it. The inset also appears in both crowded desktop states. [CSS](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-f02f12e21c05-verifier-2/viewer/pages/app.css:243) · [Built card](/tmp/wc-1000/390c1b11b768/wc-scratch-6KtSNp/waiting-card/built.png) · [Mockup card](/tmp/wc-1000/390c1b11b768/wc-scratch-6KtSNp/waiting-card/reference.png) · [Hit-test log](/tmp/wc-1000/390c1b11b768/wc-scratch-6KtSNp/waiting-card.log)

## T7 — Waiting card link area

Restore the original full-width thread-link hit area on a waiting feature card. The pipeline adds .waiting to .v-card.feature for its warning border, but the global .waiting in viewer/pages/app.css:243 sets align-items:center. A short waiting link then shrinks to its content, leaving unlinked areas on both sides and moving its text away from the reference inset. The verifier measured a 243 px link inside a 334 px card with a 56.5 px title inset rather than 12 px. Explicitly stretch the cross axis in the existing .v-card.feature.waiting rule in viewer/pages/views.css, retaining the warning tokens and matching neighboring cards. Keep the CSS line count stable for guide references. Add a concise regression assertion in the existing sparse desktop pipeline browser test using its waiting card, proving that the link reaches the card interior on a side (or its box spans the full card inner width). Ownership: viewer/pages/views.css and viewer/test/app-views.spec.js only, plus your report.
The affected cards appear in artifacts/mockup-desktop-crowded.html and artifacts/mockup-desktop-crowded-open.html (1440 x 900), artifacts/mockup-desktop-overflow.html (1024 x 768), and artifacts/mockup-phone-crowded.html and artifacts/mockup-phone-crowded-open.html (390 x 844). The Spec governs waiting data and actual controls.
Exact validation:
- npm --prefix viewer run test:browser -- app-views.spec.js -g 'sparse desktop rail'
- node --test machine/test/name-guard.test.js
- git diff --check
Show the test fails for the pre-fix CSS, restore the corrected CSS, and paste passing gate output in the report. If the same gate fails twice, stop and report rather than iterating.
List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.
