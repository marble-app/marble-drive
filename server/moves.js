// Where a document went. A document's name is its address, so a move changes
// the address of everything that pointed at it: a link somebody kept, a tab
// left open, a pin. This remembers the old addresses so they still land.
//
// `.marble/moves.json` holds `{ from, to, kind }` in the order they happened.
// A folder's move covers everything under it. Resolving follows the moves to
// their end, so a document moved twice is found from its first address, and a
// name taken again by a new document is that document's again: the host only
// asks here when nothing lives at the address.

import fsp from 'node:fs/promises';
import path from 'node:path';

export function createMoves({ dir }) {
  const file = path.join(dir, 'moves.json');
  let list = null;

  async function load() {
    if (list) return list;
    try {
      const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
      list = Array.isArray(raw) ? raw.filter((m) => m && typeof m.from === 'string' && typeof m.to === 'string') : [];
    } catch {
      list = [];
    }
    return list;
  }

  async function save() {
    await fsp.mkdir(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, `${JSON.stringify(list, null, 2)}\n`);
    await fsp.rename(tmp, file);
  }

  /** Where one move takes this address, or null when it is not about it. */
  const step = ({ from, to, kind }, at) => {
    if (at === from) return to;
    if (kind === 'folder' && at.startsWith(`${from}/`)) return to + at.slice(from.length);
    return null;
  };

  /** Every place an address may lead to now, likeliest first. An address does
   *  not say when it was written down, and that matters: a page moved out of a
   *  folder that was itself moved later went its own way, not the folder's. So
   *  it is taken as written just before each move that was about it, the latest
   *  first, and the moves after that one are followed in the order they
   *  happened. */
  const trails = (moves, at) => {
    const ends = [];
    for (let i = moves.length - 1; i >= 0; i -= 1) {
      let here = step(moves[i], at);
      if (!here) continue;
      for (let j = i + 1; j < moves.length; j += 1) here = step(moves[j], here) ?? here;
      if (here !== at && !ends.includes(here)) ends.push(here);
    }
    return ends;
  };

  return {
    async note(from, to, kind = 'doc') {
      if (!from || !to || from === to) return;
      const moves = await load();
      // Moving back to an old address makes that address live again, so no
      // entry may send it on; and one move per old address is enough.
      list = moves.filter((m) => m.from !== to && m.from !== from);
      list.push({ from, to, kind, at: new Date().toISOString() });
      await save();
    },

    /** Where an address that holds nothing now points, or null. `there(path)`
     *  says whether something is at a place, and the first of the places that
     *  has something is the answer; without it, the likeliest place is. */
    async resolve(at, there = null) {
      const ends = trails(await load(), at);
      if (!there) return ends[0] ?? null;
      for (const end of ends) if (await there(end)) return end;
      return null;
    },
  };
}
