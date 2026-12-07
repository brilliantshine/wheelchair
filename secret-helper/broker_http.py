"""Bounded HTTPS upstream operation runner with whole-op deadline, TLS verification, no redirects, echo check, and projection."""

import json
import socket
import ssl
import threading
import time
import urllib.parse

from broker_schema import project_response
from broker_security import contains_credential_echo


MAX_RESPONSE_BYTES = 1024 * 1024  # 1 MiB
MAX_HEADER_BYTES = 64 * 1024      # 64 KiB
UPSTREAM_TIMEOUT_SEC = 15.0


class _AbortError(Exception):
    pass


class _DeadlineError(TimeoutError):
    pass


class _ProtocolError(ValueError):
    pass


def _reject_non_json_constant(_value):
    raise ValueError("invalid JSON constant")


class _BufferedSocketReader:
    def __init__(self, sock, deadline, abort_event):
        self.sock = sock
        self.deadline = deadline
        self.abort_event = abort_event
        self.buf = bytearray()

    def _remaining(self):
        if self.abort_event.is_set():
            raise _AbortError("operation aborted")
        rem = self.deadline - time.monotonic()
        if rem <= 0:
            raise _DeadlineError("operation deadline exceeded")
        return rem

    def _recv_into_buf(self):
        rem = self._remaining()
        self.sock.settimeout(rem)
        chunk = self.sock.recv(16384)
        if self.abort_event.is_set():
            raise _AbortError("operation aborted")
        if self.deadline - time.monotonic() <= 0 and not chunk:
            raise _DeadlineError("operation deadline exceeded")
        return chunk

    def read_line(self, max_len):
        while True:
            idx = self.buf.find(b"\n")
            if idx != -1:
                if idx > max_len:
                    raise _ProtocolError("line exceeds header limit")
                line = bytes(self.buf[:idx])
                del self.buf[:idx + 1]
                if line.endswith(b"\r"):
                    line = line[:-1]
                return line
            if len(self.buf) > max_len:
                raise _ProtocolError("line exceeds header limit")
            chunk = self._recv_into_buf()
            if not chunk:
                raise EOFError("unexpected EOF reading line")
            self.buf.extend(chunk)

    def read_exact(self, n):
        out = bytearray()
        if self.buf:
            take = min(n, len(self.buf))
            out.extend(self.buf[:take])
            del self.buf[:take]
        while len(out) < n:
            chunk = self._recv_into_buf()
            if not chunk:
                raise EOFError("unexpected EOF reading body")
            need = n - len(out)
            if len(chunk) <= need:
                out.extend(chunk)
            else:
                out.extend(chunk[:need])
                self.buf.extend(chunk[need:])
        return bytes(out)

    def read_until_eof(self, max_bytes):
        total = len(self.buf)
        if total > max_bytes:
            raise _ProtocolError("response body exceeds limit")
        chunks = [bytes(self.buf)] if self.buf else []
        self.buf.clear()
        while True:
            chunk = self._recv_into_buf()
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                raise _ProtocolError("response body exceeds limit")
            chunks.append(chunk)
        return b"".join(chunks)


def _parse_status_line(line):
    parts = line.split(None, 2)
    if len(parts) < 2 or not parts[0].startswith(b"HTTP/1."):
        raise _ProtocolError("malformed HTTP status line")
    code_bytes = parts[1]
    if len(code_bytes) != 3 or not code_bytes.isdigit():
        raise _ProtocolError("invalid HTTP status code")
    status = int(code_bytes.decode("ascii"))
    if not (100 <= status <= 599):
        raise _ProtocolError("HTTP status out of range")
    return status


def _read_headers(reader, budget_left):
    headers = {}
    while True:
        line = reader.read_line(budget_left)
        budget_left -= len(line) + 2
        if budget_left < 0:
            raise _ProtocolError("headers exceed limit")
        if line == b"":
            return headers
        if b":" not in line:
            raise _ProtocolError("malformed header line")
        name_b, val_b = line.split(b":", 1)
        name = name_b.decode("latin-1").strip().lower()
        val = val_b.decode("latin-1").strip()
        if name in headers:
            headers[name] = f"{headers[name]}, {val}"
        else:
            headers[name] = val


def _read_chunked_body(reader, max_bytes):
    chunks = []
    total = 0
    while True:
        size_line = reader.read_line(4096)
        semi = size_line.find(b";")
        if semi != -1:
            size_line = size_line[:semi]
        try:
            chunk_size = int(size_line.strip(), 16)
        except ValueError as exc:
            raise _ProtocolError("invalid chunk size") from exc
        if chunk_size < 0:
            raise _ProtocolError("negative chunk size")
        if chunk_size == 0:
            # Consume trailing headers until empty line
            while True:
                trailer = reader.read_line(4096)
                if trailer == b"":
                    break
            return b"".join(chunks)
        total += chunk_size
        if total > max_bytes:
            raise _ProtocolError("chunked body exceeds limit")
        data = reader.read_exact(chunk_size)
        chunks.append(data)
        crlf = reader.read_exact(2)
        if crlf != b"\r\n":
            raise _ProtocolError("missing CRLF after chunk")


