# Remediation 4 — Surviving Archive findings

Independent verifier checked `afbf1ea867eb3e8938f86e6c823030cdd8049ef7`. All three Check Once Built rows and the direct rejected-retry custody case passed. The independent verifier's three core Archive screenshots and the package warning screenshot were checkpointed together.

## Verifier gaps

GAP: Legacy Archive dispatch (T11 recurrence, two attempts used) — A legacy planning retirement sent a machine DELETE after confirmed Archive committed and returned HTTP 202. A separate probe showed that a late refusal from the initial legacy request still returned the old refusal instead of the confirmed operation’s pending status. — `viewer/app/threads.js:731`, `viewer/app/threads.js:805`, `viewer/app/planning.js:392`, [legacy probes](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/legacy-probe.log)

GAP: [package-warning] First-tap package warnings (T10 recurrence, two attempts used) — A coordinator warned that its only member would keep running after Archive had confirmed that member stopped. Unresolved handoff ownership kept the package item open for reconciliation and also made it count as running in the warning. — `viewer/app/packages.js:65`, `viewer/app/archive-confirmed.js:122`, [package probes](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/package-edge-probes.log)

GAP: Export dispatch — Archive committed before the prepared export push sent any bytes. The push then reached the isolated machine endpoint, and its reply caused the hub to publish the download and mark the thread handed off. — `viewer/app/handoff.js:428`, `viewer/app/machine-client.js:87`, [export probe](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/export-probe.log)

GAP: Package completion — A carried merge made the last archived member count as merged and produced a package `finished_at` stamp while an unresolved export marker still held ownership open. — `viewer/app/packages.js:57`, `viewer/app/packages.js:324`, [package probes](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/package-edge-probes.log)

GAP: Final transcript evidence — Codex transcript discovery swallowed `EACCES`. The machine returned HTTP 200 with cleanup complete, recorded “provider reported no transcript,” and dropped the session even though its final complete record remained in the source file. — `connectors/codex/machine.js:571`, `machine/lib/archive-confirmed.js:609`, [Codex probe](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/codex-probe.log)

GAP: Browser Spec — Firefox intermittently failed `header and pinned offsets stay stable across both overlays`. The initial sample was `[57, "13px", "68px"]` and changed to `[57, "57px", "112px"]` after opening the menu. The comparison file passed, including this check. Focused repeats passed 16 times on the candidate and 24 times on the comparison commit. — [Exact browser rerun](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/browser-rerun.log:291) · [Comparison file](/tmp/wc-1000/221dff3d4e68/wc-scratch-2lNInL/browser-compare.log)

## Disposition

| Task | Gap | Attempt budget and current action |
|------|-----|-----------------------------------|
| T11 | Legacy Archive dispatch | Two fixes used. Escalated to the lead for a decision. |
| T10 | First-tap package warnings | Two fixes used. Escalated to the lead for a decision. |
| T14 | Export dispatch | First fix available. Hold dispatch until the surviving-gap decision. |
| T15 | Package completion | First fix available. Hold reconciliation work until the surviving-gap decision. |
| T16 | Codex transcript discovery | First Codex discovery fix available. Hold implementation until the surviving-gap decision. |
| T17 | Browser Spec stability | A failed exact Spec test is a required fix. The comparison test did not reproduce the error. Hold implementation until the surviving-gap decision. |

The lead received the exact surviving evidence and the other four findings. Full verification has no clean independent verdict. No new fix started in this round.
