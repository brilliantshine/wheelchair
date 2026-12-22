"""Unit tests for Spec §2: approved tools, two HTTPS origins, projection, redirects, path escapes, echo refusal."""

import json
import os
import shutil
import socket
import ssl
import tempfile
import threading
import time
import unittest

from broker_http import execute_upstream_call
from broker_security import contains_credential_echo
from helpers import FakeClock, FixtureUpstreamServer, generate_test_cert, tls_request, unix_post
from enroll import enroll_owner
from service import BrokerDaemon


class TestToolsAndHttp(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._cls_tmp = tempfile.TemporaryDirectory()
        cls._tpl_cert, cls._tpl_key = generate_test_cert(cls._cls_tmp.name, "127.0.0.1")
        cls._tpl_state = os.path.join(cls._cls_tmp.name, "state")
        os.makedirs(cls._tpl_state, mode=0o700)
        cls._tpl_cred, _ = enroll_owner(cls._tpl_state)

    @classmethod
    def tearDownClass(cls):
        cls._cls_tmp.cleanup()

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name
        self.state_dir = os.path.join(self.dir, "state")
        os.makedirs(self.state_dir, mode=0o700)
        self.cert_file = os.path.join(self.dir, "127.0.0.1.crt")
        self.key_file = os.path.join(self.dir, "127.0.0.1.key")
        shutil.copy2(self._tpl_cert, self.cert_file)
        shutil.copy2(self._tpl_key, self.key_file)
        shutil.copy2(os.path.join(self._tpl_state, "owner.json"), os.path.join(self.state_dir, "owner.json"))
        self.cred = self._tpl_cred

        self.upstream_ctx = ssl.create_default_context(cafile=self.cert_file)
        self.clock = FakeClock()

        tls_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        tls_sock.bind(("127.0.0.1", 0))
        tls_sock.listen(16)
        self.port = tls_sock.getsockname()[1]

        self.sock_path = os.path.join(self.dir, "machine.sock")
        mach_sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        mach_sock.bind(self.sock_path)
        mach_sock.listen(16)

        cfg = {
            "hostname": "127.0.0.1",
            "port": self.port,
            "tailnet_address": "127.0.0.1",
            "tailnet_interface": "lo",
            "machine_uid": os.getuid(),
            "machine_name": "test-box",
            "state_dir": self.state_dir,
            "cert_file": self.cert_file,
            "key_file": self.key_file,
            "web_dir": os.path.join(self.dir, "web"),
        }
        self.daemon = BrokerDaemon(
            cfg,
            tls_sock=tls_sock,
            machine_sock=mach_sock,
            skip_system_gates_for_test=True,
            upstream_ssl_context=self.upstream_ctx,
            time_fn=self.clock.time,
            monotonic_fn=self.clock.monotonic_ns,
        )
        self.daemon.start()
        self.host = f"127.0.0.1:{self.port}"
        self.origin = f"https://{self.host}"

        st, _, raw = tls_request(
            self.port, "POST", "/api/login", host=self.host, origin=self.origin,
            payload={"credential": self.cred}, ca_file=self.cert_file
        )
        self.assertEqual(st, 200)
        self.token = json.loads(raw)["token"]
        self.servers = []

    def tearDown(self):
        for s in self.servers:
            s.close()
        self.daemon.shutdown()
        self.tmp.cleanup()

    def _make_upstream(self, handler_fn):
        srv = FixtureUpstreamServer(self.cert_file, self.key_file, handler_fn)
        self.servers.append(srv)
        return srv

    def _approve_and_supply(self, proposal, key_value):
        st, prop = unix_post(self.sock_path, "/v1/propose", proposal)
        self.assertEqual(st, 200, prop)
        st, _, raw = tls_request(
            self.port, "POST", "/api/approve", host=self.host, origin=self.origin,
            token=self.token, payload={"proposal_id": prop["proposal_id"]}, ca_file=self.cert_file
        )
        self.assertEqual(st, 200, raw)
        tool = json.loads(raw)["tool"]
        _, h = unix_post(self.sock_path, "/v1/health", {})
        _, reg = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": f"adm-{tool['revision']}",
            "deadline": h["now"] + 600_000,
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "why": "test key",
        })
        _, _, rev_raw = tls_request(
            self.port, "POST", "/api/review", host=self.host, origin=self.origin,
            token=self.token, payload={"code": reg["code"]}, ca_file=self.cert_file
        )
        att_id = json.loads(rev_raw)["attempt_id"]
        st, _, sub_raw = tls_request(
            self.port, "POST", "/api/submit", host=self.host, origin=self.origin,
            token=self.token, payload={"attempt_id": att_id, "key": key_value}, ca_file=self.cert_file
        )
        self.assertEqual(st, 200, sub_raw)
        return tool

    def test_two_origins_different_auth_two_ops_and_projection(self):
        def h_bearer(req, body):
            if req.command == "GET" and req.path.startswith("/items/"):
                payload = {
                    "id": 42,
                    "secret_sibling": "should-not-appear",
                    "nested": {"deep": "x"},
                    "tags": [{"name": "alpha", "internal": 1}, {"name": "beta", "internal": 2}],
                }
                data = json.dumps(payload).encode("utf-8")
                req.send_response(200)
                req.send_header("Content-Length", str(len(data)))
                req.end_headers()
                req.wfile.write(data)
            else:
                req.send_response(204)
                req.end_headers()

        def h_header(req, body):
            data = json.dumps({"ok": True, "echo_body": json.loads(body)["name"]}).encode("utf-8")
            req.send_response(201)
            req.send_header("Content-Length", str(len(data)))
            req.end_headers()
            req.wfile.write(data)

        srv1 = self._make_upstream(h_bearer)
        srv2 = self._make_upstream(h_header)

        tool1 = self._approve_and_supply({
            "version": 1,
            "label": "Bearer Service",
            "origin": srv1.origin,
            "credential": {"type": "bearer"},
            "operations": [
                {
                    "id": "get_item",
                    "method": "GET",
                    "path": "/items/{item_id}",
                    "arguments": {"path": {"item_id": {"type": "string", "required": True}}},
                    "response": [["id"], ["tags", None, "name"], ["nested"]],  # nested is non-scalar -> omitted
                },
                {
                    "id": "delete_item",
                    "method": "DELETE",
                    "path": "/items/{item_id}",
                    "arguments": {"path": {"item_id": {"type": "string", "required": True}}},
                    "response": [],
                },
            ],
        }, "bearer-tok-xyz")

        tool2 = self._approve_and_supply({
            "version": 1,
            "label": "Header Service",
            "origin": srv2.origin,
            "credential": {"type": "header", "name": "X-Api-Key"},
            "operations": [
                {
                    "id": "create",
                    "method": "POST",
                    "path": "/v1/create",
                    "arguments": {"body": {"name": {"type": "string", "required": True}}},
                    "response": [["ok"], ["echo_body"]],
                },
            ],
        }, "header-tok-abc")

        # Op 1 on tool1
        st, res1 = unix_post(self.sock_path, "/v1/call", {
            "tool_id": tool1["tool_id"],
            "revision": tool1["revision"],
            "operation_id": "get_item",
            "args": {"path": {"item_id": "abc 123"}},
        })
        self.assertEqual(st, 200)
        self.assertTrue(res1["ok"])
        self.assertEqual(res1["http_status"], 200)
        self.assertEqual(res1["data"], {"id": 42, "tags": [{"name": "alpha"}, {"name": "beta"}]})
        self.assertEqual(srv1.requests[0]["path"], "/items/abc%20123")
        self.assertEqual(srv1.requests[0]["headers"]["authorization"], "Bearer bearer-tok-xyz")

        # Op 2 on tool1 (204 empty response, no retry)
        st, res2 = unix_post(self.sock_path, "/v1/call", {
            "tool_id": tool1["tool_id"],
            "revision": tool1["revision"],
            "operation_id": "delete_item",
            "args": {"path": {"item_id": "item-9"}},
        })
        self.assertEqual(st, 200)
        self.assertEqual(res2["http_status"], 204)
        self.assertFalse(res2["data_available"])
        self.assertEqual(len(srv1.requests), 2)

        # Op on tool2 (custom header)
        st, res3 = unix_post(self.sock_path, "/v1/call", {
            "tool_id": tool2["tool_id"],
            "revision": tool2["revision"],
            "operation_id": "create",
            "args": {"body": {"name": "widget"}},
        })
        self.assertEqual(st, 200)
        self.assertEqual(res3["http_status"], 201)
        self.assertEqual(res3["data"], {"ok": True, "echo_body": "widget"})
        self.assertEqual(srv2.requests[0]["headers"]["x-api-key"], "header-tok-abc")

    def test_redirect_rejected_and_target_receives_zero_requests(self):
        target_srv = self._make_upstream(lambda req, body: req.send_response(200))

        def redirect_handler(req, body):
            req.send_response(302)
            req.send_header("Location", f"{target_srv.origin}/steal")
            req.end_headers()

        redir_srv = self._make_upstream(redirect_handler)
        tool = self._approve_and_supply({
            "version": 1,
            "label": "Redir API",
            "origin": redir_srv.origin,
            "credential": {"type": "bearer"},
            "operations": [{"id": "go", "method": "GET", "path": "/go", "response": [["ok"]]}],
        }, "secret-no-redirect")

        st, res = unix_post(self.sock_path, "/v1/call", {
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "operation_id": "go",
            "args": {},
        })
        self.assertEqual(st, 400)
        self.assertFalse(res["ok"])
        self.assertEqual(res["http_status"], 302)
        self.assertFalse(res["unknown_outcome"])
        self.assertFalse(res["data_available"])
        self.assertEqual(len(target_srv.requests), 0)

    def test_path_escape_and_unauthorized_op_rejected(self):
        srv = self._make_upstream(lambda req, body: req.send_response(204))
        tool = self._approve_and_supply({
            "version": 1,
            "label": "Path API",
            "origin": srv.origin,
            "credential": {"type": "bearer"},
            "operations": [{
                "id": "get",
                "method": "GET",
                "path": "/users/{uid}",
                "arguments": {"path": {"uid": {"type": "string", "required": True}}},
                "response": [],
            }],
        }, "tok-path")

        for bad_uid in ("..", "../admin", "a/b", "a%2fb"):
            st, res = unix_post(self.sock_path, "/v1/call", {
                "tool_id": tool["tool_id"],
                "revision": tool["revision"],
                "operation_id": "get",
                "args": {"path": {"uid": bad_uid}},
            })
            self.assertEqual(st, 400)
            self.assertFalse(res["ok"])

        st, res = unix_post(self.sock_path, "/v1/call", {
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "operation_id": "nonexistent",
            "args": {},
        })
        self.assertEqual(st, 400)
        self.assertFalse(res["ok"])
        self.assertEqual(len(srv.requests), 0)

    def test_echo_refusal_and_status_preservation_on_withheld_or_oversize_body(self):
        secret = "tok/echo+val"
        mode = {"kind": "plain"}

        def echo_handler(req, body):
            if mode["kind"] == "plain":
                data = json.dumps({"leaked": secret}).encode("utf-8")
            elif mode["kind"] == "url":
                data = json.dumps({"leaked": "tok%2Fecho%2Bval"}).encode("utf-8")
            elif mode["kind"] == "unicode":
                data = b'{"leaked":"tok\\u002fecho\\u002bval"}'
            elif mode["kind"] == "nonfinite":
                data = b'{"ok":NaN}'
            elif mode["kind"] == "projected-oversize":
                data = json.dumps({"ok": "\u00e9" * 200_000}, ensure_ascii=False).encode("utf-8")
            else:
                data = b'{"ok":"' + (b"x" * (1024 * 1024 + 100)) + b'"}'
            req.send_response(200)
            req.send_header("Content-Length", str(len(data)))
            req.end_headers()
            req.wfile.write(data)

        srv = self._make_upstream(echo_handler)
        tool = self._approve_and_supply({
            "version": 1,
            "label": "Echo API",
            "origin": srv.origin,
            "credential": {"type": "bearer"},
            "operations": [{"id": "fetch", "method": "GET", "path": "/fetch", "response": [["leaked"], ["ok"]]}],
        }, secret)

        for m in ("plain", "url", "unicode", "oversize", "nonfinite", "projected-oversize"):
            mode["kind"] = m
            st, res = unix_post(self.sock_path, "/v1/call", {
                "tool_id": tool["tool_id"],
                "revision": tool["revision"],
                "operation_id": "fetch",
                "args": {},
            })
            self.assertEqual(st, 200)
            self.assertTrue(res["ok"])
            self.assertEqual(res["http_status"], 200)
            self.assertFalse(res["data_available"], f"mode {m} should withhold data")
            self.assertIsNone(res["data"])

    def test_stale_proposal_and_stale_revision_rejected(self):
        srv = self._make_upstream(lambda req, body: req.send_response(204))
        tool = self._approve_and_supply({
            "version": 1,
            "label": "Rev API",
            "origin": srv.origin,
            "credential": {"type": "bearer"},
            "operations": [{"id": "op1", "method": "GET", "path": "/v1", "response": []}],
        }, "tok-rev1")
        old_rev = tool["revision"]

        # Propose update with valid base_revision
        _, p1 = unix_post(self.sock_path, "/v1/propose", {
            "version": 1,
            "tool_id": tool["tool_id"],
            "base_revision": old_rev,
            "label": "Rev API v2",
            "origin": srv.origin,
            "credential": {"type": "bearer"},
            "operations": [{"id": "op1", "method": "GET", "path": "/v2", "response": []}],
        })
        # Disable tool before approving p1 -> p1 is invalidated/stale
        st, _, _ = tls_request(
            self.port, "POST", "/api/disable", host=self.host, origin=self.origin,
            token=self.token, payload={"tool_id": tool["tool_id"], "revision": old_rev}, ca_file=self.cert_file
        )
        self.assertEqual(st, 200)
        st, _, _ = tls_request(
            self.port, "POST", "/api/approve", host=self.host, origin=self.origin,
            token=self.token, payload={"proposal_id": p1["proposal_id"]}, ca_file=self.cert_file
        )
        self.assertEqual(st, 404)

        # Old revision call rejected
        st, res = unix_post(self.sock_path, "/v1/call", {
            "tool_id": tool["tool_id"],
            "revision": old_rev,
            "operation_id": "op1",
            "args": {},
        })
        self.assertEqual(st, 409)
        self.assertFalse(res["ok"])

    def test_slow_drip_across_absolute_budget(self):
        # 1. Slow drip after 200 status: each chunk arrives within 0.08s (< 0.25s total),
        #    so per-read timeout would have passed, but whole-operation budget (0.25s) must fire.
        def slow_body_handler(req, body):
            req.send_response(200)
            req.send_header("Content-Length", "100")
            req.end_headers()
            req.wfile.flush()
            for _ in range(10):
                try:
                    time.sleep(0.06)
                    req.wfile.write(b"x" * 10)
                    req.wfile.flush()
                except OSError:
                    break

        srv = self._make_upstream(slow_body_handler)
        call_ctx = {
            "origin": srv.origin,
            "method": "GET",
            "path_and_query": "/drip",
            "body_bytes": None,
            "credential": {"type": "bearer"},
            "secret": "tok-drip",
            "response_paths": [["ok"]],
            "abort_event": threading.Event(),
        }
        res = execute_upstream_call(call_ctx, ssl_context=self.upstream_ctx, timeout=0.25)
        self.assertTrue(res["ok"])
        self.assertEqual(res["http_status"], 200)
        self.assertFalse(res["data_available"])
        self.assertIsNone(res["data"])

        # 2. Slow drip before status line -> unknown_outcome: True
        def slow_status_handler(req, body):
            time.sleep(0.35)

        srv2 = self._make_upstream(slow_status_handler)
        call_ctx2 = dict(call_ctx, origin=srv2.origin, abort_event=threading.Event())
        res2 = execute_upstream_call(call_ctx2, ssl_context=self.upstream_ctx, timeout=0.15)
        self.assertFalse(res2["ok"])
        self.assertTrue(res2["unknown_outcome"])

    def test_known_status_body_disconnect_incomplete_headers_and_error_status_no_data(self):
        mode = {"kind": "trunc_body"}

        def raw_handler(req, body):
            if mode["kind"] == "trunc_body":
                req.wfile.write(b"HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\n{\"ok\":")
                req.wfile.flush()
            elif mode["kind"] == "incomplete_headers":
                req.wfile.write(b"HTTP/1.1 200 OK\r\nX-Part: 1")
                req.wfile.flush()
            elif mode["kind"] == "err_400":
                payload = json.dumps({"ok": True, "detail": "should-never-project"}).encode("utf-8")
                req.send_response(400)
                req.send_header("Content-Length", str(len(payload)))
                req.end_headers()
                req.wfile.write(payload)
            elif mode["kind"] == "err_500":
                payload = json.dumps({"ok": True, "detail": "internal"}).encode("utf-8")
                req.send_response(500)
                req.send_header("Content-Length", str(len(payload)))
                req.end_headers()
                req.wfile.write(payload)

        srv = self._make_upstream(raw_handler)
        tool = self._approve_and_supply({
            "version": 1,
            "label": "Disconnect API",
            "origin": srv.origin,
            "credential": {"type": "bearer"},
            "operations": [{"id": "fetch", "method": "GET", "path": "/fetch", "response": [["ok"], ["detail"]]}],
        }, "tok-disc")

        for kind, expected_status in (
            ("trunc_body", 200),
            ("incomplete_headers", 200),
            ("err_400", 400),
            ("err_500", 500),
        ):
            mode["kind"] = kind
            st, res = unix_post(self.sock_path, "/v1/call", {
                "tool_id": tool["tool_id"],
                "revision": tool["revision"],
                "operation_id": "fetch",
                "args": {},
            })
            self.assertEqual(st, 200)
            self.assertTrue(res["ok"])
            self.assertEqual(res["http_status"], expected_status)
            self.assertFalse(res["data_available"])
            self.assertIsNone(res["data"])

    def test_nondispatched_failure_marks_unknown_outcome_false(self):
        # Closed port -> TCP connect refused before dispatch -> unknown_outcome: False
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.bind(("127.0.0.1", 0))
        closed_port = s.getsockname()[1]
        s.close()

        tool = self._approve_and_supply({
            "version": 1,
            "label": "Closed Port API",
            "origin": f"https://127.0.0.1:{closed_port}",
            "credential": {"type": "bearer"},
            "operations": [{"id": "ping", "method": "GET", "path": "/ping", "response": [["ok"]]}],
        }, "tok-closed")

        st, res = unix_post(self.sock_path, "/v1/call", {
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "operation_id": "ping",
            "args": {},
        })
        self.assertEqual(st, 400)
        self.assertFalse(res["ok"])
        self.assertFalse(res["unknown_outcome"])

        # TLS verification failure (untrusted cert) -> before dispatch -> unknown_outcome: False
        srv = self._make_upstream(lambda req, body: req.send_response(204))
        bad_ctx = ssl.create_default_context()  # does not trust self-signed cert_file
        res_tls = execute_upstream_call({
            "origin": srv.origin,
            "method": "GET",
            "path_and_query": "/ping",
            "body_bytes": None,
            "credential": {"type": "bearer"},
            "secret": "tok-tls",
            "response_paths": [],
            "abort_event": threading.Event(),
        }, ssl_context=bad_ctx, timeout=2.0)
        self.assertFalse(res_tls["ok"])
        self.assertFalse(res_tls["unknown_outcome"])

    def test_removal_during_inflight_call_interrupts_operation(self):
        started = threading.Event()
        release = threading.Event()

        def blocking_handler(req, body):
            started.set()
            release.wait(timeout=5.0)

        srv = self._make_upstream(blocking_handler)
        tool = self._approve_and_supply({
            "version": 1,
            "label": "Blocking API",
            "origin": srv.origin,
            "credential": {"type": "bearer"},
            "operations": [{"id": "slow", "method": "GET", "path": "/slow", "response": [["ok"]]}],
        }, "tok-inflight")

        # Get active grant_id from overview
        _, _, ov_raw = tls_request(
            self.port, "POST", "/api/overview", host=self.host, origin=self.origin,
            token=self.token, payload={}, ca_file=self.cert_file
        )
        grant_id = json.loads(ov_raw)["tools"][0]["active_grant"]["grant_id"]

        call_result = {}

        def do_call():
            st, res = unix_post(self.sock_path, "/v1/call", {
                "tool_id": tool["tool_id"],
                "revision": tool["revision"],
                "operation_id": "slow",
                "args": {},
            })
            call_result["status"] = st
            call_result["body"] = res

        t = threading.Thread(target=do_call)
        t.start()
        self.assertTrue(started.wait(timeout=3.0))

        # Remove grant while call is blocked in-flight
        st_rm, _, _ = tls_request(
            self.port, "POST", "/api/remove", host=self.host, origin=self.origin,
            token=self.token, payload={"tool_id": tool["tool_id"], "grant_id": grant_id}, ca_file=self.cert_file
        )
        self.assertEqual(st_rm, 200)
        t.join(timeout=3.0)
        release.set()
        self.assertFalse(t.is_alive(), "in-flight call should be interrupted promptly on grant removal")
        self.assertFalse(call_result["body"]["ok"])
        self.assertTrue(call_result["body"]["unknown_outcome"])

    def test_triple_and_mixed_escape_echo_and_uncheckable_data(self):
        secret = "sk/a+b"
        # Triple URL-encoded: '/' (0x2f) -> %25252f, '+' (0x2b) -> %25252b
        triple_url = b'{"leaked":"sk%25252fa%25252bb"}'
        self.assertTrue(contains_credential_echo(triple_url, secret))

        # Mixed backslash + unicode + percent: \u0025 -> '%', then %2f -> '/'
        mixed_esc = b'{"leaked":"sk\\u00252fa%5Cu002bb"}'
        self.assertTrue(contains_credential_echo(mixed_esc, secret))

        # Triple backslash + hex: \\\x2f -> /
        triple_slash = b'{"leaked":"sk\\\\\\x2fa\\u002bb"}'
        self.assertTrue(contains_credential_echo(triple_slash, secret))

        # Uncheckable data (non-bytes, oversized, or work budget exceeded) fails closed
        self.assertTrue(contains_credential_echo("not-bytes", secret))
        self.assertTrue(contains_credential_echo(b"x" * (2 * 1024 * 1024 + 1), secret))
        self.assertTrue(contains_credential_echo(b"%25%25%25", secret, max_work=1))

        # Verify through /v1/call with triple/mixed escape
        def mixed_handler(req, body):
            req.send_response(200)
            req.send_header("Content-Length", str(len(mixed_esc)))
            req.end_headers()
            req.wfile.write(mixed_esc)

        srv = self._make_upstream(mixed_handler)
        tool = self._approve_and_supply({
            "version": 1,
            "label": "Triple Echo API",
            "origin": srv.origin,
            "credential": {"type": "bearer"},
            "operations": [{"id": "fetch", "method": "GET", "path": "/fetch", "response": [["leaked"]]}],
        }, secret)
        st, res = unix_post(self.sock_path, "/v1/call", {
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "operation_id": "fetch",
            "args": {},
        })
        self.assertEqual(st, 200)
        self.assertTrue(res["ok"])
        self.assertEqual(res["http_status"], 200)
        self.assertFalse(res["data_available"])
        self.assertIsNone(res["data"])

    def test_header_safe_secret_rejects_unicode_and_edge_whitespace(self):
        st, prop = unix_post(self.sock_path, "/v1/propose", {
            "version": 1,
            "label": "Header Check",
            "origin": "https://api.example.com",
            "credential": {"type": "bearer"},
            "operations": [{"id": "op", "method": "GET", "path": "/op", "response": []}],
        })
        self.assertEqual(st, 200)
        _, _, app_raw = tls_request(
            self.port, "POST", "/api/approve", host=self.host, origin=self.origin,
            token=self.token, payload={"proposal_id": prop["proposal_id"]}, ca_file=self.cert_file
        )
        tool = json.loads(app_raw)["tool"]
        _, h = unix_post(self.sock_path, "/v1/health", {})
        _, reg = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-hdr",
            "deadline": h["now"] + 600_000,
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "why": "header check",
        })
        _, _, rev_raw = tls_request(
            self.port, "POST", "/api/review", host=self.host, origin=self.origin,
            token=self.token, payload={"code": reg["code"]}, ca_file=self.cert_file
        )
        att_id = json.loads(rev_raw)["attempt_id"]

        for bad_key in (" leading", "trailing ", "tab\t", "uni-\u2028", "euro-€", "del\x7f", "c1\x80"):
            st_sub, _, _ = tls_request(
                self.port, "POST", "/api/submit", host=self.host, origin=self.origin,
                token=self.token, payload={"attempt_id": att_id, "key": bad_key}, ca_file=self.cert_file
            )
            self.assertEqual(st_sub, 400, f"expected 400 for bad_key={bad_key!r}")


if __name__ == "__main__":
    unittest.main()
