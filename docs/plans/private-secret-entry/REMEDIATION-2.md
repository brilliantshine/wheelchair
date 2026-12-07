# Verification remediation 2

Checked commit `726c40ec4484356e713d1a45a576ccd883a13d5d`. GPT reported four remaining visual gaps. Gemini reported a pass.

## Findings

- GAP: mockup-thread-request-mobile-v3.html — The blocked heading and approval badge now fit at 390 × 844. The built screen adds an export notice and author rows above the cards, and puts all three request actions on one row. v3 puts “Talk about it” on a second row. — [Built vs v3](/tmp/wc-1000/81bdf746a192/wc-scratch-Ivbr1H/shots/comparison-thread-request-mobile.png)
- GAP: mockup-thread-after-warning-mobile-v3.html — The replacement row and Copy action work. The warning omits v3’s statement that the lead left the key out of its reply, and the composer shows the typed dummy value where v3 shows “Draft paused before sending…”. — [Built vs v3](/tmp/wc-1000/81bdf746a192/wc-scratch-Ivbr1H/shots/comparison-thread-after-warning-mobile.png)
- GAP: mockup-private-entry-mobile-v3.html — The destination grid and bottom Remove control match the approved order. At 390 × 844, the built single-operation card pushes the paste form lower, and the next section’s heading is clipped beneath the removal strip. — [Built vs v3](/tmp/wc-1000/81bdf746a192/wc-scratch-Ivbr1H/shots/comparison-private-entry-mobile.png)
- GAP: mockup-private-entry-desktop-v3.html — The three panels are in the approved order. At 1280 × 900, the built approval and active-key panels extend to the viewport edge, while v3 fits all three with space below. The built approval panel also omits the explanation that approval is required before a paste field appears. — [Built vs v3](/tmp/wc-1000/81bdf746a192/wc-scratch-Ivbr1H/shots/comparison-private-entry-desktop.png)

## Work

| Gap | Task | Objective |
|---|---|---|
| 1 | T11 | Use the mobile private request card spacing, attribution and second action row from v3. Keep the existing export reason in its action menu. |
| 2 | T11 | Pause the composer with the approved placeholder, keep the safe draft, and match the explicit lead warning copy. |
| 3 | T12 | Move the mobile paste form up and keep the next heading clear of the bottom removal strip. |
| 4 | T12 | Keep the three desktop owner panels and their controls inside the viewport with room below, and explain the approval gate. |
