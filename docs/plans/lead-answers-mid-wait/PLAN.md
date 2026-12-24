---
slug: lead-answers-mid-wait
status: verifying
created: 2026-12-23
---

# Leads answer you while they wait

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Findings (2026-12-23)

1. **Claude sees a steered message at the next tool boundary.** Live run of `claude -p --input-format stream-json` (haiku, three sequential `sleep 15` Bash calls; a second user message written 4 s into the first): the message was replayed right after the first tool result (t=16.1 s), the model wrote "PINEAPPLE" at t=17.8 s, then carried on with calls two and three in the same turn.
2. **The real incident (thread b206865f28a7, PR #414, 2026-12-23 13:23–13:31 UTC).** Transcript `~/.local/state/wheelchair/transcripts/b206865f28a7/wc-b206865f28a7-lead.jsonl`. The turn began from a hidden sub-lead result. Each of Collin's three messages reached the lead within 30–60 s, wrapped as "The user sent a new message while you were working: …". Each time the lead ran a quick read-only check (`gh pr view`), posted a `disposition` with `outcome: answered` and a `reply` sentence, **wrote no visible text**, and went straight back to `wheelchair_shell_wait`. The visible answers came only after the turn ended, when the app's follow-through continuation fired (13:31:57, 13:32:35).
3. **Why the lead did that.** Its instructions push the visible answer to the end of the turn: the follow-through block says "After posting the card, send that answer in chat", lesson Lb27106 says "make your full answer the final visible text of the turn", and `machine/lib/native/lead.js:3-5` says "repeat shell_wait until exit … do not end the turn while waiting". Nothing tells it to answer before the next tool call.
4. **Mid-turn text is hidden on purpose (W2).** `viewer/app/follow-through-publication.js` `inputShow()` returns `'input'` for a mid-turn input into a turn not known to be public, and `connectors/hub-common.js` `renderTurn()` hides every reply after it (`repliesHidden = hidden || published.show === 'input' || turn.after?.repliesHidden`). A turn started by a hidden input (`[wc:from …]`, continuation, role) is `turn_visibility: 'private'` (`follow-through.js` `delivered()`). So even a visible mid-wait answer would have been hidden, and the 13:21:40 status text never showed.
5. **Native Claude steered rows are not recognised as turns.** The incident's steered message is a `queued_command` attachment with `commandMode: 'prompt'`, `rowSource: 'local'`, `hostsOwnTurn: true`, `delivery_id`, and **no `origin`**. `connectors/claude/hub.js:19` only treats `queued_command` as human when `origin.kind === 'human'`, so the trailer is never found and replies fall into the previous hidden turn.
6. **A mid-turn answer can never settle its record.** `follow-through.js` `delivered()` sets `record.shared = true` for every mid-turn delivery, and `weigh()` then only accepts `recovery_receipt`; the end-of-turn continuation ("Output from that shared turn cannot count as its answer…") always fires, costing a repeated message.
7. **Codex** steers through app-server `turn/steer` (`connectors/codex/native.js:61`); the steered input is a second user `response_item` inside the same `turn_context`, which `connectors/codex/hub.js:145` drops today (`if (user && state.codexHumanSeen) { state.codexTurn = false; … }`), so it is not its own turn (round 1); mid-turn text arrives as `agentMessage` items. Timing to be confirmed once built.
8. **Antigravity** cannot steer (`connectors/native-acp.js:37`, `:59`).
9. **Project leads have no follow-through records or disposition tool** (`follow-through.js` `eligible()` excludes `special(thread)`; `viewer/app/assistant.js` `special` = assistant or project lead).
10. **Every native lead tool call goes through `machine/lib/native/tools.js` `create()` → `execute()`** (Claude via MCP in `runner.js` `serveConnection`, Codex via `item/tool/call`). `wheelchair_shell`/`shell_wait` run locally on the machine; the hub never sees them. Claude's native adapter reports text only at `result` (turn end) today (`connectors/claude/native.js`).

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | MAP.md | Native Antigravity has no steer capability | no | Settled: D3 |
| W2 | MAP.md | Whether mid-turn lead text is shown in the thread | no | Settled: Finding 4, Spec 1–2, D5 |
| W3 | MAP.md | Project-lead memory lookup and speech limits vs a quick mid-wait answer | no | Settled: D7, Spec 4 |
| W4 | Findings 3 | Lead lesson Lb27106 conflicts with answering mid-turn | no | Settled: Spec 10 |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode: thorough | Collin picked it on the mode card | user |
| D2 | Q1 settled by evidence: the cause is lead behaviour (answer recorded privately, no visible text before resuming the wait), not delivery. Fix the rules and how mid-turn text reaches the thread | Findings 1–3 | defaulted |
| D3 | Antigravity leads keep waiting for the turn end; no cancel-and-resubmit workaround | It cannot steer, and interrupting would cancel the lead's wait, which IDEA rules out; IDEA allows "as far as each AI allows" | defaulted |
| D4 | Rules plus an app safety net: leads are told to write the answer before their next tool call, and if a lead records an answer then makes another tool call without the reply having appeared in visible text, the app's tool response tells it to write the answer now | Collin picked it (card 299c9983); a slip costs about a minute instead of many | user |
| D5 | Once Collin messages a native lead mid-turn, the rest of that turn is public (show `'chat'`), not just the lead's text. Private tool calls stay hidden by the existing checks | Planning comparison: a fourth visibility value that publishes only text would touch parser, cache and trailer recording for little gain; seeing the lead's steps after you spoke is expected behaviour | defaulted |
| D6 | Safety-net owner is the machine tool host (`machine/lib/native/reply-due.js`), not the hub. Alternative considered: hub decides at disposition time and the machine appends — rejected because the hub never sees `shell_wait` calls (Finding 10), the reply is usually not written yet when the disposition is posted, so the machine would need to watch text anyway (two owners of one rule), and it does nothing for project leads | Planning comparison against f4f70451, Findings 9–10 | defaulted |
| D7 | Project leads answer a mid-turn status question ("is it done?", "are you there?") at once, without the memory lookup; a new substantive request mid-turn gets the lookup first, or a one-line "I'll take it up when the current work ends" | The memory rule would delay a quick status answer; the speech limit does not conflict | defaulted |
| D8 | A mid-turn answer settles its own follow-through record (no end-of-turn repeat) | Finding 6: otherwise every mid-wait answer still costs a repeated message, normal use | defaulted |
| D9 | Safety net also triggers on an accepted steer of a user message with no assistant text since (Spec 5b, 7), so project leads and leads that skip the record are covered | Collin picked it (card bfd7fc99) | user |
| D10 | Split off: making GPT (Codex) leads' mid-wait answers visible moves to its own thread (Spec 2 Codex bullet, its parser test and C2 removed). This thread keeps the rules and safety net for GPT leads and full visibility for Claude leads. Moved to IDEA Not doing (question card 4b9399f7-f970-c34b-d1a6-793f86b7047c) | Collin picked "Split it off": the Codex part drew upheld blocking/major findings in rounds 1-3 while the rest settled | idea-change |

## Spec

```mermaid
flowchart TD
  A[You message a busy lead] --> B[Message reaches the lead at its next break, within a minute]
  B --> C{Lead writes an answer before its next command?}
  C -- yes --> D[Answer shows in the thread right away, for Claude leads]
  C -- no --> E[App adds "answer the user now" to the next command result, up to 3 times]
  E --> C
  D --> F[Lead goes back to waiting on the same job]
  B -.-> G[GPT leads: same rules and nudge, but the answer may only show after the turn]
```

**Behaviour.** When a native Claude or GPT lead (thread lead or project lead) receives a user message in the middle of a turn, it writes a visible answer before its next tool call. For Claude leads the answer shows in the thread within seconds. For GPT leads the rules and safety net apply and the lead answers right away, but this plan does not promise when that answer shows: `connectors/codex/hub.js` is unchanged (D10) and today's shared-turn handling stays. It then resumes what it was doing (for a running job, `wheelchair_shell_wait` again with the same job). If it slips, the result of its next tool call tells it to write the answer now. Antigravity and terminal leads are unchanged.

1. **Replies after a steered message are public.** A native lead's user input delivered into a running turn (`midTurn`, target transport `native`, and the target's connector manifest, read through `connectors.manifest(target.cli)` as `publish()` already does, declares a new optional top-level boolean `steeredTurns: true` — set only in `connectors/claude/manifest.js`, validated in `connectors/contract.js` `validateManifest` as `check('steeredTurns', bool, false)` like `nativeAcp`, with `connectors/registry.json` regenerated by `node connectors/export.js`; no provider name is checked outside `connectors/`) is recorded with show `'chat'` instead of `'input'` (`inputShow` in `viewer/app/follow-through-publication.js`, applied by `follow-through.js` `publication()`/`delivered()`). From that input to the next input, the lead's text and tool steps follow normal public rules; private tool calls stay hidden through the existing `privateCall`/`internal` checks. In `connectors/hub-common.js` `renderTurn`, a turn the parser marks `steered: true` (Spec 2) does not inherit `turn.after?.repliesHidden`; its own registered trailer, if any, still decides (`'chat'` shows, `'private'` hides). A steered turn with no trailer — every project-lead steer, since `follow-through.js` `publish()` adds none for project leads — is public. No new trailer or follow-through record is created for project leads. For terminal leads, Antigravity and GPT (Codex) leads — any connector without `steeredTurns` — `inputShow` keeps exactly its existing conditions (`'input'` for a mid-turn input into a turn not known to be public, `'chat'` otherwise). Saved `'input'` records render as before. Update the comments on `inputShow` and `publication`.
2. **Native Claude steered rows become their own turn, marked `steered: true`.** (GPT/Codex is split to its own thread, D10.)
   - **Claude:** `connectors/claude/hub.js` treats a `queued_command` attachment with `commandMode: 'prompt'`, no `origin`, `hostsOwnTurn: true` and a `delivery_id`, in a native launch's own conversation, as a human turn carrying its prompt and trailer — scoped the same way `streamInput` is scoped today. Tool results, harness notices and `queued_command` rows without these fields never start a turn. Add a fixture with this exact shape (Finding 5) to the parser test.
