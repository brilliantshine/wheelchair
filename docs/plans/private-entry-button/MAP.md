# Map: private-entry-button

Area map: [private-secret-entry](../../maps/private-secret-entry.md)

## End-to-end comparison: `sudo` vs `private_secret`

```text
sudo card:
  sudo-helper/install.sh -> /etc/wheelchair-sudo.conf (url_base=https://<dns>:8445)
    -> helper.py POST /requests -> returns { request_id, url: url_base + "/r/" + rid }
    -> machine/lib/sudo.js -> card payload includes url
    -> viewer/pages/thread.js -> renders <a class="btn primary" target="_blank">Open to run</a>

private_secret card (today):
  secret-helper/install.sh -> /etc/wheelchair-secret/config.json (hostname, port; 0640 root:wheelchair-secret)
    -> broker health/register/status -> NO broker URL/hostname/port returned
    -> machine/lib/private-secret.js -> allowlist drops any unapproved fields
    -> viewer/app/private-secrets.js -> card.data has machine & upstream origin, NO private-entry URL
    -> viewer/pages/thread.js -> static "Open your trusted private-entry bookmark..." (no link button)
```

- **`sudo` path:** `sudo-helper/install.sh:43` writes `url_base=https://<tailscale-dns>:8445` to `/etc/wheelchair-sudo.conf` (`0644`, `root:root`). `sudo-helper/helper.py:304` returns `url` on `/requests` over `/run/wheelchair-sudo/intake.sock`, `machine/lib/sudo.js:53-55` + `machine/service.js:4053` attach `url` to the `sudo` card, and `viewer/pages/thread.js:2556-2559` renders `Open to run` whenever `/^https:\/\//.test(String(card.url))`.
- **`private_secret` path:** `secret-helper/broker_state.py:275-280,334-457` returns neither `hostname`, `port`, nor a broker entry URL on `/v1/health`, `/v1/register`, or `/v1/status` (`origin` in those responses is the upstream API origin, `secret-helper/broker_state.py:460-476`). `machine/lib/private-secret.js:297-350` strictly allowlists fields from the broker, `viewer/app/private-secrets.js:61-89` puts no broker URL in `card.data`, and `viewer/pages/thread.js:2754-2763` renders only `Copy request code`, `Decline`, and `Talk about it`.

## Who can set or alter each destination source

`wheelchair-viewer` (hub) and `wheelchair-machine` run as user units under the ordinary machine user, so unsandboxed same-UID processes can read and write `~/.local/state/wheelchair/` (`install.sh:210-230`; `docs/plans/private-secret-entry/MAP.md:50`).

| Destination source | Location & mode | Who can set or alter it | Notes |
|---|---|---|---|
| Broker config | `/etc/wheelchair-secret/config.json` (`0640`, `root:wheelchair-secret`, `secret-helper/install.sh:517-536,577`) | `root` only (unreadable by machine user, `secret-helper/README.md:89`) | Holds `hostname` and `port` (`secret-helper/service.py:250-252`). If exposed over `/v1/health` or `/v1/register`, it still transits `machine/service.js` and `viewer/app/private-secrets.js` (both machine-user UID). |
| Broker systemd socket | `/etc/systemd/system/wheelchair-secret-tls.socket` (`0644`, `root:root`, `secret-helper/install.sh:541-562`) | `root` writes; machine user can read | Contains `ListenStream=<tailnet_address>:<port>` (IP, not Tailscale DNS name). |
| Hub machine registry | `~/.local/state/wheelchair/machines.json` (`0600`, `install.sh:224-229`; `viewer/app/state.js:93,255-272,319-328`) | Admin/user edits on hub; `State.markMachineSeen` updates `last_seen`; writable by same-UID processes on hub | No browser UI edits `machines.json`. `address` may be an IP or `127.0.0.1`, not necessarily the Tailscale TLS DNS name. |
| Hub settings store | `~/.local/state/wheelchair/settings.json` (`0600`, `viewer/app/state.js:95,285-306`) | Signed-in browser owner via `/settings` routes (`viewer/app/routes.js`); writable by same-UID processes on hub | Currently has no per-machine `private_entry_url` or machine map (`viewer/app/settings.js:102,694`). |
| Browser storage | Origin-scoped `localStorage` on the trusted client device | Only the user's browser on that device (assuming trusted hub origin) | Cannot be altered by a tool machine's agent or `machines.json`, but is per-browser/per-device rather than shared across devices. |

