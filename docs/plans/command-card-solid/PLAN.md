---
slug: command-card-solid
status: verifying
created: 2026-12-01
---

# Make the Run a command card solid

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Skip designer mockups for this feature | The visible changes (Stop button and live output in running state, Cancelled and Expired outcomes) reuse existing command/sudo card components and CSS classes (`actions`, `danger` button, `sudo-outcome`, `sudo-output`, `sudo-cut`) with no new layout or design language. | defaulted |
| 2 | Overlap with 439ce28d7757: Keep the plan as it is (stop button, live output, waiting expiry, and withdrawn-press ordering); thread 439ce28d7757 was working on dropped Run replies and archiving during a command, not these four items (overlap card d65feedd-5f84-429f-9524-39426233d98b) | Collin chose to keep both threads moving in parallel since their features are distinct and only share underlying files. | user |
| 3 | Tapping Stop cancels a running command immediately (one tap, no confirmation) | Faster and safer when a command is stuck or misbehaving. | user |
| 4 | Default waiting command card expiry to 1 hour | Matches sudo cards so both command-running cards follow the same rule by default. | user |
| 5 | Add a Settings → Threads control for command card expiration time | Collin requested a setting to control the expiration time; updated `IDEA.md` to include it. | idea-change |
| 6 | Use preset dropdown values (`15m`, `30m`, `1h`, `4h`, `24h`, `Never`) in Settings → Threads (`command_expiry_minutes`, default `60`), evaluated dynamically against `card.created_at`; deliver live output on the machine's existing 2s poll tick bounded to the 64 KiB head+tail cap; Stop sends SIGTERM then SIGKILL after the existing kill grace period | Phone-friendly presets match existing Settings controls, dynamic evaluation works cleanly on existing waiting cards without migration, and reusing the 2s poll tick and 64 KiB buffer keeps the machine and hub simple and bounded. | defaulted |
| 7 | Split the Stop button for running commands into its own follow-up thread ("Stop a running command from the card"), superseding Decision 3 for this thread | Stopping a running command kept drawing restart/timeout edge cases while live output, waiting expiry (with Settings control), and withdrawn press ordering had settled; splitting lets the rest ship cleanly first. | idea-change |

## Spec

### Overview

This feature hardens the lead-only **Run a command** card (`kind: "command"`) in three areas plus a Settings control:

1. **Live output while running** (machine pushes bounded partial output to the hub on its poll tick; hub persists it on the running card; browser renders it live while preserving scroll position).
2. **Waiting command card expiry & setting** (hub-side expiry after `command_expiry_minutes`, default 60 minutes, configurable in Settings → Threads; `expired` state, cleared from Needs you, lead notified).
3. **Withdrawn command card press ordering** (archived, assistant, and state checks run before the generic withdrawn check for `command` cards).
4. **Protocol, API docs, and user guide updates** matching all visible behavior changes.

**Non-goals (explicitly out of scope):**
- Stopping a running command from the card (split into its own follow-up thread: "Stop a running command from the card"; ignore the earlier `Stop:` bullet in `MAP.md`).
- Dropped connections when pressing Run (`starting` in-between state) and archiving a thread while a command runs (handled by thread `439ce28d7757`).
- Interactive stdin, commands longer than 10 minutes, or background processes outliving the command.
- Changes to `sudo` cards.

```mermaid
flowchart TD
  A["Waiting command card"] --> B{"User taps Run, Decline, or Talk?"}
  B -- "no, time passes" --> C{"Past expiry setting?"}
  C -- "yes (sweep or startup)" --> D["Mark expired, clear Needs you, tell lead"]
  B -- "yes" --> E{"Archived or assistant?"}
  E -- "yes" --> F["Refuse: 409 archived or 403 needs you"]
  E -- "no" --> G{"Still waiting and not expired?"}
  G -- "no (expired or already withdrawn)" --> H["Mark expired if needed, refuse 409"]
  G -- "yes, Run" --> I["Start command on machine"]
  I --> J["Machine sends bounded live output on 2s tick"]
  J --> K["Hub saves output, UI updates and keeps scroll"]
  K --> L["Command finishes: mark ran or failed, tell lead"]
```

---

### S1. Machine runner: live output while running (`machine/lib/commands.js`)

#### S1.1 In-memory active command output snapshots
- `CommandRequests` (`machine/lib/commands.js`) tracks active running commands in memory (e.g., `this.active = new Map()` keyed by `cardId`) holding:
  - `snapshot()`: returns `{ output: Buffer.concat([first, last]).toString('utf8'), truncated: total > first.length + last.length, bytes: total }` using the existing 32 KiB head + 32 KiB tail buffers (`first`, `last`, `total`),
  - `lastSentBytes` (initially `0`).
