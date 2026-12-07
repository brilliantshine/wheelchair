(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.wcPrivateEntry = api;
})(typeof window === 'object' ? window : null, function () {
  'use strict';

  const STORAGE_PREFIX = 'wc-private-entry:';

  function defaultStorage() {
    try {
      return typeof window === 'object' && window.localStorage ? window.localStorage : null;
    } catch (e) {
      return null;
    }
  }

  function storageKey(machine) {
    if (typeof machine !== 'string' || !machine) return null;
    return STORAGE_PREFIX + encodeURIComponent(machine);
  }

  function reject(error) {
    return { ok: false, error };
  }

  function validPort(portStr) {
    if (!/^[1-9][0-9]{0,4}$/.test(portStr)) return false;
    const n = Number(portStr);
    return n >= 1 && n <= 65535;
  }

  function isStrictIpv4(labels) {
    if (labels.length !== 4) return false;
    return labels.every((l) => /^(?:0|[1-9][0-9]{0,2})$/.test(l) && Number(l) <= 255);
  }

  function isValidDnsOrIpv4Host(host) {
    if (!host || host.length > 253 || host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
      return false;
    }
    const labels = host.split('.');
    if (labels.every((l) => /^(?:0[xX][0-9a-fA-F]+|[0-9]+)$/.test(l))) {
      return isStrictIpv4(labels);
    }
    const dnsLabelRe = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
    if (!labels.every((l) => dnsLabelRe.test(l))) return false;
    if (labels.length >= 2 && /^[0-9]+$/.test(labels[labels.length - 1])) return false;
    return true;
  }

  /**
   * Strictly validate an HTTPS origin (scheme + hostname + optional port + optional single trailing slash).
   * Rejects credentials, non-root paths, dot segments, queries, fragments, percent-encoding, and whitespace
   * before URL normalization can hide them.
   */
  function parseOrigin(raw, opts) {
    const trim = !opts || opts.trim !== false;
    if (typeof raw !== 'string') return reject('Enter an HTTPS address like https://machine.tailnet.ts.net:8444.');
    if (!trim && /^\s|\s$/.test(raw)) return reject('Address must not have leading or trailing whitespace.');
    const input = trim ? raw.trim() : raw;
    if (!input) return reject('Enter an HTTPS address like https://machine.tailnet.ts.net:8444.');
    if (/[\s\u0000-\u001f\u007f]/.test(input)) return reject('Address must not contain whitespace.');
    if (!/^https:\/\//i.test(input)) return reject('Address must start with https://.');

    const afterScheme = input.slice(8);
    const auth = afterScheme.endsWith('/') ? afterScheme.slice(0, -1) : afterScheme;
    if (!auth) return reject('Enter a hostname after https://.');
    if (/[/?#@\\% ]/.test(auth)) {
      return reject('Enter only the HTTPS origin (hostname and optional port), with no path, query, fragment, or credentials.');
    }

    let hostPart = '';
    let portPart;
    if (auth.startsWith('[')) {
      const m = /^(\[[^\]]+\])(?::(.*))?$/.exec(auth);
      if (!m) return reject('Enter a valid HTTPS hostname or IPv6 literal.');
      hostPart = m[1];
      portPart = m[2];
    } else {
      const colonIdx = auth.indexOf(':');
      if (colonIdx !== -1) {
        if (auth.indexOf(':', colonIdx + 1) !== -1) return reject('Enter a valid HTTPS hostname and optional port.');
        hostPart = auth.slice(0, colonIdx);
        portPart = auth.slice(colonIdx + 1);
      } else {
        hostPart = auth;
      }
      if (!isValidDnsOrIpv4Host(hostPart)) {
        return reject('Enter a valid HTTPS hostname or dotted IPv4 address.');
      }
    }

    if (portPart !== undefined && !validPort(portPart)) {
      return reject('Port must be a number between 1 and 65535.');
    }

    let url;
    try {
      url = new URL('https://' + hostPart + (portPart ? ':' + portPart : ''));
    } catch (e) {
      return reject('Enter a valid HTTPS address.');
    }
    if (
      url.protocol !== 'https:' ||
      url.username !== '' ||
      url.password !== '' ||
      url.pathname !== '/' ||
      url.search !== '' ||
      url.hash !== '' ||
      !url.origin ||
      url.origin === 'null' ||
      !url.origin.startsWith('https://')
    ) {
      return reject('Enter a valid HTTPS origin.');
    }
    return { ok: true, origin: url.origin, openUrl: url.origin + '/' };
  }

  function readEntry(machine, storage) {
    const key = storageKey(machine);
    if (!key) return { ok: true, key: null, raw: null, origin: null };
    const store = storage || defaultStorage();
    if (!store) return { ok: false, key, raw: null, origin: null, unavailable: true };
    let raw = null;
    try {
      raw = store.getItem(key);
    } catch (e) {
      return { ok: false, key, raw: null, origin: null, unavailable: true };
    }
    if (raw === null || raw === '') return { ok: true, key, raw: null, origin: null };
    const parsed = parseOrigin(raw, { trim: false });
    if (!parsed.ok) return { ok: true, key, raw, origin: null, corrupt: true };
    return { ok: true, key, raw, origin: parsed.origin };
  }

  function normalizeRaw(raw) {
    return (raw === undefined || raw === null || raw === '') ? null : String(raw);
  }

  function saveEntry(machine, nextInput, expectedRaw, storage) {
    const key = storageKey(machine);
    if (!key) return reject('Missing machine identity on this request.');
    const parsed = parseOrigin(nextInput, { trim: true });
    if (!parsed.ok) return parsed;
    const store = storage || defaultStorage();
    if (!store) return reject('Browser storage is unavailable here. Use your trusted bookmark instead.');
    let currentRaw = null;
    try {
      currentRaw = store.getItem(key);
    } catch (e) {
      return reject('Browser storage is unavailable here. Use your trusted bookmark instead.');
    }
    if (normalizeRaw(currentRaw) !== normalizeRaw(expectedRaw)) {
      return {
        ok: false,
        conflict: true,
        error: 'The saved address for ' + machine + ' changed in another tab. Reopen this form to review the newer value.',
      };
    }
    try {
      store.setItem(key, parsed.origin);
      return { ok: true, key, raw: parsed.origin, origin: parsed.origin };
    } catch (e) {
      return reject('Could not save the sign-in address in this browser.');
    }
  }

  function removeEntry(machine, expectedRaw, storage) {
    const key = storageKey(machine);
    if (!key) return reject('Missing machine identity on this request.');
    const store = storage || defaultStorage();
    if (!store) return reject('Browser storage is unavailable here. Use your trusted bookmark instead.');
    let currentRaw = null;
    try {
      currentRaw = store.getItem(key);
    } catch (e) {
      return reject('Browser storage is unavailable here. Use your trusted bookmark instead.');
    }
    if (normalizeRaw(currentRaw) !== normalizeRaw(expectedRaw)) {
      return {
        ok: false,
        conflict: true,
        error: 'The saved address for ' + machine + ' changed in another tab. Reopen this form to review the newer value.',
      };
    }
    try {
      store.removeItem(key);
      return { ok: true, key, raw: null, origin: null };
    } catch (e) {
      return reject('Could not remove the sign-in address from this browser.');
    }
  }

  function openUrlForOrigin(origin) {
    const parsed = parseOrigin(origin, { trim: false });
    return parsed.ok ? parsed.openUrl : null;
  }

  return {
    STORAGE_PREFIX,
    storageKey,
    parseOrigin,
    readEntry,
    saveEntry,
    removeEntry,
    openUrlForOrigin,
  };
});
