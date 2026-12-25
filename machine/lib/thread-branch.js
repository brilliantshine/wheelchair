'use strict';

function idOnly(id) {
  return `wc/${id}`;
}

function nameFrom(title) {
  if (typeof title !== 'string') return null;
  let name = title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (name.length > 40) {
    const prefix = name.slice(0, 40);
    const cut = name[40] === '-' ? prefix : prefix.slice(0, prefix.lastIndexOf('-') > 0 ? prefix.lastIndexOf('-') : 40);
    name = cut.replace(/-+$/g, '');
  }
  if (!name) return null;
  return /^[0-9a-f]{12}$/.test(name) ? `t-${name}` : name;
}

function named(title, id) {
  const name = nameFrom(title);
  return name === null ? null : `wc/${name}/${id}`;
}

function roundName(title, n, id) {
  const suffix = `-r${n}`;
  const limit = 42 - suffix.length;
  if (!Number.isSafeInteger(n) || n < 1 || limit < 1) throw new RangeError('invalid round number');
  const name = (nameFrom(title) || 'round').slice(0, limit).replace(/-+$/, '') || 'round'.slice(0, limit);
  return `wc/${name}${suffix}/${id}`;
}

function matches(branch, id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{12}$/.test(id) || typeof branch !== 'string') return false;
  if (branch === idOnly(id)) return true;
  const match = /^wc\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([0-9a-f]{12})$/.exec(branch);
  return !!match && match[2] === id && !/^[0-9a-f]{12}$/.test(match[1]) && match[1].length <= 42;
}

function identity(branch, id) {
  return matches(branch, id) ? idOnly(id) : branch;
}

module.exports = { idOnly, nameFrom, named, roundName, matches, identity };