- **Where an independently enrolled address could live:**
  1. **Per-browser (`localStorage`)** on the trusted device: isolated from machine/hub disk writes, but not synced across devices.
  2. **Hub `settings.json` (per-machine map) or `machines.json`:** shared across the owner's browsers and works without upgrading `secret-helper`, but sits inside the hub user's `~/.local/state/wheelchair/`.
  3. **Broker `/v1/health` or `/v1/register` (sourced from `/etc/wheelchair-secret/config.json`) -> `machine` -> hub:** zero manual URL entry and automatically per-machine, but requires a `secret-helper` upgrade and still crosses the machine-user relay.

## Impact on old installs, old cards, and multiple machines

- **Old installs:** `./install.sh` never touches `wheelchair-secret.service`; admins must manually stage and run `sudo .../secret-helper/install.sh` (`secret-helper/README.md:3,15-39`). Any existing `secret-helper` install lacks any new broker discovery field until upgraded. If no URL is available, the UI would have to omit the button (just as `sudo` omits `Open to run` when `card.url` is missing at `viewer/pages/thread.js:2556`) or fall back to an owner-configured URL.
- **Old cards:** Persisted `private_secret` cards in `thread.json` have `card.data.machine` (`adm.machine`) and upstream `card.data.origin`, with no broker entry URL (`viewer/app/private-secrets.js:61-89`). Terminal cards (`supplied`, `expired`, `cancelled`, `refused`, `unconfirmed`, `unavailable`, `blocked`) do not show waiting actions (`viewer/pages/thread.js:2660-2721`). Existing `waiting` cards would only get a button if resolved dynamically from per-machine state/settings or refreshed on the next `reconcileAdmission` poll.
- **Multiple machines:** Each tool machine runs its own `wheelchair-secret.service` on its own `<tailscale-dns>:<port>` (`secret-helper/install.sh:520-526`). Admissions already record `adm.machine = thread.machine` (`viewer/app/private-secrets.js:70,496`), with `hub` aliasing the local machine in `machines.json` (`viewer/app/state.js:264-272`). Any destination URL must be keyed per machine (not one global URL).

## Does the original no-login-through-card rule need revision?

**Yes — the literal rule conflicts with this button.**

- `docs/plans/private-secret-entry/PLAN.md:78` states: *"The installation instructions have the user bookmark the exact enrolled HTTPS origin on a trusted device outside the agent account. No login through a card link."* The same assumption appears in `secret-helper/README.md:41-45` and `viewer/pages/thread.js:2754` (*"Open your trusted private-entry bookmark..."*).
- Navigating to `https://<tailscale-dns>:<port>/` from an `Open private entry` button opens the broker's sign-in gate (`secret-helper/web/index.html:48-70`) via a card link.
- Two distinct risks were bundled into that rule:
  1. **Auto-login / credential in link:** `secret-helper/service.py` and `secret-helper/web/entry.js:612-663` still require the owner to manually enter the high-entropy owner credential on the broker origin (no token/code in URL can sign the owner in). That invariant remains intact.
  2. **Destination-origin spoofing:** A bookmark on the user's device cannot be rewritten by an agent on the machine or hub. A URL supplied by the hub or relayed by `machine/service.js` *could* be altered by a same-UID compromise on that host, making browser TLS/address-bar verification and origin-bound password-manager autofill the last line of defense unless the destination is enrolled/verified independently of the machine relay.

## What I did not look at

- `secret-helper/test/*`, `machine/test/*`, and `viewer/test/*` test fixtures.
- `viewer/app/handoff.js` / `viewer/app/handoff-import.js` serialization of `private_secret` cards.
- `sudo-helper/static/page.html` and `page.js`.
- Live `/etc/wheelchair-secret/*`, `/etc/wheelchair-sudo.conf`, or `~/.local/state/wheelchair/*` files.
