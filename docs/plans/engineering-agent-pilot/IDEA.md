---
slug: engineering-agent-pilot
status: confirmed
mode: thorough
created: 2026-12-11
---

# A pilot for engineering advice in planning

## What we're building

Try an engineering specialist on one ordinary feature with a real choice about how to build it. The specialist compares credible approaches, recommends where the change belongs, and explains when nearby restructuring would make the feature easier to build and maintain.

## Why — the problem

Agents can deliver the requested behavior while spreading a rule across modules or making the next change harder to understand. The lead needs practical engineering advice while the design can still change.

## What good looks like

- The plan records the lead's initial approach, the specialist's recommendation, and which decisions changed and why.
- The feature passes its normal behavior checks. A fresh agent can trace where one plausible next change belongs and identify the code and tests it would touch.
- The pilot reports the evidence of any improvement and the extra planning effort. Either outcome can inform whether to keep using the specialist.

## Not doing

- A Wheelchair codebase audit or general restructuring.
- A decision to ship a permanent new agent role based on one feature.

## Constraints

- Keep the existing plan, review, build, and verify workflow and its independent checks.
- Keep the pilot to one ordinary feature.
