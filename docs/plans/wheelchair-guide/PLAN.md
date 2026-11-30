---
slug: wheelchair-guide
status: implementing   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-11-30
---

# A quick-answer guide to wheelchair

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is two-part | Collin's pick | user |
| 2 | One guide for people and agents alike: plain words, organised by question | Collin's pick; one copy cannot drift from another | user |
| 3 | Guide lives in `docs/guide/`: `README.md` is the index (one line per question, grouped by topic, linking to its answer), plus one page per topic | Index-then-one-page keeps an agent's lookup to two small reads; topic pages are browsable on GitHub | defaulted |
| 4 | Leads, project leads and assistants find the guide through a short pointer in `lead.md`, `project-lead.md` and `assistant.md`, read on demand; nothing is inlined into starting instructions | IDEA constraint: must not bloat starting instructions. Pointer pattern already used for `protocol/tools.md` (`protocol/app/lead.md:17`) | defaulted |
| 5 | When the guide does not cover a question, the agent falls back to role files and code, and says the guide lacks it | Keeps answers correct; makes gaps visible | defaulted |
| 6 | Each guide answer ends with a short "Source:" line of `file:line` references | Repo law: human-facing claims carry `file:line` (`CONTRIBUTING.md` Editing conventions); also lets an agent confirm a doubtful answer in one read | defaulted |
| 7 | README keeps install and onboarding, links to the guide for "what can it do / how do I", and its stale "you merge every PR" claim is corrected | Avoid two homes for the same answer; fix known drift | defaulted |
| 8 | The guide describes behaviour for users; `protocol/` stays the only home of agent rules. The guide never instructs agents beyond the lookup pointer | Repo law: keep rules in one place | defaulted |
| 9 | The guide is kept current by updating it in the same pull request as any change that alters what a user can do, or how they would approach something, in wheelchair | Collin's pick: never lags, checked by the same verifier | user |
| 10 | That upkeep rule lives in wheelchair's `CONTRIBUTING.md` (the repo law), not in `protocol/app/lead.md` | `lead.md` serves every project; the law applies only to wheelchair, and leads, reviewers and verifiers already plan and check against it (`protocol/app/repo-law.md`) | defaulted |
| 11 | No automatic staleness check is built or deferred | Collin chose upkeep-with-each-change over the option that added one | user |
| 12 | README's how-to sections (handoffs, finding your way, what a feature leaves behind, project MCP tools, pictures) move into the guide; README keeps setup and onboarding | One home per answer; README copies already drifted | review-round-1 |
| 13 | Agents answer from the guide naming the page, without a link | Repo paths do not open from chat (`viewer/pages/md.js:18`) | review-round-1 |

## Spec

```mermaid
flowchart LR
  Q[User asks a lead, project lead or assistant] --> P[Role file pointer]
  P --> I[docs/guide/README.md index]
  I --> T[One topic page]
  T -->|covered| A[Answer, naming the page]
  T -->|not covered| C[Check role files or code; say the guide lacks it]
  W[Change to what wheelchair can do] -->|CONTRIBUTING rule| U[Guide updated in the same pull request]
  U --> I
```

A user asks; the role file points the agent at the guide's index, then one topic page; the
agent answers from it or falls back to code and says so. Any change to wheelchair's
behaviour updates the guide in the same pull request, under the repo law.

### S1. The guide
- New directory `docs/guide/`.
- `docs/guide/README.md`: a one-paragraph intro, then the index. Topics as headings; under
  each, one line per question ("Can I …?", "How do I …?", "What happens when …?") linking to
  the answer's anchor on the topic page.
