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
  async function load(screen) {
    let response; let html;
    try {
      response = await fetch(screen.htmlHref, { cache: 'no-store', credentials: 'same-origin' });
      if (response.ok) html = await response.text();
    } catch (_) { return { state: isGone(screen) ? 'gone' : 'failed' }; }
    if (response.ok) {
      const prepared = prepare(html);
      note(screen, 'ok');
      return { state: 'ok', html: prepared };
    }
    if (response.status === 404 || response.status === 410) note(screen, 'gone');
    return { state: isGone(screen) ? 'gone' : 'failed' };
  }
  window.WCMockupHtml = { prepare, load, note, isGone };
})();