- Register the entry in `this.active` once `run(input)` spawns the child, and remove `id` from `this.active` in `finish(id, result)` (or `finalize`).
- Keep `this.active` in memory only; do not write live output chunks to `<stateDir>/command-requests.json` on every tick.

#### S1.2 Live output delivery in `tick()`
- In `CommandRequests.tick()` (`machine/lib/commands.js`), in addition to delivering unacked terminal entries (`entry.state !== 'running' && !entry.acked`), iterate active `running` entries:
  - Read `snap = active.snapshot()`.
  - If `snap.bytes > active.lastSentBytes`:
    - `POST` to `<hub_url>/api/machine/command-outcome` with `x-wheelchair-machine-secret` and body:
      `{ id, thread_id: entry.thread_id, state: 'running', output: snap.output, truncated: snap.truncated, delivery_id: \`${id}:running:${snap.bytes}\` }`
    - If `res.status >= 200 && res.status < 300`, set `active.lastSentBytes = snap.bytes`.
    - On `409` or network/5xx error, do not delete `entries[id]`; leave `lastSentBytes` unchanged on error so the next tick retries with the latest snapshot.
    - Never delete `entries[id]` on a `running` delivery.
- Terminal delivery stays unchanged: once `finalize()` transitions `entries[id]` to `ran` or `failed`, `tick()` delivers the terminal outcome with `delivery_id = sha256("${id}:${entry.state}")` and deletes `entries[id]` on `2xx` or `409`.

---

### S2. Hub state machine, presses, and chat bubbles (`viewer/app/cards.js`, `viewer/app/threads.js`, `connectors/hub-common.js`)

#### S2.1 Command states and `applyCommandState` (`viewer/app/cards.js`)
- Update `COMMAND_RANK` using ordered lifecycle levels so `waiting` < any pre-running state (such as `starting` if merged with companion thread `439ce28d7757`) < `running` < terminal states (`ran`, `declined`, `failed`, `expired`):
  - On this branch: `{ waiting: 0, running: 2, ran: 3, declined: 3, failed: 3, expired: 3 }` (leaving rank `1` open for any pre-running state, and checking terminal status via `COMMAND_TERMINAL_STATES.has(status.state)` rather than a hardcoded `2`).
- Keep `validCommandStatus(body)` accepting `state` in `['running', 'ran', 'failed']`, optional `exit_code` (integer, required when `state === 'ran'`), optional `output` (string), optional `truncated` (boolean), and optional `reason` (string).
- Update `applyCommandState(hub, thread, cardId, status)`:
  - When `status.state === 'running'`:
    - If `currentRank < COMMAND_RANK.running`: set `card.state = 'running'`, apply any `output` (`terminalSafe`) and `truncated`, save thread, and return `true`.
    - If `currentRank === COMMAND_RANK.running`: update `card.output` (if `typeof status.output === 'string'`, via `terminalSafe`) and `card.truncated` (if `typeof status.truncated === 'boolean'`). Only call `await hub.save(thread)` and return `true` if at least one of these fields actually changed; otherwise return `false`. Do **not** enqueue any lead message.
    - If `currentRank > COMMAND_RANK.running` (already terminal): ignore and return `false` (protects against a late in-flight live-output POST arriving after completion).
  - When `COMMAND_TERMINAL_STATES.has(status.state)` (`ran`, `declined`, `failed`, `expired`):
    - Ignore if `currentRank >= COMMAND_RANK[status.state]` (already terminal).
    - Set `card.state = status.state`.
    - Copy terminal fields: `exit_code` (if integer), `output` (`terminalSafe`, if string), `truncated` (if boolean), `reason` (`terminalSafe`, if string). For `declined` and `expired`, do not attach output/reason.
    - Lead message line (`[card ${card.id}] ${line}`):
      - `ran`: `` `ran: exit ${card.exit_code}\n${card.output || ''}` ``
      - `declined`: `'declined'`
      - `failed`: `` `run failed: ${card.reason || 'no reason given'}${card.output ? `\n${card.output}` : ''}` ``
      - `expired`: `'expired'`
    - Enqueue to the latest live lead (fallback: `card.session`, then last lead) unless `thread.archived`, or save thread directly if no lead / archived, exactly as today.
- Update `connectors/hub-common.js` `cardBubble(text)`:
  - Strip lines after the first for `ran:`, `sudo ran:`, and `run failed:` so multi-line command output stays on the card and does not flood the user's chat bubble:
    `if (/^(?:(?:sudo )?ran:|run failed:)/.test(match[1])) return match[1].split('\n', 1)[0];`

