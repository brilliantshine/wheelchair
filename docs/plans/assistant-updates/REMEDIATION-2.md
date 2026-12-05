# Verification attempt 2 remediation

Checked commit `20f2b1c647d2c258abd60d4dce6b7919a00c7d92`. All four initial reproductions passed. The verifier found these two remaining gaps.

- GAP: Notice visibility — Switching from the project lead to the assistant popup can mark a newer notice as seen before the popup scrolls to the first unseen notice. Chromium and Firefox both recorded the newer ID as seen while its row was outside the viewport.
- GAP: Consultation deadline — Rare path: A consultation can be persisted after the caller receives timed_out if the deadline passes during the asynchronous file write. Holding the write after the deadline check and then releasing it left one expired entry in the saved queue.

The deadline gap remains in scope. The approved Spec requires the deadline to bound writing to the target queue, and a slow write puts it on that boundary. This is the second fix attempt for queue admission expiry.

| Task | Objective | Ownership | Validation |
|---|---|---|---|
| T14 | Check expiry at the queue file publication point | consultation.js, state.js, project-lead.test.js | Focused consultation checks |
| T15 | Count only rows visible after switching conversations | assistant-popup.js, app-assistant-popup.spec.js | Focused Chromium and Firefox checks |

| Task | Lane | Session |
|---|---|---|
| T14 | Standard GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-16 |
| T15 | Standard GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-15 |
