# Cards and decisions

A card is a panel in a thread, the conversation and work for one request. It shows a decision, information or progress from the lead (the agent guiding your work) or the app.

### What happens when spoken replies reach a card?

With Spoken replies on, a new question card is read aloud with its choices, followed by **Tap a choice on screen.** Approval, Needs you, reach, permit, private credential and failed-check cards, and sudo and command cards still waiting for you, are announced as **A card needs you on screen**. Cards already waiting when the page loads, or cards that are answered, retracted or replaced, are not read. You still answer every card on screen.

Source: `viewer/pages/voice.js:598-618`, `viewer/pages/voice.js:1507-1515`, `viewer/pages/thread.js:3181-3196`, `viewer/pages/assistant-popup.js:972-989`

### What kinds of cards will I see?

Cards can ask a question, offer planning, request approval or help, show progress, or report done and check steps. The Post-verification card shows an agent trying the steps and offers **Skip**. **Your idea so far** collects your idea; the deferred list shows items saved for a follow-up or skipped in a proof of concept. You can also see pictures, diagrams, files, follow-up stubs, merged notices and lessons. A stub saves a starting point for another thread; a lesson is guidance saved for agents. A result passed between agents is not shown as a card.

Source: `viewer/pages/thread.js:5687-5694`, `protocol/app/cards.md:50`, `protocol/app/cards.md:60`, `protocol/app/cards.md:71`, `protocol/app/cards.md:77`, `protocol/app/cards.md:140`, `protocol/app/cards.md:159`, `protocol/app/cards-lead.md:33`, `protocol/app/cards-lead.md:51`, `protocol/app/cards-lead.md:276`, `protocol/app/cards-lead.md:284`, `protocol/app/cards-lead.md:350`, `protocol/app/cards-lead.md:362`

### How do I answer a question?

Press an option or type your own answer in the box under the options. You can also answer in the thread. A planning offer lets you choose **Take it into planning** or **Keep talking first**. The lead asks for confirmation before starting a fix, plan or follow-up from chat. Approve with the offered action’s button or a clear yes in that card’s text box. A go-ahead in chat sends you back to the card. A question gets an answer first. See [What if the lead ends a turn before finishing my request?](threads.md#what-if-the-lead-ends-a-turn-before-finishing-my-request)

Source: `protocol/app/cards-lead.md:77`, `protocol/app/cards-lead.md:78`, `protocol/app/cards-lead.md:81`, `protocol/app/cards-lead.md:17`, `protocol/app/lead.md:95`, `protocol/app/lead.md:111`

### How do I get back to a decision?

When the latest open decision card is out of view, tap **Jump to decision** above the message box to return to it.

Source: `viewer/pages/thread.js:6971-6982`, `viewer/pages/thread.js:326`

### What does an approval card do?

It shows the Ready check, which checks whether the machine and agent are ready to build, and any serious reviewer objections the lead declined or downgraded. Use **Talk about this** to discuss an objection. **Start building** is enabled when Ready passes; the app checks again when you press it.

Source: `protocol/app/cards-lead.md:125`, `protocol/app/cards-lead.md:126`, `protocol/app/cards-lead.md:130`, `protocol/app/cards-lead.md:131`, `protocol/app/cards-lead.md:133`

### What does Needs you mean?

**Needs you** points to work waiting for your attention, including a needs card when something is stuck or needs your decision. A lead's needs card offers **Keep going** and **Talk about it**. You can dismiss system needs cards except a permission or startup hold while its session is still held.

Source: `viewer/pages/nav.js:210`, `protocol/app/cards-lead.md:139`, `protocol/app/cards-lead.md:141`, `protocol/app/cards-lead.md:189`, `protocol/app/cards.md:84`

### What are sudo reach and permit cards?

These cards ask you to decide whether to run a root command, allow a lead to talk to a lead in another project, or allow a thread to push its fix to someone else's pull request, a proposed change for review. 

Source: `protocol/app/cards-lead.md:393`, `protocol/app/cards-lead.md:481`, `protocol/app/cards-lead.md:502`

### What does choice for you mean on the progress line?

It means a choice is waiting for you. The line also shows build, plan review or verification progress. Pinned cards stay at the top until replaced by a new card of the same kind; an approval also unpins when **Start building** is accepted or the card is retracted. Done closes its work and unpins its progress; a merge of earlier work keeps newer progress pinned; the lead can also retract it when abandoning an after-done fix.

Source: `protocol/app/cards.md:102`, `protocol/app/cards.md:98`, `protocol/app/cards.md:79`, `protocol/app/cards.md:81`, `protocol/app/cards.md:93`, `protocol/app/cards.md:94`

### Can I see which build tasks are done?

During a build, click the arrow on the progress card to see each task's status. The pinned card updates when the sub-lead commits the task table. In progress includes tasks awaiting review or checks, even after a worker stops. Done means the sub-lead accepted the task after its required checks passed.

Source: `protocol/app/cards.md:114-119`, `viewer/pages/thread.js:5539`, `viewer/pages/thread.js:5553`

### Can I see what verification found?

Verification passes list their gaps and what happened to each: being fixed, fixed, set aside as too rare, saved for the follow-up, waiting on you, or left as is. Open a row to see the checker’s wording. Earlier passes stay in the chat.

Source: `protocol/app/cards.md:106`

### What do done check and merged cards tell me?

The Post-verification card appears before Done while an agent tries the steps; its **Skip** button skips that check. Done describes what you can do, what was left out and where to review the pull request, a proposed change for review. **Check it yourself** gives steps and expected results and says when an agent could not try a step or found it broken. A merged card appears when the completion’s pull requests are confirmed merged at their recorded commits; for multiple repositories all listed requests must match. A merge of earlier work keeps newer progress visible.

Source: `viewer/pages/thread.js:5687-5694`, `protocol/app/cards-lead.md:222`, `protocol/app/cards-lead.md:223`, `protocol/app/cards-lead.md:224`, `protocol/app/cards-lead.md:264`, `protocol/app/cards-lead.md:266`, `protocol/app/cards-lead.md:276`, `protocol/app/cards-lead.md:277`
