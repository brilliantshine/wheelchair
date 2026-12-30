(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.wcCredentialGuard = api;
})(typeof window === 'object' ? window : null, function () {
  'use strict';

  const REPLACEMENT = '[credential removed]';

  // High-confidence token prefixes and formats. Each entry is matched against
  // a fresh RegExp per call so no stateful lastIndex leaks across invocations.
  const PATTERNS = [
    // PEM private key blocks (complete or header+body)
    /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----|$)/g,
    // Stripe / OpenAI / Anthropic / vendor sk_ / sk- / rk_ / whsec_ keys
    /\b(?:sk_live|sk_test|rk_live|rk_test|whsec)_[0-9A-Za-z]{16,}\b/g,
    /\bsk-(?:proj|ant|svcacct|admin)-[A-Za-z0-9_-]{20,}\b/g,
    /\bsk-[A-Za-z0-9_-]{24,}\b/g,
    // GitHub tokens
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
    /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g,
    // GitLab personal access tokens
    /\bglpat-[A-Za-z0-9_-]{20,}\b/g,
    // AWS Access Key IDs
    /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    // Google / Gemini API keys
    /\bAIza[0-9A-Za-z_-]{30,}\b/g,
    // Slack tokens
    /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
    // HuggingFace, npm, PyPI, Linear, SendGrid
    /\bhf_[A-Za-z0-9]{20,}\b/g,
    /\bnpm_[A-Za-z0-9]{20,}\b/g,
    /\bpypi-[A-Za-z0-9_-]{20,}\b/g,
    /\blin_api_[A-Za-z0-9]{20,}\b/g,
    /\blin_(?:oauth|refresh)_[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g,
    /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g,
    // JWTs (header.payload.signature)
    /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}\b/g,
    // Explicit Bearer token with high-entropy-looking value (>= 24 chars, has digit or mixed case/symbol)
    /\bBearer\s+[A-Za-z0-9._~+/-]{24,}=*(?=\s|$|["'`,;])/g,
  ];

  // Documented dummy/example markers that must not trigger a false positive.
  const DUMMY_RE = /(?:example|dummy|placeholder|redacted|fake|sample|changeme|replace[_-]?me|your[_-]?(?:api[_-]?)?key|your[_-]?token|xxxx+|00000000)/i;

  function isDummyMatch(match) {
    if (!match) return true;
    if (DUMMY_RE.test(match)) return true;
    // Strip known prefix before checking for repeated single-character runs
    const body = match.replace(/^Bearer\s+/i, '').replace(/^[a-z0-9_]+[-_]/i, '');
    if (body.length >= 8 && /^(.)\1+$/.test(body)) return true;
    return false;
  }

  function findMatches(text) {
    if (typeof text !== 'string' || !text) return [];
    const ranges = [];
    for (const template of PATTERNS) {
      const re = new RegExp(template.source, template.flags);
      let m;
      while ((m = re.exec(text)) !== null) {
        if (!m[0]) {
          re.lastIndex++;
          continue;
        }
        if (!isDummyMatch(m[0])) {
          ranges.push([m.index, m.index + m[0].length]);
        }
      }
    }
    if (ranges.length <= 1) return ranges;
    ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const merged = [ranges[0]];
    for (let i = 1; i < ranges.length; i++) {
      const prev = merged[merged.length - 1];
      const cur = ranges[i];
      if (cur[0] <= prev[1]) {
        if (cur[1] > prev[1]) prev[1] = cur[1];
      } else {
        merged.push(cur);
      }
    }
    return merged;
  }

  function containsCredential(text) {
    return findMatches(text).length > 0;
  }

  function stripCredentials(text) {
    if (typeof text !== 'string') return '';
    if (!text) return '';
    const ranges = findMatches(text);
    if (!ranges.length) return text;
    let out = '';
    let pos = 0;
    for (const [start, end] of ranges) {
      out += text.slice(pos, start) + REPLACEMENT;
      pos = end;
    }
    out += text.slice(pos);
    return out;
  }

  return { containsCredential, stripCredentials, findMatches };
});
