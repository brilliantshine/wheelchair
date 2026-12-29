// Calculate the Fit arrangement in canvas pixels, without touching the DOM.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WCMockupLayout = api;
})(typeof window === 'object' ? window : null, function () {
  'use strict';
  const GAP = 28, ROW_GAP = 24, MIN_SLOT = 130;
  const WIDE_PADDING = 30, PHONE_PADDING = 16;
  const positive = (n) => Number.isFinite(n) ? Math.max(0, n) : 0;
  function rowsAt(screens, available, scale) {
    const rows = [];
    let row = [], width = 0;
    for (const screen of screens) {
      const slot = Math.max(MIN_SLOT, screen.width * scale);
      if (row.length && width + GAP + slot > available + 1e-9) {
        rows.push(row);
        row = [];
        width = 0;
      }
      width += (row.length ? GAP : 0) + slot;
      row.push(screen);
    }
    if (row.length) rows.push(row);
    return rows;
  }
  function segmentLimit(screens, available) {
    let low = 0, high = 1;
    for (let i = 0; i < 55; i++) {
      const mid = (low + high) / 2;
      const width = screens.reduce((sum, screen) => sum + Math.max(MIN_SLOT, screen.width * mid), GAP * (screens.length - 1));
      if (width <= available) low = mid; else high = mid;
    }
    return low;
  }
  function wideScale(screens, available, height, overhead) {
    if (!screens.length) return 1;
    const cuts = [0.12, 1];
    for (let i = 0; i < screens.length; i++) {
      for (let j = i + 1; j <= screens.length; j++) {
        const limit = segmentLimit(screens.slice(i, j), available);
        if (limit > 0.12 && limit < 1) cuts.push(limit);
      }
    }
    cuts.sort((a, b) => a - b);
    let best = 0.12;
    for (let i = 0; i < cuts.length - 1; i++) {
      const lo = cuts[i], hi = cuts[i + 1];
      const rows = rowsAt(screens, available, (lo + hi) / 2);
      if (rows.some((row) => row.length === 1 && Math.max(MIN_SLOT, row[0].width * ((lo + hi) / 2)) > available)) continue;
      const pictureHeight = rows.reduce((sum, row) => sum + Math.max(...row.map((s) => s.height)), 0);
      const fixed = rows.length * overhead + Math.max(0, rows.length - 1) * ROW_GAP;
      const bound = pictureHeight ? (height - fixed) / pictureHeight : 1;
      const candidate = Math.min(hi, bound, 1);
      if (candidate >= lo && candidate > best) best = candidate;
    }
    return Math.max(0.12, Math.min(1, best));
  }
  function arrange(options) {
    const screens = options.screens.map((s) => ({ width: positive(s.width), height: positive(s.height) }));
    const padding = options.phone ? PHONE_PADDING : WIDE_PADDING;
    const width = positive(options.width), height = positive(options.height);
    const label = positive(options.labelHeight), button = positive(options.buttonHeight);
    const available = Math.max(0, width - 2 * padding);
    const freeHeight = Math.max(0, height - 2 * padding);
    const scale = options.phone ? 1 : wideScale(screens, available, freeHeight, label + button);
    const rows = options.phone ? (screens.length ? [screens] : []) : rowsAt(screens, available, scale);
    const items = [];
    let y = padding, totalWidth = 0;
    for (const row of rows) {
      const scales = row.map((s) => options.phone ? Math.min(1, s.width ? width * 0.78 / s.width : 1, s.height ? Math.max(0, freeHeight - label - button) / s.height : 1) : scale);
      const rowHeight = Math.max(...row.map((s, i) => s.height * scales[i]));
      let x = padding;
      row.forEach((s, i) => {
        const pictureWidth = s.width * scales[i], pictureHeight = s.height * scales[i];
        const slotWidth = Math.max(MIN_SLOT, pictureWidth);
        items.push({ x, y, slotWidth, slotHeight: label + rowHeight + button, scale: scales[i], picture: { x: x + (slotWidth - pictureWidth) / 2, y: y + label + (options.phone ? (rowHeight - pictureHeight) / 2 : rowHeight - pictureHeight), width: pictureWidth, height: pictureHeight } });
        x += slotWidth + GAP;
      });
      totalWidth = Math.max(totalWidth, x - GAP + padding);
      y += label + rowHeight + button + ROW_GAP;
    }
    return { scale, width: totalWidth, height: rows.length ? y - ROW_GAP + padding : 0, items };
  }
  return { arrange };
});
