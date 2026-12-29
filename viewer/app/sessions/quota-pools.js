'use strict';
// Tell which quota pool a start uses
const { selectionKeyForPool } = require('../../../connectors/agy/selection.js');
const connectors = require('../../../connectors');


const validPool = (pool) => (selectionKeyForPool(pool) ? pool : null);
// A start of a split-quota connector that names its pool. Only these may change an uncertain
// dispatch, and only through retire-if-unadmitted; every other start is repeated exactly.
const splitStart = (body) => Boolean(connectors.manifest(body?.cli)?.usage?.splitQuotas && validPool(body.quota_pool));
const splitProvider = (provider) => Boolean(connectors.byProvider(provider)?.usage?.splitQuotas);
module.exports = { splitProvider, validPool, splitStart };
