'use strict';

const PHYSICAL_PROVIDER = 'gemini';
const PHYSICAL_CLI = 'agy';
const PHYSICAL_ACCOUNT = 'default-gemini';

function family(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(gemini|claude|gpt)(?:[-\s]|$)/i);
  return match ? match[1].toLowerCase() : null;
}

function poolForModel(model, catalogRow) {
  if (typeof model !== 'string' || /^auto$/i.test(model.trim())) return null;
  const idPool = family(model);
  const name = catalogRow && (catalogRow.name || catalogRow.label);
  if (typeof name === 'string' && /^auto(?:\s|$)/i.test(name.trim())) return null;
  const namePool = family(name);
  if (idPool && namePool && idPool !== namePool) return null;
  const matched = idPool || namePool;
  return matched === 'gemini' ? 'gemini' : matched ? 'third-party' : null;
}

function selectionKeyForPool(pool) {
  return pool === 'gemini' ? 'gemini' : pool === 'third-party' ? 'gemini-third-party' : null;
}

module.exports = { PHYSICAL_PROVIDER, PHYSICAL_CLI, PHYSICAL_ACCOUNT, poolForModel, selectionKeyForPool };
