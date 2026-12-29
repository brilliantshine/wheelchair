'use strict';
const { json } = require('./values');
const https = require('node:https');
const http = require('node:http');

function bodyOf(request, limit = Infinity) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0, done = false;
    request.on('data', chunk => { if (done) return; size += chunk.length; if (size > limit) { done = true; request.pause(); return reject(Object.assign(new Error('request too large'), { status: 413 })); } chunks.push(chunk); });
    request.on('end', () => {
      if (done) return;
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(Object.assign(new Error('invalid JSON'), { status: 400 })); }
    });
    request.on('error', reject);
    request.on('aborted', () => reject(new Error('request aborted')));
  });
}
function send(response, status, data) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(json(data));
}
function requestJson(urlText, method, headers, payload, timeout = 5000, raw = false, wallClock = false, signal = undefined) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlText);
    const transport = url.protocol === 'https:' ? https : http;
    const data = payload === undefined ? '' : raw ? payload : json(payload);
    let deadline, responseStarted = false;
    const request = transport.request(url, { method, timeout, signal, headers: { ...headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, response => {
      responseStarted = true;
      let answer = '';
      response.on('data', chunk => { answer += chunk; });
      let ended = false;
      response.on('end', () => { ended = true; resolve({ status: response.statusCode, body: answer }); });
      response.on('aborted', () => reject(new Error('response aborted')));
      response.on('error', reject);
      response.on('close', () => { if (!ended) reject(new Error('response closed before end')); });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
    if (wallClock) {
      deadline = setTimeout(() => request.destroy(new Error(responseStarted ? 'response timeout' : 'timeout')), timeout);
      request.on('close', () => clearTimeout(deadline));
    }
    request.end(data);
  });
}
const NOT_HANDLED = Symbol('not handled');
module.exports = { NOT_HANDLED, bodyOf, send, requestJson };
