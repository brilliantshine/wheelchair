#!/usr/bin/env bash
# shellcheck disable=SC2016 # bash -c arguments deliberately expand in the child shell.
set -uo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd -P)
fixture=$(mktemp -d "${TMPDIR:-/tmp}/wheelchair-bootstrap.XXXXXX")
trap 'rm -rf "$fixture"' EXIT
passes=0; failures=0
pass() { printf 'ok - %s\n' "$1"; passes=$((passes+1)); }
fail() { printf 'FAIL - %s\n' "$1"; failures=$((failures+1)); }
assert() { local label=$1; shift; if "$@"; then pass "$label"; else fail "$label"; fi; }
real_git=$(command -v git); real_python=$(command -v python3); real_node=$(command -v node)
mkdir -p "$fixture/source/install" "$fixture/source/viewer" "$fixture/bin" "$fixture/systemd"
for cmd in bash sh env dirname basename mkdir rm mv mktemp awk grep cat chmod cp sleep id uname tr touch wc ln; do
  tool=$(command -v "$cmd") || continue
  ln -s "$tool" "$fixture/bin/$cmd"
done
cat > "$fixture/bin/git" <<SH
#!/bin/sh
printf 'git %s\n' "\$*" >> "\$HOME/commands"
exec "$real_git" "\$@"
SH
chmod +x "$fixture/bin/git"
ln -s "$real_python" "$fixture/bin/python3"
ln -s "$real_node" "$fixture/bin/node"
for cmd in npm curl tmux; do printf '#!/bin/sh\nexit 0\n' > "$fixture/bin/$cmd"; chmod +x "$fixture/bin/$cmd"; done
cat > "$fixture/bin/gh" <<'SH'
#!/bin/sh
printf 'gh %s\n' "$*" >> "$HOME/commands"
case "$*" in *'status --help'*) echo --active;; *'auth login'*) touch "$HOME/gh-ready";; *'auth status'*) test -f "$HOME/gh-ready";; esac
SH
cat > "$fixture/bin/tailscale" <<'SH'
#!/bin/sh
printf 'tailscale %s\n' "$*" >> "$HOME/commands"
case "$1" in status) if test -f "$HOME/ts-ready"; then echo '{"BackendState":"Running","Self":{"DNSName":"fixture."}}'; elif test -f "$HOME/ts-stopped"; then echo '{"BackendState":"Stopped","Self":{"DNSName":"stale."}}'; else exit 1; fi;; up) touch "$HOME/ts-ready";; esac
SH
cat > "$fixture/bin/systemctl" <<'SH'
#!/bin/sh
printf 'systemctl %s\n' "$*" >> "$HOME/commands"
case "$*" in "enable --now tailscaled") touch "$HOME/daemon-ready";; *wheelchair-viewer*) test ! -f "$HOME/viewer-fail";; *wheelchair-machine*) test ! -f "$HOME/machine-fail";; *tailscaled*) test -f "$HOME/daemon-ready";; esac
SH
cat > "$fixture/bin/launchctl" <<'SH'
#!/bin/sh
printf 'launchctl %s\n' "$*" >> "$HOME/commands"
case "$*" in *viewer*) test ! -f "$HOME/viewer-fail";; *machine*) test ! -f "$HOME/machine-fail";; esac
SH
cat > "$fixture/bin/sudo" <<'SH'
#!/bin/sh
printf 'sudo %s\n' "$*" >> "$HOME/commands"
"$@"
SH
cat > "$fixture/bin/xcode-select" <<'SH'
#!/bin/sh
printf 'xcode-select %s\n' "$*" >> "$HOME/commands"
test ! -f "$HOME/xcode-fail"
SH
chmod +x "$fixture/bin/gh" "$fixture/bin/tailscale" "$fixture/bin/systemctl" "$fixture/bin/launchctl" "$fixture/bin/sudo" "$fixture/bin/xcode-select"
cat > "$fixture/source/install.sh" <<'SH'
#!/bin/sh
printf '%s\n' "$*" >> "$HOME/installer-args"
mkdir -p "$HOME/.cache/agent-graphs"
if test -f "$HOME/serving-seed"; then cp "$HOME/serving-seed" "$HOME/.cache/agent-graphs/.serving"; else printf '%s\n' '{"serve":true,"origin":"https://fixture"}' > "$HOME/.cache/agent-graphs/.serving"; fi
exit "${INSTALL_EXIT:-0}"
SH
chmod +x "$fixture/source/install.sh"
: > "$fixture/source/install/guard.sh"; : > "$fixture/source/viewer/server.js"
"$real_git" -C "$fixture/source" init -q
"$real_git" -C "$fixture/source" -c user.name=fixture -c user.email=fixture@example.test add .
"$real_git" -C "$fixture/source" -c user.name=fixture -c user.email=fixture@example.test commit -qm fixture
"$real_git" clone -q --bare "$fixture/source" "$fixture/remote.git"
new_case() { HOME=$fixture/$1; export HOME; mkdir -p "$HOME"; : > "$HOME/commands"; touch "$HOME/gh-ready" "$HOME/ts-ready" "$HOME/daemon-ready"; }
run_bootstrap() {
  status=0
  args=""
  case "${!#}" in --help|--unknown|--dir) args=${!#}; set -- "${@:1:$(($#-1))}";; esac
  env HOME="$HOME" PATH="$fixture/bin" WHEELCHAIR_EUID=1000 WHEELCHAIR_PLATFORM=Linux WHEELCHAIR_WSL_ENV=0 WHEELCHAIR_SYSTEMD_RUN_DIR="$fixture/systemd" WHEELCHAIR_BOOTSTRAP_TTY=0 WHEELCHAIR_REPO_URL="$fixture/remote.git" "$@" bash "$repo/install/bootstrap.sh" ${args:+"$args"} > "$HOME/output" 2>&1 || status=$?
}
contains() { grep -Fq -- "$2" "$1"; }
new_case basic
run_bootstrap WHEELCHAIR_DIR="$HOME/clone"
assert '1: clone and serve succeeds' test "$status" = 0
assert '1: installer receives --serve' contains "$HOME/installer-args" --serve
assert '1: both services checked' contains "$HOME/commands" wheelchair-machine.service
assert '1: no package manager used' bash -c '! grep -Eq "sudo|apt-get|brew" "$1"' _ "$HOME/commands"
printf 'preserve\n' > "$HOME/clone/local-marker"
: > "$HOME/commands"
run_bootstrap WHEELCHAIR_DIR="$HOME/clone"
assert '2: local state preserved without clone or pull' bash -c 'test -f "$1/clone/local-marker" && ! grep -Eq "git (clone|pull)" "$1/commands"' _ "$HOME"
assert '2: rerun succeeds and runs installer again' bash -c 'test "$1" = 0 && test "$(wc -l < "$2")" -eq 2' _ "$status" "$HOME/installer-args"
"$real_git" -C "$HOME/clone" remote set-url origin https://example.test/fork.git
(cd "$HOME/clone" && run_bootstrap)
assert '2: fork checkout reused from CWD' contains "$HOME/output" 'Reusing checkout'
new_case clone_failure
rm "$fixture/bin/git"
cat > "$fixture/bin/git" <<SH
#!/bin/sh
case "\$1" in clone) if test ! -f "\$HOME/clone-retry"; then mkdir -p "\$3"; touch "\$HOME/clone-retry"; exit 1; fi;; esac
exec "$real_git" "\$@"
SH
chmod +x "$fixture/bin/git"
run_bootstrap WHEELCHAIR_DIR="$HOME/clone"
assert '3: failed clone leaves no target or staging' bash -c 'test "$1" != 0 && test ! -e "$2/clone" && ! compgen -G "$2/.wheelchair-clone.*" >/dev/null' _ "$status" "$HOME"
run_bootstrap WHEELCHAIR_DIR="$HOME/clone"
assert '3: retry succeeds' test "$status" = 0
rm "$fixture/bin/git"
cat > "$fixture/bin/git" <<SH
#!/bin/sh
printf 'git %s\n' "\$*" >> "\$HOME/commands"
exec "$real_git" "\$@"
SH
chmod +x "$fixture/bin/git"
new_case unrelated
mkdir "$HOME/clone"
run_bootstrap WHEELCHAIR_DIR="$HOME/clone"
assert '4: unrelated directory refused' bash -c 'test "$1" != 0 && test ! -e "$2/installer-args"' _ "$status" "$HOME"
rm -rf "$HOME/clone"; "$real_git" clone -q "$fixture/remote.git" "$HOME/clone"; "$real_git" -C "$HOME/clone" remote set-url origin https://example.test/wrong.git
run_bootstrap WHEELCHAIR_DIR="$HOME/clone"
assert '4: wrong origin refused' bash -c 'test "$1" != 0 && grep -q "Origin mismatch" "$2/output" && test ! -e "$2/installer-args"' _ "$status" "$HOME"
new_case paths
mkdir -p "$HOME/linked" "$HOME/.local/state/wheelchair/worktrees"; : > "$HOME/linked/.git"
run_bootstrap WHEELCHAIR_DIR="$HOME/linked"
assert '5: linked worktree refused' test "$status" != 0
ln -s "$HOME/.local/state/wheelchair/worktrees" "$HOME/link"
run_bootstrap WHEELCHAIR_DIR="$HOME/.local/state/wheelchair/worktrees/new"
assert '5: protected worktree path refused' test "$status" != 0
run_bootstrap WHEELCHAIR_DIR="$HOME/link/new"
assert '5: protected worktree symlink refused' test "$status" != 0
run_bootstrap WHEELCHAIR_DIR="$HOME/new/../wheelchair"
assert '5: non-existent parent traversal refused before packages' bash -c 'test "$1" != 0 && grep -q normalized "$2/output" && ! grep -Eq "sudo|apt-get" "$2/commands"' _ "$status" "$HOME"
new_case root
run_bootstrap WHEELCHAIR_EUID=0 WHEELCHAIR_DIR="$HOME/clone"
assert '6: root refused' bash -c 'test "$1" != 0 && grep -q "normal user" "$2/output"' _ "$status" "$HOME"
run_bootstrap WHEELCHAIR_DIR="$HOME/my wheelchair"
assert '6: whitespace path refused' bash -c 'test "$1" != 0 && grep -q "Spaces" "$2/output"' _ "$status" "$HOME"
# 7: apt fixtures install missing tmux, replace old Node, and run downloaded scripts.
new_case apt
mkdir "$HOME/bin"; cp -R "$fixture/bin/." "$HOME/bin/"; rm "$HOME/bin/node" "$HOME/bin/npm" "$HOME/bin/tmux" "$HOME/bin/tailscale" "$HOME/bin/gh"
printf '#!/bin/sh\necho 18.0.0\n' > "$HOME/bin/node"; chmod +x "$HOME/bin/node"
cat > "$HOME/bin/curl" <<'SH'
#!/bin/sh
printf 'curl %s\n' "$*" >> "$HOME/commands"
url=$2
while test "$#" -gt 0; do if test "$1" = -o; then shift; out=$1; fi; shift; done
case "$url" in
  *tailscale*) printf '#!/bin/sh\nprintf "tailscale payload executed\\n" >> "$HOME/commands"\ncp "$FIXTURE_BIN/tailscale" "$HOME/bin/tailscale"\n' > "$out" ;;
  *nodesource*) printf '#!/bin/sh\nprintf "nodesource payload executed\\n" >> "$HOME/commands"\n' > "$out" ;;
  *) printf 'keyring\n' > "$out" ;;
