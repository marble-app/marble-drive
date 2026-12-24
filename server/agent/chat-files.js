// Every chat is a file (Notes and Sketches/Drive and Sharing/Marble around
// Home, stage 1).
//
// A conversation still lives in the agent store, which keeps what runs it:
// its state, its provider session, its events and the provider's own raw
// stream. What a person reads of it is also kept as a document of its own in
// `Chats/`, so chat history is a folder like any other: newest first, found by
// the drive's search, with History and Undo, and readable where no agent runs
// (a share link, a kept copy on a Mac).
//
//   Chats/<title>.mrbl
//     <meta name="marble-conversation" content="<id>">
//     <main class="marble-chat" data-conversation="<id>" data-about="<path>">
//       <h1>title</h1>
//       <article class="turn" data-turn="<turnId>">
//         <div class="ask">what was asked</div>
//         <div class="reply">what came back, as written</div>
//       </article>
//     </main>
//
// The file is made at a chat's first message, so a chat opened and closed
// unused leaves nothing behind. Each turn is filed once, when it ends, as one
// insert from the conversation's own client (`agent:<id>`): History lists it
// as that agent's edit, and a restore takes it back. A reply is not written as
// it streams; the open chat shows it live, and thousands of word-sized edits
// would bury the op log.
//
// The conversation keeps where the file is (`file` on its meta) and the title
// the file was last named for (`fileTitle`). A new title renames the file,
// archiving moves it to Chats/Archived and back, and a file the person moves
// or renames in the Drive takes the conversation with it (followMove).
//
// Scheduled runs are not chats anyone asked, so they stay in the store only
// (decision 4): a conversation marked `run`, or titled the way the host's own
// runs are titled.

import crypto from 'node:crypto';

import { splitPath } from '../paths.js';
import { fallbackTitle } from './namer.js';

export const CHATS = 'Chats';
export const ARCHIVED = `${CHATS}/Archived`;

// What the drive's path grammar takes in one segment (server/paths.js), less
// room than its 64 so a " 2" still fits after a name that is taken.
const MAX_NAME = 60;
const RUN_TITLES = [/^Kept alive · /, /^Today’s day$/];
const ENDS = new Set(['turn.completed', 'turn.failed', 'turn.cancelled']);
const ENDED = new Set(['completed', 'failed', 'cancelled', 'interrupted']);

/** A run the host started on its own, which gets no file. */
export const isRun = (meta) => Boolean(meta?.run) || RUN_TITLES.some((re) => re.test(String(meta?.title ?? '')));

/** A chat's title as a document name: letters, digits, spaces and the few
 *  marks a segment allows, no longer than a tab can show. */
export function chatName(title) {
  const plain = String(title ?? '')
    .normalize('NFKC')
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9._' -]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    // A segment starts with a letter or digit, and never ends in a dot or a
    // space (Windows can't hold either).
    .replace(/^[^a-z0-9]+/i, '');
  let name = plain.slice(0, MAX_NAME);
  if (plain.length > MAX_NAME) name = name.replace(/\s+\S*$/, '') || name;
  name = name.replace(/[. ]+$/, '');
  return name || 'Chat';
}

