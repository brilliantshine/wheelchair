# Verification attempt 4 findings

GPT-6.2 Sol independently checked `e86bdb4f192e53598d62f24244853353321497ef`.
The configured Claude start fell back to GPT, so no second verifier started.
Both REMEDIATION-3 gaps passed, as did C1–C3 and the scripted S4 scenario.

GAP: S1 — A fresh builder waiting for provider capacity can launch after a correction returns the plan to `ready-for-review`. The initial request checks approval, but the capacity retry calls `startSession` directly. The isolated probe confirmed there was no machine session before capacity returned and a ready builder afterward, without a fresh approval. [Admission code](viewer/app/sessions.js:2438) · [Capacity retry](viewer/app/sessions.js:2783) · [Probe log](/tmp/wc-1000/4a3d15f0fdc9/wc-scratch-N3fNwX/waiting-build.log:2)

## T12 (S1), Claude Standard

Recheck the current committed approval and the associated Start building press
before launching a delegated builder that has been waiting for capacity and has
never been sent to the machine. Preserve recovery of admitted launch requests and
replacement builders already under way. Own the viewer planning/build retry code
and targeted hub fixture. Add a case that waits for capacity, commits a correction
back to review, releases capacity, and checks that no builder is launched until
a fresh approval. Run the specified viewer hub/restart/protocol gates.
