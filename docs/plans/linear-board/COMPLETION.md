---
slug: linear-board
date: 2026-12-31
implemented-by: gpt-6.1-terra workers (standard, some at high or xhigh effort), plus small fixes by the sub-lead (claude)
verified-by:
  - round: 1
    lane: gemini-4-neon (fail, three gaps)
    checks: gpt-6.1-terra workers and sub-lead fixes
  - round: 2
    lane: gemini-4-neon (pass)
    checks: gpt-6.1-terra workers and sub-lead fixes
---

# Completion Report — Connect project board items to Linear issues

Every claim below names code or a test. "Read in code" means no test asserts it.

## Spec coverage

The plan has no Prior Work, so every row is from this run. Line numbers are for the commit after Remediation 1.

Key to paths, all under `viewer/`: `lb/` = `app/linear-board/`; `lin/` = `app/linear/`; `bl` = `pages/board-linear.js`;
`pb` = `pages/project-board.js`; `plb` = `pages/project-linear-board.js`; `nl` = `pages/new-linear.js`;
`new` = `pages/new.js`; `stub` = `pages/thread/stub.js`; `lead` = `app/project-lead-actions.js`.

Key to tests, all under `viewer/test/`: T = `linear-board.test.js`, C = `linear-board-changes.test.js`,
S = `linear-board-sync.test.js`, O = `linear-board-take-on.test.js`, N = `linear-board-create.test.js`,
M = `linear-board-match.test.js`, G = `linear-guarded-writes.test.js`, P = `linear-privacy.test.js`,
LC = `linear-client.test.js`, PB = `project-board.test.js`, B = `app-board-linear.spec.js`,
NT = `app-new-thread-linear.spec.js`, PL = `project-linear.spec.js`.

### §2 Owners and order of work

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Per-project state in `<stateDir>/linear/boards.json`, mode 0600 | this run | lb/store.js:18,41,51 | T 'board store serializes changes and keeps private state in memory'; P 'linked Linear issues stay out of project-lead private fields, handoffs, reports and logs' |
| `getBoard` reads saved data only, never waits for Linear | this run | app/boards.js:70; lb/index.js:67-105 | read in code; board data in T and `project-board.test.js` |
| Only a listed action sends; `boards.js` never reports placement changes; automatic categories, lead `board place`, category delete, thread create/open/save stay local | this run | app/boards.js:183 (no sender); lb/actions.js:81-84 | C 'project-lead automatic grouping of a linked idea stays on the board'; C 'issue card category moves preserve unrelated labels and category edits send nothing' (lead placement, thread creation and restart read in code) |
| Store changes run one at a time through the file queue | this run | lb/store.js:32 | T 'board store serializes changes and keeps private state in memory' |
| Inside a store step: no Linear read, no thread lock, no `writes.add` | this run | `handOver` (the only `writes.add`) is called after the step: lb/actions.js:148,176,196,238,331,417; lb/changes.js:220,320 | read in code only |
| Threads read with `threadSnapshot` | this run | lb/actions.js:20,342 | read in code only |
| Slow reads first; store step rechecks what they relied on | this run | lb/actions.js:23,58,115-116,165,192,218-222; lb/sync.js:153,183 | N 'create refuses settings changed between checking and saving'; S 'events fence a person or revision changed during their Linear read'; S 'a settings change fences a slow full read' |
| Store keyed by the Linear project key; `boards.js` gets machine and project | this run | lb/index.js:29-31,195-196 | S 'registered local machine name shares one store entry and receives watcher updates'; C 'a settled write reaches the board under the registered local machine name' |
| Entry records workspace and person; on change, issues/changes/problems discarded before anything shown or sent | this run | lb/index.js:77; lb/sync.js:118-123 | S 'a different person sees no saved issues before a fresh read'; C 'signing into the same workspace as another person drops old changes and notes'; C 'another person in the workspace clears saved problems and pending work' |
| ...full read starts, settings and links stay | this run | lb/sync.js:124,131 | S 'a different person sees no saved issues before a fresh read' |
| Each hand-over names workspace and person; queue refuses a mismatch | this run | lb/changes.js:131-132; lin/writes.js:156 | C 'an account switch while hand-over waits for the queue cannot send as the new person' |

### §3 Shared service additions

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Issue records gain `creator_id` | this run | lin/reads.js:5,90 | LC 'board issue filters compose and expose creator, states, labels and archived records' |
| Filters `creator_id`, `mine`, `open`, `text` | this run | lin/reads.js:46-53 | LC (same test) |
| `workflowStates` position; `labels` is_group | this run | lin/reads.js:20,128-130 | LC (same test) |
| `projectTeams(id)`, paged, exposed by `forProject` | this run | lin/reads.js:147-153; lin/index.js:92 | LC 'project teams page after fifty'; LC 'project handles do not expose workspace change reads' |
| `issues` accepts `archived: true` only with ids | this run | lin/reads.js:93-95 | LC 'board issue filters compose and expose creator, states, labels and archived records'; S 'full read distinguishes archived linked issues from deleted ones and clears deletion' |
| `add` accepts `expect` on updateIssue, saved with the entry | this run | lin/writes.js:24-31,167 | G 'guard reads waiting entries after restart'; G 'label removals contribute to the intended set and guard inputs are validated' |
| `owner` compared inside `admit`; mismatch is `workspace-changed`, saves nothing | this run | lin/writes.js:155-156 | G 'owner admission and user authored issue text'; G 'owner is checked after waiting for admission queue' |
| Guarded entry reads before every send, incl. uncertain send and restart | this run | lin/writes.js:274-276 | G 'guard runs again after restart from waiting and sending'; G 'guarded writes reconcile lost replies and ignore unrelated edits' |
| All requested values present: success without send; labels exact set | this run | lin/writes.js:68-76 | G 'guarded updates send only when expected values hold and report conflicts with records'; G 'label removals contribute to the intended set and guard inputs are validated' |
| Else failed `expect`: `conflict` with the record read | this run | lin/writes.js:77,317 | G 'guarded updates send only when expected values hold and report conflicts with records'; G 'conflict record survives restart before delivery' |
| `updated_at` not compared | this run | lin/writes.js:68-77 | G 'guarded writes reconcile lost replies and ignore unrelated edits' |
| Sign-in renewal: back to waiting and read again | this run | lin/client.js:159; lin/writes.js:301,329 | G 'renewing sign-in during a guarded send reads again before retrying' |
| Entries without `expect` unchanged | this run | lin/writes.js:277-278 | existing linear-writes.test.js |
| `by_user` on createIssue sends description without agent line | this run | lin/writes.js:23,165 | G 'owner admission and user authored issue text' |

