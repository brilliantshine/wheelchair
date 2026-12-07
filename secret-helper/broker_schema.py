"""Proposal v1 schema validation, argument validation, URL construction, and scalar response projection."""

import json
import re
import urllib.parse


MAX_PROPOSAL_BYTES = 64 * 1024
MAX_OPERATIONS = 32
MAX_RESPONSE_PATHS = 64
MAX_PATH_DEPTH = 16
MAX_ARGS_PER_SECTION = 32
MAX_LABEL_LEN = 120
MAX_HEADER_KEY_LEN = 8192
MAX_ARRAY_ELEMENTS = 256

UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
OP_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
PARAM_NAME_RE = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
PLACEHOLDER_RE = re.compile(r"\{([A-Za-z0-9_.-]{1,64})\}")
HEADER_NAME_RE = re.compile(r"^[!#$%&'*+\-.^_`|~0-9A-Za-z]{1,64}$")

ALLOWED_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"}
RESERVED_HEADERS = {
    "authorization",
    "host",
    "content-length",
    "transfer-encoding",
    "connection",
    "upgrade",
    "te",
    "trailer",
    "keep-alive",
    "proxy-authorization",
    "proxy-authenticate",
    "cookie",
    "set-cookie",
    "origin",
    "referer",
    "forwarded",
    "via",
    "content-type",
}
ALLOWED_ARG_TYPES = {"string", "integer", "number", "boolean"}
ALLOWED_DESCRIPTOR_KEYS = {"type", "required", "min_length", "max_length", "min", "max", "enum"}


class ValidationError(ValueError):
    """Raised on invalid proposal, argument, or credential input."""


def _is_int(val):
    return isinstance(val, int) and not isinstance(val, bool)


def _is_number(val):
    return isinstance(val, (int, float)) and not isinstance(val, bool)


def is_valid_uuid(val):
    return isinstance(val, str) and bool(UUID_RE.match(val))


def validate_header_safe_secret(secret):
    """Validate pasted secret is non-empty, bounded, latin-1/header-safe, and has no edge whitespace."""
    if not isinstance(secret, str) or not secret:
        raise ValidationError("key must be a non-empty string")
    if secret != secret.strip():
        raise ValidationError("key must not have leading or trailing whitespace")
    try:
        encoded = secret.encode("latin-1")
    except UnicodeEncodeError as exc:
        raise ValidationError("key contains characters not encodable in HTTP headers") from exc
    if len(encoded) > MAX_HEADER_KEY_LEN:
        raise ValidationError("key exceeds maximum allowed length")
    for ch in secret:
        code = ord(ch)
        if code < 0x20 or (0x7F <= code <= 0x9F):
            raise ValidationError("key contains forbidden control characters")
    return secret


def normalize_https_origin(origin):
    """Validate and normalize an exact HTTPS origin (no path, query, fragment, or userinfo)."""
    if not isinstance(origin, str) or not origin:
        raise ValidationError("origin must be a non-empty string")
    parsed = urllib.parse.urlsplit(origin)
    if parsed.scheme.lower() != "https":
        raise ValidationError("origin must use https")
    if not parsed.hostname or parsed.username is not None or parsed.password is not None:
        raise ValidationError("origin must be a bare https host[:port] without userinfo")
    if parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        raise ValidationError("origin must not contain path, query, or fragment")
    try:
        port = parsed.port
    except ValueError as exc:
        raise ValidationError(f"invalid origin port: {exc}") from exc
    host = parsed.hostname.lower()
    if ":" in host and not host.startswith("["):
        host = f"[{host}]"
    if port is None or port == 443:
        return f"https://{host}"
    return f"https://{host}:{port}"


