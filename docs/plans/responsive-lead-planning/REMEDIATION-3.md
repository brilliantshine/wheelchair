# Verification attempt 3 findings

Claude Opus 5.5 and GPT-6.2 Sol both failed commit
`1b200fb343ecf41f08efe9680388b64424bf001b`.
The stale-approval correction, inherited input order and shared prompt contract passed.

## Verifier gaps

GAP: S1 — A remote multi-repo thread cannot delegate planning from its committed primary plan. The hub sends the primary checkout to the machine’s status endpoint, which validates it against the workspace root and returns `422 invalid worktree`. The planning start then returns `409` and reports the plan missing. `viewer/app/planning.js:104`, `machine/service.js:4421`. [Isolated probe log](/tmp/wc-1000/822341f0aee8/wc-scratch-KOttPS/remote-multi-probe.log:10)

GAP: Check once built #3 (S2) — With **Tool steps → Show**, both full and compact browser chat expose a distinctive line extracted from the stopped drafter’s actual saved report. The whole-report extraction stayed private and the ordinary comparison output remained visible. The filter misses the standalone line because it matches the whole short report or fixed blocks of a longer report. `viewer/app/follow-through-publication.js:105`, `viewer/app/follow-through-publication.js:126`. [Isolated probe log](/tmp/wc-1000/822341f0aee8/wc-scratch-KOttPS/report-line-probe.log:10)

GAP: S2 / Check once built #3 — Rare path: short pieces of a saved report still show up in public tool steps. The new filter hides a step only when it contains one of the report's fixed 200-character blocks, or the whole of a report under 24 characters. A middle excerpt shorter than about 400 characters can miss every block. The filter removes Read-style `N→` and `N\t` line numbers but not grep's `N:`, so a `grep -n` match on a saved copy of the report also stays visible. This needs two unusual steps: the lead saves the report outside the lookup command, then reads only part of it. Reading through the lookup command, a full read, the `jq -r .report` extraction and long ranges all stay hidden. — Evidence: `viewer/app/follow-through-publication.js:95,101,126-133`. I ran the probe `/tmp/wc-1000/0825f2f8139f/wc-scratch-GbL6yC/probe.js` against `withoutReportSteps`, using the 40-paragraph report from the chat test:

## Disposition

The two tool-step findings describe one surviving C3 gap. Direct lookups, saved JSON,
whole-report extraction and long excerpts were fixed in the first two attempts. A
standalone distinctive report line still appeared in both full and compact chat.
Reading a relevant line from a saved tool result is a normal way to inspect a draft.
C3 requires that browser chat exclude draft text, so this gap is held for the lead's
decision under the two-attempt rule.

Remote multi-repo planning is a new required gap. The current plan status should be
read from the committed primary plan with a multi-repo-aware route. Its remediation
awaits the decision on the surviving gap.

The full run is gated on independent verification.

## Approved remediation

Collin chose **Fix both** on card `73c220f8-c048-4566-80c5-cd6c645410bb`.
Collin accepted that tool-step output repeating recognizable draft text may be
hidden even when the tool obtained it independently. Comparisons with different
text must stay visible.

- **T10 (S1), Claude Standard.** Correct the canonical committed primary plan read
  used by remote multi-repo planning and delegated build admission. Own the viewer
  planning route and machine status route or API as needed, plus the isolated remote
  multi-repo fixture. Exercise the real hub-to-machine request and verify admission
  uses the committed primary plan. Rerun the hub and machine planning tests.
- **T11 (S2/C3), Claude Standard.** Keep recognizable standalone saved-draft lines
  and shorter excerpts, including numbered output, out of public tool steps after
  lead replacement. Own the public chat projection and its chat and S4 fixtures.
  Use the replacement lead's actual lookup output with Tool steps Show, exercising
  the full and compact routes and keeping the different comparison output visible.
  Rerun the chat, S4 and follow-through tests.
