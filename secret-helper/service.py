#!/usr/bin/env python3
"""wheelchair-secret locked broker daemon: Unix machine socket + TLS owner browser server."""

import argparse
import http.server
import json
import os
import signal
import socket
import socketserver
import sys
import threading
import time

from broker_http import execute_upstream_call
from broker_schema import MAX_PROPOSAL_BYTES
from broker_security import (
    SecurityGateError,
    adopt_systemd_listeners,
    disable_core_dumps,
    get_peer_uid,
    verify_no_swap,
    verify_systemd_listener_binding,
    verify_tls_cert_details,
)
from broker_state import BrokerError, BrokerState


MAX_BROWSER_BODY_BYTES = 32 * 1024
MAX_CONCURRENT_REQUESTS = 64
INBOUND_REQUEST_TIMEOUT_SEC = 30.0
REQUIRED_CONFIG_KEYS = {
    "hostname",
    "port",
    "tailnet_address",
    "tailnet_interface",
    "machine_uid",
    "machine_name",
    "state_dir",
    "cert_file",
    "key_file",
    "web_dir",
}

SECURITY_HEADERS = {
    "Content-Security-Policy": (
        "default-src 'none'; script-src 'self'; style-src 'self'; "
        "connect-src 'self'; form-action 'self'; frame-ancestors 'none'"
    ),
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
}

PLACEHOLDER_ASSETS = {
    "/index.html": (
        "text/html; charset=utf-8",
        b"<!doctype html><html lang='en'><head><meta charset='utf-8'>"
        b"<title>Private Secret Entry</title>"
        b"<link rel='stylesheet' href='/entry.css'></head>"
        b"<body><main id='app'>Private Secret Entry</main>"
        b"<script src='/entry.js'></script></body></html>\n",
    ),
    "/entry.js": (
        "application/javascript; charset=utf-8",
        b"// Placeholder asset when web_dir/entry.js is absent.\n",
    ),
    "/entry.css": (
        "text/css; charset=utf-8",
        b"/* Placeholder asset when web_dir/entry.css is absent. */\n",
    ),
}


def load_config(config_path):
    with open(config_path, "r", encoding="utf-8") as fh:
        cfg = json.load(fh)
    if not isinstance(cfg, dict):
        raise ValueError("config must be a JSON object")
    missing = REQUIRED_CONFIG_KEYS - set(cfg)
    if missing:
        raise ValueError(f"config missing required keys: {sorted(missing)}")
    if not isinstance(cfg["port"], int) or isinstance(cfg["port"], bool) or not (1 <= cfg["port"] <= 65535):
        raise ValueError("config.port must be an integer 1..65535")
    if not isinstance(cfg["machine_uid"], int) or isinstance(cfg["machine_uid"], bool) or cfg["machine_uid"] < 0:
        raise ValueError("config.machine_uid must be a non-negative integer")
    if not isinstance(cfg["tailnet_interface"], str) or not cfg["tailnet_interface"].strip():
        raise ValueError("config.tailnet_interface must be a non-empty string")
    return cfg


def _read_bounded_json(handler, max_bytes):
    cl_raw = handler.headers.get("Content-Length")
    if cl_raw is None:
        raise BrokerError("Content-Length required", status=411)
    try:
        length = int(cl_raw)
    except ValueError as exc:
        raise BrokerError("invalid Content-Length", status=400) from exc
    if length < 0 or length > max_bytes:
        raise BrokerError("request body too large", status=413)
    raw = handler.rfile.read(length) if length > 0 else b""
    if len(raw) != length:
        raise BrokerError("incomplete request body", status=400)
    try:
        return json.loads(raw.decode("utf-8"))
    except Exception as exc:
        raise BrokerError("invalid JSON body", status=400) from exc


def _send_json(handler, status, payload, extra_headers=None):
    body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    if extra_headers:
        for k, v in extra_headers.items():
            handler.send_header(k, v)
    handler.end_headers()
    handler.wfile.write(body)


class _BoundedThreadingMixIn(socketserver.ThreadingMixIn):
    daemon_threads = True
    max_concurrent = MAX_CONCURRENT_REQUESTS

    def _ensure_sem(self):
        if not hasattr(self, "_conn_sem"):
            self._conn_sem = threading.Semaphore(self.max_concurrent)

    def process_request(self, request, client_address):
        self._ensure_sem()
        if not self._conn_sem.acquire(timeout=0.5):
            self.close_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self._conn_sem.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._conn_sem.release()

    def handle_error(self, request, client_address):
        # The HTTP parser may fail before the route has checked secret-bearing input.
        pass