def _validate_descriptor(name, desc, is_path=False):
    if not isinstance(name, str) or not PARAM_NAME_RE.match(name):
        raise ValidationError(f"invalid parameter name: {name!r}")
    if not isinstance(desc, dict):
        raise ValidationError(f"descriptor for {name} must be an object")
    unknown = set(desc) - ALLOWED_DESCRIPTOR_KEYS
    if unknown:
        raise ValidationError(f"unknown descriptor keys for {name}: {sorted(unknown)}")
    ptype = desc.get("type")
    if ptype not in ALLOWED_ARG_TYPES:
        raise ValidationError(f"unsupported parameter type for {name}: {ptype!r}")
    if is_path and ptype not in ("string", "integer"):
        raise ValidationError(f"path parameter {name} must be string or integer")
    req = desc.get("required", True if is_path else False)
    if not isinstance(req, bool):
        raise ValidationError(f"required for {name} must be boolean")
    if is_path and not req:
        raise ValidationError(f"path parameter {name} must be required")

    norm = {"type": ptype, "required": req}
    if "min_length" in desc:
        if not _is_int(desc["min_length"]) or desc["min_length"] < 0 or ptype != "string":
            raise ValidationError(f"invalid min_length for {name}")
        norm["min_length"] = desc["min_length"]
    if "max_length" in desc:
        if not _is_int(desc["max_length"]) or desc["max_length"] < 1 or ptype != "string":
            raise ValidationError(f"invalid max_length for {name}")
        norm["max_length"] = desc["max_length"]
    if "min" in desc:
        if not _is_number(desc["min"]) or ptype not in ("integer", "number"):
            raise ValidationError(f"invalid min for {name}")
        norm["min"] = desc["min"]
    if "max" in desc:
        if not _is_number(desc["max"]) or ptype not in ("integer", "number"):
            raise ValidationError(f"invalid max for {name}")
        norm["max"] = desc["max"]
    if "enum" in desc:
        ev = desc["enum"]
        if not isinstance(ev, list) or not ev or len(ev) > 64:
            raise ValidationError(f"invalid enum for {name}")
        norm["enum"] = list(ev)
    return norm


def _validate_path_template(path):
    if not isinstance(path, str) or not path.startswith("/"):
        raise ValidationError("operation path must start with '/'")
    if any(ch in path for ch in ("?", "#", "%", "\\", " ", "\t", "\r", "\n")):
        raise ValidationError("operation path contains forbidden characters")
    if "//" in path:
        raise ValidationError("operation path must not contain '//'")
    segments = path.split("/")[1:]
    placeholders = []
    for seg in segments:
        if seg in (".", ".."):
            raise ValidationError("operation path must not contain '.' or '..' segments")
        # Only allow full-segment or clean placeholders; reject partial brace mismatches
        stripped = PLACEHOLDER_RE.sub("", seg)
        if "{" in stripped or "}" in stripped:
            raise ValidationError(f"malformed placeholder in path segment: {seg!r}")
        for m in PLACEHOLDER_RE.finditer(seg):
            placeholders.append(m.group(1))
    if len(placeholders) != len(set(placeholders)):
        raise ValidationError("duplicate path placeholder")
    return placeholders


