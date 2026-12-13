(function () {
  'use strict';
  function splitAttached(text) {
    const lines = String(text || '').split('\n');
    const files = [];
    while (lines.length) {
      const match = /^\[attached: (.+)\]$/.exec(lines[lines.length - 1]);
      if (!match) { if (files.length && !lines[lines.length - 1].trim()) { lines.pop(); continue; } break; }
      files.unshift(match[1]); lines.pop();
    }
    return { text: lines.join('\n').trim(), files };
  }
  if (typeof window !== 'undefined') window.WCAttachmentBody = { splitAttached };
  if (typeof module !== 'undefined' && module.exports) module.exports = { splitAttached };
})();
