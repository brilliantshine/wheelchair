# Asides, diagrams and mockups

Use a side conversation to explore an answer, and pictures to see a sequence of steps or a proposed screen.

### How do I ask about part of an answer?

Ask about part of an answer by selecting text in the lead's message. Select text in a message from the lead, the agent running your thread, and choose Ask about this, Say it simpler or Draw it. Ask about this message is a control on each message for the whole message. An aside is a separate conversation; its messages do not reach the main thread automatically.

Source: `viewer/pages/aside.js:91`, `viewer/pages/aside.js:103`, `protocol/app/aside.md:3`, `protocol/app/aside.md:17`

### How do I bring an aside back to the thread?

Bring an aside back by sending a draft to the main thread. Choose **This changes my answer** to draft what you settled, edit it and send it to the main thread. Done, back to the thread closes the aside without sending its conversation.

Source: `viewer/pages/aside.js:70`, `viewer/pages/aside.js:75`, `protocol/app/aside.md:56`

### When will I see a diagram?

Once a feature has a plan directory, the lead draws or updates a proposed flow, a sequence or arrangement of steps, when a turn discusses that design. Under Settings, You, Diagrams, Ask draws only when you ask or a lead draws a proposed flow, Default draws when the arrangement itself is the answer, and High draws whenever the answer has a shape. A shape means three or more related things, a branch, or an order that matters; an answer without one gets no picture at any setting.

Source: `protocol/app/lead.md:1822`, `viewer/pages/settings.js:479`, `viewer/pages/settings.js:480`, `viewer/pages/settings.js:481`, `protocol/sensitivity.md:28`, `protocol/sensitivity.md:29`

### Where can I find pictures?

The thread's right column lists pictures by title under Project documents and `artifacts/`; the phone Files sheet has the same list. Open full size opens a picture on its own page with a link back to the thread. The panel above a flow says what it shows and leaves out; drag boxes to rearrange it. On a full-size mockup, even while commenting on a spot, pinch or use the scroll wheel or zoom buttons to zoom. Drag the background to pan; on desktop you can also hold Space and left-drag, or drag with the middle mouse button.

![The viewer: an explanation panel above a flow](../viewer.png)

Source: `viewer/pages/thread.js:1369`, `viewer/pages/thread.js:1370`, `viewer/pages/thread.js:1373-1386`, `viewer/pages/thread.js:3471`, `viewer/pages/picture.js:13`, `protocol/artifacts.md:16`, `protocol/artifacts.md:101`, `protocol/artifacts.md:102`, `viewer/pages/picture-viewport.js:105`, `viewer/pages/picture-viewport.js:109`, `viewer/pages/picture-viewport.js:110`, `viewer/pages/picture-viewport.js:125`, `viewer/pages/picture-viewport.js:160`, `viewer/pages/picture-viewport.js:180`, `viewer/pages/picture-viewport.js:197`, `viewer/pages/picture-viewport.js:226`

### Can I see a screen before it is built?

Yes. For a feature that changes something visible, a designer normally makes mockups during planning. A trivial visible part may be skipped, and planning stays open until you agree. Mockups appear in one gallery in chat, at the first mockup's place. The gallery shows the screen title, its position as N of M, and a version line. **Previous** and **Next** change the screen shown. **Open full size** and **Comment on a spot** act on that screen. Choose Comment on a spot, then click or tap a spot or drag a rectangle and send feedback. On a phone, open the mockup full size to drag an area; inline cards remain scrollable. Spot comments name the exact file shown. **Version history** lists earlier versions and offers **Return to latest**.

Source: `protocol/app/lead.md:1506-1508`, `protocol/app/lead.md:1516-1519`, `viewer/app/gallery.js:9-10`, `viewer/app/gallery.js:37`, `viewer/app/compact.js:101-105`, `viewer/pages/thread.js:2965-2969`, `viewer/pages/thread.js:2994-2999`, `viewer/pages/thread.js:2985-2989`, `viewer/pages/thread.js:3013-3032`, `viewer/pages/thread.js:3040-3046`, `viewer/pages/thread.js:3461-3463`, `viewer/pages/thread.js:3473-3476`, `viewer/pages/diagram.js:98-103`, `viewer/pages/diagram.js:111`, `viewer/pages/diagram.js:175-176`, `viewer/pages/diagram.js:195-201`, `viewer/pages/diagram.js:206-212`, `viewer/pages/picture.js:98`, `viewer/pages/thread.css:592`

### How do I get back to the mockups?

Once a mockup is published, the **Mockups** button in the thread header appears on desktop and phone. It opens the gallery at the first screen of the current version, even when the gallery is far up the chat. Files still lists each mockup.

Source: `viewer/app/gallery.js:5-7`, `viewer/app/gallery.js:86-87`, `viewer/pages/thread.js:963-966`, `viewer/pages/thread.js:210-239`, `viewer/pages/thread.js:2937-2938`, `viewer/pages/thread.js:2951-2955`, `viewer/pages/thread.js:1336-1340`, `viewer/pages/thread.js:1368-1386`

### How do I see what a mockup update changed?

A designer's update arrives in chat as a reply with a short note and only the screens that changed, each marked **Changed**. When it answers one of your messages, its byline says so and the link jumps back to that message. **Open full size** and **Comment on a spot** work on each screen as before. A reply that only removed or reordered screens says so instead of showing previews. **Mockups** in the header opens the full current set over the thread, with every screen labelled changed or unchanged since the previous version; **Back to chat** returns you to the place marked **You were here**. **Version history** shows an earlier version as it was and never changes the current set. When the lead asks you to approve, the question lists the exact screens and the version each comes from: **Approve these mockups** applies to that set only, **Swap a screen** asks the lead to change it, and approval makes the set current without adding a reply.

Source: `viewer/app/gallery.js:30-36`, `viewer/app/gallery-approval.js:71-78`
