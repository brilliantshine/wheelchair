# Verification attempt 1 remediation

Checked commit `5f939d827828a9734ae66da61e64561b897365cb`. GPT 6.2 Sol ran after the requested Claude lane was unavailable. All Spec commands passed.

## Gaps as reported

GAP: S2 — A successful background grouping start leaves the previous recovery error saved. After the replacement exited, `/chat` still returned `start refused` from the earlier attempt. [Isolated reproduction](/tmp/wc-1000/f13e93a7d395/wc-scratch-dNks2l/autogroup.log) · [Background start path](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-7943d8c37ef7-verifier/viewer/app/project-lead.js:306)

GAP: S3 — A nested project saved in Settings is omitted from the path filter until it has a thread record. The lead for `/x/one` could still see `/x/one/nested/file.js` even though the app recognized `/x/one/nested` as a separate project. The same limitation reproduced at the comparison commit. [Isolated reproduction](/tmp/wc-1000/f13e93a7d395/wc-scratch-dNks2l/saved-project.log) · [Filter input](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-7943d8c37ef7-verifier/viewer/app/project-lead-actions.js:71)

GAP: S4 — `mockup-threads-phone` compresses the project headers and places the Archived divider 13 px above its position in the app. The control is centered in both captures.

GAP: S4 — Both `mockup-thread` sizes show a 62 px composer box. The app box is 70 px, placing the divider 8 px higher at both sizes.

GAP: S4 — `mockup-popup-desktop` omits the visible Usage page controls and question answer field behind the pop-up. The app shows Open in terminal, Verification, Agents, and Export above the question.

GAP: S4 — `mockup-settings-phone` puts the Assistant launcher 24 px from the bottom. The app puts it 92 px from the bottom. The launcher on `mockup-thread-phone` also sits 15 px lower than in the app.

## Tasks

| Task | Scope | Validation |
|---|---|---|
| R1 | Clear the saved recovery error after a successful background grouping start and keep affected guide references current. | Project lead Node tests. |
| R2 | Include saved project paths without threads, preserving longest ownership and project identity. | Project lead Node tests and dedicated saved-path regression. |
| R3 | Reconcile the four visual findings in the mockup records. | Isolated screenshots at the approved sizes and S4 browser command. |

## Dispatch

Claude had no available account until December 7 and Antigravity had no available account until December 8. The waiting dispatches had no running worker or worktree. They were stopped. GPT already implemented recovery and supplied the committed filter regression tests. All three remediation workers are running on the available Standard GPT-6.1 Terra lane. The mockup task is confined to the approved design records.

| Task | Session | Ownership | Review |
|---|---|---|---|
| R1 | `wc-7943d8c37ef7-worker-14` | `viewer/app/project-lead.js`, `viewer/test/project-lead.test.js`, affected guide citations | tricky |
| R2 | `wc-7943d8c37ef7-worker-15` | `viewer/app/project-lead-actions.js`, new dedicated Node regression for known paths | tricky |
| R3 | `wc-7943d8c37ef7-worker-16` | five approved HTML artifacts cited in the four visual gaps | tricky |

- R1 accepted (band: self). The shared start-error handler now runs after a background grouping start. The existing slot-waiting behavior and grouping failure paths remain covered. The regression uses the recovery fixture and chat API, and direct rerun passed 105 Node tests. Four guide citations were updated for shifted lines.
- R2 accepted (band: self). Saved folder registrations participate in path ownership before they have threads. The test uses the verifier reproduction and confirms allowed paths take precedence regardless of discovery order. The worker branch passed 80 Node tests. Integration limits the additional discovery to registrations because thread paths are already classified, and both the dedicated test and original reproduction passed after that adjustment.
- R3 accepted (band: self, five approved artifact endpoints reviewed). The Threads phone group headings use the measured height and spacing. The lead conversation mockups match the measured composer height, and the phone launcher offsets match in both conversation and Settings. The desktop pop-up has the background Usage controls, question, answer field and disabled Send answer button. A final isolated capture measured the field at [351, 507.61, 508, 59] in the mockup and [351, 506.92, 507.8, 58.59] in the app. The Settings fallback wrap is within the approved scope. Independent browser rerun passed 259 tests with 2 skipped.
