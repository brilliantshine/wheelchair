#!/usr/bin/env bash
set -euo pipefail
stage=''
tmp=''

cleanup() {
  [ -z "$stage" ] || rm -rf "$stage"
  [ -z "$tmp" ] || rm -f "$tmp"
}
trap cleanup EXIT

usage() {
  echo 'Usage: bootstrap.sh [--dir <path>] [-h|--help]'
}

target_dir=${WHEELCHAIR_DIR:-}
explicit=0
[ -z "$target_dir" ] || explicit=1
while [ "$#" -gt 0 ]; do
  case "$1" in
    --dir)
      if [ "$#" -lt 2 ] || [ -z "$2" ] || [ "${2#-}" != "$2" ]; then
        usage >&2
        exit 2
      fi
      target_dir=$2
      explicit=1
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      exit 2
      ;;
  esac
done

has_tty() {
  case ${WHEELCHAIR_BOOTSTRAP_TTY:-} in
    1) return 0 ;;
    0) return 1 ;;
  esac
  [ -t 0 ] || (exec 3</dev/tty) 2>/dev/null
}

run_interactive() {
  if [ -t 0 ] || [ "${WHEELCHAIR_BOOTSTRAP_TTY:-}" = 1 ]; then
    "$@"
  elif [ -z "${WHEELCHAIR_BOOTSTRAP_TTY:-}" ] && has_tty; then
    "$@" </dev/tty
  else
    "$@"
  fi
}

run_sudo() {
  if ! command -v sudo >/dev/null 2>&1; then
    echo 'sudo is required to install system packages.' >&2
    exit 1
  fi
  run_interactive sudo "$@"
}

die() {
  echo "$*" >&2
  exit 1
}

# Step 1: Refuse unsupported users, paths, and service managers before installing.
[ "${WHEELCHAIR_EUID:-$(id -u)}" != 0 ] || die 'Run this installer as your normal user, not as root/sudo. It will prompt for sudo only when installing system packages.'
platform=${WHEELCHAIR_PLATFORM:-$(uname -s)}
case $platform in Linux|Darwin) ;; *) die "Unsupported OS $platform; see README.md.";; esac
if [ "$platform" = Darwin ]; then command -v launchctl >/dev/null 2>&1 || die 'launchctl is required on macOS.'; fi
repo_url=${WHEELCHAIR_REPO_URL:-https://github.com/brilliantshine/wheelchair.git}
auto=0
markers() { [ -d "$1/.git" ] && [ -f "$1/install.sh" ] && [ -f "$1/install/guard.sh" ] && [ -f "$1/viewer/server.js" ]; }
if [ "$explicit" = 0 ]; then
  if markers "$PWD"; then
    target_dir=$PWD
    auto=1
    echo "Reusing checkout at $target_dir"
  else
    target_dir=$HOME/wheelchair
  fi
fi
case $target_dir in /*) ;; *) target_dir=$PWD/$target_dir;; esac
ancestor=$target_dir
suffix=''
while [ ! -d "$ancestor" ]; do
  [ ! -e "$ancestor" ] || break
  part=${ancestor##*/}
  suffix=/$part$suffix
  ancestor=${ancestor%/*}
  [ -n "$ancestor" ] || ancestor=/
done
case "/$suffix/" in */../*) die 'Please pass a normalized target path without .. in the non-existent suffix.';; esac
[ -d "$ancestor" ] || die "Target path is not a directory: $ancestor"
ancestor=$(cd -P "$ancestor" && pwd -P)
target_dir=${ancestor%/}$suffix
[ -n "$target_dir" ] || target_dir=/
case $target_dir in *[[:space:]]*) die "Spaces in the install path are not supported by systemd service units: $target_dir";; esac
if [ "${WHEELCHAIR_ALLOW_WORKTREE:-0}" != 1 ] && [ -d "$HOME/.local/state/wheelchair/worktrees" ]; then
  protected=$(cd -P "$HOME/.local/state/wheelchair/worktrees" && pwd -P)
  case $target_dir in "$protected"|"$protected"/*) die 'Install from a canonical clone, not the protected worktree directory.';; esac
fi
wsl=0
if [ "$platform" = Linux ]; then
  case ${WHEELCHAIR_WSL_ENV:-auto} in 1) wsl=1;; 0) ;; *) if [ -n "${WSL_DISTRO_NAME:-}" ] || grep -qi microsoft /proc/version 2>/dev/null; then wsl=1; fi;; esac
  if [ "$wsl" = 1 ]; then
    mount_root=${WHEELCHAIR_WSL_MOUNT_ROOT:-/mnt}
    if [ -d "$mount_root" ]; then mount_root=$(cd -P "$mount_root" && pwd -P); fi
    case $target_dir in "$mount_root"/[a-zA-Z]|"$mount_root"/[a-zA-Z]/*) die 'Windows drives break git and file permissions; use ~/wheelchair instead.';; esac
  fi
  if [ ! -d "${WHEELCHAIR_SYSTEMD_RUN_DIR:-/run/systemd/system}" ] || ! command -v systemctl >/dev/null 2>&1; then
    if [ "$wsl" = 1 ]; then die 'Enable systemd in /etc/wsl.conf:
[boot]
systemd=true
Then run wsl --shutdown and restart WSL.'; fi
    die "wheelchair's serving setup requires systemd on Linux."
  fi
fi
normalize_repo_url() {
  local url=$1
  while [ "${url%/}" != "$url" ]; do
    url=${url%/}
  done
  url=${url%.git}
  case $url in
    git@github.com:*) url=https://github.com/${url#git@github.com:} ;;
  esac
  printf '%s\n' "$url"
}

git_usable() {
  if [ "$platform" = Darwin ]; then
    xcode-select -p >/dev/null 2>&1 || return 1
  fi
  command -v git >/dev/null 2>&1 && git --version >/dev/null 2>&1
}

origin_check() {
  local origin=''
  if git_usable; then
    origin=$(git -C "$target_dir" remote get-url origin 2>/dev/null || true)
  fi
  if [ -z "$origin" ]; then
    origin=$(awk '/^[[:space:]]*\[remote "origin"\]/{inside=1;next} /^[[:space:]]*\[/{inside=0} inside && /^[[:space:]]*url[[:space:]]*=/{sub(/^[^=]*=[[:space:]]*/, ""); print; exit}' "$target_dir/.git/config" 2>/dev/null || true)
  fi
  [ "$(normalize_repo_url "$origin")" = "$(normalize_repo_url "$repo_url")" ] || die "Origin mismatch at $target_dir; pass --dir <other-path> or WHEELCHAIR_DIR=<other-path>."
}
if [ -e "$target_dir" ]; then
  [ ! -f "$target_dir/.git" ] || die 'Install from a canonical clone, not a linked worktree.'
  markers "$target_dir" || die "Not a wheelchair checkout: $target_dir; pass --dir <other-path> or WHEELCHAIR_DIR=<other-path>."
  [ "$auto" = 1 ] || origin_check
