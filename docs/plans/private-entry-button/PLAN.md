---
slug: private-entry-button
status: verifying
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
| 7 | Use the same controls in the inline replacement warning and refresh the saved address across tabs. | The warning replaces the ordinary card in an active rotation. The browser shares an enrollment across tabs. | review-round-1 |
| 8 | Use a button whose activation checks the current request and saved address. | The approved appearance is preserved, and browser link actions cannot bypass those checks. | review-round-2 |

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
- With a saved address, display the canonical HTTPS origin separately from the approved API destination and use it as the **Open private entry** target. Render **Open private entry** as a button in both renderers. Only its checked activation may open the saved root page in a separate tab with `noopener noreferrer`. Do not attach a navigable link that the browser can follow without those checks. Keep **Copy request code** as a separate action. No code, session token, or other request metadata goes in the URL. Preserve existing request actions, status, and warning behavior.
- With no saved address, show **Set up private entry** and the existing copy and bookmark fallback. Edit and setup expose the same inline form. The machine label and browser-only scope are visible. Start setup empty and prefill edits only from the current verified enrollment. Save updates the applicable cards immediately, Cancel leaves storage untouched, and Remove clears only that machine's address. Focus and keyboard behavior should make the form usable during normal card refreshes, without losing typed input or applying changes to another card.

- Render the same private-entry controls for the waiting replacement request embedded in a chat exposure warning. Preserve the warning, code, copy action and dismiss behavior. A warning without an eligible request has no enrollment or open action.
- Apply the new controls only with a finite future request deadline. Close any open form and hide or disable the new controls at the displayed deadline or when the latest card data becomes ineligible, whichever happens first. Recheck the current card and deadline in Open, Save, and Remove handlers, even if chat rendering was deferred.

```mermaid
flowchart TD
  A[Private entry request arrives] --> B{Address saved for this machine?}
  B -- No --> C[Save the address from administrator setup]
  B -- Yes --> D[Press Open private entry]
  C --> D
  D --> E{Request still active and address still matches?}
  E -- Yes --> F[Open the private entry page in a new tab]
  E -- No --> G[Keep the page closed and refresh the card]
```

### Browser storage and validation

- Save the address in browser storage scoped to the Wheelchair app origin and exact recorded machine key. The browser must explicitly save every new or replacement address from administrator setup. Do not infer or fetch it from machine or hub metadata, the API destination, assistant text, or the request. Never send the saved address back to the hub. Historical `hub` and hostname keys remain separate enrollments. Show the recorded machine name in setup and document that those names each require setup if both appear. Revalidate stored addresses before use. Treat missing, corrupt or unavailable storage as no saved address, retain the existing fallback, and show a local error if saving or removing fails.
- Write only the address for the machine being edited. Refresh open cards after a local change and when another tab changes that key. Immediately before Open, re-read the saved value and cancel navigation if it differs from the address shown. Before Save or Remove, compare the current value with the one the form was opened against. If it changed, leave the newer value in place and ask the user to reopen the form.
- Accept a complete HTTPS origin consisting of a hostname and optional port, with an optional root slash. Reject credentials, non-root paths, queries, fragments, internal whitespace, and malformed input before URL parsing can normalize them away. Display the same normalized hostname and port the browser will open. Accept custom HTTPS ports. Open only the normalized origin's root. This depends on a trusted app page and the owner's independently verified address. Store no credentials in this enrollment.
- Update the private entry guide and index, admin setup guide, and lead card guidance. Explain where the address comes from, per-browser enrollment, and the trusted bookmark fallback. Show administrators where to recover the exact hostname and port from the root-managed `/etc/wheelchair-secret/config.json`, including custom ports. Note the superseding link design at the original private-secret-entry plan's bookmark-only decision. Neither the broker nor its installer needs a change for existing installs to use the button.

### Validation

