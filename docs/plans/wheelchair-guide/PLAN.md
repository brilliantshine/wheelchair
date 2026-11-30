---
slug: wheelchair-guide
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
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

## Spec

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
  running root commands (sudo); machines and Windows; settings and appearance; plus
  "How do I approach…" recipes for common goals.
- Each answer: the question as a heading, a plain-language answer (yes / no / partly, then
  how, then limits), and a final line starting `Source:` with `file:line` references
  written relative to the repo root. A "No" answer
  says the closest thing wheelchair does instead.
- Plain words per the writing style; no codenames; terms grounded before use.

### S2. Pointers in role files
- `protocol/app/lead.md`, `protocol/app/project-lead.md`, `protocol/app/assistant.md`
  each gain one short rule: for questions about what wheelchair can do or how to approach
  something with it, read `<root>/docs/guide/README.md`, then the one linked page; answer
  from it with a link; if it does not cover the question, check role files or code and say
  the guide lacks it.

### S3. README and routers
- `README.md` links to `docs/guide/README.md` near its top, as the place to find what
  wheelchair can do and how to approach things.
- `README.md:121` ("You merge it; the lead never does") is corrected: the lead never
  merges; the app merges a finished pull request itself when the auto-merge setting is on
  (`protocol/app/lead.md:552`), otherwise the user merges it.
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
2. Every `path:line` on a "Source:" line names an existing file with at least that many
   lines:
   ```bash
   python3 - <<'PY'
   import re,pathlib,sys
   bad=0
   for f in pathlib.Path('docs/guide').glob('*.md'):
       for line in f.read_text().splitlines():
           if not line.startswith('Source:'): continue
           for p,n in re.findall(r'`?([\w./-]+\.\w+):(\d+)', line):
               q=pathlib.Path(p)
               if not q.exists() or len(q.read_text().splitlines())<int(n): print(f,p,n); bad=1
   sys.exit(bad)
   PY
   ```
3. Every index question in `docs/guide/README.md` links to an answer, and every answer
   heading on a topic page is listed in the index.
4. By reading: a sample of at least ten answers across topics is correct against its
   Source lines; every topic in S1 has a page; answers use plain words; S2's three
   pointers, S3's README and router edits and S4's law edits are present.
5. `node test-support/pick-tests.js --base <comparison commit>` prints the commands
   covering the change; run any it prints.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** intent lens; mechanics lens; cross-family: yes (filled from start output).

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