- One page per topic. Starting topics (from MAP.md's capability inventory): threads and
  small fixes vs planned features; plan modes; review and verification levels; cards and
  decisions; agents, providers, accounts and models; projects, tools and keys; multi-repo
  projects; stubs and follow-ups; pull requests, checks and auto-merge; handoffs
  (export/import); the personal assistant and project lead; asides, diagrams and mockups;
  running root commands (sudo); machines and Windows; settings and appearance.
- A `recipes.md` page, "How do I approach…", with at least these goals, each pointing at
  the feature or workflow to use: fixing something small; turning a big idea into a
  feature; working on two things at once in the same project; changing several
  repositories together; picking up a thread on another machine or account; seeing where
  things stand across projects; giving agents a tool or an API key; using a different AI
  for some of the work; letting an agent run a command that needs root.
- Links are inline only, `[text](target)` or `[text](target#anchor)`, with no titles and no
  reference-style links, so the link check sees every one.
- Each answer: the question as a `###` heading, a plain-language answer (yes / no / partly, then
  how, then limits), and a final line starting `Source:` with `file:line` references
  written relative to the repo root, at least one per answer. A "No" answer says the
  closest thing wheelchair does instead.
- Plain words per the writing style; no codenames; terms grounded before use. Content
  moved from README may keep its technical detail (for example project tool header rules)
  in a paragraph after the plain answer, or link to `protocol/tools.md` for it.
- README's "What a feature leaves behind" moves to the "threads and small fixes vs planned
  features" page. README's picture moves with "Pictures" to the "asides, diagrams and
  mockups" page, its path rewritten to resolve from `docs/guide/` (`../viewer.png`).
- The handoff answer states that multi-repo threads cannot be exported
  (`viewer/app/handoff.js:159`).

### S2. Pointers in role files
- `protocol/app/lead.md`, `protocol/app/project-lead.md`, `protocol/app/assistant.md`
  each gain one short rule: for questions about what wheelchair can do or how to approach
  something with it, read `<root>/docs/guide/README.md`, then the one linked page; answer
  from it, naming the guide page it came from; if it does not cover the question, check
  role files or code and say the guide lacks it. No link is required (repo paths do not
  open from chat). In `project-lead.md` the rule adds: explaining what a setting does from
  the guide is fine; requests to inspect or change live settings still go to the assistant
  as today (`protocol/app/project-lead.md:35`).

### S3. README and routers
- `README.md` links to `docs/guide/README.md` near its top, as the place to find what
  wheelchair can do and how to approach things.
- README keeps setup and onboarding: "Using the app" through "Doing a piece of work"
  (`README.md:22-125`), "Install", "The viewer", "Layout" and "Dependencies". The how-to
  sections "Handing off a thread" (`README.md:126`), "Finding your way" (`:144`), "What a
  feature leaves behind" (`:160`), "Project MCP tools" (`:175`) and "Pictures" (`:193`)
  move into the guide: each README section is replaced by one sentence and a link to the
  guide page that now holds it, so each answer has one home.
- README's claims of one pull request per thread (`README.md:11`, `README.md:102`) say a
  multi-repo project gets one per changed repository (`protocol/app/lead.md:736`).
- `README.md:121` ("You merge it; the lead never does") is corrected: the lead never
  merges. Whether the app merges it automatically depends on the auto-merge setting and on
  the thread's checks (`protocol/app/lead.md:552`, `viewer/app/auto-merge.js:22`); the
  sentence points to the guide's pull request page for the details, which that page states
  in full (including that quick and skip threads are left for the user).
- Root `AGENTS.md`'s `docs/` row mentions the guide (`docs/guide/`: user guide, what
  wheelchair can do and how to approach things).

### S4. Keeping it current (repo law)
- `CONTRIBUTING.md`, under "Editing conventions", gains one rule: a change that alters
  what a user can do in wheelchair, or how they would go about something, updates the
  matching entries in `docs/guide/` (and its index) in the same change; a change that
  makes an answer's "Source:" references point at the wrong lines updates those
  references.
- `CONTRIBUTING.md`'s "Sources of truth" list gains `docs/guide/`: describes wheelchair's
  behaviour for users; never a source of rules (rules stay in `protocol/`).
- No edit to `protocol/app/lead.md` beyond S2's lookup pointer.

### Non-goals
- No app page for the guide; no automatic staleness check; no guide for workers,
  sub-leads, reviewers, verifiers, mappers or designers; no documentation of code
  internals (that is `docs/maps/`).
- The guide does not restate install steps from README; it links to them.

### Validation
Protocol and docs have no test suite (`CONTRIBUTING.md` Validation). Verifiers run:

1. Every relative link in the guide resolves to an existing file and heading anchor:
   ```bash
   python3 - <<'PY'
   import re,pathlib,sys
   def slug(h): return re.sub(r'[^\w\- ]','',h.strip().lower()).replace(' ','-')
   bad=0
   for f in pathlib.Path('docs/guide').glob('*.md'):
       for m in re.finditer(r'\]\(([^)#\s]*)(#[^)\s]*)?\)', f.read_text()):
           path,anchor=m.group(1),m.group(2)
           if path.startswith('http'): continue
           t=(f.parent/path).resolve() if path else f
           if not t.exists(): print('missing file',f,path); bad=1; continue
           if anchor and t.suffix=='.md':
               heads={slug(h) for h in re.findall(r'^#+\s+(.*)$',t.read_text(),re.M)}
               if anchor[1:] not in heads: print('missing anchor',f,path+anchor); bad=1
   sys.exit(bad)
   PY
   ```
