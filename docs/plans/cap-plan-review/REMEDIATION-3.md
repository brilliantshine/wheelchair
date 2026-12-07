# Remediation 3 — cap-plan-review

Checked commit `f5a404816f6727647a84e6dea6352ed6a6a55521`.

```text
GAP: S1 / Remediation 2 — A below-cap card posted before this repair can still be replaced while its answer is queued. The prior protocol posted **Keep going** and **Keep it here** without a saved intent or receipt. The new restart rule requires those records to recognize the current card, so an existing card can fall through to a fresh prompt before its original answer arrives. — `protocol/app/lead.md:1379–1384`, `protocol/app/lead.md:1469–1493`, `viewer/app/threads.js:318–335`
GAP: S1 / Remediation 2 — A single **Split it off** press can create two child threads after a restart. The lead posts the stub before committing the card-linked decision, and replay only skips decisions already committed. In the isolated hub, the original press appeared in restart history and a replayed stub post created a second child with a different thread ID. — `protocol/app/lead.md:543–553`, `protocol/app/lead.md:1480–1488`, `viewer/app/cards.js:427–429`
GAP: S1 / Remediation 2 — **Talk about it** may be committed as a transition record outside the Decision Log, but the replay rule checks only the Decision Log. If the lead stops after committing that transition and before posting the follow-up, replay can apply the same answer again instead of resuming the saved follow-up. — `protocol/app/lead.md:565–569`, `protocol/app/lead.md:1480–1493`
```

## T7 — Recover legacy decisions and resume unsettled follow-ups

Own `protocol/app/lead.md`. Repair recovery of pre-existing below-cap question and needs cards without receipts. Save the split or discussion decision before its follow-up side effect. Recover the follow-up from current plan records and restart card history. Validate the targeted suite and controlled legacy, split, and discussion traces.