3. **A steered record settles from its own reply.** `follow-through.js` `delivered()` sets `record.steered = true` when `midTurn`, the target is native and its connector declares `steeredTurns` (Spec 1); such a record never gets `record.shared`: neither when `reserve()` marks it at reservation, nor when a later steer marks earlier open records shared, nor in `delivered()`. For every other mid-turn delivery, including GPT (Codex) leads, `record.shared` and today's shared-turn continuation stay exactly as now. `weigh()` uses `record.receipts` for a steered record, so its claim settles when its reply sentence appears in the public replies after its own input. Records that only shared a turn (the turn's opening input) keep today's rule. An answered mid-wait message to a Claude lead gets no end-of-turn continuation.
4. **Rules.** Exact wording:
   - `viewer/app/follow-through.js` POLICY, second line: replace "After posting the card, send that answer in chat." with "Write the answer as plain visible text, and post the card right before or after it, before any other tool call. If this message reached you while you were working, answer it in visible text before your next tool call (one quick read-only check to get the status may come first), then resume what you were doing (for a running job, call wheelchair_shell_wait again with the same job)." Keep the rest of the line. The compact receipt policy (`compactReceipt`) carries it unchanged.
   - `machine/lib/native/tools.js` `wheelchair_disposition` description: "Record the private follow-through id and proof. For answered, include one sentence in reply and write that answer verbatim as visible text before your next tool call. For waiting, name a card or agent."
   - `tools.js` `wheelchair_shell_wait` description: append "If a user message arrives while you wait, answer it in visible text first, then call this again with the same job."
   - `machine/lib/native/lead.js` `shellInstructions`: after "…or end the turn while waiting." add "A user message can reach you between tool calls while you wait. Answer it in visible text before your next tool call (one quick read-only check to get the status may come first), then resume shell_wait with the same job."
   - `protocol/app/lead.md` "How you talk to the user", after the "A reply is shown unless…" bullet: "- A user message can reach you mid-turn, between tool calls, for example while you wait on a job. Answer it in visible text before your next tool call (one quick read-only check to get the current status may come first): for a status question, the current status; for a request, what you will do and when (a consent card if it needs one). Then carry on."
   - `protocol/app/lead.md` "Close each record": replace "then send the actual answer in chat" with "and write the actual answer as visible text before your next tool call".
   - `protocol/app/project-lead.md` "Project memory", after the first paragraph: "A message that reaches you mid-turn and asks about the work in progress (\"is it done?\", \"are you there?\") is not a new substantive request: answer it at once in visible text from what you know, without a memory lookup. A new substantive request that arrives mid-turn: call `memory` first, then answer before your next other tool call, or say in one line that you will take it up when the current work ends."
   - `protocol/app/project-lead.md` "Speak only in reply…" bullet: add "A visible answer to a message that arrived mid-turn is a reply, and is due before your next tool call."
