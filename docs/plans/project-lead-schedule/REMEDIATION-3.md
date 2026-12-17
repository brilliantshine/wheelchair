# Remediation 3 — verification attempt 4

Checked commit: 6339fd7ace5c24c269bc2472e8afa5fb2bdb595f. Verifier: gpt-6.2-sol. Verdict: FAIL, five gaps.

## Gaps, as reported

> GAP: S5 — A scheduled run can mark a handoff finished while an open fact remains. An in-process probe with one open question returned `completed` and deleted its pending fact. The locked `finish_reached` path checks the run’s authority, then completes the handoff without checking open facts. — `viewer/app/project-lead-actions.js:397–413`, `viewer/app/project-delegation.js:426–449`

> GAP: S7–S8 — A one-off that settles after its accepted line has appeared can leave the Scheduled count and list stale and its chat title clickable. The hub removes the finished row while retaining the same notice ID. Both views reload on unseen notice IDs. The in-process probe reported zero active server rows, a still-linked title, and zero new fetches at settlement. — `viewer/app/project-schedule.js:99–130`, `viewer/pages/project-schedule.js:499–508`

> GAP: Remediation 2 — At 320px with an open aside, the chip wraps onto a line of its own. Its dropdown is still right-aligned to the narrow chip wrapper and is 90vw wide, so it opens off the left edge. R2 1–4 use a header without an aside. — `viewer/pages/project-schedule.css:47–55`, `viewer/pages/thread.css:470,517`, `viewer/test/app-project-schedule.spec.js:443`

> GAP: [phone-popup] S8 mockups — The built phone pop-up places the project lead before Assistant, adds **Open thread**, and replaces the one-line project subtitle with a two-line subtitle. The schedule-controls row begins at y=156 instead of y=140 in the agreed capture. The change and run views share that header. — `built-popup-phone.png`, `mockup-scheduled-popup-phone-v2.png`

> GAP: [change-form] S8 mockup — The built Change schedule panel adds **Local time** to the header above the existing “Times are in your local time” text. The agreed Change panel shows the time-zone text only in the body. — `built-change-phone.png`, `mockup-scheduled-change-phone-v2.png`

## Judgment

| Gap | Judgment | Why |
|---|---|---|
| S5, finishing with an open fact | Not a gap in this build; the lead was told | `finish_reached` completes a handoff without checking open facts on the comparison commit too, from chat and from thread updates. The Spec does not change it. The lead's answer about open facts was applied to `delegate`, which decides whether a finish is already met |
| S7-S8, a finished one-off stays listed | Fixed, R3 | Normal use: it happens whenever the page is open while a one-off finishes |
| Remediation 2, the asides list | Not a gap | It cannot happen. The hub refuses asides on project lead threads: `viewer/app/routes.js:1351`. A browser test with an aside saved on the record by hand showed no chip |
| Phone pop-up header | Not a gap in this build | The order, the Open thread link and the subtitle are the same on the comparison commit (`viewer/pages/assistant-popup.js`, the head and the switch). This feature did not touch them; the mockup drew the header simplified |
| Change form, Local time twice | Fixed, R3 | The agreed mockup shows it once, in the form |

## Task

### R3: refresh the list when a run settles, and name the time zone once in the form

Both fixes touch the same page file and test file, so they are one task.

1. A run's "sent" line carries `settled`. The page and the pop-up reload the list when a line appears and again when it settles. Line ids do not change.
2. While the Change form is open, the panel header shows only its close button. The form still names the zone.

Tests, in `viewer/test/app-project-schedule.spec.js`, each seen to fail without its fix:

1. `R3 1. a one-off leaves the open page as soon as its run settles, with no reload`: a real hub run, on the page and in the pop-up.
2. `R3 2. the change form names the time zone once`.

Task id: R3.
