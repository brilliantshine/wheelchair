# Remediation 1 — feature-packages

Verification attempt 1 checked `5501a6dd`. Comparison commit `6388cdf1e9bcff6ff04d22aa256328ea439405a7`.

## Gap list (verbatim)

GAP: S2 / S10 / `mockup-agents-desktop.html` — In the Agents tab sidebar list, a coordinator thread is rendered as an ordinary lead showing `lead_name`, project tag, and its PLAN.md stage (e.g. `Sigma`, `project`, `Idea · 1 agent` — or `Planning · 1 agent` when PLAN.md has `status: planning`) instead of showing as a package (`Coordinator` and `Package · N members` as in `mockup-agents-desktop.html`, and S2: "A coordinator thread shows as a package everywhere (S8–S10) whatever its PLAN.md `status:` says") — `viewer/pages/agents.js:159` (`entry(l)` has no `l.package_items` branch), confirmed visually comparing agents-desktop.png against mockup-agents-desktop.png.

Rare paths: none. Deferred: none (the lead said fix it).

## R1-1 — coordinator entry in the Agents list

Light, transcription. Brief: see below (also given to the worker).

In `viewer/pages/agents.js:159`, `entry(l)`: when `l.package_items` is an array, the entry shows `Coordinator` in place of `l.lead_name`, the tag `Package` in place of `l.project`, keeps `l.thread_title`, and the muted line reads `Package · <n> members` (n = `l.package_items.length`, "member" when 1) in place of the stage and agent count. The `Needs you` line is unchanged. Other leads render exactly as before. Test in `viewer/test/app-packages.spec.js`: the coordinator's entry in `.agents-sidebar` shows `Coordinator`, `Package` and `Package · 4 members` and not `Idea`, with its PLAN.md status set to `planning`; an ordinary lead's entry is unchanged. Mutation-check it.
