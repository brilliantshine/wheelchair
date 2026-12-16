'use strict';

module.exports = config => require('../native-acp')(config, 'agy', '1.5.31');
module.exports.roleInput = require('../native-acp').roleInput;
