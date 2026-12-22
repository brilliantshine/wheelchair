"""Unit tests for Spec §1: enrollment, swap/dump gates, systemd listeners, peer UID, TLS, Host/Origin, auth."""

import json
import os
from pathlib import Path
import resource
import shutil
import socket
import ssl
import subprocess
import tempfile
import time
import unittest
from unittest import mock
import uuid

from helpers import FakeClock, generate_test_cert, tls_request, unix_post
from broker_security import (
    SecurityGateError,
    adopt_systemd_listeners,
    disable_core_dumps,
    load_owner_verifier,
    verify_no_swap,
    verify_owner_credential,
    verify_systemd_listener_binding,
    verify_tls_cert,
)
from enroll import enroll_owner
from service import BrokerDaemon


class TestSecurityAndGates(unittest.TestCase):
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
        self.web_dir = os.path.join(self.dir, "web")
        self.cert_file = os.path.join(self.dir, "127.0.0.1.crt")
        self.key_file = os.path.join(self.dir, "127.0.0.1.key")
        shutil.copy2(self._tpl_cert, self.cert_file)
        shutil.copy2(self._tpl_key, self.key_file)
        shutil.copy2(os.path.join(self._tpl_state, "owner.json"), os.path.join(self.state_dir, "owner.json"))
        self.cred = self._tpl_cred

    def tearDown(self):
        self.tmp.cleanup()

    def _start_daemon(self, clock=None, web_dir=None):
        tls_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        tls_sock.bind(("127.0.0.1", 0))
        tls_sock.listen(16)
        port = tls_sock.getsockname()[1]

        sock_path = os.path.join(self.dir, f"machine-{uuid.uuid4().hex[:6]}.sock")
        mach_sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        mach_sock.bind(sock_path)
        mach_sock.listen(16)

        cfg = {
            "hostname": "127.0.0.1",
            "port": port,
            "tailnet_address": "127.0.0.1",
            "tailnet_interface": "lo",
            "machine_uid": os.getuid(),
            "machine_name": "test-box",
            "state_dir": self.state_dir,
            "cert_file": self.cert_file,
            "key_file": self.key_file,
            "web_dir": web_dir or self.web_dir,
        }
        daemon = BrokerDaemon(
            cfg,
            tls_sock=tls_sock,
            machine_sock=mach_sock,
            skip_system_gates_for_test=True,
            time_fn=clock.time if clock else None,
            monotonic_fn=clock.monotonic_ns if clock else None,
        )
        daemon.start()
        return daemon, port, sock_path

    def test_enroll_stores_scrypt_verifier_not_plaintext(self):
        verifier = load_owner_verifier(self.state_dir)
        self.assertEqual(verifier["algorithm"], "scrypt")
        with open(os.path.join(self.state_dir, "owner.json"), "r", encoding="utf-8") as fh:
            raw = fh.read()
        self.assertNotIn(self.cred, raw)
        self.assertTrue(verify_owner_credential(verifier, self.cred))
        self.assertFalse(verify_owner_credential(verifier, self.cred + "x"))

    def test_swap_gate_requires_unified_cgroup_and_zero_swap(self):
        cg_root = os.path.join(self.dir, "cgroup")
        svc_dir = os.path.join(cg_root, "system.slice", "wheelchair-secret.service")
        os.makedirs(svc_dir)
        with open(os.path.join(cg_root, "cgroup.controllers"), "w", encoding="utf-8") as fh:
            fh.write("memory pids\n")
        proc_cg = os.path.join(self.dir, "proc_cgroup")
        with open(proc_cg, "w", encoding="utf-8") as fh:
            fh.write("0::/system.slice/wheelchair-secret.service\n")

        # Non-zero swap must fail closed
        with open(os.path.join(svc_dir, "memory.swap.max"), "w", encoding="utf-8") as fh:
            fh.write("max\n")
        with self.assertRaises(SecurityGateError):
            verify_no_swap(cgroup_proc_path=proc_cg, cgroup_fs_root=cg_root)

        # Zero swap passes
        with open(os.path.join(svc_dir, "memory.swap.max"), "w", encoding="utf-8") as fh:
            fh.write("0\n")
        self.assertTrue(verify_no_swap(cgroup_proc_path=proc_cg, cgroup_fs_root=cg_root))

    def test_dump_gate_sets_rlimit_and_non_dumpable(self):
        disable_core_dumps()
        soft, hard = resource.getrlimit(resource.RLIMIT_CORE)
        self.assertEqual((soft, hard), (0, 0))

    def test_systemd_listener_adoption_checks_pid_names_and_families(self):
        tls_s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        mach_s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        try:
            # Wrong PID fails
            with self.assertRaises(SecurityGateError):
                adopt_systemd_listeners({
                    "LISTEN_PID": str(os.getpid() + 99999),
                    "LISTEN_FDS": "2",
                    "LISTEN_FDNAMES": "tls:machine",
                })
            # Missing required listener name fails
            with self.assertRaises(SecurityGateError):
                adopt_systemd_listeners({
                    "LISTEN_PID": str(os.getpid()),
                    "LISTEN_FDS": "1",
                    "LISTEN_FDNAMES": "tls",
                })
        finally:
            tls_s.close()
            mach_s.close()

    def test_cert_validation_checks_hostname_and_expiry(self):
        with self.assertRaises(SecurityGateError):
            verify_tls_cert(self.cert_file, self.key_file, "wrong.tail.ts.net")
        with self.assertRaises(SecurityGateError):
            verify_tls_cert(self.cert_file, self.key_file, "127.0.0.1", now_ts=time.time() + 400 * 86400)
        ctx = verify_tls_cert(self.cert_file, self.key_file, "127.0.0.1")
        self.assertIsInstance(ctx, ssl.SSLContext)

    def test_tls_reload_opens_one_bundle_revision(self):
        bundle = Path(self.dir) / "active.pem"
        replacement = Path(self.dir) / "replacement.pem"
        bundle.write_bytes(Path(self.cert_file).read_bytes() + Path(self.key_file).read_bytes())
        other_dir = Path(self.dir) / "other"
        other_dir.mkdir()
        other_cert, other_key = generate_test_cert(str(other_dir), "localhost")
        replacement.write_bytes(Path(other_cert).read_bytes() + Path(other_key).read_bytes())
        decode = ssl._ssl._test_decode_cert

        def replace_during_load(opened_file):
            info = decode(opened_file)
            replacement.replace(bundle)
            return info

        with mock.patch.object(ssl._ssl, "_test_decode_cert", side_effect=replace_during_load):
            self.assertIsInstance(verify_tls_cert(str(bundle), str(bundle), "127.0.0.1"), ssl.SSLContext)
        with self.assertRaises(SecurityGateError):
            verify_tls_cert(str(bundle), str(bundle), "127.0.0.1")

    def test_socket_separation_and_peer_uid_refusal(self):
        daemon, port, sock_path = self._start_daemon()
        try:
            # Unix socket rejects /api/*
            st, data = unix_post(sock_path, "/api/login", {"credential": self.cred})
            self.assertEqual(st, 404)
            self.assertFalse(data["ok"])

            # TLS socket rejects /v1/*
            st, _hdrs, raw = tls_request(
                port,
                "POST",
                "/v1/health",
                host=f"127.0.0.1:{port}",
                origin=f"https://127.0.0.1:{port}",
                payload={},
                ca_file=self.cert_file,
            )
            self.assertEqual(st, 404)
            self.assertFalse(json.loads(raw)["ok"])

            # Wrong peer UID on Unix socket is refused at accept
            daemon.unix_server.expected_uid = os.getuid() + 1
            with self.assertRaises(Exception):
                unix_post(sock_path, "/v1/health", {})
        finally:
            daemon.shutdown()

    def test_invalid_http_method_is_not_reflected(self):
        daemon, port, _ = self._start_daemon()
        method = "DummyFixtureCredential"
        try:
            st, headers, raw = tls_request(port, method, "/", host=f"127.0.0.1:{port}", ca_file=self.cert_file)
            self.assertEqual(st, 501)
            self.assertFalse(method.encode() in raw)
            self.assertEqual(headers.get("cache-control"), "no-store")
        finally:
            daemon.shutdown()

    def test_host_origin_csp_no_cookies_auth_rate_limit_and_rotation(self):
        clock = FakeClock()
        daemon, port, _sock_path = self._start_daemon(clock=clock)
        host = f"127.0.0.1:{port}"
        origin = f"https://{host}"
        try:
            # Wrong Host rejected
            st, hdrs, _ = tls_request(port, "GET", "/", host="evil.local:8446", ca_file=self.cert_file)
            self.assertEqual(st, 403)
            self.assertIn("default-src 'none'", hdrs["content-security-policy"])
            self.assertEqual(hdrs["referrer-policy"], "no-referrer")
            self.assertEqual(hdrs["cache-control"], "no-store")
            self.assertNotIn("set-cookie", hdrs)

            # Missing/wrong Origin on POST rejected
            st, _, _ = tls_request(
                port, "POST", "/api/login", host=host, origin="https://evil.local",
                payload={"credential": self.cred}, ca_file=self.cert_file
            )
            self.assertEqual(st, 403)

            # Placeholder assets served when web_dir absent
            st, hdrs, raw = tls_request(port, "GET", "/index.html", host=host, ca_file=self.cert_file)
            self.assertEqual(st, 200)
            self.assertIn(b"Private Secret Entry", raw)

            # Rate limiting on bad login
            for _ in range(5):
                st, _, _ = tls_request(
                    port, "POST", "/api/login", host=host, origin=origin,
                    payload={"credential": "wrong-pass"}, ca_file=self.cert_file
                )
                self.assertEqual(st, 401)
            st, _, _ = tls_request(
                port, "POST", "/api/login", host=host, origin=origin,
                payload={"credential": self.cred}, ca_file=self.cert_file
            )
            self.assertEqual(st, 429)

            clock.advance(65)
            st, hdrs, raw = tls_request(
                port, "POST", "/api/login", host=host, origin=origin,
                payload={"credential": self.cred}, ca_file=self.cert_file
            )
            self.assertEqual(st, 200)
            self.assertNotIn("set-cookie", hdrs)
            token = json.loads(raw)["token"]

            # Valid token works (even if Cookie header is sent, ignored)
            st, _, _ = tls_request(
                port, "POST", "/api/overview", host=host, origin=origin,
                token=token, payload={}, ca_file=self.cert_file, extra_headers={"Cookie": "a=b"}
            )
            self.assertEqual(st, 200)

            # Rotating owner credential invalidates existing session
            new_cred, _ = enroll_owner(self.state_dir)
            st, _, _ = tls_request(
                port, "POST", "/api/overview", host=host, origin=origin,
                token=token, payload={}, ca_file=self.cert_file
            )
            self.assertEqual(st, 401)

            # New credential signs in
            st, _, raw = tls_request(
                port, "POST", "/api/login", host=host, origin=origin,
                payload={"credential": new_cred}, ca_file=self.cert_file
            )
            self.assertEqual(st, 200)
            token2 = json.loads(raw)["token"]

            # Idle session expiry (15m)
            clock.advance(16 * 60)
            st, _, _ = tls_request(
                port, "POST", "/api/overview", host=host, origin=origin,
                token=token2, payload={}, ca_file=self.cert_file
            )
            self.assertEqual(st, 401)
        finally:
            daemon.shutdown()

    def test_sighup_cert_renewal_preserves_grants_and_bad_cert_fails_closed(self):
        clock = FakeClock()
        daemon, port, sock_path = self._start_daemon(clock=clock)
        host = f"127.0.0.1:{port}"
        origin = f"https://{host}"
        try:
            # Sign in, propose, approve, register, submit a grant
            st, _, raw = tls_request(
                port, "POST", "/api/login", host=host, origin=origin,
                payload={"credential": self.cred}, ca_file=self.cert_file
            )
            token = json.loads(raw)["token"]
            st, prop = unix_post(sock_path, "/v1/propose", {
                "version": 1,
                "label": "Test API",
                "origin": "https://api.example.com",
                "credential": {"type": "bearer"},
                "operations": [{"id": "ping", "method": "GET", "path": "/ping", "response": [["ok"]]}],
            })
            self.assertEqual(st, 200)
            st, _, raw = tls_request(
                port, "POST", "/api/approve", host=host, origin=origin,
                token=token, payload={"proposal_id": prop["proposal_id"]}, ca_file=self.cert_file
            )
            tool = json.loads(raw)["tool"]
            _, h = unix_post(sock_path, "/v1/health", {})
            _, reg = unix_post(sock_path, "/v1/register", {
                "instance": h["instance"],
                "admission_id": "adm-1",
                "deadline": h["now"] + 600_000,
                "tool_id": tool["tool_id"],
                "revision": tool["revision"],
                "why": "need ping",
            })
            _, _, rev_raw = tls_request(
                port, "POST", "/api/review", host=host, origin=origin,
                token=token, payload={"code": reg["code"]}, ca_file=self.cert_file
            )
            att_id = json.loads(rev_raw)["attempt_id"]
            tls_request(
                port, "POST", "/api/submit", host=host, origin=origin,
                token=token, payload={"attempt_id": att_id, "key": "secret-val-123"}, ca_file=self.cert_file
            )

            # Rotate cert to a new valid cert for 127.0.0.1
            new_dir = os.path.join(self.dir, "newcert")
            os.makedirs(new_dir)
            new_cert, new_key = generate_test_cert(new_dir, "127.0.0.1")
            not_before = ssl.cert_time_to_seconds(ssl._ssl._test_decode_cert(new_cert)["notBefore"])
            clock.advance(max(0, not_before - clock.time()))
            os.replace(new_cert, self.cert_file)
            os.replace(new_key, self.key_file)
            self.assertTrue(daemon.reload_tls())

            # Grant is still active after valid SIGHUP cert reload
            st, listed = unix_post(sock_path, "/v1/list", {})
            self.assertEqual(st, 200)
            self.assertTrue(listed["tools"][0]["available"])

            # Replace with wrong-hostname cert -> reload fails closed and clears grants!
            bad_dir = os.path.join(self.dir, "badcert")
            os.makedirs(bad_dir)
            bad_cert, bad_key = generate_test_cert(bad_dir, "wrong.example.com")
            os.replace(bad_cert, self.cert_file)
            os.replace(bad_key, self.key_file)
            self.assertFalse(daemon.reload_tls())

            st, h2 = unix_post(sock_path, "/v1/health", {})
            self.assertEqual(st, 503)
            self.assertFalse(h2["ok"])
        finally:
            daemon.shutdown()

    def test_cert_san_exact_no_cn_fallback_no_wildcard(self):
        # 1. CN-only cert without SAN must be rejected
        cn_cert = os.path.join(self.dir, "cn_only.crt")
        cn_key = os.path.join(self.dir, "cn_only.key")
        subprocess.run(
            [
                "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                "-keyout", cn_key, "-out", cn_cert, "-days", "5", "-subj", "/CN=127.0.0.1",
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        with self.assertRaises(SecurityGateError):
            verify_tls_cert(cn_cert, cn_key, "127.0.0.1")

        # 2. Wildcard SAN must not match exact hostname
        wc_cert = os.path.join(self.dir, "wc.crt")
        wc_key = os.path.join(self.dir, "wc.key")
        subprocess.run(
            [
                "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                "-keyout", wc_key, "-out", wc_cert, "-days", "5", "-subj", "/CN=*.example.com",
                "-addext", "subjectAltName=DNS:*.example.com",
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        with self.assertRaises(SecurityGateError):
            verify_tls_cert(wc_cert, wc_key, "api.example.com")

    def test_systemd_listener_binding_checks_addr_port_and_interface(self):
        tls_s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        tls_s.bind(("127.0.0.1", 0))
        port = tls_s.getsockname()[1]
        mach_s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        mach_s.bind(os.path.join(self.dir, "m_bind.sock"))
        cfg = {"tailnet_address": "127.0.0.1", "port": port, "tailnet_interface": "tailscale0"}
        try:
            # Not listening yet -> fails
            with self.assertRaises(SecurityGateError):
                verify_systemd_listener_binding(tls_s, mach_s, cfg)

            tls_s.listen(4)
            mach_s.listen(4)

            # Wrong bound interface (empty on loopback) -> fails
            with self.assertRaises(SecurityGateError):
                verify_systemd_listener_binding(tls_s, mach_s, cfg)

            # Wrong port -> fails
            with self.assertRaises(SecurityGateError):
                verify_systemd_listener_binding(tls_s, mach_s, {
                    "tailnet_address": "127.0.0.1", "port": port + 1, "tailnet_interface": "",
                })

            # Exact match (simulated interface via wrapper) -> passes
            class _SockWrap:
                def getsockname(self):
                    return tls_s.getsockname()

                def getsockopt(self, level, optname, buflen=0):
                    if optname == getattr(socket, "SO_BINDTODEVICE", 25):
                        return b"tailscale0\x00"
                    return tls_s.getsockopt(level, optname, buflen) if buflen else tls_s.getsockopt(level, optname)

            verify_systemd_listener_binding(_SockWrap(), mach_s, cfg)
        finally:
            tls_s.close()
            mach_s.close()

    def test_startup_no_swap_gate_runs_before_reading_verifier(self):
        cfg = {
            "hostname": "127.0.0.1",
            "port": 8446,
            "tailnet_address": "127.0.0.1",
            "tailnet_interface": "lo",
            "machine_uid": os.getuid(),
            "machine_name": "test-box",
            "state_dir": self.state_dir,
            "cert_file": self.cert_file,
            "key_file": self.key_file,
            "web_dir": self.web_dir,
        }
        with mock.patch("service.disable_core_dumps"), \
             mock.patch("service.verify_no_swap", side_effect=SecurityGateError("swap enabled")), \
             mock.patch("broker_state.load_owner_verifier") as mock_load:
            with self.assertRaises(SecurityGateError):
                BrokerDaemon(cfg, skip_system_gates_for_test=False)
            mock_load.assert_not_called()

    def test_runtime_cert_expiry_and_lost_listener_fail_closed(self):
        clock = FakeClock()
        daemon, port, sock_path = self._start_daemon(clock=clock)
        host = f"127.0.0.1:{port}"
        origin = f"https://{host}"
        try:
            st, _, raw = tls_request(
                port, "POST", "/api/login", host=host, origin=origin,
                payload={"credential": self.cred}, ca_file=self.cert_file
            )
            self.assertEqual(st, 200)
            token = json.loads(raw)["token"]

            # Approve a tool and register a request before expiry
            _, prop = unix_post(sock_path, "/v1/propose", {
                "version": 1,
                "label": "Gate API",
                "origin": "https://api.example.com",
                "credential": {"type": "bearer"},
                "operations": [{"id": "ping", "method": "GET", "path": "/ping", "response": [["ok"]]}],
            })
            _, _, app_raw = tls_request(
                port, "POST", "/api/approve", host=host, origin=origin,
                token=token, payload={"proposal_id": prop["proposal_id"]}, ca_file=self.cert_file
            )
            tool = json.loads(app_raw)["tool"]
            _, h = unix_post(sock_path, "/v1/health", {})
            _, reg = unix_post(sock_path, "/v1/register", {
                "instance": h["instance"],
                "admission_id": "adm-exp-cert",
                "deadline": h["now"] + 600_000,
                "tool_id": tool["tool_id"],
                "revision": tool["revision"],
                "why": "gate test",
            })

            # Advance clock past cert expiry (31 days)
            clock.advance(31 * 86400)

            # 1. TLS listener refuses to present TLS after expiry
            with self.assertRaises(Exception):
                tls_request(
                    port, "POST", "/api/review", host=host, origin=origin,
                    token=token, payload={"code": reg["code"]}, ca_file=self.cert_file
                )

            # 2. health and call fail closed with 503
            st_h, h_res = unix_post(sock_path, "/v1/health", {})
            self.assertEqual(st_h, 503)
            self.assertFalse(h_res["ok"])

            st_c, c_res = unix_post(sock_path, "/v1/call", {
                "tool_id": tool["tool_id"],
                "revision": tool["revision"],
                "operation_id": "ping",
                "args": {},
            })
            self.assertEqual(st_c, 503)
            self.assertFalse(c_res["ok"])

            # 3. Direct review/submit on state also reflect gate failure
            with self.assertRaises(Exception):
                daemon.state.review({"code": reg["code"]}, token)
            with self.assertRaises(Exception):
                daemon.state.submit({"attempt_id": "00000000-0000-0000-0000-000000000000", "key": "k"}, token)
        finally:
            daemon.shutdown()

        # Lost listener test on a fresh daemon
        daemon2, _port2, sock_path2 = self._start_daemon()
        try:
            daemon2.tls_server.socket.close()
            st_lost, lost_res = unix_post(sock_path2, "/v1/health", {})
            self.assertEqual(st_lost, 503)
            self.assertFalse(lost_res["ok"])
        finally:
            daemon2.shutdown()


if __name__ == "__main__":
    unittest.main()
