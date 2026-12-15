# Remediation 8 decision · project-lead attachments

Checked commit `71d43b9424e0531c18ab21245a4669521693dec0`. GPT returned FAIL and Gemini returned PASS. Both passed C1, the Spec gates, the earlier browser full-run failures and the checked-in Pi and Codex provider checks. The independent Pi editor probe exercised input transformations the machine double previously skipped.

## Verbatim gap

GAP: Delivered Pi attachment transcript — Pi trims leading whitespace and expands tabs when submitting pasted input. The receipt matcher requires the original payload byte for byte, so the native row can fall through to ordinary transcript parsing. A direct Send with leading spaces produced a duplicate human row and exposed the machine-local attachment path. Indented literal `[wc:role]` hid the recorded reply, and indented literal `[wc:context restart]` generated a false restart notice. A verified handoff with a tab exposed the target’s machine-local paths before and after settlement and produced two attributed rows after settlement. Both failures reproduced on cold and warm full and compact chat reads. The probe used real Hub routes and the installed Pi editor’s paste and submit code, with a machine double writing native JSONL. [Receipt match](connectors/pi/hub.js:77) · [Reproduction](/tmp/wc-1000/6939a0568b9d/wc-scratch-fbwRtA/pi-editor-probe.cjs) · [Output](/tmp/wc-1000/6939a0568b9d/wc-scratch-fbwRtA/pi-editor-probe.log)

## Reproduced on the feature branch

The same probe against the exact feature commit exited 1 in both real Hub route cases. It uses the installed Pi editor for paste and submit and a machine double writing native JSONL. Direct Send with leading indentation exposed the machine upload path and duplicated the visible user row. Indented literal control markers removed the recorded reply or produced a false context notice. A verified handoff containing a tab exposed machine-local paths on both chat routes and duplicated the attributed row after settlement. The local capture retains the output with machine paths replaced by placeholders.

- Probe copy: `verify-8-pi-editor-probe.cjs` in the build scratch directory.
- Output: `verify-8-pi-editor-probe.log` in the same directory.
- Comparison checkpoint: `pla-verify-8-checkpoint`.

## Decision

This is the same delivered attachment transcript gap first remediated in T21 and then in T22 and T23. The second remediation fixed surviving Codex and Pi receipt cases exercised with native rows from the original dispatched bytes. Pi's installed editor can transform those bytes before persisting its native row, so the same externally visible failures persist in ordinary supported usage.

Collin chose **Revise the plan** on card `8bc7e234-285e-4f48-8470-a6f2f36b3bef`. PLAN.md now includes the Pi editor behavior and requires both the direct Send and attributed handoff regressions to exercise it. T24 implements the revised requirement while retaining trusted correlation and session identity, full and compact checks, prior full-run browser rechecks, independent verification, and the full suite before publication.