esac
SH
cat > "$HOME/bin/apt-get" <<'SH'
#!/bin/sh
printf 'apt-get %s\n' "$*" >> "$HOME/commands"
case "$*" in *nodejs*) rm -f "$HOME/bin/node"; ln -s "$REAL_NODE" "$HOME/bin/node"; cp "$FIXTURE_BIN/npm" "$HOME/bin/npm";; *gh*) cp "$FIXTURE_BIN/gh" "$HOME/bin/gh";; *tmux*) cp "$FIXTURE_BIN/tmux" "$HOME/bin/tmux";; esac
SH
cat > "$HOME/bin/install" <<'SH'
#!/bin/sh
printf 'install %s\n' "$*" >> "$HOME/commands"
test -s "$4"
SH
cat > "$HOME/bin/dpkg" <<'SH'
#!/bin/sh
printf 'dpkg %s\n' "$*" >> "$HOME/commands"
echo amd64
SH
chmod +x "$HOME/bin/curl" "$HOME/bin/apt-get" "$HOME/bin/install" "$HOME/bin/dpkg"; touch "$HOME/install-ts"
run_bootstrap PATH="$HOME/bin" FIXTURE_BIN="$fixture/bin" REAL_NODE="$real_node" WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_BOOTSTRAP_TTY=1
assert '7: apt installs missing tools and executes downloaded payloads' bash -c 'test "$1" = 0 && grep -q setup_22.x "$2/commands" && test "$(grep -c "payload executed" "$2/commands")" = 2 && grep -q "sudo bash " "$2/commands" && grep -q "sudo sh " "$2/commands" && grep -q "apt-get install -y nodejs" "$2/commands" && grep -q "apt-get install -y gh" "$2/commands" && grep -q githubcli-archive-keyring "$2/commands" && grep -q "dpkg --print-architecture" "$2/commands" && grep -q "apt-get install -y ca-certificates gnupg tmux" "$2/commands" && ! grep -q "apt-get install -y ca-certificates gnupg git" "$2/commands" && grep -q -- --serve "$2/installer-args"' _ "$status" "$HOME"
# 8: macOS refuses missing Xcode, unsupported Homebrew setup, and shadowing CLI;
# an app-backed launcher succeeds.
new_case mac
mkdir "$HOME/bin"; cp -R "$fixture/bin/." "$HOME/bin/"; touch "$HOME/xcode-fail"
run_bootstrap PATH="$HOME/bin" WHEELCHAIR_PLATFORM=Darwin WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_BREW_FALLBACK_PATHS=
assert '8: macOS missing Xcode stops before brew' bash -c 'test "$1" != 0 && grep -q "Xcode Command Line Tools" "$2/output" && ! grep -q "brew " "$2/commands"' _ "$status" "$HOME"
rm "$HOME/xcode-fail" "$HOME/bin/tmux"
run_bootstrap PATH="$HOME/bin" WHEELCHAIR_PLATFORM=Darwin WHEELCHAIR_ARCH=x86_64 WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_BREW_FALLBACK_PATHS=
assert '8: Intel without brew gives manual guidance' bash -c 'test "$1" != 0 && grep -q "Homebrew manually" "$2/output"' _ "$status" "$HOME"
cp "$fixture/bin/tmux" "$HOME/bin/tmux"
run_bootstrap PATH="$HOME/bin" WHEELCHAIR_PLATFORM=Darwin WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_TAILSCALE_APP_BUNDLE="$HOME/Tailscale.app"
assert '8: CLI without app is refused' bash -c 'test "$1" != 0 && grep -q "brew uninstall tailscale" "$2/output"' _ "$status" "$HOME"
mkdir -p "$HOME/Tailscale.app/Contents/MacOS"
run_bootstrap PATH="$HOME/bin" WHEELCHAIR_PLATFORM=Darwin WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_TAILSCALE_APP_BUNDLE="$HOME/Tailscale.app"
assert '8: shadowing CLI is refused even with app' bash -c 'test "$1" != 0 && grep -q "brew uninstall tailscale" "$2/output"' _ "$status" "$HOME"
printf '#!/bin/sh\n# Tailscale.app/Contents/MacOS/Tailscale\nexec "%s/tailscale" "$@"\n' "$fixture/bin" > "$HOME/bin/tailscale"; chmod +x "$HOME/bin/tailscale"
run_bootstrap PATH="$HOME/bin" WHEELCHAIR_PLATFORM=Darwin WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_TAILSCALE_APP_BUNDLE="$HOME/Tailscale.app"
assert '8: app-backed launcher is accepted' test "$status" = 0
new_case unsupported
mkdir "$HOME/bin"; cp -R "$fixture/bin/." "$HOME/bin/"; rm "$HOME/bin/tmux"
status=0
env HOME="$HOME" PATH="$HOME/bin" WHEELCHAIR_EUID=1000 WHEELCHAIR_PLATFORM=Linux WHEELCHAIR_WSL_ENV=0 WHEELCHAIR_SYSTEMD_RUN_DIR="$fixture/systemd" WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_REPO_URL="$fixture/remote.git" bash "$repo/install/bootstrap.sh" > "$HOME/output" 2>&1 || status=$?
assert '9: unsupported Linux lists missing tools' bash -c 'test "$1" != 0 && grep -q tmux "$2/output"' _ "$status" "$HOME"
run_bootstrap WHEELCHAIR_SYSTEMD_RUN_DIR="$HOME/missing"
assert '9: missing systemd refused' bash -c 'test "$1" != 0 && grep -q systemd "$2/output"' _ "$status" "$HOME"
new_case wsl
mkdir -p "$HOME/mount/c"; ln -s "$HOME/mount/c" "$HOME/windows"
run_bootstrap WHEELCHAIR_WSL_ENV=1 WHEELCHAIR_WSL_MOUNT_ROOT="$HOME/mount" WHEELCHAIR_DIR="$HOME/windows/clone"
assert '10: WSL symlink into Windows drive refused' bash -c 'test "$1" != 0 && grep -q "Windows drives" "$2/output"' _ "$status" "$HOME"
run_bootstrap WHEELCHAIR_WSL_ENV=1 WHEELCHAIR_SYSTEMD_RUN_DIR="$HOME/missing"
assert '10: WSL missing systemd gives configuration' bash -c 'test "$1" != 0 && grep -q systemd=true "$2/output"' _ "$status" "$HOME"
new_case signin
rm "$HOME/gh-ready" "$HOME/ts-ready" "$HOME/daemon-ready"; touch "$HOME/ts-stopped"
run_bootstrap WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_BOOTSTRAP_TTY=1
assert '11: interactive sign-ins recover stopped Tailscale' bash -c 'test "$1" = 0 && grep -q "gh auth login --hostname github.com" "$2/commands" && grep -q "tailscale up" "$2/commands"' _ "$status" "$HOME"
rm "$HOME/gh-ready"; rm -f "$HOME/installer-args"
run_bootstrap WHEELCHAIR_DIR="$HOME/clone"
assert '11: noninteractive sign-in fails before installer' bash -c 'test "$1" != 0 && test ! -e "$2/installer-args"' _ "$status" "$HOME"
touch "$HOME/gh-ready"
for serving in false empty; do
  if [ "$serving" = false ]; then printf '{"serve":false}\n' > "$HOME/serving-seed"; else printf '{"serve":true,"origin":""}\n' > "$HOME/serving-seed"; fi
  run_bootstrap WHEELCHAIR_DIR="$HOME/clone"
  assert "11: $serving serving record fails" test "$status" != 0
