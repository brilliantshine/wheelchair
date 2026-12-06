---
slug: weekly-usage-forecast
status: confirmed
mode: thorough
created: 2026-12-04
---

# Weekly usage forecast

## What we're building

Make Wheelchair's estimate of weekly usage account for downtime. A short stretch of heavy agent use should count toward the usage shown, while the warning and any forecast-based holdback should reflect how likely that pace is to continue.

## Why — the problem

A five-hour burst can make Wheelchair predict that weekly usage will run out before the next refill. People often run agents in bursts with long breaks between them. Carrying the early pace forward through every remaining hour makes the warning too sensitive.

## What good looks like

- Five hours of heavy use alone do not cause a weekly run-out warning or trigger forecast-based holdback when there is still plenty of weekly usage left.
- Sustained usage that puts the provider on track to run out before refill can still warn the user and trigger their configured holdback.
- The Usage screen still shows how much the provider reports is left, and account selection still respects current limits.

## Not doing

- Changes to the limits or refill schedules set by providers.
- Changes to which roles users can reserve capacity for.

## Constraints

- A provider-reported limit still applies even when Wheelchair has too little information to forecast weekly usage.
