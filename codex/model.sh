#!/usr/bin/env bash
# Read and maintain wheelchair's local agent model pins.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec python3 -I - "$root" "${BASH_SOURCE[0]}" "$@" <<'PY'
import fcntl
import json
import os
import re
import sys
import tempfile

with open(os.environ.get("WHEELCHAIR_REGISTRY") or os.path.join(
        os.path.dirname(os.path.dirname(os.path.realpath(sys.argv[2]))), "connectors", "registry.json"), encoding="utf-8") as handle:
    TOOLS = json.load(handle)["tools"]
AGY = next((tool for tool in TOOLS if (tool.get("settings", {}).get("modelOptions") or {}).get("listedKey") == "agy_visible"), None)
AGY_PROVIDER = AGY["provider"] if AGY else None
PHYSICAL_PROVIDERS = tuple(tool["provider"] for tool in TOOLS)
PROVIDERS = PHYSICAL_PROVIDERS + ("gemini-third-party",)
SLOTS = ("light", "standard", "heavy", "critical", "lead", "sub-lead")
WORK_TIERS = ("light", "standard", "heavy", "critical")
DEFAULTS = {tool["provider"]: {slot: (pin["model"], pin.get("effort"))
            for slot, pin in tool["models"]["pins"].items()} for tool in TOOLS}
FORMATS = {tool["provider"]: re.compile(tool["models"]["format"]) for tool in TOOLS}
EFFORTS = {tool["provider"]: set(tool["models"]["efforts"]) for tool in TOOLS}
LABELS = {tool["provider"]: tool["label"] for tool in TOOLS}
DEFAULTS["gemini-third-party"] = {slot: ("none", None) for slot in ("light", "standard", "heavy", "critical", "lead")}
FORMATS["gemini-third-party"] = FORMATS[AGY_PROVIDER]
EFFORTS["gemini-third-party"] = EFFORTS[AGY_PROVIDER]
LABELS["gemini-third-party"] = LABELS[AGY_PROVIDER]
# model-script: GPT and Claude retain their tier aliases and discovery formats.
ALIASES = {"luna": "light", "terra": "standard", "sol": "heavy", "astra": "critical"}
CLAUDE_ALIASES = {"haiku": "light", "sonnet": "standard", "opus": "heavy"}
# model-script: GPT and Kimi discovery use these formats
VALUE = FORMATS["gpt"]
KIMI_VALUE = FORMATS["kimi"]


def value_ok(provider, model):
    return model == "none" or FORMATS[provider].fullmatch(model) is not None
# model-script: GPT discovery and tier commands retain their existing behavior.
MODEL = re.compile(r"^gpt-(\d+(?:\.\d+)*)-([a-z]+)$")
provider_usage = "|".join(PROVIDERS)
USAGE = (f"usage: model.sh <light|standard|heavy|critical> | <{provider_usage}> <slot> | "
         f"effort <{provider_usage}> <slot> | family claude <slot> | "
         "set [<provider> <slot> | <tier>] <model|none> [effort] | "
         "levels gemini <model> | agy-refresh | agy-catalog | agy-launch <model> [effort] | "
         "skip <model> | init | reset | check [--json] | show --json")


def paths():
    pins = os.environ.get("WHEELCHAIR_MODELS") or os.path.expanduser("~/.wheelchair/models")
    cache = os.environ.get("WHEELCHAIR_MODELS_CACHE") or os.path.join(
        os.environ.get("CODEX_HOME") or os.path.expanduser("~/.codex"), "models_cache.json")
    return pins, cache


# model-script: Claude tier aliases
def slot_for(provider, name):
    if name in SLOTS:
        return name
    if name in ALIASES:
        return ALIASES[name]
    if provider == "claude" and name in CLAUDE_ALIASES:
        return CLAUDE_ALIASES[name]
    return None


def blank_pins():
    return {**{provider: {} for provider in PROVIDERS}, "_catalog_names": {}}


PIN_MODEL = re.compile(r"[a-z0-9][a-z0-9._/:-]*")


