# Verification attempt 1 remediation

Checked commit `c1b867c6d4b3464fdbaf9ee0754b86ac1001e3f8`. The verifier ran the picker and both approved validation commands. Name guard passed and the completed six-worker Playwright run reported 599 passed and 34 skipped.

## Gap

GAP: Spec 2, docked terminal controls — At 1280×220 CSS px, both Agents tabs remained reachable, but the terminal’s Full screen, Pop out, Close, and View only controls fell below the viewport. Chromium and Firefox reproduced this after shrinking a dragged dock and after reloading with its saved 588px height. The height cap left an 8px dock, with the buttons starting at y=228. [Height cap](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0fed5ee123a9-verifier/viewer/pages/views.css:464) · [Screenshot](/tmp/wc-1000/3df9ce83da8b/wc-scratch-zZHsSJ/chromium-terminal-220-reload.png) · [Browser evidence](/tmp/wc-1000/3df9ce83da8b/wc-scratch-zZHsSJ/short-reload-trial.log)

The gap is in scope. A user can make an ordinary desktop window short, and the approved Spec expressly requires the dock controls to fit after resizing or restoring a tall dock.

## T6 — Keep the terminal toolbar reachable in short desktop windows

- Preserve the normal Threads tab position and the existing terminal alignment, fullscreen behavior and narrow behavior.
- Share the desktop tab and terminal height budget so both tabs and the toolbar fit even at 1280×220.
- Preserve the tall preference through shrink, short reload and regrowth.
- Extend the focused terminal test for the new viewport in Chromium and Firefox. Remap shifted guide citations if needed.
- Own the Agents CSS, terminal drag JavaScript, targeted browser case, affected guide source citations, and task report.
