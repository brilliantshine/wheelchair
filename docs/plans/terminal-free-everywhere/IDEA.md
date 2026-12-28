---
slug: terminal-free-everywhere
status: confirmed
mode: thorough
created: 2026-12-27
---

# Agents run without terminals everywhere

The north star. Written before any design questions, confirmed by the user, then held
stable while PLAN.md churns.

## What we're building

The last step of the cutover. Wheelchair agents run without terminals by default: in every
project, in new projects and in new installs, on Linux, WSL and Mac. A thread that is already
running moves over when its lead restarts. Signing in to an account keeps its terminal.

It is round 5 of five. Rounds 1 to 4 (PRs #446, #447, #448 and #449) made it work in the
projects it is turned on for.

## Why — the problem

- Only projects that were turned on by hand run without terminals. Today that is the Wheelchair
  project on hearth.
- Everyone else, including friends who install Wheelchair, still gets the older terminal agents.

## What good looks like

- A new install or a new project runs its agents without terminals, with nothing to set up by hand.
- Existing projects switch with the update, and running threads switch when their lead restarts.
  No message or work is lost.
- Mac switches if GitHub's Mac checks pass. Those checks include a whole scripted build.
- WSL switches only after a real build has passed there.
- A problem report says why an agent without a terminal did not start, or why it stopped.
- A Mac user has a way to go back to terminals.
- What agents still lack without a terminal is settled: tool servers a person set up only for
  themselves (including Pi's own), the AIs' built-in helper agents, and Claude and Pi skills.

## Not doing

- Removing the terminal from account sign-in.
- Testing on a real Mac, or asking friends who have one to test.

## Constraints

- One request never starts two agents.
- Agents never gain more access than they have in a terminal today.
- Live tests may use any account that is already signed in, but never sign in, sign out or switch
  accounts without the user's say-so.
- This round has its own plan, pull request and OK.
