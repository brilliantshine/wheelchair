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

The thread's right column lists pictures by title under Project documents and `artifacts/`. The phone Files sheet has the same list. **Open full size** on a mockup opens the [Mockups popup](#how-do-i-get-back-to-the-mockups). The popup starts in **Use it**: wheel and pinch over the mockup do not move or zoom the popup. Use the zoom buttons or the empty canvas around it, or choose **Move** to drag, wheel and pinch over the mockup. Hold Space and drag on desktop while placing a mark.

Images you attach and images an agent sends open in a popup over the page you are on, from the chat, the Files list, a comparison's **Open Built** button, and the assistant and project lead pop-up. Scroll or drag to move, pinch or use the controls to zoom, and **Download** saves the file. **Close**, Escape, a click outside or your browser's Back button returns you to where you were. Pressing a comparison’s Built picture, or an older image card’s picture with a mockup, opens **Built vs mockup** when both sides are available. Ctrl-click, Cmd-click or middle-click opens a new tab instead.

**Open full size** on a diagram or other artifact opens its own page with a link back to the thread. On a full-size mockup reached directly on that picture page, the wheel zooms and dragging pans. On desktop you can also hold Space and left-drag, or drag with the middle mouse button. The panel above a flow describes what the flow shows and leaves out. Drag boxes to rearrange it.

![The viewer: an explanation panel above a flow](../viewer.png)

Source: `viewer/pages/image-popup.js:15-75`, `viewer/pages/thread/files.js:283`, `viewer/pages/thread/files.js:284`, `viewer/pages/thread/files.js:294-324`, `viewer/pages/thread/cards.js:82`, `viewer/pages/thread/cards.js:106-117`, `viewer/pages/mockup-popup.js:105-114`, `viewer/pages/picture.js:21-22`, `protocol/artifacts.md:16`, `protocol/artifacts.md:101`, `protocol/artifacts.md:102`, `viewer/pages/picture-viewport.js:144`, `viewer/pages/picture-viewport.js:148-149`, `viewer/pages/picture-viewport.js:166-177`, `viewer/pages/picture-viewport.js:224-240`, `viewer/pages/picture-viewport.js:244-254`, `viewer/pages/picture-viewport.js:208-216`, `viewer/pages/picture-viewport.js:286-297`

### Can I see a screen before it is built?

Yes. For a feature that changes something visible, a designer normally makes mockups during planning. A trivial visible part may be skipped, and planning stays open until you agree. From the designer's first set on, mockups appear in chat as replies (see [what a mockup update changed](#how-do-i-see-what-a-mockup-update-changed)). A thread that already has older mockups keeps them in one gallery in chat, at the first mockup's place. The gallery shows the screen title, its position as N of M, and a version line. **Previous** and **Next** change the screen shown. **Open full size** and **Comment on a spot** act on that screen. Choose Comment on a spot, then click or tap a spot or drag a rectangle and send feedback. On a phone, open the mockup full size to drag an area; inline cards remain scrollable. Spot comments name the exact file shown. **Version history** lists earlier versions and offers **Return to latest**.

Source: `protocol/app/lead.md:1672-1674`, `protocol/app/lead.md:1677-1680`, `viewer/app/gallery.js:11-12`, `viewer/app/gallery.js:39`, `viewer/app/compact.js:86-100`, `viewer/pages/thread/gallery.js:25-29`, `viewer/pages/thread/gallery.js:54-59`, `viewer/pages/thread/gallery.js:45-49`, `viewer/pages/thread/gallery.js:73-92`, `viewer/pages/thread/gallery.js:100-106`, `viewer/pages/thread/cards.js:82`, `viewer/pages/thread/cards.js:106-117`, `viewer/pages/thread/cards.js:118-130`, `viewer/pages/diagram.js:124-129`, `viewer/pages/diagram.js:137`, `viewer/pages/diagram.js:214-215`, `viewer/pages/diagram.js:234-240`, `viewer/pages/diagram.js:248-254`, `viewer/pages/picture.js:107`, `viewer/pages/thread.css:673`

### How do I get back to the mockups?

The **Mockups** button in the thread header opens the current set over the thread, even when chat is far from the mockups. A preview in chat or **Open full size** opens its screen in the same popup. A reply's **Open this version** opens its set; a Files entry opens its screen. A comparison's mockup preview opens **Built vs mockup** when both sides are available. The coloured areas behind previews in chat follow your theme. The screen list is on the right on desktop and in a picker on a phone.

**One screen** starts in **Use it**: you can use simple controls and jump links within the screen. Scripts and outside links do not work. Scrolling and pinching over the picture belong to the mockup. Click outside the mockup before pressing Escape to close the popup. Choose **Move** to drag the screen; scroll or pinch to move and zoom. **Fit** shows the whole screen and **100%** shows its declared size. With the canvas focused, arrow keys pan, **+** and **−** zoom, **0** fits and **1** returns to actual size. **Comment on a spot** lets you mark a spot or area and send feedback. **Move pin** places it again without losing your text; **Place pin at center** works without a pointer.

**All screens** is offered when there is more than one screen. It opens from the header or a reply's version button. Drag to move around the set, pinch or use the zoom controls, and use **Fit** or, on wide screens, **100%**. Open a screen to see it in One screen. On a phone, swipe sideways through the screens.

