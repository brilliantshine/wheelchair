# The wheelchair guide

This guide explains what wheelchair can do and how to approach things in plain words, organised by question. Each answer ends with a `Source:` line pointing at the files it was checked against; saved ideas can be grouped in the background (see [stubs and follow-ups](stubs.md#can-i-save-an-idea-without-starting-work)); setup and install are in the [repo README](../../README.md).

## Threads

- [What if the first lead cannot start?](threads.md#what-if-the-first-lead-cannot-start)

- [Can my lead run the full test suite or open a pull request?](threads.md#can-my-lead-run-the-full-test-suite-or-open-a-pull-request) Includes commands and links to project and shared tools for agents running without terminals.

- [How do I talk to a thread instead of typing?](threads.md#how-do-i-talk-to-a-thread-instead-of-typing)
- [Can replies be read aloud?](threads.md#can-replies-be-read-aloud)
- [What is a thread?](threads.md#what-is-a-thread)
- [Can I take control of a native agent?](threads.md#can-i-take-control-of-a-native-agent) Includes when busy leads can answer.
- [Where do built screen comparisons appear?](threads.md#where-do-built-screen-comparisons-appear)
- [How do I read older messages in a long thread?](threads.md#how-do-i-read-older-messages-in-a-long-thread) Includes browser Find scope.
- [How do I search a thread's history?](threads.md#how-do-i-search-a-threads-history) Covers mobile and desktop openers, search scope and opening results.
- [What happens when I type a long message?](threads.md#what-happens-when-i-type-a-long-message) Covers how far the message box grows.
- [How can I see what the thread’s helpers are doing?](threads.md#how-can-i-see-what-the-threads-helpers-are-doing) Includes automatic Antigravity refused-tool recovery and failure reporting.
- [How do I try a thread in my own copy?](threads.md#how-do-i-try-a-thread-in-my-own-copy)
- [What does Send now do?](threads.md#what-does-send-now-do) Covers when busy leads answer, how to stop a lead instead, Typing pauses, and retained uncertain messages.
- [What does the queue delivery status mean?](threads.md#what-does-the-queue-delivery-status-mean) Covers the queue count and Retry delivery.
- [Can I take back a queued message?](threads.md#can-i-take-back-a-queued-message) Includes held messages, terminal takeover, attachment draft recovery during a restart, and settlement-gated Take back.
- [What if a quiet agent does not get my queued messages?](threads.md#what-if-a-quiet-agent-does-not-get-my-queued-messages) Covers when helper reports arrive, early returns from command waits, inactivity checks and helper replacement.
- [What happens to messages when a helper stops?](threads.md#what-happens-to-messages-when-a-helper-stops) Covers private recovery of messages and drafts, and the status in Agents.
- [What if an agent may have missed a message?](threads.md#what-if-an-agent-may-have-missed-a-message) Covers safe Enter retries and private recovery.
- [Which branch does a thread start from?](threads.md#which-branch-does-a-thread-start-from)
- [Can I create a branch from the app?](threads.md#can-i-create-a-branch-from-the-app)
- [What if the branch is gone, or GitHub cannot be reached?](threads.md#what-if-the-branch-is-gone-or-github-cannot-be-reached) Covers failed starts and running threads.
- [How do I see which branch a thread is on?](threads.md#how-do-i-see-which-branch-a-thread-is-on)
- [Which branch do saved ideas and follow-ups use?](threads.md#which-branch-do-saved-ideas-and-follow-ups-use)
- [Can I move a running thread to another branch?](threads.md#can-i-move-a-running-thread-to-another-branch) Covers what moves, conflicts, rechecks and refusals.
- [Can a new round start from another branch?](threads.md#can-a-new-round-start-from-another-branch)
- [How do I report a problem?](threads.md#how-do-i-report-a-problem) Includes filtering, preview and saving.
- [How do I copy a code block from chat?](threads.md#how-do-i-copy-a-code-block-from-chat)
- [How does the lead choose between a small fix and a planned feature?](threads.md#how-does-the-lead-choose-between-a-small-fix-and-a-planned-feature)
- [What if the new lead cannot finish starting?](threads.md#what-if-the-new-lead-cannot-finish-starting)
- [What happens when a feature goes into planning?](threads.md#what-happens-when-a-feature-goes-into-planning)
- [Can I keep talking while the plan is being drafted?](threads.md#can-i-keep-talking-while-the-plan-is-being-drafted) Covers corrections, restarts, and why building still waits for you.
- [How do I find my way around the app?](threads.md#how-do-i-find-my-way-around-the-app) Find Group and Stop in the thread header’s ⋯ menu, open Files on a phone, and open mockups from Files.
- [How do I switch projects, collapse sections, search, or sort the thread list?](threads.md#how-do-i-collapse-projects-search-or-sort-the-thread-list) Covers the project index, fixed alphabetical project order, priority groups, and where Working first applies.
- [Does the thread list remember collapsed packages?](threads.md#does-the-thread-list-remember-collapsed-packages) Covers compact package rows and how to reveal waiting, finished and other parts.
- [Can I resize the sidebars on desktop?](threads.md#can-i-resize-the-sidebars-on-desktop)
- [What files does a planned feature leave behind?](threads.md#what-files-does-a-planned-feature-leave-behind)
- [How do I open a plan document from chat?](threads.md#how-do-i-open-a-plan-document-from-chat)
- [How do diagrams show in documents?](threads.md#how-do-diagrams-show-in-documents)
- [What if the lead stops or I am finished with a thread?](threads.md#what-if-the-lead-stops-or-i-am-finished-with-a-thread) Covers delivery holds after restart and how to confirm Archive, read cleanup status, and find preserved work.
- [Can I keep going in the same thread after a merge?](threads.md#can-i-keep-going-in-the-same-thread-after-a-merge) Covers rounds, saved work and earlier documents.
- [What if the lead ends a turn before finishing my request?](threads.md#what-if-the-lead-ends-a-turn-before-finishing-my-request) Covers the one follow-up chance and when chat requests need card approval.
- [How does Wheelchair finish and recover Codex turns?](threads.md#how-does-wheelchair-finish-and-recover-codex-turns) Covers Stop notifications, ordinary usage-limit recovery, and waiting messages.

## Plan modes

- [What are the three plan modes?](plan-modes.md#what-are-the-three-plan-modes)
- [What is the Deferred list?](plan-modes.md#what-is-the-deferred-list)
- [Can I pull a deferred item back into the build?](plan-modes.md#can-i-pull-a-deferred-item-back-into-the-build)
- [Can I change the plan mode?](plan-modes.md#can-i-change-the-plan-mode)
- [What happens to deferred work when the feature is done?](plan-modes.md#what-happens-to-deferred-work-when-the-feature-is-done)

## Review and verification

- [How is a plan reviewed?](review-and-verification.md#how-is-a-plan-reviewed) Includes the eight-review-round limit per round of work, change-scoped re-reviews, and moving to build at the cap.
- [What do full quick and skip verification mean?](review-and-verification.md#what-do-full-quick-and-skip-verification-mean) Includes assigned and integrated build checks under Skip.
- [Does a docs or prompt fix run the full test suite again?](review-and-verification.md#does-a-docs-or-prompt-fix-run-the-full-test-suite-again) Covers reusing a passing run and the checks before pushing.
- [What happens when verification finds a gap?](review-and-verification.md#what-happens-when-verification-finds-a-gap)
- [What happens if a verifier report is missing?](review-and-verification.md#what-happens-if-a-verifier-report-is-missing)
- [What is Check it yourself?](review-and-verification.md#what-is-check-it-yourself)
- [How do I skip post-verification?](review-and-verification.md#how-do-i-skip-post-verification) Includes skipping or withdrawing reopened post-verification.
- [How do I audit a project's test suite or set up test caching?](review-and-verification.md#how-do-i-audit-a-projects-test-suite-or-set-up-test-caching) Covers the static audit scanner, repo-law test hygiene, and reusable `wheelchair-tests.json` caching.

## Cards and decisions

- [What happens when spoken replies reach a card?](cards.md#what-happens-when-spoken-replies-reach-a-card)
- [What kinds of cards will I see?](cards.md#what-kinds-of-cards-will-i-see)
- [How do I answer a question?](cards.md#how-do-i-answer-a-question)
- [How do I get back to a decision?](cards.md#how-do-i-get-back-to-a-decision)
- [What does an approval card do?](cards.md#what-does-an-approval-card-do)
- [What does Needs you mean?](cards.md#what-does-needs-you-mean)
- [What are sudo reach and permit cards?](cards.md#what-are-sudo-reach-and-permit-cards)
- [What is a Create in Linear card?](cards.md#what-is-a-create-in-linear-card)
- [What does choice for you mean on the progress line?](cards.md#what-does-choice-for-you-mean-on-the-progress-line) Includes keeping newer progress visible after an earlier merge.
- [Can I see which build tasks are done?](cards.md#can-i-see-which-build-tasks-are-done) Includes how to read In progress.
- [Can I see what verification found?](cards.md#can-i-see-what-verification-found)
- [What do done check and merged cards tell me?](cards.md#what-do-done-check-and-merged-cards-tell-me)

## Agents and models

- [Do agents need terminals?](agents-and-models.md#do-agents-need-terminals) Covers the per-machine switch and running threads.
- [Can agents use the AI's own helpers and skills?](agents-and-models.md#can-agents-use-the-ais-own-helpers-and-skills)
- [Can agents use my personal tool servers?](agents-and-models.md#can-agents-use-my-personal-tool-servers)
- [What environment do an agent's commands use?](agents-and-models.md#what-environment-do-an-agents-commands-use)

- [What if an AI cannot start an agent?](agents-and-models.md#what-if-an-ai-cannot-start-an-agent)

- [How do I use a new model?](agents-and-models.md#how-do-i-use-a-new-model) Covers program updates, including Codex from its own installer, and provider model choices.

- [What do the different agents do?](agents-and-models.md#what-do-the-different-agents-do)
- [How do I restart a live lead?](agents-and-models.md#how-do-i-restart-a-live-lead) Includes assistant and project lead popups and delivery-settlement waits.
- [Which AI providers can I use?](agents-and-models.md#which-ai-providers-can-i-use)
- [How does Antigravity use models and quotas?](agents-and-models.md#how-does-antigravity-use-models-and-quotas) Includes machine availability, separate quotas and unknown readings.
- [What happens at an account usage limit, including GPT lead recovery after a Luna fallback?](agents-and-models.md#what-happens-when-an-account-reaches-its-usage-limit) Includes deferred live switches while delivery settles.
- [What happens when a lead account nears its limit?](agents-and-models.md#what-happens-when-a-lead-account-nears-its-limit)
- [How are lead account handoffs shown?](agents-and-models.md#how-are-lead-account-handoffs-shown)
- [How do observed usage, the weekly forecast and actual limits differ?](agents-and-models.md#how-do-observed-usage-the-weekly-forecast-and-actual-limits-differ) Covers when a forecast can warn and when it can hold agents back.
- [How are models chosen?](agents-and-models.md#how-are-models-chosen)
- [Where can I see archived packages?](agents-and-models.md#where-can-i-see-archived-packages)
- [Where can I see agents and their terminals?](agents-and-models.md#where-can-i-see-agents-and-their-terminals) Includes direct Typing, also while an agent is starting, ownership and timeout, queued chat, repository trust screens, and the Codex model picker.
- [How do I read an agent's report?](agents-and-models.md#how-do-i-read-an-agents-report) Covers formatting and which links open.
- [Can I hide the Agents sidebars on desktop?](agents-and-models.md#can-i-hide-the-agents-sidebars-on-desktop)
- [What are Internal agents on the Agents tree?](agents-and-models.md#what-are-internal-agents-on-the-agents-tree) Includes opening a stack and finding finished agents.

## Personal assistant and project lead

- [How do I talk to the assistant or project lead in the pop-up?](assistant-and-project-lead.md#how-do-i-talk-to-the-assistant-or-project-lead-in-the-pop-up)
- [How do I turn them on?](assistant-and-project-lead.md#how-do-i-turn-them-on)
- [Where do I open a project lead?](assistant-and-project-lead.md#where-do-i-open-a-project-lead) Includes the mobile and desktop launcher.
- [What can the personal assistant do?](assistant-and-project-lead.md#what-can-the-personal-assistant-do)
- [What can the personal assistant not do?](assistant-and-project-lead.md#what-can-the-personal-assistant-not-do)
- [What automatic notices does the assistant show?](assistant-and-project-lead.md#what-automatic-notices-does-the-assistant-show) Includes work-ready, pull request merge, and package finish notices, plus confirmed sign-in instructions and Settings account matching.
- [When does the assistant consult a project lead?](assistant-and-project-lead.md#when-does-the-assistant-consult-a-project-lead)
- [What happens when a card press from the assistant is queued?](assistant-and-project-lead.md#what-happens-when-a-card-press-from-the-assistant-is-queued)
- [How do I know the assistant has something new?](assistant-and-project-lead.md#how-do-i-know-the-assistant-has-something-new) Covers the selected conversation’s unread dot.
- [What can a project lead do?](assistant-and-project-lead.md#what-can-a-project-lead-do) Includes the quick thread read for busy threads.
- [How do I see which threads a project lead follows, and what is Resume chat?](assistant-and-project-lead.md#how-do-i-see-which-threads-a-project-lead-follows-and-what-is-resume-chat)
- [How do I schedule work for a project lead?](assistant-and-project-lead.md#how-do-i-schedule-work-for-a-project-lead) Includes editing, cancellation, missed and unconfirmed runs.
- [How do I hand a thread to the project lead, and how do I stop it?](assistant-and-project-lead.md#how-do-i-hand-a-thread-to-the-project-lead-and-how-do-i-stop-it)
- [What will and won't a project lead do on a handed-off thread?](assistant-and-project-lead.md#what-will-and-wont-a-project-lead-do-on-a-handed-off-thread) Includes escalation cards it posts in project chat.
- [Can a project lead start its own research helpers?](assistant-and-project-lead.md#can-a-project-lead-start-its-own-research-helpers)
- [What does a project lead remember, and how can I correct it?](assistant-and-project-lead.md#what-does-a-project-lead-remember-and-how-can-i-correct-it)
- [Can I send files to a project lead or ask it to pass them on?](assistant-and-project-lead.md#can-i-send-files-to-a-project-lead-or-ask-it-to-pass-them-on)
- [Can a project lead manage the Board?](assistant-and-project-lead.md#can-a-project-lead-manage-the-board)
- [What can a project lead not do?](assistant-and-project-lead.md#what-can-a-project-lead-not-do)
- [How do I tell a message from my project lead from one I typed?](assistant-and-project-lead.md#how-do-i-tell-a-message-from-my-project-lead-from-one-i-typed)
- [What happens to my message while the project lead is not running?](assistant-and-project-lead.md#what-happens-to-my-message-while-the-project-lead-is-not-running) Includes unresolved-delivery Take back delays and retained chat after terminal Typing.
- [What happens if a project lead stops unexpectedly?](assistant-and-project-lead.md#what-happens-if-a-project-lead-stops-unexpectedly) Includes waiting project leads needing sign-in, replacement delivery waits, and Settings Off stop confirmation.
- [Where do I see a failed start, and how do I restart?](assistant-and-project-lead.md#where-do-i-see-a-failed-start-and-how-do-i-restart)

## Projects and tools

- [What is a project?](projects-and-tools.md#what-is-a-project)
- [What can I see on the Projects page?](projects-and-tools.md#what-can-i-see-on-the-projects-page) Includes the one-row desktop and vertical phone feature pipeline, crowded stage previews, and Show all / Show fewer controls.
- [How do I choose the branch new threads start from?](projects-and-tools.md#how-do-i-choose-the-branch-new-threads-start-from)
- [Can I hide the Projects sidebar on desktop?](projects-and-tools.md#can-i-hide-the-projects-sidebar-on-desktop)
- [How do I use a different file as a project's repo law?](projects-and-tools.md#how-do-i-use-a-different-file-as-a-projects-repo-law)
- [How do I search and manage the Projects Board?](projects-and-tools.md#how-do-i-search-and-manage-the-projects-board) Includes pinning a thread's group, including from the thread page.
- [How do I give agents tools?](projects-and-tools.md#how-do-i-give-agents-tools)
- [How do I add tools that come with wheelchair?](projects-and-tools.md#how-do-i-add-tools-that-come-with-wheelchair)
- [Which agents get project tools?](projects-and-tools.md#which-agents-get-project-tools)
- [Where do I put a tool's API key?](projects-and-tools.md#where-do-i-put-a-tools-api-key)
- [Can I share tools across projects?](projects-and-tools.md#can-i-share-tools-across-projects)

## Private keys for HTTPS tools

- [How do I enter a private API key?](private-credentials.md#how-do-i-enter-a-private-api-key)
- [Where do I get and how do I save the private entry address?](private-credentials.md#where-do-i-get-and-how-do-i-save-the-private-entry-address)
- [How long do codes and keys last?](private-credentials.md#how-long-do-codes-and-keys-last)
- [What if chat warns me about a key?](private-credentials.md#what-if-chat-warns-me-about-a-key)
- [Can I archive or hand off a thread with a private request?](private-credentials.md#can-i-archive-or-hand-off-a-thread-with-a-private-request)

## Multi-repo projects

- [What is a multi-repo project?](multi-repo.md#what-is-a-multi-repo-project)
- [How do I start work across repositories?](multi-repo.md#how-do-i-start-work-across-repositories)
- [How many pull requests does a thread make?](multi-repo.md#how-many-pull-requests-does-a-thread-make)
- [Which branch does each repository start from?](multi-repo.md#which-branch-does-each-repository-start-from)
- [Can I export a multi-repo thread?](multi-repo.md#can-i-export-a-multi-repo-thread)

## Stubs and follow-ups

- [What am I approving on a follow-up card?](stubs.md#what-am-i-approving-on-a-follow-up-card)
- [When does a follow-up become a stub?](stubs.md#when-does-a-follow-up-become-a-stub)
- [How do I start a thread about something left out?](stubs.md#how-do-i-start-a-thread-about-something-left-out)
- [Can I save an idea without starting work?](stubs.md#can-i-save-an-idea-without-starting-work)
- [Can I edit a saved stub before starting it?](stubs.md#can-i-edit-a-saved-stub-before-starting-it)
- [Does deferred work get a follow-up automatically?](stubs.md#does-deferred-work-get-a-follow-up-automatically)

## Pull requests

- [How many pull requests does a thread make?](pull-requests.md#how-many-pull-requests-does-a-thread-make)
- [Which branch does the pull request go to?](pull-requests.md#which-branch-does-the-pull-request-go-to)
- [How do I turn on automatic merging?](pull-requests.md#how-do-i-turn-on-automatic-merging)
- [When does the app try to merge?](pull-requests.md#when-does-the-app-try-to-merge) Includes a Check after a confirmed merge.
- [When does the app tell me it cannot merge automatically?](pull-requests.md#when-does-the-app-tell-me-it-cannot-merge-automatically) Includes how held needs are resolved.
- [What does the app wait for on GitHub?](pull-requests.md#what-does-the-app-wait-for-on-github)
- [What happens when a project has several pull requests?](pull-requests.md#what-happens-when-a-project-has-several-pull-requests)
- [What if I find a problem after done?](pull-requests.md#what-if-i-find-a-problem-after-done) Covers in-place fixes, another round and follow-ups.

## Handoffs

- [When can I export a thread?](handoffs.md#when-can-i-export-a-thread) Includes unsettled receipt and completion holds.
- [What travels in a handoff?](handoffs.md#what-travels-in-a-handoff) Includes mockup replies and read-only approvals.
- [How do I import a handoff?](handoffs.md#how-do-i-import-a-handoff) Covers downloaded Linear attachments and retry after connecting the workspace.
- [What does “On another machine” mean in a package?](handoffs.md#what-does-on-another-machine-mean-in-a-package)
- [What if I already have the thread?](handoffs.md#what-if-i-already-have-the-thread)
- [Can I undo a handoff?](handoffs.md#can-i-undo-a-handoff) Includes taking back a shared Linear handoff.
- [What is the claim commit?](handoffs.md#what-is-the-claim-commit)

## Asides, diagrams and mockups

- [How do I ask about part of an answer?](asides-diagrams-mockups.md#how-do-i-ask-about-part-of-an-answer)
- [What if an Antigravity aside cannot continue?](asides-diagrams-mockups.md#what-if-an-antigravity-aside-cannot-continue)
- [How do I bring an aside back to the thread?](asides-diagrams-mockups.md#how-do-i-bring-an-aside-back-to-the-thread)
- [When will I see a diagram?](asides-diagrams-mockups.md#when-will-i-see-a-diagram)
- [How do I compare a built screen with its mockup?](asides-diagrams-mockups.md#how-do-i-compare-a-built-screen-with-its-mockup)
- [Where can I find pictures?](asides-diagrams-mockups.md#where-can-i-find-pictures) Covers the image popup for attached and sent images, and full-size diagrams.
- [Can I see a screen before it is built?](asides-diagrams-mockups.md#can-i-see-a-screen-before-it-is-built)
- [How do I get back to the mockups?](asides-diagrams-mockups.md#how-do-i-get-back-to-the-mockups) Covers One screen, All screens, Built vs mockup, spot comments and Files downloads.
- [How do I see what a mockup update changed?](asides-diagrams-mockups.md#how-do-i-see-what-a-mockup-update-changed) Covers designer replies, the full current set, version history and mockup approval.

## Commands you run

- [How does an agent ask me to run an ordinary command?](sudo.md#how-does-an-agent-ask-me-to-run-an-ordinary-command)
- [What can I do with a Run a command card?](sudo.md#what-can-i-do-with-a-run-a-command-card)

- [How does an agent ask to run a root command?](sudo.md#how-does-an-agent-ask-to-run-a-root-command)
- [What can I do with a sudo card?](sudo.md#what-can-i-do-with-a-sudo-card)
- [How do I install the root helper?](sudo.md#how-do-i-install-the-root-helper)
- [Can an agent run sudo itself?](sudo.md#can-an-agent-run-sudo-itself)

## Machines and Windows

- [How does wheelchair clean up temporary files?](machines.md#how-does-wheelchair-clean-up-temporary-files)

- [How do I choose a machine for a thread?](machines.md#how-do-i-choose-a-machine-for-a-thread)
- [What does the Ready check check?](machines.md#what-does-the-ready-check-check)
- [Can I use a Mac?](machines.md#can-i-use-a-mac)
- [Can I use Windows?](machines.md#can-i-use-windows)
- [Can agents use Windows apps and project tools?](machines.md#can-agents-use-windows-apps-and-project-tools)
- [How do I add Godot AI?](projects-and-tools.md#how-do-i-add-godot-ai)
- [What happens to a reusable editor?](machines.md#what-happens-to-a-reusable-editor)
- [Can agents use Docker Desktop on Windows?](machines.md#can-agents-use-docker-desktop-on-windows)

## Settings and appearance

- [How do agent program updates work?](settings.md#how-do-agent-program-updates-work) Covers the switch, which installs it updates, including Codex from its own installer, and update statuses.
- [What do the Voice settings do?](settings.md#what-do-the-voice-settings-do)

- [How long does a Run a command card wait before expiring?](settings.md#how-long-does-a-run-a-command-card-wait-before-expiring)
- [Can I choose the default verification level?](settings.md#can-i-choose-the-default-verification-level)
- [Can I choose who reviews and checks work?](settings.md#can-i-choose-who-reviews-and-checks-work)
- [Can I set model tiers and escalation?](settings.md#can-i-set-model-tiers-and-escalation)
- [How do existing Antigravity model settings carry over?](settings.md#how-do-existing-antigravity-model-settings-carry-over)
- [Can I save capacity for leads?](settings.md#can-i-save-capacity-for-leads)
- [How often will agents draw diagrams?](settings.md#how-often-will-agents-draw-diagrams)
- [Can I change lessons and behavior templates?](settings.md#can-i-change-lessons-and-behavior-templates)
- [Can I change the writing style and appearance?](settings.md#can-i-change-the-writing-style-and-appearance)
- [Can I turn the assistant and project leads on or off?](settings.md#can-i-turn-the-assistant-and-project-leads-on-or-off) Includes confirming stop in Agents before re-enabling.
- [Why did updating wheelchair stop with "Local uncommitted changes"?](settings.md#why-did-updating-wheelchair-stop-with-local-uncommitted-changes)
- [How do I connect Linear?](linear.md#how-do-i-connect-linear) Project setup, shared workspaces, reconnecting and signing out.

- [How does a project lead receive Linear mentions?](assistant-and-project-lead.md#how-does-a-project-lead-receive-linear-mentions)

## Linear board

- [How do I show Linear issues on a board?](linear.md#how-do-i-show-linear-issues-on-a-board)
- [How do board lanes match Linear states?](linear.md#how-do-board-lanes-match-linear-states)
- [What Linear issues does the board show?](linear.md#what-linear-issues-does-the-board-show)
- [How do I link, create or unlink an issue?](linear.md#how-do-i-link-create-or-unlink-an-issue)
- [How do I start work on an issue?](linear.md#how-do-i-start-work-on-an-issue) Covers the Active lane, its matching Linear state and starting linked ideas.
- [How do I reassign an issue?](linear.md#how-do-i-reassign-an-issue)
- [How do I send a thread when its Linear issue is reassigned?](linear.md#how-do-i-send-a-thread-when-its-linear-issue-is-reassigned)
- [How do I pick up a Linear handoff?](linear.md#how-do-i-pick-up-a-linear-handoff)
- [What changes reach Linear?](linear.md#what-changes-reach-linear)
- [How do categories match Linear labels?](linear.md#how-do-categories-match-linear-labels)
- [What do the Linear notes and banners mean?](linear.md#what-do-the-linear-notes-and-banners-mean)
- [What can the project lead see and do with Linear?](linear.md#what-can-the-project-lead-see-and-do-with-linear)
- [Who receives Linear comments?](linear.md#who-receives-linear-comments) Covers linked threads, mentions, and routing notices in Project Settings.
- [How do I move my existing board to Linear?](linear.md#how-do-i-move-my-existing-board-to-linear)
- [How do I ask the project lead to create labels, teams, states or projects in Linear?](linear.md#how-do-i-ask-the-project-lead-to-create-labels-teams-states-or-projects-in-linear)
- [What does Give new threads an issue do?](linear.md#what-does-give-new-threads-an-issue-do)
- [How are automatic issues updated for rounds, packages and outages?](linear.md#how-are-automatic-issues-updated-for-rounds-packages-and-outages)

## How do I approach…

- [How do I fix something small?](recipes.md#how-do-i-fix-something-small)
- [How do I turn a big idea into a feature?](recipes.md#how-do-i-turn-a-big-idea-into-a-feature)
- [How do I work on two things at once in the same project?](recipes.md#how-do-i-work-on-two-things-at-once-in-the-same-project)
- [How do I change several repositories together?](recipes.md#how-do-i-change-several-repositories-together)
- [How do I pick up a thread on another machine or account?](recipes.md#how-do-i-pick-up-a-thread-on-another-machine-or-account)
- [How do I see where things stand across projects?](recipes.md#how-do-i-see-where-things-stand-across-projects)
- [How do I give agents a tool or an API key?](recipes.md#how-do-i-give-agents-a-tool-or-an-api-key)
- [How do I use a different AI for some of the work?](recipes.md#how-do-i-use-a-different-ai-for-some-of-the-work)
- [How do I let an agent run a command that needs root?](recipes.md#how-do-i-let-an-agent-run-a-command-that-needs-root)
- [How do I try the engineering pilot on a feature?](recipes.md#how-do-i-try-the-engineering-pilot-on-a-feature) Ordinary design comparison and an optional one-feature scratch exercise.
