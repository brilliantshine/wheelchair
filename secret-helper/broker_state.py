"""Thread-safe broker state machine: durable tools, in-memory grants, requests, tombstones, receipts, and owner sessions."""

import json
import os
import secrets
import tempfile
import threading
import time
import uuid

from broker_schema import (
    ValidationError,
    is_valid_uuid,
    validate_and_build_request,
    validate_header_safe_secret,
    validate_proposal,
)
from broker_security import load_owner_verifier, verify_owner_credential


CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
MAX_REQUEST_TTL_MS = 3600 * 1000
GRANT_TTL_MS = 8 * 3600 * 1000
RECEIPT_TTL_MS = 9 * 3600 * 1000
MAX_CLOCK_DRIFT_MS = 60 * 1000
SESSION_IDLE_MS = 15 * 60 * 1000
SESSION_ABS_MS = 3600 * 1000
LOGIN_MAX_FAILURES = 5
LOGIN_LOCKOUT_MS = 60 * 1000
MAX_EPOCH_MS = 8_640_000_000_000_000

MAX_PROPOSALS = 256
MAX_ATTEMPTS = 1024
MAX_SESSIONS = 128
MAX_LOGIN_TRACKED_IPS = 1024
MAX_ADMISSIONS = 4096
MAX_RECEIPTS = 4096


