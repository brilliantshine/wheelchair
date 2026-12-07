"""Test helpers: temp certs, Unix/TLS HTTP clients, fake clock, and HTTPS fixture servers."""

import http.client
import http.server
import json
import os
import socket
import ssl
import subprocess
import sys
import threading
import time

SECRET_HELPER_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if SECRET_HELPER_DIR not in sys.path:
    sys.path.insert(0, SECRET_HELPER_DIR)


class FakeClock:
    def __init__(self, start_epoch=None):
        self._lock = threading.Lock()
        self.wall = float(time.time() if start_epoch is None else start_epoch)
        self.mono_ns = 1_000_000_000_000

    def time(self):
        with self._lock:
            return self.wall

    def monotonic_ns(self):
        with self._lock:
            return self.mono_ns

    def advance(self, seconds):
        with self._lock:
            self.wall += seconds
            self.mono_ns += int(seconds * 1_000_000_000)

    def jump_wall_only(self, seconds):
        with self._lock:
            self.wall += seconds


def generate_test_cert(directory, hostname="127.0.0.1", days=30, start_offset_days=0):
    """Generate a self-signed cert+key with SAN for hostname (or IP) using openssl."""
    cert_path = os.path.join(directory, f"{hostname.replace(':', '_')}.crt")
    key_path = os.path.join(directory, f"{hostname.replace(':', '_')}.key")
    ext_path = os.path.join(directory, f"{hostname.replace(':', '_')}.ext")

    is_ip = all(c.isdigit() or c == "." for c in hostname)
    san_line = f"subjectAltName=IP:{hostname}" if is_ip else f"subjectAltName=DNS:{hostname}"
    with open(ext_path, "w", encoding="utf-8") as fh:
        fh.write(f"[req]\ndistinguished_name=dn\n[dn]\nCN={hostname}\n[ext]\n{san_line}\n")

    if start_offset_days == 0:
        cmd = [
            "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
            "-keyout", key_path, "-out", cert_path,
            "-days", str(days), "-subj", f"/CN={hostname}",
            "-addext", san_line,
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        # Generate expired cert using openssl ca orfaketime-free -not_before/-not_after if needed;
        # OpenSSL 3 supports -x509 with -days, or we can test expiry via now_ts in verify_tls_cert.
        cmd = [
            "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
            "-keyout", key_path, "-out", cert_path,
            "-days", str(days), "-subj", f"/CN={hostname}",
            "-addext", san_line,
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return cert_path, key_path


class UnixHTTPConnection(http.client.HTTPConnection):
    def __init__(self, socket_path, timeout=5):
        super().__init__("localhost", timeout=timeout)
        self.socket_path = socket_path

    def connect(self):
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        sock.settimeout(self.timeout)
        try:
            sock.connect(self.socket_path)
        except OSError:
            sock.close()
            raise
        self.sock = sock


def unix_post(socket_path, path, payload):
    conn = UnixHTTPConnection(socket_path)
    body = json.dumps(payload).encode("utf-8")
    try:
        conn.request("POST", path, body=body, headers={"Content-Type": "application/json", "Content-Length": str(len(body))})
        resp = conn.getresponse()
        return resp.status, json.loads(resp.read().decode("utf-8"))
    finally:
        conn.close()


def tls_request(port, method, path, *, host, origin=None, token=None, payload=None, ca_file=None, extra_headers=None):
    ctx = ssl.create_default_context(cafile=ca_file) if ca_file else ssl._create_unverified_context()
    conn = http.client.HTTPSConnection("127.0.0.1", port=port, context=ctx, timeout=5)
    headers = {"Host": host}
    if origin is not None:
        headers["Origin"] = origin
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    if extra_headers:
        headers.update(extra_headers)
    body = None
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
        headers["Content-Length"] = str(len(body))
    conn.request(method, path, body=body, headers=headers)
    resp = conn.getresponse()
    raw = resp.read()
    resp_headers = {k.lower(): v for k, v in resp.getheaders()}
    conn.close()
    return resp.status, resp_headers, raw


class FixtureUpstreamServer:
    """Isolated HTTPS upstream server that records requests and runs a custom handler."""

    def __init__(self, cert_file, key_file, handler_fn):
        self.requests = []
        self._handler_fn = handler_fn
        parent = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, format, *args):
                pass

            def _handle(self):
                length = int(self.headers.get("Content-Length") or "0")
                body = self.rfile.read(length) if length > 0 else b""
                parent.requests.append({
                    "method": self.command,
                    "path": self.path,
                    "headers": {k.lower(): v for k, v in self.headers.items()},
                    "body": body,
                })
                try:
                    parent._handler_fn(self, body)
                except (BrokenPipeError, ConnectionResetError, ssl.SSLEOFError):
                    # The broker closes fixture connections on withholding, deadline, or revocation.
                    pass

            do_GET = _handle
            do_POST = _handle
            do_PUT = _handle
            do_PATCH = _handle
            do_DELETE = _handle
            do_HEAD = _handle

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=cert_file, keyfile=key_file)
        self.server.socket = ctx.wrap_socket(self.server.socket, server_side=True)
        self.port = self.server.server_address[1]
        self.origin = f"https://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()
