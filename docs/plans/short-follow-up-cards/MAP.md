# Map: short follow-up cards

Checked against `be105cff311f4e3129934264e79c6c69a27b378f` (origin/main). The detailed current flow and evidence are in [follow-up question cards](../../maps/follow-up-question-cards.md).

```text
review offer -> exact saved child + visible consequence -> accepted choice -> matching child
later chat   -> ordinary consent question -> accepted action -> decision-linked child
```

The narrow shared seam is question presentation: keep short option consequences and provide a separately accessible, frozen detail view on both review and follow-up confirmations. It needs a public projection derived from a validated snapshot, because the existing review snapshot is private (`viewer/app/follow-through-publication.js:13`) and both question renderers currently read only option text (`viewer/pages/thread.js:3662`, `viewer/pages/assistant-popup.js:318`). This is a possible design, not existing behavior.

The approval seam is separate and essential: a new ordinary confirmation must bind its own accepted decision to the exact same frozen fields and enforce them when creating the child. Existing ordinary consent only binds the action; `review_stub` cannot currently coexist with `consent` (`viewer/app/follow-through-consent.js:141`, `viewer/app/follow-through-consent.js:199`, `viewer/app/card.js:319`). Preserve the existing exact review checks, typed-answer classification, one-child recovery and legacy visible-consequence evidence; do not infer frozen details from a vague old card (`viewer/app/cards.js:543`, `viewer/app/cards.js:560`). Normal questions and the mockup-specific question path need their present behavior (`viewer/pages/thread.js:3642`, `viewer/pages/thread.js:3662`).

Not checked: imported external card formats, every other card surface, or runtime behavior beyond the cited source and tests.