def _build_request_bytes(call_ctx, parsed):
    headers = [
        f"Host: {parsed.netloc}",
        "Accept: application/json",
        "Connection: close",
    ]
    cred = call_ctx["credential"]
    if cred["type"] == "bearer":
        headers.append(f"Authorization: Bearer {call_ctx['secret']}")
    else:
        headers.append(f"{cred['name']}: {call_ctx['secret']}")

    body_bytes = call_ctx["body_bytes"]
    if body_bytes is not None:
        headers.append("Content-Type: application/json")
        headers.append(f"Content-Length: {len(body_bytes)}")

    head = (
        f"{call_ctx['method']} {call_ctx['path_and_query']} HTTP/1.1\r\n"
        + "\r\n".join(headers)
        + "\r\n\r\n"
    ).encode("latin-1")
    if body_bytes is not None:
        return head + body_bytes
    return head


def execute_upstream_call(call_ctx, *, ssl_context=None, timeout=UPSTREAM_TIMEOUT_SEC, max_bytes=MAX_RESPONSE_BYTES):
    """Execute a single bounded HTTPS call. Never retries, never follows redirects, never leaks secret."""
    parsed = urllib.parse.urlsplit(call_ctx["origin"])
    host = parsed.hostname
    port = parsed.port or 443

    ctx = ssl_context or ssl.create_default_context()
    ctx.check_hostname = True
    ctx.verify_mode = ssl.CERT_REQUIRED

    abort_event = call_ctx["abort_event"]
    register_hook = call_ctx.get("register_abort_hook")

    if abort_event.is_set():
        return {"ok": False, "error": "grant revoked before dispatch", "unknown_outcome": False}

    deadline = time.monotonic() + float(timeout)
    sock_lock = threading.Lock()
    active_sock = [None]

    def _abort_socket():
        with sock_lock:
            s = active_sock[0]
        if s is not None:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            try:
                s.close()
            except OSError:
                pass

    if register_hook is not None:
        register_hook(_abort_socket)

    dispatched = False
    status = None
    raw_sock = None
    tls_sock = None

    try:
        # 1. DNS resolution (pre-dispatch)
        if deadline - time.monotonic() <= 0:
            return {"ok": False, "error": "upstream operation timed out before dispatch", "unknown_outcome": False}
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        if not infos:
            return {"ok": False, "error": "upstream DNS resolution returned no addresses", "unknown_outcome": False}
        if abort_event.is_set():
            return {"ok": False, "error": "grant revoked before dispatch", "unknown_outcome": False}

        # 2. TCP connect (pre-dispatch)
        last_err = None
        for family, socktype, proto, _canonname, sockaddr in infos:
            rem = deadline - time.monotonic()
            if rem <= 0:
                return {"ok": False, "error": "upstream operation timed out before dispatch", "unknown_outcome": False}
            if abort_event.is_set():
                return {"ok": False, "error": "grant revoked before dispatch", "unknown_outcome": False}
            s = socket.socket(family, socktype, proto)
            try:
                s.settimeout(rem)
                with sock_lock:
                    active_sock[0] = s
                if abort_event.is_set():
                    s.close()
                    return {"ok": False, "error": "grant revoked before dispatch", "unknown_outcome": False}
                s.connect(sockaddr)
                raw_sock = s
                break
            except OSError as exc:
                last_err = exc
                with sock_lock:
                    if active_sock[0] is s:
                        active_sock[0] = None
                try:
                    s.close()
                except OSError:
                    pass
        if raw_sock is None:
            return {
                "ok": False,
                "error": f"upstream connect failed before dispatch: {type(last_err).__name__}" if last_err else "upstream connect failed",
                "unknown_outcome": False,
            }

        # 3. TLS handshake (pre-dispatch)
        rem = deadline - time.monotonic()
        if rem <= 0:
            return {"ok": False, "error": "upstream TLS handshake timed out before dispatch", "unknown_outcome": False}
        if abort_event.is_set():
            return {"ok": False, "error": "grant revoked before dispatch", "unknown_outcome": False}
        raw_sock.settimeout(rem)
        tls_sock = ctx.wrap_socket(raw_sock, server_hostname=host)
        with sock_lock:
            active_sock[0] = tls_sock

        if abort_event.is_set():
            return {"ok": False, "error": "grant revoked before dispatch", "unknown_outcome": False}

        # 4. Build and dispatch request
        req_bytes = _build_request_bytes(call_ctx, parsed)
        rem = deadline - time.monotonic()
        if rem <= 0:
            return {"ok": False, "error": "upstream deadline exceeded before dispatch", "unknown_outcome": False}
        tls_sock.settimeout(rem)
        dispatched = True
        tls_sock.sendall(req_bytes)

        if abort_event.is_set():
            return {"ok": False, "error": "operation aborted due to grant removal or shutdown", "unknown_outcome": True}

        # 5. Read final HTTP status line (skipping 1xx interim responses)
        reader = _BufferedSocketReader(tls_sock, deadline, abort_event)
        while True:
            status_line = reader.read_line(8192)
            parsed_status = _parse_status_line(status_line)
            if 100 <= parsed_status < 200:
                _read_headers(reader, MAX_HEADER_BYTES)
                continue
            status = parsed_status
            break

        # 6. Redirects (3xx): preserve final HTTP status and never follow
        if 300 <= status < 400:
            return {
                "ok": False,
                "error": "upstream redirect rejected",
                "http_status": status,
                "unknown_outcome": False,
                "data_available": False,
                "data": None,
            }

        # 7. Error statuses (4xx/5xx): preserve status, never carry raw response data/projection
        if status >= 400:
            return {
                "ok": True,
                "http_status": status,
                "data_available": False,
                "data": None,
            }

        # 8. Status-only / no-body statuses (204, 205, HEAD)
        if status in (204, 205) or call_ctx["method"] == "HEAD":
            return {
                "ok": True,
                "http_status": status,
                "data_available": False,
                "data": None,
            }

        # 9. Read headers (if headers are incomplete/malformed/timed-out, status is still preserved!)
        try:
            headers = _read_headers(reader, MAX_HEADER_BYTES)
        except Exception:
            return {
                "ok": True,
                "http_status": status,
                "data_available": False,
                "data": None,
            }

        # 10. Read bounded body
        try:
            te = headers.get("transfer-encoding", "").lower()
            if "chunked" in te:
                raw_body = _read_chunked_body(reader, max_bytes)
            elif "content-length" in headers:
                try:
                    cl = int(headers["content-length"].split(",", 1)[0].strip())
                except ValueError:
                    cl = -1
                if cl < 0 or cl > max_bytes:
                    raise _ProtocolError("invalid or oversized content-length")
                raw_body = reader.read_exact(cl) if cl > 0 else b""
            else:
                raw_body = reader.read_until_eof(max_bytes)
        except Exception:
            return {
                "ok": True,
                "http_status": status,
                "data_available": False,
                "data": None,
            }

        if not raw_body:
            return {
                "ok": True,
                "http_status": status,
                "data_available": False,
                "data": None,
            }

        # 11. Echo guard on raw body BEFORE parse
        if contains_credential_echo(raw_body, call_ctx["secret"]):
            return {
                "ok": True,
                "http_status": status,
                "data_available": False,
                "data": None,
            }

        if not call_ctx["response_paths"]:
            return {
                "ok": True,
                "http_status": status,
                "data_available": False,
                "data": None,
            }

        try:
            parsed_json = json.loads(raw_body.decode("utf-8"), parse_constant=_reject_non_json_constant)
        except Exception:
            return {
                "ok": True,
                "http_status": status,
                "data_available": False,
                "data": None,
            }

        projected = project_response(parsed_json, call_ctx["response_paths"])
        if projected is None:
            return {
                "ok": True,
                "http_status": status,
                "data_available": False,
                "data": None,
            }

        # 12. Echo guard on final projected serialized JSON BEFORE release
        projected_bytes = json.dumps(projected, separators=(",", ":"), allow_nan=False).encode("utf-8")
        if len(projected_bytes) > max_bytes or contains_credential_echo(projected_bytes, call_ctx["secret"]):
            return {
                "ok": True,
                "http_status": status,
                "data_available": False,
                "data": None,
            }

        return {
            "ok": True,
            "http_status": status,
            "data_available": True,
            "data": projected,
        }
    except Exception:
        if status is not None:
            if 300 <= status < 400:
                return {
                    "ok": False,
                    "error": "upstream redirect rejected",
                    "http_status": status,
                    "unknown_outcome": False,
                    "data_available": False,
                    "data": None,
                }
            return {
                "ok": True,
                "http_status": status,
                "data_available": False,
                "data": None,
            }
        if not dispatched:
            return {
                "ok": False,
                "error": "upstream request failed before dispatch",
                "unknown_outcome": False,
            }
        return {
            "ok": False,
            "error": "upstream request failed before final HTTP status",
            "unknown_outcome": True,
        }
    finally:
        with sock_lock:
            s = active_sock[0]
            active_sock[0] = None
        for sock_obj in (s, tls_sock, raw_sock):
            if sock_obj is not None:
                try:
                    sock_obj.close()
                except OSError:
                    pass
