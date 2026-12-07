# Remediation 11 — Keep failed project-lead recovery from moving the original queue

Candidate `600bd1cb55e267715f6f0088bc7fb63b73a448c7`. Comparison `43ff7dd6a0daf6193ac13072a083ce24caee880d`. GPT passed the approved mixed-version integrations, retained replay controls, counted effects, Check Once Built rows 1–3, and the final required validation commands. Gemini fell back to GPT and the duplicate was stopped.

## Verifier findings

GAP: Decision 28, confirmed replacement — When a project-lead successor exits, automatic recovery correctly refuses to restart while the original pane is still running. Its failure handler then empties the original queue and moves the waiting input to the ended successor. The isolated check reproduced the move with the original permission card still unanswered.

GAP: Spec §2, Agents stop-status scope — A disabled lead with an empty queue and a permission card answered before shutdown still gets a **Stop confirmed** banner. The status check accepts the historical card after the permission hold has cleared.

GAP: repo law CONTRIBUTING.md:43 — The Agents and models guide’s restart references shifted when the banner was added. Its citation to `agents.js:423` now points to the report summary, and `:471` points to a closing brace. The corresponding restart and error code is at `:427` and `:475`.

[Isolated reproduction](/tmp/wc-1000/a7b1cba77358/wc-scratch-DgB6JS/independent-recovery.log)

| Task | Fix | Acceptance |
|---|---|---|
| R11-A | Preserve inherited queues when project-lead starts or automatic recovery fail | Refuse replacement without original stop proof. Keep the original queue and permission card intact in the failure handler. Use the same guard for user message, automatic recovery, and auto-group start failures. |
| R11-B | Limit stop status to current recovery | Show pending and confirmed status while waiting messages or a permission hold justify it. Exclude a previously answered historical permission card and an empty queue. |
| R11-C | Correct Agents guide source positions | Verify the restart control, confirmation and error display source lines. |
