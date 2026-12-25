# Remediation 2 — Choose the branch threads start from

Attempt 2 checked `c70594390` with two verifiers. GPT said FAIL. Claude said BLOCKED: its sandbox had only the
pinned commit, with no git history, `viewer/node_modules` or browser; it found no gap in what it could check.

## Gaps to fix

1. **create-tags** — S4: creating a branch with `push.followTags=true` publishes unrelated annotated tags
   reachable from the source. On a local bare remote, creating `fresh` also published the local tag
   `local-note`. `machine/lib/branches.js:59`
2. **picker-alignment** — S9: all four open-list captures indent unselected branch names to the selected
   label's text column. The mockups align unselected names with the selected row's checkmark.
   `viewer/pages/branch-picker.js:174`, `viewer/pages/branch-picker.css:15`
3. **settings-footer** — S9: the create form in Projects settings keeps the new "Repository default: main"
   footer visible, which the create mockups omit. `viewer/pages/projects.js:906`
4. **test-repositories** — repo law `CONTRIBUTING.md:115`: the new switch tests initialize fresh repositories
   per case, and the hub tests also start fresh servers per case. The law calls for shared repository templates
   and resettable harnesses. `machine/test/base-switch.test.js:30`, `:61`,
   `viewer/test/app-base-switch.test.js:44`, `viewer/test/helpers/real-machine.js:9`

All four go to R3. For gap 4 the repositories come from shared templates. The hub's switch tests keep one real
machine and hub each: the resettable harness (`allowReset`) drives a fake machine, these tests need the real one,
and they stop its server, move its remote away and reopen its state. The other tests on `setupRealMachine`
already work this way.

## Judged rare paths (Accepted Risks, `verification-2`)

- A new file staged, then deleted from disk, then an abort: its contents are lost.
- An abort after an interrupted push that landed, a collaborator's push on top and a fetch that fails right after
  GitHub answered.

## Judged not gaps

- The machine's `check` may record that an earlier push was found landed. Nothing in S7 asks for a check that
  writes nothing; remediation 1 allowed it and `machine/API.md` says so.
- **settings-grouping**, the separate box: every section of the Projects settings page has its own heading and
  box. The mockup draws the page loosely; the new section follows the page.
