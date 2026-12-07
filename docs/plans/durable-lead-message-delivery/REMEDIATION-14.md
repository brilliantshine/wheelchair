# Remediation 14 — Firefox Project tools fixture

Failed full-run candidate: `95d455eeb434e322fe007ad691c4199508d5c02a`. Use it as the picker base. Comparison: `43ff7dd6a0daf6193ac13072a083ce24caee880d`.

Independent verification passed. The second full run passed Viewer Node, machine, and the six other non-browser suites. All earlier browser failures passed. Firefox reported one failure in `viewer/test/app-project-tools.spec.js` in “rename and delete update the saved windows list; marks on hidden entries are kept.” The renamed checkbox was absent after clicking **Keep changes**. The failure snapshot retained the editor with the new name filled and the original checkbox checked.

The test passed eight isolated repetitions on the unchanged candidate. The comparison passed 30 isolated repetitions, 80 CPU-constrained repetitions, and three Firefox runs of the entire Project tools spec. The same failure was not reproduced on the comparison, so the full-run result remains a required fix.

| Task | Fix | Acceptance |
|---|---|---|
| R14-A | Wait for the initial Windows reachability status before editing | Retain the rename, checkbox and saved-window assertions. The browser covers the same **Keep changes** action after the asynchronous status has settled. |

Retry command:

```bash
npm --prefix viewer run test:browser -- test/app-project-tools.spec.js --project=firefox -g 'rename and delete update the saved windows list' --repeat-each=12 --workers=4
```

[Full-run summary](/tmp/wc-durable-full-95d455eeb.t9Hl8i/summary.txt) · [Firefox failure](/tmp/wc-durable-full-95d455eeb.t9Hl8i/viewer-browser.log:2851) · [Candidate repeats](/tmp/wc-durable-resume.k5zWnE/project-tools-current.log) · [Comparison under load](/tmp/wc-durable-baseline.SEVgMQ/project-tools-loaded.log)
