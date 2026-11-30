---
slug: smoother-install
date: 2026-11-30
implemented-by: "T1: standard / gpt-6.1-terra (attempt 1 blocked; attempt 2 effort xhigh accepted); T2: standard / gpt-6.1-terra (claude requested, hub fell back to gpt); sub-lead: claude-opus-5-5"
verified-by:
  - round: 1
    lane: gemini / gemini-4-neon (verifier, top tier)
    checks: gpt / gpt-6.1-terra (T1, T2)
---

# Completion Report — One-command installer for wheelchair

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

All rows are `this run`; Prior Work was empty.

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 script header, Bash 3.2, `set -euo pipefail`, EXIT cleanup of temp file and staging dir | this run | `install/bootstrap.sh:1-10` | `bash -n`; test 3 (staging cleaned) |
| §1 Arguments: `--dir`, `-h/--help`, exit 2 on unknown/missing value, `WHEELCHAIR_DIR` | this run | `install/bootstrap.sh:12-39` | test 12 (`install/test/bootstrap-test.sh:213`, `:296`) |
| §1 Default target: reuse canonical `$PWD` checkout (fork too), else `$HOME/wheelchair` | this run | `install/bootstrap.sh:79-88` | test 2 (`:84`) |
| §1 Env overrides and testing seams (`WHEELCHAIR_REPO_URL`, `_BRANCH`, `_PLATFORM`, `_ARCH`, `_TAILSCALE_APP(_BUNDLE)`, `_SYSTEMD_RUN_DIR`, `_WSL_ENV`, `_WSL_MOUNT_ROOT`, `_BOOTSTRAP_TTY`, `_EUID`, URL overrides, `_BREW_FALLBACK_PATHS`) | this run | `install/bootstrap.sh:73-77,105,111-117,179,215,229,234,246,248,284,331` | tests 1–12 drive each seam |
| §1 `has_tty`, `run_interactive`, `run_sudo`; remote scripts downloaded to temp file then run via sudo | this run | `install/bootstrap.sh:41-65,193-197,215-230` | test 7 (payload executed via sudo shim), test 11 (TTY=0, setsid) |
| §1 Step 1.1 refuse root | this run | `install/bootstrap.sh:73` | test 6 (`:129`) |
| §1 Step 1.2 platform + launchctl | this run | `install/bootstrap.sh:74-76` | tests 8 |
| §1 Step 1.3 physical path resolution, `..` suffix refusal, whitespace, protected worktree dir | this run | `install/bootstrap.sh:89-108` | tests 5, 6 (`:118`, `:253`) |
| §1 Step 1.3 WSL2 drive guard and systemd/wsl.conf; Linux systemd check | this run | `install/bootstrap.sh:109-124` | tests 9, 10 (`:185`, `:192`, `:273`) |
| §1 Step 1.4 existing target: worktree `.git` file, markers, origin match (git or `.git/config` fallback; Darwin xcode-select gate) | this run | `install/bootstrap.sh:137-158` | tests 4, 5 (`:111`, `:118`) |
| §1 Step 2 required tools, `node_ok`, fast path | this run | `install/bootstrap.sh:160-192,203-204` | test 1 (no package manager used) |
| §1 Step 2 Debian/Ubuntu: base packages, NodeSource 22, gh keyring, Tailscale script | this run | `install/bootstrap.sh:205-231` | test 7 (`:135`) |
| §1 Step 2 other Linux: list missing tools, exit 1 | this run | `install/bootstrap.sh:206` | test 9 |
| §1 Step 2 macOS: Xcode CLT, brew fallback paths, Intel guidance, Apple Silicon Homebrew install, formulas, node upgrade/reinstall, cask tailscale | this run | `install/bootstrap.sh:198-202,232-268` | test 8 (`:169`, `:221`, `:247`) |
| §1 Step 2 post-install verification: stale Node on PATH, Linux node literal + physical path whitespace, still-missing tools | this run | `install/bootstrap.sh:270-279` | tests 6, 8 |
| §1 Step 3 `normalize_repo_url`, staged clone + `mv`, reuse without pull | this run | `install/bootstrap.sh:125-135,280-293` | tests 2, 3 |
| §1 Step 4.1 gh host derivation, `gh_authed` with `--active`, inline login, failure message | this run | `install/bootstrap.sh:295-324` | test 11 (`:198`) |
| §1 Step 4.2 Darwin app-backed Tailscale check | this run | `install/bootstrap.sh:330-341` | test 8 (CLI-only signed in/out, shadowing, launcher accepted) |
| §1 Step 4.2 `tailscale_ready`, Linux tailscaled + `sudo tailscale up`, WSL2 note, macOS app prompt, failure messages | this run | `install/bootstrap.sh:342-370` | test 11 (`:198`, `:283`), test 10 (WSL warning) |
| §1 Step 5 `./install.sh --serve`, `.serving` parse, systemd/launchd service checks, closing note, no sudo-helper | this run | `install/bootstrap.sh:371-388` | test 11 (serve false, empty origin, viewer-only fail, machine-only fail) |
| §2 README Quick install one-liner and notes | this run | `README.md:26-42` | grep in T2 report |
| §2 README Manual setup / After install split | this run | `README.md:44-62` | grep in T2 report |
| §2 README pointers on macOS and Windows | this run | `README.md:66,89` | grep in T2 report |
| §2 AGENTS.md `install/` row | this run | `AGENTS.md:27` | grep |
| §3 `install/test/bootstrap-test.sh` cases 1–12, isolated HOME, local bare repo, shims | this run | `install/test/bootstrap-test.sh:1-302` | 49 passed |
| §3 invocation from `install/test/run.sh` | this run | `install/test/run.sh:852` | `bash install/test/run.sh` exit 0 |
| §4 Non-goals (no `install.sh` change, no sudo-helper, no dnf/pacman) | this run | `git diff --stat` shows `install.sh` untouched | diff |

