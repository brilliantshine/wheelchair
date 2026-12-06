"""Run the real broker on prebound fixture sockets without using systemd."""

import json
from pathlib import Path
import signal
import socket
import ssl
import sys

HELPER = Path(__file__).resolve().parents[3] / "secret-helper"
sys.path.insert(0, str(HELPER))

from enroll import enroll_owner
from service import BrokerDaemon

root = Path(sys.argv[1])
unix_path = str(root / "broker.sock")
cert = str(root / "localhost.pem")
key = str(root / "localhost.key")

with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as browser_socket, socket.socket(
    socket.AF_UNIX, socket.SOCK_STREAM
) as machine_socket:
    browser_socket.bind(("127.0.0.1", 0))
    browser_socket.listen()
    machine_socket.bind(unix_path)
    machine_socket.listen()
    port = browser_socket.getsockname()[1]
    state = str(root / "broker-state")
    owner_credential, _ = enroll_owner(state)
    config = {
        "hostname": "localhost",
        "port": port,
        "tailnet_address": "127.0.0.1",
        "tailnet_interface": "lo",
        "machine_uid": root.stat().st_uid,
        "machine_name": "fixture machine",
        "state_dir": state,
        "cert_file": cert,
        "key_file": key,
        "web_dir": str(HELPER / "web"),
    }
    broker = BrokerDaemon(
        config,
        tls_sock=browser_socket,
        machine_sock=machine_socket,
        skip_system_gates_for_test=True,
        upstream_ssl_context=ssl.create_default_context(cafile=cert),
    )
    broker.start()
    print(json.dumps({"port": port, "owner_credential": owner_credential}), flush=True)
    try:
        signal.pause()
    finally:
        broker.shutdown()
