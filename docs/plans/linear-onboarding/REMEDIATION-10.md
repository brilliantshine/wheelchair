# Remediation 10

Verification attempt 10 on commit 2e15e1e0fb702c525039189d29eb0225e34e3b4d: GPT verifier FAIL with four gaps, Gemini verifier PASS. Both confirmed the fix from round nine. None of the four comes from a recent change.

## Gaps and how they were judged

- **project-name-ref**: S6 — An existing project can reach the approval card when its `team` is `#1`. Project names are checked workspace-wide, but the preflight skips the lookup for every `#n` reference. With fake Linear, `Existing Project` with `team: '#1'` posted a card, while the same name with `team: 'ABC'` returned the required 422. — viewer/app/linear-setup/creations.js:87, viewer/app/linear/resources.js:42
- **null-item**: S6 — A `null` entry in the creation request throws `TypeError` before item validation. Reproduced through the real lead action with fake Linear. — viewer/app/linear-setup/creations.js:45
- **decline-after-switch**: S6 — Don't create accepts and answers a card after the project changes workspaces. The browser route returned 202 after switching to the fake Other workspace, where S6 calls for 409. The press queued no Linear write. — viewer/app/linear-setup/creations.js:167, viewer/app/linear-setup/creations.js:184
- **merge-target-link**: [merge-target-link] S7 — Both approved proposal mockups show the merge destination as a blue link. The build renders the destination as muted plain text, leaving only Change item interactive. — viewer/pages/linear-setup-proposal.js:72

**merge-target-link** is a difference from an agreed mockup: fixed. **project-name-ref** and **decline-after-switch** have small consequences (a card that would have ended "Already there", and a harmless decline), but the Spec states both rules: fixed. **null-item** is malformed input the project lead does not write, and its outcome is an error either way: a rare path, recorded in Accepted Risks.

## Causes and fixes (sub-lead)

- **merge-target-link:** `linear-setup-proposal.js` built the "Into" line as one piece of text, so the destination could not be a link. It now opens the idea's thread in a new tab, like the page's other links, so an open editor keeps its text.
- **project-name-ref:** `prepareItems` in `creations.js` skipped the name check for every item under a team from the same card. That is right for states and labels, which cannot exist under a team not yet made, but a project's name is checked across the workspace. The check now runs for projects too.
- **decline-after-switch:** `press` in `creations.js` compared workspaces only inside the create branch. The workspace check now comes before both answers. Declining while signed out still works, since the Spec refuses only a changed workspace.