# model-script: legacy GPT pin syntax
def parse_pins(text):
    pins, skipped, seen = blank_pins(), [], set()
    for raw in text.splitlines():
        line = raw.strip()
        if line.startswith("# catalog-name "):
            try:
                record = json.loads(line[len("# catalog-name "):])
                provider, slot, name = record["provider"], record["slot"], record["name"]
                if provider not in (AGY_PROVIDER, "gemini-third-party") or slot not in SLOTS or not isinstance(name, str):
                    return None
                pins["_catalog_names"][(provider, slot)] = name
            except (ValueError, KeyError, TypeError):
                return None
            continue
        if not line or line.startswith("#"):
            continue
        skip = re.fullmatch(r"skip\s*=\s*([a-z0-9][a-z0-9._-]*)", line)
        if skip is not None:
            if skip.group(1) == "none":
                return None
            skipped.append(skip.group(1))
            continue
        entry = re.fullmatch(
            r"(" + "|".join(map(re.escape, PROVIDERS)) + r")\.([a-z-]+)\s*=\s*(\S+?)(?:\s+@([a-z]+))?", line)
        if entry is not None:
            provider, raw_slot, model, effort = entry.groups()
            slot = slot_for(provider, raw_slot)
            if slot is None or PIN_MODEL.fullmatch(model) is None or not value_ok(provider, model):
                return None
            if model == "none":
                if effort is not None:
                    return None
            elif effort is not None and effort not in EFFORTS[provider]:
                return None
            key = provider, slot
            if key in seen:
                return None
            seen.add(key)
            pins[provider][slot] = model, effort
            continue
        legacy = re.fullmatch(r"([a-z]+)\s*=\s*([a-z0-9][a-z0-9._-]*)", line)
        if legacy is None:
            return None
        raw_slot, model = legacy.groups()
        slot = ALIASES.get(raw_slot, raw_slot if raw_slot in WORK_TIERS else None)
        key = "gpt", slot
        if slot is None or model == "none" or key in seen:
            return None
        seen.add(key)
        pins["gpt"][slot] = model, None
    return pins, skipped


def family(value):
    match = re.match(r"^(gemini|claude|gpt)(?:[-\s]|$)", value, re.I) if isinstance(value, str) else None
    return None if not match else match[1].lower()


def pool_for_model(model, row=None):
    if row is not None and "pool" in row:
        return row["pool"]
    if model.lower() == "auto":
        return None
    name = (row or {}).get("name") or (row or {}).get("label") or ""
    if re.match(r"^auto(?:\s|$)", name.strip(), re.I):
        return None
    a, b = family(model), family(name)
    if a and b and a != b:
        return None
    matched = a or b
    return "gemini" if matched == AGY_PROVIDER else "third-party" if matched else None


def read_source(path):
    try:
        with open(path, encoding="utf-8") as handle:
            parsed = parse_pins(handle.read())
    except FileNotFoundError:
        return blank_pins(), [], False
    except (OSError, UnicodeError):
        return blank_pins(), [], True
    if parsed is None:
        return blank_pins(), [], True
    return *parsed, False


def read_pins(path, cached_agy=False):
    split = path + ".v2"
    if os.path.exists(split):
        return read_source(split)
    pins, skipped, malformed = read_source(path)
    if malformed:
        return pins, skipped, malformed
    # Migrate the raw cells first, before resolving lead inheritance.
    listed = agy_models(path, "cached" if cached_agy else "demand")
    rows = {row["value"]: row for row in listed}
    for slot, (model, effort) in list(pins[AGY_PROVIDER].items()):
        normalized, _ = agy_normalize(model, effort, listed)
        if model != "none" and pool_for_model(normalized, rows.get(normalized)) == "third-party":
            pins[AGY_PROVIDER][slot] = ("none", None)
            pins["gemini-third-party"][slot] = (model, effort)
        elif slot == "sub-lead":
            # An explicit sub-lead must not inherit the other entry's lead.
            pins["gemini-third-party"][slot] = ("none", None)
    return pins, skipped, False


def cell_name(pins, provider, slot):
    if slot == "sub-lead" and slot not in pins[provider]:
        slot = "lead"
    return pins["_catalog_names"].get((provider, slot))