- Extend `viewer/test/app-private-secret-card.spec.js` to cover saving, navigation target and code separation, reloading, editing, removing, per-machine and per-browser isolation, invalid inputs and storage, old waiting cards, terminal states, the inline replacement warning, deadline expiry with a form open, two-tab update and stale edit handling, and copy or bookmark fallback. Check that API and card-provided URLs never become a target, neither renderer exposes a navigable link that bypasses activation, and a stale rendered button cannot open an obsolete address. In both renderers, also defer the redraw and keep the saved address unchanged while the latest request becomes ineligible. Verify activation still leaves the page closed. Assert that setup, edit, and remove send neither the typed nor saved address in Wheelchair requests. Run `npm --prefix viewer run test:browser -- test/app-private-secret-card.spec.js` in the existing Chromium and Firefox projects.
- Run `node --test viewer/test/app-private-secret-card.test.js viewer/test/app-private-secret-integration.test.js` to verify admission and delivery still work through the existing path.

- Run `node --test machine/test/name-guard.test.js`, the targeted picker check for viewer page changes.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

| Two tabs submit conflicting edits for the same machine so nearly simultaneously that both compare before either writes. | The immediate comparison covers an ordinary stale form. The overlap requires concurrent writes in a narrow window, and the next card activation still checks the actual saved address. | review-round-2 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

| 1 | Verify typed and stored origins reject dot-segment paths and empty query, fragment, or userinfo delimiters before normalization. | review-round-1 |

## Review Rounds

### Round 1 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 0:** n/a (first round, whole Spec in scope).

Intent review complete with no findings. Mechanics review complete.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Blocking | The inline warning replaces the standard card for approved replacement requests. | upheld | Give it the same controls and coverage. |
| Mechanics | Major | Other tabs could keep opening or overwriting a changed address. | upheld | Refresh on storage changes, re-read on Open, and reject edits based on stale values. |
| Mechanics | Minor | The displayed deadline can pass before the hub changes the card state. | upheld | Gate controls and handlers on both the deadline and current card data. |
| Mechanics | Minor | Historical hub and hostname keys can represent the same machine. | upheld | Document separate exact-key setup when both names appear. |
| Mechanics | Minor | Owners who missed setup need a verified source for the address. | upheld | Document the protected config's hostname and port fields. |
| Mechanics | Minor | URL normalization can hide prohibited syntax. | check-once-built | Check the actual parser using typed and stored values. |

### Round 2 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 1:** Added controls in the inline replacement warning, cross-tab and stale form behavior, deadline guards, exact-key guidance, and recovery of the original HTTPS address. Also made the raw origin grammar explicit.

Intent review complete with no findings. Mechanics review complete.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | Native link actions can bypass the button's current-address and deadline checks. | upheld | Use a button that navigates only after checking in both renderers. |
| Mechanics | Major | Two tabs can compare the same value before either writes. | accepted-risk | Concurrent same-machine writes in the narrow compare-and-write window are a rare path. |
| Mechanics | Minor | Browser isolation alone would miss sending an address to Wheelchair. | upheld | Add a network assertion that addresses stay local. |

### Round 3 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 2:** Navigation can only start from a checked button activation. Added coverage for stale rendered buttons and addresses staying out of Wheelchair requests. Recorded the rare simultaneous-edit window.

Intent review complete with no findings. Mechanics review complete.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Minor | The previews use links instead of checked buttons. | upheld | Matched the markup to the Spec with the same appearance and label. |
| Mechanics | Minor | The stale-button test could miss a handler that trusts stale request data. | upheld | Test both renderers with unchanged storage and an ineligible current request. |
| Mechanics | Minor | The viewer page change selects the name-guard test. | upheld | Added the targeted command. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

| T1 | Build the private entry button and address form (tricky) | Thread page scripts, markup and styles | Standard · gemini-4-hydrogen | wc-74e64e036bed-worker | Private card browser, admission and delivery, name guard | done |
| T2 | Verify private entry on both card views (tricky) | Private secret card browser spec | Standard · gemini-4-hydrogen | wc-74e64e036bed-worker-3 | Private card browser in Chromium and Firefox | done |
| T3 | Explain how to find and save the private entry address | Private credentials guide and index, admin guide, lead guidance, original plan note | Standard · gemini-4-hydrogen | wc-74e64e036bed-worker-2 | Protocol rules and Markdown checks | done |