#### S2.2 Withdrawn press ordering & press-time expiry (`viewer/app/threads.js`)
- In `press(hub, id, cardId, input, by)` (`viewer/app/threads.js`):
  - For `card.kind === 'command'`, run checks in this exact order **before** `if (card.retracted_at)`:
    1. `if (thread.archived) throw appError(409, 'thread is archived');`
    2. `if (by === 'assistant') throw appError(403, 'a command to run needs you');`
    3. Dispatch directly to `pressCommand(hub, thread, card, input)` (keeping `thread.user_at` updated on successful presses as today).
  - For all non-`command` cards, keep `if (card.retracted_at) throw appError(422, 'this card was withdrawn');` unchanged.
- In `pressCommand(hub, thread, card, input)`:
  - Allowed actions remain `['run', 'decline', 'talk']`; any other action throws `400 'unknown card press'`.
  - Only when `card.state === 'waiting'`: check `isCommandExpired(card, expiryMinutes)` (see S3.2); if expired, expire it in place (`await applyCommandState(hub, thread, card.id, { state: 'expired' })`) and throw `409 'this command is no longer waiting'`. Never expire non-`waiting` states (including any pre-running `starting` state if merged with companion thread `439ce28d7757`).
  - Keep the existing pre-running state gate (on this branch, `if (card.state !== 'waiting') throw appError(409, 'this command is no longer waiting')`, which catches normally retracted command cards because retract sets `state = 'declined'`; if merged after companion thread `439ce28d7757`, preserve its allowed recovery actions on `starting` cards).
  - After that state gate, keep `if (card.retracted_at) throw appError(422, 'this card was withdrawn');` as a safety guard so a retracted card that is somehow still `waiting` can never start on the machine.
  - Otherwise proceed with existing `run` / `decline` / `talk` logic.

---

### S3. Waiting command card expiry & Settings control (`viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/app/cards.js`, `viewer/app/hub.js`, `viewer/pages/settings.js`)

#### S3.1 Setting: `command_expiry_minutes`
- **Schema & defaults (`viewer/app/settings.js`)**:
  - Export `COMMAND_EXPIRY_OPTIONS = [15, 30, 60, 240, 1440, 0]` (minutes; `0` means Never).
  - Default in `defaults()`: `command_expiry_minutes: 60`.
  - In `normalize(saved)`: keep `saved.command_expiry_minutes` if `COMMAND_EXPIRY_OPTIONS.includes(saved?.command_expiry_minutes)`, else `60`.
  - In `describe(hub)` (`viewer/app/settings.js:634-644`): explicitly include `command_expiry_minutes: settings.command_expiry_minutes` in the returned object so `GET /settings` returns the saved value.
- **HTTP API (`viewer/app/routes.js`)**:
  - In `PUT /settings/preferences`: when `command_expiry_minutes` is present in the request body, validate `COMMAND_EXPIRY_OPTIONS.includes(body.command_expiry_minutes)` (else `400 'command_expiry_minutes must be 0, 15, 30, 60, 240, or 1440'`), save it in `settings.update`, and include `command_expiry_minutes` in the response payload.
  - Do not add `command_expiry_minutes` to `viewer/app/assistant-actions.js` `preferenceKeys` (command-card controls stay user-only).
- **Settings UI (`viewer/pages/settings.js`)**:
  - Add `d.command_expiry_minutes` to `blockSlice('thread-view')` (`viewer/pages/settings.js:254`) so live settings refresh repaints the block when `command_expiry_minutes` changes in another tab or window.
  - In `renderThreadView` (category `threads`, block `thread-view`), add a row **Command card expiry**:
    - Label: `Command card expiry`
    - Description: `Waiting Run a command cards expire after this time and clear from Needs you. Changes also apply to cards already waiting.`
    - Control: `<select>` with options: `15 minutes` (`15`), `30 minutes` (`30`), `1 hour` (`60`), `4 hours` (`240`), `24 hours` (`1440`), `Never` (`0`), selected from `data.command_expiry_minutes`.
    - On `change`, immediately `PUT /wheelchair/api/settings/preferences` with `{ command_expiry_minutes: Number(select.value) }`, disabling the select while saving to prevent overlapping writes and restoring `select.value = String(data.command_expiry_minutes)` on failure (matching the existing Settings preference dropdown pattern in `viewer/pages/settings.js:983,3351`).

#### S3.2 Hub-side expiry enforcement (`viewer/app/cards.js`, `viewer/app/hub.js`)
- Helper `isCommandExpired(card, expiryMinutes, now = Date.now())`:
  - Returns `true` iff `expiryMinutes > 0`, `card.kind === 'command'`, `card.state === 'waiting'` (strictly `waiting` — never expires `running` or any pre-running state such as `starting`), `!card.replaced`, `!card.retracted_at`, `createdMs = Date.parse(card.created_at)` is finite, and `now - createdMs >= expiryMinutes * 60_000`.