done
rm "$HOME/serving-seed"
for service in viewer machine; do touch "$HOME/$service-fail"; run_bootstrap WHEELCHAIR_DIR="$HOME/clone"; assert "11: $service service failure detected" test "$status" != 0; rm "$HOME/$service-fail"; done
new_case flags
run_bootstrap WHEELCHAIR_DIR= --help
assert '12: help succeeds' test "$status" = 0
run_bootstrap WHEELCHAIR_DIR= --unknown
assert '12: unknown flag exits 2' test "$status" = 2
run_bootstrap WHEELCHAIR_DIR= --dir
assert '12: missing dir exits 2' test "$status" = 2
# Homebrew installs missing formulae, repairs Node, and installs the app cask.
new_case brew_install
mkdir "$HOME/bin"
cp -R "$fixture/bin/." "$HOME/bin/"
rm "$HOME/bin/tmux" "$HOME/bin/gh" "$HOME/bin/node" "$HOME/bin/npm" "$HOME/bin/tailscale"
printf '#!/bin/sh\necho 18.0.0\n' > "$HOME/bin/node"
chmod +x "$HOME/bin/node"
cat > "$HOME/bin/brew" <<'SH'
#!/bin/sh
printf 'brew %s\n' "$*" >> "$HOME/commands"
case "$*" in
  'list --formula node') exit 0 ;;
  'install tmux gh') cp "$FIXTURE_BIN/tmux" "$HOME/bin/tmux"; cp "$FIXTURE_BIN/gh" "$HOME/bin/gh" ;;
  'upgrade node') if test ! -f "$HOME/stale-node"; then rm "$HOME/bin/node"; ln -s "$REAL_NODE" "$HOME/bin/node"; fi ;;
  'reinstall node') if test ! -f "$HOME/stale-node"; then cp "$FIXTURE_BIN/npm" "$HOME/bin/npm"; fi ;;
  'install --cask tailscale') mkdir -p "$HOME/Tailscale.app/Contents/MacOS"; cp "$FIXTURE_BIN/tailscale" "$HOME/Tailscale.app/Contents/MacOS/Tailscale" ;;