def cell(pins, provider, slot):
    if slot == "sub-lead" and slot not in pins[provider]:
        return cell(pins, provider, "lead")
    return pins[provider][slot] if slot in pins[provider] else DEFAULTS[provider][slot]


def rendered(pins, skipped):
    lines = ["# wheelchair model pins, split schema v2. Change with codex/model.sh.\n"]
    for provider in PROVIDERS:
        for slot in SLOTS:
            if slot not in pins[provider]:
                continue
            model, effort = pins[provider][slot]
            suffix = f" @{effort}" if model != "none" and effort else ""
            lines.append(f"{provider}.{slot} = {model}{suffix}\n")
    for (provider, slot), name in pins["_catalog_names"].items():
        lines.append("# catalog-name " + json.dumps({"provider": provider, "slot": slot, "name": name}, separators=(",", ":")) + "\n")
    lines.extend(f"skip = {model}\n" for model in skipped)
    return "".join(lines)


def atomic_write(path, text):
    directory = os.path.dirname(path) or "."
    os.makedirs(directory, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=".models.", dir=directory)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(text)
        os.replace(temporary, path)
    except BaseException:
        try:
            os.unlink(temporary)
        except OSError:
            pass
        raise


def locked_write(path, change):
    directory = os.path.dirname(path) or "."
    os.makedirs(directory, exist_ok=True)
    with open(os.path.join(directory, ".lock"), "a+", encoding="utf-8") as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        return change()


# model-script: GPT model discovery and heads-up
def model_parts(model):
    match = MODEL.match(model)
    return None if match is None else (tuple(int(part) for part in match.group(1).split(".")), match.group(2))


def compare_versions(left, right):
    for index in range(max(len(left), len(right))):
        a = left[index] if index < len(left) else 0
        b = right[index] if index < len(right) else 0
        if a != b:
            return 1 if a > b else -1
    return 0


def newer_first(models):
    width = max((len(model_parts(model)[0]) for model in models), default=0)
    return sorted(models, key=lambda model: (
        model_parts(model)[0] + (0,) * (width - len(model_parts(model)[0])), model), reverse=True)


def visible_models(cache_path):
    try:
        with open(cache_path, encoding="utf-8") as handle:
            cache = json.load(handle)
    except (OSError, UnicodeError, ValueError, RecursionError):
        return []
    if not isinstance(cache, dict) or not isinstance(cache.get("models"), list):
        return []
    models, seen = [], set()
    for entry in cache["models"]:
        if not isinstance(entry, dict) or not isinstance(entry.get("slug"), str) or not isinstance(entry.get("visibility"), str):
            return []
        model = entry["slug"]
        if entry["visibility"] == "list" and model_parts(model) is not None and model not in seen:
            models.append(model)
            seen.add(model)
    return newer_first(models)


def listed_models(cache_path):
    try:
        with open(cache_path, encoding="utf-8") as handle:
            cache = json.load(handle)
    except (OSError, UnicodeError, ValueError, RecursionError):
        return []
    if not isinstance(cache, dict) or not isinstance(cache.get("models"), list):
        return []
    parsed, other, seen = [], [], set()
    for entry in cache["models"]:
        if not isinstance(entry, dict) or not isinstance(entry.get("slug"), str) or not isinstance(entry.get("visibility"), str):
            return []
        model = entry["slug"]
        if entry["visibility"] != "list" or not VALUE.match(model) or model in seen:
            continue
        seen.add(model)
        (parsed if model_parts(model) is not None else other).append(model)
    return newer_first(parsed) + other


# model-script: Kimi model discovery
def kimi_config(text):
    """Model tables of Kimi Code's config: tomllib when present, else a plain scan (Python < 3.11)."""
    try:
        import tomllib
    except ImportError:
        models, current = {}, None
        for line in text.splitlines():
            line = line.strip()
            if line.startswith("["):
                match = re.fullmatch(r'\[\s*models\s*\.\s*"([^"\\]*)"\s*\]\s*(?:#.*)?', line)
                current = match.group(1) if match else None
                if current is not None:
                    models.setdefault(current, {})
            elif current is not None:
                match = re.fullmatch(r'display_name\s*=\s*"([^"\\]*)"\s*(?:#.*)?', line)
                if match:
                    models[current]["display_name"] = match.group(1)
        return {"models": models}
    return tomllib.loads(text)


