# Smoother install: current flow

```text
prerequisites and sign-ins -> install.sh --serve -> Tailscale mapping prompts
  -> token link -> home checklist -> agent install and sign-in in Settings
```

The detailed reusable map is [installation and onboarding](../../maps/install-onboarding.md), checked against `6388cdf1e9bcff6ff04d22aa256328ea439405a7`. The README starts with dependencies and gh/Tailscale sign-in, while the script requires the tools and Node 20 but does not install them or check gh authentication (`README.md:24-38,266-276`; `install.sh:11-35`). Missing Tailscale or a DNS name prevents serving setup but can leave the installer exiting successfully (`install.sh:269-285,416-424,565-589`).

The installer detects agent binaries using registry entries, allows none, installs viewer dependencies and browser engines, prepares machine state, and configures systemd or launchd only when serving is selected and supported (`install.sh:61-109,174-184,210-232,288-294,416-490`). Linux offers Tailscale commands with sudo, macOS without; existing mappings are not overwritten (`install.sh:296-367`). The README's WSL route is explicitly untested and requires systemd and Tailscale inside WSL (`README.md:61-85`).

The home checklist begins after the app is reachable and measures enabled agent installation, sign-in and lead/worker readiness, not gh or Tailscale setup (`viewer/app/harnesses.js:42-54`; `viewer/pages/threads.js:145-160`). Installer fixtures use isolated homes and shims with downloads skipped; macOS CI also exercises launchd using fake CLIs (`install/test/run.sh:184-222`; `.github/workflows/macos.yml:26-41`).

Existing broader installation and real-home maps changed in covered files since their checked commits; their old claims were not relied on here. The full-run map's test-runner files were unchanged in its comparison, but its covered protocol files changed; the picker behavior relevant here is checked directly (`test-support/test-map.json:37-47,89-100,115-125`).

Not checked: live installation or network sign-ins, vendor installers, exhaustive Settings implementation and every fixture, or actual WSL behavior.