fi
# Step 2: Install missing dependencies, then verify the active tools.
node_version() {
  node -e 'process.stdout.write(process.versions.node)' 2>/dev/null || true
}

node_version_ok() {
  local v major
  v=$(node_version)
  case $v in
    ''|*[!0-9.]*) return 1 ;;
  esac
  major=${v%%.*}
  [ -n "$major" ] && [ "$major" -ge 20 ] 2>/dev/null
}

node_ok() {
  command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 || return 1
  node_version_ok
}

ts_app=${WHEELCHAIR_TAILSCALE_APP:-/Applications/Tailscale.app/Contents/MacOS/Tailscale}
ts_present() {
  command -v tailscale >/dev/null 2>&1 || { [ "$platform" = Darwin ] && [ -x "$ts_app" ]; }
}
missing_tools() {
  missing=''
  git_usable || missing="$missing git"
  for tool in curl tmux python3 gh; do command -v "$tool" >/dev/null 2>&1 || missing="$missing $tool"; done
  if ! command -v node >/dev/null 2>&1 || ! node_version_ok; then
    missing="$missing node (20+)"
  fi
  command -v npm >/dev/null 2>&1 || missing="$missing npm"
  ts_present || missing="$missing tailscale"
}
download() {
  [ -n "$tmp" ] || tmp=$(mktemp)
  curl -fsSL "$1" -o "$tmp"
  [ -s "$tmp" ] || die "Downloaded installer is empty: $1"
}
if [ "$platform" = Darwin ] && ! xcode-select -p >/dev/null 2>&1; then
  echo 'Xcode Command Line Tools are required.' >&2
  if has_tty; then xcode-select --install || true; fi
  die 'Re-run once Xcode Command Line Tools finish installing.'