5. **Safety net, owner `machine/lib/native/reply-due.js` (new).** In-memory, per turn.
   - **Active** only when the native adapter declares `reportsText: true` (a new member set in `connectors/claude/native.js` and `connectors/codex/native.js` next to `capabilities`, alongside Spec 6) and the session has agent tools. `machine/lib/native/runner.js` passes that flag to `tools.create`; no provider names are checked outside `connectors/`. Antigravity, Pi and any other adapter lack the flag and never see it.
   - **Opens an item:** (a) a `wheelchair_disposition` call with `outcome: 'answered'` and a `reply`, once the hub accepts it, unless the turn's reported text already contains the reply (whitespace-normalised substring, as in `weigh`). (b) an accepted steer receipt for the current turn.
   - **Closes an item:** (a) assistant text reported for the same turn containing the reply; (b) any non-empty assistant text reported after the steer receipt (closes all steer items opened before it).
   - **Nudge:** the first tool call that *starts* after an item opened, while it is still open, gets the reminder appended to its result (string results: appended; `{content:[…]}` results: a pushed text item). A call already in flight when the item opened is not modified. An open item nudges on each tool call that starts while it stays open, at most 3 times, then closes; so a lead that makes the allowed quick status check and then resumes the wait without text is nudged again at the wait. Items clear at turn end. A disposition posted via `card.js` in the shell is not seen; only (b) covers that.
   - **Reminder text:** (a) `[wc:reply-due] You recorded an answer but have not written it to the user. Write it now as plain text before your next tool call, then carry on.` (b) `[wc:reply-due] The user's message that reached you during this turn has no visible answer yet. Answer it now as plain text before your next tool call, then carry on (for a running job, call wheelchair_shell_wait again with the same job).`