def kimi_models():
    """The model aliases in Kimi Code's config, as [{value, label}], or [] when unreadable."""
    path = os.environ.get("WHEELCHAIR_KIMI_CONFIG") or os.path.expanduser("~/.kimi-code/config.toml")
    try:
        with open(path, encoding="utf-8") as handle:
            config = kimi_config(handle.read())
    except Exception:
        return []
    models = config.get("models") if isinstance(config, dict) else None
    if not isinstance(models, dict):
        return []
    listed = []
    for alias, entry in models.items():
        # Only aliases a pin can hold: fullmatch (no trailing newline), and never the "none" marker.
        if not isinstance(alias, str) or alias == "none" or not KIMI_VALUE.fullmatch(alias):
            continue
        name = entry.get("display_name") if isinstance(entry, dict) else None
        label = f"{name} ({alias})" if isinstance(name, str) and name.strip() else alias
        listed.append({"value": alias, "label": label})
    return listed


# model-script: Antigravity model discovery
AGY_TTL = 30
LEVELS = ("low", "medium", "high", "xhigh", "max")


def agy_valid(models):
    return [o for o in models if isinstance(o, dict) and isinstance(o.get("value"), str) and isinstance(o.get("label"), str)
            and o["value"] != "none" and FORMATS[AGY["provider"]].fullmatch(o["value"])
            and ("efforts" not in o or (isinstance(o["efforts"], list) and all(e in LEVELS for e in o["efforts"])))]


def agy_parse(text):
    entries, seen, groups = [], set(), {}
    for line in text.splitlines():
        model, _, name = line.partition("\t")
        model, name = model.strip(), name.strip()
        if model == "none" or model in seen or not FORMATS[AGY["provider"]].fullmatch(model):
            continue
        seen.add(model)
        match = re.fullmatch(r"(.+)-(low|medium|high|xhigh|max)", model)
        named = re.fullmatch(r"(.*) \((low|medium|high|xhigh|max)\)", name, re.I)
        group = None
        if match and named and match[2] == named[2].lower() and match[1] != "none" and FORMATS[AGY["provider"]].fullmatch(match[1]):
            group = match[1]
            groups.setdefault(group, []).append((match[2], named[1]))
        entries.append((model, name, group))
    result, emitted, values = [], set(), set()
    for model, name, group in entries:
        if group and len(groups[group]) >= 2:
            if group in emitted:
                continue
            emitted.add(group)
            if group in values:
                continue
            values.add(group)
            levels = [level for level in LEVELS if any(e == level for e, _ in groups[group])]
            result.append({"value": group, "label": f"{groups[group][0][1]} · {group}", "efforts": levels})
        else:
            if model in values:
                continue
            values.add(model)
            result.append({"value": model, "label": f"{name} · {model}" if name else model, "efforts": []})
    for row in result:
        pool = pool_for_model(row["value"], row)
        if row["value"] in groups and len(groups[row["value"]]) >= 2:
            pools = {pool_for_model(row["value"], {"name": name}) for _, name in groups[row["value"]]}
            if len(pools) != 1:
                pool = None
        row["pool"] = pool
    return result


def agy_cache(pin_path):
    path = os.path.join(os.path.dirname(os.path.abspath(pin_path)), "agy-models.json")
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
        if isinstance(data, dict) and isinstance(data.get("models"), list) and isinstance(data.get("at"), (int, float)):
            data["models"] = agy_valid(data["models"])
            return path, data
    except Exception:
        pass
    return path, None