**Built vs mockup** is offered when the selected screen has a built picture. The two sides move and zoom together. **Comment on mockup** marks the mockup side. If you move to a screen with nothing built while comparing, the built side says so.

**Files** offers the selected original as HTML or PNG, or opens the thread's Files list. **Close** or Escape returns you to where you opened the popup. If the original goes away, the popup marks it unavailable, keeps your unsent comment, and disables sending and downloads. A plain picture link still opens the picture page.

Source: `viewer/pages/thread/files.js:321`, `viewer/pages/thread/mockups.js:173-175`, `viewer/pages/thread/mockup-overlay.js:137-144`, `viewer/pages/mockup-popup.js:149-153`, `viewer/pages/diagram.js:182-184`, `viewer/pages/thread/gallery.js:28`, `viewer/pages/thread/mockup-overlay.js:70-99`, `viewer/pages/thread/mockup-overlay.js:149-160`, `viewer/pages/thread/mockup-overlay.js:344-359`, `viewer/pages/picture-viewport.js:66-74`, `viewer/pages/picture-viewport.js:148-151`, `viewer/pages/picture-viewport.js:280-284`, `viewer/pages/thread/mockups.js:239-246`, `viewer/pages/thread/mockups.js:267-269`, `viewer/pages/thread/gallery.js:183-199`, `viewer/pages/thread/mockup-overlay.js:400-412`, `viewer/pages/mockup-views.js:5-6`, `viewer/pages/mockup-views.js:136-155`, `viewer/pages/mockup-views.js:210-219`, `viewer/pages/mockup-views.js:260-298`, `viewer/pages/mockup-popup.js:63-72`, `viewer/pages/mockup-popup.js:87-108`, `viewer/pages/mockup-html.js:12-22`, `viewer/pages/mockup-board.js:250-265`, `viewer/pages/mockup-board.js:267-289`, `viewer/pages/mockup-split.js:41-54`, `viewer/pages/mockup-split.js:83-87`, `viewer/pages/mockup-views.js:89-116`, `viewer/pages/mockup-views.js:66-84`, `viewer/pages/diagram.js:147-166`, `viewer/pages/diagram.js:194-270`, `viewer/pages/thread.css:1072-1076`, `viewer/pages/mockup-views.css:55-57`

### How do I see what a mockup update changed?

When a designer publishes a change to the set, it arrives in chat as a reply with a short note and the screens it changed, each marked **Changed** (**New** for the first set). A publication that leaves the ordered set identical adds no visible reply. A reply that answers one of your messages links to it in its byline. One screen shows at a time, with a list of screen names to choose from; **Open full size** (which opens the popup) and **Comment on a spot** act on the selected screen and its exact file. A reply that only removed or reordered screens says so instead of showing previews. **Mockups** in the header opens **Current mockups** over the thread: every screen in the set, each labelled with the version it comes from. When the app knows which screens were in the previous set, each popup row's tooltip and accessible name say whether it changed. The visible badge shows the version. **Close** returns you to the place marked **You were here**. **Version history** shows an earlier version as it was and never changes the current set. When the lead asks you to approve, the question titled **Approve mockups** lists the exact screens and the version each comes from. Selecting a screen only previews it; the preview actions and the question's choices share a row, wrapping if needed; the choices decide approval. Approval makes that set current without adding a reply.

Source: `viewer/app/gallery.js:32-38`, `viewer/app/gallery-approval.js:73-82`, `viewer/app/gallery-approval.js:166-173`, `viewer/pages/thread/gallery.js:377-383`, `viewer/pages/thread/mockups.js:216-224`, `viewer/pages/thread/mockups.js:261-268`, `viewer/pages/thread/mockups.js:304-312`, `viewer/pages/thread/mockup-overlay.js:107-116`, `viewer/pages/thread/mockup-overlay.js:158`, `viewer/pages/thread/mockup-overlay.js:286-308`, `viewer/pages/thread/mockup-overlay.js:321`, `viewer/pages/thread/gallery.js:133`, `viewer/pages/thread/mockup-overlay.js:315`, `viewer/pages/thread/mockups.js:290-297`, `viewer/app/gallery.js:80-81`, `viewer/app/compact.js:153`, `viewer/pages/thread.css:1105-1107`, `viewer/pages/mockup-views.css:4-6`

### How do I compare a built screen with its mockup?

In a supported new build, comparison groups appear in chat when a task passes and after a planned verification attempt finishes. Select a screen in the list to see its Built image alongside its mockup; press either picture to open **Built vs mockup** when both sides are available, or comment on a spot in the mockup. **Open Mockup** opens One screen; **Open Built** opens the image popup. A missing half has an availability message, and a temporary failure can offer Retry. The status reflects the report, including any gaps or differences.

A build already started before comparison support continues to share individual screenshots with its existing behavior, including after an upgrade or restart. Comparison delivery can arrive after task merge or verification triage.

Source: `viewer/pages/thread/mockups.js:206-210`, `viewer/pages/thread/gallery.js:139-141`, `viewer/pages/thread/gallery.js:142-162`, `viewer/pages/thread/gallery.js:200-288`, `viewer/pages/thread/gallery.js:322-351`, `viewer/app/comparison-delivery.js:40-46`, `viewer/app/sessions/start.js:108-114`, `viewer/app/comparison-delivery.js:92-107`
