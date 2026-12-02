# Cards and decisions

A card is a panel in a thread, the conversation and work for one request. It shows a decision, information or progress from the lead (the agent guiding your work) or the app.

### What kinds of cards will I see?

Cards can ask a question, offer planning, request approval or help, show progress, or report done and check steps. **Your idea so far** collects your idea; the deferred list shows items saved for a follow-up or skipped in a proof of concept. You can also see pictures, diagrams, files, follow-up stubs, merged notices and lessons. A stub saves a starting point for another thread; a lesson is guidance saved for agents. A result passed between agents is not shown as a card.

Source: `protocol/app/cards.md:46`, `protocol/app/cards.md:55`, `protocol/app/cards.md:65`, `protocol/app/cards.md:70`, `protocol/app/cards.md:129`, `protocol/app/cards.md:148`, `protocol/app/cards-lead.md:32`, `protocol/app/cards-lead.md:50`, `protocol/app/cards-lead.md:205`, `protocol/app/cards-lead.md:211`, `protocol/app/cards-lead.md:255`, `protocol/app/cards-lead.md:267`

### How do I answer a question?

Press an option or type your own answer in the box under the options. You can also answer in the thread. A planning offer lets you choose **Take it into planning** or **Keep talking first**.

Source: `protocol/app/cards-lead.md:71`, `protocol/app/cards-lead.md:72`, `protocol/app/cards-lead.md:75`, `protocol/app/cards-lead.md:16`

### What does an approval card do?

It shows the Ready check, which checks whether the machine and agent are ready to build, and any serious reviewer objections the lead declined or downgraded. Use **Talk about this** to discuss an objection. **Start building** is enabled when Ready passes; the app checks again when you press it.

Source: `protocol/app/cards-lead.md:85`, `protocol/app/cards-lead.md:86`, `protocol/app/cards-lead.md:89`, `protocol/app/cards-lead.md:90`, `protocol/app/cards-lead.md:92`

### What does Needs you mean?

**Needs you** points to work waiting for your attention, including a needs card when something is stuck or needs your decision. A lead's needs card offers **Keep going** and **Talk about it**. You can dismiss system needs cards except a permission or startup hold while its session is still held.

Source: `viewer/pages/nav.js:100`, `protocol/app/cards-lead.md:98`, `protocol/app/cards-lead.md:100`, `protocol/app/cards-lead.md:127`, `protocol/app/cards.md:77`

### What are sudo reach and permit cards?

These cards ask you to decide whether to run a root command, allow a lead to talk to a lead in another project, or allow a thread to push its fix to someone else's pull request, a proposed change for review. 

Source: `protocol/app/cards-lead.md:287`, `protocol/app/cards-lead.md:352`, `protocol/app/cards-lead.md:373`

### What does choice for you mean on the progress line?

It means a choice is waiting for you. The line also shows build, plan review or verification progress. Pinned cards stay at the top until replaced by a new card of the same kind; an approval also unpins when **Start building** is accepted or the card is retracted. Progress unpins automatically when **Done** or **Merged** lands; the lead can also retract it when abandoning an after-done fix.

Source: `protocol/app/cards.md:95`, `protocol/app/cards.md:91`, `protocol/app/cards.md:72`, `protocol/app/cards.md:74`, `protocol/app/cards.md:86`, `protocol/app/cards.md:87`

### Can I see which build tasks are done?

During a build, click the arrow on a building progress card (pinned or in the thread) to expand the task list and see each task's status: Done, In progress, Waiting, or Blocked. Cards without tasks and review or verification progress cards stay compact without a dropdown.

Source: `protocol/app/cards.md:106`, `protocol/app/cards.md:107`, `protocol/app/cards.md:108`, `viewer/pages/thread.js:1688`, `viewer/pages/thread.js:1692`, `viewer/pages/thread.js:1696`, `viewer/pages/thread.js:1697`, `viewer/pages/thread.js:1703`

### What do done check and merged cards tell me?

Done describes what you can do, what was left out and where to review the pull request, a proposed change for review. **Check it yourself** gives steps and expected results and says when an agent could not try a step or found it broken. A merged card appears when the pull request is merged; for multiple repositories it appears after all listed requests are merged.

Source: `protocol/app/cards-lead.md:156`, `protocol/app/cards-lead.md:157`, `protocol/app/cards-lead.md:158`, `protocol/app/cards-lead.md:193`, `protocol/app/cards-lead.md:195`, `protocol/app/cards-lead.md:205`, `protocol/app/cards-lead.md:206`