esac
SH
chmod +x "$HOME/bin/brew"
run_bootstrap PATH="$HOME/bin" FIXTURE_BIN="$fixture/bin" REAL_NODE="$real_node" WHEELCHAIR_PLATFORM=Darwin WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_BREW_FALLBACK_PATHS= WHEELCHAIR_TAILSCALE_APP_BUNDLE="$HOME/Tailscale.app" WHEELCHAIR_TAILSCALE_APP="$HOME/Tailscale.app/Contents/MacOS/Tailscale"
assert '8: brew installs missing formulas, upgrades and reinstalls Node, installs app' bash -c 'test "$1" = 0 && grep -q "brew install tmux gh" "$2/commands" && grep -q "brew upgrade node" "$2/commands" && grep -q "brew reinstall node" "$2/commands" && grep -q "brew install --cask tailscale" "$2/commands" && grep -q -- --serve "$2/installer-args"' _ "$status" "$HOME"
rm "$HOME/bin/node"
printf '#!/bin/sh\necho 18.0.0\n' > "$HOME/bin/node"
chmod +x "$HOME/bin/node"
touch "$HOME/stale-node"
run_bootstrap PATH="$HOME/bin" FIXTURE_BIN="$fixture/bin" REAL_NODE="$real_node" WHEELCHAIR_PLATFORM=Darwin WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_TAILSCALE_APP_BUNDLE="$HOME/Tailscale.app" WHEELCHAIR_TAILSCALE_APP="$HOME/Tailscale.app/Contents/MacOS/Tailscale"
assert '8: stale Node still ahead on PATH gives guidance' bash -c 'test "$1" != 0 && grep -q "Active Node" "$2/output" && grep -q "18.0.0" "$2/output"' _ "$status" "$HOME"
new_case mac_signed_out
rm "$HOME/ts-ready"
run_bootstrap WHEELCHAIR_PLATFORM=Darwin WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_TAILSCALE_APP_BUNDLE="$HOME/missing.app"
assert '8: signed-out CLI without app refused' bash -c 'test "$1" != 0 && grep -q "brew uninstall tailscale" "$2/output"' _ "$status" "$HOME"

