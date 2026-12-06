# Remediation 2

Checked commit `b350b2225e1c918273afc2c13d135ca49027bbe2`. Comparison commit `fa073ec815d6dca839bf80b7d9cdac625a4e2d44`. The four original regression cases passed.

## Verifier findings

GAP: Spec 1, conservative login evidence — Kimi still reports `signed_out` for malformed TOML. I reproduced it with equivalent duplicate table names, a scalar redeclared as a table, and a JSON string escape that TOML rejects — `connectors/kimi/machine.js:53`, `:81`, `:140`.

GAP: Spec 1, recognized login evidence — Kimi treats its own documented configuration as unknown because it contains the parent `[providers."managed:kimi-code"]` table. The observed config produced no explicit login observation with valid credentials or with the credential file absent — `connectors/kimi/machine.js:58`, `docs/plans/kimi-code/PLAN.md:211`.

GAP: Spec 1, matching account labels — The needs card interprets account names as Markdown, while Settings displays them literally. In Chromium, `Team *Backup*` appeared as `Team Backup` in the card and `Team *Backup*` in Settings — `viewer/app/signin-requests.js:11`, `viewer/pages/thread.js:1989`, `viewer/pages/settings.js:2459`.

GAP: Spec 2, fallback reconciliation — A Codex preflight refusal can leave the old sign-in request open after fallback identifies a different actionable account. In an isolated retry, Claude had reached capacity and fallback identified GPT, but “Sign in to Claude” stayed open beside “Codex preflight failed” — `viewer/app/sessions.js:399`, `viewer/app/signin-requests.js:61`.

All four affect the specified evidence, account label or request lifecycle. Chromium phone S4 continued to reproduce on the comparison commit with the same assertion.

## Tasks

- T9. Use trustworthy TOML validation for Kimi and recognize the documented managed OAuth config. Keep legacy parsing and launch status. Check malformed and valid fixtures.
- T10. Render the sign-in card's account and machine label literally. Keep the existing needs card layout and standard Settings action. Check Markdown punctuation in a browser regression.
- T11. Clear the stale active request when genuine fallback observations identify a different actionable account. Keep the preflight refusal path and add a regression for the change of target.