def validate_proposal(data):
    """Validate and normalize a Proposal v1 dict."""
    if not isinstance(data, dict):
        raise ValidationError("proposal must be a JSON object")
    allowed_top = {"version", "tool_id", "base_revision", "label", "origin", "credential", "operations"}
    unknown = set(data) - allowed_top
    if unknown:
        raise ValidationError(f"unknown proposal fields: {sorted(unknown)}")
    if not _is_int(data.get("version")) or data["version"] != 1:
        raise ValidationError("proposal version must be 1")

    tool_id = data.get("tool_id")
    if tool_id is not None and not is_valid_uuid(tool_id):
        raise ValidationError("tool_id must be a valid UUID")
    base_revision = data.get("base_revision")
    if base_revision is not None:
        if not is_valid_uuid(base_revision):
            raise ValidationError("base_revision must be a valid UUID")
        if not tool_id:
            raise ValidationError("base_revision requires tool_id")

    label = data.get("label")
    if not isinstance(label, str) or not label.strip() or len(label) > MAX_LABEL_LEN:
        raise ValidationError("label must be a non-empty string up to 120 characters")
    if any(ord(c) < 0x20 or ord(c) == 0x7F for c in label):
        raise ValidationError("label must not contain control characters")

    origin = normalize_https_origin(data.get("origin"))

    cred = data.get("credential")
    if not isinstance(cred, dict):
        raise ValidationError("credential must be an object")
    ctype = cred.get("type")
    if ctype == "bearer":
        if set(cred) != {"type"}:
            raise ValidationError("bearer credential must only have 'type'")
        norm_cred = {"type": "bearer"}
    elif ctype == "header":
        if set(cred) != {"type", "name"}:
            raise ValidationError("header credential must have 'type' and 'name'")
        hname = cred.get("name")
        if not isinstance(hname, str) or not HEADER_NAME_RE.match(hname):
            raise ValidationError("invalid credential header name")
        if hname.lower() in RESERVED_HEADERS or hname.lower().startswith("x-forwarded-"):
            raise ValidationError(f"forbidden credential header name: {hname}")
        norm_cred = {"type": "header", "name": hname}
    else:
        raise ValidationError("credential.type must be 'bearer' or 'header'")

    ops = data.get("operations")
    if not isinstance(ops, list) or not ops or len(ops) > MAX_OPERATIONS:
        raise ValidationError("operations must be a non-empty list (max 32)")

    seen_ids = set()
    norm_ops = []
    for op in ops:
        if not isinstance(op, dict):
            raise ValidationError("each operation must be an object")
        op_unknown = set(op) - {"id", "method", "path", "arguments", "response"}
        if op_unknown:
            raise ValidationError(f"unknown operation fields: {sorted(op_unknown)}")
        op_id = op.get("id")
        if not isinstance(op_id, str) or not OP_ID_RE.match(op_id):
            raise ValidationError(f"invalid operation id: {op_id!r}")
        if op_id in seen_ids:
            raise ValidationError(f"duplicate operation id: {op_id}")
        seen_ids.add(op_id)

        method = op.get("method")
        if method not in ALLOWED_METHODS:
            raise ValidationError(f"unsupported method: {method!r}")

        path = op.get("path")
        placeholders = _validate_path_template(path)

        args_raw = op.get("arguments") or {}
        if not isinstance(args_raw, dict):
            raise ValidationError("operation arguments must be an object")
        args_unknown = set(args_raw) - {"path", "query", "body"}
        if args_unknown:
            raise ValidationError(f"unknown argument sections: {sorted(args_unknown)}")

        norm_args = {}
        for sec in ("path", "query", "body"):
            sec_map = args_raw.get(sec)
            if sec_map is None:
                continue
            if not isinstance(sec_map, dict) or len(sec_map) > MAX_ARGS_PER_SECTION:
                raise ValidationError(f"invalid {sec} arguments map")
            if sec == "body" and method in ("GET", "HEAD"):
                raise ValidationError(f"{method} operation cannot declare body arguments")
            norm_args[sec] = {
                k: _validate_descriptor(k, v, is_path=(sec == "path"))
                for k, v in sec_map.items()
            }

        declared_path_params = set(norm_args.get("path", {}).keys())
        if set(placeholders) != declared_path_params:
            raise ValidationError(
                f"path placeholders {sorted(placeholders)} must match arguments.path {sorted(declared_path_params)}"
            )

        resp = op.get("response")
        if not isinstance(resp, list) or len(resp) > MAX_RESPONSE_PATHS:
            raise ValidationError("response must be a list of field paths")
        norm_resp = []
        for rp in resp:
            if not isinstance(rp, list) or not rp or len(rp) > MAX_PATH_DEPTH:
                raise ValidationError("each response path must be a non-empty list (max 16)")
            for step in rp:
                if step is not None and (not isinstance(step, str) or not step):
                    raise ValidationError("response path steps must be non-empty strings or null")
            norm_resp.append(list(rp))

        norm_ops.append({
            "id": op_id,
            "method": method,
            "path": path,
            "arguments": norm_args,
            "response": norm_resp,
        })

    return {
        "version": 1,
        "tool_id": tool_id,
        "base_revision": base_revision,
        "label": label.strip(),
        "origin": origin,
        "credential": norm_cred,
        "operations": norm_ops,
    }


def _validate_arg_value(name, desc, val):
    ptype = desc["type"]
    if ptype == "string":
        if not isinstance(val, str):
            raise ValidationError(f"{name} must be a string")
        if "min_length" in desc and len(val) < desc["min_length"]:
            raise ValidationError(f"{name} shorter than min_length")
        if "max_length" in desc and len(val) > desc["max_length"]:
            raise ValidationError(f"{name} exceeds max_length")
    elif ptype == "integer":
        if not _is_int(val):
            raise ValidationError(f"{name} must be an integer")
        if "min" in desc and val < desc["min"]:
            raise ValidationError(f"{name} below min")
        if "max" in desc and val > desc["max"]:
            raise ValidationError(f"{name} above max")
    elif ptype == "number":
        if not _is_number(val):
            raise ValidationError(f"{name} must be a number")
        if "min" in desc and val < desc["min"]:
            raise ValidationError(f"{name} below min")
        if "max" in desc and val > desc["max"]:
            raise ValidationError(f"{name} above max")
    elif ptype == "boolean":
        if not isinstance(val, bool):
            raise ValidationError(f"{name} must be a boolean")
    if "enum" in desc and val not in desc["enum"]:
        raise ValidationError(f"{name} not in allowed enum values")
    return val