### §4 Project settings

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Section below the workspace, when connected | this run | pages/project-linear.js:7; plb:126 | PL 'board starts off and saves a followed team' |
| Switch off by default; turning on needs a choice | this run | plb:133; lb/index.js:261 | T 'settings require a choice and validate revision and per-team lane mappings'; PL 'board starts off and saves a followed team' |
| Choose one team or project, all pages, searchable | this run | lb/index.js:222-231; plb:101-108 | T 'choices read every page of teams and projects'; PL 'board picker searches all pages and keeps text and focus on refresh' |
| Lane matching per team; every team of a project | this run | lb/index.js:266-273; plb:141-162 | T 'settings require a choice and validate revision and per-team lane mappings'; PL 'board project shows each team and saves a lane' |
| One chosen state per lane or "Not matched" | this run | plb:147-153 | PL 'board project shows each team and saves a lane' |
| Defaults: first started/unstarted/backlog by position; Someday unmatched | this run | lb/match.js:7-11 | M '1 defaults choose the lowest position and leave missing types unmatched' |
| A state for one lane only | this run | lb/index.js:271; plb:150 | T 'settings require a choice and validate revision and per-team lane mappings'; PL 'board states already matched to another lane are unavailable' |
| Linked issue in a team without settings uses defaults | this run | lb/index.js:99; lb/sync.js:16; lb/actions.js:37,119 | S 'linked issue moving to another team uses that team state' |
| On/change/lane change send nothing | this run | lb/index.js:257-286 | T 'settings require a choice and validate revision and per-team lane mappings' |
| Issue cards placed afresh | this run | lb/index.js:279 | S 'a settings change fences a slow full read' (part of the rule) |
| Items keep lane and category; state and labels recorded as applied | this run | lb/index.js:279; lb/sync.js:59,155,200-201 | S 'the first full read after settings applies changed state and labels as baseline'; S 'settings baseline applies watcher and single reads without moving until the first full read' |
| Off hides cards, owners, notes | this run | lb/index.js:72 | S 'turning the board off hides issues and returning on refreshes them'; B 'local groups and the off switch change the board presentation' |
| Off stops watching | this run | lb/sync.js:109-111 | S 'tick unwatches on off and refreshes after an hour' |
| Off keeps links and choices | this run | lb/index.js:263-264 | PL 'board off and on retains choice and lane' |
| Changes already handed to the queue still finish | this run | lb/changes.js:162-221 (settle has no `on` check) | C 'switching the board off lets a queued change finish and hands over nothing new' |
| Every settings change gives a new revision | this run | lb/index.js:277-279 | T 'settings require a choice and validate revision and per-team lane mappings'; PL 'board reports a stale settings revision and reloads the choice' |
| Read from older revision discarded | this run | lb/sync.js:183 | S 'a settings change fences a slow full read' |
| Switch belongs to its workspace; other/none workspace or disconnected = off | this run | lb/index.js:33-37 | S 'disconnect and workspace change make the saved switch behave as off' |
| Works again after a fresh read on return | this run | lb/index.js:73,77; lb/sync.js:114,202 | S 'another workspace hides the board until the original workspace is freshly read' |
| Removing ordinary project keeps entry; board off | this run | lb/index.js:36 | S 'disconnect and workspace change make the saved switch behave as off' |
| ...no new change handed over | this run | lb/changes.js:127 | C 'switching the board off lets a queued change finish and hands over nothing new' |
| Deleting multi-repo project drops entry, by Linear key | this run | app/routes.js:295; lb/index.js:175-180 | S 'deleting a multi-repo project removes its Linear board entry'; S 'multi-repo deletion forgets board data even after its machine is removed' |

### §5 What the board shows

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| `linear {on,state,waiting,followed_name}`; `{on:false}` when off | this run | lb/index.js:72,104 | PB 'board reads defaults, exact schema, ordering and status without writes'; T 'board reports Linear trouble and ended states and marks the current owner' |
| `issue` object shape; `label_ids` only category matches | this run | lb/index.js:57-64 | S 'full read shows only my open followed issues as board cards' (keys) |
| Issue cards: `linear:` id, `is_issue`, issue title, stage "Linear issue" | this run | lb/index.js:92,101 | S 'full read shows only my open followed issues as board cards' |
| `missing_label_in` per category | this run | lb/index.js:78-81; lb/match.js:129-135 | T 'missing category labels name the teams with no matching label'; M '11 missing labels report none, some and all teams' |
| All missing "On this board only"; some names teams | this run | pb:305-306 | B 'topic view names teams missing a category label'; B 'local groups and the off switch change the board presentation' |
| One card per issue; non-archived linked item replaces card | this run | lb/index.js:92,96 | T 'link and unlink preserve running placement and recreate the issue card' |
| Linking drops an archived item's link | this run | lb/actions.js:25-30 | T 'link rejects duplicates and out-of-scope issues and frees an archived link' |
| Reappearing issue card placed afresh | this run | lb/actions.js:33,61; lb/sync.js:55-58 | T 'link and unlink preserve running placement and recreate the issue card' |
| Card leaves when issue leaves followed set | this run | lb/sync.js:52 | S 'watcher moves an issue card when its Linear state changes and removes it when finished' |
| ...not while a waiting change | this run | lb/sync.js:51 | C 'an unfollowed issue card stays while its move is waiting and leaves on success' |
| ...not while an undismissed problem | this run | lb/sync.js:51 | C 'an issue card leaving the followed set stays for a problem until dismissed' |
| Linked items never leave because of Linear | this run | lb/index.js:82-89; lb/sync.js:195 | S 'full read distinguishes archived linked issues from deleted ones and clears deletion' |
| Owner shown as me, name, or nobody | this run | bl:69,80-83 | B 'issue cards show owners and support number and owner search' |
| Issue cards never in Threads list, counts, agent lists | this run | lb/index.js:92 (board-only, not stored as threads) | S 'full read shows only my open followed issues as board cards' (thread list only; counts read in code) |
| Search matches issue number and owner name | this run | pb:277 | B 'issue cards show owners and support number and owner search' |
| Number opens Linear in a new tab | this run | bl:74-77 | B 'issue cards show owners and support number and owner search' |
| Items without issue unchanged; Link and Create in menu when On | this run | pb:218; bl:168-179; lb/index.js:88 | B 'link and unlink preserve dialog focus and refresh the board'; B 'local groups and the off switch change the board presentation' |

### §6 Lanes and states

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Chosen state wins, else type; triage/unknown to Backlog | this run | lb/match.js:14-21 | M '2 chosen states override their type'; M '3 state types and unknown states map to lanes' |
| From Linear: move only if state differs from applied and lane differs | this run | lb/sync.js:59-60 | S 'local placement stays until the Linear state changes' |
| State from own change/creation recorded as applied, never moves | this run | lb/changes.js:192,202; lb/sync.js:60,66 | C 'a settled reassignment still shows the lane a teammate chose meanwhile' (part of the rule); N 'a move made while an issue is created without a state is not a conflict' |
| A move (board or lead `board-move`) saves placement and one change with the team's lane state | this run | lb/actions.js:123-146; lead:494 | C 'linked lane moves send once and leave local-only moves in place'; C 'project lead moves linked items using saved values and cannot move issue cards' |
| Nothing sent when heading state already in that lane | this run | lb/match.js:97-100; lb/actions.js:124-125 | M '4 moving In Review to Active sends nothing' |
| Nothing sent for unmatched lane, finished or deleted | this run | lb/match.js:97-99 | M '5 unmatched lanes and finished or deleted issues send nothing'; C 'linked lane moves send once and leave local-only moves in place' |
| Card stays put until state next changes | this run | lb/sync.js:60 | S 'local placement stays until the Linear state changes' |
| Finished: card leaves | this run | lb/sync.js:52 | S 'watcher moves an issue card when its Linear state changes and removes it when finished' |
| Linked item keeps lane with Done/Cancelled note | this run | lb/sync.js:59; bl:66-68,100-102 | S 'a finished Linear issue does not move its linked item'; B 'finished and deleted linked issues keep their notes' |
| Its moves stay local | this run | lb/match.js:99,104 | C 'finished linked issues keep category moves local and reject an empty placement' |
| Reopened: note goes | this run | lb/match.js:29-34 | T 'linked items follow changed states and matching labels but ignore unrelated labels' (part of the rule) |
| Archive/merge/finish sends nothing | this run | no sender in thread lifecycle | O 'archiving a linked thread sends nothing'; merge and finish read in code |

