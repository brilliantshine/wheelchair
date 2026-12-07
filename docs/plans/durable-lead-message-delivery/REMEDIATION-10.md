# Remediation 10 — Keep inherited queue held through a further live restart

Candidate `92479d0d63f2fb5f6efd4bc9e3de2285e5aecfb0`. Comparison `43ff7dd6a0daf6193ac13072a083ce24caee880d`. GPT confirmed the two required recovery integrations, the applied and superseded controls, all three counted restart cases and Check Once Built rows 1–3. Gemini placement fell back to GPT, and the duplicate verifier was stopped.

## Verifier findings

GAP: Decision 28, confirmed replacement — Startup preserves the inherited queue and holds the successor’s delivery while the original pane is running. But live-restarting that successor stops only the successor, then moves the original queue to a third lead without confirming the original pane stopped. The isolated reproduction returned HTTP 200 with `state: succeeded`, left the original pane running, and emptied its queue. [Failure log](/tmp/wc-1000/43a55ac3da5f/wc-scratch-Vb5Au2/restart-successor.log:3)

GAP: repo law CONTRIBUTING.md:43 — The updated Threads guide cites `sessions.js:2643` and `:2644` for missed-turn recovery. Both lines are closing braces. The recovery calls are at `:2645` and `:2646` on the checked candidate.

| Task | Fix | Acceptance |
|---|---|---|
| R10-A | Keep inherited queue on the original during live restart of a successor | Original stays live in the machine, with its held card and queue and zero submits. Confirm exact original stop and then move its queue ahead of the successor's waiting input. |
| R10-B | Correct Threads guide sources | Open both cited lines and confirm they call recovery and delivery. |
