#!/usr/bin/env python3
# Polls a pull request using its URL, pushed commit, and window start time.
import json, os, subprocess, sys, time
def has_workflow_files(repo_dir):
    workflows_dir = os.path.join(repo_dir, '.github', 'workflows')
    try:
        return any(not name.startswith('.') and name.lower().endswith(('.yml', '.yaml')) and
                   os.path.isfile(os.path.join(workflows_dir, name))
                   for name in os.listdir(workflows_dir))
    except OSError:
        return False


def needs_empty_wait(mode, repo_dir, ci_seen, has_alias=True):
    if mode == 'wait':
        return True
    if mode == 'no-wait':
        return False
    return not has_alias or bool(ci_seen) or has_workflow_files(repo_dir)


args = sys.argv[1:]
mode, repo_dir, ci_seen, ci_seen_repos = 'wait', '.', False, set()
while args and args[0].startswith('-'):
    flag = args.pop(0)
    if flag == '--ci-seen':
        ci_seen = True
    elif flag in ('--no-checks-wait', '--repo-dir', '--ci-seen-repos'):
        if not args or args[0].startswith('--'):
            sys.exit(f'{flag} requires a value')
        value = args.pop(0)
        if flag == '--no-checks-wait':
            if value not in ('auto', 'wait', 'no-wait'):
                sys.exit('invalid --no-checks-wait value')
            mode = value
        elif flag == '--repo-dir':
            repo_dir = value
        else:
            ci_seen_repos = set(filter(None, value.split(',')))
    else:
        sys.exit(f'unknown flag: {flag}')
multi = len(args) >= 2 and '@' in args[1]
try:
    if multi:
        window_start = int(args[0])
        pairs = []
        for arg in args[1:]:
            parts = arg.split('@')
            if len(parts) not in (2, 3) or not all(parts):
                sys.exit('expected <window-start> <pr-url>@<pushed-commit>[@<alias>] ...')
            pairs.append((parts[0], parts[1], parts[2] if len(parts) == 3 else None))
    elif len(args) == 3:
        url, pushed, window_start = args[0], args[1], int(args[2])
    else:
        sys.exit('expected <pr-url> <pushed-commit> <window-start>')
except ValueError:
    sys.exit('invalid window start')
started = time.monotonic()
stopped = False
call_timeout = max(0.01, float(os.environ.get("WC_PR_WAIT_CALL_TIMEOUT", "30")))
while True:
    remaining = 600 - (time.monotonic() - started)
    if remaining <= 0:
        break
    if multi:
        if time.time() - window_start >= 1800:
            break
        all_ready = True
        for url, pushed, alias in pairs:
            remaining = min(600 - (time.monotonic() - started), 1800 - (time.time() - window_start))
            if remaining <= 0:
                all_ready = False
                break
            try:
                result = subprocess.run([os.environ.get('WC_GH') or 'gh', 'pr', 'view', url, '--json',
                    'state,mergeStateStatus,headRefOid,statusCheckRollup'],
                    capture_output=True, text=True, timeout=min(call_timeout, remaining))
                if result.returncode != 0:
                    all_ready = False
                    continue
                pr = json.loads(result.stdout)
                checks = pr.get('statusCheckRollup') or []
                failed = any((c.get('__typename') == 'CheckRun' and c.get('status') == 'COMPLETED'
                              and c.get('conclusion') not in ('SUCCESS', 'NEUTRAL', 'SKIPPED')) or
                             (c.get('__typename') == 'StatusContext' and c.get('state') in ('FAILURE', 'ERROR')) for c in checks)
                pending = any((c.get('__typename') == 'CheckRun' and c.get('status') != 'COMPLETED') or
                              (c.get('__typename') == 'StatusContext' and c.get('state') in ('PENDING', 'EXPECTED')) for c in checks)
                state, merge, head = pr['state'], pr['mergeStateStatus'], pr['headRefOid']
                reason = ('closed' if state == 'CLOSED' else
                          'head changed' if state == 'OPEN' and head != pushed else
                          'merged at another commit' if state == 'MERGED' and head != pushed else
                          'conflicts' if state == 'OPEN' and merge == 'DIRTY' else
                          'behind' if state == 'OPEN' and merge == 'BEHIND' else
                          'check failed' if state == 'OPEN' and failed else None)
                print(result.stdout, flush=True)
                if reason:
                    print(f'STOP: {url}: {reason}', flush=True)
                    stopped = True
                    break
                ready = state == 'MERGED' or (state == 'OPEN' and
                    merge in ('CLEAN', 'HAS_HOOKS', 'BLOCKED') and not failed and not pending and
                    (checks or not needs_empty_wait(mode, os.path.join(repo_dir, alias) if alias else repo_dir,
                                                    alias in ci_seen_repos, alias is not None) or
                     time.time() - window_start >= 300))
                all_ready = all_ready and bool(ready)
            except (OSError, subprocess.TimeoutExpired, ValueError, KeyError, TypeError):
                all_ready = False
        if stopped:
            break
        if all_ready:
            print('STOP: ready or merged', flush=True)
            stopped = True
            break
        remaining = min(600 - (time.monotonic() - started), 1800 - (time.time() - window_start))
        if remaining <= 0:
            break
        time.sleep(min(60, remaining))
        continue
    try:
        result = subprocess.run([os.environ.get('WC_GH') or 'gh', 'pr', 'view', url, '--json',
            'state,mergeStateStatus,headRefOid,statusCheckRollup'],
            capture_output=True, text=True, timeout=min(call_timeout, remaining))
    except (OSError, subprocess.TimeoutExpired):
        result = None
    if result and result.returncode == 0:
        try:
            pr = json.loads(result.stdout)
            checks = pr.get('statusCheckRollup') or []
            def failed(c):
                return (c.get('__typename') == 'CheckRun' and c.get('status') == 'COMPLETED'
                        and c.get('conclusion') not in ('SUCCESS', 'NEUTRAL', 'SKIPPED')) or (c.get('__typename') == 'StatusContext' and c.get('state') in ('FAILURE', 'ERROR'))
            def pending(c):
                return (c.get('__typename') == 'CheckRun' and c.get('status') != 'COMPLETED') or (c.get('__typename') == 'StatusContext' and c.get('state') in ('PENDING', 'EXPECTED'))
            state = pr['mergeStateStatus']
            ready = state in ('CLEAN', 'HAS_HOOKS', 'BLOCKED') and not any(failed(c) or pending(c) for c in checks)
            stop_reason = ('closed or merged' if pr['state'] != 'OPEN' else
                           'head changed' if pr['headRefOid'] != pushed else
                           'conflicts' if state == 'DIRTY' else
                           'behind' if state == 'BEHIND' else
                           'check failed' if any(failed(c) for c in checks) else
                           'ready' if ready and (checks or not needs_empty_wait(mode, repo_dir, ci_seen) or time.time() - window_start >= 300) else None)
            print(result.stdout, flush=True)
            if stop_reason:
                print(f'STOP: {stop_reason}', flush=True)
                stopped = True
                break
        except (ValueError, KeyError, TypeError):
            pass
    remaining = 600 - (time.monotonic() - started)
    if remaining <= 0:
        break
    time.sleep(min(60, remaining))
    if time.monotonic() - started >= 600:
        break

if not stopped:
    print('STOP: time limit', flush=True)
