"""Security gates, systemd socket adoption, peer auth, TLS cert validation, and echo detection."""

import codecs
import ctypes
import hashlib
import hmac
import ipaddress
import json
import os
import resource
import socket
import ssl
import struct
import time


PR_GET_DUMPABLE = 3
PR_SET_DUMPABLE = 4
SD_LISTEN_FDS_START = 3


class SecurityGateError(RuntimeError):
    """Raised when a mandatory process, swap, listener, or certificate gate fails."""


def disable_core_dumps():
    """Disable core dumps via RLIMIT_CORE=0 and prctl(PR_SET_DUMPABLE, 0)."""
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    libc = ctypes.CDLL("libc.so.6", use_errno=True)
    if libc.prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) != 0:
        err = ctypes.get_errno()
        raise SecurityGateError(f"prctl(PR_SET_DUMPABLE, 0) failed: errno={err}")
    dumpable = libc.prctl(PR_GET_DUMPABLE, 0, 0, 0, 0)
    if dumpable != 0:
        raise SecurityGateError(f"PR_GET_DUMPABLE expected 0, got {dumpable}")


def verify_no_swap(cgroup_proc_path="/proc/self/cgroup", cgroup_fs_root="/sys/fs/cgroup"):
    """Require unified cgroup v2 and effective memory.swap.max == 0."""
    root_real = os.path.realpath(cgroup_fs_root)
    controllers_path = os.path.join(root_real, "cgroup.controllers")
    if not os.path.isfile(controllers_path):
        raise SecurityGateError("unified cgroup v2 controller file missing")

    try:
        with open(cgroup_proc_path, "r", encoding="utf-8") as fh:
            lines = fh.read().splitlines()
    except OSError as exc:
        raise SecurityGateError(f"cannot read {cgroup_proc_path}: {exc}") from exc

    unified_rel = None
    for line in lines:
        if line.startswith("0::"):
            unified_rel = line[3:].strip().lstrip("/")
            break
    if unified_rel is None:
        raise SecurityGateError("process is not in a unified cgroup v2 hierarchy")

    cur = os.path.realpath(os.path.join(root_real, unified_rel)) if unified_rel else root_real
    if cur != root_real and not cur.startswith(root_real + os.sep):
        raise SecurityGateError("cgroup path escapes cgroup root")

    while True:
        swap_file = os.path.join(cur, "memory.swap.max")
        if os.path.isfile(swap_file):
            try:
                with open(swap_file, "r", encoding="utf-8") as fh:
                    val = fh.read().strip()
            except OSError as exc:
                raise SecurityGateError(f"cannot read {swap_file}: {exc}") from exc
            if val == "0":
                return True
        if cur == root_real:
            break
        parent = os.path.dirname(cur)
        if parent == cur or (parent != root_real and not parent.startswith(root_real + os.sep)):
            break
        cur = parent

    raise SecurityGateError("effective memory.swap.max is not 0")


def _match_cert_hostname(cert_info, expected_hostname):
    """Require an exact SubjectAltName (DNS or IP) match; never fall back to CN or wildcards."""
    expected = expected_hostname.strip().lower().rstrip(".")
    san = cert_info.get("subjectAltName") or ()
    if not san:
        return False
    expected_ip = None
    try:
        expected_ip = ipaddress.ip_address(expected.strip("[]"))
    except ValueError:
        pass
    for kind, val in san:
        if kind == "DNS" and expected_ip is None:
            if val.strip().lower().rstrip(".") == expected:
                return True
        elif kind == "IP Address" and expected_ip is not None:
            try:
                if ipaddress.ip_address(val.strip()) == expected_ip:
                    return True
            except ValueError:
                pass
    return False


def verify_tls_cert_details(cert_file, key_file, expected_hostname, now_ts=None):
    """Validate cert/key files, expiry, and exact SAN match; return (SSLContext, not_before, not_after)."""
    if not cert_file or not key_file:
        raise SecurityGateError("cert_file and key_file are required")
    if not os.path.isfile(cert_file) or not os.path.isfile(key_file):
        raise SecurityGateError("certificate or key file missing")
    if cert_file == key_file:
        # Renewal replaces one bundle. Every OpenSSL read uses the same inode.
        with open(cert_file, "rb") as bundle:
            return _verify_tls_pair(f"/proc/self/fd/{bundle.fileno()}", None, expected_hostname, now_ts)
    return _verify_tls_pair(cert_file, key_file, expected_hostname, now_ts)


def _verify_tls_pair(cert_file, key_file, expected_hostname, now_ts):
    try:
        cert_info = ssl._ssl._test_decode_cert(cert_file)
    except Exception as exc:
        raise SecurityGateError(f"failed to decode certificate: {exc}") from exc

    now = time.time() if now_ts is None else now_ts
    try:
        not_before = ssl.cert_time_to_seconds(cert_info["notBefore"])
        not_after = ssl.cert_time_to_seconds(cert_info["notAfter"])
    except Exception as exc:
        raise SecurityGateError(f"invalid certificate validity timestamps: {exc}") from exc

    if now < not_before or now > not_after:
        raise SecurityGateError("certificate is not valid at current time")

    if not _match_cert_hostname(cert_info, expected_hostname):
        raise SecurityGateError(f"certificate SAN does not match hostname {expected_hostname}")

    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    try:
        ctx.load_cert_chain(certfile=cert_file, keyfile=key_file)
    except Exception as exc:
        raise SecurityGateError(f"failed to load TLS cert/key pair: {exc}") from exc
    return ctx, not_before, not_after


