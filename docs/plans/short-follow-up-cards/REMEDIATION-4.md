# Verification 4 remediation

The independent verifier checked `453a62d4f5be54c73a8301c7113d99848990a5ed` and confirmed that the conservative legacy wording fix works on pending and answered cards. The GPT lane was retained after the requested Gemini slot also landed on GPT. The machine accepted the omission and checkpointed the eligible report `4d654193-68d7-437e-8c95-ed06a0f8a0f1`.

## Reported gaps

GAP: [phone-closed] The closed split offer uses a disabled “Send answer” control where the approved preview shows “Send,” and the card begins 34 px lower. See the closed phone captures below.

GAP: [phone-open] The expanded disclosure starts about 30 px lower and the composer starts 27 px higher, leaving less of the brief visible in the initial viewport. See the open phone captures below.

GAP: [desktop-confirmation] The answered card is 428 px wide in the live three-pane layout versus 920 px in the approved preview. Both consequences wrap, and their disabled styling is visibly dimmer. See the desktop captures below.

GAP: repo law CONTRIBUTING.md:43 — Remediation moved the private typed-answer context code and left the guide’s `Source:` reference pointing at consent-card admission — `docs/guide/stubs.md:33` cites `viewer/app/follow-through-consent.js:439–450`, while the cited behavior is now at lines 421–432.

## Triage and correction

The phone's header and composer placement, its empty-answer control, and the desktop panes and answered controls are the existing app behavior documented in Remediation 1 and confirmed in Verification 2. The approved choice order, exact scope, open and closed states, and answered state match. The disclosure body spacing correction remains present. The new measurements describe viewport position within the surrounding app chrome.

R4-1 corrects the typed-answer context reference and refreshes the neighboring references in the same guide. The revised references start at `repeatEvidence`, `freezeOffer`, and `scopedAnswerContext` respectively. This is a documentation correction. The prior validated implementation, probes and browser behavior are byte-for-byte unchanged.
