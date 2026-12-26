'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CLIENT_ACTIVITY_FORMAT,
  normalize,
  settled,
  pasteLanded,
  pasteRecord,
  continuity,
  parseClientActivity,
  contradicts,
  mayEnter
} = require('../lib/own-paste');

function makeClock(start = 1000) {
  let time = start;
  return {
    now: () => time,
    sleep: async ms => { time += ms; }
  };
}

function readyObs(overrides = {}) {
  return {
    readable: true,
    empty: true,
    focused: true,
    working: false,
    overlay: false,
    paste_indicator: false,
    text: '',
    ...overrides
  };
}

test('1. contradicts: multiline payload that also soft-wraps returns false', () => {
  const payload = 'First line of the message.\nSecond line with details and more words here.\nThird line.';
  const visible = 'First line of the message. Second line with\ndetails and more words\nhere. Third line.';
  assert.equal(contradicts(visible, payload), false);
});

test('2. contradicts: soft-wrapped long token returns false', () => {
  const token = 'https://example.com/' + 'a'.repeat(180);
  const payload = `Check ${token} now`;
  const visible = `Check https://example.com/${'a'.repeat(50)}\n  ${'a'.repeat(60)}\n  ${'a'.repeat(70)} now`;
  assert.equal(contradicts(visible, payload), false);
});

test('3. contradicts: visible text ending in ellipsis returns false', () => {
  const payload = 'Please review the implementation details in full before proceeding.';
  const visible = 'Please review the implementation details…';
  assert.equal(contradicts(visible, payload), false);
});

test('4. contradicts: box showing only paste-marker chips returns false', () => {
  const payload = 'Line 1\nLine 2\nLine 3\nLine 4';
  assert.equal(contradicts('[Pasted text #1 +12 lines]', payload), false);
  assert.equal(contradicts('[pasted 3 lines] [+3 lines]', payload), false);
  assert.equal(contradicts('[+3 lines]', payload), false);
});

test('5. contradicts: foreign text and mixed own-plus-foreign text return true', () => {
  assert.equal(contradicts('hello', 'status report'), true);
  assert.equal(contradicts('status report extra', 'status report'), true);
});

test('contradicts cleans authored terminal markers on both sides', () => {
  for (const marker of ['…', '[Pasted text #1 +3 lines]', '[+4 lines]']) {
    const text = `status ${marker} report`;
    assert.equal(contradicts(text, text), false, marker);
    assert.equal(contradicts(`different ${marker} report`, text), true, marker);
  }
});

test('6. contradicts: null, empty, or undefined visible returns false', () => {
  assert.equal(contradicts(null, 'status report'), false);
  assert.equal(contradicts('', 'status report'), false);
  assert.equal(contradicts(undefined, 'status report'), false);
});

test('7. pasteLanded: slow echo, timeout, and flicker reset', async () => {
  {
    const clock = makeClock(0);
    let reads = 0;
    const result = await pasteLanded(async () => {
      reads++;
      if (reads <= 3) return readyObs({ empty: true, text: '' });
      return readyObs({ empty: false, text: 'hello' });
    }, { timeoutMs: 3000, stableMs: 150, pollMs: 100, ...clock });
    assert.equal(result.landed, true);
    assert.equal(result.observation.text, 'hello');
  }

  {
    const clock = makeClock(0);
    const result = await pasteLanded(async () => readyObs({ empty: true, text: '' }), {
      timeoutMs: 3000, stableMs: 150, pollMs: 100, ...clock
    });
    assert.equal(result.landed, false);
    assert.equal(result.reason, 'paste_unconfirmed');
  }

  {
    const clock = makeClock(0);
    const seq = [
      readyObs({ empty: false, text: 'a' }),
      readyObs({ empty: true, text: '' }),
      readyObs({ empty: false, text: 'a' }),
      readyObs({ empty: false, text: 'a' }),
      readyObs({ empty: false, text: 'a' })
    ];
    let idx = 0;
    const result = await pasteLanded(async () => {
      const obs = seq[Math.min(idx++, seq.length - 1)];
      return obs;
    }, {
      timeoutMs: 3000,
      stableMs: 150,
      pollMs: 100,
      ...clock
    });
    assert.equal(result.landed, true);
    assert.equal(idx, 5);
    assert.equal(clock.now(), 400);
  }
});

