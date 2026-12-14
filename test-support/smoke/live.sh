#!/usr/bin/env bash
set -u

only=""
provider=""
args=("$@")
i=0
while [ $i -lt ${#args[@]} ]; do
  case "${args[$i]}" in
    --only)
      if [ $((i + 1)) -lt ${#args[@]} ]; then only="${args[$((i + 1))]}"; fi
      i=$((i + 2))
      ;;
    --provider)
      if [ $((i + 1)) -lt ${#args[@]} ]; then provider="${args[$((i + 1))]}"; fi
      i=$((i + 2))
      ;;
    *)
      i=$((i + 1))
      ;;
  esac
done

required=(tmux git)
if [ "$only" = "delivery" ]; then
  if [ -n "$provider" ]; then
    IFS=',' read -r -a plist <<< "$provider"
    for p in "${plist[@]}"; do
      case "$p" in
        claude) required+=(claude) ;;
        gpt) required+=(codex) ;;
        agy) required+=(agy) ;;
        kimi) required+=(kimi) ;;
      esac
    done
  fi
elif [[ ",$only," != *",delivery,"* ]]; then
  required+=(claude codex)
fi

for tool in "${required[@]}"; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    printf 'missing required tool: %s\n' "$tool" >&2
    exit 2
  fi
done
exec node "$(dirname "$0")/live.js" "$@"
