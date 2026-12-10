# Asides, diagrams and mockups

Use a side conversation to explore an answer, and pictures to see a sequence of steps or a proposed screen.

### How do I ask about part of an answer?

Ask about part of an answer by selecting text in the lead's message. Select text in a message from the lead, the agent running your thread, and choose Ask about this, Say it simpler or Draw it. Ask about this message is a control on each message for the whole message. An aside is a separate conversation; its messages do not reach the main thread automatically.

Source: `viewer/pages/aside.js:107`, `viewer/pages/aside.js:119`, `protocol/app/aside.md:3`, `protocol/app/aside.md:17`

### What if an Antigravity aside cannot continue?

An existing aside keeps its recognized Antigravity model group when it continues. If its group cannot be recovered, Retry offers a choice before sending the next turn. The chosen model must be available on the target machine; third-party turns also need a current usable third-party quota reading.

Source: `viewer/app/asides.js:32-40`, `viewer/app/asides.js:124-135`, `viewer/app/asides.js:185-206`, `viewer/pages/aside.js:69-83`, `viewer/app/agy-admission.js:51-79`

### How do I bring an aside back to the thread?

Bring an aside back by sending a draft to the main thread. Choose **This changes my answer** to draft what you settled, edit it and send it to the main thread. Done, back to the thread closes the aside without sending its conversation.

Source: `viewer/pages/aside.js:86`, `viewer/pages/aside.js:91`, `protocol/app/aside.md:56`

### When will I see a diagram?

Once a feature has a plan directory, the lead draws or updates a proposed flow, a sequence or arrangement of steps, when a turn discusses that design. Under Settings, You, Diagrams, Ask draws only when you ask or a lead draws a proposed flow, Default draws when the arrangement itself is the answer, and High draws whenever the answer has a shape. A shape means three or more related things, a branch, or an order that matters; an answer without one gets no picture at any setting.

Source: `protocol/app/lead.md:1822`, `viewer/pages/settings.js:490`, `viewer/pages/settings.js:491`, `viewer/pages/settings.js:492`, `protocol/sensitivity.md:28`, `protocol/sensitivity.md:29`

### Where can I find pictures?

The thread's right column lists pictures by title under Project documents and `artifacts/`; the phone Files sheet has the same list. Open full size opens a picture on its own page with a link back to the thread. The panel above a flow says what it shows and leaves out; drag boxes to rearrange it. On a full-size mockup, even while commenting on a spot, pinch or use the scroll wheel or zoom buttons to zoom. Drag the background to pan; on desktop you can also hold Space and left-drag, or drag with the middle mouse button.

![The viewer: an explanation panel above a flow](../viewer.png)

Source: `viewer/pages/thread.js:1419`, `viewer/pages/thread.js:1420`, `viewer/pages/thread.js:1423-1436`, `viewer/pages/thread.js:4002`, `viewer/pages/picture.js:18`, `protocol/artifacts.md:16`, `protocol/artifacts.md:101`, `protocol/artifacts.md:102`, `viewer/pages/picture-viewport.js:105`, `viewer/pages/picture-viewport.js:109`, `viewer/pages/picture-viewport.js:110`, `viewer/pages/picture-viewport.js:125`, `viewer/pages/picture-viewport.js:160`, `viewer/pages/picture-viewport.js:180`, `viewer/pages/picture-viewport.js:197`, `viewer/pages/picture-viewport.js:226`

### Can I see a screen before it is built?

Yes. For a feature that changes something visible, a designer normally makes mockups during planning. A trivial visible part may be skipped, and planning stays open until you agree. From the designer's first set on, mockups appear in chat as replies (see [what a mockup update changed](#how-do-i-see-what-a-mockup-update-changed)). A thread that already has older mockups keeps them in one gallery in chat, at the first mockup's place. The gallery shows the screen title, its position as N of M, and a version line. **Previous** and **Next** change the screen shown. **Open full size** and **Comment on a spot** act on that screen. Choose Comment on a spot, then click or tap a spot or drag a rectangle and send feedback. On a phone, open the mockup full size to drag an area; inline cards remain scrollable. Spot comments name the exact file shown. **Version history** lists earlier versions and offers **Return to latest**.

Source: `protocol/app/lead.md:1506-1508`, `protocol/app/lead.md:1516-1519`, `viewer/app/gallery.js:9-10`, `viewer/app/gallery.js:37`, `viewer/app/compact.js:93-107`, `viewer/pages/thread.js:3041-3045`, `viewer/pages/thread.js:3070-3075`, `viewer/pages/thread.js:3061-3065`, `viewer/pages/thread.js:3089-3108`, `viewer/pages/thread.js:3116-3122`, `viewer/pages/thread.js:3992-3994`, `viewer/pages/thread.js:4004-4007`, `viewer/pages/diagram.js:98-103`, `viewer/pages/diagram.js:111`, `viewer/pages/diagram.js:175-176`, `viewer/pages/diagram.js:195-201`, `viewer/pages/diagram.js:206-212`, `viewer/pages/picture.js:103`, `viewer/pages/thread.css:592`

### How do I get back to the mockups?

Once a mockup is published, the **Mockups** button in the thread header appears on desktop and phone. It opens the full current set, **Current mockups**, over the thread at the first screen of the current version, even when the chat is far from the mockups. **Back to chat** or Escape closes it. Files still lists each mockup.

Source: `viewer/app/gallery.js:5-7`, `viewer/app/gallery.js:86-87`, `viewer/pages/thread.js:1013-1016`, `viewer/pages/thread.js:228`, `viewer/pages/thread.js:3016-3017`, `viewer/pages/thread.js:3030-3032`, `viewer/pages/thread.js:3442-3446`, `viewer/pages/thread.js:3490-3499`, `viewer/pages/thread.js:1511`, `viewer/pages/thread.js:1386-1390`, `viewer/pages/thread.js:1418-1436`

### How do I see what a mockup update changed?

When a designer publishes a change to the set, it arrives in chat as a reply with a short note and the screens it changed, each marked **Changed** (**New** for the first set). A publication that leaves the ordered set identical adds no visible reply. A reply that answers one of your messages links to it in its byline. One screen shows at a time, with a list of screen names to choose from; **Open full size** and **Comment on a spot** act on the selected screen and its exact file. A reply that only removed or reordered screens says so instead of showing previews. **Mockups** in the header opens **Current mockups** over the thread: every screen in the set, each labelled with the version it comes from. When the app knows which screens were in the previous set, it labels each screen in the revision changed or unchanged. Agreed and recovered sets show version labels alone. The same applies when the previous set is unavailable. **Back to chat** returns you to the place marked **You were here**. **Version history** shows an earlier version as it was and never changes the current set. When the lead asks you to approve, the question titled **Approve mockups** lists the exact screens and the version each comes from. Selecting a screen only previews it; the question's own Approve and Swap choices decide. Approval makes that set current without adding a reply.

Source: `viewer/app/gallery.js:30-36`, `viewer/app/gallery-approval.js:72-81`, `viewer/app/gallery-approval.js:165-172`, `viewer/pages/thread.js:3321-3327`, `viewer/pages/thread.js:3338-3346`, `viewer/pages/thread.js:3382-3389`, `viewer/pages/thread.js:3425-3426`, `viewer/pages/thread.js:3459-3465`, `viewer/pages/thread.js:3481`, `viewer/pages/thread.js:3512-3517`, `viewer/pages/thread.js:3527`, `viewer/pages/thread.js:3148`, `viewer/pages/thread.js:3521`, `viewer/pages/thread.js:3411-3418`, `viewer/app/gallery.js:78-79`, `viewer/app/compact.js:155`