test('8. pasteLanded: paste_indicator with empty composer lands; overlay never counts', async () => {
  {
    const clock = makeClock(0);
    const result = await pasteLanded(
      async () => readyObs({ empty: true, paste_indicator: true, text: '' }),
      { timeoutMs: 1000, stableMs: 150, pollMs: 100, ...clock }
    );
    assert.equal(result.landed, true);
  }

  {
    const clock = makeClock(0);
    const result = await pasteLanded(
      async () => readyObs({ empty: false, overlay: true, text: 'hello' }),
      { timeoutMs: 500, stableMs: 150, pollMs: 100, ...clock }
    );
    assert.equal(result.landed, false);
    assert.equal(result.reason, 'paste_unconfirmed');
  }
});

test('9. settled: working, draft present, overlay, full window ok, and mid-window working', async () => {
  {
    const clock = makeClock(0);
    const res = await settled(async () => readyObs({ working: true }), { ...clock });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'not_ready');
    assert.equal(res.detail, 'working');
  }

  {
    const clock = makeClock(0);
    const res = await settled(async () => readyObs({ empty: false, text: 'draft' }), { ...clock });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'not_ready');
    assert.equal(res.detail, 'not_empty');
  }

  {
    const clock = makeClock(0);
    const res = await settled(async () => readyObs({ overlay: true, focused: false }), { ...clock });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'not_ready');
    assert.equal(res.detail, 'overlay');
  }

  {
    const clock = makeClock(0);
    let reads = 0;
    const res = await settled(async () => {
      reads++;
      return readyObs();
    }, { settleMs: 1500, pollMs: 100, ...clock });
    assert.equal(res.ok, true);
    assert.equal(reads, 16);
  }

  {
    const clock = makeClock(0);
    let reads = 0;
    const res = await settled(async () => {
      reads++;
      return readyObs({ working: reads === 5 });
    }, { settleMs: 1500, pollMs: 100, ...clock });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'not_ready');
    assert.equal(res.detail, 'working');
    assert.equal(reads, 5);
  }
});

test('10. settled with sendNow: working ok in one read; overlay still fails', async () => {
  {
    const clock = makeClock(0);
    let reads = 0;
    const res = await settled(async () => {
      reads++;
      return readyObs({ working: true });
    }, { sendNow: true, ...clock });
    assert.equal(res.ok, true);
    assert.equal(reads, 1);
  }

  {
    const clock = makeClock(0);
    const res = await settled(async () => readyObs({ working: true, overlay: true }), { sendNow: true, ...clock });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'not_ready');
    assert.equal(res.detail, 'overlay');
  }
});

test('11. continuity: identical, typed, pane_changed, session_changed, client_keys, unknown client activity', () => {
  const base = {
    session_instance: 'sess-1',
    pane_generation: 2,
    physical: { server: 'default', target: '%1' },
    typing_stamp: { seq: 4 },
    client_activity: 1700000000
  };
  const record = pasteRecord({ ...base, landed_observation: readyObs({ empty: false, text: 'hi' }), now: () => 5000 });
  assert.equal(record.pasted_at, 5000);
  assert.equal(record.client_activity_at_paste, 1700000000);

  assert.deepEqual(continuity(base, record), { ok: true });
  assert.deepEqual(continuity({ ...base, typing_stamp: { seq: 5 } }, record), { ok: false, reason: 'typed' });
  assert.deepEqual(continuity({ ...base, pane_generation: 3 }, record), { ok: false, reason: 'pane_changed' });
  assert.deepEqual(continuity({ ...base, physical: { server: 'default', target: '%2' } }, record), { ok: false, reason: 'pane_changed' });
  assert.deepEqual(continuity({ ...base, session_instance: 'sess-2' }, record), { ok: false, reason: 'session_changed' });
  assert.deepEqual(continuity({ ...base, client_activity: 1700000001 }, record), { ok: false, reason: 'client_keys' });
  assert.deepEqual(continuity({ ...base, client_activity: null }, record), { ok: true });

  const unknownRecord = pasteRecord({ ...base, client_activity: null, typing_stamp: undefined, now: () => 5000 });
  assert.deepEqual(continuity({ ...base, typing_stamp: null, client_activity: 1700000999 }, unknownRecord), { ok: true });
});

