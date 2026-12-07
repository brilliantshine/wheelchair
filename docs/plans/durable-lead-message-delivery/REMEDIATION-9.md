# Remediation 9 — Make the confirmed-stop guidance usable

Candidate `777c88a0e144004c2988ebc325e689f5db7a94fd`. Comparison `43ff7dd6a0daf6193ac13072a083ce24caee880d`. GPT passed the delivery checks, retained counted effects and Check Once Built rows 1–3. Gemini placement fell back to GPT, and the duplicate verifier was stopped.

## Verifier findings

GAP: Spec §4, assistant and project-lead recovery guide — The guide tells users to confirm the stop in Agents after switching the lead off. Agents hides disabled assistant and project-lead threads. In an isolated Hub test, the project lead disappeared while stop was pending and stayed absent after stop was confirmed. The page cannot distinguish the two states. [Reproduction log](/tmp/wc-1000/804262c3ccae/wc-scratch-9RrlEv/guide-negative.log:2)

GAP: Spec §§2 and 4, mixed-version API documentation — The Hub and machine API docs omit decision 28’s inherited-card case. They describe legacy routes and acknowledgment of a matching clear, but omit that a delayed clear from a receipt-capable machine can leave an older Hub’s unlinked card and queue held until positive settlement or confirmed stop and replacement.

| Task | Fix | Acceptance |
|---|---|---|
| R9-A | Provide a read-only stop-confirmation indicator in Agents for disabled assistant and project leads with a queued input or permission card | Distinguish the pending stop and a positive stopped listing. An absent row does not confirm. Retain the queue and keep disabled conversations out of the tree. Check chromium and Firefox desktop and phone text. |
| R9-B | Align guides, Spec and both service APIs | Describe the approved mixed-version scope, exact stop confirmation and the available recovery controls. Preserve Settings Off and On behavior. |