2. Every answer (`###` section of a topic page) has a `Source:` line with at least one
   `path:line`, and each names an existing file with at least that many lines (line >= 1):
   ```bash
   python3 - <<'PY'
   import re,pathlib,sys
   bad=0
   for f in pathlib.Path('docs/guide').glob('*.md'):
       if f.name=='README.md': continue
       for sec in re.split(r'^### ', f.read_text(), flags=re.M)[1:]:
           head=sec.splitlines()[0]
           src=[l for l in sec.splitlines() if l.startswith('Source:')]
           refs=[r for l in src for r in re.findall(r'`?([\w./-]+\.\w+):(\d+)', l)]
           if not refs: print('no source',f,head); bad=1
           for p,n in refs:
               q=pathlib.Path(p)
               if int(n)<1 or not q.exists() or len(q.read_text().splitlines())<int(n): print(f,head,p,n); bad=1
   sys.exit(bad)
   PY
   ```
3. Every index question in `docs/guide/README.md` links to an answer, and every answer
   heading on a topic page is listed in the index.
4. By reading: a sample of at least ten answers across topics is correct against its
   Source lines; every topic in S1 has a page; answers use plain words; S2's three
   pointers, S3's README and router edits and S4's law edits are present.
5. Rendered output (`CONTRIBUTING.md` Validation, "review their rendered output"): the
   S2 pointer sits in the three role files the machine copies into the lead, project lead
   and assistant starting instructions (`machine/service.js:217-227`), and reads correctly
   in place there.
6. README's moved sections each now hold only a sentence and a working guide link, and
   their content is present in the guide.

No other commands: this change has no code, and whole suites belong to the full run.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| `Source:` line numbers drift as cited files change; the check only proves the line exists | Repo law requires `file:line` (`CONTRIBUTING.md:53`); S4 makes authors update them; an agent finding a drifted line re-locates it by searching the file. Changing the law is not worth it | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** intent — claude / claude-opus-5-5; mechanics — gpt / gpt-6.2-sol; cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | README keeps how-to sections the guide repeats; copies drift | upheld | S3 moves them into the guide; Decision 12 |
| intent | minor | `Source:` line numbers drift; check misses it | accepted-risk | Accepted Risks |
| intent | minor | Recipes page unspecified and unchecked | upheld | S1 names `recipes.md` and its goals |
| mechanics | minor | Auto-merge correction overstates it | upheld | S3 wording; guide page states the gates |
| mechanics | minor | "Answer with a link" has no openable link | upheld | S2 drops the link; Decision 13 |
| mechanics | minor | Picker step would run whole suites | upheld | Validation 5 replaced; no other commands |
| mechanics | minor | No rendered-output check for the pointer | upheld | Validation 5 |
| mechanics | minor | Link check misses other link forms | upheld | S1 limits guide to inline links |
| mechanics | minor | Source check passes answers with no or bad sources | upheld | Validation 2 tightened |

### Round 2 — 2026-11-30

**Lanes:** intent — claude / claude-opus-5-5; mechanics — gpt / gpt-6.2-sol; cross-family: yes.

**Changed since Round 1:**
- S1: `recipes.md` page with named goals; inline-only links; `###` answer headings; at least one `Source:` ref per answer.
- S2: answer naming the guide page, no link.
- S3: README how-to sections move into the guide; auto-merge correction reworded.
- Validation 2 tightened; 5 replaced with a rendered-output check; 6 added; no picker step.
- Decisions 12–13; one Accepted Risk (line-number drift).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | No named page for "What a feature leaves behind" | upheld | S1 names the page |
| intent | minor | Moved technical detail and image vs S1 format | upheld | S1 allows a detail paragraph or link; image path rewritten |
| mechanics | minor | Handoff answer must say multi-repo cannot export | upheld | S1 |
| mechanics | minor | Project lead pointer vs Settings redirect | upheld | S2 |
| mechanics | minor | README promises one PR per thread | upheld | S3 |