def verify_tls_cert(cert_file, key_file, expected_hostname, now_ts=None):
    """Validate cert/key files, expiry, and exact SAN match, returning an SSLContext."""
    ctx, _nb, _na = verify_tls_cert_details(cert_file, key_file, expected_hostname, now_ts=now_ts)
    return ctx


def verify_systemd_listener_binding(tls_sock, machine_sock, config):
    """Verify adopted systemd sockets are listening on the configured address:port and interface."""
    try:
        if tls_sock.getsockopt(socket.SOL_SOCKET, socket.SO_ACCEPTCONN) == 0:
            raise SecurityGateError("tls listener is not in listening state")
        if machine_sock.getsockopt(socket.SOL_SOCKET, socket.SO_ACCEPTCONN) == 0:
            raise SecurityGateError("machine listener is not in listening state")
    except OSError as exc:
        raise SecurityGateError(f"failed to inspect listener socket state: {exc}") from exc

    try:
        sockname = tls_sock.getsockname()
        sock_addr = ipaddress.ip_address(sockname[0].split("%", 1)[0])
        sock_port = int(sockname[1])
        expected_addr = ipaddress.ip_address(config["tailnet_address"])
    except Exception as exc:
        raise SecurityGateError(f"invalid tls listener address: {exc}") from exc

    if sock_addr != expected_addr or sock_port != int(config["port"]):
        raise SecurityGateError(
            f"tls listener bound to {sock_addr}:{sock_port}, expected {expected_addr}:{config['port']}"
        )

    expected_if = config["tailnet_interface"]
    so_bindtodevice = getattr(socket, "SO_BINDTODEVICE", 25)
    try:
        raw_if = tls_sock.getsockopt(socket.SOL_SOCKET, so_bindtodevice, 256)
    except OSError as exc:
        raise SecurityGateError(f"cannot verify SO_BINDTODEVICE on tls listener: {exc}") from exc
    bound_if = raw_if.split(b"\x00", 1)[0].decode("utf-8", errors="replace")
    if bound_if != expected_if:
        raise SecurityGateError(
            f"tls listener bound to interface {bound_if!r}, expected {expected_if!r}"
        )


def adopt_systemd_listeners(environ=None):
    """Adopt named 'tls' and 'machine' systemd socket-activation FDs."""
    env = os.environ if environ is None else environ
    pid_str = env.get("LISTEN_PID")
    fds_str = env.get("LISTEN_FDS")
    names_str = env.get("LISTEN_FDNAMES")
    if not pid_str or not fds_str or not names_str:
        raise SecurityGateError("systemd LISTEN_PID, LISTEN_FDS, and LISTEN_FDNAMES are required")

    try:
        listen_pid = int(pid_str)
        listen_fds = int(fds_str)
    except ValueError as exc:
        raise SecurityGateError(f"invalid LISTEN_PID or LISTEN_FDS: {exc}") from exc

    if listen_pid != os.getpid():
        raise SecurityGateError(f"LISTEN_PID {listen_pid} does not match pid {os.getpid()}")

    names = names_str.split(":")
    if len(names) != listen_fds:
        raise SecurityGateError("LISTEN_FDNAMES count does not match LISTEN_FDS")
    if "tls" not in names or "machine" not in names:
        raise SecurityGateError("both 'tls' and 'machine' named listeners are required")

    adopted = {}
    for idx, name in enumerate(names):
        fd = SD_LISTEN_FDS_START + idx
        if name in ("tls", "machine"):
            os.set_inheritable(fd, False)
            sock = socket.socket(fileno=fd)
            adopted[name] = sock

    if adopted["tls"].family not in (socket.AF_INET, socket.AF_INET6):
        adopted["tls"].close()
        adopted["machine"].close()
        raise SecurityGateError("tls listener must be AF_INET or AF_INET6")

    if adopted["machine"].family != socket.AF_UNIX:
        adopted["tls"].close()
        adopted["machine"].close()
        raise SecurityGateError("machine listener must be AF_UNIX")

    return adopted["tls"], adopted["machine"]


def get_peer_uid(conn):
    """Return the Linux SO_PEERCRED UID for a Unix domain socket connection."""
    fmt = "3i"
    cred = conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize(fmt))
    _pid, uid, _gid = struct.unpack(fmt, cred)
    return uid


def load_owner_verifier(state_dir):
    """Load and validate state_dir/owner.json."""
    owner_path = os.path.join(state_dir, "owner.json")
    with open(owner_path, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict) or data.get("version") != 1 or data.get("algorithm") != "scrypt":
        raise SecurityGateError("invalid owner.json verifier format")
    for key in ("n", "r", "p", "dklen", "salt", "hash", "generation"):
        if key not in data:
            raise SecurityGateError(f"owner.json missing {key}")
    return data


