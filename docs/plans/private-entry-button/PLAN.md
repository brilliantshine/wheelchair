---
slug: private-entry-button
status: planning
created: 2026-12-06
---

# Open private entry from its card

**Idea:** [IDEA.md](IDEA.md). **Current behavior:** [MAP.md](MAP.md).

## Open Questions

### Agree the mockups

Review the waiting card with and without an address, and the form for saving or changing the address in this browser.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Thorough planning. | Review both the click and where it leads. | user |
| 2 | Open the enrolled private entry page from the card. | Remove the need for a separate bookmark. | user |
| 3 | Save the address once per machine in each browser. | The saved address stays on the device used to sign in. | user |
| 4 | Use browser enrollment to replace the original bookmark-only requirement for the button. | The request remains unable to supply an address. Amend the admin and card guidance. | defaulted |
| 5 | Keep handoff history informational, and render existing waiting cards from the browser's current enrollment. | Existing waiting cards already carry a machine. Handoff exports private cards as status text. See [MAP.md](MAP.md) and `viewer/app/handoff.js:71`. | defaulted |

## Spec

- For a waiting request with a usable code and machine, look up that machine's private entry HTTPS origin in this browser. Show the saved host and port alongside **Open private entry**. Keep **Copy request code** separate, and open the saved origin without placing the code in the URL. Sign-in and code entry still happen on the existing private page.
- Provide a browser-only way to save, change, and remove the address. Ask for the exact HTTPS address from administrator setup. Clearly label the machine and browser-only scope. Neither a tool's approved API host nor card text, link targets, or other request fields may prefill the address.
- Keep the copy action and explain setup or bookmark fallback when no usable address is saved. Missing machine identity must not fall back to an enrollment for another machine. Terminal and imported historical cards have no entry action.
- The browser saves one address per machine under the current app origin. This assumes the app page delivered to the browser is trusted. Browser storage isolates the saved value from changes to the hub settings file or the tool machine, but it cannot protect the UI if the app page itself is compromised. Document the trusted bookmark as an independent fallback.

### Validation

- Extend `viewer/test/app-private-secret-card.spec.js` to cover saving, reloading, changing and removing an address, isolation between machines, older waiting cards, and copy or bookmark fallback when the browser has no saved address. Check that the approved API host and any request-supplied URL cannot supply the button target. Run `npm --prefix viewer run test:browser -- test/app-private-secret-card.spec.js`.
- Run `node --test viewer/test/app-private-secret-card.test.js viewer/test/app-private-secret-integration.test.js` to verify admission and delivery still work through the existing path.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
