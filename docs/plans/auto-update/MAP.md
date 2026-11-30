# Auto-update map

Checked against `bcd70f91baa76fa3e0160dd07aa571eca441c055` (origin/main). Detailed paths and evidence: [update-related runtime](../../maps/auto-update-runtime.md).

```text
Settings -> hub preferences and update request -> registered machine services
                                             -> each machine's checkout and installer
                                             -> restarted services report boot commits
                                             -> hub readiness compares exact commits
```

This is the existing settings and service flow with the proposed update request and checkout step shown as a future path; neither is implemented by the cited installer or settings routes (`viewer/app/routes.js:409`, `install.sh:6`). The page uses hub settings and revision polling, while the hub's authenticated client talks to registered machine services; diagram sensitivity is an existing per-machine fan-out and partial-failure example (`viewer/pages/settings.js:195`, `viewer/app/machine-client.js:62`, `viewer/app/diagram-sensitivity.js:26`). A persisted option needs defaults, normalization, validation, description and the queued settings write (`viewer/app/settings.js:284`, `viewer/app/settings.js:486`, `viewer/app/routes.js:413`).

Both processes capture their checkout commit at boot; readiness requires the machine's exact commit to equal the hub's and reports a down service separately (`viewer/server.js:2098`, `machine/service.js:323`, `viewer/app/ready.js:11`). This makes rollout ordering and intermediate mismatch visible: restarting just one side can temporarily fail readiness. The machine's root is derived from its own code location, and install refuses linked worktrees because it writes machine-wide paths (`machine/service.js:50`, `install/guard.sh:1`).

`install.sh` installs dependencies and browsers and, when serving is configured, restarts both services; it does not fetch or select a release (`install.sh:174`, `install.sh:373`, `install.sh:446`, `install.sh:565`). Its service restart can interrupt the process coordinating the operation; persisted progress and recovery would need to account for that. Serving may require Tailscale and a prior choice, and the sudo helper is separate (`install.sh:416`, `install.sh:565`, `install.sh:131`). The checked macOS workflow tests main and PRs but does not publish releases (`.github/workflows/macos.yml:1`); local tags exist, but release policy and periodic checks remain decisions.

Not checked: remote GitHub releases or complete remote tags, all prior update history, external deployment configuration, and every session type's restart behavior.
