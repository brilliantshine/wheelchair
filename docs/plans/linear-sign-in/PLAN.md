---
slug: linear-sign-in
status: planning
created: 2026-12-29
---

# Sign in to Linear from Settings

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

Ordered by leverage; discussed one at a time.

### Q2: How is the Linear app registration supplied?
- **Context:** PKCE needs only a public client id. Return addresses are listed on the registration (up to 32), and each install's phone address differs. Linear offers a prefilled creation link (`https://linear.app/settings/api/applications/new`) that takes name, return addresses and private/public distribution. Its docs imply only workspace admins can create a registration. A hub can be headless, so a loopback-only return address would strand it.
- **Options:** the workspace registers its own through a prefilled link and pastes the client id; one registration shipped with wheelchair (loopback return only).
- **Recommendation:** the workspace's own, through the prefilled link.

### Q3: Which address does the browser return to, and how does phone sign-in work?
- **Context:** the hub listens on 127.0.0.1 and knows its served HTTPS origin only when serving is enabled (`viewer/server.js:1957`). Depends on Q2.
- **Options:** pending Q2.
- **Recommendation:** pending Q2.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Hub state is owner-only, but agents run as the same OS user and could open the file | Where the sign-in is kept, and what "kept from agents" can honestly promise on Linux, Mac and WSL | no | |
| 2 | Linear documents a 30-minute window for retrying a refresh with the old token | Renewal must save the replacement safely and retry within that window | no | |
| 3 | Create inputs for issues, comments, labels and attachments accept a client-supplied UUID v4 (public SDK schema); behaviour on a duplicate id is not documented | How a lost reply is reconciled: resend with the same id, or read by id first | no | |
| 4 | Linear lists up to 32 absolute http or https return addresses per registration; any-port and exact-match rules are not documented | Treat matching as exact; settle in Q3 | no | |
| 5 | The map's list of outside calls is representative, not complete | Only matters if the Spec relies on a shared HTTP client existing; none was found | no | |
| 6 | Paid workspaces can require admin approval before a member connects an outside app | Settings must explain a refused or pending sign-in | no | |
| 7 | The browser returns from another site, so the remembered-browser cookie may not be sent on that request | How the return page proves the sign-in was started here | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan thoroughly | Teammates see everything this writes | user |
| 2 | Posts come from the signed-in user, with a short line saying an agent wrote them; no separate app actor | One sign-in, no workspace admin install, and teammates can still tell who wrote it | user |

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