6. **Text reporting.** `connectors/claude/native.js` passes the text of each `assistant` frame of the active turn to `agentTool.text(turn, text)`; `connectors/codex/native.js` does the same for each completed `agentMessage`. Memory only: a bounded buffer of the last 64 KiB per turn, never journaled or sent to the hub.
7. **Steer wiring.** `machine/lib/native/protocol.js` `Runtime.observe` returns `{ accepted: 'steer', turn }` when it newly moves a `steer` receipt from `uncertain` to `accepted` (the journal record's `op`), after the receipt is journaled, and only when both the receipt's reserved turn and the received event's turn equal the current active turn. Duplicate, stale, ignored or late receipts (including one accepted after the turn settled) return nothing: they still settle delivery as today but open no reminder item. `machine/lib/native/runner.js` calls `agentTool.steered(turn)` only on that return value, so a replayed receipt never opens a second item.
8. **The reminder never shows in chat.** `connectors/hub-common.js` (`foldResults`) removes a `[wc:reply-due]` paragraph from a tool result before building its detail.
9. **Guide.** Update `docs/guide/threads.md` "What does Send now do?" and "Can I take control of a native agent?" (the latter says the hub saves follow-ups while the agent is busy), and the matching entries in `docs/guide/README.md`, as CONTRIBUTING.md requires, in plain words: Claude leads answer within about a minute while they're waiting on something; GPT leads are told to answer too, but their answer may not show until they finish what they're doing; Antigravity leads answer when they finish; Stop and send still cuts the wait short. Do not mention internal terms such as private turns or follow-up threads.
10. **Lesson.** At completion the lead replaces lead lesson Lb27106 with "Answer every user message in visible text: one that arrives mid-turn before your next tool call, one that starts a turn as the turn's final visible text." If it is marked "edited by the user", raise it with Collin instead.

**Owners**
- Mid-turn publication rule: `viewer/app/follow-through-publication.js` (`inputShow`). Callers: `follow-through.js` `publication`, `delivered`.
- Rendering of steered turns and reminder stripping: `connectors/hub-common.js`. Callers: each `connectors/*/hub.js`.
- Native Claude steered row shape: `connectors/claude/hub.js`.
- Which connectors get steered-turn publication and settlement: `steeredTurns` in `connectors/claude/manifest.js`, validated in `connectors/contract.js`, exported in `connectors/registry.json`. Callers: `follow-through-publication.js` `inputShow` path, `follow-through.js` `delivered`.
- `record.steered` and its settlement: `viewer/app/follow-through.js` (`delivered`, `weigh`).
- Reply-due state and reminder text: `machine/lib/native/reply-due.js`. Callers: `tools.js` `create`/`execute`, `runner.js`.
- Text reporting: `connectors/claude/native.js`, `connectors/codex/native.js`.
- Rule wording: `protocol/app/lead.md`, `protocol/app/project-lead.md`, `follow-through.js` POLICY, `tools.js` descriptions, `lead.js` `shellInstructions`.
- Router: add `reply-due.js` to `machine/AGENTS.md` if it lists native files.

**Edge cases**
- Several messages in a row: each steer opens its own item; text after the latest steer closes all earlier steer items. Disposition items match their own sentence; each Claude record settles from its own input's replies.
- A message asking for real work: one visible line saying what the lead will do and when, plus a consent card where Following through needs one. No work starts mid-wait without consent.
- A status question ("is it done?", "hello?"): answer with the current status, even if unchanged. A quick read-only check first is fine; a reminder rides on that check's result if no text came before it.
- Disposition posted after the text: no item opens.
- Hidden `[wc:from]`, result, role and continuation messages are never steered (`lead.js` `submit` refuses `send_now` unless `kind: 'user'`) and open no item.
- Project-lead follow-update turns: `protocol.js` refuses steering while `this.follow` is set; the message waits for the turn end (unchanged).
- Antigravity and terminal leads: unchanged.

**Non-goals.** No change to Stop / Stop and send, steer delivery or timing, `shell_wait`'s 60-second poll, Antigravity or terminal leads. No new card kind or card field. No hub transcript read per tool call.

**Validation** (targeted; extend existing files):
- `node --test machine/test/native-runner.test.js` with a steer-capable test adapter: an `answered` disposition followed by a tool call gets reminder (a); no reminder when reported text contained the reply before or after the disposition; one reminder per eligible tool call and at most 3 per item; a steered message followed by a tool call with no text gets reminder (b), and text closes it; a call in flight when the item opened is unchanged; items clear at turn end.
- `node --test machine/test/native-providers.test.js`: the Claude adapter reports mid-turn `assistant` text to `agentTool.text` with the active turn; the Codex adapter does the same for `agentMessage`; neither journals it.
- `npm --prefix viewer test -- test/app-follow-through-publication.test.js`: native steered user input from a `steeredTurns` connector into a private turn is recorded `'chat'` and its replies render; the same input for a Codex target follows the unchanged conditions (`'input'` into a private turn, `'chat'` into a known-public turn); terminal mid-turn input stays `'input'`; a saved `'input'` record renders as before; `after` inheritance is skipped for a turn marked `steered` (its own trailer, if any, decides; saved `'input'` and `'private'` trailers stay hidden); a `[wc:reply-due]` paragraph is stripped from tool detail.
- `npm --prefix viewer test -- test/app-follow-through.test.js`: a Claude steered record whose reply appears after its own input settles `answered` with no continuation queued; a Codex mid-turn record keeps `shared` exactly as today; two consecutive Claude steers both keep `shared` unset and each settles from its own reply; the turn's opening input still follows the shared rule.
- The Claude hub parser test file (`viewer/test/connectors-*.test.js` or `viewer/test/app-chat.test.js`, whichever holds `connectors/claude/hub.js` parsing cases): the Finding 5 `queued_command` shape in a native conversation parses as its own turn with its trailer; one without `hostsOwnTurn`/`delivery_id` does not.
- `npm --prefix viewer test -- test/app-follow-through-publication.test.js`: a project-lead steered turn (no trailer) inside a private turn renders its replies; a steered turn whose trailer is `'private'` stays hidden.
- `node --test machine/test/native-runner.test.js`: a duplicate steer receipt opens no second item; an adapter without `reportsText` (Pi-style, steer-capable) gets no reminders through the same gate; a steer item nudges again on a second tool call when the first was a status check with no text, and stops after 3; a receipt accepted after its turn settled opens no item.
- `node --test machine/test/connectors-contract.test.js` and `node connectors/export.js --check`: the optional `steeredTurns` field validates and the registry is fresh.
- If a viewer test pins lead.md, project-lead.md or POLICY wording, run that file. Per CONTRIBUTING.md, read the edited lead.md and project-lead.md sections and the POLICY / compact receipt text as a lead receives them, and confirm the follow-through bookkeeping still tells the lead to post `disposition` and send the answer.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Claude's MCP tool request can reach the runner a moment before the stdout frame with the text written just before it, producing one unneeded reminder | Sub-second race; worst outcome is one extra reminder line the lead ignores | planning |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | A native Claude thread lead is in `shell_wait` inside a turn started by a hidden result; Collin sends "is it done?". A visible answer appears in the thread within about 60 s while the turn continues, and the wait resumes with the same job; no end-of-turn repeat follows | planning |
| C3 | Mid-turn lead text appears in the thread within about 10 s of being written, not only at turn end (the machine's transcript copy is updated during the turn) | planning |
| C4 | A native project lead messaged mid-turn gives a visible reply within about 60 s (delivery eligibility for project leads in `viewer/app/sessions.js`) | planning |

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** intent — claude / claude-opus-5-5; mechanics — gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `c743a8e2`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent + mechanics | major / blocking | Codex parser drops a second user `response_item` in one `turn_context`, so a steered message never becomes its own turn | upheld (blocking) — confirmed `connectors/codex/hub.js:145` | Spec 2 Codex bullet + fixture test; Finding 7 corrected |
| intent + mechanics | major / blocking | Project-lead steers get no trailer, so the `'chat'` rule never applies and replies stay hidden | upheld (blocking) — `follow-through.js` `eligible()`/`publish()` | Spec 1 keys on the parser's `steered` flag, not the trailer; test added |
| mechanics | minor | Pi advertises steer but reports no text: false reminders | upheld | Spec 5 activation limited to Claude and Codex |
| mechanics | minor | Runner has no authoritative "newly accepted steer" signal | upheld | Spec 7: `observe` returns acceptance |
| mechanics | minor | Wording "before next tool call" vs status edge case allowing a check first | upheld | Wording allows one quick read-only check |
| mechanics | minor | Guide edit conditional; repo law needs page and index | upheld | Spec 9 names threads.md sections and README entries |
| mechanics | minor | Repo law requires reviewing rendered protocol output | upheld | Validation step added |


### Round 2 — 2026-12-23

**Lanes:** intent — claude / claude-opus-5-5; mechanics — gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `4658bed7`. **Outcome:** unclean.

**Changed since Round 1** (diff `c743a8e2..4658bed7`, PLAN.md only):
- Finding 7: Codex steered input is dropped by `connectors/codex/hub.js:145` today.
- Spec 1: steered turns skip `after` inheritance via the parser's `steered` flag; trailer-less (project-lead) steered turns are public.
- Spec 2: Codex parser bullet added (steered second user row becomes its own turn; captured fixture).
- Spec 5: safety net active only for Claude and Codex adapters.
- Spec 7: `Runtime.observe` returns acceptance of a new steer receipt; runner uses only that.
- Spec 4 wording (POLICY and lead.md): one quick read-only status check allowed before the answer.
- Spec 9: names `docs/guide/threads.md` sections and README entries.
- Validation: Codex parser, project-lead steered render, duplicate receipt, Pi adapter, rendered-protocol review.


| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Codex steer needs a positive discriminator; reopening line 145 could publish harness text | upheld (blocking) — `connectors/codex/hub.js:144-150` | Spec 2 Codex: match recorded `send_now` delivery text; negative fixture case |
| mechanics + intent | blocking / minor | Validation line still keyed on `'chat'` trailer, contradicting Spec 1 | upheld (major) | Validation keyed on `steered` |
| mechanics | minor | Steer acceptance must be journaled and turn-matched; late receipts open no item | upheld | Spec 7 |
| mechanics | minor | Activation needs a connector-owned signal, not provider names | upheld | Spec 5: `reportsText` adapter member passed to `tools.create` |
| mechanics | minor | Status-check exception missing from `shellInstructions` | upheld | Spec 4 wording |
| intent | minor | Allowed status check uses up the single nudge, so the incident pattern goes un-nudged for project leads | upheld | Spec 5: nudge each call while open, max 3 |

### Round 3 — 2026-12-23

**Lanes:** intent — claude / claude-opus-5-5; mechanics — gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `18db06b9`. **Outcome:** unclean.

**Changed since Round 2** (diff `4658bed7..18db06b9`, PLAN.md only):
- Spec 2 Codex: a later user row is a steer only when its text matches a recorded `send_now` delivery for that session; unmatched rows stay rejected; negative fixture case.
- Spec 4: `shellInstructions` carries the quick status-check exception.
- Spec 5: activation keyed on a connector-owned `reportsText` adapter member passed to `tools.create`; an open item nudges each tool call while open, at most 3 times.
- Spec 7: steer acceptance signal returned only after journaling and when reserved and event turns match the active turn; late receipts open no item.
- Validation: `after` skipping keyed on `steered`; new runner cases (reportsText gate, repeat nudge cap, late receipt).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Codex steer match names machine receipts the hub parser cannot reach; a re-parse after delivery would drop the match | upheld (major) | Split off (D10) |
| mechanics | blocking | Native deliveries are not in that receipt store; native receipts omit text and intent; cached parse not invalidated | upheld (blocking) — `machine/lib/native/lead.js:126`, `viewer/app/lead-input.js:668` | Split off (D10) |
| mechanics | major | Same-session text match does not identify one row (duplicates across or within turns) | upheld (major) — `connectors/codex/hub.js:49` | Split off (D10) |
| intent | minor | Validation still says an adapter without `steer` gets no reminders; the gate is now `reportsText` | upheld | Bullet removed |
| mechanics | minor | Validation still says one reminder per item; Spec 5 allows 3 | upheld | Reworded |

**Pending review decision (round 3):** split offer. The Codex steer-visibility part (Spec 2 Codex bullet and its tests) drew upheld blocking or major findings in rounds 1, 2 and 3; nothing else drew any in round 3. Intent: offer to move it to its own thread before allocating round 4. Question card id: 4b9399f7-f970-c34b-d1a6-793f86b7047c. **Answered:** Split it off (D10).

**Stub handoff (complete):** post `stub` with `review_approval` 4b9399f7-f970-c34b-d1a6-793f86b7047c, title "Show GPT leads' answers while they wait", `depends_on_parent: true`, group "Assistant & project leads", summary exactly as saved on the question card. Stub card id: 7b0a7474-3be3-c902-28fc-5334fb70be3f.

### Round 4 — 2026-12-23

**Lanes:** intent — claude / claude-opus-5-5; mechanics — gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `3d7e1cab`. **Outcome:** unclean.

**Changed since Round 3** (diff `18db06b9..3d7e1cab`, PLAN.md and IDEA.md):
- D10 split: Spec 2 Codex bullet and the Codex parser test removed; `connectors/codex/hub.js` unchanged; C2 removed; IDEA Not doing gains GPT mid-wait visibility.
- Behaviour paragraph and Spec 9 guide text now say GPT leads answer but the answer can stay hidden until the turn ends.
- Validation: runner bullet allows one reminder per eligible call, at most 3 per item; the stale "adapter without `steer`" case removed.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics + intent | blocking / major | Spec 3 still settles Codex steered records from a reply the unchanged parser can't find; continuation could be dropped and the GPT user never answered | upheld (blocking) — `follow-through.js` `weigh()`/`prompt()` | Spec 3 scoped to `steeredTurns` connectors; Codex keeps `shared` and the continuation; tests |
| mechanics | minor | Spec 1 `'chat'` rule applies to Codex without publishing anything | upheld | Spec 1 gated on manifest `capabilities.steeredTurns` (Claude only) |
| mechanics + intent | minor | lead.md "what you write is shown" and guide/Behaviour overstate what GPT leads get | upheld | Sentence dropped; Behaviour and Spec 9 name the GPT thread-lead and project-lead cases |

### Round 5 — 2026-12-23

**Lanes:** intent — claude / claude-opus-5-5; mechanics — gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `b059b7ff`. **Outcome:** clean.

**Changed since Round 4** (diff `3d7e1cab..b059b7ff`, PLAN.md):
- Spec 1: `'chat'` publication gated on a new connector manifest flag `capabilities.steeredTurns` (Claude only); Codex and others keep `'input'`. Owners line added.
- Spec 3: steered settlement only for `steeredTurns` connectors; Codex keeps `record.shared` and the shared-turn continuation.
- Spec 4: lead.md bullet drops "From that message on, what you write in that turn is shown."
- Behaviour paragraph, Spec 9 guide text and an edge case now state the GPT thread-lead (answer after the turn) and GPT project-lead (may stay hidden) cases.
- Validation: Codex stays `'input'`; Codex record keeps continuation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Behaviour/guide imply a GPT answer shows mid-wait when the user started the turn; nothing supports that | upheld | Behaviour and guide make no promise for GPT |
| intent | minor | Guide wording uses internal terms ("started privately", "follow-up lands") | upheld | Spec 9 gives plain-words text and bans internal terms |
| mechanics | blocking | Manifest flag lacks contract validation and registry regeneration; Claude-only edit fails the registry freshness test | downgraded (minor) — a missing implementation step that `connectors/export.js --check` and the contract test surface loudly; it cannot build the wrong thing | Spec 1: optional top-level `steeredTurns` validated like `nativeAcp`, registry regenerated, tests added |
| mechanics | minor | `reserve()` and later steers also set `shared` | upheld | Spec 3 covers all three writes; two-steer test |
| mechanics | minor | Codex must keep existing `inputShow` conditions, not unconditional `'input'` | upheld | Spec 1 wording and test |
| mechanics | minor | Post-turn repeat promise for GPT not guaranteed | upheld | Promise removed |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Machine reply-due safety net (Spec 5, 7; Spec 4 tools.js/lead.js wording) | `machine/lib/native/reply-due.js` (new), `tools.js`, `runner.js`, `protocol.js`, `lead.js`, `machine/test/native-runner.test.js`, `machine/AGENTS.md` | standard xhigh / gpt-6.1-terra | wc-916193a68604-worker-7 | `node --test machine/test/native-runner.test.js`; `bash machine/test/run.sh` | done |
| T2 | Claude and Codex native adapters report mid-turn text (Spec 6, `reportsText`) | `connectors/claude/native.js`, `connectors/codex/native.js`, `machine/test/native-providers.test.js` | standard / gpt-6.1-terra | wc-916193a68604-worker-2 | `node --test machine/test/native-providers.test.js`; `node connectors/export.js --check` | done |
| T3 | Steered Claude turns public and self-settling; reminder stripped (Spec 1, 2, 3, 8; POLICY wording) | `connectors/claude/manifest.js`, `connectors/contract.js`, `connectors/registry.json`, `connectors/claude/hub.js`, `connectors/hub-common.js`, `viewer/app/follow-through-publication.js`, `viewer/app/follow-through.js`, their viewer tests, `machine/test/connectors-contract.test.js` | standard / gpt-6.1-terra | wc-916193a68604-worker-3 | viewer follow-through, publication and parser tests; contract test; export `--check` | done |
| T4 | Rule and guide wording (Spec 4 lead.md/project-lead.md, Spec 9) and guide Source remap; after T1–T3 merge | `protocol/app/lead.md`, `protocol/app/project-lead.md`, `docs/guide/` | standard / gpt-6.1-terra | wc-916193a68604-worker-12 | rendered-text review; Source line check | done |
| T5 | Strip a `[wc:reply-due]` reminder carried as its own content item of a tool result (Spec 8 follow-up to T3) | `connectors/hub-common.js` (`foldResults`), `viewer/test/app-follow-through-publication.test.js` | light / gpt-6-luna | wc-916193a68604-worker-9 | `npm --prefix viewer test -- test/app-follow-through-publication.test.js` | done |
| T6 | Remediation 1: whitespace-only assistant text must not close a steer reminder (Spec 5) | `machine/lib/native/reply-due.js`, `machine/test/native-runner.test.js` | light / gpt-6-luna | wc-916193a68604-worker-13 | `node --test machine/test/native-runner.test.js` | done |

## Log

- 2026-12-23: Ready check: hub and machine answer; claude 2.1.348 and codex-cli 0.178.0 installed; Codex preflight token fresh. Approval card 7e5e8b7e-2081-8060-46a1-e3b67e404f50.
- 2026-12-23: Build started. Check Once Built C1, C3, C4 are sub-lead-owned (they need the merged build and a live native lead).
- 2026-12-23: T1 attempt 1 (wc-916193a68604-worker) returned with no changes and no reason; brief rewritten with code anchors, work order and incremental commits; restarted as wc-916193a68604-worker-5 (same tier, rewrite before step-up). A `--replaces` restart was refused (native launch unavailable), so it runs on a fresh branch.
- 2026-12-23: T1 attempt 2 (wc-916193a68604-worker-5) landed only the Spec 4 wording and reported cases 1-11 unfinished with no reason. Escalation rung 1: effort raised to xhigh at Standard (gpt-6.1-terra), fresh session wc-916193a68604-worker-7 on the same rewritten brief (`--replaces` refused again).
- 2026-12-23 — Choice: T2, connectors/claude/native.js: joins an assistant frame's text parts with no separator (worker reported none; listed from the diff).
- 2026-12-23 — Choice: T2, machine/test/native-providers.test.js: covers the four numbered cases in two tests (one per adapter) that compare events with and without agentTool (worker reported none; listed from the diff).
- 2026-12-23 — T2 accepted (band: scout, read by me: no scout available): focused tests 33/33 and export --check re-run by me; the two broad machine-suite failures (service-live-restart protected submission boundary, service idle usage timeout) pass alone, outside T2's boundary.
- 2026-12-23 — Choice: T3, viewer/test/app-follow-through-publication.test.js: parser fixture cases live in the publication test file, which already holds the native streamInput parser cases.
- 2026-12-23 — Choice: T3, viewer/test/app-follow-through.test.js: the two-steer settlement test also checks the opening input and its continuation.
- 2026-12-23 — Choice: T3, connectors/claude/hub.js: a steered turn keeps `after` (the turn it landed in) alongside `steered: true`; only the inheritance of hidden replies is skipped (listed from the diff).
- 2026-12-23 — Choice: T3, viewer/app/follow-through-publication.js: `inputShow` takes a `steeredTurns` argument that publication() derives from the target's manifest (listed from the diff).
- 2026-12-23 — T3 accepted (band: scout, read by me: no scout available): focused viewer tests 85/85, contract 12/12, export --check re-run by me; test-support full-run.test.js timing failures pass on the feature branch alone (15/15), outside T3. Gap noticed: foldResults strips the reminder only as a blank-line paragraph of the joined text; a reminder pushed as its own `{content:[…]}` item (Spec 5) is joined with no separator by `textOf` and would show. Added T5.
- 2026-12-23: T5 attempt 1 (wc-916193a68604-worker-8) sent back: it filtered `result.content` and tested `{content:[…]}`, but real Claude tool_result content is a bare array, so the reminder would still show. Brief rewritten with the real shape; fresh session wc-916193a68604-worker-9 (same tier, rewrite before step-up).
- 2026-12-23 — T5 accepted (band: scout, read by me: no scout available): viewer publication + chat tests 160/160 re-run by me; bare-array tool results now drop a standalone reminder item. Worker reported no choices; none seen in the diff.
- 2026-12-23 — Choice: T1, machine/lib/native/tools.js: `create` takes `reportsText` as a trailing boolean argument, off by default.
- 2026-12-23 — Choice: T1, machine/lib/native/reply-due.js: keeps the last 64 KiB as UTF-8 bytes, decodes for matching; snapshots reminders and counts a nudge at tool-call start.
- 2026-12-23 — Choice: T1, machine/test/native-runner.test.js: new cases use an in-process text-reporting adapter and mocked hub instead of a separate runner process.
- 2026-12-23 — Choice: T1, machine/lib/native/runner.js: clears reply-due state when `observe` journals a `settled` event for that turn (listed from the diff).
- 2026-12-23 — T1 accepted (band: scout, read by me: no scout available) on escalation rung 1 (Standard, xhigh effort): native-runner 95/95 re-run by me. Noted, not blocking: an item opens when the disposition relay resolves, including an unconfirmed hub reply; a tool call in `starting_turn` keys state by the submit id (cleared only at runner exit).
- 2026-12-23: T4 attempt 1 (wc-916193a68604-worker-10) came back partial (b99f58741): wording and guide answers done, but the project-lead Spec 4 paragraph was inserted mid-paragraph and the remapped Source references were not verified. Rewritten brief builds on b99f58741 (cherry-pick), fixes the placement and verifies each reference; fresh session wc-916193a68604-worker-11 at the same tier.
- 2026-12-23: T4 attempt 2 (wc-916193a68604-worker-11) could not cherry-pick b99f58741 (worker sandbox has no session token for wc.js git). I merged the partial branch wc-916193a68604-w8 into the feature branch (1126309e1) as a starting point; T4 is not accepted and stays in_progress. Fresh session wc-916193a68604-worker-12 fixes the project-lead placement and verifies every changed Source reference.
- 2026-12-23: T4 attempt 3 (wc-916193a68604-worker-12, 93df7084a) fixed the project-lead paragraph placement but left the citation audit incomplete; merged as f16a4dc3c. My check (difflib line map of each cited file from fd3e9b538, comparing cited text) found 19 references into `protocol/app/project-lead.md` shifted by one instead of two; I re-derived them with the script and committed the fix (a435b0bb6, 4d397377b, bac163582, fddd5824c). Every changed guide `Source:` reference now cites the same text it cited at fd3e9b538, or (for the two rewritten threads.md answers) new lines I opened and confirmed: `viewer/app/follow-through-publication.js:74-75`, `connectors/claude/hub.js:51-61`, `machine/lib/native/reply-due.js:3-4`, `machine/lib/native/lead.js:3-5`.
- 2026-12-23 — Choice: T4, docs/guide/stubs.md: a citation that pointed at a blank line above `transfer()` in `viewer/app/follow-through.js` now cites the function itself (287-292).
- 2026-12-23 — Choice: T4, docs/guide/threads.md: the native-control answer states message timing briefly and links to the Send now answer for detail; README index entries gained short descriptions.
- 2026-12-23 — Choice: T4, docs/guide/*: references into lead.md and project-lead.md shifted by the Spec 4 edits were remapped too, not only references into code.
- 2026-12-23 — T4 accepted (band: scout, read by me: no scout available) after three worker attempts and my own Source remap; `node --test viewer/test/protocol-rules.test.js` 86/86. Rendered text: lead.md "How you talk to the user" mid-turn bullet and "Close each record", project-lead.md Project memory paragraph and Speak-only addition, and the POLICY second line read as Spec 4 says; the follow-through block still tells the lead to post `disposition` and write the answer.
- 2026-12-23: Worker branches wc-916193a68604-w4 (worker-5, T1 attempt 2) and wc-916193a68604-w6 (worker-8, T5 attempt 1) hold rejected work and are not merged, so their worktrees stay until the lead removes them.
- 2026-12-23: All tasks done; COMPLETION.md written; status verifying. Comparison commit 81a833a132d2c35536c8706d3dbfa91048f5f7ef (merge-base with origin/main after fetch); picker base the same.
- 2026-12-23: Verification attempt 1: round faf09afd-5bee-4eb9-9801-656ebe0894ce (1 slot), verifier wc-916193a68604-verifier (gemini-4-neon, --not-provider gpt) on 950bfc7f7.
- 2026-12-23: Verification attempt 1 FAIL, 1 gap (whitespace-only text closes steer items; normal use, must-fix), 0 rare paths; round checkpointed (verify-1-round). REMEDIATION-1.md written; T6 added.
- 2026-12-23: The machine refused the T6 repair start ("repair task refused") because `machine/lib/comparison-runtime.js` repairTask compares the whole `status:` value including the trailing `# planning | …` comment; removed the comment from the status line, then T6 started as wc-916193a68604-worker-13.
- 2026-12-23 — T6 accepted (band: scout, read by me): native-runner 95/95 re-run by me; cause note in commit 89c4e9a32 and report. Worker reported no choices; none seen in the diff.
- 2026-12-23: Verification attempt 2: round 3e043cec-8c40-44a7-b1e3-cd3b0fe45c26 (1 slot), verifier wc-916193a68604-verifier-2 (gemini-4-neon) on 1330fbf5c; picker base 950bfc7f7.
- 2026-12-23: Verification attempt 2 PASS (0 gaps, 0 rare paths); round checkpointed (verify-2-round). Full run on 85f3890cc (verified 1330fbf5c + this Log's previous line): all 9 suites exit 0.