def validate_and_build_request(operation, args):
    """Validate invocation args against operation schema and build encoded path+query and JSON body."""
    if args is None:
        args = {}
    if not isinstance(args, dict):
        raise ValidationError("args must be an object")
    unknown_sec = set(args) - {"path", "query", "body"}
    if unknown_sec:
        raise ValidationError(f"unknown args sections: {sorted(unknown_sec)}")

    schema = operation.get("arguments") or {}
    validated = {}
    for sec in ("path", "query", "body"):
        sec_schema = schema.get(sec) or {}
        sec_input = args.get(sec)
        if sec_input is None:
            sec_input = {}
        if not isinstance(sec_input, dict):
            raise ValidationError(f"args.{sec} must be an object")
        extra = set(sec_input) - set(sec_schema)
        if extra:
            raise ValidationError(f"unapproved {sec} arguments: {sorted(extra)}")
        sec_out = {}
        for pname, desc in sec_schema.items():
            if pname not in sec_input:
                if desc.get("required"):
                    raise ValidationError(f"missing required {sec} argument: {pname}")
                continue
            sec_out[pname] = _validate_arg_value(pname, desc, sec_input[pname])
        validated[sec] = sec_out

    def _sub_path(match):
        pname = match.group(1)
        raw_val = str(validated["path"][pname])
        if raw_val in (".", "..") or any(ch in raw_val for ch in ("/", "\\", "%", "\0", "\r", "\n")):
            raise ValidationError(f"forbidden characters in path parameter {pname}")
        return urllib.parse.quote(raw_val, safe="")

    final_path = PLACEHOLDER_RE.sub(_sub_path, operation["path"])
    if validated["query"]:
        q_pairs = []
        for k, v in validated["query"].items():
            q_pairs.append((k, "true" if v is True else "false" if v is False else str(v)))
        final_path = f"{final_path}?{urllib.parse.urlencode(q_pairs)}"

    body_bytes = None
    if validated["body"]:
        body_bytes = json.dumps(validated["body"], separators=(",", ":")).encode("utf-8")

    return final_path, body_bytes


def _is_scalar(val):
    return val is not None and isinstance(val, (str, int, float, bool))


def _project_into(src, path, idx, target):
    """Merge scalar leaves matching path[idx:] from src into target container."""
    if idx == len(path):
        return src if _is_scalar(src) else target

    step = path[idx]
    if step is None:
        if not isinstance(src, list):
            return target
        out = target if isinstance(target, list) else [None] * min(len(src), MAX_ARRAY_ELEMENTS)
        for i in range(min(len(src), MAX_ARRAY_ELEMENTS)):
            res = _project_into(src[i], path, idx + 1, out[i])
            out[i] = res
        return out
    else:
        if not isinstance(src, dict) or step not in src:
            return target
        res = _project_into(
            src[step],
            path,
            idx + 1,
            target.get(step) if isinstance(target, dict) else None,
        )
        if res is not None:
            out = target if isinstance(target, dict) else {}
            out[step] = res
            return out
        return target


def _prune_empty(node):
    if isinstance(node, dict):
        cleaned = {}
        for k, v in node.items():
            pv = _prune_empty(v)
            if pv is not None:
                cleaned[k] = pv
        return cleaned if cleaned else None
    if isinstance(node, list):
        cleaned = []
        for item in node:
            pv = _prune_empty(item)
            if pv is not None:
                cleaned.append(pv)
        return cleaned if cleaned else None
    return node if _is_scalar(node) else None


def project_response(json_data, response_paths):
    """Extract only scalar leaves at approved response_paths, preserving array order."""
    if not response_paths:
        return None
    acc = None
    for path in response_paths:
        acc = _project_into(json_data, path, 0, acc)
    return _prune_empty(acc)
