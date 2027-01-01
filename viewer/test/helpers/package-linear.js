'use strict';

module.exports = ({ test, assert, setup, close, Hub, coordinator, part }) => test('opening a part works with Linear updates off or throwing', async () => {
  const ctx = await setup();
  const h = new Hub({ stateDir: ctx.state, codeVersion: require('./app-machine').REPO_HEAD });
  try {
    await h.init();
    for (const broken of [false, true]) {
      const c = await coordinator(ctx, h, [part('a')]);
      if (broken) h.linearUpdates.partStarted = async () => { throw new Error('updates unavailable'); };
      const result = await require('../../app/packages').dispatch(h, { calling_session: c.sessions[0].name, action: 'open', item: 'a' });
      const member = await h.thread(result.thread);
      assert.equal(member.package_of, c.id);
      assert.equal(member.sessions[0].role, 'lead');
    }
  } finally { await h.close(); await close(ctx); }
});
