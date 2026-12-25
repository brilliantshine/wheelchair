'use strict';

module.exports = config => {
  // ACP advertises each effort as a distinct model ID. The shared adapter
  // requires that exact ID in session/new before it can submit a prompt.
  if (config.effort) {
    const levels = require('./manifest').models.efforts;
    const { model, effort } = config;
    if (!model || !levels.includes(effort)) throw Error('unsupported Antigravity effort');
    const suffix = levels.find(level => model.endsWith('-' + level));
    if (suffix && suffix !== effort) throw Error('conflicting Antigravity effort');
    config = { ...config, model: suffix ? model : model + '-' + effort, effort: undefined };
  }
  return require('../native-acp')(config, 'agy', '1.5.31');
};
module.exports.roleInput = require('../native-acp').roleInput;
