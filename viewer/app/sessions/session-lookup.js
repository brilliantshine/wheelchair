'use strict';
// Find an agent in a thread by name
module.exports = { session };
const { appError } = require('../state.js');


function session(thread, name) {
  const found = thread.sessions.find((item) => item.name === name);
  if (!found) throw appError(404, 'session not found in thread');
  return found;
}
