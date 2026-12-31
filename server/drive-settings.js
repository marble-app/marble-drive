// A drive's own settings: `<drive>/.marble/drive.json`.
//
// Choices that belong to one drive rather than to the machine it runs on (that
// is the environment) or to one document in it (that is the document): which
// folders wear a realm's colour, which document `/today` opens, which pages
// are the drive's apps, and which folder holds the person's own work. They
// travel with the drive and are backed up with it, and a fresh drive has none,
// which is how a new install starts with its own space instead of the owner's.
//
//   realms     { "Research": "research" }: a folder and the colour it wears
//   latest     "Days/today": what `/today` opens
//   root       "Marble": the name of the whole drive, once it holds more than
//              the person's work. Naming it is what turns on the home screen.
//   workspace  "Drive": the folder the person's work is in, null when the work
//              is at the top of the drive
//   apps       [{ path, name, glyph }]: the pages the Apps button opens, in
//              order. `glyph` names a drawing in runtime/apps.js for a page
//              with no mark of its own
//
// Optional, and never able to break the host by being wrong: a missing file, a
// file that is not JSON, or an entry of the wrong shape is simply not a setting.
// Everything here that names a path follows it when it moves (`followSettings`).

import fsp from 'node:fs/promises';
import path from 'node:path';

const FILE = 'drive.json';
const isRecord = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const word = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

async function readRaw(marbleDir) {
  try {
    const raw = JSON.parse(await fsp.readFile(path.join(marbleDir, FILE), 'utf8'));
    return isRecord(raw) ? raw : {};
  } catch {
    return {};
  }
}

function appsOf(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const apps = [];
  for (const entry of list) {
    const at = word(typeof entry === 'string' ? entry : entry?.path);
    if (!at || seen.has(at)) continue;
    seen.add(at);
    apps.push({ path: at, name: word(entry?.name) ?? at.split('/').pop(), ...(word(entry?.glyph) ? { glyph: word(entry.glyph) } : {}) });
  }
  return apps;
}

export async function readDriveSettings(marbleDir) {
  const settings = await readRaw(marbleDir);
  const realms = {};
  if (isRecord(settings.realms)) {
    for (const [folder, realm] of Object.entries(settings.realms)) {
      if (folder && typeof realm === 'string' && realm) realms[folder] = realm;
    }
  }
  const latest = typeof settings.latest === 'string' && settings.latest ? settings.latest : null;
  return { realms, latest, root: word(settings.root), workspace: word(settings.workspace), apps: appsOf(settings.apps) };
}

// One write at a time: two moves in a row each read the file, change it and
// write it, and the second must see what the first wrote.
let writing = Promise.resolve();

/** Change the file. `change` is given what it holds and returns what it should
 *  hold, or null to leave it. Keys this host does not know are kept, and a
 *  file that is there but cannot be read as settings is never written over. */
export function updateDriveSettings(marbleDir, change) {
  const run = writing.then(async () => {
    const file = path.join(marbleDir, FILE);
    const was = await fsp.readFile(file, 'utf8').catch((err) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    });
    const raw = was === null ? {} : JSON.parse(was);
    if (!isRecord(raw)) throw new Error(`${FILE} does not hold settings`);
    const next = change(structuredClone(raw));
    if (!next) return raw;
    const text = `${JSON.stringify(next, null, 2)}\n`;
    if (text === was) return next;
    await fsp.mkdir(marbleDir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, text);
    await fsp.rename(tmp, file);
    return next;
  });
  writing = run.catch(() => {});
  return run;
}

/** The settings after a move. `at(path)` is where a path went, or null when it
 *  did not move. Returns null when nothing here named what moved. */
export function followSettings(raw, at) {
  let changed = false;
  const to = (p) => {
    const next = typeof p === 'string' ? at(p) : null;
    if (next) changed = true;
    return next ?? p;
  };
  const next = { ...raw };
  if (isRecord(raw.realms)) next.realms = Object.fromEntries(Object.entries(raw.realms).map(([folder, realm]) => [to(folder), realm]));
  if (raw.latest) next.latest = to(raw.latest);
  if (raw.workspace) next.workspace = to(raw.workspace);
  if (Array.isArray(raw.apps)) next.apps = raw.apps.map((entry) => (isRecord(entry) ? { ...entry, path: to(entry.path) } : to(entry)));
  return changed ? next : null;
}