## Deviations from plan

None in behaviour. Choices the Spec did not settle are logged in PLAN.md's Log (T1: six, T2: four), e.g. a `--dir` value starting with `-` is treated as missing, and the no-controlling-terminal fixture uses `setsid` and prints `SKIP` where `setsid` is absent (macOS).

## Routers

`AGENTS.md` (root): the `install/` row now names `bootstrap.sh` and `test/bootstrap-test.sh`. No other router touched.

## Validation evidence

Run by the sub-lead on the merged feature branch:

```text
$ bash -n install/bootstrap.sh && bash -n install/test/bootstrap-test.sh
bash -n: exit 0
$ bash install/test/bootstrap-test.sh
ok - 1: clone and serve succeeds
ok - 1: installer receives --serve
ok - 1: both services checked
ok - 1: no package manager used
ok - 2: local state preserved without clone or pull
ok - 2: rerun succeeds and runs installer again
ok - 2: fork checkout reused from CWD
ok - 3: failed clone leaves no target or staging
ok - 3: retry succeeds
ok - 4: unrelated directory refused
ok - 4: wrong origin refused
ok - 5: linked worktree refused
ok - 5: protected worktree path refused
ok - 5: protected worktree symlink refused
ok - 5: non-existent parent traversal refused before packages
ok - 6: root refused
ok - 6: whitespace path refused
ok - 7: apt installs missing tools and executes downloaded payloads
ok - 8: macOS missing Xcode stops before brew
ok - 8: Intel without brew gives manual guidance
ok - 8: CLI without app is refused
ok - 8: shadowing CLI is refused even with app
ok - 8: app-backed launcher is accepted
ok - 9: unsupported Linux lists missing tools
ok - 9: missing systemd refused
ok - 10: WSL symlink into Windows drive refused
ok - 10: WSL missing systemd gives configuration
ok - 11: interactive sign-ins recover stopped Tailscale
ok - 11: noninteractive sign-in fails before installer
ok - 11: false serving record fails
ok - 11: empty serving record fails
ok - 11: viewer service failure detected
ok - 11: machine service failure detected
ok - 12: help succeeds
ok - 12: unknown flag exits 2
ok - 12: missing dir exits 2
ok - 8: brew installs missing formulas, upgrades and reinstalls Node, installs app
ok - 8: stale Node still ahead on PATH gives guidance
ok - 8: signed-out CLI without app refused
ok - 6: relative target under spaced directory refused
ok - 6: symlink to spaced directory refused
ok - 6: literal Node path with spaces refused on fast path
ok - 6: resolved Node path with spaces refused on fast path
ok - 10: literal Windows drive target refused
ok - 10: relative Windows drive target refused
ok - 10: WSL sign-in warns about Windows Tailscale
ok - 11: status error starts daemon and signs in
ok - 11: no controlling terminal fails before installer
ok - 12: --dir overrides WHEELCHAIR_DIR
RESULT 49 passed, 0 failed
exit 0
$ bash install/test/run.sh   (tail)
RESULT 217 passed, 0 failed
RESULT 49 passed, 0 failed
exit 0
```