fi
missing_tools
if [ -n "$missing" ]; then
  if [ "$platform" = Linux ]; then
    command -v apt-get >/dev/null 2>&1 || die "Missing tools:$missing. Install them manually; see README.md."
    packages='ca-certificates gnupg'
    git_usable || packages="$packages git"
    for tool in curl tmux python3; do command -v "$tool" >/dev/null 2>&1 || packages="$packages $tool"; done
    run_sudo apt-get update
    # Package names are fixed literals.
    # shellcheck disable=SC2086
    run_sudo apt-get install -y $packages
    if ! node_ok; then
      download "${WHEELCHAIR_NODESOURCE_URL:-https://deb.nodesource.com/setup_22.x}"
      run_sudo bash "$tmp"
      run_sudo apt-get install -y nodejs
    fi
    if ! command -v gh >/dev/null 2>&1; then
      download https://cli.github.com/packages/githubcli-archive-keyring.gpg
      run_sudo install -D -m 644 "$tmp" /etc/apt/keyrings/githubcli-archive-keyring.gpg
      arch=$(dpkg --print-architecture)
      printf 'deb [arch=%s signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main\n' "$arch" > "$tmp"
      run_sudo install -D -m 644 "$tmp" /etc/apt/sources.list.d/github-cli.list
      run_sudo apt-get update
      run_sudo apt-get install -y gh
    fi
    if ! ts_present; then
      download "${WHEELCHAIR_TAILSCALE_INSTALL_URL:-https://tailscale.com/install.sh}"
      run_sudo sh "$tmp"
    fi
  else
    if ! command -v brew >/dev/null 2>&1; then
      paths=${WHEELCHAIR_BREW_FALLBACK_PATHS-/opt/homebrew/bin/brew:/usr/local/bin/brew}
      oldifs=$IFS
      IFS=:
      for brew_path in $paths; do
        if [ -x "$brew_path" ]; then
          eval "$("$brew_path" shellenv)"
          break
        fi
      done
      IFS=$oldifs
    fi
    if ! command -v brew >/dev/null 2>&1; then
      if [ "${WHEELCHAIR_ARCH:-$(uname -m)}" = x86_64 ]; then die 'Homebrew automated installation requires Apple Silicon. Install Xcode Command Line Tools, Node 20+ from https://nodejs.org, Tailscale from https://tailscale.com/download/mac, tmux and gh directly, or install Homebrew manually and re-run.'; fi
      has_tty || die 'Install Homebrew from https://brew.sh and re-run.'
      download "${WHEELCHAIR_HOMEBREW_INSTALL_URL:-https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh}"
      run_interactive bash "$tmp"
      eval "$(/opt/homebrew/bin/brew shellenv)"
    fi
    packages=''
    git_usable || packages="$packages git"
    for tool in curl tmux python3 gh; do command -v "$tool" >/dev/null 2>&1 || packages="$packages $tool"; done
    if [ -n "$packages" ]; then
      # shellcheck disable=SC2086
      brew install $packages
    fi
    if ! node_ok; then
      if brew list --formula node >/dev/null 2>&1; then
        brew upgrade node || true
        node_ok || brew reinstall node
      else
        brew install node
      fi
    fi
    ts_present || brew install --cask tailscale
  fi
fi
if ! node_ok && command -v node >/dev/null 2>&1; then die "Active Node $(command -v node) version $(node_version) is too old or lacks npm; nvm, mise, or asdf may be ahead on PATH."; fi
missing_tools
[ -z "$missing" ] || die "Still missing required tools:$missing"
if [ "$platform" = Linux ]; then
  node_path=$(command -v node)
  node_physical=$(cd -P "$(dirname "$node_path")" && pwd -P)/$(basename "$node_path")
  # Follow symlinks using Python to resolve the executable itself.
  node_physical=$(python3 -c 'import os,sys; print(os.path.realpath(sys.argv[1]))' "$node_physical")
  case $node_path$node_physical in *[[:space:]]*) die "Node path contains whitespace: $node_path ($node_physical)";; esac
fi
# Step 3: Publish a completed clone, or reuse the checked-out tree.
if [ ! -e "$target_dir" ]; then
  mkdir -p "$(dirname "$target_dir")"
  stage=$(dirname "$target_dir")/.wheelchair-clone.$$
  if [ -n "${WHEELCHAIR_BRANCH:-}" ]; then
    git clone --branch "$WHEELCHAIR_BRANCH" "$repo_url" "$stage"
  else
    git clone "$repo_url" "$stage"
  fi
  mv "$stage" "$target_dir"
  stage=''
else
  [ "$auto" = 1 ] || origin_check
