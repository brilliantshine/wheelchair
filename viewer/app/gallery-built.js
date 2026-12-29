'use strict';

// Match only live gallery screens and public comparison entries, before paging.
function galleryBuilt(rows, gallery, { archived, keptFiles } = {}) {
  if (!gallery) return null;
  const screens = new Set([...(gallery.versions || []).flatMap(version => version.members), ...(gallery.earlier?.members || [])]);
  const kept = new Set(keptFiles || []);
  const ordered = [...rows].sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0) || (b.seq || 0) - (a.seq || 0) || (b.order || 0) - (a.order || 0));
  const result = {};
  for (const row of ordered) for (const entry of row.comparison.entries) {
    const member = entry.mockup?.member;
    const id = gallery.aliases?.[member] || member;
    const built = entry.built;
    if (!member || !screens.has(id) || !Object.hasOwn(gallery.members, id) || Object.hasOwn(result, id)
      || built?.availability !== 'available' || !built.card || (archived && !kept.has(built.card.file))) continue;
    result[id] = { group: row.comparison.id, entry: entry.id, card: built.card,
      ...(built.width !== undefined ? { width: built.width } : {}), ...(built.height !== undefined ? { height: built.height } : {}) };
  }
  return Object.keys(result).length ? result : null;
}
module.exports = galleryBuilt;