def agy_models(pin_path, mode="demand", model=None, effort=None, timeout=10):
    import shutil
    import subprocess
    import time
    if AGY is None:
        return {"state": "unknown", "models": []} if mode == "catalog" else []
    path, cached = agy_cache(pin_path)
    failure_path = path + ".failed"

    def assess(cached):
        now = time.time()
        listed = cached["models"] if cached else []
        age = now - cached["at"] if cached else float("inf")
        complete = bool(cached) and all("efforts" in entry for entry in listed)
        refresh = not complete or (mode in ("show", "catalog") and not 0 <= age < AGY_TTL)
        if mode == "refresh" and complete:
            refresh = age > 3600
        if mode == "launch" and complete:
            normalized, requested = agy_normalize(model, effort, listed)
            entry = next((e for e in listed if e["value"] == normalized), None)
            refresh = age > 3600 or (age > 30 and (entry is None or (requested and requested not in entry.get("efforts", []))))
        return listed, refresh

    def answer(cached, known):
        listed = cached["models"] if cached else []
        # Reclassify old cache rows as well; conflicting and Auto rows are not choices.
        rows = []
        for row in listed:
            row = dict(row)
            pool = pool_for_model(row["value"], row)
            if pool:
                row["pool"] = pool
            rows.append(row)
        if mode == "catalog":
            return {"state": "known" if known else "unknown", "models": [r for r in rows if r.get("pool")] if known else []}
        return rows

    if mode == "cached":
        return answer(cached, bool(cached))

    listed, refresh = assess(cached)
    if not refresh:
        return answer(cached, True)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    # Separate discovery lock from the pin writer; bounded wait coalesces simultaneous callers.
    try:
        with open(path + ".lock", "a+", encoding="utf-8") as lock:
            deadline = time.monotonic() + timeout + 1
            while True:
                try:
                    fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    if time.monotonic() >= deadline:
                        return answer(cached, False)
                    time.sleep(0.05)
            _, cached = agy_cache(pin_path)
            listed, refresh = assess(cached)
            if not refresh:
                return answer(cached, True)
            failed_at = cached.get("failed_at") if cached else None
            if failed_at is None:
                try:
                    with open(failure_path, encoding="utf-8") as handle:
                        failed_at = float(handle.read())
                except (OSError, ValueError):
                    pass
            if isinstance(failed_at, (int, float)) and 0 <= time.time() - failed_at < 60:
                return answer(cached, False)
            name = AGY["install"]["binary"]
            binary = os.environ.get("WHEELCHAIR_AGY", shutil.which(name) or os.path.expanduser(f"~/.local/bin/{name}"))
            if not binary or not os.path.isfile(binary) or not os.access(binary, os.X_OK):
                return answer(cached, False)
            success, fresh = False, []
            try:
                run = subprocess.run([binary, "models"], capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL)
                if run.returncode == 0:
                    fresh, success = agy_parse(run.stdout), True
            except (OSError, subprocess.SubprocessError):
                pass
            if success:
                cached = {"at": time.time(), "models": fresh}
                atomic_write(path, json.dumps(cached) + "\n")
                try:
                    os.unlink(failure_path)
                except FileNotFoundError:
                    pass
                return answer(cached, True)
            if cached:
                cached["failed_at"] = time.time()
                atomic_write(path, json.dumps(cached) + "\n")
            else:
                atomic_write(failure_path, str(time.time()) + "\n")
            return answer(cached, False)
    except OSError:
        return answer(cached, False)


def agy_normalize(model, effort, listed):
    match = re.fullmatch(r"(.+)-(low|medium|high|xhigh|max)", model)
    if match and any(e["value"] == match[1] and len(e.get("efforts", [])) >= 2 for e in listed):
        return match[1], effort or match[2]
    return model, effort


def agy_fix(model, effort, listed):
    model, effort = agy_normalize(model, effort, listed)
    entry = next((e for e in listed if e["value"] == model), None)
    if effort and entry is not None and "efforts" in entry:
        levels = entry["efforts"]
        if not levels:
            effort = None
        elif effort not in levels and effort in LEVELS:
            below = [e for e in levels if LEVELS.index(e) <= LEVELS.index(effort)]
            effort = max(below, key=LEVELS.index) if below else min(levels, key=LEVELS.index)
    return model, effort