Round clean: no blocking or major finding upheld.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Guide pages: threads (incl. moved "What a feature leaves behind", "Finding your way"), plan modes, review and verification, stubs, pull requests | `docs/guide/{threads,plan-modes,review-and-verification,stubs,pull-requests}.md` | Standard / gpt-6.1-terra (asked claude, none free); attempt 2 same rung, brief rewritten (attempt 1: wrong Source lines, README cited, ungrounded terms, auto-merge incomplete); attempt 3 effort xhigh, brief rewritten (attempt 2: citations still off, auto-merge gaps) | wc-555424863806-worker-8 | link + source checks (Validation 1–2) | done |
| T2 | Guide pages: cards, agents and models, assistant and project lead, machines, settings | `docs/guide/{cards,agents-and-models,assistant-and-project-lead,machines,settings}.md` | Standard / gpt-6.1-terra (asked claude, none free); attempt 2 same rung, brief rewritten (attempt 1: heading and README sources, wrong app labels, omissions) | wc-555424863806-worker-6 | Validation 1–2 | done |
| T3 | Guide pages: projects and tools (incl. moved "Project MCP tools"), multi-repo, handoffs (moved), sudo, asides/diagrams/mockups (moved "Pictures") | `docs/guide/{projects-and-tools,multi-repo,handoffs,sudo,asides-diagrams-mockups}.md` | Standard / gpt-6.1-terra (asked claude, none free); attempt 2 same rung, brief rewritten (attempt 1: sources not supporting claims, README facts dropped) | wc-555424863806-worker-7 | Validation 1–2 | done |
| T4 | S2 role pointers, S3 README and AGENTS.md, S4 CONTRIBUTING.md | `protocol/app/{lead,project-lead,assistant}.md`, `README.md`, `AGENTS.md`, `CONTRIBUTING.md` | Standard / gpt-6.1-terra (asked claude, none free) | wc-555424863806-worker-4 | greps; read in place (Validation 5–6) | done |
| T6 | Citation pass over all fifteen topic pages: every Source line holds its claim, uncited claims sourced or dropped (after T1–T3 merge) | `docs/guide/*.md` except README and recipes | Standard effort xhigh / gpt-6.1-terra (follows three send-backs for the same citation fault) | wc-555424863806-worker-9 | Validation 1–2; no heading changes | done |
| T7 | `recipes.md`: replace "Yes." openings with direct answers and correct off-by-a-line citations, exact text given | `docs/guide/recipes.md` | Light / gpt-6-luna | wc-555424863806-worker-11 | Validation 1–3 | done |
| T5 | `recipes.md` and the index `docs/guide/README.md` (after T1–T3 merge) | `docs/guide/{README,recipes}.md` | Standard / gpt-6.1-terra (asked claude, none free) | wc-555424863806-worker-10 | Validation 1–3 | done |

## Log

Build accepted: approval 8a910686-5f10-4dbb-ae45-84e090c3b954