### §7 Categories and labels

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Same name ignoring case and spaces | this run | lb/match.js:4,48-51 | M '7 usable labels honor team priority, groups, case and spaces' |
| Team label beats workspace label | this run | lb/match.js:54-58 | M '7 usable labels honor team priority, groups, case and spaces' |
| Label groups never match | this run | lb/match.js:49 | M '7 usable labels honor team priority, groups, case and spaces' |
| Category move removes matching labels, adds new one, others untouched | this run | lb/match.js:103-116; lb/changes.js:114-115 | M '8 category moves touch only matching labels and skip the existing result'; C 'issue card category moves preserve unrelated labels and category edits send nothing' |
| Nothing sent if already result, finished or deleted | this run | lb/match.js:104,110 | M '8 category moves touch only matching labels and skip the existing result'; C 'finished linked issues keep category moves local and reject an empty placement' |
| From Linear only when own matching labels changed | this run | lb/match.js:81; lb/sync.js:64 | T 'linked items follow changed states and matching labels but ignore unrelated labels' |
| Keep if still present, else first in board order | this run | lb/match.js:83-85 | M '9 changed labels preserve matching and local categories or choose board order' |
| Just-lost label and none left: Ungrouped; else keep | this run | lb/match.js:86-87 | M '9 changed labels preserve matching and local categories or choose board order' |
| Category create/rename/delete and label add/rename move nothing, send nothing | this run | lb/sync.js:61 | S 'category and label definition changes do not move cards'; C 'issue card category moves preserve unrelated labels and category edits send nothing' |
| New matching set recorded as applied | this run | lb/sync.js:66 | S 'category and label definition changes do not move cards' |

### §8 Linking, creating, unlinking

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Search followed team/project by title or number | this run | lb/index.js:117; lin/reads.js:49-53 | T 'search, one issue and people only expose issues on the board' |
| Open first | this run | lb/index.js:121-135 | T 'search bounds pages, orders open matches and reports whether more exist' |
| Chosen issue read again, must be in scope | this run | lb/actions.js:14-15 | T 'link rejects duplicates and out-of-scope issues and frees an archived link' |
| Linking sends nothing | this run | lb/actions.js:9-46 | T 'link and unlink preserve running placement and recreate the issue card' |
| Saved idea takes lane and matching category | this run | lb/actions.js:35-43 | T 'saved ideas take Linear placement while special conversations cannot be linked' |
| Started item keeps lane and category | this run | lb/actions.js:34 | T 'link and unlink preserve running placement and recreate the issue card' |
| Item keeps its title | this run | lb/actions.js:32 (title untouched) | read in code only |
| "Already linked to <title>." | this run | lb/actions.js:28; bl:230 | T 'link rejects duplicates and out-of-scope issues and frees an archived link'; B 'link and unlink preserve dialog focus and refresh the board' |
| One issue per item | this run | lb/actions.js:24,219 | T 'link rejects duplicates and out-of-scope issues and frees an archived link' |
| Create form: title from item, editable description (idea text) | this run | bl:292-298,316,335; pb:172-174 | B 'creating from a saved idea pre-fills its text'; B 'creation waits for confirmation and preserves a refused form' |
| Description empty for a thread | this run | bl:297,316 | read in code only |
| Team choice with several teams | this run | bl:323-333; lb/actions.js:213-214 | N 'create requires a team for a followed project with multiple teams'; B 'creation chooses a team and shows its pending state' |
| Nothing sent before Create issue pressed | this run | bl:305-308 | B 'creation waits for confirmation and preserves a refused form' |
| Sent with by_user, project, lane state, category label | this run | lb/actions.js:227-236 | N 'create saves a pending link and sends user text, placement, and the correct assignee'; N 'create requires a team for a followed project with multiple teams'; G 'owner admission and user authored issue text' |
| Assignee me for started item, nobody for idea | this run | lb/actions.js:228 | N 'create saves a pending link and sends user text, placement, and the correct assignee' |
| Link and creation saved together | this run | lb/actions.js:233-236 | N 'create saves a pending link and sends user text, placement, and the correct assignee' |
| "Creating issue…" until settled | this run | lb/index.js:58-61; bl:78 | N 'a watcher observing an unsettled creation keeps its identifier hidden'; B 'creation chooses a team and shows its pending state' |
| Refused: link dropped, item says so | this run | lb/changes.js:181-188; bl:342 | N 'refused create keeps its text for retry and can be dismissed' |
| Try again reopens form with same text | this run | bl:293,297,331,343 | B 'creation waits for confirmation and preserves a refused form' |
| Unlink removes only the link | this run | lb/actions.js:59 | T 'link and unlink preserve running placement and recreate the issue card' |
| After one confirmation | this run | bl:191-204 | B 'link and unlink preserve dialog focus and refresh the board' |
| Unlink changes nothing in Linear | this run | lb/actions.js:48-65 | T 'link and unlink preserve running placement and recreate the issue card' |
| Changes not yet handed to the write queue dropped | this run | lb/actions.js:60 (waiting only) | C 'unlinking drops the waiting change and lets the one already queued finish' |
| Not on assistant or project-lead conversations | this run | app/boards.js:60; lb/actions.js:16-18 | T 'saved ideas take Linear placement while special conversations cannot be linked' (link only) |