# Additional path cases exercise both physical resolution and the Node fast path.
new_case space_paths
mkdir -p "$HOME/space dir" "$HOME/node space"
ln -s "$HOME/space dir" "$HOME/space-link"
(cd "$HOME/space dir" && run_bootstrap WHEELCHAIR_DIR=relative)
assert '6: relative target under spaced directory refused' contains "$HOME/output" 'Spaces'
run_bootstrap WHEELCHAIR_DIR="$HOME/space-link/clone"
assert '6: symlink to spaced directory refused' contains "$HOME/output" 'Spaces'
cp -R "$fixture/bin" "$HOME/node space/bin"
run_bootstrap PATH="$HOME/node space/bin" WHEELCHAIR_DIR="$HOME/clone"
assert '6: literal Node path with spaces refused on fast path' bash -c 'test "$1" != 0 && grep -q "Node path contains whitespace" "$2/output"' _ "$status" "$HOME"
mkdir "$HOME/bin"
cp -R "$fixture/bin/." "$HOME/bin/"
rm "$HOME/bin/node"
ln -s "$HOME/node space/bin/node" "$HOME/bin/node"
# The node in the spaced directory must be a real file, not another symlink.
rm "$HOME/node space/bin/node"
cp "$real_node" "$HOME/node space/bin/node"
run_bootstrap PATH="$HOME/bin" WHEELCHAIR_DIR="$HOME/clone"
assert '6: resolved Node path with spaces refused on fast path' bash -c 'test "$1" != 0 && grep -q "Node path contains whitespace" "$2/output"' _ "$status" "$HOME"

