---
slug: linear-sign-in
status: planning
created: 2026-12-29
---

# Sign in to Linear from Settings

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

Ordered by leverage; discussed one at a time.

### Q5: Agree the mockups
- **Context:** the Linear section in Settings and the return page, phone and desktop.
- **Options:** pending the designer.
- **Recommendation:** pending.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Hub state is owner-only, but agents run as the same OS user and could open the file | Where the sign-in is kept, and what "kept from agents" can honestly promise on Linux, Mac and WSL | yes | promoted: Q4 |
| 2 | Linear documents a 30-minute window for retrying a refresh with the old token | Renewal must save the replacement safely and retry within that window | no | to be settled in the Spec draft |
| 3 | Create inputs for issues, comments, labels and attachments accept a client-supplied UUID v4 (public SDK schema); behaviour on a duplicate id is not documented | How a lost reply is reconciled: resend with the same id, or read by id first | no | settled: Decision 8 |
| 4 | Linear lists up to 32 absolute http or https return addresses per registration; any-port and exact-match rules are not documented | Treat matching as exact | no | settled: Decision 4 |
| 5 | The map's list of outside calls is representative, not complete | Only matters if the Spec relies on a shared HTTP client existing; none was found | no | settled: this work brings its own small client |
| 6 | Paid workspaces can require admin approval before a member connects an outside app | Settings must explain a refused or pending sign-in | no | in the mockup brief; to be settled in the Spec draft |
| 7 | The browser returns from another site, so the remembered-browser cookie may not be sent on that request | How the return page proves the sign-in was started here | no | settled: the cookie is SameSite=Lax (`viewer/server.js:1304`), so a top-level return carries it; the return also needs a matching single-use state value |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan thoroughly | Teammates see everything this writes | user |
| 2 | Posts come from the signed-in user, with a short line saying an agent wrote them; no separate app actor | One sign-in, no workspace admin install, and teammates can still tell who wrote it | user |
| 3 | Each workspace registers wheelchair once through Linear's prefilled page and the user pastes the client id (not secret) into Settings; no registration ships with wheelchair | The phone address is unique to each install and only its own registration can list it | user |
| 4 | The prefilled registration lists every address this install answers on (its served HTTPS address when serving is on, and its loopback address); sign-in returns to the one the browser is already using | Works from phone and computer with no further choice | defaulted |
| 5 | One Linear workspace and person per wheelchair install, held by the hub | Matches one user per install; the package names one workspace | defaulted |
| 6 | Sign-in asks for `read` and `write` only; `admin` is left to the part that sets up workspaces | Least access that covers issues, people, teams, labels and comments | defaulted |
| 7 | The sign-in is kept in an owner-only file held by the hub; no route, card, log, agent instruction, error or export ever carries it. An agent reading the user's files directly could still open it | Same footing as the agent CLIs' own logins, works on Linux, Mac and WSL with nothing extra to install, and signing out ends it | user |
| 8 | Every create carries an id wheelchair chose and saved before sending; after a lost reply it looks that id up before sending again | Linear's create inputs accept a UUID v4, and its behaviour on a repeat is undocumented | defaulted |
| 9 | Writes wait through an outage and belong to the person and workspace they were made for; signing out drops them after the confirmation says how many are waiting, and signing in as someone else never sends them | Nothing is posted under the wrong name | defaulted |
| 10 | Changes are checked about once a minute, asking only for what changed since the last check, and only when a later part has asked to be told | Well inside 5,000 requests an hour, and idle installs ask nothing | defaulted |

## Spec

Not written yet.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- Linear facts checked 2026-12-29 (linear.app/developers and the public SDK schema): PKCE exchange and refresh need no client secret; access lasts 24 hours; refresh tokens rotate and last 30 days from issue, with a 30-minute retry window; revoke at `POST https://api.linear.app/oauth/revoke`; OAuth limits are 5,000 requests and 2,000,000 complexity points per hour per user, 10,000 points per query; limited responses are HTTP 429 with code `RATELIMITED` and `Retry-After`; `createAsUser` works only with `actor=app`.
- Overlap look on 2026-12-29: no running thread touches this work apart from the package coordinator.
