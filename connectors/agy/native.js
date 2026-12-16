'use strict';

module.exports = config => {
  if (!['1.5.31', '1.5.32'].includes(config.versionString)) throw Error('unsupported native configuration');
  return require('../native-acp')(config, 'agy', config.versionString);
};
module.exports.roleInput = require('../native-acp').roleInput;
