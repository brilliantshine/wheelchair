'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { arrange } = require('../pages/mockup-layout');
const base = { width: 800, height: 600, phone: false, labelHeight: 30, buttonHeight: 44 };
const run = (screens, extra = {}) => arrange({ ...base, screens, ...extra });

test('wide arrangement preserves order, gaps, slots and aligned bottoms', () => {
  const a = run([{ width: 100, height: 100 }, { width: 250, height: 180 }, { width: 700, height: 100 }]);
  assert.equal(a.items.length, 3);
  assert.equal(a.items[0].slotWidth, 130);
  assert.equal(a.items[1].x - a.items[0].x - a.items[0].slotWidth, 28);
  assert.equal(a.items[0].picture.y + a.items[0].picture.height, a.items[1].picture.y + a.items[1].picture.height);
  assert.equal(a.items[2].y - a.items[0].y - a.items[0].slotHeight, 24);
});
test('largest scale agrees with an independent dense scan', () => {
  const screens = [{ width: 510, height: 560 }, { width: 370, height: 240 }, { width: 260, height: 600 }, { width: 330, height: 300 }];
  const actual = run(screens);
  let best = 0.12;
  for (let s = 0.12; s <= 1; s += 0.0001) {
    let x = 0, h = 0, rowHeight = 0, rows = 1;
    for (const screen of screens) {
      const slot = Math.max(130, screen.width * s);
      if (x && x + 28 + slot > 740) { h += rowHeight; rowHeight = 0; x = 0; rows++; }
      x += (x ? 28 : 0) + slot;
      rowHeight = Math.max(rowHeight, screen.height * s);
    }
    if (h + rowHeight + rows * 74 + (rows - 1) * 24 <= 540) best = s;
  }
  assert.ok(actual.scale >= best - 1e-7 && actual.scale <= best + 0.00011, `${actual.scale} vs ${best}`);
});
test('cap, floor, overflow, single screen and zero canvas', () => {
  assert.equal(run([{ width: 50, height: 50 }]).scale, 1);
  const floor = run([{ width: 10000, height: 10000 }, { width: 10000, height: 10000 }]);
  assert.equal(floor.scale, 0.12);
  assert.ok(floor.height > 600 && floor.items[1].y > floor.items[0].y);
  const zero = run([{ width: 10, height: 10 }], { width: 0, height: 0 });
  assert.ok(Number.isFinite(zero.width) && Number.isFinite(zero.height) && Number.isFinite(zero.scale));
});
test('phone uses one row with independent width and height scales', () => {
  const a = run([{ width: 400, height: 100 }, { width: 100, height: 1000 }], { phone: true, width: 390, height: 600 });
  assert.equal(a.items[0].scale, 390 * 0.78 / 400);
  assert.equal(a.items[1].scale, (600 - 32 - 74) / 1000);
  assert.equal(a.items[0].y, a.items[1].y);
});


test('phone centers uneven pictures and all layouts return finite values in order', () => {
  const screens = [{ width: 400, height: 100 }, { width: 100, height: 1000 }];
  const phone = run(screens, { phone: true, width: 390, height: 600 });
  const [first, second] = phone.items;
  assert.equal(first.picture.y + first.picture.height / 2, second.picture.y + second.picture.height / 2);
  for (const options of [{ width: 0, height: 0 }, {}, { phone: true, width: 390 }, { phone: true, width: 0, height: 0 }]) {
    const result = run(screens, options);
    assert.equal(result.items.length, screens.length);
    for (const value of [result.scale, result.width, result.height]) assert.ok(Number.isFinite(value));
    result.items.forEach((item, index) => {
      assert.ok(Math.abs(item.picture.width - screens[index].width * item.scale) < 1e-8);
      for (const value of [item.x, item.y, item.slotWidth, item.slotHeight, item.scale, ...Object.values(item.picture)]) assert.ok(Number.isFinite(value));
    });
  }
});
