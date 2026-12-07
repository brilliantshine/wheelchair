# Remediation 12 — Separate a confirmed stop from a confirmed replacement

Candidate `62e3d053c54966ac2f74834f13e09d5817b403c1`. GPT passed the approved mixed-version cases, counted effects, Check Once Built rows 1–3 and the required validation commands. Gemini placement again fell back to GPT and that duplicate was stopped.

## Verifier findings

GAP: Decision 28 / R11-A — After an exact machine listing confirms the original pane stopped, a failed replacement launch answers the inherited Needs card and moves the waiting messages onto the failed session. Automatic recovery, direct message start, and auto-group cleanup all reproduced this. [Candidate log](/tmp/wc-1000/baee659f011e/wc-scratch-0Rp4sK/confirmed-candidate.log)

GAP: Spec §2 / R11-B — After a permission-only recovery shows **Stop confirmed**, turning Project leads on and then off again brings the banner back for the old answered card. The queue is empty and no new stop is underway. [Candidate log](/tmp/wc-1000/baee659f011e/wc-scratch-0Rp4sK/status-candidate.log)

| Task | Fix | Acceptance |
|---|---|---|
| R12-A | Keep the inherited permission and queue until both stop and replacement are confirmed | Record positive stop separately, preserve the original card and queue on failed launch, then close and move the intact queue on a real launch. Check ordinary start, live restart, and reconciling an already launched successor. |
| R12-B | Scope permission-only stop status to the Settings Off request | Show physical stop confirmation even while replacement is still pending. Clear the one-cycle status on enable. A second Off with an empty queue and no fresh request does not bring the old status back. |