The worker's report (`reports/T1.md`) also pastes `shellcheck -s bash` exit 0 and the forbidden-construct grep finding nothing, plus mutation checks for tests 3, 4b, 7 and 11.

## Full run (pre-push, verified commit 6d67bf8a)

Verifier attempt 1 (gemini-4-neon): VERDICT PASS on `6d67bf8a31268a5f1c64f2d84e2585c46567f027`.

`bash test-support/full-run.sh <log-dir>`, second run, `summary.txt`:

```text
commit 6d67bf8a31268a5f1c64f2d84e2585c46567f027
suite viewer-browser exit 1 seconds 616
suite viewer-node exit 0 seconds 142
suite machine exit 0 seconds 185
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 21
suite install exit 0 seconds 54
suite sudo-helper exit 0 seconds 10
```

`viewer-browser` failures in this run, both confirmed already on main: run alone on an export of comparison commit `6388cdf1`, they fail with the same errors.
- `[chromium] test/app-asides.spec.js:51` (archiving makes all aside controls read-only…). On `6388cdf1` and here: `Test timeout of 30000ms exceeded` / `page.unrouteAll: Target page, context or browser has been closed`.
- `[chromium] test/app-hidden-tabs.spec.js:79` (an aside poll pauses while hidden…). On `6388cdf1` and here: `locator.click: Test timeout of 30000ms exceeded`.

The first full run on the same commit also failed `[firefox] test/theme-rendering.spec.js:281` (`toHaveCount` expected 1, received 0). That test passed on `6388cdf1` alone, passed 10 of 10 alone at HEAD (`--repeat-each 5`, both browsers), and passed in the second full run. This change touches no file under `viewer/` or `machine/` (`git diff --stat 6388cdf1 HEAD -- viewer machine` is empty), so it is a flake under load, not a regression.

## Known gaps / residual risks

- Bash 3.2 was not available here; compatibility rests on the forbidden-construct grep and shellcheck. macOS CI (`.github/workflows/macos.yml`) runs `install/test/run.sh` under `/bin/bash` 3.2 and will exercise it on push. The test file uses `${!#}` and `env -u`, both available in Bash 3.2 and BSD `env`.
- The no-controlling-terminal fixture skips where `setsid` is missing (macOS); the `WHEELCHAIR_BOOTSTRAP_TTY=0` case still runs there.
- No live network, package-manager, Tailscale or gh sign-in was exercised (by design: shims only).
- HTTP readiness and stale-IP checks are out of scope (Decision 14, follow-up thread).

## Remediation rounds

None: verification attempt 1 passed with no gaps.