### §9 Taking on

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| One change: assign me + thread lane state (Active / Up next) | this run | lb/match.js:119-126; lb/changes.js:84-86 | O 'starting from an issue links the thread and sends one combined take-on'; O 'a coordinator opens a linked package member in Up next without moving active work back' |
| No state if already there, Active, or unmatched | this run | lb/match.js:124 | M '10 taking on assigns me and uses the thread lane without moving back'; O 'retrying a take-on in review assigns me without moving the state back' |
| Guarded by owner and state together | this run | lb/changes.js:87-88 | O 'a conflicted take-on leaves running work in place on this and the next event' |
| Saved when thread saved/idea opened, agent start irrelevant; failed start retry sends nothing more | this run | app/threads.js:329,546 | O 'retrying a failed first launch does not take on the issue again' |
| Before every user Start/Open (incl. after parent merged) read from Linear before any thread lock, save as event | this run | app/routes.js:1402; lb/routes.js:81; lb/actions.js:266,277,357,367 | NT 'C3: a ready idea with a merged parent checks its new owner'; O 'a newly added completed state is recognized before starting or opening' |
| New thread: moved/finished/deleted/linked: 409 issue-unavailable + reason | this run | lb/actions.js:249-253,281-285 | O 'starting refuses issues that moved, finished, disappeared or were linked'; O 'starting a permanently deleted issue removes its card and reports deletion' |
| Page gives reason, keeps text, offers Start without the issue | this run | nl:47-61,92 | NT 'an unavailable issue can be left behind without losing the message'; NT 'an unavailable issue can be left behind when saving, with later edits' |
| Idea with finished/deleted issue opens, nothing sent | this run | lb/actions.js:361,374 | O 'opening an idea with a finished issue sends nothing' (finished case; deleted read in code) |
| Owner neither me nor seen: 409 owner-changed, nothing created/opened | this run | lb/actions.js:290-293,375-379; lb/routes.js:82 | O 'a changed owner stops a start until the new seen values are accepted'; O 'opening a linked idea takes it on once and checks a changed owner' |
| Go back / Take it anyway with new seen | this run | nl:36-45; stub:321-322 | NT 'changed owner can be confirmed without losing text'; NT 'a changed owner on a saved idea must be confirmed before opening'; O 'taking anyway succeeds while the locally saved owner is still me' |
| Guard = owner and state just read | this run | lb/actions.js:295,380 | O 'take-on uses the state freshly read after an earlier unrelated state edit' |
| Category sent only if matching labels unchanged; else Linear's, or chosen if none | this run | lb/actions.js:323-326; lb/changes.js:89-97 | O 'a category chosen at start is combined with take-on and newer Linear labels win'; O 'a changed label set with no match keeps the category chosen at start'; NT 'C5: a changed Linear label determines the new thread category' |
| Unreachable: start proceeds for issue on board, guarded by browser values | this run | lb/actions.js:272-275,288,295 | O 'an offline start uses the browser guard and sends after Linear returns'; O 'an offline start guards with the browser values rather than the saved owner' |
| Stored as a "take on" wish with category | this run | lb/actions.js:243-247 | O 'restart hands over the same saved take-on request and key' |
| Request worked out when it becomes the one sent (first, after earlier settles, Try again) | this run | lb/changes.js:68-122 | O 'take-on behind a successful move out of Active sends work back to Active'; O 'retrying a take-on in review assigns me without moving the state back' |
| Result saved; restart hands over exactly that | this run | lb/changes.js:119-121,258 | O 'restart hands over the same saved take-on request and key' |
| Always asks for me | this run | lb/match.js:123 | O 'take-on uses the state freshly read after an earlier unrelated state edit' |
| Guard: last read owner/state, plus labels only with category | this run | lb/changes.js:87-88,116; lb/actions.js:295 | O 'take-on held before its guard ignores a teammate’s unrelated label' |
| Earlier success updates the fields it set; failure changes nothing | this run | lb/changes.js:197-201 | O 'take-on behind a successful move out of Active sends work back to Active'; O 'take-on behind a conflicting lane move keeps its own fresh guard' |
| Replaces a waiting change's owner and state | this run | lb/changes.js:39-44 | O 'giving the issue back while a take-on waits leaves it with the teammate' (part of the rule) |
| Later move/category merged and wins, incl. unmatched lane (no state) | this run | lb/changes.js:47-49,103-107 | O 'moving to an unmatched lane while take-on waits suppresses its state' |
| Carries no placement | this run | lb/actions.js:245 (place null) | O 'saving an issue for later keeps its lane and sends nothing' / O 'a coordinator opens a linked package member in Up next without moving active work back' |
| Start opens `/app/new?machine&project&linear_issue=` | this run | pb:187 | B 'issue cards show owners and support number and owner search'; B 'starting my issue or nobody’s opens the new thread without a warning' |
| Filled with title, blank line, description, category | this run | nl:80,82; new:82 | NT 'issue fills the message and preserves the ordinary draft'; NT 'the issue category is selected and a saved idea keeps a chosen category' |
| Machine and project fixed | this run | new:156,189,786 | NT 'adding another project never moves the issue off its own' |
| Normal draft not read, replaced or cleared | this run | new:604,642 | NT 'issue fills the message and preserves the ordinary draft'; NT 'saving an issue for later keeps the ordinary draft' |
| Teammate issue: board names them, Cancel/Continue | this run | pb:196-198; bl:242-251 | B 'teammate issue asks before going to the new thread' |
| Usual create call with `linear {issue_id, seen}` | this run | nl:87; new:693 | NT 'starting links the issue and assigns it to me' |
| Thread saved and placed, then link+issue+change in one step, then agent | this run | app/threads.js:329; lb/actions.js:298-332 | O 'starting from an issue links the thread and sends one combined take-on' |
| Another item linked meanwhile: starts without link | this run | lb/actions.js:309-311 | O 'a link made as a thread starts leaves the new thread unlinked' |
| Other category chosen: label change in same update | this run | lb/changes.js:89-97 | O 'a chosen category is sent with the start in one Linear update'; O 'take-on includes a chosen category when its seen labels still match' |
| Save for later: linked idea in issue's lane and shown category, sends nothing | this run | lb/actions.js:322,328 | O 'saving an issue for later keeps its lane and sends nothing'; NT 'saving for later keeps the issue where it is and sends no Linear change'; NT 'the issue category is selected and a saved idea keeps a chosen category' |
| Idea page shows number and owner | this run | stub:270-278 | NT 'a teammate owner is shown before opening an idea'; NT 'an open idea shows a new owner and a new issue number by itself' |
| `GET /threads/<id>` carries same `issue` | this run | lb/routes.js:74-78; lb/index.js:182-202 | T 'thread reads use saved links and tolerate deleted projects' |
| Teammate issue: "<name> has this..." dialog before Open / Start now anyway | this run | stub:303,309 | NT 'a teammate owner is shown before opening an idea'; NT 'starting an idea before its parent merges asks about a teammate' |
| Open carries `linear {seen}` | this run | stub:317 | NT 'an idea opens while its issue is being created' |
| `openStub` saves change after archived/opened/parent checks, before agent | this run | app/threads.js:538-546 | O 'opening a linked idea takes it on once and checks a changed owner' |
| Idea waiting on parent sends nothing | this run | app/threads.js:540-544 | O 'an idea waiting on its parent sends nothing until started anyway' |
| Agent open: no dialog, no extra read | this run | lb/actions.js:387-402 | O 'an agent opening an idea whose issue is finished sends nothing and does not read Linear' |
| Agent open: take on if nobody/me, guarded by saved values; not teammate/finished/deleted | this run | lb/actions.js:399,410-413 | O 'the project lead takes an unowned idea but leaves a teammate’s issue alone' ; O 'an agent opening an idea whose issue is finished sends nothing and does not read Linear' |
| Owner changes from me via Linear: "<name> has this now", Take it back/Dismiss | this run | lb/sync.js:31-46; bl:54,115-120 | O 'a teammate taking a started item produces a dismissible note and it can be taken back'; O 'a full read also records that a teammate took a started item'; B 'a teammate taking a linked issue can be taken back or dismissed' |
| Thread keeps running | this run | lb/sync.js:31-46 (no thread action) | B 'a teammate taking a linked issue can be taken back or dismissed' (that the thread keeps running read in code) |