- 2026-11-30 — Worker report for T4 said "Choices: none", but the diff shows choices the worker didn't report; I listed 6.
- 2026-11-30 — Choice: T4, `protocol/app/assistant.md`: the guide rule is the first bullet under "Talking and acting".
- 2026-11-30 — Choice: T4, `CONTRIBUTING.md`: each new bullet is first in "Sources of truth" and in "Editing conventions".
- 2026-11-30 — Choice: T4, `README.md` intro and steps: "one pull request per changed repository" covers multi-repo without naming it.
- 2026-11-30 — Choice: T4, `README.md` moved sections: the one-sentence wording of each replacement and its link.
- 2026-11-30 — Choice: T4, `README.md` step 7: the wording of the auto-merge sentence.
- 2026-11-30 — Choice: T4, `CONTRIBUTING.md` upkeep bullet: "how to approach something" instead of "how they would go about something".
- 2026-11-30 — T4 accepted (band: scout): role pointers, README moves and corrections, AGENTS.md row, CONTRIBUTING rules.
- 2026-11-30 — T1 attempt 1 (worker, commit 7079a843) sent back (band: scout): Source lines cited headings or wrong lines and README; terms not grounded; auto-merge not stated in full. Rewritten brief, fresh attempt at the same tier. T2 and T3 sent the same four general rules mid-task.
- 2026-11-30 — T2 attempt 1 (worker-2, commit e9d88ccc, finished before the mid-task rules arrived) sent back (band: scout): heading and README sources, labels not as the app shows them, verification default placed on Settings instead of Projects, omissions in cards and assistant pages. Rewritten brief, fresh attempt at the same tier.
- 2026-11-30 — T3 attempt 1 (worker-3, commit 21b716a1) sent back (band: scout): many sources cite nearby lines rather than the claim, README Project MCP tools facts dropped or reworded without source, a "pictures column" the app does not have. Rewritten brief, fresh attempt at the same tier.
- 2026-11-30 — T1 attempt 2 (worker-5, commit 1dd17301) sent back (band: scout): many citations still a line or heading off, a few unsupported claims, auto-merge gaps (multi-repo blocking, merge method, default). Escalated one step: effort xhigh at Standard, brief rewritten with an exact fix list, starting from the attempt-2 draft.
- 2026-11-30 — Choice: T2, `cards.md`: related card kinds grouped into seven answers; stub and lesson sit under the sudo/reach/permit answer.
- 2026-11-30 — Choice: T2, `agents-and-models.md`: all roles in one answer, with the Settings labels explained there.
- 2026-11-30 — Choice: T2, `assistant-and-project-lead.md`: confirm-first and refused settings grouped into the assistant's limits answer; "How do I turn them on?" first.
- 2026-11-30 — Choice: T2, `machines.md`: links to README's setup sections rather than repeating them; the Windows bridge sourced to `machine/AGENTS.md`.
- 2026-11-30 — Choice: T2, `settings.md`: appearance and writing style in one answer.
- 2026-11-30 — Choice: T2, `cards.md`: headings use card kind names ("approval card") rather than the titles the app shows.
- 2026-11-30 — T2 accepted (band: scout), attempt 2 (worker-6): no wrong facts found; remaining uncited or off-by-a-line citations go to a new T6 citation pass over all topic pages, so one pass fixes them consistently.
- 2026-11-30 — Choice: T3, `projects-and-tools.md`: provider-specific MCP details kept in one paragraph after the plain tools answer.
- 2026-11-30 — Choice: T3, `multi-repo.md`: tools-only-from-primary limit placed beside the export limit.
- 2026-11-30 — Choice: T3, `handoffs.md`: extra quiet-point refusals and the open-pull-request requirement included in the export answer.
- 2026-11-30 — Choice: T3, `sudo.md`: helper install explained in plain words; the editable-file warning included.
- 2026-11-30 — Choice: T3, `asides-diagrams-mockups.md`: picture location and the moved Pictures section (with image) combined in one answer.
- 2026-11-30 — Choice: T3, pages: added answers beyond the brief (which agents get tools, sharing tools across projects, PR count, sudo by agents, seeing a screen before it is built).
- 2026-11-30 — T3 accepted (band: scout), attempt 2 (worker-7): content carried over; one wrong fact (Ask diagrams setting), one missing README sentence (no duplicate on import), How-question openings, labels and off-by-one citations go to T6.
- 2026-11-30 — Choice: T1, `threads.md`: the small-fix question asks how the lead chooses; "Finding your way" kept as one answer; planning stages in one answer; archive described as removal from active lists.
- 2026-11-30 — Choice: T1, `review-and-verification.md`: Check it yourself in one answer (steps, results, Fix it now).
- 2026-11-30 — Choice: T1, `pull-requests.md`: auto-merge split into seven answers, including "How do I turn on automatic merging?"; the 60-second merge timeout kept; restart reconciliation under the multi-repo answer.
- 2026-11-30 — T1 accepted (band: scout), attempt 3 (worker-8, Standard at effort xhigh): earlier fix list largely done; remaining unsupported sentences, plan-mode choice, deferred-card labels and auto-merge details go to T6.
- 2026-11-30 — Choice: T5, `recipes.md`: nine recipes, one per goal; tools and keys combined in one answer; some answers link two topic answers.
- 2026-11-30 — Choice: T5, `recipes.md`: the different-AI recipe points at "Reviewers and checkers" / "Mix families" only.
- 2026-11-30 — T5 accepted (band: scout): index complete and in brief order; recipes accurate with correct labels. Every How answer opens "Yes." and a few citations are off by a line; fixed in T7 (Light, exact text).
- 2026-11-30 — Choice: T6, `pull-requests.md`: kept that the app retries an unreachable GitHub within its wait; added the lead's 30-minute readiness window (cited `protocol/app/lead.md:757`, `:767`; the window itself is at `:758`).
- 2026-11-30 — Choice: T6, `sudo.md`: install sentence reworded to "Install the helper from your main wheelchair checkout".
- 2026-11-30 — Choice: T6, `machines.md`: Windows copy sync cited to `machine/lib/win-sync.js:84`; `threads.md` gained `protocol/app/repo-law.md:3`.
- 2026-11-30 — T6 accepted (band: scout): about 55 of 58 listed items done, no heading changes, wrong Ask-setting fact fixed, missing import sentence added. Three of the scout's four remaining flags were checked and are wrong (cited lines do support the claims); the fourth is a neighbouring-line citation, left as minor.
- 2026-11-30 — T7 accepted (band: scout; 30-line diff checked line by line against the exact edit list in the brief): no choices.
