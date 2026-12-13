#!/usr/bin/env node
// The chats a drive already has, as files in Chats/ (Marble around Home,
// stage 2), the way server/agent/chat-files.js makes a new chat's.
//
//   node tools/chats-to-files.mjs --drive <root> --dry-run [--out <dir>]
//
// The dry run reads the drive's agent store and writes nothing in the drive:
// every file it would make goes under --out (default ~/.cache/chats-to-files),
// with report.json and report.md beside them. It lists the names chosen, the
// titles another chat already has, the chats with no title, the titles a name
// can't hold as written, the largest files, and the folders from the Agents
// page that would become folders in Chats.
//
// The real run is stage 2's, after stage 1's week: it goes through the host,
// so the watcher, the listing and History see ordinary new documents.

import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { ARCHIVED, CHATS, chatName, chatSource, isRun, turnsOf } from '../server/agent/chat-files.js';
import { fallbackTitle } from '../server/agent/namer.js';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, fallback = null) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};

const drive = value('--drive');
if (!drive) {
  console.error('usage: node tools/chats-to-files.mjs --drive <root> --dry-run [--out <dir>]');
  process.exit(2);
}
if (!flag('--dry-run')) {
  console.error('Only --dry-run for now: the real run is stage 2 of Marble around Home, after stage 1 has run for a week.');
  process.exit(2);
}
const out = path.resolve(value('--out', path.join(os.homedir(), '.cache', 'chats-to-files')));
const store = path.join(drive, '.marble', 'agents');
if (path.resolve(out).startsWith(path.resolve(drive) + path.sep)) {
  console.error('--out has to be outside the drive');
  process.exit(2);
}

const readJson = async (file) => JSON.parse(await fsp.readFile(file, 'utf8'));
const readEvents = async (file) => {
  const text = await fsp.readFile(file, 'utf8').catch(() => '');
  const list = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try { list.push(JSON.parse(line)); } catch { /* a torn line: skipped, as the store does */ }
  }
  return list;
};
const readTurns = async (dir) => {
  const names = await fsp.readdir(path.join(dir, 'turns')).catch(() => []);
  const list = [];
  for (const name of names.filter((n) => /-t\d+\.json$/.test(n))) {
    try { list.push(await readJson(path.join(dir, 'turns', name))); } catch { /* unreadable: left out */ }
  }
  return list;
};

const folders = await readJson(path.join(store, 'folders.json')).catch(() => ({ folders: [] }));
const folderName = new Map((folders.folders ?? []).map((f) => [f.id, chatName(f.name)]));

const ids = (await fsp.readdir(store, { withFileTypes: true }))
  .filter((e) => e.isDirectory() && /^[0-9a-f]{12}$/.test(e.name))
  .map((e) => e.name);

const rows = [];
let runs = 0;
let already = 0;
for (const id of ids) {
  const dir = path.join(store, id);
  const meta = await readJson(path.join(dir, 'meta.json')).catch(() => null);
  if (!meta) continue;
  if (isRun(meta)) { runs += 1; continue; }
  if (meta.file) { already += 1; continue; }
  const events = await readEvents(path.join(dir, 'events.jsonl'));
  const asked = events.find((e) => e.type === 'user');
  if (!asked) continue;
  const records = await readTurns(dir);
  const title = meta.title || fallbackTitle(asked.text) || 'Chat';
  const name = chatName(title);
  const folder = meta.folderId && folderName.has(meta.folderId) ? `${CHATS}/${folderName.get(meta.folderId)}` : meta.archived ? ARCHIVED : CHATS;
  const surface = records.some((r) => r.context?.surface === 'chat') ? 'chat' : null;
  const source = chatSource({ id, title, about: meta.target ?? asked.context?.target ?? null, surface, turns: turnsOf(events, records) });
  rows.push({ id, title: meta.title ?? null, untitled: !meta.title, name, folder, wanted: `${folder}/${name}`, bytes: Buffer.byteLength(source), turns: records.length, updatedAt: meta.updatedAt ?? meta.createdAt ?? 0, source, odd: name !== String(title).trim() });
}

// Oldest first, as the real run goes, so the older chat keeps the plain name.
rows.sort((a, b) => a.updatedAt - b.updatedAt);
const taken = new Set();
for (const row of rows) {
  let at = row.wanted;
  for (let n = 1; taken.has(at.toLowerCase()); n += 1) at = `${row.wanted} ${n}`;
  taken.add(at.toLowerCase());
  row.at = at;
  row.renamed = at !== row.wanted;
}

await fsp.rm(out, { recursive: true, force: true });
for (const row of rows) {
  const file = path.join(out, `${row.at}.mrbl`);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, row.source);
  const when = new Date(row.updatedAt || Date.now());
  await fsp.utimes(file, when, when);
}

const sum = (list) => list.reduce((n, r) => n + r.bytes, 0);
const largest = [...rows].sort((a, b) => b.bytes - a.bytes).slice(0, 10);
const byFolder = {};
for (const row of rows) byFolder[row.folder] = (byFolder[row.folder] ?? 0) + 1;
const report = {
  drive,
  at: new Date().toISOString(),
  conversations: ids.length,
  files: rows.length,
  runsLeftOut: runs,
  alreadyFiled: already,
  bytes: sum(rows),
  byFolder,
  sameTitle: rows.filter((r) => r.renamed).map((r) => ({ id: r.id, title: r.title, at: r.at })),
  untitled: rows.filter((r) => r.untitled).map((r) => ({ id: r.id, at: r.at })),
  oddTitles: rows.filter((r) => r.odd && !r.untitled).map((r) => ({ id: r.id, title: r.title, at: r.at })),
  largest: largest.map((r) => ({ id: r.id, at: r.at, bytes: r.bytes, turns: r.turns })),
};
await fsp.writeFile(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const md = [
  `# Chats as files, dry run`,
  '',
  `${report.files} files from ${report.conversations} conversations, ${mb(report.bytes)} in all. ${runs} scheduled runs left out${already ? `, ${already} already filed` : ''}.`,
  '',
  '## By folder',
  ...Object.entries(byFolder).sort((a, b) => b[1] - a[1]).map(([f, n]) => `- ${f}: ${n}`),
  '',
  `## ${report.sameTitle.length} titles another chat already has`,
  ...report.sameTitle.slice(0, 40).map((r) => `- ${r.title ?? '(none)'} → ${r.at}`),
  '',
  `## ${report.untitled.length} chats with no title, named from their first words`,
  ...report.untitled.slice(0, 40).map((r) => `- ${r.at}`),
  '',
  `## ${report.oddTitles.length} titles a name can't hold as written`,
  ...report.oddTitles.slice(0, 40).map((r) => `- ${r.title} → ${r.at}`),
  '',
  '## The largest files',
  ...report.largest.map((r) => `- ${r.at}: ${(r.bytes / 1024).toFixed(0)} KB, ${r.turns} turns`),
  '',
].join('\n');
await fsp.writeFile(path.join(out, 'report.md'), md);
console.log(md.split('\n').slice(0, 3).join('\n'));
console.log(`\nWritten to ${out}`);