# model-script: GPT heads-up workflow
def heads_up_events(pin_path, cache_path):
    pins, skipped, malformed = read_pins(pin_path)
    events = []
    if malformed:
        events.append({"kind": "malformed", "tier": None, "model": None, "current": None})
        pins, skipped = blank_pins(), []
    visible, skipped = visible_models(cache_path), set(skipped)
    active = {slot: cell(pins, "gpt", slot)[0] for slot in WORK_TIERS}
    active = {slot: model for slot, model in active.items() if model != "none"}
    pinned = set(active.values())
    candidates = [model for model in visible if model not in skipped and model not in pinned]
    # Disabled cells do not get a heads-up of their own, but their shipped family
    # remains claimed so a newer member is not reintroduced as a tierless model.
    words = {slot: (model_parts(model) or model_parts(DEFAULTS["gpt"][slot][0]))[1] for slot, model in active.items()}
    claimed_families = set(words.values())
    for slot in WORK_TIERS:
        if slot not in active:
            fallback = model_parts(DEFAULTS["gpt"][slot][0])
            if fallback is not None:
                claimed_families.add(fallback[1])
    for slot, current in active.items():
        parsed = model_parts(current)
        family = words[slot]
        family_candidates = [model for model in candidates if model_parts(model)[1] == family]
        if parsed is None:
            available = [model for model in visible if model not in pinned and model_parts(model)[1] == family]
            if available and available[0] not in skipped:
                events.append({"kind": "available", "tier": slot, "model": available[0], "current": current})
            continue
        newer = [model for model in family_candidates
                 if compare_versions(model_parts(model)[0], parsed[0]) > 0]
        if newer:
            events.append({"kind": "newer", "tier": slot, "model": newer_first(newer)[0], "current": current})
    for model in newer_first([model for model in candidates if model_parts(model)[1] not in claimed_families]):
        events.append({"kind": "tierless", "tier": None, "model": model, "current": None})
    return events


def print_heads_up(root, pin_path, cache_path):
    command, tierless = os.path.join(root, "codex", "model.sh"), 0
    for event in heads_up_events(pin_path, cache_path):
        kind, tier, model, current = event["kind"], event["tier"], event["model"], event["current"]
        if kind == "malformed":
            print(f"heads-up: {pin_path} is malformed, so every GPT lane is using the shipped defaults. Fix or delete it")
        elif kind == "newer":
            print(f"heads-up: {model} is newer than {tier.title()}'s {current}. Switch: {command} set gpt {tier} {model} (or {command} skip {model})")
        elif kind == "available":
            print(f"heads-up: {model} is available for {tier.title()}, which is pinned to {current}. Switch: {command} set gpt {tier} {model} (or {command} skip {model})")
        elif tierless < 3:
            print(f"heads-up: {model} is available and matches no tier. Pin it: {command} set gpt <tier> {model} (or {command} skip {model})")
            tierless += 1
        else:
            tierless += 1
    if tierless > 3:
        print(f"heads-up: and {tierless - 3} more that match no tier")


def die_usage():
    print(USAGE, file=sys.stderr)
    raise SystemExit(2)


def read_cell(path, provider, slot):
    pins, _, malformed = read_pins(path)
    if malformed:
        print(f"model: {path} is malformed; using shipped defaults", file=sys.stderr)
        pins = blank_pins()
    return cell(pins, provider, slot)


def write(path, change):
    try:
        locked_write(path, change)
    except OSError as error:
        print(f"model: cannot write pins: {error}", file=sys.stderr)
        raise SystemExit(1)


def write_pin(path, provider, slot, model, effort, catalog_name=None, cached_agy=False):
    def change():
        pins, skipped, malformed = read_pins(path, cached_agy=cached_agy)
        if malformed:
            print("model: malformed pins file", file=sys.stderr)
            raise SystemExit(1)
        pins[provider][slot] = model, effort
        pins["_catalog_names"].pop ( (provider, slot), None)
        if catalog_name:
            pins["_catalog_names"][(provider, slot)] = catalog_name
        atomic_write(path + ".v2", rendered(pins, [item for item in skipped if item != model]))
    write(path, change)


