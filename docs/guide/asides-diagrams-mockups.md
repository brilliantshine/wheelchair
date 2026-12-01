# Asides, diagrams and mockups

Use a side conversation to explore an answer, and pictures to see a sequence of steps or a proposed screen.

### How do I ask about part of an answer?

Ask about part of an answer by selecting text in the lead's message. Select text in a message from the lead, the agent running your thread, and choose Ask about this, Say it simpler or Draw it. Ask about this message is a control on each message for the whole message. An aside is a separate conversation; its messages do not reach the main thread automatically.

Source: `viewer/pages/aside.js:84`, `viewer/pages/aside.js:96`, `protocol/app/aside.md:3`, `protocol/app/aside.md:16`

### How do I bring an aside back to the thread?

Bring an aside back by sending a draft to the main thread. Choose **This changes my answer** to draft what you settled, edit it and send it to the main thread. Done, back to the thread closes the aside without sending its conversation.

Source: `viewer/pages/aside.js:63`, `viewer/pages/aside.js:68`, `protocol/app/aside.md:55`

### When will I see a diagram?

Once a feature has a plan directory, the lead draws or updates a proposed flow, a sequence or arrangement of steps, when a turn discusses that design. Under Settings, You, Diagrams, Ask draws only when you ask or a lead draws a proposed flow, Default draws when the arrangement itself is the answer, and High draws whenever the answer has a shape. A shape means three or more related things, a branch, or an order that matters; an answer without one gets no picture at any setting.

Source: `protocol/app/lead.md:1189`, `viewer/pages/settings.js:478`, `viewer/pages/settings.js:479`, `viewer/pages/settings.js:480`, `protocol/sensitivity.md:28`

### Where can I find pictures?

The thread's right column lists pictures by title under Project documents and `artifacts/`; the phone panel has the same list. Open full size opens a picture on its own page with a link back to the thread. The panel above a flow says what it shows and leaves out; drag boxes to rearrange it.

![The viewer: an explanation panel above a flow](../viewer.png)

Source: `viewer/pages/thread.js:676`, `viewer/pages/thread.js:686`, `viewer/pages/thread.js:687`, `viewer/pages/thread.js:711`, `viewer/pages/thread.js:712`, `viewer/pages/thread.js:1629`, `viewer/pages/picture.js:13`, `protocol/artifacts.md:16`, `protocol/artifacts.md:101`

### Can I see a screen before it is built?

Yes. For a feature that changes something visible, a designer, an agent making proposed screen pictures called mockups, normally makes them during planning. You can give feedback, including a comment on a spot, and planning stays open until you agree. A trivial visible part may be skipped.

Source: `protocol/app/lead.md:1048`, `protocol/app/lead.md:1049`, `protocol/app/lead.md:1056`, `protocol/app/lead.md:1061`