| T4 | Keep the private entry controls current and match the approved card appearance (tricky) | Thread page script and styles and the scoped theme hook | Standard · gemini-4-hydrogen | wc-74e64e036bed-worker-5 | Both browsers and the deadline redraw probe | done |
| T5 | Stabilize the two-tab check and update the private entry instructions (tricky) | Private card browser spec and lead card guidance | Standard · gemini-4-hydrogen | wc-74e64e036bed-worker-4 | Both browsers and protocol rules | done |

| T6 | Match the desktop layout and update the guide references (tricky) | Thread card styles and affected guide citations | Standard · gemini-4-hydrogen | wc-74e64e036bed-worker-6 | Both browsers, desktop geometry and citation checks | done |

## Log

- Build readiness checked on hearth. The machine and viewer user services are running, the thread session list is reachable, and Codex preflight passed. The approval card rechecks service version and login before accepting Start building.

- 2026-12-06 — Choice: T3, user guide: use a dedicated address-enrollment question and index entry.
- 2026-12-06 — Choice: T3, lead guidance: preserve line count for existing guide citations.
- 2026-12-06 — Choice: T3, original plan: place the superseding note after the Decision Log and keep the original decision as history.
- 2026-12-06 — T3 accepted (band: scout): reviewed the documentation diff and the original-plan note, checked the anchors and citations, and reran all 59 protocol rules tests.

- 2026-12-06 — Choice: T1, browser storage: use a machine-specific localStorage key and save the canonical origin string.
- 2026-12-06 — Choice: T1, address parser: trim outer whitespace on typed input and reject it in stored values. Validate DNS labels, standard IP literals and port syntax before using the URL parser.
- 2026-12-06 — Choice: T1, inline warning: retain the expiry line when setup is available.
- 2026-12-06 — Choice: T1, layout and input: allow the full saved address and code to fit within the existing desktop rails, match the mobile edit action order and emphasis, and restore caret position with a text input and URL keyboard.
- 2026-12-06 — T1 accepted (band: self): inspected both renderers and current-card and storage checks, captured all four isolated screens, and reran the private card, delivery and name-guard checks and the integrated browser spec.
- 2026-12-06 — Choice: T2, fixtures: keep the original no-machine fallback checks, check the assembled feature in an isolated source tree, and use the app's light theme for the comparison captures.
- 2026-12-06 — T2 accepted (band: self): reviewed the browser assertions for stale actions and request boundaries, added an explicit historical cut-off case and matching edit-form capture, and reran all 34 browser tests across Chromium and Firefox.

- 2026-12-06 — Choice: T5, two-tab fixture: wait for the new stored value in the other tab and press Enter on the focused stale form buttons.
- 2026-12-06 — Choice: T5, card guidance: retain the paragraph's line count for existing guide citations.
- 2026-12-06 — T5 accepted (band: self): reviewed fixture stability and canonical card guidance. The browser spec passed 34 tests, and I reran five Firefox repetitions and all 59 protocol rule tests.

- 2026-12-06 — Choice: T4, card appearance: use the approved primary color only in the default light theme, with a darker hover fill. Set a non-growing code box beside the address on desktop so the full hostname and port fit.
- 2026-12-06 — Choice: T4, deadline behavior: include current eligibility in the chat signature and exercise a redraw that reaches expiry before the callback runs.
- 2026-12-06 — T4 accepted (band: self): checked both renderers at the deadline with an independent browser clock probe, reviewed the four corrected screens, and reran the theme tests and the browser regression.

- 2026-12-06 — T6 accepted (band: self): confirmed five HTML citation remaps, 220 px at the approved card width in Chromium and Firefox, readable code and address at default widths, and 34 passing browser tests.
