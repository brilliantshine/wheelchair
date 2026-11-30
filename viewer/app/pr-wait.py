#!/usr/bin/env python3
# Polls a pull request using its URL, pushed commit, and window start time.
import json, os, subprocess, sys, time
multi = len(sys.argv) >= 3 and '@' in sys.argv[2]
if multi:
    window_start = int(sys.argv[1])
    pairs = [arg.rsplit('@', 1) for arg in sys.argv[2:]]
    if any(len(pair) != 2 or not all(pair) for pair in pairs):
        sys.exit('expected <window-start> <pr-url>@<pushed-commit> ...')
else:
    url, pushed, window_start = sys.argv[1], sys.argv[2], int(sys.argv[3])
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
        for url, pushed in pairs:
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
                    (merge in ('CLEAN', 'HAS_HOOKS') or (merge == 'BLOCKED' and not failed and not pending)) and
                    (checks or time.time() - window_start >= 300))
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
            ready = state in ('CLEAN', 'HAS_HOOKS') or (state == 'BLOCKED' and not any(failed(c) or pending(c) for c in checks))
            stop_reason = ('closed or merged' if pr['state'] != 'OPEN' else
                           'head changed' if pr['headRefOid'] != pushed else
                           'conflicts' if state == 'DIRTY' else
                           'behind' if state == 'BEHIND' else
                           'check failed' if any(failed(c) for c in checks) else
                           'ready' if ready and (checks or time.time() - window_start >= 300) else None)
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