# model-script: GPT and Claude workflows and GPT/Kimi discovery
def main(root, argv):
    pin_path, cache_path = paths()
    if len(argv) == 1 and (slot := slot_for("gpt", argv[0])) in WORK_TIERS:
        model, _ = read_cell(pin_path, "gpt", slot)
        if model == "none":
            print(f"gpt is not used at {slot}", file=sys.stderr)
            raise SystemExit(3)
        print(model)
        return
    if len(argv) == 2 and argv[0] in PROVIDERS and (slot := slot_for(argv[0], argv[1])) is not None:
        model, effort = read_cell(pin_path, argv[0], slot)
        pins, _, _ = read_pins(pin_path)
        if argv[0] in (AGY_PROVIDER, "gemini-third-party"):
            model, effort = agy_normalize(model, effort, agy_models(pin_path))
        if argv[0] in (AGY_PROVIDER, "gemini-third-party") and model != "none":
            row = next((e for e in agy_models(pin_path) if e["value"] == model), None)
            if pool_for_model(model, row or {"name": cell_name(pins, argv[0], slot)}) != ("gemini" if argv[0] == AGY_PROVIDER else "third-party"):
                print(f"{argv[0]} model at {slot} has an unresolved family", file=sys.stderr)
                raise SystemExit(3)
        if model == "none":
            print(f"{argv[0]} is not used at {slot}", file=sys.stderr)
            raise SystemExit(3)
        print(model)
        return
    if len(argv) == 3 and argv[0] == "effort" and argv[1] in PROVIDERS and (slot := slot_for(argv[1], argv[2])) is not None:
        model, effort = read_cell(pin_path, argv[1], slot)
        if argv[1] in (AGY_PROVIDER, "gemini-third-party"):
            model, effort = agy_normalize(model, effort, agy_models(pin_path))
        if model != "none" and effort:
            print(effort)
        return
    if len(argv) == 3 and argv[:2] == ["family", "claude"] and (slot := slot_for("claude", argv[2])) is not None:
        model, _ = read_cell(pin_path, "claude", slot)
        for family in ("haiku", "sonnet", "opus", "fable"):
            if model != "none" and family in model:
                print(family)
                return
        print(f"claude has no family at {slot}", file=sys.stderr)
        raise SystemExit(3)
    if len(argv) == 3 and argv[0] == "levels" and argv[1] == AGY_PROVIDER:
        listed = agy_models(pin_path)
        entry = next((e for e in listed if e["value"] == argv[2]), None)
        if entry is None or "efforts" not in entry:
            raise SystemExit(4)
        for level in LEVELS:
            if level in entry["efforts"]:
                print(level)
        return
    if argv == ["agy-catalog"]:
        print(json.dumps(agy_models(pin_path, "catalog"), separators=(",", ":")))
        return
    if argv == ["agy-refresh"]:
        agy_models(pin_path, "refresh")
        return
    if len(argv) in (2, 3) and argv[0] == "agy-launch" and (len(argv) == 2 or argv[2] in LEVELS):
        model, effort = argv[1], argv[2] if len(argv) == 3 else None
        listed = agy_models(pin_path, "launch", model, effort, timeout=5)
        model, effort = agy_fix(model, effort, listed)
        print(f"{model}\t{effort or ''}")
        return
    if argv == ["init"]:
        write(pin_path, lambda: None if os.path.exists(pin_path + ".v2") else atomic_write(pin_path + ".v2", rendered(*read_pins(pin_path)[:2])) if not read_pins(pin_path)[2] else None)
        return
    if argv == ["reset"]:
        write(pin_path, lambda: atomic_write(pin_path + ".v2", rendered(blank_pins(), [])))
        return
    if argv in (["check"], ["check", "--json"]):
        try:
            if len(argv) == 2:
                print(json.dumps(heads_up_events(pin_path, cache_path), separators=(",", ":")))
            else:
                print_heads_up(root, pin_path, cache_path)
        except Exception:
            if len(argv) == 2:
                print("[]")
        return
    if argv in (["show", "--json"], ["show", "--json", "--cached-agy"]):
        cached_agy = len(argv) == 3
        pins, _, malformed = read_pins(pin_path, cached_agy=cached_agy)
        if malformed:
            pins = blank_pins()
        listed = agy_models(pin_path, "cached" if cached_agy else "show")
        result = {provider: {} for provider in PROVIDERS}
        for provider in PROVIDERS:
            for slot in SLOTS:
                model, effort = cell(pins, provider, slot)
                unresolved = False
                if provider in (AGY_PROVIDER, "gemini-third-party") and model != "none":
                    normalized, _ = agy_normalize(model, effort, listed)
                    row = next((e for e in listed if e["value"] == normalized), None)
                    saved_name = cell_name(pins, provider, slot)
                    unresolved = pool_for_model(normalized, row or {"name": saved_name}) != ("gemini" if provider == AGY_PROVIDER else "third-party")
                    if not unresolved:
                        model, effort = agy_fix(model, effort, listed)
                result[provider][slot] = None if model == "none" else {
                    "model": model, "effort": effort}
                if unresolved:
                    result[provider][slot]["unresolved"] = True
        result["malformed"], result["visible"] = malformed, listed_models(cache_path)
        result["kimi_visible"] = kimi_models()
        result["agy_visible"] = listed
        print(json.dumps(result, separators=(",", ":")))
        return
    if len(argv) == 3 and argv[0] == "set" and (slot := slot_for("gpt", argv[1])) in WORK_TIERS:
        model = argv[2]
        if not VALUE.match(model):
            die_usage()
        write_pin(pin_path, "gpt", slot, model, None)
        return
    catalog_name = None
    cached_agy = False
    while argv and argv[0] == "set":
        if len(argv) >= 2 and argv[-2] == "--catalog-name" and catalog_name is None:
            catalog_name, argv = argv[-1], argv[:-2]
        elif argv[-1] == "--cached-agy" and not cached_agy:
            cached_agy, argv = True, argv[:-1]
        else:
            break
    if len(argv) in (4, 5) and argv[0] == "set" and argv[1] in PROVIDERS:
        _, provider, raw_slot, model, *tail = argv
        slot = slot_for(provider, raw_slot)
        effort = tail[0] if tail else None
        if not EFFORTS[provider] and effort is not None:
            print(f"{LABELS[provider]} has no effort setting", file=sys.stderr)
            sys.exit(2)
        if provider == "gpt" and effort is not None and effort not in EFFORTS[provider]:
            # model-script: GPT effort wording
            print("GPT effort must be one of: low, medium, high, xhigh", file=sys.stderr)
            die_usage()
        if (slot is None or (model != "none" and PIN_MODEL.fullmatch(model) is None) or not value_ok(provider, model)
                or (model == "none" and effort is not None)
                or (effort is not None and effort not in EFFORTS[provider])):
            die_usage()
        if catalog_name is not None and (provider not in (AGY_PROVIDER, "gemini-third-party") or model == "none" or not catalog_name.strip()):
            die_usage()
        if provider in (AGY_PROVIDER, "gemini-third-party") and model != "none":
            listed = agy_models(pin_path, "cached" if cached_agy else "demand")
            row = next((e for e in listed if e["value"] == model), None)
            supplied = {"name": catalog_name} if catalog_name is not None else None
            if supplied and pool_for_model(model, supplied) != ("gemini" if provider == AGY_PROVIDER else "third-party"):
                print("model: catalog name conflicts with this Antigravity pool", file=sys.stderr)
                raise SystemExit(2)
            if row and supplied and pool_for_model(model, row) != pool_for_model(model, supplied):
                print("model: catalog name conflicts with local discovery", file=sys.stderr)
                raise SystemExit(2)
            if pool_for_model(model, row or supplied) != ("gemini" if provider == AGY_PROVIDER else "third-party"):
                print("model: model does not belong to this Antigravity pool", file=sys.stderr)
                raise SystemExit(2)
        write_pin(pin_path, provider, slot, model, effort, catalog_name, cached_agy=cached_agy)
        return
    if len(argv) == 2 and argv[0] == "skip" and VALUE.match(argv[1]) and argv[1] != "none":
        model = argv[1]
        def skip():
            pins, skipped, malformed = read_pins(pin_path)
            if malformed:
                print("model: malformed pins file", file=sys.stderr)
                raise SystemExit(1)
            if model not in skipped:
                skipped.append(model)
            atomic_write(pin_path + ".v2", rendered(pins, skipped))
        write(pin_path, skip)
        return
    die_usage()


main(sys.argv[1], sys.argv[3:])
PY
