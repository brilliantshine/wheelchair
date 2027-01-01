# Cards and decisions

A card is a panel in a thread, the conversation and work for one request. It shows a decision, information or progress from the lead (the agent guiding your work) or the app.

### What happens when spoken replies reach a card?

With Spoken replies on, a new question card is read aloud with its choices, followed by **Tap a choice on screen.** Approval, Needs you, reach, permit, private credential and failed-check cards, and sudo and command cards still waiting for you, are announced as **A card needs you on screen**. Cards already waiting when the page loads, or cards that are answered, retracted or replaced, are not read. You still answer every card on screen.

Source: `viewer/pages/voice.js:615-635`, `viewer/pages/voice.js:1638-1646`, `viewer/pages/thread/voice-replies.js:7-22`, `viewer/pages/assistant-popup.js:973-990`

### What kinds of cards will I see?

Cards can ask a question, offer planning, request approval or help, show progress, or report done and check steps. The Post-verification card shows an agent trying the steps and offers **Skip**. **Your idea so far** collects your idea; the deferred list shows items saved for later or skipped in a proof of concept. You can also see pictures, diagrams, files, follow-up stubs, merged notices and lessons. A stub saves a starting point for another thread; a lesson is guidance saved for agents. A result passed between agents is not shown as a card.

Source: `viewer/pages/thread/cards-finish.js:191-198`, `protocol/app/cards.md:50`, `protocol/app/cards.md:60`, `protocol/app/cards.md:74`, `protocol/app/cards.md:80`, `protocol/app/cards.md:142`, `protocol/app/cards.md:161`, `protocol/app/cards-lead.md:33`, `protocol/app/cards-lead.md:51`, `protocol/app/cards-lead.md:285`, `protocol/app/cards-lead.md:305`, `protocol/app/cards-lead.md:371`, `protocol/app/cards-lead.md:383`

### How do I answer a question?

Press an option or type your own answer in the box under the options. You can also answer in the thread. A planning offer lets you choose **Take it into planning** or **Keep talking first**. The lead asks for confirmation before starting a fix, plan or follow-up from chat. Approve with the offered action’s button or a clear yes in that card’s text box. A go-ahead in chat sends you back to the card. A question gets an answer first. See [What if the lead ends a turn before finishing my request?](threads.md#what-if-the-lead-ends-a-turn-before-finishing-my-request)

Source: `protocol/app/cards-lead.md:87`, `protocol/app/cards-lead.md:88`, `protocol/app/cards-lead.md:91`, `protocol/app/cards-lead.md:17`, `protocol/app/lead.md:156`, `protocol/app/lead.md:172`

### How do I get back to a decision?

When the latest open decision card is out of view, tap **Jump to decision** above the message box to return to it.

Source: `viewer/pages/thread/composer.js:215-226`, `viewer/pages/thread/navigation.js:97`

### What does an approval card do?

It shows the Ready check, which checks whether the machine and agent are ready to build, and any serious reviewer objections the lead declined or downgraded. Use **Talk about this** to discuss an objection. **Start building** is enabled when Ready passes; the app checks again when you press it.

Source: `protocol/app/cards-lead.md:135`, `protocol/app/cards-lead.md:136`, `protocol/app/cards-lead.md:140`, `protocol/app/cards-lead.md:141`, `protocol/app/cards-lead.md:143`

### What does Needs you mean?

**Needs you** points to work waiting for your attention. A lead’s needs card offers **Keep going** and **Talk about it**. The app can also ask for permission, sign-in or a lead restart. A Restart lead card closes when the lead moves or the restart succeeds; it can be dismissed when the lead has ended. A live permission hold closes when it is settled.

Source: `viewer/app/quiet.js:282-329`, `viewer/app/threads.js:1655-1660`, `viewer/pages/nav.js:210`, `protocol/app/cards-lead.md:149`, `protocol/app/cards-lead.md:151`, `protocol/app/cards-lead.md:199`, `protocol/app/cards.md:87`

### What are sudo reach and permit cards?

These cards ask you to decide whether to run a root command, allow a lead to talk to a lead in another project, or allow a thread to push its fix to someone else's pull request, a proposed change for review. 

Source: `protocol/app/cards-lead.md:412`, `protocol/app/cards-lead.md:502`, `protocol/app/cards-lead.md:523`

### What is a Create in Linear card?

When you ask a project lead to create labels, teams, workflow states or projects in Linear, the hub posts a **Create in Linear?** card listing the exact items (1–20). An item's `team` uses a team key or `#n` counting from 1 (`#1` is the first item on the card), naming an earlier team item on the same card; anything else is refused, and a team item cannot name a team. Only you can press **Create** or **Don't create**. Once created, items are permanent in Linear and the hub reports each outcome back to the project lead.

Source: `protocol/app/cards-lead.md:559-589`, `viewer/app/linear-setup/creations.js:60-76`, `viewer/app/threads.js:1482`, `viewer/app/project-lead-actions.js:641`

### What does choice for you mean on the progress line?

It means a choice is waiting for you. The line also shows build, plan review or verification progress. Pinned cards stay at the top until replaced by a new card of the same kind; an approval also unpins when **Start building** is accepted or the card is retracted. Done closes its work and unpins its progress; a merge of earlier work keeps newer progress pinned; the lead can also retract it when abandoning an after-done fix.

Source: `protocol/app/cards.md:104`, `protocol/app/cards.md:100`, `protocol/app/cards.md:82`, `protocol/app/cards.md:84`, `protocol/app/cards.md:95`, `protocol/app/cards.md:96`

### Can I see which build tasks are done?

During a build, click the arrow on the progress card to see each task's status. The pinned card updates when the sub-lead commits the task table. In progress includes tasks awaiting review or checks, even after a worker stops. Done means the sub-lead accepted the task after its required checks passed.

Source: `protocol/app/cards.md:116-121`, `viewer/pages/thread/cards-progress.js:94`, `viewer/pages/thread/cards-progress.js:108`

### Can I see what verification found?

Verification passes list their gaps and what happened to each: being fixed, fixed, set aside as too rare, saved for later (saved for the follow-up in a package part), waiting on you, or left as is. Open a row to see the checker’s wording. Earlier passes stay in the chat.

Source: `protocol/app/cards.md:108`, `viewer/pages/thread/cards-progress.js:117`, `viewer/pages/thread/cards-plan.js:89`

### What do done check and merged cards tell me?

The Post-verification card appears before Done while an agent tries the steps; its **Skip** button skips that check. Done describes what you can do, what was left out and where to review the pull request, a proposed change for review. **Check it yourself** gives steps and expected results and says when an agent could not try a step or found it broken. A merged card appears when the completion’s pull requests are confirmed merged at their recorded commits; for multiple repositories all listed requests must match. A merge of earlier work keeps newer progress visible.

Source: `viewer/pages/thread/cards-finish.js:191-198`, `protocol/app/cards-lead.md:231`, `protocol/app/cards-lead.md:232`, `protocol/app/cards-lead.md:233`, `protocol/app/cards-lead.md:273`, `protocol/app/cards-lead.md:275`, `protocol/app/cards-lead.md:285`, `protocol/app/cards-lead.md:286`