### §10 Reassigning

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Picker: Nobody, me, team members, searchable | this run | bl:252-288; lb/index.js:165-173 | B 'reassignment picker searches, traps focus and sends the selected owner' |
| Linked items and issue cards of this board | this run | lb/actions.js:156,160 | C 'assigns linked and issue cards to a teammate, nobody and me'; B 'linked issue can be assigned to a teammate, nobody and me' |
| Guarded by owner seen when picker opened | this run | bl:253,275 | B 'owner conflict is dismissed from the card' |
| Not-created-by-me card leaves once settled; linked stays | this run | lb/sync.js:52 | C 'assigns linked and issue cards to a teammate, nobody and me' |
| Linear-side change shows in about a minute | this run | lin/changes.js:227 | existing linear-changes.test.js; S 'watcher moves an issue card when its Linear state changes and removes it when finished' |

### §11 Changes and trouble

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| At most one sending + one waiting per issue | this run | lb/changes.js:36-37,72 | C 'moving back while a first lane send is held sends the reversal' |
| Newer merges into waiting, latest wins | this run | lb/changes.js:38-62 | C 'reassigning to nobody and back while the first send waits ends with me' |
| Own `board:` key and expectation | this run | lb/changes.js:119-120; lb/actions.js:234 | O 'restart hands over the same saved take-on request and key' |
| Heading = sending value else saved | this run | lb/changes.js:23-33 | C 'moving back while a first lane send is held sends the reversal' |
| Asking for heading value removes waiting change | this run | lb/changes.js:51-53 | C 'moving back to where a held change is heading drops the waiting move' |
| Move away and back ends where left, even unreachable | this run | lb/changes.js:51-62 | C 'unreachable Linear and an ended sign-in retain moves until the same person returns' |
| Unmatched lane removes waiting lane change | this run | lb/actions.js:125; lb/changes.js:51 | same rule as the row above; the unmatched case itself read in code only |
| A send in flight finishes, does not move the card | this run | lb/changes.js:192,202 | O 'moving a thread while its take-on is being sent is not a conflict' (part of the rule) |
| Save "to place", write placement, clear mark, one queue turn | this run | lb/actions.js:135-146 | C 'restart resumes the saved send and marked latest placement in order' |
| Then handed to `writes.add` under its key | this run | lb/actions.js:148; lb/changes.js:131 | same |
| Start-up: only marked placements written, only sending handed over, same key, never twice; waiting held | this run | lb/changes.js:223-261; lb/sync.js:126 | C 'restart resumes the saved send and marked latest placement in order'; C 'an applied move with a lost reply settles without sending twice' |
| Expect = browser's seen values | this run | lb/actions.js:133; lb/changes.js:61 | C 'a stale seen state conflicts after a teammate edit'; B 'a teammate move during drag uses the values seen at pickup'; B 'a phone pick keeps the values seen when the card was picked' |
| Unsettled field keeps earlier expectation | this run | lb/changes.js:56,59 | C 'moving back while a first lane send is held sends the reversal' |
| Pre-settled browser value replaced by settled value | this run | lb/changes.js:58-60,199 | C 'a stale browser value from this board’s last success uses its settled value' |
| Lead moves use saved values | this run | lb/actions.js:133-134 | C 'project lead moves linked items using saved values and cannot move issue cards' |
| Unsettled field shows user's value, marked waiting | this run | lb/index.js:52-54,61; bl:124; lb/sync.js:8-14 | B 'a waiting move is marked on its card and counted in the offline banner' |
| Records still update saved issue and other fields | this run | lb/sync.js:60-66 | C 'a settled reassignment still shows the lane a teammate chose meanwhile' |
| One `onSettled('board:')` handler | this run | lb/index.js:26 | C 'settlement during a paused full read survives it and repeated delivery' |
| Unknown key ignored (repeat does nothing) | this run | lb/changes.js:165-166,178 | C 'settlement during a paused full read survives it and repeated delivery' |
| Older record does not replace newer | this run | lb/sync.js:23 | S 'older watcher records cannot replace newer records' |
| Success: waiting expects value just set, handed over | this run | lb/changes.js:200,218-220 | O 'take-on behind a successful move out of Active sends work back to Active'; N 'moves and reassignment while creation is pending are sent after it succeeds' |
| Conflict: record saved, value shown, Try again + Dismiss | this run | lb/changes.js:208-216; bl:111-122 | C 'lane conflict can be retried against the value now shown, and dismissed' |
| Note: "<name> has this now. Your change wasn't sent." | this run | bl:57 | B 'owner conflict is dismissed from the card' |
| Note: "Nobody has this now..." | this run | bl:57 | C 'owner conflicts show the current owner or nobody and can be retried' (name only; the wording read in code) |
| Note: "This moved in Linear..." | this run | bl:55 | B 'a teammate move during drag uses the values seen at pickup' |
| Note: "Its labels changed in Linear..." | this run | bl:56 | B 'category conflict reports changed labels and can be dismissed' |
| Card moves to Linear's lane/category | this run | lb/changes.js:216; lb/sync.js:60,62-64 | C 'a stale seen state conflicts after a teammate edit'; C 'an additional matching label causes a guarded category conflict' |
| Take-on conflict/refusal leaves thread; Linear recorded applied | this run | lb/changes.js:216 | O 'a conflicted take-on leaves running work in place on this and the next event' |
| One problem, field `take-on` | this run | lb/changes.js:209-214 | O 'a take-on stopped by a new state says the issue moved, not that someone has it' |
| Try again recomputes from values now shown; Dismiss clears | this run | lb/changes.js:293-304,317 | O 'retrying a take-on in review assigns me without moving the state back' (dismissing it read in code) |
| Note adds "This issue wasn't assigned to you." unless mine | this run | bl:58 | B 'a failed take-on explains whether the issue was assigned to me' |
| Refused: re-read, "Linear refused this change", Try again/Dismiss | this run | lb/changes.js:170-173,212; bl:48 | C 'a refused move preserves a different waiting category and records only its own problem'; B 'a refused change can be retried and dismissed' |
| Refused: card moves as for conflict | this run | lb/changes.js:216 | read in code only |
| Waiting behind failure keeps expectation and is sent | this run | lb/changes.js:59,218 | C 'a refused move preserves a different waiting category and records only its own problem'; O 'take-on behind a conflicting lane move keeps its own fresh guard' |
| Same fields: only its own outcome reported | this run | lb/changes.js:210 | C 'a newer lane waiting behind a refusal is the only reported outcome for that field' |
| Try again: same value, expecting value shown | this run | lb/changes.js:306-307 | C 'lane conflict can be retried against the value now shown, and dismissed'; C 'a category conflict can be retried using the matching labels now shown' |
| Deleted: linked item marked with Unlink issue | this run | lb/match.js:30; bl:67,103-108; lb/changes.js:174,204; lb/sync.js:195 | B 'finished and deleted linked issues keep their notes'; S 'full read distinguishes archived linked issues from deleted ones and clears deletion' |
| Deleted: item keeps lane, category, work | this run | lb/sync.js:59 | C 'a deleted linked issue drops its waiting changes and remains marked deleted' |
| Deleted: unsent changes dropped | this run | lb/sync.js:47-50,195 | C 'a deleted linked issue drops its waiting changes and remains marked deleted' |
| Found again: mark goes | this run | lb/sync.js:66 | S 'full read distinguishes archived linked issues from deleted ones and clears deletion' |
| Deleted: issue card leaves | this run | lb/sync.js:52,197 | C 'a full read removes a permanently deleted issue card even while its move waits' |
| Unreachable: issues stay, banner counts waiting, board works | this run | lb/index.js:103-104; bl:157 | B 'a waiting move is marked on its card and counted in the offline banner'; B 'connection banners explain offline and ended sign-in' |
| Link search needs Linear and says so | this run | bl:233,239 | B 'offline issue search explains the problem in words' |
| Create's team list needs Linear and says so | this run (R1) | bl:323-324 | B 'connection banners explain offline and ended sign-in'; with one team there is no list, B 'one team can create while Linear is unreachable' |
| Message above the lanes for a refused or unsent change (section 19 mockups) | this run (R1) | bl:130-147 | B 'refused reassignment names the owner and counts another problem'; B 'owner conflict is dismissed from the card' |
| Sign-in ended: banner links to settings | this run | bl:152-156 | B 'connection banners explain offline and ended sign-in' |
| Changes wait, sent after same person reconnects | this run | lb/changes.js:140,232 | C 'unreachable Linear and an ended sign-in retain moves until the same person returns' |
| `workspace-changed`: change dropped without note | this run | lb/changes.js:134-139,185 | C 'an account switch while hand-over waits for the queue cannot send as the new person' |

