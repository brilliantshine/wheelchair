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

Source: `protocol/app/lead.md:1821`, `viewer/pages/settings.js:479`, `viewer/pages/settings.js:480`, `viewer/pages/settings.js:481`, `protocol/sensitivity.md:28`, `protocol/sensitivity.md:29`

### Where can I find pictures?

The thread's right column lists pictures by title under Project documents and `artifacts/`; the phone Files sheet has the same list. Open full size opens a picture on its own page with a link back to the thread. The panel above a flow says what it shows and leaves out; drag boxes to rearrange it. On a full-size mockup, even while commenting on a spot, pinch or use the scroll wheel or zoom buttons to zoom. Drag the background to pan; on desktop you can also hold Space and left-drag, or drag with the middle mouse button.

![The viewer: an explanation panel above a flow](../viewer.png)

Source: `viewer/pages/thread.js:1454`, `viewer/pages/thread.js:1455`, `viewer/pages/thread.js:1458-1471`, `viewer/pages/thread.js:4261`, `viewer/pages/picture.js:19`, `protocol/artifacts.md:16`, `protocol/artifacts.md:101`, `protocol/artifacts.md:102`, `viewer/pages/picture-viewport.js:105`, `viewer/pages/picture-viewport.js:109`, `viewer/pages/picture-viewport.js:110`, `viewer/pages/picture-viewport.js:125`, `viewer/pages/picture-viewport.js:160`, `viewer/pages/picture-viewport.js:180`, `viewer/pages/picture-viewport.js:197`, `viewer/pages/picture-viewport.js:226`

### Can I see a screen before it is built?

Yes. For a feature that changes something visible, a designer normally makes mockups during planning. A trivial visible part may be skipped, and planning stays open until you agree. From the designer's first set on, mockups appear in chat as replies (see [what a mockup update changed](#how-do-i-see-what-a-mockup-update-changed)). A thread that already has older mockups keeps them in one gallery in chat, at the first mockup's place. The gallery shows the screen title, its position as N of M, and a version line. **Previous** and **Next** change the screen shown. **Open full size** and **Comment on a spot** act on that screen. Choose Comment on a spot, then click or tap a spot or drag a rectangle and send feedback. On a phone, open the mockup full size to drag an area; inline cards remain scrollable. Spot comments name the exact file shown. **Version history** lists earlier versions and offers **Return to latest**.

Source: `protocol/app/lead.md:1506-1508`, `protocol/app/lead.md:1516-1519`, `viewer/app/gallery.js:9-10`, `viewer/app/gallery.js:37`, `viewer/app/compact.js:93-107`, `viewer/pages/thread.js:3086-3090`, `viewer/pages/thread.js:3115-3120`, `viewer/pages/thread.js:3106-3110`, `viewer/pages/thread.js:3134-3153`, `viewer/pages/thread.js:3161-3167`, `viewer/pages/thread.js:4251-4253`, `viewer/pages/thread.js:4263-4266`, `viewer/pages/diagram.js:98-103`, `viewer/pages/diagram.js:111`, `viewer/pages/diagram.js:175-176`, `viewer/pages/diagram.js:195-201`, `viewer/pages/diagram.js:206-212`, `viewer/pages/picture.js:104`, `viewer/pages/thread.css:592`

### How do I get back to the mockups?

Once a mockup is published, the **Mockups** button in the thread header appears on desktop and phone. It opens the full current set, **Current mockups**, over the thread at the first screen of the current version, even when the chat is far from the mockups. **Back to chat** or Escape closes it. Files still lists each mockup.

Source: `viewer/app/gallery.js:5-7`, `viewer/app/gallery.js:86-87`, `viewer/pages/thread.js:1048-1051`, `viewer/pages/thread.js:240`, `viewer/pages/thread.js:3061-3062`, `viewer/pages/thread.js:3075-3077`, `viewer/pages/thread.js:3701-3705`, `viewer/pages/thread.js:3749-3758`, `viewer/pages/thread.js:1546`, `viewer/pages/thread.js:1421-1425`, `viewer/pages/thread.js:1453-1471`

### How do I see what a mockup update changed?

When a designer publishes a change to the set, it arrives in chat as a reply with a short note and the screens it changed, each marked **Changed** (**New** for the first set). A publication that leaves the ordered set identical adds no visible reply. A reply that answers one of your messages links to it in its byline. One screen shows at a time, with a list of screen names to choose from; **Open full size** and **Comment on a spot** act on the selected screen and its exact file. A reply that only removed or reordered screens says so instead of showing previews. **Mockups** in the header opens **Current mockups** over the thread: every screen in the set, each labelled with the version it comes from. When the app knows which screens were in the previous set, it labels each screen in the revision changed or unchanged. Agreed and recovered sets show version labels alone. The same applies when the previous set is unavailable. **Back to chat** returns you to the place marked **You were here**. **Version history** shows an earlier version as it was and never changes the current set. When the lead asks you to approve, the question titled **Approve mockups** lists the exact screens and the version each comes from. Selecting a screen only previews it; the question's own Approve and Swap choices decide. Approval makes that set current without adding a reply.

Source: `viewer/app/gallery.js:30-36`, `viewer/app/gallery-approval.js:72-81`, `viewer/app/gallery-approval.js:165-172`, `viewer/pages/thread.js:3580-3586`, `viewer/pages/thread.js:3597-3605`, `viewer/pages/thread.js:3641-3648`, `viewer/pages/thread.js:3684-3685`, `viewer/pages/thread.js:3718-3724`, `viewer/pages/thread.js:3740`, `viewer/pages/thread.js:3771-3776`, `viewer/pages/thread.js:3786`, `viewer/pages/thread.js:3193`, `viewer/pages/thread.js:3780`, `viewer/pages/thread.js:3670-3677`, `viewer/app/gallery.js:78-79`, `viewer/app/compact.js:160`

### How do I compare a built screen with its mockup?

In a supported new build, comparison groups appear in chat when a task passes and after a planned verification attempt finishes. Select a screen in the list to see its Built image alongside its mockup; open either at full size, or comment on a spot in the mockup. A missing half has an availability message, and a temporary failure can offer Retry. The status reflects the report, including any gaps or differences.

A build already started before comparison support continues to share individual screenshots with its existing behavior, including after an upgrade or restart. Comparison delivery can arrive after task merge or verification triage.

Source: `viewer/pages/thread.js:3382-3390`, `viewer/pages/thread.js:3391-3413`, `viewer/pages/thread.js:3431-3489`, `viewer/pages/thread.js:3525-3554`, `viewer/app/comparison-delivery.js:39-45`, `viewer/app/sessions.js:399-414`, `viewer/app/sessions.js:675-697`
