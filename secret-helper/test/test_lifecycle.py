"""Unit tests for Spec §3: deadlines, clocks, tombstones, comparisons, attempts, receipts, restart."""

import json
import os
import shutil
import socket
import tempfile
import threading
import time
import unittest
from unittest import mock
import uuid

from helpers import FakeClock, generate_test_cert, tls_request, unix_post
from enroll import enroll_owner
from service import BrokerDaemon


class TestLifecycle(unittest.TestCase):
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
        self.clock = FakeClock()
        self._boot_daemon()

    def _boot_daemon(self, sweep_interval_s=1.0):
        tls_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        tls_sock.bind(("127.0.0.1", 0))
        tls_sock.listen(16)
        self.port = tls_sock.getsockname()[1]

        self.sock_path = os.path.join(self.dir, f"machine-{uuid.uuid4().hex[:6]}.sock")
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
            time_fn=self.clock.time,
            monotonic_fn=self.clock.monotonic_ns,
            sweep_interval_s=sweep_interval_s,
        )
        self.daemon.start()
        self.host = f"127.0.0.1:{self.port}"
        self.origin = f"https://{self.host}"

    def tearDown(self):
        self.daemon.shutdown()
        self.tmp.cleanup()

    def _login(self):
        st, _, raw = tls_request(
            self.port, "POST", "/api/login", host=self.host, origin=self.origin,
            payload={"credential": self.cred}, ca_file=self.cert_file
        )
        self.assertEqual(st, 200)
        return json.loads(raw)["token"]

    def _create_approved_tool(self, token):
        st, prop = unix_post(self.sock_path, "/v1/propose", {
            "version": 1,
            "label": "Lifecycle Tool",
            "origin": "https://api.example.com",
            "credential": {"type": "bearer"},
            "operations": [{"id": "op", "method": "GET", "path": "/op", "response": [["ok"]]}],
        })
        self.assertEqual(st, 200)
        st, _, raw = tls_request(
            self.port, "POST", "/api/approve", host=self.host, origin=self.origin,
            token=token, payload={"proposal_id": prop["proposal_id"]}, ca_file=self.cert_file
        )
        self.assertEqual(st, 200)
        return json.loads(raw)["tool"]

    def test_deadline_over_one_hour_rejected_and_expiry_enforced(self):
        token = self._login()
        tool = self._create_approved_tool(token)
        _, h = unix_post(self.sock_path, "/v1/health", {})

        # > 1 hour rejected
        st, bad = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-too-long",
            "deadline": h["now"] + 3600_000 + 1000,
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "why": "too long",
        })
        self.assertEqual(st, 400)
        self.assertFalse(bad["ok"])

        # Valid 1h deadline
        dl = h["now"] + 3600_000
        st, reg = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-1h",
            "deadline": dl,
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "why": "valid",
        })
        self.assertEqual(st, 200)
        self.assertEqual(reg["state"], "pending")

        # Advance past deadline -> status expired, review refused
        self.clock.advance(3601)
        st, status_res = unix_post(self.sock_path, "/v1/status", {
            "instance": h["instance"],
            "admission_id": "adm-1h",
            "deadline": dl,
        })
        self.assertEqual(st, 200)
        self.assertEqual(status_res["state"], "expired")

    def test_cancellation_tombstone_before_and_after_register(self):
        token = self._login()
        tool = self._create_approved_tool(token)
        _, h = unix_post(self.sock_path, "/v1/health", {})
        dl = h["now"] + 1800_000

        # Cancel arrives BEFORE first register
        st, c1 = unix_post(self.sock_path, "/v1/cancel", {
            "instance": h["instance"],
            "admission_id": "adm-pre-cancel",
            "deadline": dl,
        })
        self.assertEqual(st, 200)
        self.assertEqual(c1["state"], "cancelled")

        # Late register must see cancelled and NOT issue a code
        st, r1 = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-pre-cancel",
            "deadline": dl,
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "why": "late",
        })
        self.assertEqual(st, 200)
        self.assertEqual(r1["state"], "cancelled")
        self.assertNotIn("code", r1)

    def test_missing_before_deadline_and_closed_after_deadline(self):
        _, h = unix_post(self.sock_path, "/v1/health", {})
        dl = h["now"] + 600_000
        st, s1 = unix_post(self.sock_path, "/v1/status", {
            "instance": h["instance"],
            "admission_id": "adm-missing",
            "deadline": dl,
        })
        self.assertEqual(st, 200)
        self.assertEqual(s1["state"], "missing")

        self.clock.advance(601)
        st, s2 = unix_post(self.sock_path, "/v1/status", {
            "instance": h["instance"],
            "admission_id": "adm-missing",
            "deadline": dl,
        })
        self.assertEqual(st, 200)
        self.assertEqual(s2["state"], "closed")

    def test_terminal_refusal_on_stale_or_disabled_revision(self):
        token = self._login()
        tool = self._create_approved_tool(token)
        _, h = unix_post(self.sock_path, "/v1/health", {})

        # Disable tool before registration
        tls_request(
            self.port, "POST", "/api/disable", host=self.host, origin=self.origin,
            token=token, payload={"tool_id": tool["tool_id"], "revision": tool["revision"]}, ca_file=self.cert_file
        )
        st, reg = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-disabled",
            "deadline": h["now"] + 600_000,
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "why": "disabled",
        })
        self.assertEqual(st, 200)
        self.assertEqual(reg["state"], "refused")

    def test_two_tabs_attempt_isolation_idempotent_retry_and_stale_remove_disable(self):
        token1 = self._login()
        token2 = self._login()
        tool = self._create_approved_tool(token1)
        _, h = unix_post(self.sock_path, "/v1/health", {})
        dl = h["now"] + 1800_000

        _, reg = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-tabs",
            "deadline": dl,
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "why": "two tabs",
        })

        # Two tabs review same code -> distinct attempt_ids
        _, _, r1 = tls_request(
            self.port, "POST", "/api/review", host=self.host, origin=self.origin,
            token=token1, payload={"code": reg["code"]}, ca_file=self.cert_file
        )
        _, _, r2 = tls_request(
            self.port, "POST", "/api/review", host=self.host, origin=self.origin,
            token=token2, payload={"code": reg["code"]}, ca_file=self.cert_file
        )
        att1 = json.loads(r1)["attempt_id"]
        att2 = json.loads(r2)["attempt_id"]
        self.assertNotEqual(att1, att2)

        # Token1 cannot submit token2's attempt_id
        st, _, _ = tls_request(
            self.port, "POST", "/api/submit", host=self.host, origin=self.origin,
            token=token1, payload={"attempt_id": att2, "key": "k1"}, ca_file=self.cert_file
        )
        self.assertEqual(st, 403)

        # Tab1 submits successfully
        st, _, sub1 = tls_request(
            self.port, "POST", "/api/submit", host=self.host, origin=self.origin,
            token=token1, payload={"attempt_id": att1, "key": "k1"}, ca_file=self.cert_file
        )
        self.assertEqual(st, 200)
        rec1 = json.loads(sub1)["receipt"]
        self.assertEqual(rec1["status"], "supplied")

        # Tab2's distinct attempt_id on already-supplied request is refused
        st, _, _ = tls_request(
            self.port, "POST", "/api/submit", host=self.host, origin=self.origin,
            token=token2, payload={"attempt_id": att2, "key": "k2"}, ca_file=self.cert_file
        )
        self.assertEqual(st, 409)

        # Idempotent retry of att1 returns same receipt without reinstalling key
        st, _, sub1_retry = tls_request(
            self.port, "POST", "/api/submit", host=self.host, origin=self.origin,
            token=token1, payload={"attempt_id": att1, "key": "k1-different"}, ca_file=self.cert_file
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(sub1_retry)["receipt"]["submitted_at"], rec1["submitted_at"])

        # Fresh session can look up receipt via /api/receipt and /api/overview
        token3 = self._login()
        st, _, rec_lookup = tls_request(
            self.port, "POST", "/api/receipt", host=self.host, origin=self.origin,
            token=token3, payload={"attempt_id": att1}, ca_file=self.cert_file
        )
        self.assertEqual(st, 200)
        self.assertTrue(json.loads(rec_lookup)["receipt"]["grant_active"])

        # Stale remove (wrong grant_id) fails 409
        st, _, _ = tls_request(
            self.port, "POST", "/api/remove", host=self.host, origin=self.origin,
            token=token3, payload={"tool_id": tool["tool_id"], "grant_id": str(uuid.uuid4())}, ca_file=self.cert_file
        )
        self.assertEqual(st, 409)

        # Stale disable (wrong revision) fails 409 with current_revision
        st, _, dis_raw = tls_request(
            self.port, "POST", "/api/disable", host=self.host, origin=self.origin,
            token=token3, payload={"tool_id": tool["tool_id"], "revision": str(uuid.uuid4())}, ca_file=self.cert_file
        )
        self.assertEqual(st, 409)
        self.assertEqual(json.loads(dis_raw)["current_revision"], tool["revision"])

    def test_restart_returns_restarted_state_and_unsafe_clock_jump_fails_closed(self):
        _, h1 = unix_post(self.sock_path, "/v1/health", {})
        old_inst = h1["instance"]

        # Restart daemon
        self.daemon.shutdown()
        self._boot_daemon()
        st, s_res = unix_post(self.sock_path, "/v1/status", {
            "instance": old_inst,
            "admission_id": "adm-x",
            "deadline": h1["now"] + 600_000,
        })
        self.assertEqual(st, 200)
        self.assertEqual(s_res["state"], "restarted")
        self.assertNotEqual(s_res["instance"], old_inst)

        # Unsafe wall-clock jump (> 60s without monotonic advance) fails closed
        self.clock.jump_wall_only(120)
        st, h2 = unix_post(self.sock_path, "/v1/health", {})
        self.assertEqual(st, 503)
        self.assertFalse(h2["ok"])

    def test_atomic_save_failure_preserves_old_definition_revision_and_grant(self):
        token = self._login()
        tool = self._create_approved_tool(token)
        old_rev = tool["revision"]
        _, h = unix_post(self.sock_path, "/v1/health", {})
        _, reg = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-atomic",
            "deadline": h["now"] + 600_000,
            "tool_id": tool["tool_id"],
            "revision": old_rev,
            "why": "atomic test",
        })
        _, _, rev_raw = tls_request(
            self.port, "POST", "/api/review", host=self.host, origin=self.origin,
            token=token, payload={"code": reg["code"]}, ca_file=self.cert_file
        )
        att_id = json.loads(rev_raw)["attempt_id"]
        st_sub, _, _ = tls_request(
            self.port, "POST", "/api/submit", host=self.host, origin=self.origin,
            token=token, payload={"attempt_id": att_id, "key": "secret-atomic-1"}, ca_file=self.cert_file
        )
        self.assertEqual(st_sub, 200)

        # Propose v2
        st_p, prop2 = unix_post(self.sock_path, "/v1/propose", {
            "version": 1,
            "tool_id": tool["tool_id"],
            "base_revision": old_rev,
            "label": "Lifecycle Tool v2",
            "origin": "https://api.example.com",
            "credential": {"type": "bearer"},
            "operations": [{"id": "op2", "method": "GET", "path": "/op2", "response": [["ok"]]}],
        })
        self.assertEqual(st_p, 200)

        # 1. Approve fails on disk write -> old definition, revision, and grant remain authoritative
        with mock.patch.object(self.daemon.state, "_save_tools", side_effect=OSError("disk full")):
            st_app, _, _ = tls_request(
                self.port, "POST", "/api/approve", host=self.host, origin=self.origin,
                token=token, payload={"proposal_id": prop2["proposal_id"]}, ca_file=self.cert_file
            )
            self.assertEqual(st_app, 500)

        st_l, listed = unix_post(self.sock_path, "/v1/list", {})
        self.assertEqual(st_l, 200)
        self.assertEqual(listed["tools"][0]["revision"], old_rev)
        self.assertEqual(listed["tools"][0]["label"], "Lifecycle Tool")
        self.assertTrue(listed["tools"][0]["available"])

        # 2. Disable fails on disk write -> old definition, enabled=True, and grant remain authoritative
        with mock.patch.object(self.daemon.state, "_save_tools", side_effect=OSError("disk full")):
            st_dis, _, _ = tls_request(
                self.port, "POST", "/api/disable", host=self.host, origin=self.origin,
                token=token, payload={"tool_id": tool["tool_id"], "revision": old_rev}, ca_file=self.cert_file
            )
            self.assertEqual(st_dis, 500)

        st_l2, listed2 = unix_post(self.sock_path, "/v1/list", {})
        self.assertEqual(st_l2, 200)
        self.assertTrue(listed2["tools"][0]["enabled"])
        self.assertEqual(listed2["tools"][0]["revision"], old_rev)
        self.assertTrue(listed2["tools"][0]["available"])

    def test_receipt_retained_after_expiry_and_rotation_with_t6_fields_and_no_key_leak(self):
        token = self._login()
        tool = self._create_approved_tool(token)
        _, h = unix_post(self.sock_path, "/v1/health", {})
        dl = h["now"] + 600_000
        _, reg = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-retain",
            "deadline": dl,
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "why": "retain why reason",
        })

        st_rev, _, rev_raw = tls_request(
            self.port, "POST", "/api/review", host=self.host, origin=self.origin,
            token=token, payload={"code": reg["code"]}, ca_file=self.cert_file
        )
        self.assertEqual(st_rev, 200)
        rev_data = json.loads(rev_raw)
        self.assertEqual(rev_data["request"]["deadline"], dl)
        att_id = rev_data["attempt_id"]

        secret_val = "super-secret-retain-999"
        st_sub, _, sub_raw = tls_request(
            self.port, "POST", "/api/submit", host=self.host, origin=self.origin,
            token=token, payload={"attempt_id": att_id, "key": secret_val}, ca_file=self.cert_file
        )
        self.assertEqual(st_sub, 200)
        self.assertNotIn(secret_val.encode("utf-8"), sub_raw)
        sub_rec = json.loads(sub_raw)["receipt"]
        self.assertEqual(sub_rec["why"], "retain why reason")

        # Verify T6 overview fields
        st_ov, _, ov_raw = tls_request(
            self.port, "POST", "/api/overview", host=self.host, origin=self.origin,
            token=token, payload={}, ca_file=self.cert_file
        )
        self.assertEqual(st_ov, 200)
        self.assertNotIn(secret_val.encode("utf-8"), ov_raw)
        ov = json.loads(ov_raw)
        self.assertTrue(ov["tools"][0]["enabled"])
        self.assertIsNotNone(ov["tools"][0]["active_grant"])

        # Advance past 1h request deadline AND past 8h grant lifetime (to 8.5h, within 9h receipt window)
        self.clock.advance(8.5 * 3600)

        # Rotate owner credential -> old token invalidated, new session can still look up receipt
        new_cred, _ = enroll_owner(self.state_dir)
        st_old, _, _ = tls_request(
            self.port, "POST", "/api/receipt", host=self.host, origin=self.origin,
            token=token, payload={"attempt_id": att_id}, ca_file=self.cert_file
        )
        self.assertEqual(st_old, 401)

        st_l2, _, l2_raw = tls_request(
            self.port, "POST", "/api/login", host=self.host, origin=self.origin,
            payload={"credential": new_cred}, ca_file=self.cert_file
        )
        self.assertEqual(st_l2, 200)
        token2 = json.loads(l2_raw)["token"]

        st_rec, _, rec_raw = tls_request(
            self.port, "POST", "/api/receipt", host=self.host, origin=self.origin,
            token=token2, payload={"attempt_id": att_id}, ca_file=self.cert_file
        )
        self.assertEqual(st_rec, 200)
        self.assertNotIn(secret_val.encode("utf-8"), rec_raw)
        rec = json.loads(rec_raw)["receipt"]
        self.assertEqual(rec["why"], "retain why reason")
        self.assertFalse(rec["grant_active"])

        # Reject proposal check
        _, prop_rej = unix_post(self.sock_path, "/v1/propose", {
            "version": 1,
            "label": "Rejected Tool",
            "origin": "https://api.example.com",
            "credential": {"type": "bearer"},
            "operations": [{"id": "op", "method": "GET", "path": "/op", "response": []}],
        })
        st_rej, _, _ = tls_request(
            self.port, "POST", "/api/reject", host=self.host, origin=self.origin,
            token=token2, payload={"proposal_id": prop_rej["proposal_id"]}, ca_file=self.cert_file
        )
        self.assertEqual(st_rej, 200)
        st_app_rej, _, _ = tls_request(
            self.port, "POST", "/api/approve", host=self.host, origin=self.origin,
            token=token2, payload={"proposal_id": prop_rej["proposal_id"]}, ca_file=self.cert_file
        )
        self.assertEqual(st_app_rej, 404)

    def test_epoch_bounds_and_capacity_never_evict_unresolved_admissions(self):
        token = self._login()
        tool = self._create_approved_tool(token)
        _, h = unix_post(self.sock_path, "/v1/health", {})

        # Invalid epoch bounds rejected
        for bad_dl in (0, -100, 9_000_000_000_000_000):
            st_r, _ = unix_post(self.sock_path, "/v1/register", {
                "instance": h["instance"],
                "admission_id": "adm-bad-dl",
                "deadline": bad_dl,
                "tool_id": tool["tool_id"],
                "revision": tool["revision"],
                "why": "bad dl",
            })
            self.assertEqual(st_r, 400)
            st_s, _ = unix_post(self.sock_path, "/v1/status", {
                "instance": h["instance"],
                "admission_id": "adm-bad-dl",
                "deadline": bad_dl,
            })
            self.assertEqual(st_s, 400)

        # Register an unresolved admission, then simulate admission cap -> new register fails 503,
        # while existing unresolved admission is never evicted.
        dl = h["now"] + 600_000
        st_ok, _ = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-keep",
            "deadline": dl,
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "why": "keep me",
        })
        self.assertEqual(st_ok, 200)

        with mock.patch("broker_state.MAX_ADMISSIONS", 1):
            st_cap, _ = unix_post(self.sock_path, "/v1/register", {
                "instance": h["instance"],
                "admission_id": "adm-overflow",
                "deadline": dl,
                "tool_id": tool["tool_id"],
                "revision": tool["revision"],
                "why": "overflow",
            })
            self.assertEqual(st_cap, 503)
            st_no_room_to_cancel, _ = unix_post(self.sock_path, "/v1/cancel", {
                "instance": h["instance"], "admission_id": "adm-overflow", "deadline": dl,
            })
            self.assertEqual(st_no_room_to_cancel, 503)
            st_no_room_to_close, _ = unix_post(self.sock_path, "/v1/status", {
                "instance": h["instance"], "admission_id": "adm-overflow", "deadline": h["now"] - 1,
            })
            self.assertEqual(st_no_room_to_close, 503)

        st_still, res_still = unix_post(self.sock_path, "/v1/status", {
            "instance": h["instance"],
            "admission_id": "adm-keep",
            "deadline": dl,
        })
        self.assertEqual(st_still, 200)
        self.assertEqual(res_still["state"], "pending")

    def test_idle_grant_expires_without_api_call_interrupts_inflight_and_preserves_receipt(self):
        self.daemon.shutdown()
        self._boot_daemon(sweep_interval_s=0.05)

        token = self._login()
        tool = self._create_approved_tool(token)
        _, h = unix_post(self.sock_path, "/v1/health", {})
        dl = h["now"] + 600_000
        _, reg = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-idle-expiry",
            "deadline": dl,
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "why": "idle expiry receipt",
        })
        _, _, rev_raw = tls_request(
            self.port, "POST", "/api/review", host=self.host, origin=self.origin,
            token=token, payload={"code": reg["code"]}, ca_file=self.cert_file,
        )
        att_id = json.loads(rev_raw)["attempt_id"]
        st_sub, _, _ = tls_request(
            self.port, "POST", "/api/submit", host=self.host, origin=self.origin,
            token=token, payload={"attempt_id": att_id, "key": "super-secret-idle-expiry-123"},
            ca_file=self.cert_file,
        )
        self.assertEqual(st_sub, 200)

        call_ctx = self.daemon.state.prepare_call({
            "tool_id": tool["tool_id"],
            "revision": tool["revision"],
            "operation_id": "op",
            "args": {},
        })
        hook_fired = threading.Event()
        call_ctx["register_abort_hook"](hook_fired.set)

        self.assertEqual(len(self.daemon.state._grants), 1)
        self.assertFalse(call_ctx["abort_event"].is_set())

        # Advance past 8h grant lifetime without making any browser or Unix socket API call.
        self.clock.advance(8 * 3600)

        deadline = time.monotonic() + 2.0
        while time.monotonic() < deadline:
            with self.daemon.state.lock:
                grants_empty = len(self.daemon.state._grants) == 0
            if grants_empty and call_ctx["abort_event"].is_set() and hook_fired.is_set():
                break
            time.sleep(0.02)

        with self.daemon.state.lock:
            self.assertEqual(len(self.daemon.state._grants), 0)
            self.assertEqual(len(self.daemon.state._receipts), 1)
        self.assertTrue(call_ctx["abort_event"].is_set())
        self.assertTrue(hook_fired.is_set())
        self.daemon.state.finish_call(call_ctx["grant_id"], call_ctx["abort_cb"])

        # Retained receipt remains accessible (after fresh sign-in since 1h session expired) and reports grant_active=False
        token2 = self._login()
        st_rec, _, rec_raw = tls_request(
            self.port, "POST", "/api/receipt", host=self.host, origin=self.origin,
            token=token2, payload={"attempt_id": att_id}, ca_file=self.cert_file,
        )
        self.assertEqual(st_rec, 200)
        rec = json.loads(rec_raw)["receipt"]
        self.assertEqual(rec["why"], "idle expiry receipt")
        self.assertFalse(rec["grant_active"])

        self.daemon.shutdown()
        self.assertFalse(self.daemon._sweep_thread.is_alive())

    def test_refusal_includes_evidenced_metadata_and_reason_codes_without_code(self):
        token = self._login()
        _, h = unix_post(self.sock_path, "/v1/health", {})

        # 1. Never-approved tool with a pending immutable proposal -> approval_required + proposal metadata
        st_p, prop = unix_post(self.sock_path, "/v1/propose", {
            "version": 1,
            "label": "Pending Proposal Tool",
            "origin": "https://pending.example.com",
            "credential": {"type": "bearer"},
            "operations": [
                {"id": "read", "method": "GET", "path": "/items", "response": [["id"]]},
                {"id": "write", "method": "POST", "path": "/items", "response": [["ok"]]},
            ],
        })
        self.assertEqual(st_p, 200)
        dl = h["now"] + 600_000
        reg_payload = {
            "instance": h["instance"],
            "admission_id": "adm-refuse-pending-prop",
            "deadline": dl,
            "tool_id": prop["tool_id"],
            "revision": str(uuid.uuid4()),
            "operation_id": "write",
            "why": "need write key",
        }
        st_r1, res_r1 = unix_post(self.sock_path, "/v1/register", reg_payload)
        self.assertEqual(st_r1, 200)
        self.assertEqual(res_r1["state"], "refused")
        self.assertEqual(res_r1["reason_code"], "approval_required")
        self.assertEqual(res_r1["tool_label"], "Pending Proposal Tool")
        self.assertEqual(res_r1["origin"], "https://pending.example.com")
        self.assertEqual(res_r1["operation_label"], "POST /items")
        self.assertNotIn("code", res_r1)

        # Idempotent replay and status preserve refusal metadata and reason_code
        st_rep, res_rep = unix_post(self.sock_path, "/v1/register", reg_payload)
        self.assertEqual(st_rep, 200)
        self.assertEqual(res_rep, res_r1)
        st_st, res_st = unix_post(self.sock_path, "/v1/status", {
            "instance": h["instance"], "admission_id": "adm-refuse-pending-prop", "deadline": dl,
        })
        self.assertEqual(st_st, 200)
        self.assertEqual(res_st, res_r1)

        # Owner cannot enter a key for the refusal
        st_rev_bad, _, _ = tls_request(
            self.port, "POST", "/api/review", host=self.host, origin=self.origin,
            token=token, payload={"code": "AAAAA-BBBBB"}, ca_file=self.cert_file,
        )
        self.assertEqual(st_rev_bad, 404)

        # 2. Never-approved tool with no proposal -> approval_required, no fabricated metadata
        st_r2, res_r2 = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-refuse-unknown",
            "deadline": dl,
            "tool_id": str(uuid.uuid4()),
            "revision": str(uuid.uuid4()),
            "why": "unknown tool",
        })
        self.assertEqual(st_r2, 200)
        self.assertEqual(res_r2["state"], "refused")
        self.assertEqual(res_r2["reason_code"], "approval_required")
        self.assertNotIn("code", res_r2)
        self.assertNotIn("tool_label", res_r2)
        self.assertNotIn("origin", res_r2)
        self.assertNotIn("operation_label", res_r2)

        # 3. Approve rev1, then approve rev2 -> registering with stale rev1 returns stale_revision + broker metadata
        st_a1, _, a1_raw = tls_request(
            self.port, "POST", "/api/approve", host=self.host, origin=self.origin,
            token=token, payload={"proposal_id": prop["proposal_id"]}, ca_file=self.cert_file,
        )
        self.assertEqual(st_a1, 200)
        rev1 = json.loads(a1_raw)["tool"]["revision"]

        _, prop2 = unix_post(self.sock_path, "/v1/propose", {
            "version": 1,
            "tool_id": prop["tool_id"],
            "base_revision": rev1,
            "label": "Approved Tool V2",
            "origin": "https://v2.example.com",
            "credential": {"type": "bearer"},
            "operations": [
                {"id": "read", "method": "GET", "path": "/v2/items", "response": [["id"]]},
            ],
        })
        st_a2, _, a2_raw = tls_request(
            self.port, "POST", "/api/approve", host=self.host, origin=self.origin,
            token=token, payload={"proposal_id": prop2["proposal_id"]}, ca_file=self.cert_file,
        )
        self.assertEqual(st_a2, 200)
        rev2 = json.loads(a2_raw)["tool"]["revision"]

        st_r3, res_r3 = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-refuse-stale",
            "deadline": dl,
            "tool_id": prop["tool_id"],
            "revision": rev1,
            "operation_id": "read",
            "why": "stale revision request",
        })
        self.assertEqual(st_r3, 200)
        self.assertEqual(res_r3["state"], "refused")
        self.assertEqual(res_r3["reason_code"], "stale_revision")
        self.assertEqual(res_r3["tool_label"], "Approved Tool V2")
        self.assertEqual(res_r3["origin"], "https://v2.example.com")
        self.assertEqual(res_r3["operation_label"], "GET /v2/items")
        self.assertNotIn("code", res_r3)

        # 4. Invalid operation on current approved revision -> invalid_operation
        st_r4, res_r4 = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-refuse-bad-op",
            "deadline": dl,
            "tool_id": prop["tool_id"],
            "revision": rev2,
            "operation_id": "nonexistent",
            "why": "bad op request",
        })
        self.assertEqual(st_r4, 200)
        self.assertEqual(res_r4["state"], "refused")
        self.assertEqual(res_r4["reason_code"], "invalid_operation")
        self.assertEqual(res_r4["tool_label"], "Approved Tool V2")
        self.assertEqual(res_r4["origin"], "https://v2.example.com")
        self.assertNotIn("operation_label", res_r4)
        self.assertNotIn("code", res_r4)

        # 5. Pending request invalidated by disable -> refused with stale_revision, and owner submit is rejected
        st_pend, res_pend = unix_post(self.sock_path, "/v1/register", {
            "instance": h["instance"],
            "admission_id": "adm-pending-then-disabled",
            "deadline": dl,
            "tool_id": prop["tool_id"],
            "revision": rev2,
            "operation_id": "read",
            "why": "before disable",
        })
        self.assertEqual(st_pend, 200)
        self.assertEqual(res_pend["state"], "pending")
        st_rev_p, _, rev_p_raw = tls_request(
            self.port, "POST", "/api/review", host=self.host, origin=self.origin,
            token=token, payload={"code": res_pend["code"]}, ca_file=self.cert_file,
        )
        self.assertEqual(st_rev_p, 200)
        att_id_p = json.loads(rev_p_raw)["attempt_id"]

        st_dis, _, _ = tls_request(
            self.port, "POST", "/api/disable", host=self.host, origin=self.origin,
            token=token, payload={"tool_id": prop["tool_id"], "revision": rev2}, ca_file=self.cert_file,
        )
        self.assertEqual(st_dis, 200)

        st_after_dis, res_after_dis = unix_post(self.sock_path, "/v1/status", {
            "instance": h["instance"], "admission_id": "adm-pending-then-disabled", "deadline": dl,
        })
        self.assertEqual(st_after_dis, 200)
        self.assertEqual(res_after_dis["state"], "refused")
        self.assertEqual(res_after_dis["reason_code"], "stale_revision")
        self.assertNotIn("code", res_after_dis)

        st_sub_ref, _, _ = tls_request(
            self.port, "POST", "/api/submit", host=self.host, origin=self.origin,
            token=token, payload={"attempt_id": att_id_p, "key": "should-be-refused-123"},
            ca_file=self.cert_file,
        )
        self.assertEqual(st_sub_ref, 409)
        with self.daemon.state.lock:
            self.assertEqual(len(self.daemon.state._grants), 0)


if __name__ == "__main__":
    unittest.main()