### §12 Reading and refreshing

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Full read: my open followed issues | this run | lb/sync.js:166,174 | S 'full read shows only my open followed issues as board cards' |
| Every linked issue by id, archived included | this run | lb/sync.js:169,175 | S 'full read distinguishes archived linked issues from deleted ones and clears deletion' |
| ...in groups of 50 | this run | lb/sync.js:175 | S 'more than fifty linked issues are all read again' |
| States and labels for followed and linked teams; people | this run | lb/sync.js:171-179 | S 'a full read follows teams added to a Linear project'; S 'linked issue moving to another team uses that team state' |
| Runs on turn-on and settings change | this run | lb/index.js:281-284 | S 'settings save schedules one read and a request during a read schedules another' |
| Runs on watcher `reset` | this run | lb/sync.js:140 | S 'a watcher reset starts a full read and comments change nothing' |
| Runs hourly | this run | lb/index.js:24; lb/sync.js:131 | S 'tick unwatches on off and refreshes after an hour' |
| Runs when settings section opens | this run | lb/index.js:248; lb/routes.js:22-25 | S 'settings reads Linear only when read=1 is requested'; PL 'board reads once on opening and not on later checks' |
| Replaces only what it read | this run | lb/sync.js:184-203 | S 'custom lanes survive full reads and enabling, and missing states become unmatched' |
| Failed page: nothing replaced, retried | this run | lb/sync.js:94-96 | S 'a failed full-read page keeps the old snapshot and is retried' |
| Revision/workspace/person change: discarded | this run | lb/sync.js:183 | S 'a settings change fences a slow full read' |
| Touched ids left alone during a read; removed card does not return | this run | lb/sync.js:163-164,194,200 | S 'slow full read does not undo a watcher update or a new link'; C 'settlement during a paused full read survives it and repeated delivery' |
| Missing card leaves; linked not found marked deleted | this run | lb/sync.js:192-199 | S 'full read distinguishes archived linked issues from deleted ones and clears deletion' |
| One watcher per On project named `board` | this run | lb/sync.js:127-129 | S 'watcher moves an issue card when its Linear state changes and removes it when finished' |
| Linked or followed event saved and applied; else card leaves | this run | lb/sync.js:145,155; 52 | S 'watcher moves an issue card when its Linear state changes and removes it when finished'; S 'events outside the followed scope avoid Linear and board reads' |
| Comments ignored | this run | lb/sync.js:141 | S 'a watcher reset starts a full read and comments change nothing' |
| Older record ignored | this run | lb/sync.js:23 | S 'older watcher records cannot replace newer records' |
| Unsaved team states read first | this run | lb/sync.js:148 | S 'linked issue moving to another team uses that team state' |
| One project's failure does not affect another | this run | lb/sync.js:107-135 | S 'one project failing to read does not prevent another from refreshing' |

### §13 Privacy and agents

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Sign-in details never reach store, responses, logs, agents | this run | lin/ service handles only; lb stores ids and records | P 'Linear sign-in stays out of server outputs and machine requests' |
| Logs name an error kind only | this run | lb/sync.js:89,134 | P 'linked Linear issues stay out of project-lead private fields, handoffs, reports and logs' |
| Lead `board` gets exactly number, title, address, owner name, status, waiting/wrong | this run | lead:463-466 | P 'linked Linear issues stay out of project-lead private fields, handoffs, reports and logs' (linked item only) |
| Picked by name, then text cleaning | this run | lead:465-466 | P (same) |
| `linear`, `seen`, internal ids left out | this run | lead:465,470 | P (same; linked item only) |
| Lead may move linked items, changing Linear | this run | lead:485-494; lb/actions.js:81 | C 'project lead moves linked items using saved values and cannot move issue cards'; C 'project-lead batches validate every move before applying linked or local items' |
| Lead cannot move issue cards | this run | lead:480-482 | C 'project lead moves linked items using saved values and cannot move issue cards' |
| Lead cannot assign, link, create, unlink | this run | no lead actions exist for these | read in code: the project lead has no such action |
| Links only in the store; handoffs and reports contain none | this run | lb/store.js:18 | P 'linked Linear issues stay out of project-lead private fields, handoffs, reports and logs' |
| Issue text reaches agents only via user message, saved idea, board title | this run | lead:462-466 | P 'linked Linear issues stay out of project-lead private fields, handoffs, reports and logs' |