const escapeText = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (text) => escapeText(text).replace(/"/g, '&quot;');

/** An id the engine has not seen: eight letters and digits, starting with a
 *  letter, the shape of the ids Marble mints. */
const mint = () => {
  const bytes = crypto.randomBytes(8);
  let out = 'abcdefghijklmnopqrstuvwxyz'[bytes[0] % 26];
  for (let i = 1; i < 8; i += 1) out += 'abcdefghijklmnopqrstuvwxyz0123456789'[bytes[i] % 36];
  return out;
};

/** One turn as the file keeps it. `says` are the agent's words in order; the
 *  last is its answer, and the ones before it are what it said on the way. */
export function turnHtml({ turnId, at = null, prompt = '', says = [], status = 'completed', error = null }) {
  const when = at ? new Date(at).toISOString() : '';
  const lines = says.map((text, i) => {
    const last = i === says.length - 1;
    return `    <div class="reply${last ? '' : ' marble-chat-along'}" data-marble-id="${mint()}">${escapeText(text)}</div>`;
  });
  if (error && status !== 'completed') {
    lines.push(`    <p class="marble-chat-error" data-marble-id="${mint()}">${escapeText(error)}</p>`);
  }
  return [
    `<article class="turn" data-marble-id="${mint()}" data-turn="${escapeAttr(turnId)}" data-status="${escapeAttr(status)}"${when ? ` data-at="${when}"` : ''}>`,
    `    <div class="ask" data-marble-id="${mint()}">${escapeText(prompt)}</div>`,
    ...lines,
    '  </article>',
  ].join('\n');
}

/** A chat file, whole: its head, its title, and every turn so far. */
export function chatSource({ id, title, about = null, surface = null, turns = [] }) {
  const name = String(title ?? '').trim() || 'Chat';
  return `<!doctype html>
<html lang="en" data-marble="1">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="marble-conversation" content="${escapeAttr(id)}">
<meta name="marble-agent" content="custom">
<title>${escapeText(name)}</title>
</head>
<body data-marble-id="${mint()}">
<main class="marble-chat" data-marble-id="${mint()}" data-conversation="${escapeAttr(id)}"${about ? ` data-about="${escapeAttr(about)}"` : ''}${surface ? ` data-surface="${escapeAttr(surface)}"` : ''}>
  <h1 data-marble-id="${mint()}">${escapeText(name)}</h1>
${turns.map((turn) => `  ${turnHtml(turn)}`).join('\n')}
</main>
</body>
</html>
`;
}

const nOf = (turnId) => Number(String(turnId).slice(String(turnId).lastIndexOf('-t') + 2)) || 0;

/** What each ended turn of a conversation was, from its events and records:
 *  the prompt, the agent's words, and how it ended. */
export function turnsOf(events, records = []) {
  const byTurn = new Map();
  const of = (id) => {
    if (!byTurn.has(id)) byTurn.set(id, { turnId: id, prompt: '', says: [], status: null, error: null, at: null });
    return byTurn.get(id);
  };
  for (const event of events) {
    if (!event?.turn) continue;
    const turn = of(event.turn);
    if (event.type === 'user') {
      turn.prompt = String(event.text ?? '');
      turn.at = event.t ?? null;
    } else if (event.type === 'text' && event.text) {
      turn.says.push(String(event.text));
    } else if (ENDS.has(event.type) || event.type === 'turn.interrupted') {
      turn.status = event.type.slice('turn.'.length);
      turn.error = event.error ?? null;
    }
  }
  for (const record of records) {
    const turn = byTurn.get(record.id);
    if (turn && !turn.status && ENDED.has(record.status)) {
      turn.status = record.status;
      turn.error = record.error ?? null;
    }
  }
  return [...byTurn.values()].filter((turn) => turn.status).sort((a, b) => nOf(a.turnId) - nOf(b.turnId));
}

/** The id on the first `tag` in `source`, or null. */
const idOf = (source, tag) => new RegExp(`<${tag}\\b[^>]*\\bdata-marble-id="([^"]+)"`, 'i').exec(source)?.[1] ?? null;

export function createChatFiles({ agentStore, driveStore, createDocument, writeOps, moveDocument = null, freePath, publish = null, log = console }) {
  // One chain per conversation: its file is made before its first turn is
  // filed, and a rename never races a filing.
  const chains = new Map();
  const serial = (id, task) => {
    const next = (chains.get(id) ?? Promise.resolve()).then(task, task);
    const settled = next.catch((err) => log.error(`[chats] ${id}: ${err.message}`));
    chains.set(id, settled);
    settled.then(() => { if (chains.get(id) === settled) chains.delete(id); });
    return next;
  };
  // Moves this module makes itself, so followMove can tell them from the
  // person's own and leave the title alone.
  const ours = new Set();
  // Choosing a free name and taking it are one step, for every chat at once:
  // two chats begun with the same words in the same moment would otherwise
  // both be told the same name is free, and the second would write over the
  // first.
  const NAMES = '\0names';
  const claim = (wanted, take) => serial(NAMES, async () => {
    const at = await freePath(wanted);
    await take(at);
    return at;
  });

  const said = async (id) => {
    if (!publish) return;
    try {
      publish(id, { type: 'meta' }, await agentStore.summary(id));
    } catch (err) {
      log.error(`[chats] ${id}: ${err.message}`);
    }
  };

  /** The file a conversation is kept in, made now if it has none. Null for a
   *  run, a conversation not yet asked anything, or one whose file was put
   *  in the Trash (that is the person's word on it). */
  async function ensure(id) {
    const meta = await agentStore.conversation(id);
    if (!meta || isRun(meta)) return null;
    if (meta.file) return (await driveStore.has(meta.file)) ? meta.file : null;
    const [events, records] = await Promise.all([agentStore.events(id), agentStore.turns(id)]);
    const asked = events.find((event) => event.type === 'user');
    if (!asked) return null;
    // Handed on from another agent (a spent usage window, a switch of
    // login): one chat to the person, so it goes on in the same file.
    if (meta.handoffFrom) {
      const from = await agentStore.conversation(meta.handoffFrom);
      if (from?.file && (await driveStore.has(from.file))) {
        await agentStore.updateConversation(id, { file: from.file, fileTitle: from.fileTitle ?? null }, { touch: false });
        await said(id);
        return from.file;
      }
    }
    // A prompt that was only an attachment names nothing: its markup is not a title.
    const title = meta.title || fallbackTitle(asked.text) || 'Chat';
    const surface = records.some((record) => record.context?.surface === 'chat') ? 'chat' : null;
    const about = meta.target ?? asked.context?.target ?? null;
    const source = chatSource({ id, title, about, surface, turns: turnsOf(events, records) });
    const at = await claim(`${meta.archived ? ARCHIVED : CHATS}/${chatName(title)}`, (free) => createDocument(free, source, { label: `agent:${id}` }));
    await agentStore.updateConversation(id, { file: at, fileTitle: meta.titleAuto ? null : meta.title ?? null }, { touch: false });
    await said(id);
    return at;
  }

  /** File one ended turn into its conversation's file, once. */
  async function file(id, turnId) {
    const at = await ensure(id);
    if (!at) return;
    const source = await driveStore.read(at);
    if (source === null || source.includes(`data-turn="${turnId}"`)) return;
    const [events, records] = await Promise.all([agentStore.events(id), agentStore.turns(id)]);
    const turn = turnsOf(events, records).find((row) => row.turnId === turnId);
    if (!turn) return;
    const parentId = idOf(source, 'main');
    if (!parentId) {
      log.error(`[chats] ${at} has no <main> to file ${turnId} into`);
      return;
    }
    await writeOps(at, [{ type: 'insert', parentId, beforeId: null, html: turnHtml(turn) }], { client: `agent:${id}` });
  }

  async function move(from, to) {
    ours.add(from);
    try {
      await moveDocument(from, to);
    } finally {
      ours.delete(from);
    }
  }

  /** Name the file for the conversation's title, now the namer or the person
   *  has given it one, keeping it in whatever folder it is in. */
  async function retitle(id) {
    const meta = await agentStore.conversation(id);
    if (!meta?.file || !meta.title || meta.titleAuto || meta.title === meta.fileTitle) return;
    if (!(await driveStore.has(meta.file))) return;
    const { parent, name } = splitPath(meta.file);
    const wanted = chatName(meta.title);
    let to = meta.file;
    if (wanted !== name && moveDocument) {
      to = await claim([parent, wanted].filter(Boolean).join('/'), (free) => move(meta.file, free));
    }
    const source = await driveStore.read(to);
    const heading = source ? /<h1\b[^>]*\bdata-marble-id="([^"]+)"[^>]*>([\s\S]*?)<\/h1>/i.exec(source) : null;
    if (heading && heading[2] !== escapeText(meta.title)) {
      await writeOps(to, [{ type: 'setText', id: heading[1], text: meta.title }], { client: `agent:${id}` });
    }
    await agentStore.updateConversation(id, { file: to, fileTitle: meta.title }, { touch: false });
    await said(id);
  }

  /** Archived chats live in Chats/Archived; brought back, in Chats. A file
   *  the person keeps somewhere else is theirs to place. */
  async function shelve(id) {
    const meta = await agentStore.conversation(id);
    if (!meta?.file || !moveDocument || !(await driveStore.has(meta.file))) return;
    const { parent, name } = splitPath(meta.file);
    const want = meta.archived ? ARCHIVED : CHATS;
    if (parent === want || (parent !== CHATS && parent !== ARCHIVED)) return;
    const to = await claim(`${want}/${name}`, (free) => move(meta.file, free));
    await agentStore.updateConversation(id, { file: to }, { touch: false });
    await said(id);
  }

  // What was last heard of each conversation, so the summary every event
  // publishes costs nothing unless something here changed.
  const heard = new Map();

  /** Every summary the agents publish (hub.watch). */
  function hear(summary, event) {
    const id = summary?.id;
    if (!id || summary.removed) return;
    if (event?.type === 'user') serial(id, () => ensure(id));
    if (ENDS.has(event?.type) && event.turn) serial(id, () => file(id, event.turn));
    const was = heard.get(id);
    const now = { title: summary.title ?? null, titleAuto: Boolean(summary.titleAuto), archived: Boolean(summary.archived) };
    heard.set(id, now);
    if (!summary.file) return;
    if (!now.titleAuto && now.title && now.title !== summary.fileTitle) serial(id, () => retitle(id));
    if (was && was.archived !== now.archived) serial(id, () => shelve(id));
  }

  /** A document moved (server/app.js): a chat whose file it was follows it.
   *  A rename the person made names the chat too. */
  async function followMove(at, conversations) {
    for (const summary of conversations) {
      if (!summary.file) continue;
      const next = at(summary.file);
      if (!next) continue;
      const patch = { file: next };
      if (!ours.has(summary.file)) {
        const before = splitPath(summary.file).name;
        const after = splitPath(next).name;
        if (before !== after) Object.assign(patch, { title: after, titleAuto: false, fileTitle: after });
      }
      await agentStore.updateConversation(summary.id, patch, { touch: false });
      await said(summary.id);
    }
  }

  return {
    hear,
    ensure: (id) => serial(id, () => ensure(id)),
    file: (id, turnId) => serial(id, () => file(id, turnId)),
    followMove,
    /** Settles once everything heard so far has been written (tests). */
    idle: async () => {
      while (chains.size) await Promise.all([...chains.values()]);
    },
  };
}
