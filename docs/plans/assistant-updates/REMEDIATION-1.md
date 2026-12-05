# Verification attempt 1 remediation

Checked commit `09264495a1c307ab7b0306f404adbfcd4d6dc2d0`. The verifier's targeted commands passed, and focused fixtures found three gaps. The starter found one rollout gap while the verifier was running. Each affects normal use and goes to remediation.

- GAP: Usage-limit notices — A second pause goes unreported if delivery has resumed and the release sweep has yet to clear the previous deadline. The fixture observed a successful delivery between two limit hits and counted one notice instead of two. viewer/app/assistant-notices.js:59–61, viewer/app/sessions.js:619–625,1197–1205.
- GAP: Consultation deadline — A consultation can be written to the queue after its caller receives timed_out. The fixture held the settings lock after admission reached the save, then released it after timeout and found one persisted consultation entry. viewer/app/consultation.js:70–75, viewer/app/state.js:149–157.
- GAP: Consultation queue delivery — Dropping an expired consultation can expose an auto-group entry that should be skipped while a user decision is pending. The fixture observed the obsolete auto-group request being submitted ahead of the ordinary message. viewer/app/sessions.js:628–644.
- GAP: Startup capability — The hub persists a lead as live and starting before asking the machine to launch it. Discovery can return restart_required for that reservation. The Spec reserves this reason for sessions already started with legacy instructions. viewer/app/sessions.js:425–451,484–514; viewer/app/project-lead.js:85–94.

| Task | Objective | Ownership | Validation |
|---|---|---|---|
| T10 | Recognize a new usage pause after an accepted delivery | assistant-notices.js, app-switch.test.js | Switch and assistant Node tests |
| T11 | Check queue admission again at the durable write boundary | consultation.js, hub.js, state.js, project-lead.test.js | Consultation and protocol Node tests |
| T12 | Reapply queue validity checks after removing any stale head | sessions.js deliver, app-hub.test.js | Hub Node tests |
| T13 | Distinguish pending launch from a running legacy lead | project-lead.js, assistant.test.js | Assistant and project-lead Node tests |

| Task | Lane | Session |
|---|---|---|
| T10 | Standard GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-12 |
| T11 | Standard GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-11 |
| T12 | Standard GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-13 |
| T13 | Standard GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-14 |