### §14 Routes

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| All under `/wheelchair/api/linear-board`, same browser checks as app writes | this run | app/routes.js:197 | read in code: mounted behind the shared app checks |
| Every call names machine and project | this run | lb/routes.js:20,40,46,52,58 | T 'settings reject unknown request fields and lane teams' (part of the rule) |
| Unknown fields refused | this run | lb/routes.js:19-20,35,39,45,51,58 | T 'settings reject unknown request fields and lane teams'; N 'create rejects unknown fields and targets outside the board' |
| GET/PUT settings | this run | lb/routes.js:22-26,34-37 | T 'settings require a choice and validate revision and per-team lane mappings' |
| GET choices | this run | lb/routes.js:27 | T 'choices read every page of teams and projects' |
| GET issues?text | this run | lb/routes.js:28 | T 'search, one issue and people only expose issues on the board' |
| GET issues/<id>: card + description, Linear when reachable else saved | this run | lb/routes.js:29; lb/index.js:153-163 | T 'search, one issue and people only expose issues on the board'; NT 'issue fills the message and preserves the ordinary draft' (saved fallback read in code) |
| GET people?issue | this run | lb/routes.js:30 | T 'search, one issue and people only expose issues on the board' |
| POST link/create/unlink by thread id | this run | lb/routes.js:50-60 | T 'link and unlink preserve running placement and recreate the issue card'; N 'create saves a pending link and sends user text, placement, and the correct assignee' |
| POST assign by issue id with seen | this run | lb/routes.js:38-43 | C 'assigns linked and issue cards to a teammate, nobody and me' |
| POST retry/dismiss by issue id and field | this run | lb/routes.js:44-49 | C 'lane conflict can be retried against the value now shown, and dismissed' |
| Ids accepted only if linked or card, else 404 | this run | lb/index.js:146-151 | N 'an issue on another team is not accepted as a board issue'; T 'search, one issue and people only expose issues on the board' |
| Check repeated in the store step, 409 | this run | lb/actions.js:165; lb/changes.js:286 | read in code only |
| PUT boards/items accepts `linear:<id>` and optional `seen` | this run | app/routes.js:206; lb/actions.js:76-80 | C 'issue card category moves preserve unrelated labels and category edits send nothing' |
| POST threads / open accept `linear` | this run | app/routes.js:1401-1404; lb/routes.js:79-85 | O 'starting from an issue links the thread and sends one combined take-on'; O 'opening a linked idea takes it on once and checks a changed owner'; O 'browser input cannot supply checked Linear context' |
| Missing seen uses saved values | this run | lb/actions.js:133,288,372 | C 'project lead moves linked items using saved values and cannot move issue cards' |
| Update `viewer/app/API.md` | this run | viewer/app/API.md:408-430 | read against the routes |

### §15 Screens

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Dialogs/card parts in board-linear.js + css | this run | bl:349; pages/board-linear.css | B (suite) |
| Settings in project-linear-board.js, mounted by project-linear.js | this run | plb:172; pages/project-linear.js:7 | PL 'board starts off and saves a followed team' |
| new.js issue mode | this run | new:36-37 (+ pages/new-linear.js) | NT (suite) |
| stub.js issue line, reuses Take on dialog | this run | stub:270-278,307 | NT 'a teammate owner is shown before opening an idea' |
| Dialogs trap focus | this run | bl:34-39; plb:117 (native modal) | B 'link and unlink preserve dialog focus and refresh the board'; B 'reassignment picker searches, traps focus and sends the selected owner' |
| Close on Escape | this run | bl:33 | B 'link and unlink preserve dialog focus and refresh the board'; PL 'board picker closes on Escape and restores the switch' |
| Return focus | this run | bl:29-30 | B 'link and unlink preserve dialog focus and refresh the board'; NT 'refresh leaves a take-on dialog open and returns focus' |
| Quick manage works on issue cards | this run | pb:120,125 | B 'quick manage moves an issue card by desktop drag and phone hold' |
| Follow the agreed mockups | this run | pages/board-linear.css and pages above | worker and sub-lead screenshots beside each mockup, posted in the thread |

### §16 Not in this part

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| No issues by default, progress posts, comments, creating labels/states/teams/projects, handover, due dates, priorities, teammates' other issues | this run | lb/ sends only createIssue (lb/actions.js:236) and updateIssue (lb/changes.js:120); followed set is mine only (lb/match.js:44-45) | M '6 followed issues must be mine, open and in scope' (only the last item) |

### §17 Documentation

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| viewer/AGENTS.md, API.md, docs/guide, test-map.json | this run | viewer/AGENTS.md:166-172,211-214,261-263; viewer/app/API.md:408-430; docs/guide/linear.md; test-support/test-map.json | `node --test test-support/test/*.test.js`; citations opened and checked |

### §18 Validation

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Fake extended: creators, state positions, label groups, project teams, text search | this run | test/helpers/linear.js:117,119-120,162,174 | LC 'board issue filters compose and expose creator, states, labels and archived records'; test/linear-fake.test.js 'fake rejects unknown issue filters' |
| Table's test files exist and cover their sections | this run | the files named in the key above | deviation 1 below; results under Validation evidence |
| `linear-board.test.js` scenarios | this run | second table | second table |
| New-thread screen check: filled text survives owner-changed and unavailable | this run | test/app-new-thread-linear.spec.js (Spec names app-new-thread.spec.js) | NT 'changed owner can be confirmed without losing text'; NT 'an unavailable issue can be left behind without losing the message' |
| ...real create route and fake, shows reason, ends with one unlinked thread holding the text | this run | same | NT 'an unavailable issue can be left behind without losing the message' (counts the threads) |
| Real Linear not used by automated checks | this run | tests set WHEELCHAIR_LINEAR_TEST_URL to a dead or fake address | tests point at the fake or a dead local address; see Known gaps for one early exception |

### §18 scenarios

| Scenario | Exact test title (file) |
|---|---|
| Stale-tab move after hub saw teammate edit | 'a stale seen state conflicts after a teammate edit' (C) |
| Exactly one send for Start | 'starting from an issue links the thread and sends one combined take-on' (O) |
| Exactly one send for opening an idea | 'opening a linked idea takes it on once and checks a changed owner' (O). Asserts values, not a send count |
| No send: Save for later | 'saving an issue for later keeps its lane and sends nothing' (O) |
| No send: linking | 'link and unlink preserve running placement and recreate the issue card' (T) |
| No send: renaming/deleting a category | 'issue card category moves preserve unrelated labels and category edits send nothing' (C) |
| No send: moves of finished issues | 'linked lane moves send once and leave local-only moves in place' (C); 'finished linked issues keep category moves local and reject an empty placement' (C) |
| Restart before hand-over: sending, waiting, newer local-only move | 'restart resumes the saved send and marked latest placement in order' (C) |
| Failed first start retried: one take-on | 'retrying a failed first launch does not take on the issue again' (O) |
| Move away and back while first unsent | 'moving back while a first lane send is held sends the reversal' (C); 'unreachable Linear and an ended sign-in retain moves until the same person returns' (C) |
| Take-on after unrelated state or label edit | 'take-on uses the state freshly read after an earlier unrelated state edit' (O); 'take-on combines owner and needed state despite an unrelated label edit' (O) |
| Conflicting take-on leaves thread Active | 'a conflicted take-on leaves running work in place on this and the next event' (O) |
| Take an issue that left followed set while typing | 'an issue which left the followed set can still be taken while it remains in scope' (O) |
| Take it anyway while saved owner still me | 'taking anyway succeeds while the locally saved owner is still me' (O) |
| Take-on behind a conflicting lane change still sends | 'take-on behind a conflicting lane move keeps its own fresh guard' (O) |
| Behind a move out of Active ends in Active | 'take-on behind a successful move out of Active sends work back to Active' (O) |
| Next event after conflicted take-on | 'a conflicted take-on leaves running work in place on this and the next event' (O) |
| Waiting take-on while teammate edits unrelated label | 'take-on held before its guard ignores a teammate’s unrelated label' (O) |
| Someday while take-on waits | 'moving to an unmatched lane while take-on waits suppresses its state' (O) |
| Package member on in-progress issue sends no state | 'a coordinator opens a linked package member in Up next without moving active work back' (O) |
| Restart hands over same request | 'restart hands over the same saved take-on request and key' (O) |
| Take-on retried in In Review | 'retrying a take-on in review assigns me without moving the state back' (O) |
| Account switch while hand-over waits | 'an account switch while hand-over waits for the queue cannot send as the new person' (C) |
| Extra matching label by teammate | 'an additional matching label causes a guarded category conflict' (C) |
| Change + removal during paused full read | 'slow full read does not undo a watcher update or a new link' (S) |
| Settled change during paused full read | 'settlement during a paused full read survives it and repeated delivery' (C) |
| Archived linked beside permanently deleted | 'full read distinguishes archived linked issues from deleted ones and clears deletion' (S) |
| Refused change with newer waiting | 'a newer lane waiting behind a refusal is the only reported outcome for that field' (C) |
| Applied send, reply lost | 'an applied move with a lost reply settles without sending twice' (C) |
| Settings change during full read | 'a settings change fences a slow full read' (S) |
| Another person, same workspace | 'signing into the same workspace as another person drops old changes and notes' (C) |
| Issue from another team refused | 'an issue on another team is not accepted as a board issue' (N) |
| Permanently deleted issue card | 'a full read removes a permanently deleted issue card even while its move waits' (C) |

