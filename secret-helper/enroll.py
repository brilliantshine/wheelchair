#!/usr/bin/env python3
"""Root-only owner credential enrollment for wheelchair-secret."""

import argparse
import hashlib
import json
import os
import pwd
import secrets
import sys
import tempfile
import time


SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32


def load_config(config_path):
    with open(config_path, "r", encoding="utf-8") as fh:
        cfg = json.load(fh)
    if not isinstance(cfg, dict) or not cfg.get("state_dir"):
        raise ValueError("config.json must be an object with state_dir")
    return cfg


def enroll_owner(state_dir, credential=None, *, owner=None):
    """Generate (or use provided) high-entropy owner credential and store salted scrypt verifier."""
    if credential is None:
        credential = secrets.token_urlsafe(24)
    if not isinstance(credential, str) or len(credential) < 16:
        raise ValueError("credential must be at least 16 characters")

    os.makedirs(state_dir, mode=0o700, exist_ok=True)
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(
        credential.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_DKLEN,
    )
    record = {
        "version": 1,
        "algorithm": "scrypt",
        "n": SCRYPT_N,
        "r": SCRYPT_R,
        "p": SCRYPT_P,
        "dklen": SCRYPT_DKLEN,
        "salt": salt.hex(),
        "hash": dk.hex(),
        "generation": secrets.token_hex(16),
        "created_at": int(time.time() * 1000),
    }

    owner_path = os.path.join(state_dir, "owner.json")
    fd, tmp_path = tempfile.mkstemp(prefix=".owner.", suffix=".tmp", dir=state_dir)
    try:
        os.chmod(tmp_path, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            if owner is not None:
                os.fchown(fh.fileno(), owner.pw_uid, owner.pw_gid)
            json.dump(record, fh, indent=2)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, owner_path)
    except Exception:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise

    return credential, owner_path


def main(argv=None):
    parser = argparse.ArgumentParser(description="Enroll or rotate the wheelchair-secret owner credential.")
    parser.add_argument("--config", required=True, help="Path to /etc/wheelchair-secret/config.json")
    args = parser.parse_args(argv)

    if os.geteuid() != 0:
        parser.exit(2, "Owner enrollment requires a trusted root session.\n")
    cfg = load_config(args.config)
    credential, owner_path = enroll_owner(cfg["state_dir"], owner=pwd.getpwnam("wheelchair-secret"))
    print(f"Owner verifier written to {owner_path}")
    print(f"Owner credential (shown once, bookmark and save now): {credential}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