class BrokerError(Exception):
    """Generic broker error with optional HTTP status code and extra fields."""

    def __init__(self, message, status=400, extra=None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.extra = extra or {}


class BrokerState:
    def __init__(self, config, *, time_fn=None, monotonic_fn=None, gate_check_fn=None):
        self.config = config
        self.state_dir = config["state_dir"]
        self.machine_name = config["machine_name"]
        self._time_fn = time_fn or time.time
        self._mono_fn = monotonic_fn or time.monotonic_ns
        self._gate_check_fn = gate_check_fn

        self.lock = threading.RLock()
        self.instance = str(uuid.uuid4())
        self.unhealthy_reason = None

        self._boot_wall_ms = self._now_ms_raw()
        if self._boot_wall_ms <= 0 or self._boot_wall_ms > MAX_EPOCH_MS:
            raise BrokerError("system clock out of valid epoch bounds", status=503)
        self._boot_mono_ns = self._mono_fn()

        self._owner_verifier = load_owner_verifier(self.state_dir)
        self._tools = self._load_tools()

        # In-memory only:
        self._proposals = {}       # proposal_id -> dict
        self._admissions = {}      # admission_id -> dict
        self._code_index = {}      # code -> admission_id
        self._tombstones = {}      # admission_id -> {state, expires_at_ms, mono_expires_ns}
        self._grants = {}          # tool_id -> {grant_id, revision, secret, expires_at, mono_expires_ns}
        self._attempts = {}        # attempt_id -> dict
        self._receipts = {}        # attempt_id -> dict (retained 9h)
        self._sessions = {}        # token -> {created_at, last_used, mono_created, mono_last, generation}
        self._login_failures = {}  # client_ip -> {count, locked_until_mono_ns}
        self._inflight = {}        # grant_id -> set of abort callbacks/events

    def _now_ms_raw(self):
        return int(self._time_fn() * 1000)

    def _now(self):
        """Return (now_ms, mono_ns) after verifying wall/monotonic clock consistency and security gates."""
        now_ms = self._now_ms_raw()
        mono_ns = self._mono_fn()
        if now_ms <= 0 or now_ms > MAX_EPOCH_MS:
            self.unhealthy_reason = "system clock out of valid epoch bounds"
            self.clear_secrets_and_abort()
            raise BrokerError("broker unhealthy: system clock out of valid epoch bounds", status=503)
        wall_elapsed = now_ms - self._boot_wall_ms
        mono_elapsed = (mono_ns - self._boot_mono_ns) // 1_000_000
        if abs(wall_elapsed - mono_elapsed) > MAX_CLOCK_DRIFT_MS:
            # Re-sample once in case the thread was preempted or a fake clock advanced between reads.
            now_ms = self._now_ms_raw()
            mono_ns = self._mono_fn()
            wall_elapsed = now_ms - self._boot_wall_ms
            mono_elapsed = (mono_ns - self._boot_mono_ns) // 1_000_000
            if abs(wall_elapsed - mono_elapsed) > MAX_CLOCK_DRIFT_MS:
                self.unhealthy_reason = "unsafe clock change detected"
                self.clear_secrets_and_abort()
                raise BrokerError("broker unhealthy: unsafe clock change detected", status=503)
        if self._gate_check_fn is not None:
            gate_err = self._gate_check_fn(now_ms)
            if gate_err:
                self.unhealthy_reason = gate_err
        if self.unhealthy_reason:
            raise BrokerError(f"broker unhealthy: {self.unhealthy_reason}", status=503)
        return now_ms, mono_ns

    def set_unhealthy(self, reason):
        with self.lock:
            self.unhealthy_reason = reason

    def clear_secrets_and_abort(self):
        """Clear all in-memory grants, sessions, and abort in-flight upstream calls."""
        with self.lock:
            for grant_id in list(self._inflight.keys()):
                self._abort_grant_inflight(grant_id)
            self._grants.clear()
            self._sessions.clear()

    def _abort_grant_inflight(self, grant_id):
        callbacks = self._inflight.pop(grant_id, set())
        for cb in callbacks:
            try:
                cb()
            except Exception:
                pass

    def _tools_path(self):
        return os.path.join(self.state_dir, "tools.json")

    def _load_tools(self):
        path = self._tools_path()
        if not os.path.exists(path):
            return {}
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("tools"), dict):
            raise BrokerError("corrupt tools.json store", status=500)
        return data["tools"]

    def _save_tools(self, tools_map=None):
        os.makedirs(self.state_dir, mode=0o700, exist_ok=True)
        path = self._tools_path()
        payload = {"version": 1, "tools": self._tools if tools_map is None else tools_map}
        fd, tmp = tempfile.mkstemp(prefix=".tools.", suffix=".tmp", dir=self.state_dir)
        try:
            os.chmod(tmp, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(payload, fh, indent=2)
                fh.write("\n")
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp, path)
        except Exception:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise

    def _refresh_owner_verifier(self):
        latest = load_owner_verifier(self.state_dir)
        if latest["generation"] != self._owner_verifier["generation"]:
            self._owner_verifier = latest
            self._sessions.clear()
        return self._owner_verifier

    def sweep(self):
        """Run bounded housekeeping under the state lock using wall and monotonic deadlines."""
        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)

    def _sweep(self, now_ms, mono_ns):
        # Expire grants
        for tool_id, grant in list(self._grants.items()):
            if now_ms >= grant["expires_at"] or mono_ns >= grant["mono_expires_ns"]:
                self._abort_grant_inflight(grant["grant_id"])
                del self._grants[tool_id]

        # Expire pending admissions and prune old terminal admissions/receipts/tombstones
        for adm_id, adm in list(self._admissions.items()):
            if adm["state"] == "pending" and (now_ms >= adm["deadline"] or mono_ns >= adm["mono_deadline_ns"]):
                adm["state"] = "expired"
                adm["completed_at"] = now_ms
                adm["retain_until_ms"] = max(adm["deadline"], now_ms) + RECEIPT_TTL_MS
                self._code_index.pop(adm.get("code"), None)
            elif adm["state"] != "pending" and now_ms >= adm.get("retain_until_ms", 0):
                self._code_index.pop(adm.get("code"), None)
                del self._admissions[adm_id]

        for adm_id, tomb in list(self._tombstones.items()):
            if now_ms >= tomb["retain_until_ms"] and mono_ns >= tomb["retain_until_mono_ns"]:
                del self._tombstones[adm_id]

        for att_id, rec in list(self._receipts.items()):
            if now_ms >= rec["retain_until_ms"]:
                del self._receipts[att_id]

        for tok, sess in list(self._sessions.items()):
            if (mono_ns - sess["mono_last"]) // 1_000_000 >= SESSION_IDLE_MS or (
                mono_ns - sess["mono_created"]
            ) // 1_000_000 >= SESSION_ABS_MS:
                del self._sessions[tok]

        for att_id, att in list(self._attempts.items()):
            adm = self._admissions.get(att["admission_id"])
            if not adm or (now_ms - att["created_at"]) > MAX_REQUEST_TTL_MS:
                del self._attempts[att_id]

        for ip, rec in list(self._login_failures.items()):
            if rec.get("locked_until", 0) and mono_ns >= rec["locked_until"] and rec.get("count", 0) == 0:
                del self._login_failures[ip]

    def _active_grant_for(self, tool_id, revision, now_ms, mono_ns):
        grant = self._grants.get(tool_id)
        if not grant:
            return None
        if grant["revision"] != revision:
            return None
        if now_ms >= grant["expires_at"] or mono_ns >= grant["mono_expires_ns"]:
            self._abort_grant_inflight(grant["grant_id"])
            del self._grants[tool_id]
            return None
        return grant

    def _mint_code(self):
        for _ in range(16):
            raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(10))
            code = f"{raw[:5]}-{raw[5:]}"
            if code not in self._code_index:
                return code
        raise BrokerError("failed to allocate unique code", status=500)

    def _public_tool(self, tool, now_ms, mono_ns):
        grant = self._active_grant_for(tool["tool_id"], tool["revision"], now_ms, mono_ns)
        return {
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "label": tool["label"],
            "origin": tool["origin"],
            "credential": tool["credential"],
            "enabled": tool["enabled"],
            "available": bool(tool["enabled"] and grant is not None),
            "grant_expires_at": grant["expires_at"] if grant else None,
            "operations": tool["operations"],
        }

    def _public_receipt(self, rec, now_ms, mono_ns):
        grant = self._active_grant_for(rec["tool_id"], rec["revision"], now_ms, mono_ns)
        exact_grant_active = bool(grant and rec.get("grant_id") and grant["grant_id"] == rec["grant_id"])
        out = {
            "attempt_id": rec["attempt_id"],
            "admission_id": rec["admission_id"],
            "tool_id": rec["tool_id"],
            "revision": rec["revision"],
            "tool_label": rec["tool_label"],
            "why": rec["why"],
            "status": rec["status"],
            "submitted_at": rec["submitted_at"],
            "grant_active": exact_grant_active,
        }
        if exact_grant_active:
            out["grant_expires_at"] = grant["expires_at"]
        return out

    # --- Machine Unix Socket (/v1/*) ---

    def health(self, body):
        if not isinstance(body, dict) or body:
            raise BrokerError("health takes an empty object {}", status=400)
        with self.lock:
            now_ms, _ = self._now()
            return {"ok": True, "version": 1, "instance": self.instance, "now": now_ms}

    def propose(self, body):
        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)
            try:
                norm = validate_proposal(body)
            except ValidationError as exc:
                raise BrokerError(str(exc), status=400) from exc

            tool_id = norm["tool_id"] or str(uuid.uuid4())
            base_rev = norm["base_revision"]
            existing = self._tools.get(tool_id)
            if base_rev is None:
                if existing is not None:
                    raise BrokerError("tool already exists; base_revision is required", status=409)
                if norm["tool_id"] and not any(p["tool_id"] == tool_id for p in self._proposals.values()):
                    raise BrokerError("tool_id must come from an existing tool or pending proposal", status=409)
            else:
                if existing is None or existing["revision"] != base_rev:
                    raise BrokerError("stale base_revision; list definitions again", status=409)

            if len(self._proposals) >= MAX_PROPOSALS:
                raise BrokerError("pending proposal capacity reached", status=503)

            proposal_id = str(uuid.uuid4())
            prop = {
                "proposal_id": proposal_id,
                "tool_id": tool_id,
                "base_revision": base_rev,
                "label": norm["label"],
                "origin": norm["origin"],
                "credential": norm["credential"],
                "operations": norm["operations"],
                "created_at": now_ms,
            }
            self._proposals[proposal_id] = prop
            return {
                "ok": True,
                "proposal_id": proposal_id,
                "tool_id": tool_id,
                "base_revision": base_rev,
            }

    def list_tools(self, body):
        if not isinstance(body, dict) or body:
            raise BrokerError("list takes an empty object {}", status=400)
        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)
            tools = [self._public_tool(t, now_ms, mono_ns) for t in self._tools.values()]
            return {"ok": True, "instance": self.instance, "tools": tools}

    def register(self, body):
        required = {"instance", "admission_id", "deadline", "tool_id", "revision", "why"}
        allowed = required | {"operation_id"}
        if not isinstance(body, dict) or not required.issubset(body) or not set(body).issubset(allowed):
            raise BrokerError("invalid register payload", status=400)

        inst = body["instance"]
        adm_id = body["admission_id"]
        deadline = body["deadline"]
        tool_id = body["tool_id"]
        revision = body["revision"]
        why = body["why"]
        operation_id = body.get("operation_id")

        if not is_valid_uuid(inst) or not is_valid_uuid(tool_id) or not is_valid_uuid(revision):
            raise BrokerError("instance, tool_id, and revision must be UUIDs", status=400)
        if not isinstance(adm_id, str) or not adm_id or len(adm_id) > 128:
            raise BrokerError("invalid admission_id", status=400)
        if not isinstance(deadline, int) or isinstance(deadline, bool) or deadline <= 0 or deadline > MAX_EPOCH_MS:
            raise BrokerError("deadline must be a valid positive epoch ms integer", status=400)
        if not isinstance(why, str) or not why.strip() or len(why) > 500:
            raise BrokerError("why must be a non-empty string (max 500 chars)", status=400)
        if operation_id is not None and (not isinstance(operation_id, str) or not operation_id):
            raise BrokerError("invalid operation_id", status=400)

        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)

            if inst != self.instance:
                return {"ok": True, "instance": self.instance, "state": "restarted"}

            # Check existing admission (idempotent replay)
            if adm_id in self._admissions:
                adm = self._admissions[adm_id]
                meta_match = (
                    adm["tool_id"] == tool_id
                    and adm["revision"] == revision
                    and adm["why"] == why
                    and adm["operation_id"] == operation_id
                    and adm["deadline"] == deadline
                )
                if not meta_match:
                    raise BrokerError("admission metadata mismatch", status=409)
                return self._format_admission_status(adm, now_ms, mono_ns)

            # Check tombstone (cancellation or post-deadline closure)
            if adm_id in self._tombstones:
                tomb = self._tombstones[adm_id]
                return {"ok": True, "instance": self.instance, "state": tomb["state"]}

            # First receipt deadline check
            if deadline > now_ms + MAX_REQUEST_TTL_MS:
                raise BrokerError("deadline exceeds 1 hour limit", status=400)
            if len(self._admissions) + len(self._tombstones) >= MAX_ADMISSIONS or len(self._receipts) >= MAX_RECEIPTS:
                raise BrokerError("broker admission capacity reached", status=503)
            if deadline <= now_ms:
                self._admissions[adm_id] = {
                    "admission_id": adm_id,
                    "tool_id": tool_id,
                    "revision": revision,
                    "why": why,
                    "operation_id": operation_id,
                    "deadline": deadline,
                    "mono_deadline_ns": mono_ns,
                    "state": "expired",
                    "completed_at": now_ms,
                    "retain_until_ms": now_ms + RECEIPT_TTL_MS,
                }
                return {"ok": True, "instance": self.instance, "state": "expired"}

            # Tool & revision check at first registration -> terminal refusal if invalid/disabled/stale
            tool = self._tools.get(tool_id)
            op_valid = True
            if tool and operation_id is not None:
                op_valid = any(op["id"] == operation_id for op in tool["operations"])
            if not tool or not tool["enabled"] or tool["revision"] != revision or not op_valid:
                if not tool:
                    reason_code = "approval_required"
                elif not tool["enabled"] or tool["revision"] != revision:
                    reason_code = "stale_revision"
                else:
                    reason_code = "invalid_operation"
                tool_label, origin, operation_label = self._evidenced_metadata(tool_id, tool, operation_id)
                adm = {
                    "admission_id": adm_id,
                    "tool_id": tool_id,
                    "tool_label": tool_label,
                    "origin": origin,
                    "operation_label": operation_label,
                    "revision": revision,
                    "why": why,
                    "operation_id": operation_id,
                    "deadline": deadline,
                    "mono_deadline_ns": mono_ns + (deadline - now_ms) * 1_000_000,
                    "state": "refused",
                    "reason_code": reason_code,
                    "completed_at": now_ms,
                    "retain_until_ms": deadline + RECEIPT_TTL_MS,
                }
                self._admissions[adm_id] = adm
                return self._format_admission_status(adm, now_ms, mono_ns)

            code = self._mint_code()
            tool_label, origin, operation_label = self._evidenced_metadata(tool_id, tool, operation_id)
            adm = {
                "admission_id": adm_id,
                "tool_id": tool_id,
                "tool_label": tool_label,
                "origin": origin,
                "operation_label": operation_label,
                "revision": revision,
                "why": why,
                "operation_id": operation_id,
                "deadline": deadline,
                "mono_deadline_ns": mono_ns + (deadline - now_ms) * 1_000_000,
                "created_at": now_ms,
                "code": code,
                "state": "pending",
                "grant_id": None,
            }
            self._admissions[adm_id] = adm
            self._code_index[code] = adm_id
            return self._format_admission_status(adm, now_ms, mono_ns)

    def _evidenced_metadata(self, tool_id, tool, operation_id):
        """Return (tool_label, origin, operation_label) from broker-owned definition or pending proposal."""
        source = tool
        if source is None:
            for prop in reversed(list(self._proposals.values())):
                if prop["tool_id"] == tool_id:
                    source = prop
                    break
        if source is None:
            return None, None, None
        ops = source.get("operations", [])
        trig = None
        if operation_id is not None:
            trig = next((op for op in ops if op["id"] == operation_id), None)
        elif len(ops) == 1:
            trig = ops[0]
        op_label = f"{trig['method']} {trig['path']}" if trig is not None else None
        return source.get("label"), source.get("origin"), op_label

    def _format_admission_status(self, adm, now_ms, mono_ns):
        state = adm["state"]
        out = {"ok": True, "instance": self.instance, "state": state}
        for name in ("tool_label", "origin", "operation_label"):
            if adm.get(name):
                out[name] = adm[name]
        if state == "refused" and adm.get("reason_code"):
            out["reason_code"] = adm["reason_code"]
        if state == "pending":
            out["code"] = adm["code"]
            out["deadline"] = adm["deadline"]
        elif state == "supplied":
            grant = self._active_grant_for(adm["tool_id"], adm["revision"], now_ms, mono_ns)
            if grant and grant["grant_id"] == adm.get("grant_id"):
                out["grant_expires_at"] = grant["expires_at"]
        return out

    def _validate_status_cancel_args(self, body):
        required = {"instance", "admission_id", "deadline"}
        if not isinstance(body, dict) or set(body) != required:
            raise BrokerError("expected {instance, admission_id, deadline}", status=400)
        inst = body["instance"]
        adm_id = body["admission_id"]
        deadline = body["deadline"]
        if not is_valid_uuid(inst) or not isinstance(adm_id, str) or not adm_id:
            raise BrokerError("invalid instance or admission_id", status=400)
        if not isinstance(deadline, int) or isinstance(deadline, bool) or deadline <= 0 or deadline > MAX_EPOCH_MS:
            raise BrokerError("deadline must be a valid positive integer epoch ms", status=400)
        return inst, adm_id, deadline

    def status(self, body):
        inst, adm_id, deadline = self._validate_status_cancel_args(body)
        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)

            if inst != self.instance:
                return {"ok": True, "instance": self.instance, "state": "restarted"}

            if adm_id in self._admissions:
                return self._format_admission_status(self._admissions[adm_id], now_ms, mono_ns)
            if adm_id in self._tombstones:
                return {"ok": True, "instance": self.instance, "state": self._tombstones[adm_id]["state"]}

            if now_ms >= deadline:
                # Confirm closure once deadline has passed, and record tombstone so future register/submit is rejected
                if len(self._admissions) + len(self._tombstones) >= MAX_ADMISSIONS:
                    raise BrokerError("admission capacity reached", status=503)
                self._tombstones[adm_id] = {
                    "state": "closed",
                    "retain_until_ms": now_ms + RECEIPT_TTL_MS,
                    "retain_until_mono_ns": mono_ns + RECEIPT_TTL_MS * 1_000_000,
                }
                return {"ok": True, "instance": self.instance, "state": "closed"}
            return {"ok": True, "instance": self.instance, "state": "missing"}

    def cancel(self, body):
        inst, adm_id, deadline = self._validate_status_cancel_args(body)
        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)

            if inst != self.instance:
                return {"ok": True, "instance": self.instance, "state": "restarted"}

            if adm_id in self._admissions:
                adm = self._admissions[adm_id]
                if adm["state"] == "pending":
                    adm["state"] = "cancelled"
                    adm["completed_at"] = now_ms
                    adm["retain_until_ms"] = max(adm["deadline"], now_ms) + RECEIPT_TTL_MS
                    self._code_index.pop(adm.get("code"), None)
                return self._format_admission_status(adm, now_ms, mono_ns)

            if adm_id in self._tombstones:
                return {"ok": True, "instance": self.instance, "state": self._tombstones[adm_id]["state"]}

            # Cancellation tombstone even if cancel arrives before first registration
            if len(self._admissions) + len(self._tombstones) >= MAX_ADMISSIONS:
                raise BrokerError("admission capacity reached", status=503)
            # A new registration cannot be valid beyond this reference window.
            retention = MAX_REQUEST_TTL_MS + RECEIPT_TTL_MS
            self._tombstones[adm_id] = {
                "state": "cancelled",
                "retain_until_ms": now_ms + retention,
                "retain_until_mono_ns": mono_ns + retention * 1_000_000,
            }
            return {"ok": True, "instance": self.instance, "state": "cancelled"}

    def prepare_call(self, body):
        """Validate tool/revision/grant/args and snapshot invocation context under lock."""
        required = {"tool_id", "revision", "operation_id", "args"}
        if not isinstance(body, dict) or set(body) != required:
            raise BrokerError("expected {tool_id, revision, operation_id, args}", status=400)

        tool_id = body["tool_id"]
        revision = body["revision"]
        operation_id = body["operation_id"]
        args = body["args"]

        if not is_valid_uuid(tool_id) or not is_valid_uuid(revision):
            raise BrokerError("invalid tool_id or revision", status=400)

        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)

            tool = self._tools.get(tool_id)
            if not tool or not tool["enabled"] or tool["revision"] != revision:
                raise BrokerError("stale or unavailable tool revision; list definitions again", status=409)

            op = next((o for o in tool["operations"] if o["id"] == operation_id), None)
            if not op:
                raise BrokerError("unknown operation_id for this tool revision", status=400)

            grant = self._active_grant_for(tool_id, revision, now_ms, mono_ns)
            if not grant:
                raise BrokerError("no active grant for this tool revision", status=403)

            try:
                path_and_query, body_bytes = validate_and_build_request(op, args)
            except ValidationError as exc:
                raise BrokerError(str(exc), status=400) from exc

            abort_event = threading.Event()
            hook_lock = threading.Lock()
            abort_hooks = []

            def register_abort_hook(cb):
                with hook_lock:
                    if abort_event.is_set():
                        try:
                            cb()
                        except Exception:
                            pass
                    else:
                        abort_hooks.append(cb)

            def abort_all():
                abort_event.set()
                with hook_lock:
                    hooks = list(abort_hooks)
                    abort_hooks.clear()
                for cb in hooks:
                    try:
                        cb()
                    except Exception:
                        pass

            grant_id = grant["grant_id"]
            self._inflight.setdefault(grant_id, set()).add(abort_all)

            return {
                "grant_id": grant_id,
                "origin": tool["origin"],
                "method": op["method"],
                "path_and_query": path_and_query,
                "body_bytes": body_bytes,
                "credential": dict(tool["credential"]),
                "secret": grant["secret"],
                "response_paths": op["response"],
                "abort_event": abort_event,
                "abort_cb": abort_all,
                "register_abort_hook": register_abort_hook,
            }

    def finish_call(self, grant_id, abort_cb):
        with self.lock:
            cbs = self._inflight.get(grant_id)
            if cbs:
                cbs.discard(abort_cb)
                if not cbs:
                    del self._inflight[grant_id]

    def is_grant_active(self, tool_id, grant_id):
        with self.lock:
            now_ms, mono_ns = self._now()
            grant = self._grants.get(tool_id)
            return bool(grant and grant["grant_id"] == grant_id and now_ms < grant["expires_at"] and mono_ns < grant["mono_expires_ns"])

    # --- Owner Browser API (/api/*) ---

    def login(self, body, client_ip="unknown"):
        if not isinstance(body, dict) or set(body) != {"credential"}:
            raise BrokerError("expected {credential}", status=400)
        cred = body["credential"]
        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)

            fail_rec = self._login_failures.get(client_ip)
            if fail_rec and mono_ns < fail_rec.get("locked_until", 0):
                raise BrokerError("too many failed sign-in attempts; try again later", status=429)

            verifier = self._refresh_owner_verifier()
            if not verify_owner_credential(verifier, cred):
                rec = self._login_failures.setdefault(client_ip, {"count": 0, "locked_until": 0})
                rec["count"] += 1
                if rec["count"] >= LOGIN_MAX_FAILURES:
                    rec["locked_until"] = mono_ns + LOGIN_LOCKOUT_MS * 1_000_000
                    rec["count"] = 0
                raise BrokerError("invalid credential", status=401)

            if len(self._sessions) >= MAX_SESSIONS:
                raise BrokerError("active owner session capacity reached", status=503)
            self._login_failures.pop(client_ip, None)
            token = secrets.token_urlsafe(32)
            self._sessions[token] = {
                "created_at": now_ms,
                "last_used": now_ms,
                "mono_created": mono_ns,
                "mono_last": mono_ns,
                "generation": verifier["generation"],
            }
            return {"ok": True, "token": token}

    def authenticate_session(self, auth_header):
        if not isinstance(auth_header, str) or not auth_header.startswith("Bearer "):
            raise BrokerError("missing or invalid Authorization Bearer token", status=401)
        token = auth_header[7:].strip()
        if not token:
            raise BrokerError("empty Bearer token", status=401)

        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)
            verifier = self._refresh_owner_verifier()
            sess = self._sessions.get(token)
            if not sess or sess["generation"] != verifier["generation"]:
                raise BrokerError("invalid or expired session", status=401)
            sess["last_used"] = now_ms
            sess["mono_last"] = mono_ns
            return token

    def overview(self, body):
        if not isinstance(body, dict) or body:
            raise BrokerError("overview takes an empty object {}", status=400)
        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)
            proposals = list(self._proposals.values())
            tools = []
            for t in self._tools.values():
                pt = self._public_tool(t, now_ms, mono_ns)
                grant = self._active_grant_for(t["tool_id"], t["revision"], now_ms, mono_ns)
                pt["active_grant"] = (
                    {"grant_id": grant["grant_id"], "expires_at": grant["expires_at"]} if grant else None
                )
                tools.append(pt)
            receipts = [self._public_receipt(r, now_ms, mono_ns) for r in self._receipts.values()]
            receipts.sort(key=lambda r: r["submitted_at"], reverse=True)
            return {
                "ok": True,
                "machine": self.machine_name,
                "proposals": proposals,
                "tools": tools,
                "receipts": receipts,
            }

    def review(self, body, session_token):
        if not isinstance(body, dict) or set(body) != {"code"}:
            raise BrokerError("expected {code}", status=400)
        code = body["code"]
        if not isinstance(code, str) or not code.strip():
            raise BrokerError("code is required", status=400)
        code_norm = code.strip().upper()

        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)
            adm_id = self._code_index.get(code_norm)
            if not adm_id or adm_id not in self._admissions:
                raise BrokerError("request code is invalid or no longer active", status=404)
            adm = self._admissions[adm_id]
            if adm["state"] != "pending":
                raise BrokerError(f"request is {adm['state']}", status=409)

            tool = self._tools.get(adm["tool_id"])
            if not tool or not tool["enabled"] or tool["revision"] != adm["revision"]:
                raise BrokerError("tool revision is no longer active", status=409)

            if len(self._attempts) >= MAX_ATTEMPTS:
                raise BrokerError("pending review attempt capacity reached", status=503)
            grant = self._active_grant_for(tool["tool_id"], tool["revision"], now_ms, mono_ns)
            grant_id = grant["grant_id"] if grant else None
            attempt_id = str(uuid.uuid4())
            self._attempts[attempt_id] = {
                "attempt_id": attempt_id,
                "admission_id": adm["admission_id"],
                "session_token": session_token,
                "tool_id": tool["tool_id"],
                "revision": tool["revision"],
                "expected_grant_id": grant_id,
                "created_at": now_ms,
            }
            return {
                "ok": True,
                "machine": self.machine_name,
                "request": {
                    "admission_id": adm["admission_id"],
                    "why": adm["why"],
                    "operation_id": adm["operation_id"],
                    "deadline": adm["deadline"],
                    "created_at": adm["created_at"],
                },
                "tool": {
                    "tool_id": tool["tool_id"],
                    "revision": tool["revision"],
                    "label": tool["label"],
                    "origin": tool["origin"],
                    "credential": tool["credential"],
                    "operations": tool["operations"],
                },
                "attempt_id": attempt_id,
                "grant_id": grant_id,
            }

    def submit(self, body, session_token):
        if not isinstance(body, dict) or set(body) != {"attempt_id", "key"}:
            raise BrokerError("expected {attempt_id, key}", status=400)
        attempt_id = body["attempt_id"]
        key = body["key"]
        if not is_valid_uuid(attempt_id):
            raise BrokerError("invalid attempt_id", status=400)
        try:
            validate_header_safe_secret(key)
        except ValidationError as exc:
            raise BrokerError(str(exc), status=400) from exc

        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)

            # Idempotent retry of already-accepted attempt_id (never reinstalls key!)
            if attempt_id in self._receipts:
                return {"ok": True, "receipt": self._public_receipt(self._receipts[attempt_id], now_ms, mono_ns)}

            att = self._attempts.get(attempt_id)
            if not att:
                raise BrokerError("unknown submission attempt", status=404)
            if att["session_token"] != session_token:
                raise BrokerError("attempt belongs to a different owner session", status=403)

            adm = self._admissions.get(att["admission_id"])
            if not adm:
                raise BrokerError("request is no longer available", status=409)
            if adm["state"] != "pending":
                raise BrokerError(f"request already {adm['state']}", status=409)
            if now_ms >= adm["deadline"] or mono_ns >= adm["mono_deadline_ns"]:
                raise BrokerError("request expired", status=409)

            tool = self._tools.get(att["tool_id"])
            if not tool or not tool["enabled"] or tool["revision"] != att["revision"]:
                raise BrokerError("tool revision is no longer active", status=409)

            cur_grant = self._active_grant_for(tool["tool_id"], tool["revision"], now_ms, mono_ns)
            cur_grant_id = cur_grant["grant_id"] if cur_grant else None
            if cur_grant_id != att["expected_grant_id"]:
                raise BrokerError("active grant changed; review request again", status=409)

            # Clear old grant if replacing
            if cur_grant:
                self._abort_grant_inflight(cur_grant["grant_id"])

            new_grant_id = str(uuid.uuid4())
            expires_at = now_ms + GRANT_TTL_MS
            self._grants[tool["tool_id"]] = {
                "grant_id": new_grant_id,
                "revision": tool["revision"],
                "secret": key,
                "expires_at": expires_at,
                "mono_expires_ns": mono_ns + GRANT_TTL_MS * 1_000_000,
            }

            adm["state"] = "supplied"
            adm["grant_id"] = new_grant_id
            adm["completed_at"] = now_ms
            adm["retain_until_ms"] = now_ms + RECEIPT_TTL_MS
            self._code_index.pop(adm.get("code"), None)

            rec = {
                "attempt_id": attempt_id,
                "admission_id": adm["admission_id"],
                "tool_id": tool["tool_id"],
                "revision": tool["revision"],
                "tool_label": tool["label"],
                "why": adm["why"],
                "status": "supplied",
                "grant_id": new_grant_id,
                "submitted_at": now_ms,
                "retain_until_ms": now_ms + RECEIPT_TTL_MS,
            }
            self._receipts[attempt_id] = rec
            self._attempts.pop(attempt_id, None)
            return {"ok": True, "receipt": self._public_receipt(rec, now_ms, mono_ns)}

    def receipt(self, body):
        if not isinstance(body, dict) or set(body) != {"attempt_id"}:
            raise BrokerError("expected {attempt_id}", status=400)
        attempt_id = body["attempt_id"]
        if not is_valid_uuid(attempt_id):
            raise BrokerError("invalid attempt_id", status=400)
        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)
            rec = self._receipts.get(attempt_id)
            if not rec:
                raise BrokerError("receipt not found or expired", status=404)
            return {"ok": True, "receipt": self._public_receipt(rec, now_ms, mono_ns)}

    def approve(self, body):
        if not isinstance(body, dict) or set(body) != {"proposal_id"}:
            raise BrokerError("expected {proposal_id}", status=400)
        proposal_id = body["proposal_id"]
        if not is_valid_uuid(proposal_id):
            raise BrokerError("invalid proposal_id", status=400)

        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)
            prop = self._proposals.get(proposal_id)
            if not prop:
                raise BrokerError("proposal not found", status=404)

            tool_id = prop["tool_id"]
            existing = self._tools.get(tool_id)
            if prop["base_revision"] is None:
                if existing is not None:
                    raise BrokerError("stale proposal: tool already exists", status=409)
            else:
                if existing is None or existing["revision"] != prop["base_revision"]:
                    raise BrokerError("stale proposal: tool revision changed", status=409)

            new_rev = str(uuid.uuid4())
            tool_record = {
                "tool_id": tool_id,
                "revision": new_rev,
                "label": prop["label"],
                "origin": prop["origin"],
                "credential": prop["credential"],
                "operations": prop["operations"],
                "enabled": True,
                "updated_at": now_ms,
            }
            candidate_tools = dict(self._tools)
            candidate_tools[tool_id] = tool_record
            self._save_tools(candidate_tools)
            self._tools = candidate_tools

            # Invalidate old grant, stale pending proposals, and pending requests for old revision
            old_grant = self._grants.pop(tool_id, None)
            if old_grant:
                self._abort_grant_inflight(old_grant["grant_id"])

            for pid in [k for k, v in self._proposals.items() if v["tool_id"] == tool_id]:
                del self._proposals[pid]
            self._invalidate_pending_requests(tool_id, new_rev, now_ms)

            return {"ok": True, "tool": self._public_tool(tool_record, now_ms, mono_ns)}

    def reject(self, body):
        if not isinstance(body, dict) or set(body) != {"proposal_id"}:
            raise BrokerError("expected {proposal_id}", status=400)
        proposal_id = body["proposal_id"]
        if not is_valid_uuid(proposal_id):
            raise BrokerError("invalid proposal_id", status=400)
        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)
            if proposal_id not in self._proposals:
                raise BrokerError("proposal not found", status=404)
            del self._proposals[proposal_id]
            return {"ok": True}

    def disable(self, body):
        if not isinstance(body, dict) or set(body) != {"tool_id", "revision"}:
            raise BrokerError("expected {tool_id, revision}", status=400)
        tool_id = body["tool_id"]
        revision = body["revision"]
        if not is_valid_uuid(tool_id) or not is_valid_uuid(revision):
            raise BrokerError("invalid tool_id or revision", status=400)

        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)
            tool = self._tools.get(tool_id)
            if not tool:
                raise BrokerError("tool not found", status=404)
            if not tool["enabled"] or tool["revision"] != revision:
                raise BrokerError(
                    "stale tool revision; refresh and try again",
                    status=409,
                    extra={"current_revision": tool["revision"]},
                )

            new_rev = str(uuid.uuid4())
            updated_tool = dict(tool)
            updated_tool["revision"] = new_rev
            updated_tool["enabled"] = False
            updated_tool["updated_at"] = now_ms
            candidate_tools = dict(self._tools)
            candidate_tools[tool_id] = updated_tool
            self._save_tools(candidate_tools)
            self._tools = candidate_tools
            tool = updated_tool

            old_grant = self._grants.pop(tool_id, None)
            if old_grant:
                self._abort_grant_inflight(old_grant["grant_id"])

            for pid in [k for k, v in self._proposals.items() if v["tool_id"] == tool_id]:
                del self._proposals[pid]
            self._invalidate_pending_requests(tool_id, new_rev, now_ms)

            return {"ok": True, "tool": self._public_tool(tool, now_ms, mono_ns)}

    def remove(self, body):
        if not isinstance(body, dict) or set(body) != {"tool_id", "grant_id"}:
            raise BrokerError("expected {tool_id, grant_id}", status=400)
        tool_id = body["tool_id"]
        grant_id = body["grant_id"]
        if not is_valid_uuid(tool_id) or not is_valid_uuid(grant_id):
            raise BrokerError("invalid tool_id or grant_id", status=400)

        with self.lock:
            now_ms, mono_ns = self._now()
            self._sweep(now_ms, mono_ns)
            grant = self._grants.get(tool_id)
            if not grant or grant["grant_id"] != grant_id:
                raise BrokerError("stale grant; refresh key list", status=409)

            self._abort_grant_inflight(grant_id)
            del self._grants[tool_id]
            return {"ok": True}

    def _invalidate_pending_requests(self, tool_id, current_rev, now_ms):
        for adm in self._admissions.values():
            if adm["tool_id"] == tool_id and adm["revision"] != current_rev and adm["state"] == "pending":
                adm["state"] = "refused"
                adm["reason_code"] = "stale_revision"
                adm["completed_at"] = now_ms
                adm["retain_until_ms"] = max(adm["deadline"], now_ms) + RECEIPT_TTL_MS
                self._code_index.pop(adm.get("code"), None)