### Check Once Built

| # | Owner | Result | Evidence |
|---|---|---|---|
| C1 | T3 | pass | P 'linked Linear issues stay out of project-lead private fields, handoffs, reports and logs': real `board` action, handoff and problem report |
| C2 | T3, T4 | pass | S 'registered local machine name shares one store entry and receives watcher updates'; C 'a settled write reaches the board under the registered local machine name' |
| C3 | T8 | pass | NT 'a changed owner on a saved idea must be confirmed before opening'; NT 'C3: a ready idea with a merged parent checks its new owner' |
| C4 | T11 | pass | O 'a coordinator opens a linked package member in Up next without moving active work back' |
| C5 | T8 | pass | NT 'C5: a changed Linear label determines the new thread category' |

## Deviations from plan

1. **Test files (section 18).** The scenarios listed for `linear-board.test.js` are spread over five `linear-board*.test.js` files. The screen checks for sections 5 to 11 are in `app-board-linear.spec.js` and `app-new-thread-linear.spec.js`. The commands under Validation evidence include them all.
2. **Issue cards for the project lead (section 13).** They reach it without an id, because the only id they have is Linear's.
3. **`linear.me` (section 5).** The board data also carries the connected person's id and name, which the pages need to say "me".
4. **Start-up recovery (section 11).** It runs on every check, not only at start-up. The saved key stops a second send.
5. **`multi-repo-sheet.js`.** The multi-repo sheet moved out of `new.js` to keep that file within its size limit. Its behaviour is unchanged.

## Routers

`viewer/AGENTS.md`: added rows for the seven `app/linear-board/` files, the new pages, the test files and the shared test setup. No root router changed: no directory changed owner.

## Validation evidence

Run on `256043a76d83c1b13f6e9764c3a569fd7e9dbf05`, before the first verification. Later runs are under Remediation rounds.

```
$ npm --prefix viewer test -- test/linear-writes.test.js test/linear-guarded-writes.test.js test/linear-client.test.js test/linear-changes.test.js test/linear-fake.test.js
# tests 168
# pass 168
# fail 0
# skipped 0
exit 0
$ npm --prefix viewer test -- test/linear-board-match.test.js
# tests 12
# pass 12
# fail 0
# skipped 0
exit 0
$ npm --prefix viewer test -- test/linear-board.test.js test/linear-board-sync.test.js test/linear-board-changes.test.js test/linear-board-take-on.test.js test/linear-board-create.test.js
# tests 134
# pass 134
# fail 0
# skipped 0
exit 0
$ npm --prefix viewer test -- test/project-board.test.js
# tests 17
# pass 17
# fail 0
# skipped 0
exit 0
$ npm --prefix viewer test -- test/linear-privacy.test.js
# tests 2
# pass 2
# fail 0
# skipped 0
exit 0
$ npm --prefix viewer test -- test/app-new-thread.test.js test/app-new-stub.test.js
# tests 74
# pass 74
# fail 0
# skipped 0
exit 0
$ node test-support/code-checks.js
exit 0
$ npm --prefix viewer run test:browser -- test/app-project-board.spec.js test/app-board-linear.spec.js test/project-linear.spec.js test/app-new-thread.spec.js test/app-new-thread-linear.spec.js
  1 skipped
  181 passed (2.3m)
exit 0
$ node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/*.test.js
# tests 192
# pass 192
# fail 0
# skipped 0
exit 0
```

The suites that change behaviour were also tried against deliberately broken code during the build; the tests failed as intended and the code was restored (task reports, `reports/`).

### Full run and later checks

- Full run: passed on the commit the second verification checked. The runner reuses saved passes for files whose inputs have not changed.

```
commit 5743153a29168c511f3e859b3dde48b466b410d9
suite viewer-browser exit 0 seconds 817
suite viewer-node exit 0 seconds 120
suite machine exit 0 seconds 31
suite test-support exit 0 seconds 100
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 1
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 43
```

Focused checks on later commits: None. Later commits change only this report and the plan.

## Known gaps / residual risks

- Rows marked "read in code" have no test of their own.
- If the settings are saved in the instant between a start's check and its save, the thread starts without the issue. The issue can be linked from the card's menu.
- A take-on still waiting when its issue is finished in Linear is dropped without a note.
- If the followed team or project is deleted in Linear, reads fail and are retried, so the board keeps its last issues until another choice is made. The owner picker for an issue in a deleted team shows an error.
- Three early runs of a restart test reached Linear's public address with invented values only. No sign-in, issue or name was sent. The tests now use the fake or a dead local address.
- Real Linear was never used. The fake's queries were compared with Linear's published schema.
- `app-quiet.test.js` ("replayed result delivery leaves a later stall untouched") failed twice in one worker's runs and passed later. This work does not touch it, and the full run passed.

## Remediation rounds

### Remediation 1

Verification 1 (gemini, on `87b09c11d3e76afe40c464bd907b5df6d74da57a`) passed every command and found three gaps, listed in `REMEDIATION-1.md`.

- Create's team list is not offered while Linear is unreachable or signed out, and the form says why.
- A refused change, and a change that was not sent, now also show a message above the lanes.
- R1 built these (`reports/R1.md`, commit `e16f947cc04ac318b4963802e1b4089fa0ac9d59`). The sub-lead then made the message include "This issue wasn't assigned to you." for a failed take-on, as the card does.

```
$ npm --prefix viewer run test:browser -- test/app-board-linear.spec.js test/app-project-board.spec.js
  1 skipped
  62 passed (56.9s)
$ npm --prefix viewer test -- test/linear-board.test.js test/linear-board-changes.test.js test/linear-board-create.test.js
# pass 62
# fail 0
$ node test-support/code-checks.js
code checks: passed
```

Verification 2 (gemini, on `5743153a29168c511f3e859b3dde48b466b410d9`) passed with no gaps. No rare paths were added.