new_case wsl_extra
mkdir -p "$HOME/mount/c"
run_bootstrap WHEELCHAIR_WSL_ENV=1 WHEELCHAIR_WSL_MOUNT_ROOT="$HOME/mount" WHEELCHAIR_DIR="$HOME/mount/c/wheelchair"
assert '10: literal Windows drive target refused' contains "$HOME/output" 'Windows drives'
(cd "$HOME/mount/c" && run_bootstrap WHEELCHAIR_WSL_ENV=1 WHEELCHAIR_WSL_MOUNT_ROOT="$HOME/mount" WHEELCHAIR_DIR=wheelchair)
assert '10: relative Windows drive target refused' contains "$HOME/output" 'Windows drives'
rm "$HOME/ts-ready"
run_bootstrap WHEELCHAIR_WSL_ENV=1 WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_BOOTSTRAP_TTY=1
assert '10: WSL sign-in warns about Windows Tailscale' bash -c 'test "$1" = 0 && grep -q "Tailscale on Windows" "$2/output" && grep -q "tailscale up" "$2/commands"' _ "$status" "$HOME"

new_case signin_error
rm "$HOME/ts-ready" "$HOME/daemon-ready"
run_bootstrap WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_BOOTSTRAP_TTY=1
assert '11: status error starts daemon and signs in' bash -c 'test "$1" = 0 && grep -q "enable --now tailscaled" "$2/commands" && grep -q "tailscale up" "$2/commands"' _ "$status" "$HOME"
if command -v setsid >/dev/null 2>&1; then
  rm "$HOME/gh-ready" "$HOME/installer-args"
  setsid_path=$(command -v setsid)
  status=0
  env -u WHEELCHAIR_BOOTSTRAP_TTY HOME="$HOME" PATH="$fixture/bin" WHEELCHAIR_EUID=1000 WHEELCHAIR_PLATFORM=Linux WHEELCHAIR_WSL_ENV=0 WHEELCHAIR_SYSTEMD_RUN_DIR="$fixture/systemd" WHEELCHAIR_DIR="$HOME/clone" WHEELCHAIR_REPO_URL="$fixture/remote.git" "$setsid_path" bash "$repo/install/bootstrap.sh" </dev/null > "$HOME/output" 2>&1 || status=$?
  assert '11: no controlling terminal fails before installer' bash -c 'test "$1" != 0 && test ! -e "$2/installer-args" && grep -q "GitHub CLI is not signed in" "$2/output"' _ "$status" "$HOME"
else
  printf 'SKIP - 11: setsid unavailable; cannot isolate controlling terminal\n'
fi
new_case dir_flag
status=0
env HOME="$HOME" PATH="$fixture/bin" WHEELCHAIR_EUID=1000 WHEELCHAIR_PLATFORM=Linux WHEELCHAIR_WSL_ENV=0 WHEELCHAIR_SYSTEMD_RUN_DIR="$fixture/systemd" WHEELCHAIR_BOOTSTRAP_TTY=0 WHEELCHAIR_REPO_URL="$fixture/remote.git" WHEELCHAIR_DIR="$HOME/ignored" bash "$repo/install/bootstrap.sh" --dir "$HOME/chosen" > "$HOME/output" 2>&1 || status=$?
assert '12: --dir overrides WHEELCHAIR_DIR' bash -c 'test "$1" = 0 && test -d "$2/chosen/.git" && test ! -e "$2/ignored"' _ "$status" "$HOME"

printf 'RESULT %d passed, %d failed\n' "$passes" "$failures"
[ "$failures" = 0 ]
