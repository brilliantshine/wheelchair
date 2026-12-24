# The realism bar

How likely a problem must be before it is chased. It applies in every plan mode.

- **Normal use**: a healthy machine, ordinary actions by the user and the agents, and input
  the real tool or service produces. A plain restart, a killed or crashed session, a closed
  browser tab, a network drop and two threads running at once are normal use. Problems in
  normal use are fixed.
- **Rare path**: needs two unlikely things together, or something that does not happen in
  ordinary running. Examples: a crash or restart that also loses or corrupts state files;
  a race inside a sub-second window between two actors; files swapped or edited
  mid-operation; tampering by a local user or agent; malformed input the source never
  writes; unusual screen layouts or versions the tool does not ship. The number of events
  alone does not make a race rare or serious: genuinely rare cases under this bar,
  including unlikely chained races, go to Accepted Risks, and concrete issues with small
  outcomes are `minor`.
- **Always fixed, however rare**: secret or token leaks, permission or sandbox bypass,
  building the wrong thing, anything a Spec validation command checks, silent loss of
  the user's work in normal use, breaking the project's repo law in this change; a band-aid
  or named shortcut this change introduces, except a stopgap the user approved (`lead.md`,
  Too-big causes).
- **Unsure**: report it as normal use and say why it might be rare. The judge decides: the
  lead for review findings and for its own verifiers; the sub-lead for build verification.
- **Pulled-back items**: a finding or gap about an item the user pulled back from Deferred is
  never a rare path. It is fixed, or the user is asked, as `lead.md` says.
- **What happens to a rare path**: it is reported once and recorded in the plan's Accepted
  Risks without asking the user. It is never fixed in this thread, never moved to Deferred
  and never raised again.
- **Small consequences are minor**: a normal-use finding whose worst outcome is an extra
  prompt to the user, a repeated message, or wording a careful reader reconciles the obvious
  way is `minor` (`reviewer.md`): fixed, but it never blocks a clean review round.
- **Check once built**: when the Spec gives an implementable expected behavior, use this
  for plausible timing, event-ordering and provider interactions whose outcome depends on
  the built code ("this could race if the poller is written like X"), where only the built
  code can show whether the problem exists. Write each row as a scenario and observable
  expected outcome drawn from the Spec. A real missing or contradictory design rule, or a
  Spec that leaves a worker needing to ask, is not this; it is a normal Spec finding. Evidence for a handoff between components may wait here only when the Spec already settles the behavior and the proof genuinely needs the build; an automated check planned in Validation needs no row. A
  `blocking` or `major` finding must show how the Spec itself permits a serious failing
  outcome under the severity and realism rules, preserving the always-fixed and pulled-back
  rules (including concrete serious design failures and required validation). Check once
  built rows are recorded in the plan's Check Once Built section, validated by an assigned
  task or the sub-lead during the build, and checked by verifiers against the real build.

## Fixing the cause

- **What counts as a fix:** any change made because something behaves wrong: a lead small fix,
  an after-done fix, a repair of a failed pull-request check, a fix to someone else's pull
  request, and a build remediation task. Resolving a merge conflict is not a fix.
- **The cause note**, written before the edit: what actually went wrong (a skipped step, a
  wrong value, a missing check, in plain words, not the symptom); where (`file:line` or the
  rule); and why the fix goes there rather than where the symptom showed. One line for an
  obvious fix (a typo, a wrong constant), a few lines otherwise. It goes in full in the fix
  commit's message body after a line `Cause:`.
- **Band-aid:** a fix whose note names a symptom rather than a cause, or whose change leaves
  the named cause in place (for example by catching or correcting its effect downstream).
- **Named shortcuts** a change must not introduce: (1) a rule or decision written in a second
  place instead of using its owner; (2) logic placed in a caller instead of the owner the Spec
  names or the code already has; (3) a special case for one input or state that exists to
  dodge a bug rather than express a Spec rule; (4) a retry, sleep, broad catch, default or
  fallback that hides a failure whose cause is in this project's code. Retrying a genuinely
  unreliable outside service, or a special case the Spec asks for, is not a shortcut.
- **Scope is not quality.** The realism bar decides which cases are handled; it never permits
  handling a case with a band-aid or shortcut.
