# Private entry desktop layout and guide references

Checked commit `0cfb989d70d8174991b4ba25a8f32c92e97ee8d6`.

## Findings

- GAP: mockup-thread-waiting-saved-desktop.html — The address now fits on one line, but the code and address columns still differ visibly from the approved layout. At the same 712 px card width, the approved code box is 220 px and the built box is 193 px in Chromium and 195 px in Firefox — viewer/pages/thread.css:802, approved mockup:177, and the desktop captures below.
- GAP: repo law CONTRIBUTING.md:43 — The private-entry script insertion shifted five guide source references. The guide still points to the preceding lines for the list and Files toggles, Files sheet, search input, and sort select — docs/guide/threads.md:80 and :92, viewer/pages/thread.html:19, :25, :36, :40, :87, and :96.

## Task

T6 matches the 220 px code box at the approved card width while keeping the full sign-in address readable with the default rail widths. T6 also remaps source citations to the shifted HTML elements.
