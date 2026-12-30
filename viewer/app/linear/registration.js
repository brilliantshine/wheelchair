'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const { atomicWrite, readJson, appError } = require('../state');

const validRecord = value => !(!value || typeof value.client_id !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(value.client_id) || value.client_id.startsWith('lin_') || !Array.isArray(value.addresses) || value.addresses.some(a => typeof a !== 'string'));

function addressesFor(origins = {}) { return [...new Set([origins.served, origins.loopback].filter(Boolean).map(origin => `${origin}/wheelchair/app/linear-return`) )]; }
function registrationLink(addresses) {
  const url = new URL('https://linear.app/settings/api/applications/new');
  for (const [key, value] of [['oauth.client_name', 'Wheelchair'], ['developer.name', 'Wheelchair'], ['oauth.grant_types', 'authorization_code']]) url.searchParams.set(key, value);
  for (const address of addresses) url.searchParams.append('oauth.redirect_uris', address);
  return url.href;
}

function clientId(input) {
  const id = typeof input === 'string' ? input.trim() : '';
  if (id.startsWith('lin_')) throw appError(400, 'That is a key, not a client ID');
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) throw appError(400, 'Enter a valid client ID');
  return id;
}

class Registration {
  constructor(hub, origins = {}, dir = path.join(hub.stateDir, 'linear')) {
    this.hub = hub;
    this.file = path.join(dir, 'registration.json');
    this.addresses = addressesFor(origins);
    this.record = null;
    this.unreadable = false;
  }
  async init() {
    try {
      const value = await readJson(this.file, null);
      if (value !== null && !validRecord(value)) throw new Error();
      this.record = value;
    } catch { this.unreadable = true; }
  }
  link() { return registrationLink(this.addresses); }
  async save(input) {
    const id = clientId(input);
    await this.store({ client_id: id, addresses: this.addresses });
  }
  async added() {
    if (!this.record) throw appError(400, 'Enter a client ID first');
    await this.store({ ...this.record, addresses: this.addresses });
  }
  async store(value) {
    await this.hub.state.queued(this.file, () => atomicWrite(this.file, `${JSON.stringify(value, null, 2)}\n`));
    this.record = value; this.unreadable = false;
  }
  async forSignin(value, saveSignin) {
    let previous;
    try { previous = await fs.readFile(this.file, 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const record = this.record, unreadable = this.unreadable;
    await this.store({ ...value, addresses: record?.client_id === value.client_id ? record.addresses : this.addresses });
    try { await saveSignin(); }
    catch (error) {
      await this.hub.state.queued(this.file, () => previous === undefined
        ? fs.unlink(this.file).catch(e => { if (e.code !== 'ENOENT') throw e; })
        : atomicWrite(this.file, previous));
      this.record = record; this.unreadable = unreadable; throw error;
    }
  }
  async clearUnreadable() {
    if (!this.unreadable) return;
    await this.hub.state.queued(this.file, () => fs.unlink(this.file).catch(error => { if (error.code !== 'ENOENT') throw error; }));
    this.record = null; this.unreadable = false;
  }
  changed() {
    const missing = this.addresses.filter(address => !this.record?.addresses.includes(address));
    return this.record && missing.length ? { missing } : null;
  }
}
module.exports = { Registration, validRecord, addressesFor, registrationLink, clientId };
