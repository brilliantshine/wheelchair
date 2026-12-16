'use strict';

module.exports = config => require('../native-acp')(config, 'kimi', '2.10.1');
module.exports.roleInput = require('../native-acp').roleInput;
