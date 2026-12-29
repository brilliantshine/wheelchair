# Asides, diagrams and mockups

Use a side conversation to explore an answer, and pictures to see a sequence of steps or a proposed screen.

### How do I ask about part of an answer?

Ask about part of an answer by selecting text in the lead's message. Select text in a message from the lead, the agent running your thread, and choose Ask about this, Say it simpler or Draw it. Ask about this message is a control on each message for the whole message. An aside is a separate conversation; its messages do not reach the main thread automatically.

Source: `viewer/pages/aside.js:112`, `viewer/pages/aside.js:124`, `protocol/app/aside.md:3`, `protocol/app/aside.md:17`

### What if an Antigravity aside cannot continue?

An existing aside keeps its recognized Antigravity model group when it continues. If its group cannot be recovered, Retry offers a choice before sending the next turn. The chosen model must be available on the target machine; third-party turns also need a current usable third-party quota reading. If the target confirms that the saved Antigravity model is unavailable before it accepts the turn, the aside keeps your input. Retry uses the current model for that group.

Source: `viewer/app/asides.js:32-40`, `viewer/app/asides.js:124-135`, `viewer/app/asides.js:185-206`, `viewer/app/asides.js:309-321`, `viewer/app/asides.js:445-459`, `viewer/pages/aside.js:74-88`, `viewer/app/agy-admission.js:58-90`

### How do I bring an aside back to the thread?

Bring an aside back by sending a draft to the main thread. Choose **This changes my answer** to draft what you settled, edit it and send it to the main thread. Done, back to the thread closes the aside without sending its conversation.

Source: `viewer/pages/aside.js:91`, `viewer/pages/aside.js:96`, `protocol/app/aside.md:56`

### When will I see a diagram?

Once a feature has a plan directory, the lead draws or updates a proposed flow, a sequence or arrangement of steps, when a turn discusses that design. Under Settings, You, Diagrams, Ask draws only when you ask or a lead draws a proposed flow, Default draws when the arrangement itself is the answer, and High draws whenever the answer has a shape. A shape means three or more related things, a branch, or an order that matters; an answer without one gets no picture at any setting.

Source: `protocol/app/lead.md:1979-1983`, `viewer/pages/settings.js:490`, `viewer/pages/settings.js:491`, `viewer/pages/settings.js:492`, `protocol/sensitivity.md:28`, `protocol/sensitivity.md:29`

### Where can I find pictures?

The thread's right column lists pictures by title under Project documents and `artifacts/`. The phone Files sheet has the same list. **Open full size** on a mockup opens the [Mockups popup](#how-do-i-get-back-to-the-mockups). Use the wheel or trackpad to pan. Pinch or use the zoom controls to zoom. Drag to pan while viewing the screen, or hold Space and drag on desktop while placing a mark.

Images you attach and images an agent sends open in a popup over the page you are on, from the chat, the Files list, a comparison's Built side, and the assistant and project lead pop-up. Scroll or drag to move, pinch or use the controls to zoom, and **Download** saves the file. **Close**, Escape, a click outside or your browser's Back button returns you to where you were. Ctrl-click, Cmd-click or middle-click opens a new tab instead.

**Open full size** on a diagram or other artifact opens its own page with a link back to the thread. On a full-size mockup reached directly on that picture page, the wheel zooms and dragging pans. On desktop you can also hold Space and left-drag, or drag with the middle mouse button. The panel above a flow describes what the flow shows and leaves out. Drag boxes to rearrange it.

![The viewer: an explanation panel above a flow](../viewer.png)

Source: `viewer/pages/image-popup.js:15-75`, `viewer/pages/thread.js:2257`, `viewer/pages/thread.js:2258`, `viewer/pages/thread.js:2267-2297`, `viewer/pages/thread.js:5989-5995`, `viewer/pages/mockup-popup.js:124-131`, `viewer/pages/picture.js:21-22`, `protocol/artifacts.md:16`, `protocol/artifacts.md:101`, `protocol/artifacts.md:102`, `viewer/pages/picture-viewport.js:127`, `viewer/pages/picture-viewport.js:131-132`, `viewer/pages/picture-viewport.js:149-161`, `viewer/pages/picture-viewport.js:206-222`, `viewer/pages/picture-viewport.js:226-236`, `viewer/pages/picture-viewport.js:190-198`, `viewer/pages/picture-viewport.js:261-272`

### Can I see a screen before it is built?

Yes. For a feature that changes something visible, a designer normally makes mockups during planning. A trivial visible part may be skipped, and planning stays open until you agree. From the designer's first set on, mockups appear in chat as replies (see [what a mockup update changed](#how-do-i-see-what-a-mockup-update-changed)). A thread that already has older mockups keeps them in one gallery in chat, at the first mockup's place. The gallery shows the screen title, its position as N of M, and a version line. **Previous** and **Next** change the screen shown. **Open full size** and **Comment on a spot** act on that screen. Choose Comment on a spot, then click or tap a spot or drag a rectangle and send feedback. On a phone, open the mockup full size to drag an area; inline cards remain scrollable. Spot comments name the exact file shown. **Version history** lists earlier versions and offers **Return to latest**.

Source: `protocol/app/lead.md:1672-1674`, `protocol/app/lead.md:1677-1680`, `viewer/app/gallery.js:11-12`, `viewer/app/gallery.js:39`, `viewer/app/compact.js:86-100`, `viewer/pages/thread.js:4378-4382`, `viewer/pages/thread.js:4407-4412`, `viewer/pages/thread.js:4398-4402`, `viewer/pages/thread.js:4426-4445`, `viewer/pages/thread.js:4453-4459`, `viewer/pages/thread.js:5989-5995`, `viewer/pages/thread.js:5997-6007`, `viewer/pages/diagram.js:104-109`, `viewer/pages/diagram.js:117`, `viewer/pages/diagram.js:194-195`, `viewer/pages/diagram.js:214-220`, `viewer/pages/diagram.js:228-234`, `viewer/pages/picture.js:107`, `viewer/pages/thread.css:673`

