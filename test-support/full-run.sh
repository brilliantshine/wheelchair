#!/usr/bin/env bash
# Runs the full verification suite set and records logs and a commit summary.
# S2 of docs/plans/faster-full-runs/PLAN.md is the spec.

if [[ $# -ne 1 ]]; then
  printf 'usage: bash test-support/full-run.sh <log-dir>\n' >&2
  exit 2
fi

log_dir=$1
if [[ "$log_dir" != /* ]]; then
  log_dir="$PWD/$log_dir"
fi
mkdir -p "$log_dir"

script_dir=$(cd -- "$(dirname -- "$0")" && pwd)
repo_root=$(git -C "$script_dir" rev-parse --show-toplevel) || {
  printf 'full-run: cannot find repository root\n' >&2
  exit 2
}
cd "$repo_root" || {
  printf 'full-run: cannot enter repository root\n' >&2
  exit 2
}

if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
  printf 'full-run: refusing dirty tracked worktree\n' >&2
  exit 2
fi

rm -f "$log_dir/summary.txt"
export WHEELCHAIR_FULL_RUN=1
set -m
browser_pid=
current_pid=
stop_run() {
  trap - TERM HUP INT
  [[ -z $browser_pid ]] || kill -TERM -- "-$browser_pid" 2>/dev/null
  [[ -z $current_pid ]] || kill -TERM -- "-$current_pid" 2>/dev/null
  local deadline pid alive
  deadline=$((SECONDS + 45))
  while :; do
    alive=0
    for pid in "$browser_pid" "$current_pid"; do
      if [[ -n $pid ]] && kill -0 -- "-$pid" 2>/dev/null; then alive=1; fi
    done
    (( alive && SECONDS < deadline )) || break
    sleep 0.1
  done
  for pid in "$browser_pid" "$current_pid"; do
    if [[ -n $pid ]] && kill -0 -- "-$pid" 2>/dev/null; then kill -KILL -- "-$pid" 2>/dev/null; fi
  done
  deadline=$((SECONDS + 2))
  while :; do
    alive=0
    for pid in "$browser_pid" "$current_pid"; do
      if [[ -n $pid ]] && kill -0 -- "-$pid" 2>/dev/null; then alive=1; fi
    done
    (( alive && SECONDS < deadline )) || break
    sleep 0.1
  done
  exit 1
}
trap stop_run TERM HUP INT

lock_file="${WHEELCHAIR_FULL_RUN_LOCK:-/tmp/wheelchair-full-run.lock}"
lock_args=()
if command -v flock >/dev/null 2>&1; then
  mkdir -p "$(dirname "$lock_file")"
  exec 9>>"$lock_file"
  lock_args=(--lock-fd 9)
  if ! flock -n 9; then
    holder=$(cat "$lock_file")
    if [[ -n $holder ]]; then
      printf 'full-run: waiting for another full run to finish (%s)\n' "$holder" >&2
    else
      printf 'full-run: waiting for another full run to finish\n' >&2
    fi
    while ! flock -n 9; do
      sleep 0.5 &
      current_pid=$!
      wait "$current_pid"
      current_pid=
    done
  fi
fi
if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
  printf 'full-run: refusing dirty tracked worktree\n' >&2
  exit 2
fi
commit=$(git rev-parse HEAD)
if command -v flock >/dev/null 2>&1; then
  printf 'pid=%s commit=%s\n' "$$" "$commit" > "$lock_file"
fi
if [[ ${WHEELCHAIR_NODE_CONCURRENCY:-} =~ ^[1-9][0-9]*$ ]]; then
  node_concurrency=$WHEELCHAIR_NODE_CONCURRENCY
else
  node_concurrency=$(node "$script_dir/node-concurrency.js")
fi
export WHEELCHAIR_NODE_CONCURRENCY="$node_concurrency"

names=(viewer-browser viewer-node machine test-support sensitivity codex install sudo-helper secret-helper code-checks)
# Optional progress for a Wheelchair shell. The runner only sees counts.
report_suite_progress() {
  if [[ ${WHEELCHAIR_PROGRESS:-} == 1 ]]; then
    printf '::wheelchair-progress::suites %s %s\n' "$1" "${#names[@]}" >&2
  fi
}
report_suite_progress 0
results=()
times=()
all_pass=0

# Record the browser's elapsed time in its own job so it is measured at completion.
use_cache=0
if [[ ${WHEELCHAIR_NO_CACHE:-0} != 1 && -f "$script_dir/cached-run.js" ]]; then
  use_cache=1
fi
if (( use_cache )); then
  browser_cmd=(node "$script_dir/cached-run.js" --suite viewer-browser)
else
  browser_cmd=(npm --prefix viewer run test:browser)
fi
( start=$SECONDS
  node "$script_dir/supervised-run.js" --timeout-ms 3600000 --label viewer-browser --owner-pid "$$" "${lock_args[@]}" -- "${browser_cmd[@]}" < /dev/null > "$log_dir/viewer-browser.log" 2>&1
  result=$?
  printf '%s %s\n' "$result" "$((SECONDS - start))" > "$log_dir/.browser-result.$$"
) &
browser_pid=$!

run_suite() {
  local index=$1 name=$2 timeout_ms=$3 start result
  shift 3
  local extra_args=()
  if [[ $name == machine ]]; then
    extra_args=(--setup "$script_dir/machine-hooks-setup.sh" --finalize "$script_dir/machine-hooks-finalize.sh")
  fi
  start=$SECONDS
  node "$script_dir/supervised-run.js" --timeout-ms "$timeout_ms" --label "$name" --owner-pid "$$" "${lock_args[@]}" "${extra_args[@]}" -- "$@" < /dev/null > "$log_dir/$name.log" 2>&1 &
  current_pid=$!
  wait "$current_pid"
  result=$?
  current_pid=
  report_suite_progress "$index"
  results[$index]=$result
  times[$index]=$((SECONDS - start))
  printf '%s: exit %s seconds %s\n' "$name" "$result" "${times[$index]}"
  if [[ $result -ne 0 ]]; then all_pass=1; fi
}

helper_cmd() {
  local directory=$1
  printf 'python3 -m unittest discover -s "%s/test"; r1=$?; bash "%s/test/install-test.sh"; r2=$?; (( r1 != 0 )) && exit "$r1"; exit "$r2"' "$directory" "$directory"
}

run_cached_or() {
  local index=$1 name=$2 timeout_ms=$3
  shift 3
  if (( use_cache )); then
    local extra=()
    if [[ $name == viewer-node || $name == machine || $name == test-support ]]; then
      extra=(--concurrency "$node_concurrency")
    fi
    run_suite "$index" "$name" "$timeout_ms" node "$script_dir/cached-run.js" --suite "$name" "${extra[@]}"
  else
    run_suite "$index" "$name" "$timeout_ms" "$@"
  fi
}

run_cached_or 1 viewer-node 900000 node --test --test-concurrency="$node_concurrency" viewer/test/*.test.js
run_cached_or 2 machine 1200000 bash machine/test/run.sh
run_cached_or 3 test-support 600000 node --test --test-concurrency="$node_concurrency" test-support/test/*.test.js
run_cached_or 4 sensitivity 600000 bash machine/sensitivity/test/run.sh
run_cached_or 5 codex 600000 bash codex/test/run.sh
run_cached_or 6 install 600000 bash install/test/run.sh
run_cached_or 7 sudo-helper 600000 bash -c "$(helper_cmd sudo-helper)"
run_cached_or 8 secret-helper 600000 bash -c "$(helper_cmd secret-helper)"
run_suite 9 code-checks 300000 node "$script_dir/code-checks.js"
wait "$browser_pid"
browser_pid=
read -r browser_result browser_seconds < "$log_dir/.browser-result.$$" 2>/dev/null
rm -f "$log_dir/.browser-result.$$"
# A browser job killed before it recorded its result counts as a failure.
[[ $browser_result =~ ^[0-9]+$ ]] || browser_result=1
[[ $browser_seconds =~ ^[0-9]+$ ]] || browser_seconds=0
report_suite_progress "${#names[@]}"
results[0]=$browser_result
times[0]=$browser_seconds
printf 'viewer-browser: exit %s seconds %s\n' "$browser_result" "$browser_seconds"
if [[ $browser_result -ne 0 ]]; then all_pass=1; fi

printf 'commit %s\n' "$commit" > "$log_dir/summary.txt"
for i in "${!names[@]}"; do
  printf 'suite %s exit %s seconds %s\n' "${names[$i]}" "${results[$i]}" "${times[$i]}" >> "$log_dir/summary.txt"
done
exit "$all_pass"
