// Prepare downloaded mockups for sandboxed, interactive srcdoc frames.
// Remember confirmed missing originals across popup and board instances.
(function () {
  'use strict';
  const gone = new Set();
  const key = (screen) => screen.draftKey + '|' + screen.htmlHref;
  function note(screen, state) {
    if (state === 'gone') gone.add(key(screen));
    if (state === 'ok') gone.delete(key(screen));
  }
  function isGone(screen) { return gone.has(key(screen)); }
  function prepare(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    function rewrite(root) {
      for (const template of root.querySelectorAll('template')) rewrite(template.content);
      for (const link of root.querySelectorAll('a, area')) {
        for (const attr of Array.from(link.attributes)) {
          if (attr.name.toLowerCase() === 'href' || attr.name.toLowerCase() === 'xlink:href') {
            const value = attr.value.trimStart();
            attr.value = value.startsWith('#') ? 'about:srcdoc' + value : 'javascript:void 0';
          }
          if (['target', 'ping', 'download'].includes(attr.name.toLowerCase())) link.removeAttributeNode(attr);
        }
      }
    }
    rewrite(doc);
    const policy = Array.from(doc.querySelectorAll('meta[http-equiv]')).find((meta) => meta.getAttribute('http-equiv').toLowerCase() === 'content-security-policy');
    if (policy) doc.head.prepend(policy);
    const style = doc.createElement('style');
    style.textContent = 'html{touch-action:pan-x pan-y}';
    doc.head.append(style);
    const doctype = html.match(/^(?:\uFEFF|\s|<!--[\s\S]*?-->)*(<!doctype\b[^>]*>)/i);
    return (doc.doctype && doctype ? doctype[1] : '') + doc.documentElement.outerHTML;
  }
  async function request(screen, body) {
    let response;
    let html;
    try {
      response = await fetch(screen.htmlHref, { cache: 'no-store', credentials: 'same-origin' });
      if (body && response.ok) html = await response.text();
      else if (response.body) response.body.cancel().catch(() => {});
    } catch (_) {
      return { state: isGone(screen) ? 'gone' : 'failed' };
    }
    if (response.ok) {
      const prepared = body ? prepare(html) : undefined;
      note(screen, 'ok');
      return { state: 'ok', html: prepared };
    }
    if (response.status === 404 || response.status === 410) note(screen, 'gone');
    return { state: isGone(screen) ? 'gone' : 'failed' };
  }
  function load(screen) { return request(screen, true); }
  function check(screen) { return request(screen, false); }
  window.WCMockupHtml = { prepare, load, check, note, isGone };
})();
