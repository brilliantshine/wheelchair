# Router

## Purpose
The hub app: one dependency-free Node server serving the browser pages, the thread/card/session API, graph validation and layout, and the agent-side CLIs.

## Directories
- app/ — hub modules: threads, cards, sessions, delivery, planning, handoffs, mockups, providers, usage, settings, packages, project lead and assistant
- pages/ — browser pages and shared page scripts: threads, thread, projects, agents, settings, terminal, picture, doc, themes
- test/ — Node and Playwright suites, fixtures and the isolated test server helper
- vendor/ — vendored browser libraries (xterm.js) served under `/wheelchair/assets/vendor/`

## Important Files
- server.js — the server: routes, token and cookie auth, graph validation, layout pass, app-hub glue and the agent-write contract
- index.html — the graph viewer page at `/wheelchair/?path=<graph>`
- doc.html — legacy plan document page shell
- doc.js — legacy plan document page renderer using `pages/markdown.js`
- signin.html — page shown to a browser that is not signed in
- playwright.config.js — browser test config: Chromium for all specs, Firefox for the listed ones
- AGENTS.md — authoritative map of viewer files, ownership and test layout
- package.json — viewer dependencies and the `test` and `test:browser` commands