### How do I get back to the mockups?

Once a mockup is published, the **Mockups** button in the thread header appears on desktop and phone. It opens the full current set, **Current mockups**, as a popup centred over the thread at the first screen of the current version, even when the chat is far from the mockups. The popup follows your theme. A list of screens sits on the right on desktop and behind a screen picker on a phone.

**Open full size** on any mockup (a reply, an approval question, a comparison, an image's mockup half or a Files entry) opens that exact original in the same popup instead of leaving the thread. Scroll, drag or pinch to move around and zoom; **Fit** shows the whole screen and **100%** shows it at its declared size. With the canvas focused, the arrow keys pan, **+** and **−** zoom, **0** fits and **1** is actual size. **Comment on a spot** places a pin; the comment box sits under the picture, and **Move pin** places it again without losing your text. Without a pointer, **Place pin at center** drops the pin on the middle of the view. **Files** in the popup offers that original as HTML or PNG, or opens the thread's own Files list. **Close** or Escape returns you to where you opened it, and your draft in an open aside is untouched. If the original goes away, the popup marks it unavailable, keeps your unsent comment, and disables sending and downloads. Files still lists each mockup, and a plain picture link still opens the picture page.

Source: `viewer/app/gallery.js:7-9`, `viewer/app/gallery.js:88-89`, `viewer/pages/thread.js:2210-2221`, `viewer/pages/thread.js:4464`, `viewer/pages/thread.js:5995`, `viewer/pages/thread.js:5057-5075`, `viewer/pages/thread.js:5083-5123`, `viewer/pages/thread.js:5124-5240`, `viewer/pages/thread.js:5247-5308`, `viewer/pages/thread.js:5310-5350`, `viewer/pages/thread.js:5351-5465`, `viewer/pages/mockup-popup.js:21-48`, `viewer/pages/mockup-popup.js:86-98`, `viewer/pages/mockup-popup.js:179-258`, `viewer/pages/mockup-popup.js:260-280`, `viewer/pages/picture-viewport.js:55`, `viewer/pages/picture-viewport.js:86-92`, `viewer/pages/picture-viewport.js:133-134`, `viewer/pages/picture-viewport.js:151`, `viewer/pages/picture-viewport.js:255-292`, `viewer/pages/diagram.js:126-137`, `viewer/pages/diagram.js:157-166`, `viewer/pages/diagram.js:253-254`, `viewer/pages/thread.css:1142-1204`, `viewer/pages/thread.css:1235-1238`, `viewer/pages/thread.css:1253-1313`

### How do I see what a mockup update changed?

When a designer publishes a change to the set, it arrives in chat as a reply with a short note and the screens it changed, each marked **Changed** (**New** for the first set). A publication that leaves the ordered set identical adds no visible reply. A reply that answers one of your messages links to it in its byline. One screen shows at a time, with a list of screen names to choose from; **Open full size** (which opens the popup) and **Comment on a spot** act on the selected screen and its exact file. A reply that only removed or reordered screens says so instead of showing previews. **Mockups** in the header opens **Current mockups** over the thread: every screen in the set, each labelled with the version it comes from. When the app knows which screens were in the previous set, each popup row's tooltip and accessible name say whether it changed. The visible badge shows the version. **Close** returns you to the place marked **You were here**. **Version history** shows an earlier version as it was and never changes the current set. When the lead asks you to approve, the question titled **Approve mockups** lists the exact screens and the version each comes from. Selecting a screen only previews it; the question's own Approve and Swap choices decide. Approval makes that set current without adding a reply.

Source: `viewer/app/gallery.js:32-38`, `viewer/app/gallery-approval.js:73-82`, `viewer/app/gallery-approval.js:166-173`, `viewer/pages/thread.js:4918-4924`, `viewer/pages/thread.js:4935-4943`, `viewer/pages/thread.js:4980-4987`, `viewer/pages/thread.js:5023-5031`, `viewer/pages/thread.js:5159-5168`, `viewer/pages/thread.js:5210`, `viewer/pages/thread.js:5368-5390`, `viewer/pages/thread.js:5403`, `viewer/pages/thread.js:4486`, `viewer/pages/thread.js:5397`, `viewer/pages/thread.js:5009-5016`, `viewer/app/gallery.js:80-81`, `viewer/app/compact.js:153`

### How do I compare a built screen with its mockup?

In a supported new build, comparison groups appear in chat when a task passes and after a planned verification attempt finishes. Select a screen in the list to see its Built image alongside its mockup; open either at full size (the Mockup half opens in the popup), or comment on a spot in the mockup. A missing half has an availability message, and a temporary failure can offer Retry. The status reflects the report, including any gaps or differences.

A build already started before comparison support continues to share individual screenshots with its existing behavior, including after an upgrade or restart. Comparison delivery can arrive after task merge or verification triage.

Source: `viewer/pages/thread.js:4690-4698`, `viewer/pages/thread.js:4699-4721`, `viewer/pages/thread.js:4734-4823`, `viewer/pages/thread.js:4863-4892`, `viewer/app/comparison-delivery.js:40-46`, `viewer/app/sessions/start.js:108-114`, `viewer/app/comparison-delivery.js:92-107`
