# Remediation 6

Verification attempt 6 on commit c343fe7a90067a94d98f980567bc78ad9a561900: GPT verifier FAIL with two gaps, Gemini verifier PASS. GPT confirmed both fixes from round five.

## Gaps

- **summary-divider** (T28): [summary-divider] S7 — The summary dividers on both moving screens and the finished phone screen are visibly fainter than the approved mockups. Chromium measured #2a2f38 in the build and #3a3f48 in all three mockups. viewer/pages/linear-setup.css:74.

## Judged a rare path (Accepted Risks, round verification-6)

- **hold-mid-lookup**: S2/S4 — A quick board off/on records the pause, but a runner step already awaiting Linear can cross that hold before Resume. Releasing a held issue lookup sent one CreateIssue while the job remained paused. In a separate check, releasing the role lookup for a refused create changed the job from paused to stopped and unlocked the row. The create path uses the running state it read before the lookup, and the result save does not check the current hold. viewer/app/linear-setup/runner-rows.js:43, viewer/app/linear-setup/runner-state.js:20.
  Linear must be switched off and on again while one lookup, normally a fraction of a second, is still being answered; for the second case it must be switched off within that moment. The worst outcome is that an issue Collin had approved is created once before Resume, or that a true refusal is shown at once instead of after Resume. No second issue and no lost work.

## Tasks

### T28 — Two remaining shades on the setup page

Plan slug `linear-onboarding`, task `T28`. An independent checker found a divider fainter than its mockup. Comparing the stylesheets showed one more shade that differs. Both edits are given exactly; make these and nothing else.

#### Your files

`viewer/pages/linear-setup.css`, `viewer/test/linear-setup.spec.js`.

#### The gap, verbatim

"[summary-divider] S7 — The summary dividers on both moving screens and the finished phone screen are visibly fainter than the approved mockups. Chromium measured #2a2f38 in the build and #3a3f48 in all three mockups. viewer/pages/linear-setup.css:74."

The cause: round five changed the setup page's borders to the stronger line, but its list of elements had no divider, so this rule kept the weaker one. The setup stylesheet owns it. Put this, in your words after checking it, in the commit after a line `Cause:` and in a **Cause** section of the report.

#### The changes

1. `viewer/pages/linear-setup.css:74`: in `.linear-setup-progress hr`, change `var(--line)` to `var(--line-2)`.
2. Directly after the `.linear-setup-meta, .linear-setup-muted` rule (line 29 or so), add:
   `.linear-setup-row-copy .linear-setup-muted { color: var(--ls-editor-ink); }`
   The mockups' small text inside a row (`.sub`) is `#abb2bd`, lighter than the page's other small text (`#9da4af`). `--ls-editor-ink` is that shade already. It now serves both, so rename the property to `--ls-sub` in the file (its definition and every use).

Tests, in the existing tests of `viewer/test/linear-setup.spec.js`, each seen to fail with its change undone:

1. In "pause, edit a stopped row, real runner finish, View details across polls and scope-changed Start again", beside the progress track assertions: the first `.linear-setup-progress hr` has `border-top-color` `rgb(58, 63, 72)`. On the finished page in the same test, every `hr` has it too.
2. In "phone approval padding and editor to select spacing": the first `.linear-setup-row-copy .linear-setup-muted` has the same colour as the open editor (`color(srgb 0.670196 0.693333 0.733922)`), and `.linear-setup-meta` keeps its own.

#### Screenshots

Save the moving page at 1280×800 and 390×900, the finished page at 390×1000 and the proposal at 1280×2200 and 390×2560 with the spec's own capture run (`reports/T24.md` explains it), in a folder in your own temp folder, and give the full paths. Send your result without a `comparison` field; the sub-lead attaches them.

#### Validation (paste the summary lines)

- `node test-support/code-checks.js`
- `npm --prefix viewer run test:browser -- test/linear-setup.spec.js test/project-linear.spec.js`
