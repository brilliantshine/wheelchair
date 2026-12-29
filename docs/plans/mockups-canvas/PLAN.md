---
slug: mockups-canvas
status: planning
created: 2026-12-28
---

# See mockups side by side

**Idea:** `IDEA.md`. Current behaviour: `MAP.md`.

## Open Questions

### Q3: Does the popup open on one screen or on all of them?
- **Context:** it always opens on one screen today. A card names a particular screen; the header's Mockups button names none.
- **Options:** always one; all from the header button and one from a card; remember the last choice.
- **Recommendation:** all from the header button, one from a card.

### Q4: In the full view, does a drag move the picture or go to the mockup at first?
- **Context:** both need the same mouse and touch input, so there has to be a switch with a starting state.
- **Options:** start in move; start in use.
- **Recommendation:** decide with the drawn control in front of Collin.

### Q5: Overlap with fe85c7628f70 (Split up giant code files and add linting): it will later move the popup and comparison code out of viewer/pages/thread.js
- **Context:** its lead says the thread.js split is the last part of its package, has no date, and waits for the machine/service.js and viewer/app/sessions.js splits to merge. It covers the whole file and changes no behaviour. It starts from this thread's version if this merges first; otherwise the two conflict in thread.js. thread.css, mockup-popup.js and picture-viewport.js are not in its roadmap.
- **Options:** keep the plan as it is; move the popup and comparison code into their own files here; leave the thread.js parts out of this plan (they can come back later as a follow-up).
- **Recommendation:** keep the plan as it is, with new code in new files.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | A link in a mockup can replace the frame's page with another one (MAP, Security and interaction) | How to keep jumps within a mockup working while links that leave it do nothing, in Chromium and Firefox | no | |
| 2 | Built vs mockup rows that are not on the loaded chat page are missing from page data (MAP, Comparison data) | Where the popup gets the built picture that matches a gallery mockup, and what happens when several match | no | |
| 3 | The viewer holds one mounted mockup, one timer and one load (MAP, Viewport) | How many mockups can be shown at once without slowing a phone, and which are loaded | no | |
| 4 | thread.js, thread.css and other files over 1,000 lines may not grow | New code goes in new files; what must move out of thread.js and thread.css | no | |
| 5 | The unavailable text colour relies on the light background | Theme colours for that text once the background changes | no | |
| 6 | "Split up giant code files and add linting" (fe85c7628f70) may touch the same page files | Asked its lead whether it is splitting thread.js or thread.css | no | It will split thread.js later: promoted to Q5 |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan thoroughly | Collin's choice on the planning card | user |
| 2 | Scripts stay blocked in mockups; links, hover and simple controls are what the full view enables | In the confirmed IDEA.md | user |
| 3 | Clicking a small mockup preview in the chat opens that mockup in the full view; the preview itself no longer takes clicks | Things in the preview are too small to hit (card 84276bad-ba95-4e4d-d415-fbc0ec46b3e8) | user |
| 4 | On a computer, all screens show on a pan and zoom canvas, in rows. The sideways-scrolling row is dropped there; a phone keeps the sideways swipe | The whole set is visible at once (card c729b477-569a-e7a6-7289-73e6a4484972) | user |
| 5 | The mockups are agreed. Question d8cbf385-68c3-4604-b02a-c454af3287ec, group ga-f002e47b-ba4d-47b6-8be4-a3cb476396fc. Files, in order, all under docs/plans/mockups-canvas/artifacts/: mockup-all-canvas-v2.html "All screens on a canvas" 1440x900 (a01da065-ad3b-4b4b-b088-bc5d9c14e3f4); mockup-all-phone.html "All screens on a phone" 390x844 (35c857ce-21e6-4a76-a42b-2766046486dd); mockup-one-use-v2.html "One screen with use mode" 1440x900 (6c446a1d-f673-4407-a17f-465ffd461444); mockup-split-desktop-v3.html "Built and mockup side by side" 1440x900 (5bf71024-bb2a-4be2-80ff-f72d66f640c2); mockup-split-phone-v2.html "Built and mockup on a phone" 390x844 (7339f43f-f1a9-4e2e-b51f-459a9a20d7a2); mockup-cards-dark-v5.html "Chat cards in dark theme" 900x1100 (abbed164-f5bc-41a8-8bc7-ce625f6cc770); mockup-cards-light-v5.html "Chat cards in light theme" 900x1100 (0235ceae-359a-4c1c-89c4-a919eb7c25a9) | Collin in chat (message 879ee275-8fc9-4019-8388-357530fc134c): "all the designs in the current mockup are good to me" | user |
| 6 | In the Approve mockups card, Open full size and the approve/change buttons share one line: Open full size on the left, the answers on the right. When the card is too narrow they wrap | Collin asked for it in the same message. Today they are two separate rows (viewer/pages/thread.css:1095,1105) | idea-change |

## Spec

Not written yet.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