fi
# Step 4: Recover GitHub and Tailscale sign-ins when needed.
gh_host=github.com
case $repo_url in
  https://*/*)
    gh_host=${repo_url#https://}
    gh_host=${gh_host%%/*}
    ;;
  git@*:*)
    gh_host=${repo_url#git@}
    gh_host=${gh_host%%:*}
    ;;
  ssh://git@*/*)
    gh_host=${repo_url#ssh://git@}
    gh_host=${gh_host%%/*}
    ;;
esac

gh_authed() {
  if gh auth status --help 2>&1 | grep -q -- --active; then
    gh auth status --hostname "$gh_host" --active >/dev/null 2>&1
  else
    gh auth status --hostname "$gh_host" >/dev/null 2>&1
  fi
}
if ! gh_authed; then
  if has_tty; then
    echo 'Sign in to GitHub CLI so wheelchair can open pull requests:'
    run_interactive gh auth login --hostname "$gh_host" || true
  fi
  gh_authed || die "GitHub CLI is not signed in to $gh_host. Run 'gh auth login --hostname $gh_host', then re-run this installer."
fi
if command -v tailscale >/dev/null 2>&1; then
  ts=$(command -v tailscale)
else
  ts=$ts_app
fi
if [ "$platform" = Darwin ]; then
  app_bundle=${WHEELCHAIR_TAILSCALE_APP_BUNDLE:-/Applications/Tailscale.app}
  app_backed=0
  if [ -d "$app_bundle" ]; then
    if ! command -v tailscale >/dev/null 2>&1; then app_backed=1
    else
      ts_real=$(python3 -c 'import os,sys; print(os.path.realpath(sys.argv[1]))' "$ts")
      case $ts_real in *.app/*) app_backed=1;; *) if grep -Fq 'Tailscale.app/Contents/MacOS/Tailscale' "$ts" 2>/dev/null; then app_backed=1; fi;; esac
    fi
  fi
  [ "$app_backed" = 1 ] || die "The one-command installer requires the Tailscale Mac app and will keep stopping until its CLI is active. Run brew uninstall tailscale && brew install --cask tailscale. If intentionally using the formula, start tailscaled, run sudo tailscale up --operator=\"\$USER\", and run ./install.sh --serve directly in $target_dir."
fi
tailscale_ready() { local status_json
 status_json=$("$ts" status --json 2>/dev/null || true)
printf '%s' "$status_json" | python3 -c 'import json,sys
try:
 d=json.load(sys.stdin)
 ok=d.get("BackendState")=="Running" and bool(d.get("Self",{}).get("DNSName", "").rstrip("."))
except (ValueError,TypeError,AttributeError): ok=False
sys.exit(0 if ok else 1)' ; }
if ! tailscale_ready; then
  if [ "$platform" = Linux ]; then
    [ "$wsl" = 0 ] || echo 'Note (WSL2): make sure Tailscale on Windows is quit before signing in inside WSL2, or tailnet traffic will break.'
    systemctl is-active --quiet tailscaled || run_sudo systemctl enable --now tailscaled
    if has_tty; then
      echo 'Sign in to Tailscale so your phone and browser can reach wheelchair:'
      run_sudo "$ts" up || true
    fi
  elif has_tty; then
    open -a "${WHEELCHAIR_TAILSCALE_APP_BUNDLE:-Tailscale}" >/dev/null 2>&1 || true
    echo 'Sign in to the Tailscale menu bar app, then press Enter to continue:'
    run_interactive read -r _reply || true
  fi
  if ! tailscale_ready; then
    if [ "$platform" = Linux ]; then
      die 'Sign in with sudo tailscale up. Then re-run this installer.'
    else
      die 'Sign in to the Tailscale Mac app. Then re-run this installer.'
    fi
  fi
fi
# Step 5: Start the services and verify the serving decision.
cd "$target_dir"
run_interactive ./install.sh --serve
python3 - "$HOME/.cache/agent-graphs/.serving" <<'PY' || die 'Serving did not start: .serving must contain serve: true and a non-empty origin.'
import json,sys
try:
 with open(sys.argv[1]) as f: d=json.load(f)
 assert d.get('serve') is True and isinstance(d.get('origin'),str) and d['origin']
except (OSError,ValueError,AttributeError,AssertionError): sys.exit(1)
PY
if [ "$platform" = Linux ]; then
  systemctl --user is-active --quiet wheelchair-viewer.service || die 'wheelchair viewer service did not start.'
  systemctl --user is-active --quiet wheelchair-machine.service || die 'wheelchair machine service did not start.'
else
  launchctl print "gui/${WHEELCHAIR_EUID:-$(id -u)}/com.wheelchair.viewer" >/dev/null 2>&1 || die 'wheelchair viewer service did not start.'
  launchctl print "gui/${WHEELCHAIR_EUID:-$(id -u)}/com.wheelchair.machine" >/dev/null 2>&1 || die 'wheelchair machine service did not start.'
fi
echo 'If you skipped a tailscale serve prompt, run the printed tailscale serve commands so other devices can reach the app.'
