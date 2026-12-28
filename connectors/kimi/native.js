'use strict';

module.exports = config => require('../native-acp')(config, 'kimi', require('./manifest'), module.exports.ownTools(config.ownAccess === undefined ? config.commandAccess : config.ownAccess));
module.exports.roleInput = require('../native-acp').roleInput;

module.exports.ownTools = access => access === 'full' ? ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'ReadMediaFile', 'WebSearch', 'FetchURL', 'Agent', 'Skill'] :
  access === 'read' ? ['Read', 'Glob', 'Grep', 'ReadMediaFile'] : [];

module.exports.scoutHelper = 'Agent';
