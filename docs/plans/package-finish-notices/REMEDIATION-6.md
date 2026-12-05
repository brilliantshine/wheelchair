# Package finish notices remediation 6

Checked commit `6700e663acca866098b224259032274d4ff4b9fd`.

- GAP: repo law CONTRIBUTING.md:43 — The handoff guide’s citation stops before the ownership check that prevents a coordinator from acting on an away member — `docs/guide/handoffs.md:27` cites `viewer/app/packages.js:546–548`, but the check moved to `viewer/app/packages.js:549`.

Update the handoff guide's source range to include the package operation policy, the current roadmap membership check, and the away-member refusal. Check that the range covers the ownership guard in `viewer/app/packages.js:547-550`. No executable files changed.