class UnixMachineServer(_BoundedThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True

    def __init__(self, sock, broker_state, upstream_ssl_context=None):
        self.broker_state = broker_state
        self.expected_uid = int(broker_state.config["machine_uid"])
        self.upstream_ssl_context = upstream_ssl_context
        socketserver.TCPServer.__init__(self, "", UnixMachineHandler, bind_and_activate=False)
        self.socket.close()
        self.socket = sock

    def server_bind(self):
        pass

    def server_activate(self):
        pass

    def get_request(self):
        conn, addr = self.socket.accept()
        conn.settimeout(INBOUND_REQUEST_TIMEOUT_SEC)
        return conn, addr

    def verify_request(self, request, client_address):
        try:
            return get_peer_uid(request) == self.expected_uid
        except OSError:
            return False


class _BrokerHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    close_connection = True

    def log_message(self, format, *args):
        pass

    def send_error(self, code, message=None, explain=None):
        self.close_connection = True
        _send_json(self, code, {"ok": False, "error": "invalid HTTP request"}, extra_headers=SECURITY_HEADERS)


class UnixMachineHandler(_BrokerHandler):
    def do_POST(self):
        state = self.server.broker_state
        path = self.path.split("?", 1)[0]
        try:
            ctype = (self.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
            if ctype != "application/json":
                raise BrokerError("Content-Type must be application/json", status=415)
            body = _read_bounded_json(self, MAX_PROPOSAL_BYTES)

            if path == "/v1/health":
                res = state.health(body)
            elif path == "/v1/propose":
                res = state.propose(body)
            elif path == "/v1/list":
                res = state.list_tools(body)
            elif path == "/v1/register":
                res = state.register(body)
            elif path == "/v1/status":
                res = state.status(body)
            elif path == "/v1/cancel":
                res = state.cancel(body)
            elif path == "/v1/call":
                ctx = state.prepare_call(body)
                try:
                    res = execute_upstream_call(ctx, ssl_context=self.server.upstream_ssl_context)
                finally:
                    state.finish_call(ctx["grant_id"], ctx["abort_cb"])
                if not res.get("ok"):
                    _send_json(self, 502 if res.get("unknown_outcome") else 400, res)
                    return
            else:
                raise BrokerError("not found", status=404)
            _send_json(self, 200, res)
        except BrokerError as err:
            payload = {"ok": False, "error": err.message}
            payload.update(err.extra)
            _send_json(self, err.status, payload)
        except Exception:
            _send_json(self, 500, {"ok": False, "error": "internal broker error"})

    def do_GET(self):
        _send_json(self, 405, {"ok": False, "error": "method not allowed"})


class TlsBrowserServer(_BoundedThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True

    def __init__(self, sock, ssl_context, broker_state, *, cert_valid_fn=None):
        self.broker_state = broker_state
        self._ssl_lock = threading.Lock()
        self._ssl_context = ssl_context
        self._cert_valid_fn = cert_valid_fn
        cfg = broker_state.config
        host = cfg["hostname"].lower()
        port = cfg["port"]
        self.expected_host = host if port == 443 else f"{host}:{port}"
        self.expected_origin = f"https://{self.expected_host}"
        self.web_dir = cfg["web_dir"]
        socketserver.TCPServer.__init__(self, (cfg["tailnet_address"], port), TlsBrowserHandler, bind_and_activate=False)
        self.socket.close()
        self.socket = sock

    def server_bind(self):
        pass

    def server_activate(self):
        pass

    def swap_ssl_context(self, new_ctx):
        with self._ssl_lock:
            self._ssl_context = new_ctx

    def get_request(self):
        conn, addr = self.socket.accept()
        if self._cert_valid_fn is not None and not self._cert_valid_fn():
            try:
                conn.close()
            except Exception:
                pass
            raise OSError("TLS certificate expired or broker unhealthy")
        conn.settimeout(10.0)
        with self._ssl_lock:
            ctx = self._ssl_context
        try:
            tls_conn = ctx.wrap_socket(conn, server_side=True)
            tls_conn.settimeout(INBOUND_REQUEST_TIMEOUT_SEC)
            return tls_conn, addr
        except Exception:
            try:
                conn.close()
            except Exception:
                pass
            raise


class TlsBrowserHandler(_BrokerHandler):
    def _check_host(self):
        host = (self.headers.get("Host") or "").strip().lower()
        if host != self.server.expected_host:
            raise BrokerError("invalid Host header", status=403)

    def _check_origin(self):
        origin = (self.headers.get("Origin") or "").strip().lower()
        if origin != self.server.expected_origin:
            raise BrokerError("invalid or missing Origin header", status=403)

    def _send_asset(self, route_path):
        asset_name = "index.html" if route_path in ("/", "/index.html") else route_path.lstrip("/")
        norm_route = "/index.html" if asset_name == "index.html" else f"/{asset_name}"
        if norm_route not in PLACEHOLDER_ASSETS:
            _send_json(self, 404, {"ok": False, "error": "not found"}, extra_headers=SECURITY_HEADERS)
            return

        mime, fallback = PLACEHOLDER_ASSETS[norm_route]
        disk_path = os.path.join(self.server.web_dir, asset_name)
        data = None
        if os.path.isfile(disk_path):
            try:
                with open(disk_path, "rb") as fh:
                    data = fh.read()
            except OSError:
                data = None
        if data is None:
            data = fallback

        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        for k, v in SECURITY_HEADERS.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        try:
            self._check_host()
            path = self.path.split("?", 1)[0]
            self._send_asset(path)
        except BrokerError as err:
            _send_json(self, err.status, {"ok": False, "error": err.message}, extra_headers=SECURITY_HEADERS)
        except Exception:
            _send_json(self, 500, {"ok": False, "error": "internal error"}, extra_headers=SECURITY_HEADERS)

    def do_POST(self):
        state = self.server.broker_state
        path = self.path.split("?", 1)[0]
        try:
            self._check_host()
            self._check_origin()
            ctype = (self.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
            if ctype != "application/json":
                raise BrokerError("Content-Type must be application/json", status=415)
            body = _read_bounded_json(self, MAX_BROWSER_BODY_BYTES)

            if path == "/api/login":
                client_ip = self.client_address[0] if self.client_address else "unknown"
                res = state.login(body, client_ip=client_ip)
            elif path in (
                "/api/overview",
                "/api/review",
                "/api/submit",
                "/api/receipt",
                "/api/approve",
                "/api/reject",
                "/api/disable",
                "/api/remove",
            ):
                token = state.authenticate_session(self.headers.get("Authorization"))
                if path == "/api/overview":
                    res = state.overview(body)
                elif path == "/api/review":
                    res = state.review(body, token)
                elif path == "/api/submit":
                    res = state.submit(body, token)
                elif path == "/api/receipt":
                    res = state.receipt(body)
                elif path == "/api/approve":
                    res = state.approve(body)
                elif path == "/api/reject":
                    res = state.reject(body)
                elif path == "/api/disable":
                    res = state.disable(body)
                elif path == "/api/remove":
                    res = state.remove(body)
            else:
                raise BrokerError("not found", status=404)

            _send_json(self, 200, res, extra_headers=SECURITY_HEADERS)
        except BrokerError as err:
            payload = {"ok": False, "error": err.message}
            payload.update(err.extra)
            _send_json(self, err.status, payload, extra_headers=SECURITY_HEADERS)
        except Exception:
            _send_json(self, 500, {"ok": False, "error": "internal error"}, extra_headers=SECURITY_HEADERS)


class BrokerDaemon:
    """Coordinates security gates, both servers, SIGHUP TLS reload, and SIGTERM shutdown."""

    def __init__(
        self,
        config,
        *,
        tls_sock=None,
        machine_sock=None,
        skip_system_gates_for_test=False,
        upstream_ssl_context=None,
        time_fn=None,
        monotonic_fn=None,
        sweep_interval_s=1.0,
    ):
        if not isinstance(sweep_interval_s, (int, float)) or isinstance(sweep_interval_s, bool) or not 0 < sweep_interval_s <= 60:
            raise ValueError("sweep_interval_s must be in (0, 60]")
        self.config = config
        self._time_fn = time_fn or time.time
        self._sweep_interval_s = float(sweep_interval_s)
        self._poll_interval = 0.02 if skip_system_gates_for_test else 0.5
        self._cert_lock = threading.Lock()
        self._shutting_down = False

        if not skip_system_gates_for_test:
            disable_core_dumps()
            verify_no_swap()

        now_ts = self._time_fn()
        ssl_ctx, not_before, not_after = verify_tls_cert_details(
            config["cert_file"], config["key_file"], config["hostname"], now_ts=now_ts
        )
        self._cert_not_before = not_before
        self._cert_not_after = not_after

        if tls_sock is None or machine_sock is None:
            tls_sock, machine_sock = adopt_systemd_listeners()
            if not skip_system_gates_for_test:
                verify_systemd_listener_binding(tls_sock, machine_sock, config)

        self.state = BrokerState(
            config,
            time_fn=time_fn,
            monotonic_fn=monotonic_fn,
            gate_check_fn=self._check_runtime_gates,
        )
        self.tls_server = TlsBrowserServer(
            tls_sock,
            ssl_ctx,
            self.state,
            cert_valid_fn=self._is_tls_ready,
        )
        self.unix_server = UnixMachineServer(machine_sock, self.state, upstream_ssl_context=upstream_ssl_context)
        self._threads = []
        self._sweep_thread = None
        self._sweep_stop = threading.Event()
        self._stop_event = threading.Event()

    def _is_tls_ready(self):
        if self._shutting_down:
            return False
        now_s = self._time_fn()
        with self._cert_lock:
            nb = self._cert_not_before
            na = self._cert_not_after
        if now_s < nb or now_s > na:
            self.state.set_unhealthy("TLS certificate expired or not yet valid")
            self.state.clear_secrets_and_abort()
            return False
        if self.state.unhealthy_reason:
            return False
        return True

    def _check_runtime_gates(self, now_ms):
        if self._shutting_down:
            return "broker shutting down"
        now_s = now_ms / 1000.0
        with self._cert_lock:
            nb = self._cert_not_before
            na = self._cert_not_after
        if now_s < nb or now_s > na:
            self.state.clear_secrets_and_abort()
            return "TLS certificate expired or not yet valid"
        for label, srv in (("tls", self.tls_server), ("machine", self.unix_server)):
            sock = getattr(srv, "socket", None)
            if sock is None or sock.fileno() < 0:
                self.state.clear_secrets_and_abort()
                return f"{label} listener lost"
            try:
                if sock.getsockopt(socket.SOL_SOCKET, socket.SO_ACCEPTCONN) == 0:
                    self.state.clear_secrets_and_abort()
                    return f"{label} listener not accepting connections"
            except OSError:
                self.state.clear_secrets_and_abort()
                return f"{label} listener unavailable"
        return None

    def start(self):
        self._sweep_stop.clear()
        poll = {"poll_interval": self._poll_interval}
        t_tls = threading.Thread(target=self.tls_server.serve_forever, kwargs=poll, name="tls-browser", daemon=True)
        t_unix = threading.Thread(target=self.unix_server.serve_forever, kwargs=poll, name="unix-machine", daemon=True)
        t_sweep = threading.Thread(target=self._sweep_loop, name="housekeeping-sweep", daemon=True)
        t_tls.start()
        t_unix.start()
        t_sweep.start()
        self._sweep_thread = t_sweep
        self._threads = [t_tls, t_unix, t_sweep]

    def _sweep_loop(self):
        while not self._sweep_stop.is_set():
            if not self._shutting_down:
                try:
                    self.state.sweep()
                except BrokerError:
                    pass
                except Exception:
                    self.state.set_unhealthy("credential housekeeping failed")
                    self.state.clear_secrets_and_abort()
                    return
            self._sweep_stop.wait(self._sweep_interval_s)

    def reload_tls(self):
        """Reload TLS cert/key on SIGHUP without clearing active grants. Fail closed on error."""
        try:
            now_ts = self._time_fn()
            new_ctx, nb, na = verify_tls_cert_details(
                self.config["cert_file"], self.config["key_file"], self.config["hostname"], now_ts=now_ts
            )
            with self._cert_lock:
                self._cert_not_before = nb
                self._cert_not_after = na
            self.tls_server.swap_ssl_context(new_ctx)
            return True
        except Exception as exc:
            self.state.set_unhealthy(f"TLS reload failed: {type(exc).__name__}")
            self.state.clear_secrets_and_abort()
            try:
                self.tls_server.shutdown()
                self.tls_server.server_close()
            except Exception:
                pass
            return False

    def shutdown(self):
        self._shutting_down = True
        self._sweep_stop.set()
        self.state.clear_secrets_and_abort()
        if self._sweep_thread is not None and self._sweep_thread.is_alive():
            if threading.current_thread() is not self._sweep_thread:
                self._sweep_thread.join(timeout=2.0)
        for srv in (self.tls_server, self.unix_server):
            try:
                srv.shutdown()
            except Exception:
                pass
            try:
                srv.server_close()
            except Exception:
                pass
        self._stop_event.set()

    def wait(self):
        self._stop_event.wait()


def main(argv=None):
    parser = argparse.ArgumentParser(description="Run the wheelchair-secret broker daemon.")
    parser.add_argument("--config", required=True, help="Path to /etc/wheelchair-secret/config.json")
    args = parser.parse_args(argv)

    try:
        cfg = load_config(args.config)
        daemon = BrokerDaemon(cfg)
    except (OSError, ValueError, SecurityGateError, BrokerError) as exc:
        print(f"wheelchair-secret startup failed closed: {exc}", file=sys.stderr)
        return 1

    def _on_sighup(_signum, _frame):
        threading.Thread(target=daemon.reload_tls, daemon=True).start()

    def _on_sigterm(_signum, _frame):
        threading.Thread(target=daemon.shutdown, daemon=True).start()

    signal.signal(signal.SIGHUP, _on_sighup)
    signal.signal(signal.SIGTERM, _on_sigterm)
    signal.signal(signal.SIGINT, _on_sigterm)

    daemon.start()
    daemon.wait()
    return 0


if __name__ == "__main__":
    sys.exit(main())
