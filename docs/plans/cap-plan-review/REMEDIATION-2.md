# Remediation 2 — cap-plan-review

Checked commit `ca5fb4e0e001465690bc801872c17abd34e27afe`.

```text
GAP: S1 — Restart below the cap can ask for the same decision again after Collin has already answered a soft check-in or split offer. The hub marks the card answered before delivering the press, and restart context can arrive first. The lead’s fallback handles open cards and already-delivered responses, so it can post a replacement before the original response arrives. The isolated hub reproduced this ordering for both **Keep going** and **Keep it here** and accepted a redundant card in each case. — `protocol/app/lead.md:1448–1457`, `viewer/app/threads.js:483–505`, `viewer/app/threads.js:967–984`
```

## T6 — Preserve answered review decisions awaiting delivery

Own `protocol/app/lead.md`. Repair below-cap restart recovery for the active split, soft check-in, or review decision card when the hub marks it answered before sending the choice. Use the existing card types and preserve split precedence and the cap. Validate the targeted protocol suite and controlled Ready-free review-decision replay.
