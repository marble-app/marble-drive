// Tabs in project groups (The Island, "Tabs by project"): which group a tab
// sits in, what the group is called and the colour it wears.
//
// A group is the folder two levels down from the drive's top: Acme/Orchard,
// Research/Marble, Notes and Sketches/Drive and Sharing, or Dora's Days for a
// page one level down. Replayed against the owner's sessions from 16 November
// to 14 December, two levels kept the most moves inside one group (48%) with
// the fewest groups open at once (three, four at the 90th percentile), where a
// page's own folder split one project into several and the top level merged
// unrelated ones. The folders the Drive gives a colour sit at those two levels
// too.
//
// A chat's file in Chats/ sits with the app it works on; a chat about nothing
// in particular sits in Chats. A page at the drive's top (the Drive, Agents)
// sits in This drive. The colour is the one the folder wears in the Drive: the
// tint somebody gave it, else its realm's (runtime/shell.js wear()).

// The realms' colours, light and dark, as runtime/shell.js REALMS.
const REALMS = {
  research: ['#2f6f5b', '#6fbfa2'],
  fun: ['#c45c3e', '#e08a6a'],
  days: ['#6f8f7d', '#8fb09a'],
  marble: ['#7e91a3', '#9bb0c0'],
  travel: ['#3d6b8a', '#7aa0b8'],
};

const DEPTH = 2;

const { ownName } = require('./own-pages');

/** The colour a folder wears on the Drive, or null for none. */
function colorOf(folder, { tints = [], realms = {}, dark = false } = {}) {
  if (!folder) return null;
  const tint = (Array.isArray(tints) ? tints : [])
    .filter((t) => t?.path && t.hex && (folder === t.path || folder.startsWith(`${t.path}/`)))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (tint) return tint.hex;
  let at = folder;
  while (at && !realms?.[at]) at = at.split('/').slice(0, -1).join('/');
  const realm = realms?.[at];
  return REALMS[realm]?.[dark ? 1 : 0] ?? null;
}

/**
 * The group of a tab showing drive path `doc`. `about` is the app a chat in
 * Chats/ works on (its conversation's target), and `home` the launcher's
 * path, which every chat started there names as its target.
 */
function groupOf(doc, { about = null, home = null, local = null, work = null, ...look } = {}) {
  if (local) return { key: '~app', name: 'Marble', color: null };
  if (!doc) return { key: '~out', name: 'Elsewhere', color: null };
  let path = ownName(doc);
  if (doc.startsWith('Chats/')) {
    if (!about || ownName(about) === ownName(home) || about.startsWith('Chats/')) return { key: 'Chats', name: 'Chats', color: null };
    path = ownName(about);
  }
  // Work kept in a folder of its own counts its levels from inside it, or
  // every project would be one group under that folder's name.
  const deep = work && path.startsWith(`${work}/`) ? work.split('/').length : 0;
  const folders = path.split('/').slice(0, -1).slice(0, deep + DEPTH);
  if (folders.length === deep) return deep ? { key: work, name: folders.at(-1), color: colorOf(work, look) } : { key: '', name: 'This drive', color: null };
  const key = folders.join('/');
  return { key, name: folders.at(-1), color: colorOf(key, look) };
}

/**
 * Tabs in their groups' order: each group where its first tab stands, and
 * the rest of the group after that one, otherwise in the order they had. A
 * tab that goes to a page of another group joins that group's run.
 */
function grouped(tabs, keyOf) {
  const rank = new Map();
  for (const t of tabs) {
    const k = keyOf(t);
    if (!rank.has(k)) rank.set(k, rank.size);
  }
  return tabs
    .map((t, i) => [t, i])
    .sort((a, b) => rank.get(keyOf(a[0])) - rank.get(keyOf(b[0])) || a[1] - b[1])
    .map(([t]) => t);
}

module.exports = { groupOf, colorOf, grouped, REALMS, DEPTH };
