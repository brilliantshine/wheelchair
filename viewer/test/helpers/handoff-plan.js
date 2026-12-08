'use strict';
// Commit-addressed fake for handoff tests. An absent PLAN.md returns 404.
function call(commits = {}) {
  return async (_machine, _path, _method, input) => {
    const files = commits[input.commit] || {};
    if (input.action === 'read' && Object.hasOwn(files, input.file)) return {content: files[input.file]};
    if (input.action === 'check-mockups' && input.files.every(file => Object.hasOwn(files, file))) return {ok:true};
    const error = new Error('not found'); error.status = 404; throw error;
  };
}
module.exports = {call};