- **Background sweep (`viewer/app/hub.js`)**:
  - Add `expireCommands(now = Date.now())` on `Hub`:
    - Load `expiryMinutes = (await settings.load(this)).command_expiry_minutes`. If `expiryMinutes === 0`, return immediately.
    - Scan all non-archived, non-frozen threads; for each thread that has at least one card matching `isCommandExpired(card, expiryMinutes, now)`, acquire `this.withThread(t.id, async () => { ... })`.
    - **Inside the lock**: re-load `const thread = await this.thread(t.id)` and re-check `!thread.archived` and not frozen (`handoff.isFrozen` / `refuseFrozen`). Iterate candidate cards, and **before expiring each card** re-read `const freshExpiry = (await settings.load(this)).command_expiry_minutes` (breaking if `freshExpiry === 0`, so a concurrent save to `Never` or a longer duration during an earlier card's lead delivery is respected). If `isCommandExpired(card, freshExpiry, now)`, call `await applyCommandState(this, thread, card.id, { state: 'expired' })`.
  - Run `expireCommands()` on `waitTimer` (60s) and once during `Hub.init()` (non-blocking or awaited safely so cards that aged out while the hub was stopped expire promptly on restart). Do **not** add an extra timer or config option — tests invoke `hub.expireCommands(futureTimestamp)` directly.
- **Just-in-time check on press (`viewer/app/threads.js`)**:
  - In `pressCommand`, before handling `run`, `decline`, or `talk` on a `waiting` command card, load `expiryMinutes` from `settings.load(hub)`; if `isCommandExpired(card, expiryMinutes)`, call `await applyCommandState(hub, thread, card.id, { state: 'expired' })` and throw `409 'this command is no longer waiting'`.
  - Retract (`viewer/app/cards.js`) stays unchanged: retracting an unswept waiting command card marks it `declined` + `retracted_at` as today, clearing it from Needs you without extra lock choreography.
- **Needs you (`viewer/app/views.js`)**:
  - Already checks `card.state === 'waiting'`, so transitioning to `'expired'` automatically removes the card from Needs you.

---

### S4. Thread UI: live output and Expired state (`viewer/pages/thread.js`)

- In `case 'command':` (`viewer/pages/thread.js`):
  - **`state === 'running'` (and `!card.retracted_at`)**:
    - Status line: `<p class="sudo-outcome">Running…</p>`.
    - Live output (when present):
      - If `card.output`: `<pre class="sudo-output">` with `card.output`.
      - If `card.truncated`: `<p class="dim sudo-cut">Output cut</p>`.
  - **Preserving scroll position during live-output redraws (`viewer/pages/thread.js`)**:
    - Before `reconcile` replaces a `command` card node in `chatEl`, capture for each existing `command` card whether its `.sudo-output` element was scrolled to the bottom (`scrollHeight - scrollTop - clientHeight <= 8`) or its exact `scrollTop` if the user scrolled up to read earlier lines.
    - After `reconcile` inserts the updated `command` card node, if `.sudo-output` exists: if it was at the bottom before redraw, scroll it to `scrollHeight`; otherwise restore the saved `scrollTop`.
  - **Terminal states (`else` branch)**:
    - `state === 'ran'`: unchanged (`'Ran: exit ' + card.exit_code`, `bad` if non-zero, output + cut notice).
    - `state === 'declined'`: unchanged (`'Declined'`, no output).
    - `state === 'expired'`: `<p class="sudo-outcome">Expired</p>`, no output.
    - `state === 'failed'`: unchanged (`'Failed: ' + (card.reason || 'no reason given')`, `bad`, output + cut notice).

---

### S5. Protocol, API docs, and User Guide updates

- `protocol/app/cards-lead.md` (`### command` section and `### retract` section around line 430):
  - Document live output while running, the `expired` state, the configurable waiting expiry (default 1 hour in Settings → Threads), and the new lead message: `[card <id>] expired`.
  - In the `retract` section, note the `command` card exception: a press on a withdrawn `command` card runs archived (`409`), assistant (`403`), and state (`409 'this command is no longer waiting'`) checks first before the generic `422 'this card was withdrawn'` fallback.
- `protocol/app/lead.md` (`## Asking the user to run an ordinary command`):
  - Add `expired` to the outcomes the lead acts on.
- `protocol/app/cards.md` (`The press forms, in full`):
  - Add `expired` to the `command` bullet.
- `viewer/app/API.md`:
  - Document `command_expiry_minutes` in `/settings` and `/settings/preferences`.
  - Update the `POST /threads/:id/cards/:cardId/press` row (`viewer/app/API.md:23`) to note that `command` cards run archived (`409`), assistant (`403`), and state (`409 'this command is no longer waiting'`) checks before the retracted `422` check (so a normally retracted command card, whose state is `declined`, returns `409` or `403`, with `422` only as a fallback if a retracted card were still `waiting`).
- `docs/guide/sudo.md`, `docs/guide/settings.md`, `docs/guide/README.md`, and shifted `Source:` references:
  - Update `docs/guide/sudo.md` ("What can I do with a Run a command card?") to explain live output on the card while running, waiting card expiry (default 1 hour, configurable in Settings → Threads), and the `Expired` outcome; keep `Source:` line references accurate.
  - Add a question-form entry `### How long does a Run a command card wait before expiring?` to `docs/guide/settings.md` (mentioning the default 1 hour, the `Never` option, and that changing the setting also applies to cards already waiting) with accurate `Source:` line references.
  - Add the matching index link for that heading to `docs/guide/README.md` under Settings.
  - Check and update every `Source:` line reference across all of `docs/guide/` that points into any source file modified by this change (`viewer/app/{cards,threads,settings,routes,hub}.js`, `viewer/pages/{thread,settings}.js`, `machine/lib/commands.js`, `connectors/hub-common.js`, and `protocol/app/{cards-lead,lead,cards}.md`), per `CONTRIBUTING.md:43`.

---

### Validation Commands

Targeted commands covering all touched areas (whole-suite / full run is handled by the pusher before push):

1. Machine command runner & name-guard tests (live output delivery in `tick()`, 64 KiB cap/truncation, retry on error, no deletion on `running` delivery):
   ```bash
   node --test machine/test/commands.test.js machine/test/name-guard.test.js
   ```
2. Hub command card & settings tests (live output updates, expiry sweep + per-card setting re-check under lock + `Hub.init()` startup sweep + `waitTimer` periodic sweep + just-in-time expiry on press, setting validation & `describe()`, real retracted command card press returning 409/403 + `retracted_at` safety guard, chat bubble stripping):
   ```bash
   node --test viewer/test/app-command-card.test.js viewer/test/app-settings.test.js
   ```
3. Browser tests (Chromium + Firefox via `viewer/playwright.config.js` for command card live output, scroll preservation, `Expired` state, and Settings → Threads control + live refresh):
   ```bash
   npm --prefix viewer run test:browser -- app-command-card.spec.js app-settings.spec.js
   ```
4. Protocol & guide review check (`CONTRIBUTING.md:43,97`): review the rendered markdown of edited `protocol/app/{cards-lead,lead,cards}.md`, `viewer/app/API.md`, and `docs/guide/{sudo,settings,README}.md`, confirm `[card <id>] expired` matches between `viewer/app/cards.js` and the protocol rules, and verify all `Source:` line citations across all of `docs/guide/` pointing into any file modified by this change resolve to the right lines.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | S3.2 adds unnecessary `commandExpiryTimer` / `options.commandExpiryPollMs` for tests when `expireCommands(now)` can be called directly | upheld | Removed extra timer and option; `expireCommands(now)` runs on `waitTimer` and `Hub.init()`, and tests call it directly |
| intent | minor | Settings description and guide do not tell Collin that changing expiry also applies to cards already waiting | upheld | Added explicit note to S3.1 Settings description and S5 `docs/guide/settings.md` |
| intent | minor | S5 `docs/guide/settings.md` entry should use question-form heading and unconditionally update `docs/guide/README.md` | upheld | Named question-form heading and required `docs/guide/README.md` index update in S5 |
| intent | minor | Check once built: live output redraws every 2s could reset scroll/selection inside `.sudo-output` on a phone | upheld | Added explicit scroll-position and Stop-focus preservation across live-output redraws in S4 |
| mechanics | blocking | Expiring a command card inside `acceptCard` retract calls `applyCommandState` while holding `updateThread` lock, causing deadlock | upheld | Fixed S3.2: mutate `target.state = 'expired'` inside `updateThread`, return `{ expiredCommand }`, enqueue lead message after `updateThread` commits, then throw 422 |
| mechanics | blocking | `GET /settings` omits `command_expiry_minutes` because `settings.describe()` lists fields explicitly | upheld | Added explicit `settings.describe()` update in S3.1 |
| mechanics | major | Timeout timer stays armed during cancel grace period so Stop accepted first could be reported as timeout | upheld | Added first-wins `stopReason` and `clearTimeout(timeoutTimer)` on cancel (and vice versa) plus tests for both orders in S1.2 |
| mechanics | major | Expiry sweep could use stale `expiryMinutes` or miss archived/frozen change while waiting for thread lock | upheld | Required re-reading `settings.load(this)` and re-checking archived/frozen inside `hub.withThread` in S3.2 |
| mechanics | major | Companion thread `439ce28d7757` uses rank 1 for `starting` and rank 2 for `running`; verbatim rank tables could conflict | upheld | Updated S2.1 to leave rank 1 open (`waiting: 0, running: 2, terminal: 3`) and S3.2 to expire strictly `state === 'waiting'` |
| mechanics | major | Open Settings tab would stay stale on `command_expiry_minutes` change because `blockSlice('thread-view')` uses an explicit field list | upheld | Added `d.command_expiry_minutes` to `blockSlice('thread-view')` in S3.1 |
| mechanics | minor | Live output card replacement resets `.sudo-output` scroll and loses Stop button focus | upheld | Specified scroll-position and Stop-focus preservation in S4 |
| mechanics | minor | `Hub.start()` does not exist (server calls `Hub.init()`) and extra timer lacked shutdown handling | upheld | Changed `Hub.start()` to `Hub.init()` and dropped extra timer in S3.2 |
| mechanics | minor | Root `npx --prefix viewer playwright test ...` misses `viewer/playwright.config.js` and skips Firefox | upheld | Updated Validation Command 3 to `npm --prefix viewer run test:browser -- app-command-card.spec.js app-settings.spec.js` |
| mechanics | minor | Validation list omits mapped `node --test machine/test/name-guard.test.js` | upheld | Added `machine/test/name-guard.test.js` to Validation Command 1 |
| mechanics | minor | Validation list omits protocol review and lead outcome consumption check | upheld | Added Validation Command 4 covering rendered protocol review and outcome matching |
| mechanics | minor | Guide index update was conditional and shifted `Source:` refs outside edited guide pages were not mentioned | upheld | Made `docs/guide/README.md` update unconditional and required updating shifted `Source:` refs across `docs/guide/` in S5 |

### Round 2 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- S1.1–S1.2: Added first-wins `stopReason` (`'cancelled' | 'timeout'`) and cleared `timeoutTimer` on cancel (and vice versa), with tests for both orders.
- S2.1: Updated `COMMAND_RANK` to leave rank 1 open (`waiting: 0, running: 2, terminal: 3`) for clean composition with companion thread `439ce28d7757`'s pre-running state.
- S3.1: Explicitly added `command_expiry_minutes` to `settings.describe(hub)` (`GET /settings`) and `blockSlice('thread-view')` (`viewer/pages/settings.js`), and clarified in the Settings description that changes apply to cards already waiting.
- S3.2: Fixed retract-time expiry deadlock by mutating `target.state = 'expired'` inside `updateThread` and enqueuing `[card <id>] expired` outside `updateThread` before throwing 422; re-read `settings.load` and archived/frozen guards inside `hub.withThread` in `expireCommands`; dropped the extra `commandExpiryTimer` / option and fixed `Hub.start()` to `Hub.init()`.
- S4: Specified preserving `.sudo-output` scroll position (auto-scroll if at bottom, else keep `scrollTop`) and Stop button focus across live-output redraws.
- S5 & Validation Commands: Named question-form heading in `docs/guide/settings.md`, made `docs/guide/README.md` update unconditional, required checking shifted `Source:` citations across `docs/guide/`, fixed Playwright command to `npm --prefix viewer run test:browser -- ...`, added `machine/test/name-guard.test.js`, and added protocol/guide validation check.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | S5 and Validation Command 4 only checked `Source:` shifts from `cards-lead.md` and `settings.js`, missing other edited files cited across `docs/guide/` | upheld | Updated S5 and Validation Command 4 to require checking and updating `Source:` citations across all of `docs/guide/` for every file edited by this change |
| intent | minor | Retract-time expiry check in `acceptCard` adds lock/enqueue complexity that IDEA.md does not ask for; letting retract mark `declined` is simpler | upheld | Removed retract-time expiry check from S3.2 (and Validation Command 2); retract keeps existing `declined` behavior |
| mechanics | major | S1 keeps Stop decision only in memory; a machine-service restart during kill grace records `failed` instead of `cancelled` | upheld | Updated S1.2 to persist `entries[id].cancelling = true` in `command-requests.json`, include it in `resultOf`, and finish as `cancelled` on `recover()` when `entry.cancelling` is true, with a unit test |
| mechanics | major | S2.3 rejects Run/Decline/Talk unless `waiting`, which would break companion thread `439ce28d7757`'s `starting` recovery actions if merged after it | upheld | Scoped S2.3 expiry strictly to `card.state === 'waiting'` and noted preserving companion `starting` recovery actions on merge |
| mechanics | major | `expireCommands` reads `freshExpiry` once per thread before awaiting `applyCommandState` / lead delivery, so saving `Never` mid-delivery could still expire remaining cards in that thread | upheld | Updated S3.2 to re-read `settings.load(this)` before expiring each matching card inside the thread lock (breaking if `0`) |
| mechanics | minor | Rare path: hub restart between retract-time expiry save and separate enqueue could skip lead notification | declined | Moot: retract-time expiry check was removed per Round 2 intent finding #2; retract keeps existing `declined` path |
| mechanics | minor | S3.1 named `state.command_expiry_minutes` instead of `data.command_expiry_minutes` in `renderThreadView` | upheld | Fixed S3.1 to read `data.command_expiry_minutes` |
| mechanics | minor | S5 cross-guide citation check only named `cards-lead.md` and `settings.js`, missing other edited source files cited in `docs/guide/` | upheld | Resolved by the same S5 and Validation Command 4 update requiring `Source:` citation checks across all of `docs/guide/` for every edited file |

### Round 3 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- S1.2 & Validation Command 1: Persisted `entries[id].cancelling = true` in `command-requests.json` (and `resultOf` while running) so `recover()` after a machine-service restart during cancel grace finishes with `cancelled` instead of `failed`, plus a unit test.
- S2.3: Scoped press-time expiry strictly to `card.state === 'waiting'` and specified preserving companion thread `439ce28d7757`'s `starting` recovery actions when merged.
- S3.1: Fixed `renderThreadView` binding name from `state.command_expiry_minutes` to `data.command_expiry_minutes`.
- S3.2 & Validation Command 2: Removed the retract-time expiry check in `acceptCard` (retract keeps existing `declined` behavior); updated `expireCommands` to re-read `settings.load(this)` before expiring each matching card inside the thread lock.
- S5 & Validation Command 4: Required checking and updating `Source:` line citations across all of `docs/guide/` for every source file modified by this change.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings | — | — |
| mechanics | blocking | S1.2 persists `cancelling: true` even when timeout already won, so a restart during timeout grace turns a timeout into `cancelled` | downgraded | True severity `minor`: the 3-way collision (10m timeout + Stop in 10s grace + machine restart in that same 10s) is a rare path per `realism.md`; Stop was split into its own follow-up thread (Decision 7) |
| mechanics | major | S1.2 `recover(id, entry)` uses the startup entry snapshot while awaiting cleanup, so a Stop pressed during restart recovery is overwritten with `failed` | upheld | Stop was split into its own follow-up thread ("Stop a running command from the card", Decision 7) and removed from this Spec |
| mechanics | major | S2.1 status allowlist drops companion branch `439ce28d7757`'s `allowDeclined` option | declined | Not a defect on this branch: `allowDeclined` does not exist in `viewer/app/cards.js:472-479` on `main` or `wc/4a43351700e5` (only in unmerged parallel plan `wc/439ce28d7757`), and Decision 2 kept the plans separate; git merge preserves it if `439ce28d7757` lands first |
| mechanics | minor | S5 updates `/settings` in `viewer/app/API.md` but leaves line 23 saying every withdrawn card press returns 422 and omits the `stop` action | upheld | Updated S5 to document the `command` card exception on `viewer/app/API.md:23` (Stop action removed per Decision 7) |

### Round 4 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Decision 7 (`idea-change`): Split the Stop button for running commands into its own follow-up stub ("Stop a running command from the card") and updated `IDEA.md` and `PLAN.md` to remove Stop/`cancel`/`cancelled`/`cancelling` from S1, S2, S4, S5, and Validation Commands.
- S5 & Validation Command 4: Added `viewer/app/API.md:23` update documenting that `command` cards run archived (`409`), assistant (`403`), and state (`409`) checks before the generic retracted `422` check.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | S5 left the generic retract rule in `protocol/app/cards-lead.md:430` saying every later press returns `this card was withdrawn` | upheld | Updated S5 to document the `command` card exception in `cards-lead.md`'s retract section |
| intent | minor | S5 wording for `API.md:23` implied a `command` card could still hit `422` even though S2.2 bypassed `retracted_at` | upheld | Reconciled S2.2 and S5: kept `422` as a safety guard after the state gate and documented in `API.md:23` that normally retracted command cards return `409`/`403` |
| intent | minor | `MAP.md` still has an earlier `Stop:` bullet that could confuse a worker | upheld | Noted in `PLAN.md` Spec Overview Non-goals to ignore `MAP.md`'s earlier `Stop:` bullet (per Decision 7) |
| mechanics | minor | S2.2 bypassed `retracted_at` completely, so a fixture with `retracted_at` on a `waiting` card could reach the machine; keep 422 fallback after state gate and test with a real retract | upheld | Kept `if (card.retracted_at) throw 422` after the state gate in S2.2 and updated Validation Command 2 to test both a real retract (409/403) and the `retracted_at` guard |
| mechanics | minor | S3.1 `<select>` changes displayed value before save completes, so copying segmented-control handling leaves stale selection on rejected save | upheld | Updated S3.1 to disable during save and restore `select.value = String(data.command_expiry_minutes)` on failure, matching `settings.js:983,3351` |
| mechanics | minor | Validation Command 2 only tested direct `expireCommands()` calls and could miss missing `Hub.init()` or `waitTimer` wiring | upheld | Added `Hub.init()` startup sweep and `waitTimer` periodic sweep verification to Validation Command 2 |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | S1: Machine runner live output while running | `machine/lib/commands.js`, `machine/test/commands.test.js` | standard / gpt-6.1-terra | wc-4a43351700e5-worker | `node --test machine/test/commands.test.js machine/test/name-guard.test.js` | done |
| T2 | S2 + S3 backend: Hub command state machine, live output, expiry, settings API, withdrawn press ordering, chat bubble stripping | `connectors/hub-common.js`, `viewer/app/{cards,threads,settings,routes,hub}.js`, `viewer/test/app-command-card.test.js`, `viewer/test/app-settings.test.js` | standard / gpt-6.1-terra | wc-4a43351700e5-worker-2 | `node --test viewer/test/app-command-card.test.js viewer/test/app-settings.test.js` | done |
| T3 | S4: Thread UI live output, scroll preservation, and Expired state | `viewer/pages/thread.js`, `viewer/test/app-command-card.spec.js` | standard / gpt-6.1-terra | wc-4a43351700e5-worker-3 | `npm --prefix viewer run test:browser -- app-command-card.spec.js` | done |
| T4 | S3.1 UI: Settings → Threads Command card expiry control & live refresh | `viewer/pages/settings.js`, `viewer/test/app-settings.spec.js` | standard / gpt-6.1-terra | wc-4a43351700e5-worker-5 | `npm --prefix viewer run test:browser -- app-settings.spec.js` | done |
| T5 | S5: Protocol, API docs, User Guide updates, and script-driven `Source:` citation remap across `docs/guide/` | `protocol/app/{cards-lead,lead,cards}.md`, `viewer/app/API.md`, `docs/guide/*.md` | standard / gpt-6.1-terra | wc-4a43351700e5-worker-6 | Protocol & guide review + `Source:` line check | done |

## Log
- 2026-12-01 — Dispatched T1 (wc-4a43351700e5-worker) and T2 (wc-4a43351700e5-worker-2).
- 2026-12-01 — T1 accepted (band: scout): merged wc-4a43351700e5-w1 (079082413); 27/27 tests passed; no unrequested choices.
- 2026-12-01 — T2 accepted (band: scout): merged wc-4a43351700e5-w2 (0fbd45499); 62/62 tests passed; no unrequested choices.
- 2026-12-01 — Dispatched T3 (wc-4a43351700e5-worker-3) and T4 (wc-4a43351700e5-worker-4).
- 2026-12-01 — Choice: T3, viewer/test/app-command-card.spec.js: Used direct fixture card updates to simulate successive poll responses and seeded stale output on the expired card to verify it is suppressed.
- 2026-12-01 — Choice: T3, viewer/pages/thread.js: Kept the saved scroll position keyed by the existing reconciliation key, and restored it only when a replacement output element exists.
- 2026-12-01 — T3 accepted (band: scout): merged wc-4a43351700e5-w3 (acc722c50); 28/28 Chromium + Firefox tests passed; posted running-card screenshot.
- 2026-12-01 — T4 attempt 1 (wc-4a43351700e5-worker-4) stopped under fails-twice guardrail on live-refresh test setup (`page.request.put`); sharpened brief to point at existing `prefs()`/`refreshed()` helpers and dispatched T4 attempt 2 (wc-4a43351700e5-worker-5).
- 2026-12-01 — Choice: T4, viewer/pages/settings.js: Placed the Command card expiry row beside Tool steps and used existing inline error (`inlineErr`) and saved-note (`setNote`) feedback.
- 2026-12-01 — Choice: T4, viewer/test/app-settings.spec.js: Used serial shared fixture state at 375x812 viewport for the save/failure tests with a held intercepted request to verify disabled state, and extended the existing live refresh test block.
- 2026-12-01 — T4 accepted (band: scout): merged wc-4a43351700e5-w5 (d5344397e); 240 passed, 2 skipped in Chromium + Firefox; posted phone Settings screenshot.
- 2026-12-01 — Dispatched T5 (wc-4a43351700e5-worker-6).
- 2026-12-01 — Choice: T5, docs/guide/*.md: Replaced or removed shifted references that already pointed to unrelated lines, using direct supporting lines where available.
- 2026-12-01 — T5 accepted (band: scout): merged wc-4a43351700e5-w6 (30bc87e84); 56/56 protocol-rules tests passed; 307/307 guide Source: citations verified.
- 2026-12-01 — All implementation tasks complete; wrote COMPLETION.md and transitioned PLAN.md to status: verifying.
