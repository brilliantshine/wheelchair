# Remediation 7 — Antigravity usage split

Independent verification passed `1fa9c46d4352116227e3417f2bea8d37a12ee6cb`, including all five approved scenarios. The full repository run on that exact commit found the fixture failures below. The affected tests passed on comparison commit `be105cff311f4e3129934264e79c6c69a27b378f` before the behavior they characterize changed.

## Full-run findings

```text
commit 1fa9c46d4352116227e3417f2bea8d37a12ee6cb
suite viewer-browser exit 1 seconds 1315
suite viewer-node exit 1 seconds 447
suite machine exit 1 seconds 753
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 1 seconds 88
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

GAP: Spec 6, Settings browser — Minor. The saved-index reorder test still expects the legacy `Antigravity` label where Settings displays the approved `Antigravity (Gemini)` label. Preserve its checks for both saved model orders and the switched-off provider index. — `viewer/test/app-harnesses.spec.js:571`.

GAP: Spec 6, OpenRouter Settings — Minor. The old provider-map source pattern no longer matches the split selection mapping, even though OpenRouter still has its own Settings entry. Check the evaluated manifest-derived tuple and retain the existing provider metadata and default assertions. — `viewer/test/app-openrouter-settings.test.js:27`.

GAP: Spec 6, machine version-gate fixture — Minor. The Antigravity input omits the required launch model and receives a model-pool refusal before the fixture's expected worktree sentinel. Supply an explicit Gemini ID and isolated catalog result for that branch. Keep the exact Pi and Kimi version refusals. — `machine/test/char-service-branches.test.js:127`.

GAP: Spec 6, invalid connector model — Minor. The sixth connector fixture expects a malformed-file error for `Capital`; the pin command now rejects that model before writing. Assert the rejected connector, slot and model request. — `machine/test/connectors-model-roundtrip-invalid-capital-model.test.js:10`.

GAP: Spec 6, invalid connector effort — Minor. The sixth connector fixture expects a malformed-file error for the unlisted effort; the pin command now rejects that effort before writing. Assert the rejected connector, slot and effort request. — `machine/test/connectors-model-roundtrip-invalid-effort.test.js:10`.

GAP: Spec 6, missing connector default — Minor. The sixth connector fixture expects a Python lookup exception where the validation harness now reports `sixth light: missing default`. Check the diagnostic for the missing provider and slot. — `machine/test/connectors-model-roundtrip-invalid-missing-light.test.js:10`.

GAP: Spec 2 and 6, installer pin initialization — Minor. Five installer fixtures expect initial model rows at the legacy `models` path. The pin authority now initializes `models.v2`, including for Codex-only, Kimi-only and Antigravity-only installs. Assert the split file's initial content, preserve the old pin's bytes while checking its migrated value, and include `models.v2` in the real-home isolation checks. — `install/test/run.sh:321`, `:325`, `:330`, `:335`, `:394`.

The four `viewer/test/app-accounts.spec.js` lead waiting-line assertions fail in both browsers when their fixture crosses midnight. At the comparison commit, the same eight runs show the same weekday prefix where the assertions require a digit. These are baseline failures.

## Tasks

All seven fixture tasks are owned by the sub-lead. Use the isolated repository wrappers and comparison commit above. The focused commands in the next independent brief rerun every affected file.

### T53 — Settings reorder label

Own `viewer/test/app-harnesses.spec.js`. Update the label assertion for the approved Gemini entry. Reorder on phone and desktop in Chromium and Firefox and preserve checks of the saved lead and worker orders and the switched-off index.

### T54 — OpenRouter Settings selection

Own `viewer/test/app-openrouter-settings.test.js`. Evaluate the page's manifest-derived selection list and assert the OpenRouter entry, label, physical provider and Pi CLI label. Retain the existing order, review, defaults and model pin checks. Run the focused Node file.

### T55 — Machine version gate

Own `machine/test/char-service-branches.test.js`. Give the Antigravity branch an explicit Gemini ID and fixture-local unknown catalog. Preserve the exact Pi and Kimi diagnostics, their version check calls and the worktree sentinel. Run the machine fixture wrapper on this file.

### T56 — Invalid model ID

Own `machine/test/connectors-model-roundtrip-invalid-capital-model.test.js`. Run the synthetic connector roundtrip and assert that the pin command refuses `sixth light Capital` with status 2. The test must still fail if the invalid model is accepted.

### T57 — Invalid effort

Own `machine/test/connectors-model-roundtrip-invalid-effort.test.js`. Run the synthetic connector roundtrip and assert that the pin command refuses the `sixth light` request with effort `unlisted` and status 2. The test must still fail if the invalid effort is accepted.

### T58 — Missing default

Own `machine/test/connectors-model-roundtrip-invalid-missing-light.test.js`. Run the synthetic connector roundtrip and assert the missing default diagnostic for the correct provider and slot. The test must still fail if the missing default is accepted.

### T59 — Installer pin initialization

Own `install/test/run.sh`. Check the new split file on fresh single-provider installs, preserve ignored override paths, and extend the fixture's real-home sentinel to the new file. Upgrade must preserve the legacy source bytes and carry its existing pin into split storage. Run the complete installer fixture suite.
