---
slug: private-entry-button
status: ready-for-review
created: 2026-12-06
---

# Open private entry from its card

**Idea:** [IDEA.md](IDEA.md). **Current behavior:** [MAP.md](MAP.md).

## Open Questions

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
| 6 | Use the saved, missing, and setup or edit designs below. | Collin approved the four reviewed mockups at commit `4de0a1172`. | user |

## Spec

### Mockups

| File | Screen and state | Size |
|------|------------------|------|
| [mockup-thread-waiting-saved-mobile.html](artifacts/mockup-thread-waiting-saved-mobile.html) | Phone, waiting with saved address | 390 × 844 |
| [mockup-thread-no-address-mobile.html](artifacts/mockup-thread-no-address-mobile.html) | Phone, waiting without saved address | 390 × 844 |
| [mockup-thread-setup-edit-mobile.html](artifacts/mockup-thread-setup-edit-mobile.html) | Phone, address form | 390 × 844 |
| [mockup-thread-waiting-saved-desktop.html](artifacts/mockup-thread-waiting-saved-desktop.html) | Desktop, waiting with saved address | 1280 × 900 |

### Card behavior

- On an active waiting card with a code and a machine, use the recorded machine key already attached to the private request. Match it exactly, with no default, display-name inference, or fallback to the current thread machine. Older waiting cards carrying that key use the same lookup. Missing identity keeps existing copy and bookmark guidance but hides enrollment and open actions. Withdrawn, cancelling, expired, archived, frozen, unavailable, and exported historical requests have no enrollment or open action.
- With a saved address, display the canonical HTTPS origin separately from the approved API destination and use it as the **Open private entry** target. Open the root page in a separate tab with `noopener noreferrer`. Keep **Copy request code** as a separate action. No code, session token, or other request metadata goes in the URL. Preserve existing request actions, status, and warning behavior.
- With no saved address, show **Set up private entry** and the existing copy and bookmark fallback. Edit and setup expose the same inline form. The machine label and browser-only scope are visible. Start setup empty and prefill edits only from the current verified enrollment. Save updates the applicable cards immediately, Cancel leaves storage untouched, and Remove clears only that machine's address. Focus and keyboard behavior should make the form usable during normal card refreshes, without losing typed input or applying changes to another card.

### Browser storage and validation

- Save the address in browser storage scoped to the Wheelchair app origin and exact recorded machine key. The browser must explicitly save every new or replacement address from administrator setup. Do not infer or fetch it from machine or hub metadata, the API destination, assistant text, or the request. Never send the saved address back to the hub. Revalidate stored addresses before use. Treat missing, corrupt or unavailable storage as no saved address, retain the existing fallback, and show a local error if saving or removing fails.
- Accept a complete HTTPS origin consisting of a hostname and optional port, with an optional root slash. Reject credentials, non-root paths, queries, fragments, internal whitespace, and malformed input. Display the same normalized hostname and port the browser will open. Accept custom HTTPS ports. Open only the normalized origin's root. This depends on a trusted app page and the owner's independently verified address. Store no credentials in this enrollment.
- Update the private entry guide and index, admin setup guide, and lead card guidance. Explain where the address comes from, per-browser enrollment, and the trusted bookmark fallback. Note the superseding link design at the original private-secret-entry plan's bookmark-only decision. Neither the broker nor its installer needs a change for existing installs to use the button.

### Validation

- Extend `viewer/test/app-private-secret-card.spec.js` to cover saving, navigation target and code separation, reloading, editing, removing, per-machine and per-browser isolation, invalid inputs and storage, old waiting cards, terminal states, and copy or bookmark fallback. Check that API and card-provided URLs never become a target. Run `npm --prefix viewer run test:browser -- test/app-private-secret-card.spec.js` in the existing Chromium and Firefox projects.
- Run `node --test viewer/test/app-private-secret-card.test.js viewer/test/app-private-secret-integration.test.js` to verify admission and delivery still work through the existing path.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 0:** n/a (first round, whole Spec in scope).

Intent review complete with no findings. Mechanics review pending.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