test('12. mayEnter: precedence order', () => {
  assert.deepEqual(
    mayEnter({ settledBefore: false, landed: false, continuity: { ok: false, reason: 'typed' }, visible: 'foreign', payload: 'own' }),
    { ok: false, reason: 'not_settled' }
  );
  assert.deepEqual(
    mayEnter({ settledBefore: true, landed: false, continuity: { ok: false, reason: 'typed' }, visible: 'foreign', payload: 'own' }),
    { ok: false, reason: 'paste_unconfirmed' }
  );
  assert.deepEqual(
    mayEnter({ settledBefore: true, landed: true, continuity: { ok: false, reason: 'typed' }, visible: 'foreign', payload: 'own' }),
    { ok: false, reason: 'foreign_text' }
  );
  assert.deepEqual(
    mayEnter({ settledBefore: true, landed: true, continuity: { ok: true }, visible: 'foreign', payload: 'own' }),
    { ok: true }
  );
  assert.deepEqual(
    mayEnter({ settledBefore: true, landed: true, continuity: { ok: true }, visible: 'own', payload: 'own' }),
    { ok: true }
  );
});

test('13. normalize: maps Claude-like observation and overlay observation correctly', () => {
  const claudeObs = normalize(
    {
      run: { active: false },
      focus: 'composer',
      composer: {
        found: true,
        focused: true,
        empty: false,
        draft_text: 'hello world',
        paste_indicator: true,
        wrapped_paste_text: null
      }
    },
    '> hello world\n'
  );
  assert.deepEqual(claudeObs, {
    readable: true,
    empty: false,
    focused: true,
    working: false,
    overlay: false,
    paste_indicator: true,
    text: 'hello world'
  });

  const overlayObs = normalize(
    {
      run: { active: true },
      focus: 'permission_prompt',
      composer: {
        found: false,
        focused: false,
        empty: true,
        draft_text: undefined,
        paste_indicator: false
      }
    },
    'Allow tool?\n'
  );
  assert.deepEqual(overlayObs, {
    readable: true,
    empty: true,
    focused: false,
    working: true,
    overlay: true,
    paste_indicator: false,
    text: null
  });
});

test('14. parseClientActivity and CLIENT_ACTIVITY_FORMAT', () => {
  assert.equal(CLIENT_ACTIVITY_FORMAT, '#{session_activity}');
  assert.equal(parseClientActivity('1797284141\n'), 1797284141);
  assert.equal(parseClientActivity(''), null);
  assert.equal(parseClientActivity('  \n'), null);
  assert.equal(parseClientActivity('abc'), null);
  assert.equal(parseClientActivity(null), null);
});

test('4b. contradicts: a paste chip cut off by truncation or the box edge returns false', () => {
  assert.equal(contradicts('[Pasted text #1 +1…', 'status report'), false);
  assert.equal(contradicts('[pasted 3 li', 'status report'), false);
  assert.equal(contradicts('status [Pasted text #2 +4…', 'status report and more'), false);
  assert.equal(contradicts('hello [Pasted text #1 +1…', 'status report'), true);
});


test('client activity requires matching text or the recorded chip and no typing lease', () => {
  const args = { settledBefore: true, landed: true, continuity: { ok: false, reason: 'client_keys' }, payload: 'hello … [Pasted text #3 +2 lines]' };
  assert.deepEqual(mayEnter({ ...args, visible: args.payload }), { ok: true });
  assert.equal(mayEnter({ ...args, visible: 'other' }).reason, 'foreign_text');
  assert.equal(mayEnter({ ...args, visible: args.payload, typingLease: true }).reason, 'client_keys');
  const pasteRecord = { landed_observation: { text: '[Pasted text #1 +2 lines]' } };
  assert.deepEqual(mayEnter({ ...args, visible: pasteRecord.landed_observation.text, pasteRecord }), { ok: true });
  assert.equal(mayEnter({ ...args, visible: '[Pasted text #2 +2 lines]', pasteRecord }).reason, 'foreign_text');
  assert.equal(mayEnter({ ...args, continuity: { ok: false, reason: 'typed' }, visible: args.payload }).reason, 'typed');
});