def verify_owner_credential(verifier, candidate):
    """Verify candidate owner credential against scrypt verifier in constant time."""
    if not isinstance(candidate, str) or not candidate:
        return False
    try:
        salt = bytes.fromhex(verifier["salt"])
        expected = bytes.fromhex(verifier["hash"])
        derived = hashlib.scrypt(
            candidate.encode("utf-8"),
            salt=salt,
            n=int(verifier["n"]),
            r=int(verifier["r"]),
            p=int(verifier["p"]),
            dklen=int(verifier["dklen"]),
        )
    except Exception:
        return False
    return hmac.compare_digest(derived, expected)


_PERCENT = 0x25
_BACKSLASH = 0x5C
_HEX_VAL = [-1] * 256
for _digits in (b"0123456789abcdef", b"0123456789ABCDEF"):
    for _idx, _b in enumerate(_digits):
        _HEX_VAL[_b] = _idx

MAX_ECHO_CHECK_BYTES = 2 * 1024 * 1024  # 2 MiB


def contains_credential_echo(body_bytes, secret_value, *, max_work=None):
    """Detect plain and up-to-3-layer mixed percent/backslash/hex/unicode escaped secret echoes.

    Matches machine/lib/key-spell.js semantics and fails closed (returns True) if input is
    uncheckable or exceeds the bounded work budget.
    """
    if not secret_value:
        return False
    if not isinstance(secret_value, str):
        return True
    if body_bytes is None:
        return False
    if not isinstance(body_bytes, (bytes, bytearray)):
        return True
    if len(body_bytes) == 0:
        return False
    if len(body_bytes) > MAX_ECHO_CHECK_BYTES:
        return True

    try:
        needle = secret_value.encode("utf-8")
    except Exception:
        return True
    if not needle:
        return False

    if needle in body_bytes:
        return True
    if b"%" not in body_bytes and b"\\" not in body_bytes:
        return False

    n = len(body_bytes)
    budget = max_work if max_work is not None else max(1_000_000, n * 16)
    work = 0
    # Ring/dict cache per level (1..3) keyed by position
    caches = [{}, {}, {}]

    def spend(cost):
        nonlocal work
        work += cost
        if work > budget:
            raise _EchoBudgetExceeded()

    def at(level, pos):
        if pos >= n:
            return ()
        byte = body_bytes[pos]
        if level == 0 or (byte != _PERCENT and byte != _BACKSLASH):
            return ((byte, pos + 1),)

        cache = caches[level - 1]
        cached = cache.get(pos)
        if cached is not None:
            return cached

        inner = at(level - 1, pos)
        pairs = list(inner)
        seen = set(pairs)

        def add(code, end_pos):
            pair = (code, end_pos)
            if pair not in seen:
                seen.add(pair)
                pairs.append(pair)

        def read_hex(lvl, start_pos, count):
            states = [(0, start_pos)]
            for _ in range(count):
                next_states = []
                for acc, cur_pos in states:
                    for ch, end_p in at(lvl, cur_pos):
                        dv = _HEX_VAL[ch] if ch < 256 else -1
                        if dv >= 0:
                            next_states.append(((acc << 4) | dv, end_p))
                if not next_states:
                    return ()
                states = next_states
                spend(len(states))
            return states

        for code, nxt in inner:
            if code == _PERCENT:
                for val, end_p in read_hex(level - 1, nxt, 2):
                    add(val, end_p)
            elif code == _BACKSLASH:
                for tail, end_p in at(level - 1, nxt):
                    add(tail, end_p)
                    if tail == 0x78:  # 'x'
                        for val, end2 in read_hex(level - 1, end_p, 2):
                            add(val, end2)
                    elif tail == 0x75:  # 'u'
                        for cp, end4 in read_hex(level - 1, end_p, 4):
                            if cp <= 0x7F:
                                add(cp, end4)
                            elif cp <= 0xFF:
                                add(cp, end4)

        res = tuple(pairs)
        cache[pos] = res
        spend(len(res) + 1)
        return res

    class _EchoBudgetExceeded(Exception):
        pass

    try:
        needle_len = len(needle)
        first = needle[0]
        active = {}  # pos -> set of matched indices in needle
        for p in range(n):
            b = body_bytes[p]
            has_escape = b == _PERCENT or b == _BACKSLASH
            cur_matches = active.pop(p, None)
            if not cur_matches and not (has_escape or b == first):
                continue

            pairs = at(3, p) if has_escape else ((b, p + 1),)
            spend(1)
            for c, end_p in pairs:
                if c == first:
                    if needle_len == 1:
                        return True
                    active.setdefault(end_p, set()).add(1)
                if cur_matches:
                    for k in cur_matches:
                        if c == needle[k]:
                            if k + 1 == needle_len:
                                return True
                            active.setdefault(end_p, set()).add(k + 1)
    except (_EchoBudgetExceeded, Exception):
        return True

    return False
