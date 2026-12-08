'use strict';
const { createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');

function encoding(header) {
  const values = new Map();
  for (const part of String(header || '').split(',')) {
    const [name, ...params] = part.trim().toLowerCase().split(';');
    if (!name) continue;
    let q = 1;
    for (const param of params) if (/^\s*q\s*=/.test(param)) {
      const value = param.split('=')[1].trim();
      q = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(value) ? Number(value) : 0;
    }
    values.set(name, q);
  }
  const gzip = values.get('gzip') ?? values.get('*') ?? 0;
  return gzip > 0 ? 'gzip' : 'identity';
}
function vary(value) {
  const parts = String(value || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!parts.some(s => s === '*' || s.toLowerCase() === 'accept-encoding')) parts.push('Accept-Encoding');
  return parts.join(', ');
}
function encode(body, selected) {
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const bodyBytes = selected === 'gzip' ? gzipSync(bytes) : bytes;
  const etag = `"${createHash('sha256').update(bodyBytes).digest('hex')}"`;
  return { bodyBytes, etag, encoding: selected };
}
module.exports = { encoding, vary, encode };
