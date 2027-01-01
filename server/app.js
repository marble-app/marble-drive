// The Drive host.
//
// It serves a .mrbl document as the page, applies ops to it, and tells every
// other browser on that document that it moved. That loop is Marble's, and this
// is it with a network in the middle and folders underneath — which is the
// whole of G0 and most of G1.
//
// What it does *not* do is ship an interface. The Drive you see is
// `drive.mrbl`, an ordinary document in the drive, which asks the carrier what
// exists and writes what it thinks of the answer into its own markup. If this
// file had an HTML index in it the claim would already be broken.
//
// Nothing below reaches the filesystem. Every read and every write goes through
// the store, which is the seam the next four generations hang off.

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

import { agentsAllowed, createAgents } from './agent/index.js';
import { backupNow, scheduleBackups } from './backup.js';
import { applyOps as applyToSource, authorOf, bytesOf, chooseProvider, diffSources, enginePath, examine, idsOfOps, missedIn, openDocument, ownIn, shaOf } from './engine.js';
import { rebase, settleFixes } from './rebase.js';
import { ownStrings } from './own-strings.js';
import { aboutOf, byOf, createVersions } from './versions.js';
import { createElementPast } from './element-past.js';
import { dataUri as iconUri, markFor, refreshed, svg as iconSvg } from './favicon.js';
import { blobsIn, extract, flatten, PLACEHOLDER } from './flatten.js';
import { fingerprint as dpmlFingerprint, inlineKit as withDpmlCopy, kitPath as dpmlKitPath, withKit as withDpmlKit } from './dpml.js';
import { attachment, exportEntries, exportName } from './export.js';
import { zipStream } from './zip-write.js';
import { createTouched } from './touched.js';
import { createDoor } from './door.js';
import { createGate, isLocal, overHttps, returnPath } from './gate.js';
import { appPage, gatePage, passkeysPage } from './gate-pages.js';
import { addressOf, createPasskeys, relatedOrigins } from './passkeys.js';
import { escapeHtml, html, json, readBody, readJson, send, sendKept, text } from './http.js';
import { createIntents } from './intent-routes.js';
import { createOpLog } from './oplog.js';
import { followManifest, readManifest } from './app-updates.js';
import { createMoves } from './moves.js';
import { insideShared, sharedFolders } from './share-files.js';
import { shareRefusal } from './share-policy.js';
import { RANK, createShares } from './shares.js';
import { askForPart } from './part-ask.js';
import { createPartShares } from './part-shares.js';
import { createDocPictures } from './doc-picture.js';
import { createPartPicture } from './part-picture.js';
import { createSlackHost, slackManifest } from './hosts/slack.js';
import { createPendingWrites } from './pending-writes.js';
import { PathError, documentOf, isInside, isOwn, joinPath, parseKey, parsePath, safePath, safeSegment, splitPath, withoutDocExt } from './paths.js';
import { build as buildStarter, composeScript, list as listStarters, preview as starterPreview } from './gallery.js';
import { RESET_FRAME, batchFrame, createChannels, forVisitor, lookFrame, togetherFrame } from './sse.js';
import { OWNER, createTogether, saidIn, unseenIn, whoIs } from './together.js';
import { createStore } from './store/index.js';
import { followSettings, readDriveSettings, updateDriveSettings } from './drive-settings.js';
import { startHereFor } from './start-here.js';
import { createAwakeClock, createProgress } from './awake.js';
import { createHold } from './hold.js';
import { createKeepAwake } from './keep-awake.js';
import { createLedger } from './ledger.js';
import { createMachineNow } from './machine-now.js';
import { createMemoryGuard } from './memory-guard.js';
import { createActivity, createDeepHealth } from './health-deep.js';
import { signOutClis } from './health-logout.js';
import { createStudyHealth } from './health-study.js';
import { createStreams } from './streams.js';
import { createSocketHub } from './socket.js';
import { consoleAllowed, createConsole } from './console/index.js';
import { createGit, gitAllowed } from './git.js';
import { fromOwnPage, sameOrigin } from './sessions.js';
import { isText } from '../runtime/file-kinds.js';
import { FRAME_CSP } from '../runtime/chat-visual.js';
import { createConverter } from './convert.js';
import { EDIT_MAX, SITE_SANDBOX, SITE_TYPES, createSiteLinks, fileVersion, viewOf, viewerHeaders, viewerHref, viewerPage, wantsViewer, WORKER_POLICY } from './file-view.js';
import { createStems } from './stems/index.js';
import { cleanFileName, createUploads } from './uploads.js';
import { createStorage } from './storage.js';
import { POWERPOINT, pptxToDeck } from './pptx.js';
import { DRAWN_MAX_BYTES, createThumbs } from './thumbs.js';
import { createTypesafeHandler } from './typesafe/routes.js';
import { createGenuiHandler } from './genui/routes.js';
import { watchDrive } from './watch.js';
import { createDaily, DAY_TITLE } from './daily.js';
import { createAlive } from './alive.js';
import { createApns } from './apns.js';
import { createLiveActivities, createLiveTaps } from './live-activities.js';
import { createGlanceKeeper } from './glance-keeper.js';
import { readWatchFiles, wantsMeters, watchEntries } from './glance-watch.js';
import { createGameWatch } from './game-watch.js';
import { readDay } from './day.js';
import { createNotices } from './notices.js';
import { createNoticeTaps } from './notice-taps.js';
import { createGrants } from './connector/grants.js';
import { createMcp } from './connector/mcp.js';
import { createConnectorRoutes, PUBLIC as CONNECTOR_PUBLIC } from './connector/routes.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
// What a request may be and change nothing; anything else is a change.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// What a file in the drive is allowed to be *rendered* as. An allowlist rather
// than a table of every extension, because a drive holds whatever somebody put
// in it and the default has to be the safe one: everything missing from here is
// served as bytes to download. Text is `text/plain` even when it is code, so a
// `.js` in a folder is something you read rather than something that runs.
const INLINE_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  json: 'text/plain; charset=utf-8',
  jsonl: 'text/plain; charset=utf-8',
  csv: 'text/plain; charset=utf-8',
  tsv: 'text/plain; charset=utf-8',
  bib: 'text/plain; charset=utf-8',
  tex: 'text/plain; charset=utf-8',
  yml: 'text/plain; charset=utf-8',
  yaml: 'text/plain; charset=utf-8',
  toml: 'text/plain; charset=utf-8',
  ini: 'text/plain; charset=utf-8',
  js: 'text/plain; charset=utf-8',
  mjs: 'text/plain; charset=utf-8',
  cjs: 'text/plain; charset=utf-8',
  ts: 'text/plain; charset=utf-8',
  py: 'text/plain; charset=utf-8',
  sh: 'text/plain; charset=utf-8',
  css: 'text/plain; charset=utf-8',
  log: 'text/plain; charset=utf-8',
  bak: 'text/plain; charset=utf-8',
};

/** What a part may weigh on its way in: its pictures travel inside it. */
const PART_MAX = 6 * 1024 * 1024;

const RUNTIME = {
  // Marble's carrier, served from the package. Not copied into this repo: two
  // copies of the contract is how two hosts stop rendering a file the same way.
  'marble.js': () => enginePath('runtime/marble.js'),
  // The vocabulary reader: what an element affords, and the op each gesture
  // would file. A reader, not an affordance — it wires nothing.
  'affords.js': () => enginePath('runtime/affords.js'),
  // The Drive's extension to it. Everything a Drive needs that a single
  // document does not — see docs/CARRIER-DRIVE.md.
  'drive.js': () => path.join(REPO, 'runtime', 'drive.js'),
  // Copy and paste a part of any app (runtime/parts.js), and what it loads:
  // Marble's parts tools, which wire nothing, and the records runtime, which
  // a paste writes into the file it lands in when the part needs it. Neither
  // bundle is injected; the file carries what it runs.
  'parts.js': () => path.join(REPO, 'runtime', 'parts.js'),
  // The Share panel for one part, loaded the first time it is asked for.
  'share-part.js': () => path.join(REPO, 'runtime', 'share-part.js'),
  // Picks things in that panel's preview (runtime/part-player.js puts it there).
  'part-edit.js': () => path.join(REPO, 'runtime', 'part-edit.js'),
  // Takes a part off its page: also sent into a chat answer's sealed frame.
  'part-take.js': () => path.join(REPO, 'runtime', 'part-take.js'),
  'marble-parts.js': () => enginePath('lib/records/marble-parts.js'),
  // Other people's work on a page with no parts runtime of its own, brought in
  // by runtime/people.js once somebody else is there.
  'people.js': () => path.join(REPO, 'runtime', 'people.js'),
  'marble-people.js': () => enginePath('lib/records/marble-people.js'),
  'marble-records.js': () => enginePath('lib/records/marble-records.js'),
  // Only its easing: what a chat card and a shared piece fit their room with.
  'marble-ease.js': () => enginePath('lib/records/marble-ease.js'),
  // What a page answer in the chat can do with no script of the agent's:
  // timers, live clocks, values sized to what they hold, margin notes level
  // with their line (runtime/page-kit.js, loaded by runtime/chat-visual.js).
  'page-kit.js': () => path.join(REPO, 'runtime', 'page-kit.js'),
  // Where each tab is looking is that tab's own: a view switched in one tab
  // is saved, and moves no other tab (runtime/looks.js).
  'looks.js': () => path.join(REPO, 'runtime', 'looks.js'),
  // Runs first on every page: lets a tab nobody is using close its streams,
  // so its sprite can sleep (server/streams.js).
  'tab-rest.js': () => path.join(REPO, 'runtime', 'tab-rest.js'),
  // Second on every page: the viewport, the keyboard and touch, so no app
  // has to solve the phone on its own (runtime/phone.js).
  'phone.js': () => path.join(REPO, 'runtime', 'phone.js'),
  'console.js': () => path.join(REPO, 'runtime', 'console.js'),
  'console.css': () => path.join(REPO, 'runtime', 'console.css'),
  'console-charts.js': () => path.join(REPO, 'runtime', 'console-charts.js'),
  'console-features.js': () => path.join(REPO, 'runtime', 'console-features.js'),
  // The Projects page (templates/projects.mrbl): the views drawn around the
  // projects its file holds.
  'projects.js': () => path.join(REPO, 'runtime', 'projects.js'),
  'projects.css': () => path.join(REPO, 'runtime', 'projects.css'),
  // Agents, when they are on: the client for /agent/* and the drawer that
  // uses it. Served to every document; injected only when agents run here.
  'agent.js': () => path.join(REPO, 'runtime', 'agent.js'),
  'agent-ui.js': () => path.join(REPO, 'runtime', 'agent-ui.js'),
  // Listening and playing for talking to a chat: the microphone on a press,
  // the reply's audio when a spoken turn ends (docs/AGENTS.md, "Voice").
  'voice.js': () => path.join(REPO, 'runtime', 'voice.js'),
  // How the chats are doing, in words and numbers: a chat's state with Quiet,
  // a step in plain words, lanes, collisions, pace. One module, so every view
  // that says it says it the same way (the host imports it too).
  'agent-status.js': () => path.join(REPO, 'runtime', 'agent-status.js'),
  'agent-folders.js': () => path.join(REPO, 'runtime', 'agent-folders.js'),
  'agent-phone.js': () => path.join(REPO, 'runtime', 'agent-phone.js'),
  // What a chat's progress card says, read by the card and by the host.
  'agent-words.js': () => path.join(REPO, 'runtime', 'agent-words.js'),
  // The page a JSON, Markdown or HTML file opens on (server/file-view.js),
  // and the two libraries it draws Markdown with: marked turns it into HTML,
  // DOMPurify takes out anything in that HTML that could run. Copies of their
  // own (runtime/vendor), pinned, so a drive with no way out still draws them.
  'file-view.js': () => path.join(REPO, 'runtime', 'file-view.js'),
  'file-view.css': () => path.join(REPO, 'runtime', 'file-view.css'),
  'marked.js': () => path.join(REPO, 'runtime', 'vendor', 'marked.umd.js'),
  'purify.js': () => path.join(REPO, 'runtime', 'vendor', 'purify.min.js'),
  // What a file is, and the viewers that draw each kind (runtime/viewers).
  // Imported by the page when a file needs one; the libraries they use are
  // under /runtime/lib (runtime/vendor/viewers).
  'file-kinds.js': () => path.join(REPO, 'runtime', 'file-kinds.js'),
  'file-drop.js': () => path.join(REPO, 'runtime', 'file-drop.js'),
  ...Object.fromEntries(
    ['index', 'kit', 'grid', 'media', 'documents', 'tables', 'archive', 'space', 'scans', 'personal', 'bytes', 'compiled-worker']
      .map((name) => [`viewers/${name}.js`, () => path.join(REPO, 'runtime', 'viewers', `${name}.js`)]),
  ),
  'viewers/viewers.css': () => path.join(REPO, 'runtime', 'viewers', 'viewers.css'),
  'choice-question.js': () => path.join(REPO, 'runtime', 'choice-question.js'),
  // The card a ```marble-visual block becomes in the transcript: a sandboxed
  // frame wearing the page's own palette. Imported by agent-ui.js on the first
  // visual, never injected — most conversations never hold one.
  'chat-visual.js': () => path.join(REPO, 'runtime', 'chat-visual.js'),
  'agent-usage-charts.js': () => path.join(REPO, 'runtime', 'agent-usage-charts.js'),
  'sight.js': () => path.join(REPO, 'runtime', 'sight.js'),
  'collab.js': () => path.join(REPO, 'runtime', 'collab.js'),
  // What a page opened by a share link wears instead of the shell.
  'share.js': () => path.join(REPO, 'runtime', 'share.js'),
  // Which text takes typing outside build mode (and on a share link).
  'writing.js': () => path.join(REPO, 'runtime', 'writing.js'),
  // The callout: a conversation drawn at the region of a document it is about.
  // The scope finder and the offer: which element a resting pointer means,
  // and what a fresh callout card offers before anything is sent.
  'agent-scope.js': () => path.join(REPO, 'runtime', 'agent-scope.js'),
  'agent-offer.js': () => path.join(REPO, 'runtime', 'agent-offer.js'),
  'agent-callout.js': () => path.join(REPO, 'runtime', 'agent-callout.js'),
  // Glints: a dot on each element an agent is on, for the chats nobody here
  // is following — the callout's quiet counterpart.
  'agent-glints.js': () => path.join(REPO, 'runtime', 'agent-glints.js'),
  // Notes: ⇧⏎ in a card keeps the ask as a pin, and Send all is one brief.
  'agent-notes.js': () => path.join(REPO, 'runtime', 'agent-notes.js'),
  // Offers after edits: one quiet chip when a hand edit leaves a next step.
  'agent-nudge.js': () => path.join(REPO, 'runtime', 'agent-nudge.js'),
  // The agent in the text: a caret, thinking and typing, for work on words.
  'agent-text.js': () => path.join(REPO, 'runtime', 'agent-text.js'),
  // The engine (v5): a change moves from what was to what is, in loose
  // batches. Nothing that writes to a page animates it; this does.
  'change-morph.js': () => path.join(REPO, 'runtime', 'change-morph.js'),
  // The marks (v5): each part a change touches is tinted as it lands, one tag
  // counts, and a rail stands for parts out of view. The zone box steps aside.
  'change-marks.js': () => path.join(REPO, 'runtime', 'change-marks.js'),
  // The line (v5): what ⌘J opens, one line flush under the thing, where
  // words go in and come back. The callout decides what it is about.
  'change-line.js': () => path.join(REPO, 'runtime', 'change-line.js'),
  // The change on request (v5): nothing stays after a change; rest on it to
  // see it drawn over what it made, then Keep, Undo or Change more.
  'change-review.js': () => path.join(REPO, 'runtime', 'change-review.js'),
  // Find, mark, commit (v5): Reshape a part by hand and every part like it
  // follows; a few words that are one rule become one. One undo either way.
  'change-rules.js': () => path.join(REPO, 'runtime', 'change-rules.js'),
  // The work, on the page: dots on what an agent changed, a rail, the island
  // while the chat is closed, and the walk through a turn's changes.
  'agent-work.js': () => path.join(REPO, 'runtime', 'agent-work.js'),
  // Automations: a [data-marble-run] button starts an agent with its brief.
  'agent-run.js': () => path.join(REPO, 'runtime', 'agent-run.js'),
  // Marks: Select and Sketch, the tray's two tools for briefing an agent
  // about a region. Geometry first; the layer reads it off globalThis.
  'agent-marks-geometry.js': () => path.join(REPO, 'runtime', 'agent-marks-geometry.js'),
  'agent-marks.js': () => path.join(REPO, 'runtime', 'agent-marks.js'),
  'build-mode.js': () => path.join(REPO, 'runtime', 'build-mode.js'),
  'build-margin.js': () => path.join(REPO, 'runtime', 'build-margin.js'),
  'build-history.js': () => path.join(REPO, 'runtime', 'build-history.js'),
  // Variations: the version pill and the compare surface for a <marble-alt>.
  'agent-variations.js': () => path.join(REPO, 'runtime', 'agent-variations.js'),
  // A chat kept as a file (server/agent/chat-files.js): set as a chat for
  // anyone, and opened on the live conversation for the owner.
  'chat-file.css': () => path.join(REPO, 'runtime', 'chat-file.css'),
  'chat-file.js': () => path.join(REPO, 'runtime', 'chat-file.js'),
  // The Apps button's panel, and the home screen above the Drive.
  'apps.js': () => path.join(REPO, 'runtime', 'apps.js'),
  // The shell: ⌘J's tree, bar and chat around whatever document is open.
  'shell.js': () => path.join(REPO, 'runtime', 'shell.js'),
};

// A runtime file's version is a hash of its bytes. A page asks for each one at
// `?v=<version>`, which the browser keeps until the file changes, so moving
// between documents downloads only the document. Remembered against the
// file's size and mtime, because the runtime is re-read on every request and a
// page names all of it.
const hashOf = (bytes) => crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 12);
const runtimeVersions = new Map();
const runtimeVersion = (file) => {
  try {
    const where = RUNTIME[file]();
    const stat = fs.statSync(where);
    const stamp = `${stat.size}:${stat.mtimeMs}`;
    const known = runtimeVersions.get(file);
    if (known?.stamp === stamp) return known.version;
    const version = hashOf(fs.readFileSync(where));
    runtimeVersions.set(file, { stamp, version });
    return version;
  } catch {
    return null;
  }
};

// The viewers' libraries: whole files of other people's code, some of them
// wasm, sent as they are. Asked about each time and answered 304, because
// they find each other by relative names that cannot carry a version.
const LIB = path.join(REPO, 'runtime', 'vendor', 'viewers');
const LIB_TYPES = { js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', wasm: 'application/wasm', json: 'application/json', svg: 'image/svg+xml', gif: 'image/gif', png: 'image/png', txt: 'text/plain; charset=utf-8' };
async function sendLib(req, res, name) {
  const segments = name.split('/');
  if (!segments.every((s) => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(s))) return text(res, 404, `no library "${name}"`);
  const at = path.join(LIB, ...segments);
  const info = await fsp.stat(at).catch(() => null);
  if (!info?.isFile()) return text(res, 404, `no library "${name}"`);
  const headers = {
    'Content-Type': LIB_TYPES[path.extname(at).slice(1)] ?? 'application/octet-stream',
    ETag: `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  };
  if (req.headers['if-none-match'] === headers.ETag) return send(res, 304, '', headers);
  return send(res, 200, await fsp.readFile(at), headers);
}

const runtimeUrl = (file) => {
  const version = runtimeVersion(file);
  return version ? `/runtime/${file}?v=${version}` : `/runtime/${file}`;
};

// What a page runs, as one name: every runtime file and DPML kit the host
// serves, hashed together. A page is stamped with it (tab-rest.js's tag) and
// told the live one at each POST /tab/alive, so a tab left open across a
// release reloads itself onto the new code once nobody is using it
// (runtime/tab-rest.js). Only page code counts: a release that changes the
// host alone leaves every open tab as it is. Kept a second: the files are
// statted, not read, unless one changed.
let pageReleaseKept = { at: 0, value: '' };
export function pageRelease() {
  const now = Date.now();
  if (now - pageReleaseKept.at < 1000 && pageReleaseKept.value) return pageReleaseKept.value;
  const parts = Object.keys(RUNTIME).sort().map((file) => `${file}:${runtimeVersion(file) ?? '-'}`);
  parts.push(dpmlFingerprint());
  pageReleaseKept = { at: now, value: hashOf(parts.join('\n')) };
  return pageReleaseKept.value;
}

/** The ids a document's html, head and body carry. */
const rootIds = (source) => {
  const ids = new Set();
  for (const m of String(source ?? '').matchAll(/<(?:html|head|body)\b[^>]*\sdata-marble-id="([^"]+)"/g)) ids.add(m[1]);
  return ids;
};

/** True when `ops` would take a document's html, head or body out of a page.
 *  Defence in depth: marble's diff matches those three by tag since b9c1045,
 *  so a regeneration with fresh ids diffs as their children; a host on an
 *  older marble still gets a reload here rather than an emptied tab. */
export const rootRemoved = (priorSource, ops) => {
  const roots = rootIds(priorSource);
  return roots.size > 0 && (ops ?? []).some((op) => op?.type === 'remove' && roots.has(op.id));
};

// A batch id is the page's to choose; this is only what it may look like.
const BATCH_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
// Saves waiting on one document before /ops answers 503 rather than queue more.
const OPS_QUEUE_MAX = 64;
// How long a request for a document's picture is held while it is drawn.
const DOC_PICTURE_WAIT = 600;
// The status a failed /ops answers with. A refusal carries its own (409, 422,
// 404, 413); anything else is the host's fault, and a page retries a 5xx with
// the same batch id. Out of descriptors, out of disk, a busy file: 503.
const TRANSIENT = new Set(['EMFILE', 'ENFILE', 'ENOSPC', 'EBUSY', 'EAGAIN', 'ETIMEDOUT', 'ENOMEM']);
function opsStatusOf(err) {
  if (err?.status) return err.status;
  if (err instanceof PathError) return 400;
  return TRANSIENT.has(err?.code) ? 503 : 500;
}

/** Where this server's own agents reach it, from what `server.address()`
 *  says: the address it is bound to, so a drive the PC hosts, which listens
 *  on a loopback address of its own (127.0.0.37) and may not use 127.0.0.1,
 *  is called back there; loopback for a server bound to every address. */
export function callbackOrigin(address) {
  const any = address.address === '0.0.0.0' || address.address === '::' || !address.address;
  const host = any ? (address.family === 'IPv6' ? '::1' : '127.0.0.1') : address.address;
  return `http://${host.includes(':') ? `[${host}]` : host}:${address.port}`;
}

export async function createDrive(config, { log = console, agentProviders = null, agents: withAgents = true, usage = null, usageHistory = null, typesafe: typesafeOpts = null, genui: genuiOpts = null, agentSandbox = null, drawSummary = null, deepHealth: deepHealthOpts = null, pageRelease: releaseOf = pageRelease } = {}) {
  const store = createStore({ root: config.root });
  const converter = createConverter({ dir: path.join(store.marbleDir, 'converted') });
  // An HTML file's own address, for the frame that shows it (server/file-view.js).
  const siteLinks = createSiteLinks({ root: store.root });
  await store.ready();

  const channels = createChannels();
  const oplog = createOpLog({ dir: store.marbleDir });
  // Every document's version, its ring of recent batches and its open engine
  // (server/versions.js).
  const versions = createVersions({ oplog, log });
  // What one element has been (server/element-past.js). An agent goes by its
  // chat's title.
  const elementPast = createElementPast({
    root: store.root,
    marbleDir: store.marbleDir,
    nameOf: async (client) => (await agents?.store.conversation(client.slice('agent:'.length)))?.title ?? null,
  });
  const moves = createMoves({ dir: store.marbleDir });
  const thumbs = createThumbs({ dir: path.join(store.marbleDir, 'thumbs'), ...(config.quicklook === false ? { platform: 'none' } : {}) });
  // Whether to leave a browser unstarted: `pressure` is the share of the last
  // ten seconds that something waited on memory, and a little of that is an
  // ordinary day.
  const shortOfMemory = () => {
    const now = memoryGuard?.reading();
    return Boolean(now) && (now.pressure > 20 || now.availableMB < 1536);
  };
  // And of a document (server/doc-picture.js), so a map of the drive need not
  // open every page it draws.
  const docPictures = config.docPictures
    ? createDocPictures({
        dir: path.join(store.marbleDir, 'thumbs', 'pages'),
        read: (doc) => store.read(doc),
        blob: (hash) => store.blobs.get(hash),
        busy: shortOfMemory,
        log,
      })
    : null;
  const gate = createGate({
    secret: config.secret,
    cookieName: config.cookieName,
    days: config.sessionDays,
    secure: config.secureCookie,
  });
  // The door (server/door.js): a pass from marbledrive.app opens the drive
  // beside the passphrase. Not configured without its three settings, and then
  // nothing below changes. `strict` is `tools` mode with a door to send people
  // to: the passphrase is then for scripts and the desk, not a browser outside.
  const door = createDoor({ keys: config.doorKeys, name: config.doorName, owner: config.doorOwner, direct: config.doorDirect });
  const strict = config.gateMode === 'tools' && door.configured && !gate.open;
  if (config.gateMode === 'tools' && !strict) {
    log.info?.('[drive] MARBLE_DRIVE_GATE=tools does nothing without the door settings (MARBLE_DOOR_KEYS, _NAME, _OWNER) and a passphrase');
  }
  // Passkeys (server/passkeys.js): Face ID or Touch ID instead of the
  // passphrase, and the owner's switch that makes them the only way in from
  // anywhere but this machine. Read before the first request, because
  // `isOwner` below is asked synchronously.
  const passkeys = createPasskeys({ dir: store.marbleDir, log });
  await passkeys.ready();
  /** Has the owner said only a passkey opens the drive from where this request
   *  came? Never at the PC itself: the passphrase is the way back in there. */
  const passkeyOnly = (req) => !gate.open && passkeys.required && !isLocal(req);
  /** The owner: the door's pass, an app's key from a passkey sign-in, or the
   *  passphrase where it still counts. */
  const isOwner = (req) =>
    door.allows(req) ||
    passkeys.allowsBearer(req) ||
    gate.allows(req, { cookie: !strict || isLocal(req), passkey: passkeyOnly(req) });
  /** Where a browser that is not the owner is sent to sign in. */
  const signInAt = (req) =>
    door.configured && (strict || !isLocal(req)) ? door.enterUrl(req) : `/gate?to=${encodeURIComponent(req.url)}`;
  // Links to one page each, for people who do not have the passphrase
  // (server/shares.js). The gate still decides who the owner is.
  const shares = createShares({
    dir: store.marbleDir,
    days: config.sessionDays,
    secureFor: (req) => Boolean(config.secureCookie) || overHttps(req),
  });
  // One part of a page or one answer, copied out for someone with no Marble
  // (server/part-shares.js), and the apps such a link opens inside.
  const runtimeText = new Map();
  const readRuntime = (name) => () => {
    if (!runtimeText.has(name)) runtimeText.set(name, fsp.readFile(RUNTIME[name](), 'utf8').catch((err) => { runtimeText.delete(name); throw err; }));
    return runtimeText.get(name);
  };
  const partShares = createPartShares({
    dir: store.marbleDir,
    seal: shares.seal,
    runtimes: {
      carrier: readRuntime('marble.js'),
      records: readRuntime('marble-records.js'),
      ease: readRuntime('marble-ease.js'),
      kit: readRuntime('page-kit.js'),
      edit: readRuntime('part-edit.js'),
      affordances: async (names) => (names.length ? composeScript(names) : ''),
    },
    picture: config.partPictures ? createPartPicture({ busy: shortOfMemory }) : null,
    log,
  });
  // Where other people reach this drive: what it was told, or else the last
  // https address its owner opened it at. A link made at 127.0.0.1 would open
  // on this machine alone.
  const addressFile = path.join(store.marbleDir, 'address.json');
  let knownAddress = null;
  const publicBase = async () => {
    if (config.publicUrl) return config.publicUrl;
    knownAddress ??= await fsp.readFile(addressFile, 'utf8').then((raw) => ({ origin: new URL(JSON.parse(raw).origin).origin })).catch(() => ({ origin: null }));
    return knownAddress.origin;
  };
  const learnAddress = async (req) => {
    if (config.publicUrl || gate.open || isLocal(req)) return;
    const { origin, usable } = addressOf(req, { secure: config.secureCookie });
    if (!usable || !origin.startsWith('https://') || origin === (await publicBase())) return;
    knownAddress = { origin };
    await fsp.writeFile(addressFile, `${JSON.stringify({ origin })}\n`).catch((err) => log.error(`[share] could not keep this drive's address: ${err.message}`));
  };
  const slack = createSlackHost({ secret: config.slackSigningSecret, token: config.slackBotToken, parts: partShares, base: publicBase, log });
  const intents = createIntents({ store, log });
  const stems = createStems({ store, channels, log });
  const uploads = createUploads({
    store,
    maxBytes: config.maxFileBytes,
    chunkBytes: config.uploadChunkBytes,
    marginBytes: config.uploadMarginBytes,
    freePath: (wanted) => freeFilePath(wanted),
  });
  // What the drive takes on its disk, and what the disk has left (server/storage.js).
  const storage = createStorage({ root: store.root, volume: config.storageVolume });
  // A session nobody came back for is dropped after a day: at boot, then hourly.
  uploads.sweep().catch(() => {});
  const uploadSweep = setInterval(() => uploads.sweep().catch(() => {}), 60 * 60 * 1000);
  uploadSweep.unref?.();
  // On a sprite: stay awake while a turn or a split is getting somewhere, even
  // with no tab open (server/keep-awake.js), within the limits in server/hold.js.
  // Time is awake time, so a night frozen adds nothing. Inert off a sprite.
  const awake = createAwakeClock();
  const progress = createProgress();
  const hold = createHold({
    clock: awake,
    progress,
    limits: {
      pausedMs: config.askHoldMinutes * 60_000,
      noProgressMs: config.noProgressMinutes * 60_000,
      maxMs: config.awakeMaxHours * 60 * 60_000,
    },
  });
  const work = () => [
    ...(agents?.runner?.running?.() ?? []).map((turn) => ({
      key: `turn:${turn.id}`,
      lastProgress: turn.lastProgress,
      pausedSince: turn.pausedSince,
    })),
    ...stems.work(),
  ];
  // A forgotten tab's streams would keep the sprite awake too: they close once
  // the tab goes unused (server/streams.js, runtime/tab-rest.js).
  const unusedMs = config.streamUnusedMinutes * 60_000;
  const streams = createStreams({ unusedMs, checkMs: Math.max(50, Math.min(60_000, Math.floor(unusedMs / 4))), log });
  const keepAwake = createKeepAwake({
    socket: config.spriteSocket,
    busy: () => hold.holds(work()),
    log,
  });
  keepAwake.start();
  // One line a minute while awake: what the machine used and why it was up,
  // for the Console to draw state and cost over time (server/ledger.js).
  const seenTurns = new Set();
  const ledger = createLedger({
    dir: path.join(store.marbleDir, 'usage'),
    log,
    why: () => {
      const items = work();
      for (const item of items) {
        if (item.key.startsWith('turn:') && !seenTurns.has(item.key)) {
          seenTurns.add(item.key);
          ledger.count('turns');
        }
      }
      const live = new Set(items.map((i) => i.key));
      for (const key of seenTurns) if (!live.has(key)) seenTurns.delete(key);
      const asks = items.filter((i) => i.pausedSince !== null && i.pausedSince !== undefined).length;
      return { tabs: streams.count, looking: streams.looking(60_000), work: items.length - asks, asks };
    },
    processes: () => memoryGuard?.snapshot() ?? null,
  });
  // Before the machine runs out of memory and stalls, stop the heaviest thing
  // an agent is running (server/memory-guard.js). Inert where there is no /proc.
  const memoryGuard = config.memoryGuard ? createMemoryGuard({ log, onRelief: () => ledger.count('relieved') }) : null;
  // The machine this moment, for a tab that watches it live (GET /usage/now).
  const machineNow = createMachineNow({
    disk: config.root,
    pressure: () => memoryGuard?.reading()?.pressure ?? null,
    processes: () => memoryGuard?.snapshot() ?? null,
    why: () => {
      const items = work();
      const asks = items.filter((i) => i.pausedSince !== null && i.pausedSince !== undefined).length;
      return { tabs: streams.count, looking: streams.looking(60_000), work: items.length - asks, asks };
    },
  });
  // What marble-host and the owner's Console ask a drive on the PC: its
  // release, its agent CLIs and whether one can run, and how much it has
  // been used, from the agents' turns and the ledger (server/health-deep.js).
  // `agents` is made further down; it is asked for only once a request comes.
  const deepHealth = createDeepHealth({
    store,
    keysFile: config.agentKeysFile,
    activity: createActivity({ turnsSince: (since) => agents?.store.turnsSince(since) ?? [], usageDir: path.join(store.marbleDir, 'usage') }),
    ...(deepHealthOpts ?? {}),
  });
  // The probe study's counts of a study drive, from its own logs, numbers
  // only, kept five minutes (server/health-study.js).
  const studyHealth = createStudyHealth({ root: config.root, zone: config.dayZone });
  const typesafe = createTypesafeHandler({
    apiKey: config.typesafeApiKey,
    maxBodyBytes: config.maxBodyBytes,
    ...(typesafeOpts ?? {}),
  });

  // Writes are serialized per document. `lastKnown` holds the last content this
  // host is sure about and which client put it there, and it answers what the
  // document said *before* an edit from outside. Whether a change on disk is
  // one of ours is a separate question — `pendingWrites` answers it, because a
  // single "last" slot is the wrong shape once two of our own writes to the
  // same document can be in flight at once.
  const queues = new Map();
  const lastKnown = new Map();
  const pendingWrites = createPendingWrites();
  const sessionTouched = createTouched();

  // The construction zones standing right now, per document and agent client.
  // Presence is a broadcast, so it only ever reached the tabs that were already
  // listening; this is what a tab joining mid-turn is caught up with. A frame
  // with no ids is not a zone, so it is a removal.
  const looking = new Map();
  const rememberLook = (docPath, frame) => {
    const here = looking.get(docPath) ?? new Map();
    if (frame.ids.length) here.set(frame.client, frame);
    else here.delete(frame.client);
    if (here.size) looking.set(docPath, here);
    else looking.delete(docPath);
  };

  // A person's edits are concurrent with an agent's write only if they landed
  // after that agent's turn began: the turn read the document as its base,
  // and anything before the base is history it has already seen.
  const sinceFor = (client) => {
    const conv = typeof client === 'string' && client.startsWith('agent:') ? client.slice('agent:'.length) : null;
    if (!conv) return undefined;
    const turn = agents?.running?.().find((t) => t.conversationId === conv);
    return turn?.startedAt;
  };

  // How many tasks each document's queue holds, so /ops can say "busy" (503,
  // retry) rather than pile up behind a write that is taking minutes.
  const depth = new Map();
  // A document and everybody's own versions of it take turns together: a change
  // to one is a change to the others.
  const enqueue = (key, task) => {
    const docPath = documentOf(key);
    depth.set(docPath, (depth.get(docPath) ?? 0) + 1);
    const next = (queues.get(docPath) ?? Promise.resolve()).then(task, task);
    const done = () => {
      const left = (depth.get(docPath) ?? 1) - 1;
      if (left > 0) depth.set(docPath, left);
      else depth.delete(docPath);
    };
    next.then(done, done);
    queues.set(docPath, next.catch(() => {}));
    return next;
  };

  // Batches that already landed, per document: `<client>|<batch id>` → the
  // answer the write gave, newest last, the last BATCHES_KEPT of them. A page
  // that retries a POST whose answer it never heard (a timeout, a dropped
  // connection, a host that was busy for a minute) sends the same id again and
  // is told what happened instead of having it happen twice. Rebuilt after a
  // restart from the `batch` field of the active op-log segment.
  const BATCHES_KEPT = 256;
  const batches = new Map();
  const batchKey = (client, batch) => `${client ?? 'anon'}|${batch}`;
  async function batchesOf(docPath) {
    if (batches.has(docPath)) return batches.get(docPath);
    const seen = new Map();
    try {
      for (const [batch, entry] of await oplog.batches(docPath)) {
        seen.set(batchKey(entry.client, batch), { applied: entry.applied, v: entry.v, fixed: entry.fixed, rebuilt: true });
      }
    } catch (err) {
      log.error(`[drive] could not read the batches already applied to ${docPath}: ${err.message}`);
    }
    while (seen.size > BATCHES_KEPT) seen.delete(seen.keys().next().value);
    batches.set(docPath, seen);
    return seen;
  }
  // A replay is told what the batch came to — its version, what it forked,
  // dropped and corrected — so a page that never heard the first answer can
  // still settle. Corrections are outerHTML and can be large: past
  // REPLAY_FIXES_MAX they are not kept, and the replay says `reset` instead
  // (the page reloads the document).
  const REPLAY_FIXES_MAX = 256 * 1024;
  const rememberBatch = (seen, key, result) => {
    seen.delete(key);
    const fixes = result.fixes ?? [];
    const kept = fixes.reduce((n, fix) => n + (fix.html?.length ?? 0), 0) <= REPLAY_FIXES_MAX;
    seen.set(key, {
      path: result.path,
      sha: result.sha,
      bytes: result.bytes,
      applied: result.applied,
      v: result.v,
      // Copies of their own, or each kept fix holds its whole document
      // (server/own-strings.js).
      forks: ownStrings(result.forks ?? []),
      dropped: ownStrings(result.dropped ?? []),
      fixes: kept ? ownStrings(fixes) : [],
      ...(kept && !result.reset ? {} : { reset: true }),
      ...(result.over?.length ? { over: ownStrings(result.over) } : {}),
      ...(result.bumped ? { bumped: true } : {}),
      ...(result.stale ? { stale: true } : {}),
    });
    while (seen.size > BATCHES_KEPT) seen.delete(seen.keys().next().value);
  };

  // Who wrote to each document last, and when. A batch from someone else, from
  // a new agent turn, or after a quiet spell starts an edit session, and its
  // write keeps a restore point; the rest of a session's writes are paced
  // (server/store/fs-store.js). The gap is build mode's own, so every edit its
  // History lists has the restore point taken just before it.
  const SESSION_GAP = 90_000;
  const lastWriter = new Map();
  const writerKey = (client) => `${client ?? 'anon'}@${sinceFor(client) ?? ''}`;
  const startsSession = (docPath, client) => {
    const was = lastWriter.get(docPath);
    return !was || was.key !== writerKey(client) || Date.now() - was.t > SESSION_GAP;
  };

  // A guard or merge that throws is a refusal of the batch, not a fault of the
  // host: 409 when an op names something the document no longer has, 422 for
  // an op that is malformed or would break the page.
  const UNRESOLVABLE = /no node with|has no addressed parent|has no end tag|has no inner range/;
  const refusalOf = (err) => {
    if (err?.status) return err;
    const unresolvable = UNRESOLVABLE.test(String(err?.message));
    return Object.assign(err instanceof Error ? err : new Error(String(err)), {
      status: unresolvable ? 409 : 422,
      reason: unresolvable ? 'unresolvable' : 'refused',
    });
  };

  // ------------------------------------------------------------------ serving

  // runtime/phone.js goes in the <head>, ahead of anything the page runs
  // itself, so an app's own inline script finds window.marblePhone waiting.
  const withPhone = (source) => {
    const tag = `<script src="${runtimeUrl('phone.js')}" data-marble-transient></script>`;
    if (/<head\b[^>]*>/i.test(source)) return source.replace(/<head\b[^>]*>/i, (open) => `${open}\n${tag}`);
    return `${tag}\n${source}`;
  };

  const injectCarrier = (raw, docPath, visit = null) => {
    // A document that declares a DPML version the host has gets that kit,
    // in its head beside phone.js and before anything it runs itself; its
    // own copy then steps aside (server/dpml.js). Visitors get it too: the
    // kit is what draws the page.
    const source = withPhone(withDpmlKit(raw));
    // tab-rest.js first: it stands in for EventSource before any stream opens.
    let tags =
      `<script src="${runtimeUrl('tab-rest.js')}" data-hidden-ms="${config.tabHiddenSeconds * 1000}" data-idle-ms="${config.tabIdleMinutes * 60_000}" data-release="${escapeHtml(releaseOf())}" data-marble-transient></script>\n` +
      `<script src="${runtimeUrl('marble.js')}" data-marble-app="${escapeHtml(docPath)}" data-marble-transient></script>\n` +
      `<script src="${runtimeUrl('drive.js')}"${!visit && docPath === home.now && settingsNow.workspace ? ` data-workspace="${escapeHtml(settingsNow.workspace)}"` : ''} data-marble-transient></script>\n` +
      `<script src="${runtimeUrl('affords.js')}" data-marble-transient></script>\n` +
      `<script src="${runtimeUrl('looks.js')}" data-marble-transient></script>`;
    // Someone who came by a share link gets the page and nothing of the
    // drive around it: no shell, no agents, no console. share.js says what
    // their link lets them do, and keeps a read-only page read-only.
    // The owner's copy and paste of parts; not a share link's visitor's.
    if (!visit) {
      tags += `\n<script src="${runtimeUrl('parts.js')}" data-tools="${runtimeUrl('marble-parts.js')}" data-records="${runtimeUrl('marble-records.js')}" data-share="${runtimeUrl('share-part.js')}" data-take="${runtimeUrl('part-take.js')}" data-marble-transient></script>`;
      // A file dropped where the page has no use for it goes in its folder.
      tags += `\n<script src="${runtimeUrl('file-drop.js')}" data-marble-transient></script>`;
    }
    // A chat kept as a file (server/agent/chat-files.js) is set as a chat for
    // anyone who opens it, a share link's visitor included.
    const chatFile = /<meta\s+name="marble-conversation"/i.test(source);
    if (chatFile) tags += `\n<link rel="stylesheet" href="${runtimeUrl('chat-file.css')}" data-marble-transient>`;
    // Other people in the page: their marks, two answers, versions of your own.
    tags += `\n<script src="${runtimeUrl('people.js')}" data-layer="${runtimeUrl('marble-people.js')}" data-marble-transient></script>`;
    if (visit) {
      tags += `\n<script src="${runtimeUrl('sight.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('collab.js')}" data-marble-transient></script>`;
      // With the door on, the page ends with a quiet "Make your own" that
      // goes to Ask for access; with it off there is nowhere to send them.
      const ask = door.askUrl ? ` data-door="${escapeHtml(door.askUrl)}"` : '';
      tags += `\n<script src="${runtimeUrl('share.js')}" data-role="${escapeHtml(visit.role)}"${ask} data-marble-transient></script>`;
      // Their link never has build mode, so only the page's writing areas take
      // typing. A modify link changes the page itself, and keeps all of it.
      if (visit.role !== 'modify') tags += `\n<script src="${runtimeUrl('writing.js')}" data-mode="share" data-marble-transient></script>`;
      return source.includes('</body>')
        ? source.replace(/<\/body>/i, () => `${tags}\n</body>`)
        : source + tags;
    }
    if (agents) {
      tags += `\n<script src="${runtimeUrl('agent.js')}" data-marble-transient></script>`;
      // The card's words, before the card that says them.
      tags += `\n<script src="${runtimeUrl('agent-words.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('agent-status.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('voice.js')}" data-marble-transient></script>`;
      // Custom meta skips the drawer mount in runtime/agent-ui.js, not this script —
      // Agents.mrbl still needs <marble-conversation> without a second launcher.
      tags += `\n<script src="${runtimeUrl('agent-ui.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('agent-folders.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('agent-phone.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('agent-usage-charts.js')}" data-marble-transient></script>`;
      // The owner's chat file opens on the live chat, where it goes on.
      if (chatFile) tags += `\n<script src="${runtimeUrl('chat-file.js')}" data-marble-transient></script>`;
    }
    // Where a part can be seen, for every layer drawn over the page.
    tags += `\n<script src="${runtimeUrl('sight.js')}" data-marble-transient></script>`;
    tags += `\n<script src="${runtimeUrl('collab.js')}" data-marble-transient></script>`;
    // The Console's own look and behaviour, only on the Console, only where
    // the console is on (server/console).
    if (consoleApp && /<meta\s+name="marble-console"/i.test(source)) {
      tags += `\n<link rel="stylesheet" href="${runtimeUrl('console.css')}" data-marble-transient>`;
      tags += `\n<script src="${runtimeUrl('console-charts.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('console-features.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('console.js')}" data-marble-transient></script>`;
    }
    // After collab.js: the callout hangs its card with the zone's own geometry.
    // The callout reads the scope finder and mounts the offer, so both first.
    if (agents) {
      tags += `\n<script src="${runtimeUrl('agent-scope.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('agent-offer.js')}" data-marble-transient></script>`;
    }
    if (agents) tags += `\n<script src="${runtimeUrl('agent-callout.js')}" data-marble-transient></script>`;
    // After the callout, which it asks what it already shows.
    if (agents) tags += `\n<script src="${runtimeUrl('agent-glints.js')}" data-marble-transient></script>`;
    // After the callout, which hands them its asks, and after collab.js,
    // whose zones step back for work drawn in the text.
    if (agents) {
      tags += `\n<script src="${runtimeUrl('agent-notes.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('agent-nudge.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('agent-text.js')}" data-marble-transient></script>`;
      // The engine, before the marks that hand it each batch to play.
      tags += `\n<script src="${runtimeUrl('change-morph.js')}" data-marble-transient></script>`;
      // After the caret in the text, whose claims it defers to, and after
      // collab.js, whose zones step aside for what it marks.
      tags += `\n<script src="${runtimeUrl('change-marks.js')}" data-marble-transient></script>`;
      // After the marks, whose tints its own tint gives way to, and after the
      // callout, which opens it.
      tags += `\n<script src="${runtimeUrl('change-line.js')}" data-marble-transient></script>`;
      // After the line, which its Change more opens, and the marks, whose
      // end it waits on to ask what is left to review.
      tags += `\n<script src="${runtimeUrl('change-review.js')}" data-marble-transient></script>`;
      // After the marks, whose tints and tag it draws with, and the line,
      // whose words it tries as one rule before they go to an agent.
      tags += `\n<script src="${runtimeUrl('change-rules.js')}" data-marble-transient></script>`;
    }
    if (agents) tags += `\n<script src="${runtimeUrl('agent-work.js')}" data-marble-transient></script>`;
    if (agents) tags += `\n<script src="${runtimeUrl('agent-run.js')}" data-marble-transient></script>`;
    // The Projects page's look and behaviour, only on that page: its file
    // holds the owner's projects, and the views drawn around them ship with
    // every release instead of being merged into it (runtime/projects.js).
    // After agent-run.js, which wires the page's morning run.
    if (/<meta\s+name="marble-projects"/i.test(source)) {
      tags += `\n<link rel="stylesheet" href="${runtimeUrl('projects.css')}" data-marble-transient>`;
      tags += `\n<script src="${runtimeUrl('projects.js')}"${settingsNow.workspace ? ` data-workspace="${escapeHtml(settingsNow.workspace)}"` : ''} data-marble-transient></script>`;
    }
    // After the callout, whose handle both tools hand their ids to, and after
    // agent-ui.js, whose tray is the only place these tools are reachable from
    // — a register nobody answers takes the layer back down.
    if (agents) {
      tags += `\n<script src="${runtimeUrl('agent-marks-geometry.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('agent-marks.js')}" data-marble-transient></script>`;
      // After Describe, whose marks and toolbar it builds from (Build mode).
      tags += `\n<script src="${runtimeUrl('build-mode.js')}" data-marble-transient></script>`;
      // Its margin: every mark beside the app, and how each is going.
      tags += `\n<script src="${runtimeUrl('build-margin.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('build-history.js')}" data-marble-transient></script>`;
      tags += `\n<script src="${runtimeUrl('agent-variations.js')}" data-marble-transient></script>`;
      // After Describe, whose build mode it follows: out of it, only the page's
      // writing areas take typing.
      tags += `\n<script src="${runtimeUrl('writing.js')}" data-mode="build" data-marble-transient></script>`;
    }
    // The Apps button's panel and the home screen (runtime/apps.js), before the
    // shell, whose bar has the button.
    const around = `${settingsNow.root ? ` data-root="${escapeHtml(settingsNow.root)}"` : ''}${settingsNow.workspace ? ` data-workspace="${escapeHtml(settingsNow.workspace)}"` : ''}`;
    tags += `\n<script src="${runtimeUrl('apps.js')}" data-app="${escapeHtml(docPath)}" data-home="${escapeHtml(home.now)}"${around} data-marble-transient></script>`;
    // Last: the shell seats the drawer, so it comes after everything that
    // mounts one, and reads the drawer's tokens off window.marbleAgentUI.
    // It is told which document is the Drive, so on the Drive itself the bar
    // says Drive rather than naming its file.
    // And whether a folder can be published from its menu (server/git.js).
    tags += `\n<script src="${runtimeUrl('shell.js')}" data-home="${escapeHtml(home.now)}"${git ? ' data-git="1"' : ''}${around} data-marble-transient></script>`;
    return source.includes('</body>')
      ? source.replace(/<\/body>/i, () => `${tags}\n</body>`)
      : source + tags;
  };

  // The whole tree's answer, made once per change and shared by every tab:
  // turning it into JSON and squeezing it took 180 ms of the event loop on the
  // owner's PC (12 MB), and every open tab asks again after every save. A page
  // that says `since` (runtime/drive.js) gets `{v, tree}`, `{v, patch}` or
  // `{v, same}`; one that does not gets the tree, as it always has.
  const treeAnswers = new Map();
  const TREE_ANSWERS_KEPT = 6;
  async function answerTree(res, { folder, files, since }) {
    const asked = since !== null;
    const key = `${folder}\n${files}\n${asked}`;
    const was = treeAnswers.get(key);
    const answer = await store.treeSince({ folder, files, since: since || null, unless: was?.v });
    if (answer.kept && was) return sendKept(res, 200, was);
    if (!answer.tree || !answer.v) return json(res, 200, asked ? answer : answer.tree);
    const kept = { v: answer.v, body: JSON.stringify(asked ? answer : answer.tree) };
    treeAnswers.delete(key);
    treeAnswers.set(key, kept);
    while (treeAnswers.size > TREE_ANSWERS_KEPT) treeAnswers.delete(treeAnswers.keys().next().value);
    return sendKept(res, 200, kept);
  }

  /** Every document the Drive can see, flat — the shape Marble's carrier
   *  already expects from `/docs`, with `path` and `folder` added. A document
   *  written for a flat host still works; one written for this one gets
   *  folders. */
  const listDocs = async () => (await store.list({ recursive: true })).filter((e) => e.kind === 'doc');

  // ------------------------------------------------------------------ moving

  /** The Drive page, wherever it is kept: the name the host was told, or where
   *  that page was moved to. `now` is the last answer, for what is written
   *  into a page while it is being served. */
  const home = {
    now: config.home,
    async find() {
      if (await store.has(config.home)) return (home.now = config.home);
      const went = await moves.resolve(config.home, (p) => store.has(p));
      home.now = went ?? config.home;
      return went;
    },
  };

  /** The drive's settings, and the last answer for what is written into a page
   *  while it is being served. */
  let settingsNow = { root: null, workspace: null };
  const readSettings = async () => (settingsNow = await readDriveSettings(store.marbleDir));

  /** A file by its address, or by the address it had before it moved: a
   *  picture a page names keeps showing after its folder is put in another. */
  const fileAt = async (asked) => {
    const file = await store.readRaw(asked);
    if (file) return file;
    let found = null;
    await moves.resolve(String(asked).replace(/^\/+|\/+$/g, ''), async (p) => (found = await store.readRaw(p).catch(() => null)));
    return found;
  };

  /** The name is the address, so a move is a change of identity, and what
   *  pointed at the old one has to follow: the old address forwards
   *  (server/moves.js), the conversations aimed at it aim at the new one, and
   *  the Drive's pins — the Drive's own references, in its own file — are
   *  rewritten there as ops, so they are undoable like any other edit. Other
   *  documents' links are theirs; the forward is what keeps them working. */
  const unescapeAttr = (v) => v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

  /** A document, file or folder to a new name, and everything that follows
   *  the name: what this host remembers of it, its title, the conversations,
   *  share links and builds aimed at it. The Drive's move, and a build naming
   *  the app it made (server/build). */
  async function moveDocument(from, to) {
    // In the document's queue, so a batch already deciding against the old
    // name lands before the rename rather than write the old name back after
    // it; one queued behind the move finds no document there (404).
    let key = from;
    try {
      key = parsePath(from, { allowRoot: false });
    } catch {
      // Let store.move refuse it in its own words.
    }
    const moved = await enqueue(key, () => store.move(from, to));
    // The name is the address, so a move is a change of identity. The
    // bookkeeping this host holds in memory has to follow it or the next
    // write is measured against the wrong baseline.
    if (lastKnown.has(moved.from)) {
      lastKnown.set(moved.to, lastKnown.get(moved.from));
      lastKnown.delete(moved.from);
    }
    pendingWrites.move(moved.from, moved.to);
    for (const map of [batches, lastWriter]) {
      if (map.has(moved.from)) {
        map.set(moved.to, map.get(moved.from));
        map.delete(moved.from);
      }
    }
    oplog.move(moved.from, moved.to);
    versions.move(moved.from, moved.to);
    await together.moved(moved.from, moved.to).catch((err) => log.error(`[together] versions of ${moved.from} did not follow it: ${err.message}`));
    // A rename is the person naming the document, so the tab says the
    // new name too. A move that kept the name leaves the title alone.
    if (moved.kind === 'doc' && splitPath(moved.from).name !== splitPath(moved.to).name) {
      const source = await store.read(moved.to);
      const next = source === null ? null : retitled(source, splitPath(moved.to).name);
      if (next !== null && next !== source) await putDocument(moved.to, next, { label: 'renamed', event: 'changed' });
    }
    channels.toDrive('moved', moved);
    await followMove(moved.from, moved.to, moved.kind);
    return moved;
  }

  async function followMove(from, to, kind = null) {
    // A document and a folder may share a name, so the store's word for what
    // moved is taken over a look at what is there now.
    const folder = (kind ?? ((await store.has(to)) ? 'doc' : 'folder')) === 'folder' ? 'folder' : 'doc';
    const at = (p) => (p === from ? to : folder === 'folder' && p?.startsWith(`${from}/`) ? to + p.slice(from.length) : null);
    try {
      await moves.note(from, to, folder);
    } catch (err) {
      log.error(`[move] could not remember ${from} → ${to}: ${err.message}`);
    }
    try {
      await agents?.followMove?.(at);
    } catch (err) {
      log.error(`[move] conversations did not follow ${from} → ${to}: ${err.message}`);
    }
    try {
      await shares.moved(at);
    } catch (err) {
      log.error(`[move] share links did not follow ${from} → ${to}: ${err.message}`);
    }
    try {
      await partShares.moved(at);
    } catch (err) {
      log.error(`[move] shared parts did not follow ${from} → ${to}: ${err.message}`);
    }
    try {
      await updateDriveSettings(store.marbleDir, (raw) => followSettings(raw, at));
      await readSettings();
    } catch (err) {
      log.error(`[move] the drive's settings did not follow ${from} → ${to}: ${err.message}`);
    }
    try {
      await followManifest(store.marbleDir, at);
    } catch (err) {
      log.error(`[move] the record of app pages did not follow ${from} → ${to}: ${err.message}`);
    }
    try {
      const drivePage = await home.find();
      const source = drivePage ? await store.read(drivePage) : null;
      if (!source) return;
      // Everything the Drive page keeps under a path: its pins, a folder's
      // colour, a folder put in a section. Only elements it can address.
      const ops = [];
      for (const [tag] of source.matchAll(/<[a-z][\w-]*\b[^>]*\bdata-path="[^>]*>/g)) {
        const id = /\bdata-marble-id="([^"]+)"/.exec(tag)?.[1];
        const pinned = /\bdata-path="([^"]*)"/.exec(tag)?.[1];
        const next = pinned ? at(unescapeAttr(pinned)) : null;
        if (id && next) ops.push({ type: 'setAttr', id, name: 'data-path', value: next });
      }
      if (ops.length) await applyOps(drivePage, ops, { client: 'drive:move' });
    } catch (err) {
      log.error(`[move] pins did not follow ${from} → ${to}: ${err.message}`);
    }
  }

  /** A document's bytes and the version they are, read together. While the
   *  file is the one this host last wrote, from memory; otherwise inside the
   *  document's queue, where a file changed from outside is taken in first
   *  (so the version given really is those bytes). Serving is also where a
   *  document's baseline comes from the first time this session: an edit
   *  from outside then has a state to be measured against, and a restore
   *  point that predates it. Null when there is no document. */
  async function snapshot(docPath) {
    const state = await versions.stateOf(docPath);
    const fp = await store.version?.(docPath);
    if (fp && state.fp === fp && state.source !== null) return { source: state.source, v: state.v };
    return enqueue(docPath, () => takeNow(docPath, state));
  }

  /** The same from inside the document's queue. */
  async function takeNow(docPath, state) {
      const read = await store.read(docPath);
      if (read === null) return null;
      let source = read;
      const known = lastKnown.get(docPath);
      if (known && known.source !== read) source = (await absorb(docPath, read)) ?? read;
      else if (!known) {
        lastKnown.set(docPath, { source: read, client: null });
        await store.mark(docPath, read, 'opened');
      }
      if (state.source !== source) {
        state.source = source;
        if (state.doc && state.doc.source !== source) state.doc = null;
      }
      state.fp = (await store.version?.(docPath)) ?? null;
      return { source, v: state.v };
  }

  // Versions people keep to themselves and parts they hold (server/together.js),
  // over this host's own reading, writing and numbering of a document.
  const together = createTogether({
    marbleDir: store.marbleDir,
    versions,
    enqueue,
    log,
    here: (docPath) => channels.everyone(docPath),
    tell: (docPath, seen) => channels.toTogether(docPath, seen),
    doc: {
      async take(docPath) {
        const state = await versions.stateOf(docPath);
        const fp = await store.version?.(docPath);
        if (fp && state.fp === fp && state.source !== null) return { source: state.source, v: state.v };
        return (await takeNow(docPath, state)) ?? { source: null, v: 0 };
      },
      async write(docPath, source) {
        const state = await versions.stateOf(docPath);
        pendingWrites.mark(docPath, shaOf(source));
        await store.write(docPath, source, { label: 'ops', paced: true });
        state.source = source;
        if (state.doc && state.doc.source !== source) state.doc = null;
        state.fp = (await store.version?.(docPath)) ?? null;
        lastKnown.set(docPath, { source, client: null });
        lastWriter.delete(docPath);
      },
      async landed(docPath, { client, batch = null, by, ops, record, own, ...said }) {
        const state = await versions.stateOf(docPath);
        const who = client ?? 'host';
        const about = aboutOf(said);
        const v = versions.landed(state, { client: who, batch, by, ops, record, own, ...about });
        const line = { client: who, v, by, batch, record, own, about };
        await (ops?.length ? oplog.append(docPath, ops, line) : oplog.mark(docPath, { ...line, type: 'noop' })).catch((err) => log.error(`[drive] op log for ${docPath} failed: ${err.message}`));
        return state.ring.at(-1);
      },
      mark: (docPath, source, label) => store.mark(docPath, source, label),
    },
    heard(key, entry) {
      channels.toBatch(key, entry, { except: entry.client });
      if (isOwn(key) || !entry.ops?.length) return;
      channels.toDocument(key, 'changed', { ops: entry.ops, client: entry.client, except: entry.client });
      driveHears(key, { path: key });
    },
  });

  // The Drive hears that a document changed. Typing changes one many times a
  // second, and a listing has no use for each of them.
  const TYPED_MS = 2000;
  const typedNews = new Map();
  function driveHears(docPath, body, { except = null, typing = false } = {}) {
    clearTimeout(typedNews.get(docPath)?.timer);
    const last = typedNews.get(docPath)?.t ?? 0;
    const say = () => {
      typedNews.set(docPath, { t: Date.now() });
      if (typedNews.size > 500) typedNews.delete(typedNews.keys().next().value);
      channels.toDrive('changed', body, { except });
    };
    if (!typing || Date.now() - last >= TYPED_MS) return say();
    const timer = setTimeout(say, TYPED_MS - (Date.now() - last));
    timer.unref?.();
    typedNews.set(docPath, { t: last, timer });
  }

  /** `snapshot`, of a document or of somebody's own version of one. */
  const shotOf = async (key) => {
    if (!isOwn(key)) return snapshot(key);
    const at = await enqueue(key, async () => { await together.of(documentOf(key)); return together.take(key); });
    return at.source === null ? null : at;
  };

  /** `<meta name="marble-version">` in the head of the page as served. */
  //
  // It says what this host does for people in one document as well: how often
  // (ms) typing may be sent, that both sides of a clash, versions of your own and
  // held parts are kept, and that the agents' work is drawn by the drive itself
  // (runtime/change-marks.js). Every save writes the whole file, so a long
  // document is sent typing less often. `marble-me` is whose the page is.
  const LIVE = [[1_000_000, 140], [4_000_000, 300]];
  const withVersion = (source, v, visit = null) => {
    const live = LIVE.find(([size]) => source.length <= size)?.[1];
    const tag = `<meta name="marble-version" content="${Number(v) || 0}"${live ? ` data-marble-live="${live}"` : ''} data-marble-together data-marble-draws="agents" data-marble-transient>${visit ? '' : `<meta name="marble-me" content="${OWNER}" data-marble-transient>`}`;
    if (/<head\b[^>]*>/i.test(source)) return source.replace(/<head\b[^>]*>/i, (open) => `${open}\n${tag}`);
    return `${tag}\n${source}`;
  };

  // ------------------------------------------------------------------ writing

  /** The engine for a document's bytes: the one kept open since the last
   *  batch when it still holds exactly these bytes, else a new one. */
  //
  // An open engine holds its document's index, several times the bytes, so
  // only the most recently written are kept open: ENGINE_CHARS of documents
  // at most (the newest always). The rest are opened again when written.
  const ENGINE_CHARS = 32_000_000;
  const engines = new Map(); // state → chars, oldest first
  const engineFor = (state, source) => {
    if (!(state.doc && state.doc.source === source)) state.doc = openDocument(source);
    engines.delete(state);
    engines.set(state, source.length);
    let chars = 0;
    for (const n of engines.values()) chars += n;
    for (const [old, n] of engines) {
      if (engines.size <= 1 || chars <= ENGINE_CHARS) break;
      engines.delete(old);
      chars -= n;
      if (old !== state) old.doc = null;
    }
    return state.doc;
  };

  /** The one write path. A batch is rebased over what its sender had not
   *  seen (server/rebase.js), checked by the guard, applied to the document's
   *  open engine, and only then do the bytes move; then the version goes up
   *  by one and the batch is logged under it.
   *
   *  `base` is the version the sender's copy reflected when it made the
   *  batch (absent: the current one). `prepare` and `after` are for a writer
   *  that has to decide against the document *as it is inside the queue* —
   *  an agent's checks, and the undo record it keeps. Nothing can land
   *  between them and the write. A gesture passes neither. `said` is a tool
   *  on this machine naming the agent it writes for (`agent:<name>`). */
  async function applyOps(docPath, ops, { client = null, prepare = null, after = null, batch = null, base = null, said = null, both = false, unseen = null, typing = false, ...signed } = {}) {
    return enqueue(docPath, async () => {
      // A batch this host already applied is answered, not applied again.
      const seen = batch ? await batchesOf(docPath) : null;
      const key = batch ? batchKey(client, batch) : null;
      if (seen?.has(key)) {
        const done = seen.get(key);
        if (!done.rebuilt) return { ...done, ops: [], replay: true };
        const now = await store.read(docPath);
        return {
          path: docPath,
          sha: now === null ? null : shaOf(now),
          bytes: now === null ? 0 : bytesOf(now),
          applied: done.applied,
          v: done.v ?? (await versions.current(docPath)),
          forks: [],
          dropped: [],
          fixes: [],
          ops: [],
          replay: true,
          // After a restart the corrections are not kept: a batch that had
          // some is answered with a reload.
          ...(done.fixed ? { reset: true } : {}),
        };
      }

      // `after` is bookkeeping for a writer that has already won; it must not
      // turn a write that landed (or a batch that changed nothing) into an
      // error. A throw is logged, and the result stands.
      const settle = (before, now) => {
        try {
          after?.(before, now);
        } catch (err) {
          log.error(`[drive] after-write hook for ${docPath} failed: ${err.message}`);
        }
      };

      // An undo is a retraction, not a write of its own: each of its steps runs
      // only if the element is still what the agent left (undo.js), which is
      // the conflict check it needs. So it is rebased over nothing.
      const isUndo = typeof client === 'string' && client.startsWith('agent-undo:');
      const who = client ?? 'anon';
      const by = said ? 'agent' : byOf(who);
      const state = await versions.stateOf(docPath);
      // A page ahead of this host (its log lost a line): go on from there.
      if (versions.reach(state, base)) log.error(`[drive] ${docPath}: a batch was made on v${base}, past this host's own; going on from it`);

      // A batch made on a version older than this host holds in memory (a
      // laptop's edit sent days later, a page's retry after a restart) may
      // have landed already, before the ids above were last rebuilt: a Mac
      // and the page it was made in can both send it. The log says, back as
      // far as its base.
      if (seen && Number.isInteger(base) && base < state.floor) {
        const earlier = await oplog.findBatch(docPath, batch, who, base).catch((err) => {
          log.error(`[drive] looking for an earlier landing of ${docPath}'s batch ${batch} failed: ${err.message}`);
          return null;
        });
        if (earlier) {
          const now = await store.read(docPath);
          const replay = {
            path: docPath,
            sha: now === null ? null : shaOf(now),
            bytes: now === null ? 0 : bytesOf(now),
            applied: earlier.applied,
            v: earlier.v ?? state.v,
            forks: [],
            dropped: [],
            fixes: [],
            ops: [],
            replay: true,
            ...(earlier.fixed ? { reset: true } : {}),
          };
          seen.set(key, { ...replay, rebuilt: true });
          return replay;
        }
      }

      // The file is read (unless it is still the bytes this host last wrote,
      // which the open engine holds), the batch decided against it, and before
      // the bytes move the file is checked to still be the one that was read.
      // Something outside (a tool, an editor, a sync) that rewrote it in
      // between is taken in — a batch of its own — and this batch decided again
      // on top of it, never written over. Three tries; a file rewritten that
      // often is somebody's loop.
      const original = ops;
      const about = aboutOf(signed);
      // An agent's side of a clash is kept beside the person's as well.
      const keepsBoth = !isUndo && (both || by === 'agent');
      // What the sender had not seen and what its own batches since did, for a
      // batch that can keep both sides of a clash. What it has heard of and is
      // not showing yet (`unseen`) counts as not seen.
      const missing = async () => {
        if (base === null) return { concurrent: [], own: null };
        const from = Math.min(base, ...Object.keys(unseen ?? {}).map((v) => Number(v) - 1));
        const past = await versions.entriesFrom(docPath, state, from);
        const mine = (e) => e.client === who;
        return { concurrent: missedIn({ ...past }, base, (e) => !mine(e), unseen), own: ownIn(past, base, mine, unseen) };
      };
      let source;
      let next;
      let doc;
      let gap;
      for (let attempt = 1; ; attempt += 1) {
        let version = await store.version?.(docPath);
        source = version && state.fp === version && state.source !== null ? state.source : await store.read(docPath);
        if (source === null) throw Object.assign(new Error(`no document "${docPath}"`), { status: 404 });

        // The file is not what this host last wrote, and the watcher has not got
        // to it yet: something rewrote it from outside. It is taken in first —
        // restore point, rebase, echo — so this batch lands on top of it rather
        // than make it look like this host's own write.
        const known = lastKnown.get(docPath);
        if (known && known.source !== source) {
          source = (await absorb(docPath, source)) ?? source;
          version = await store.version?.(docPath);
        }

        ops = original;
        if (prepare) {
          let planned;
          try {
            planned = await prepare(source);
          } catch (err) {
            throw refusalOf(err);
          }
          if (planned.refused) {
            return { applied: 0, refused: planned.refused, bytes: bytesOf(source), sha: shaOf(source), v: state.v };
          }
          ops = planned.ops;
        }

        // To a part somebody else is holding: it becomes a version of the
        // sender's own, offered to whoever holds it (server/together.js).
        if (!isUndo) {
          const to = await together.divert(docPath, ops, { client: who, batch, base, unseen, note: null, change: null, back: null, who: null, ...about, by, me: about.me ?? `by:${who}`, kind: by }, () => missing());
          if (to) {
            settle(source, source);
            const kept = { path: docPath, ...to };
            if (seen) rememberBatch(seen, key, kept);
            return kept;
          }
        }

        // What the sender had not seen: every batch after its base from
        // anybody else. An undo, and a batch with no base, saw everything.
        if (keepsBoth) gap = { ...(await missing()), stale: false };
        else gap = isUndo ? { concurrent: [], own: null, stale: false } : await versions.gapFor(docPath, state, base ?? state.v, who);
        doc = engineFor(state, source);
        try {
          next = rebase(doc, ops, { client: who, by, batch, concurrent: gap.concurrent, own: client ? gap.own : null, both: keepsBoth, who: about.who ?? null });
        } catch (err) {
          // Whatever the engine was part-way through is not to be trusted.
          state.doc = null;
          throw refusalOf(err);
        }
        if (version === undefined || attempt >= 3 || (await store.version(docPath)) === version) break;
        log.log(`[drive] ${docPath} changed while a batch was deciding; deciding again on top of it`);
        state.doc = null;
      }

      const dropped = next.dropped ?? [];
      // The sender's copy cannot be put right by fixes alone (one needs an
      // element with no id, an unaddressed <head>): it reloads the document.
      const settled = settleFixes(doc, next.fixIds, next.forks);
      const reload = Boolean(next.reload) || settled.reload;
      const fixes = reload ? [] : settled.fixes;
      if (next.source === source) {
        settle(source, source);
        // Its ops were dropped or came to nothing, so what the sender's page
        // did with them locally is undone by its fixes (or a reload). Those
        // are placed at a version, so this batch takes one; a batch that
        // changed nothing and needs nothing put right does not.
        const bumped = fixes.length > 0 || reload;
        let v = state.v;
        if (bumped) {
          v = versions.landed(state, { client: who, batch, by, ops: [], record: next.record, own: next.own, reload, ...about });
          await oplog.mark(docPath, { client: who, v, by, batch, type: 'noop', reload, record: next.record, own: next.own, about }).catch((err) => log.error(`[drive] op log marker for ${docPath} failed: ${err.message}`));
        }
        const result = {
          path: docPath,
          applied: 0,
          bytes: bytesOf(source),
          sha: shaOf(source),
          v,
          ops: [],
          forks: [],
          dropped,
          fixes,
          ...(next.over?.length ? { over: next.over } : {}),
          ...(next.sides?.length ? { sides: next.sides } : {}),
          ...(bumped ? { bumped: true } : {}),
          ...(reload ? { reset: true } : {}),
          ...(gap.stale ? { stale: true } : {}),
        };
        if (seen) rememberBatch(seen, key, result);
        return result;
      }

      // Marked before the bytes move, so the watcher's look — which waits its
      // turn in this queue — knows them for ours whenever it gets there.
      pendingWrites.mark(docPath, shaOf(next.source));
      const paced = !startsSession(docPath, client);
      let written;
      try {
        written = await store.write(docPath, next.source, { label: 'ops', ops: next.ops, paced });
      } catch (err) {
        // The engine holds bytes the file never got.
        state.doc = null;
        throw err;
      }
      // The version, the bytes it names and the engine move together, before
      // anything else can look.
      const v = versions.landed(state, { client: who, batch, by, ops: next.ops, record: next.record, own: next.own, reload, ...about });
      state.source = next.source;
      state.fp = null;
      lastKnown.set(docPath, { source: next.source, client });
      lastWriter.set(docPath, { key: writerKey(client), t: Date.now() });
      const result = {
        applied: next.ops.length,
        ops: next.ops,
        forks: next.forks ?? [],
        dropped,
        fixes,
        ...(next.over?.length ? { over: next.over } : {}),
        ...(next.sides?.length ? { sides: next.sides } : {}),
        ...written,
        v,
        ...(reload ? { reset: true } : {}),
        ...(gap.stale ? { stale: true } : {}),
      };
      // Remembered the moment the bytes are down: a retry from here on must be
      // told, whatever happens to the bookkeeping below.
      if (seen) rememberBatch(seen, key, result);
      state.fp = (await store.version?.(docPath)) ?? null;
      try {
        await oplog.append(docPath, next.ops, { client: who, batch, v, by, fixed: fixes.length > 0 || reload, reload, record: next.record, own: next.own, label: said, about });
      } catch (err) {
        // The edit landed; losing its log line must not make it look as if it did not.
        log.error(`[drive] op log append for ${docPath} failed: ${err.message}`);
      }
      // Who is working where, for presence only: conflicts are the versions' to decide.
      // Looking is not working there: a view switched on <main> holds back no
      // agent's edit inside it.
      if (!isUndo) sessionTouched.note(docPath, client, idsOfOps(ops.filter((op) => !op?.look)));
      settle(source, next.source);
      await together.catchUp(docPath).catch((err) => log.error(`[together] ${docPath}: ${err.stack ?? err.message}`));
      return result;
    });
  }

  /** Apply, then tell everybody else. The route and the agent tools both come
   *  through here, so the echo rule lives in one place. */
  async function writeOps(docPath, ops, options = {}) {
    const result = await applyOps(docPath, ops, options);
    // A replay changed nothing now; everybody heard about it the first time.
    if (result.replay || result.drafted) return result;
    const about = aboutOf(options);
    // A batch that applied nothing but took a version (its sender's fixes
    // are placed at it) is heard too, with no ops, so every copy's version
    // keeps step.
    if (result.bumped && !result.applied) {
      const client = options.client ?? null;
      channels.toBatch(docPath, { v: result.v, client: client ?? 'anon', batch: options.batch ?? null, ops: [], by: options.said ? 'agent' : byOf(client ?? 'anon'), ...about, reset: Boolean(result.reset) }, { except: client });
    }
    if (result.applied) {
      const client = options.client ?? null;
      // Every copy but the sender's hears the batch as it landed; the sender
      // learns it from its answer (its `fixes` put right whatever differs).
      // One the rebase could only settle by a reload is heard as `changed`
      // by everyone: they catch up, are told `reset`, and reload too.
      channels.toBatch(docPath, { v: result.v, client: client ?? 'anon', batch: options.batch ?? null, ops: result.ops, by: options.said ? 'agent' : byOf(client ?? 'anon'), ...about, reset: Boolean(result.reset) }, { except: client });
      // Pages from before versions (an open tab's old carrier, until it
      // reloads) hear the legacy frames; one whose own copy needs correcting
      // hears them too, and reloads.
      const except = result.forks?.length || result.fixes?.length ? null : client;
      channels.toDocument(docPath, 'changed', {
        except,
        ops: result.ops,
        client,
      });
      driveHears(docPath, { path: docPath, bytes: result.bytes }, { except: client, typing: Boolean(options.typing) });
      const ids = idsOfOps(result.ops ?? []);
      if (ids.length) {
        const who = client ?? 'anon';
        const payload = { client: who, ids, label: client ?? undefined };
        if (String(who).startsWith('agent')) {
          payload.phase = 'writing';
          if (options.note) payload.note = options.note;
          // The v5 presence fields (parts, kind, count, step, total, reach,
          // turn, stage…) an agent's `prepare` already computed for the
          // matching pre-write look — same batch, so they apply unchanged.
          if (options.presence) Object.assign(payload, options.presence);
        }
        channels.toPresence(docPath, payload, { except });
      }
    }
    return result;
  }

  // Fast GenUI: Jev positions a document inside the space its author wrote.
  // Created here rather than beside `typesafe` because it writes, and the one
  // write path is defined just above.
  const genui = createGenuiHandler({
    store,
    atlasFile: config.genuiAtlas,
    apiKey: config.typesafeApiKey,
    writeOps,
    marbleDir: store.marbleDir,
    ask: genuiOpts?.ask,
    log,
    maxBodyBytes: config.maxBodyBytes,
  });

  /** A document arriving from anywhere other than an op — created, restored,
   *  flattened. Same serialization, same restore point, same echo. It is a
   *  batch like any other, with no ops to replay: the version goes up, the op
   *  log gets a marker, and every open copy is told to reload it. */
  async function putDocument(docPath, source, { label, client = null, event = 'created' } = {}) {
    const restoring = label === 'before-restore';
    const who = restoring ? 'restore' : typeof label === 'string' && label.startsWith('agent:') ? label : (client ?? 'host');
    const by = restoring ? 'restore' : byOf(who);
    let v;
    const result = await enqueue(docPath, async () => {
      const state = await versions.stateOf(docPath);
      pendingWrites.mark(docPath, shaOf(source));
      const written = await store.write(docPath, source, { label });
      v = versions.landed(state, { client: who, by, reset: true });
      state.source = source;
      state.doc = null;
      state.fp = (await store.version?.(docPath)) ?? null;
      lastKnown.set(docPath, { source, client: null });
      lastWriter.delete(docPath);
      await oplog.mark(docPath, { client: who, v, by, label }).catch((err) => log.error(`[drive] op log marker for ${docPath} failed: ${err.message}`));
      await together.catchUp(docPath).catch((err) => log.error(`[together] ${docPath}: ${err.message}`));
      return { ...written, v };
    });
    channels.toBatch(docPath, { v, client: who, batch: null, ops: [], by, reset: true }, { except: client });
    channels.toDocument(docPath, 'changed', { except: client });
    channels.toDrive(event, { path: docPath }, { except: client });
    return result;
  }

  // Named once, and used both here and by the agents: a document arriving
  // from outside an op, always through the same restore point and echo.
  const createDocument = (docPath, source, { label = 'created' } = {}) => putDocument(docPath, source, { label });

  async function restoreDocument(docPath, sha, { client = null } = {}) {
    const wanted = await store.snapshot(docPath, sha);
    if (wanted === null) {
      throw Object.assign(new Error(`no checkpoint ${String(sha).slice(0, 12)}`), { status: 404 });
    }
    const current = await store.read(docPath);
    if (wanted === current) return { ok: true, sha, restored: false };
    await putDocument(docPath, wanted, { label: 'before-restore', event: 'changed', client });
    return { ok: true, sha, restored: true, bytes: bytesOf(wanted) };
  }

  // ------------------------------------------------------------------- routes

  // Set once the server exists, because the agents need to know where to tell
  // their MCP bridge to call back. Null when agents are not allowed here.
  let agents = null;
  /** Claude and ChatGPT's door (server/connector), once agents have booted or not. */
  let connector = null;
  // The run the host starts once a day (server/daily.js), once agents are up.
  let daily = null;
  // Automations that run on a schedule (server/alive.js, Make it alive).
  let alive = null;
  // The console (server/console): on only where MARBLE_DRIVE_CONSOLE says so.
  let consoleApp = null;
  // Publish (server/git.js): on only where MARBLE_DRIVE_GIT says so.
  let git = null;
  // Why `agents` is null, when it is — for the boot line.
  let agentsWhy = withAgents ? agentsAllowed(config).why : 'not started for this command';

  // What the owner's phone hears (server/notices.js): a chat answered, an
  // agent waiting on them, a scheduled run that changed a page, the day's page
  // ready. Kept for the app to read, announced on the agents' feed, and pushed
  // through Apple when the drive has an APNs key (server/apns.js).
  const apns = createApns({ keyFile: config.apnsKeyFile, keyId: config.apnsKeyId, teamId: config.apnsTeamId, topic: config.apnsTopic, log });
  const notices = createNotices({
    dir: store.marbleDir,
    apns,
    announce: (event, payload) => agents?.hub.publishAsk(event, payload),
    log,
  });
  /** The page that is the day: the daily run's target, else what /today opens. */
  const dayPath = async () => config.dayTarget ?? config.latestDoc ?? (await readDriveSettings(store.marbleDir)).latest ?? null;
  async function theDay(wanted = null) {
    const docPath = wanted ?? (await dayPath());
    if (!docPath || !(await store.has(docPath).catch(() => false))) return null;
    const shot = await snapshot(docPath).catch(() => null);
    if (!shot?.source) return null;
    const info = await store.stat(docPath).catch(() => null);
    return readDay(shot.source, { path: docPath, modified: info?.modified ?? null });
  }
  const noticeTaps = createNoticeTaps({ notices, readDay: (target) => theDay(target ?? null), log });
  // An agent at work on the phone's lock screen and in its Dynamic Island,
  // kept current by push once the drive has an APNs key (server/live-activities.js).
  const liveActivities = createLiveActivities({ dir: store.marbleDir, apns, log });
  const liveTaps = createLiveTaps({ live: liveActivities, log });
  // The phone's boards (server/glance-keeper.js): every agent in one Live
  // Activity and the agents' widgets, and the drive's widget, each designed
  // by a small model when the work changes shape and by rule until then.
  const glanceFile = path.join(store.marbleDir, 'glance-projects.json');
  const askSide = (model, job) => async ({ system, prompt }) => {
    const side = agents?.side;
    if (!side) return null;
    const r = await side.run({ job, system, prompt, model, timeout: 90_000, env: { MAX_THINKING_TOKENS: '0' } });
    if (r.missing || r.aborted) return null;
    if (r.timedOut || r.code) {
      log.error(`[glance] ${job} failed: ${r.timedOut ? 'timed out' : r.stderr?.trim() || `exit ${r.code}`}`);
      return null;
    }
    return r.stdout;
  };
  const glance = createGlanceKeeper({
    readAll: async () => (agents ? agents.store.conversations() : null),
    openAsks: () => agents?.runner.openAsks?.() ?? [],
    readDay: () => theDay(),
    readProjects: async () => JSON.parse(await fsp.readFile(glanceFile, 'utf8')),
    // Outside work on the board beside the agents (server/glance-watch.js).
    readWatches: async () => {
      const watches = await readWatchFiles(path.join(store.marbleDir, 'watch'));
      if (!watches.length) return [];
      const meters = wantsMeters(watches) && agents?.usage ? (await agents.usage().catch(() => null))?.meters ?? [] : [];
      return watchEntries(watches, { meters, zone: config.dayZone ?? 'America/Los_Angeles' });
    },
    design: config.glanceDesign ? askSide(config.glanceModel, 'designing the agents’ board') : null,
    designDrive: config.glanceDesign ? askSide(config.glanceDriveModel, 'designing the drive’s board') : null,
    activities: liveActivities,
    zone: config.dayZone ?? 'America/Los_Angeles',
    log,
  });
  // A followed team's game on the phone's Lock Screen (server/game-watch.js).
  const games = createGameWatch({ dir: store.marbleDir, live: liveActivities, log });
  games.start();
  const phoneTaps = {
    event(...args) {
      for (const tap of [noticeTaps, liveTaps]) {
        try { tap.event(...args); } catch (err) { log.error(`[notices] ${err.message}`); }
      }
    },
    ask(...args) {
      for (const tap of [noticeTaps, liveTaps]) {
        try { tap.ask(...args); } catch (err) { log.error(`[notices] ${err.message}`); }
      }
    },
  };

  /** The file a /drive/site address names, read the way `store.readRaw` reads
   *  one but by the name a website uses (`_next/`, `@assets/` included), and
   *  only if it is really inside the drive once its links are followed. */
  const driveReal = fsp.realpath(store.root).catch(() => path.resolve(store.root));
  async function siteFile(found) {
    if (!found) return null;
    const info = await fsp.stat(found.abs).catch(() => null);
    if (!info?.isFile()) return null;
    const real = await fsp.realpath(found.abs).catch(() => null);
    const base = await driveReal;
    if (!real || !real.startsWith(base + path.sep)) return null;
    const name = path.basename(found.abs);
    const dot = name.lastIndexOf('.');
    return {
      path: found.rel,
      name,
      ext: dot < 1 ? '' : name.slice(dot + 1).toLowerCase(),
      bytes: info.size,
      modified: info.mtimeMs,
      open: (range) => fs.createReadStream(found.abs, range),
    };
  }

  /** A file that is not a document, answered the one way the drive answers
   *  one: inert unless the allowlist says otherwise, and seekable. */
  function sendFile(req, res, file, { site = false } = {}) {
    // Inside an HTML file's sandbox (/drive/site) a page's own files are what
    // they are, so its stylesheet styles and its script runs — in the sandbox.
    const type = (site ? SITE_TYPES[file.ext] : INLINE_TYPES[file.ext]) ?? null;
    const headers = {
      'Cache-Control': 'no-store',
      'Content-Type': type ?? 'application/octet-stream',
      // Two headers doing one job, because getting this wrong is a script
      // running on the drive's own origin with the drive's own cookie.
      // `nosniff` stops the browser deciding for itself that a .txt is
      // HTML, and the sandbox policy makes it inert even if it decides
      // anyway.
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      // Anything not on the allowlist is downloaded rather than rendered.
      // The list is short on purpose: `.svg` is missing from it because an
      // SVG can carry script, and it looks like a picture right up until
      // it is one.
      'Content-Disposition':
        `${type ? 'inline' : 'attachment'}; filename="${file.name.replace(/["\\]/g, '')}"`,
      // A song is played by seeking into it. Without this a browser will
      // play one from the top and refuse to move the playhead anywhere.
      'Accept-Ranges': 'bytes',
      // Which version this is, for an editor to say when it saves
      // (POST /drive/file/save refuses an edit of a version that is gone).
      'X-Marble-File-Version': fileVersion(file),
    };
    // A PDF is the one exception to the sandbox. The browser's viewer is a
    // plugin, and it refuses to draw inside a sandboxed page (or under a
    // policy that forbids objects) — so a PDF under the header above opens
    // as a blank tab. The viewer runs its own document, not script on
    // this origin, so the file has nothing to reach even without it.
    if (file.ext === 'pdf') delete headers['Content-Security-Policy'];
    if (site) headers['Content-Security-Policy'] = SITE_SANDBOX;

    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && file.bytes > 0 && (range[1] || range[2])) {
      // `bytes=500-` is from 500 on, `bytes=-500` is the last 500.
      let start = range[1] ? Number(range[1]) : Math.max(0, file.bytes - Number(range[2]));
      let end = range[1] && range[2] ? Math.min(Number(range[2]), file.bytes - 1) : file.bytes - 1;
      if (start > end || start >= file.bytes) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${file.bytes}` });
        return res.end();
      }
      res.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${file.bytes}`,
        'Content-Length': end - start + 1,
      });
      return file.open({ start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'Content-Length': file.bytes });
    return file.open().pipe(res);
  }

  /**
   * A file a document names from the root, the way a website names its own:
   * `/thumbnails/a.png`. A document that is also a site is published from its
   * folder, so that folder is its root — and the folder's `public/` too, which
   * is where a site keeps what it serves at its root. In the Drive there is no
   * such root, so the path is read beside the document that asked, which the
   * browser names in `Referer`. Only after every route of the host's own has
   * passed on it, so a document can never shadow one.
   *
   * Null for anything else: no document asking, another site asking, a path
   * the grammar refuses, or a document rather than a file.
   */
  async function besideReferrer(req, route) {
    let from;
    let asked;
    try {
      from = new URL(req.headers.referer ?? '');
      asked = decodeURIComponent(route);
    } catch {
      return null;
    }
    if (from.host !== (req.headers['x-forwarded-host'] || req.headers.host)) return null;
    if (!from.pathname.startsWith('/a/')) return null;
    let docPath;
    try {
      docPath = parsePath(decodeURIComponent(from.pathname.slice(3)), { allowRoot: false });
    } catch {
      return null;
    }
    const { parent } = splitPath(docPath);
    for (const candidate of [joinPath(parent, asked), joinPath(parent, 'public', asked)]) {
      const file = await store.readRaw(candidate).catch(() => null);
      if (file) return file;
    }
    return null;
  }

  // One batch of edits, and what `/ops` answers it: `{ status, body, headers }`.
  // `url` is the address it was sent to, which names it and says who made it.
  async function takeOps(docPath, url, ops, { visit = null, header = null } = {}) {
    const answer = (status, body, headers = {}) => ({ status, body, headers });
    const client = url.searchParams.get('client');
    // The page's own name for this POST, the same on every retry of it. A
    // beacon cannot set headers, so the query carries it; the header is for
    // anything that would rather not.
    const batch = url.searchParams.get('batch') ?? header ?? null;
    if (batch !== null && !BATCH_ID.test(batch)) {
      return answer(422, { error: 'a batch id is 1 to 128 letters, digits, -, _, . or :', reason: 'bad-batch' });
    }
    // The version the page's copy reflected when it made the batch. A page
    // from before versions sends none: made on the current version.
    const baseParam = url.searchParams.get('base');
    if (baseParam !== null && !/^\d+$/.test(baseParam)) {
      return answer(422, { error: 'base is a version: a whole number', reason: 'bad-base' });
    }
    const base = baseParam === null ? null : Number(baseParam);
    if ((depth.get(documentOf(docPath)) ?? 0) >= OPS_QUEUE_MAX) {
      return answer(503, { error: 'this document has too many saves waiting; try again', reason: 'busy' }, { 'Retry-After': '1' });
    }
    if (!Array.isArray(ops)) return answer(422, { error: 'expected an array of ops', reason: 'not-a-list' });

    // A share link's batch is judged against the document as it is inside
    // the queue, by what its level may change (server/share-policy.js),
    // and refused whole. A refusal is a 403 so the page puts itself back.
    const prepare = visit
      ? (source) => {
        const why = shareRefusal(source, ops, visit.role);
        return why ? { refused: why } : { ops };
      }
      : null;
    // The echo is for the other tabs, the other devices, the other people,
    // and the agent — never for whoever filed it.
    let result;
    try {
      // A tool on this machine that says which agent it writes for
      // (`marble parts … --as`) is taken at its word; a page is a person's,
      // and somebody with a share link cannot say otherwise.
      const author = visit ? null : authorOf(url.searchParams.get('by'), client);
      const said = author?.startsWith('agent') ? author : null;
      const from = {
        ...whoIs(url, { visit, client, agent: said }),
        ...saidIn(url),
        // The page can show two answers to one thing, so neither is thrown away.
        both: url.searchParams.get('both') === '1',
        unseen: unseenIn(url.searchParams.get('unseen')),
      };
      if (isOwn(docPath)) {
        const why = visit ? (source) => shareRefusal(source, ops, visit.role) : null;
        result = await enqueue(docPath, () => together.edit(docPath, ops, { client: client ?? 'anon', by: said ? 'agent' : 'person', batch, base, ...from }, why));
      } else {
        result = await writeOps(docPath, ops, { client, prepare, batch, base, said, ...from, typing: url.searchParams.get('typing') === '1' });
      }
    } catch (err) {
      const status = opsStatusOf(err);
      if (status >= 500) log.error(`[drive] POST /ops on ${docPath} failed: ${err.stack ?? err.message}`);
      return answer(status, { error: err.message, reason: err.reason ?? (status >= 500 ? 'internal' : 'refused') });
    }
    if (result.refused) return answer(403, { error: result.refused, reason: 'share-policy' });
    const replay = result.replay ? { replay: true } : {};
    const named = { 'X-Marble-Version': String(result.v ?? '') };
    // An add-only link hears that it landed, and nothing about the page.
    if (visit?.role === 'drop') {
      return answer(200, { ok: true, applied: result.applied, ...replay });
    }
    return answer(200, { ok: true, ...result, ...replay }, named);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
    const route = url.pathname;
    // Any request may be the one that woke a paused sprite, and the only
    // chance to start a day that came due while it slept: the sprite pauses
    // again before a minute timer would fire.
    daily?.nudge();
    alive?.nudge();

    try {
      // The gate, and the two things that have to be reachable through it: the
      // form itself, and a health check a load balancer runs before anybody has
      // a cookie.
      // `release` is the one a drive on the owner's PC was started from
      // (run-guest; docs/HOSTING.md, "Other people's drives on the PC").
      if (route === '/health') return json(res, 200, { ok: true, docs: channels.counts, streams: streams.count, streamsMostInOneTab: streams.mostInOneTab, tabs: streams.tabCounts(releaseOf()), sockets: sockets.counts, working: work().length, memory: memoryGuard?.reading() ?? null, release: process.env.MARBLE_GUEST_RELEASE ?? null });
      // The mark, for the two pages that cannot carry it in their own head: a
      // document written before this host had one, and the gate. Everything
      // made here has it inline and never asks — which is why this is a
      // fallback rather than the mechanism. In front of the gate on purpose: it
      // is a drawing, and a closed drive that will not draw its own icon is a
      // browser retrying a 302 it cannot follow.
      if (route === '/favicon.svg') {
        return send(res, 200, iconSvg('doc'), {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        });
      }
      if (route === '/favicon.ico') return send(res, 302, '', { Location: '/favicon.svg' });
      // Every change comes from this drive's own pages (server/sessions.js,
      // fromOwnPage), whoever is asking: the owner, a share link, the gate's
      // form. Until marbledrive.app is on the Public Suffix List a page on
      // another drive is same-site with this one, and its posts would carry
      // this drive's cookies. Claude's and ChatGPT's doors are the exception:
      // open to any origin by design, and judged by their own tokens.
      // Slack's events are judged by Slack's signature (server/hosts/slack.js).
      const fromSlack = slack.on && route === '/hosts/slack/events' && req.method === 'POST';
      if (!SAFE_METHODS.has(req.method) && !fromSlack && !(connector && CONNECTOR_PUBLIC.has(route)) && !fromOwnPage(req)) {
        return json(res, 403, { error: 'a change has to come from this drive’s own pages' });
      }
      // What marble-host asks a drive on the PC about its person: the study's
      // counts (server/health-study.js) and, before it removes the drive, both
      // CLIs' logout (server/health-logout.js). Asked on this machine with the
      // drive's own passphrase as the bearer. Every drive on the PC shares its
      // loopback, so being asked locally is not enough: without the
      // passphrase, through anything that forwards, or by another method, the
      // route is not there at all. Counts come only from a study drive, and
      // the logout only on a drive hosted for someone else, where the CLIs'
      // logins are that person's alone.
      if (route === '/health/study' || route === '/health/logout') {
        const host = isLocal(req) && gate.allows(req, { cookie: false });
        if (host && route === '/health/study' && req.method === 'GET' && config.study) return json(res, 200, await studyHealth.read());
        if (host && route === '/health/logout' && req.method === 'POST' && config.guest) return json(res, 200, await signOutClis({ log }));
        return json(res, 404, { error: 'not found' });
      }
      if (route === '/gate' || route.startsWith('/gate/')) return await gateRoute(req, res, url);
      // The drive's other addresses, for a browser asked to use a passkey
      // made at this one from one of them (server/passkeys.js). In front of
      // the gate: the browser asks it before anyone has signed in.
      if (route === '/.well-known/webauthn' && SAFE_METHODS.has(req.method)) {
        const related = gate.open ? null : relatedOrigins(addressOf(req, { secure: config.secureCookie }));
        return related ? json(res, 200, related, { 'Cache-Control': 'public, max-age=300' }) : json(res, 404, { error: 'not found' });
      }
      // A direct drive's sign-in link (server/door.js): in front of the gate,
      // because whoever opens it has no cookie yet.
      if (route === '/enter' && door.direct) return enterRoute(req, res, url);
      // A share link: in front of the gate, because the person holding one
      // has no passphrase. It trades the token for a cookie and goes on to
      // the page (server/shares.js).
      const link = /^\/s\/([A-Za-z0-9_-]+)$/.exec(route);
      if (link && req.method === 'GET') return shareDoor(req, res, link[1]);
      // A shared part, for anyone who has its link: a page of its own that
      // reads nothing of the drive's and is handed no cookie.
      if ((route.startsWith('/p/') || route === '/oembed') && SAFE_METHODS.has(req.method)) return await partDoor(req, res, url, route);
      if (fromSlack) {
        const { status, answer, after } = await slack.receive({ headers: req.headers, body: await readBody(req, slack.bodyMax) });
        await json(res, status, answer);
        return after?.();
      }
      // In front of the gate: the MCP bridge carries a turn's token, not the
      // drive's secret, and the tool routes check that token themselves.
      // An HTML file and what sits beside it, in its sandbox: in front of the
      // gate, because the frame's own requests come from an origin of their
      // own that carries no cookie. The address's token is the permission,
      // and only for the folder it names (server/file-view.js).
      if (route.startsWith('/drive/site/') && SAFE_METHODS.has(req.method)) {
        const file = await siteFile(siteLinks.resolve(route));
        if (!file) return text(res, 404, 'not found', { 'Cache-Control': 'no-store' });
        return sendFile(req, res, file, { site: true });
      }
      if (route === '/agent/tools' || route.startsWith('/agent/tools/')) {
        // Awaited, so a refusal thrown inside reaches the catch below as a status.
        return agents ? await agents.handleTools(req, res, url) : text(res, 404, 'not found');
      }
      // In front of the gate too, for the same reason: a turn's CLI calling
      // one of the owner's connected accounts with the turn's token
      // (server/connections).
      if (route.startsWith('/connections/mcp/')) {
        const id = agents?.connections?.mcpRoute(route);
        return id ? await agents.connections.handleMcp(req, res, id) : text(res, 404, 'not found');
      }
      // In front of the gate: Claude's and ChatGPT's servers hold a token the
      // owner let them have, not a cookie (server/connector/routes.js).
      if (connector && (await connector.handlePublic(req, res, url))) return;
      // Not the owner, but maybe someone holding a share link. `visit` is the
      // link's grant for the one document this request is about; everything
      // a link does not open is turned away here, before any route runs.
      let visit = null;
      if (!isOwner(req)) {
        const grants = await shares.visitor(req);
        const asked = grants ? await visitorMay(req, url, route, grants) : null;
        if (asked?.redirect) return send(res, 302, '', { Location: asked.redirect });
        if (asked?.addOnly && (req.headers.accept ?? '').includes('text/html')) return addOnlyPage(res);
        if (!asked?.ok) {
          // Someone whose every link has been turned off is told that, not
          // shown a passphrase form they were never given.
          const lapsed = !grants && shares.carries(req);
          if ((req.headers.accept ?? '').includes('text/html')) {
            if (lapsed) return linkIsOff(res);
            return send(res, 302, '', { Location: signInAt(req) });
          }
          if (lapsed) return json(res, 403, { error: 'This link was turned off' });
          if (grants) return json(res, 403, { error: asked?.error ?? 'a shared link opens one page, not the drive' });
          if (door.configured && (strict || !isLocal(req))) {
            return json(res, 401, { error: 'this drive is closed', hint: `sign in at ${door.enterUrl(req)}, or send the secret as a bearer token` });
          }
          if (passkeyOnly(req)) {
            return json(res, 401, { error: 'this drive is closed to its passphrase away from its PC; sign in with a passkey', passkey: true });
          }
          return json(res, 401, { error: 'this drive is closed', hint: 'POST /gate with the secret' });
        }
        visit = asked.grant;
      } else await learnAddress(req);
      // marble-host's look inside a drive on the PC: the owner's, asked on
      // this machine. Through a tunnel, the edge or marble-host's router (each
      // adds a forwarded header) it is not there at all.
      if (route === '/health/deep' && req.method === 'GET') {
        if (visit || !isLocal(req)) return json(res, 404, { error: 'not found' });
        return json(res, 200, await deepHealth.read());
      }
      // The owner's: the Allow page and Connected apps. Never a share link's.
      if (connector && !visit && (await connector.handleOwner(req, res, url))) return;
      // Settings › Connectors: the owner's, never a share link's.
      if (route === '/connections' || route.startsWith('/connections/')) {
        if (visit || !agents?.connections) return json(res, 404, { error: 'not found' });
        if (await agents.connections.handleOwner(req, res, url)) return;
      }
      if (route.startsWith('/agent/')) {
        return agents ? await agents.handle(req, res, url) : text(res, 404, 'not found');
      }
      if (route.startsWith('/console/')) {
        return consoleApp ? await consoleApp.handle(req, res, url, route) : text(res, 404, 'not found');
      }
      if (await typesafe.handle(req, res, url)) return;
      if (await genui.handle(req, res, url)) return;

      if (route === '/') {
        // A new drive's first visits open Start here, until it is deleted or
        // all three of its rows are ticked (server/start-here.js).
        const first = await startHereFor(store, req);
        if (first) return send(res, 302, '', { Location: `/a/${encodeURIComponent(first)}` });
        // Land on the Drive if it is there. It is an ordinary document with no
        // standing, so deleting it falls back to whatever exists.
        const landing = (await home.find()) ?? (await listDocs())[0]?.path;
        if (landing) return send(res, 302, '', { Location: `/a/${encodeURIComponent(landing)}` });
        return text(res, 404, `no documents in ${config.root}\n\nmake one:  marble-drive new <name>\n`);
      }

      if (route === '/today') {
        // One address, bookmarked once, that always opens whatever a
        // recurring skill built most recently — the skill's job is to keep
        // `latest` mirrored, not to hand out a fresh URL each day. The
        // environment wins, then the drive's own settings, then the newest.
        const latest = config.latestDoc ?? (await readDriveSettings(store.marbleDir)).latest;
        const landing = latest && (await store.has(latest))
          ? latest
          : (await listDocs())[0]?.path;
        if (landing) return send(res, 302, '', { Location: `/a/${encodeURIComponent(landing)}` });
        return text(res, 404, `no documents in ${config.root}\n\nmake one:  marble-drive new <name>\n`);
      }

      if (route.startsWith('/runtime/')) {
        const file = route.slice('/runtime/'.length);
        if (file.startsWith('lib/')) return sendLib(req, res, file.slice('lib/'.length));
        // A DPML kit, by version: /runtime/dpml/2.3/dpml.js and dpml.built.css,
        // each version kept for as long as the host is (server/dpml.js).
        const where = file.startsWith('dpml/')
          ? dpmlKitPath(file.slice('dpml/'.length))
          : Object.hasOwn(RUNTIME, file) ? RUNTIME[file]() : null;
        if (!where) return text(res, 404, `no runtime module "${file}"`);
        const js = await fsp.readFile(where, 'utf8').catch(() => null);
        if (js === null) return text(res, 404, `no runtime module "${file}"`);
        const type = file.endsWith('.css') ? 'text/css' : 'text/javascript';
        // Kept for good at the address a page names (runtimeUrl), because a new
        // version is a new address. Any other address — an import() inside
        // the runtime, a stale version — is asked about each time, and a
        // browser that already has these bytes is told so.
        const version = hashOf(js);
        const headers = {
          'Content-Type': `${type}; charset=utf-8`,
          ETag: `"${version}"`,
          'Cache-Control': url.searchParams.get('v') === version ? 'private, max-age=31536000, immutable' : 'no-cache',
          ...(file === 'viewers/compiled-worker.js' ? { 'Content-Security-Policy': WORKER_POLICY } : {}),
        };
        if (req.headers['if-none-match'] === headers.ETag) return send(res, 304, '', headers);
        return send(res, 200, js, headers);
      }

      if (route.startsWith('/a/')) {
        const docPath = parseKey(decodeURIComponent(route.slice(3)));
        // The bytes and the version they are, read together (`snapshot`).
        const shot = await shotOf(docPath);
        const source = shot?.source ?? null;
        // A version somebody kept to themselves that is over: the document has
        // what was shared.
        if (source === null && isOwn(docPath)) return send(res, 302, '', { Location: `/a/${encodeURIComponent(documentOf(docPath))}` });
        if (source === null) {
          // An address a document left: send the visit on to where it went.
          // The fragment rides the redirect and the query is put back on it, so a
          // chat (`?open=`) or a place in the page survives.
          const went = await moves.resolve(docPath, (p) => store.has(p));
          if (went) return send(res, 302, '', { Location: `/a/${encodeURIComponent(went)}${url.search}` });
          return text(res, 404, `no document "${docPath}"`);
        }
        // What the drive is called and where the work is go into the page.
        if (!visit) await readSettings();
        // A visit, not a preview: the Drive draws live pages in iframes.
        const dest = req.headers['sec-fetch-dest'];
        if (!dest || dest === 'document') ledger.count('opens');
        // The version rides in the page (never in the file) and in a header,
        // so the carrier knows what its copy is and a reconcile what it got.
        return html(res, 200, injectCarrier(withVersion(refreshed(source), shot.v, visit), docPath, visit), { 'X-Marble-Version': String(shot.v) });
      }

      // ------------------------------------------------- the carrier's surface

      if (route === '/docs' && req.method === 'GET') {
        if (url.searchParams.get('tree')) {
          return json(res, 200, await store.tree({
          folder: url.searchParams.get('folder') ?? '',
          files: url.searchParams.get('files') !== '0',
        }));
        }
        // `name` is what Marble's carrier calls a document, and here that name
        // is its whole path — so `marble.href(doc.name)` still opens it.
        const docs = await listDocs();
        return json(res, 200, docs.map((doc) => ({ ...doc, name: doc.path })));
      }

      // A tab says someone is using it: its streams stay open, and a day of
      // unattended work starts again (server/streams.js, server/hold.js).
      // This drive's ledger since a moment (unix seconds): what it used, minute
      // by minute, while awake (server/ledger.js).
      // `every` thins it to one line per that many minutes, for a chart of days.
      if (route === '/usage' && req.method === 'GET') {
        const every = Math.min(1440, Math.max(1, Math.floor(Number(url.searchParams.get('every')) || 1)));
        return json(res, 200, { lines: await ledger.read(Number(url.searchParams.get('since')) || 0, every) });
      }
      // The machine this moment: the host's heap and its limit, memory, swap,
      // processors, disk, who holds the memory (server/machine-now.js).
      if (route === '/usage/now' && req.method === 'GET') {
        return json(res, 200, machineNow());
      }

      // A tab says it is used, which code it runs and where it is; it is told
      // which code is live, and a tab on older code reloads itself once
      // nobody is using it (runtime/tab-rest.js).
      if (route === '/tab/alive' && req.method === 'POST') {
        const body = await readJson(req, 4096).catch(() => ({}));
        streams.alive(body?.tab, { release: body?.release, page: body?.page, visitor: Boolean(visit) });
        hold.used();
        res.writeHead(204, { 'Cache-Control': 'no-store', 'X-Marble-Release': releaseOf() });
        return res.end();
      }

      // Every tab this host has heard from in the last day: where it is, when
      // it was loaded, the code it runs (stale: not the live code), when it
      // was last used, and how many streams it holds, has opened, and had
      // closed for leaking (server/streams.js). A tab at rest holds none.
      if (route === '/tabs' && req.method === 'GET') {
        return json(res, 200, { release: releaseOf(), tabs: streams.tabs(releaseOf()) });
      }

      if (route === '/events') {
        if (!streams.admit(req, url)) {
          res.writeHead(204, { 'Cache-Control': 'no-store' });
          return res.end();
        }
        streams.track(req, res, url);
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.write(': connected\n\n');
        // A share link's listener is told where work is, never its words
        // (`forVisitor`, server/sse.js).
        const client = { id: url.searchParams.get('client'), res, visitor: Boolean(visit), me: whoIs(url, { visit, client: url.searchParams.get('client') }).me };

        let off;
        if (url.searchParams.get('drive')) off = channels.subscribeDrive(client);
        else {
          const docPath = parseKey(url.searchParams.get('app'));
          // A carrier that keeps versions says which one it has — the id of the
          // last frame it heard (Last-Event-ID), `since`, or `after` when
          // runtime/tab-rest.js reopens it — and is sent `batch` frames, the
          // ones it missed first. Anything else is a carrier from before
          // versions, sent the legacy `ops` and `changed`.
          // The header first: a native EventSource's own reconnect sends it while
          // its URL still has the `since` it was opened with.
          const had = [req.headers['last-event-id'], url.searchParams.get('since'), url.searchParams.get('after')].find((x) => typeof x === 'string' && /^\d+$/.test(x));
          client.versioned = url.searchParams.has('since') || had !== undefined;
          if (client.versioned && had !== undefined) {
            const missed = isOwn(docPath) ? await together.since(docPath, Number(had), client.me) : await versions.since(docPath, Number(had), client.me);
            if (res.writableEnded || res.destroyed) return;
            // What cannot be replayed is said the way a whole-document batch is
            // (RESET_FRAME): the carrier asks for it, is told `reset`, and reloads.
            if (missed.reset) res.write(RESET_FRAME);
            else for (const entry of missed.batches) res.write(batchFrame(entry));
            // Anything that landed while the log was being read is on the ring.
            if (!isOwn(docPath)) {
              const state = await versions.stateOf(docPath);
              for (const entry of state.ring) if (entry.v > missed.v) res.write(entry.reset ? RESET_FRAME : batchFrame(entry, client.me));
            }
          }
          off = channels.subscribeDoc(docPath, client);
          if (client.versioned) {
            const name = documentOf(docPath);
            // Who holds what, and whose versions there are.
            enqueue(name, () => together.stateOf(name)).then((state) => res.write(togetherFrame(together.seenBy(state, client)))).catch(() => {});
            // And who has it open: said once, to each of them, so a page knows it
            // has company before the first change comes (runtime/people.js).
            const others = client.id ? channels.everyone(name).filter((l) => l !== client && l.versioned && l.id && l.id !== client.id && l.me !== client.me) : [];
            if (others.length) {
              const here = (l) => `event: presence\ndata: ${JSON.stringify({ client: l.id, ids: [], mode: 'look', by: 'person' })}\n\n`;
              for (const l of others) { res.write(here(l)); l.res.write(here(client)); }
            }
          }
        }
        if (visit) shares.track(visit.id, res);
        req.on('close', () => {
          off();
          if (!url.searchParams.get('drive') && client.id) {
            try {
              const key = parseKey(url.searchParams.get('app'));
              sessionTouched.drop(documentOf(key), client.id);
              channels.toPresence(key, { client: client.id, gone: true }, { except: client.id, me: client.me });
            } catch {
              // A malformed app on a closing socket is not worth a 500.
            }
          }
        });
        return;
      }

      // What zones are standing on this document right now. A presence frame is
      // broadcast once, to whoever was listening at the time, and a tab loads
      // its runtime in several script tags — so a tab that opens mid-turn, which
      // is exactly what a conversation's "take me to the work" does, cannot
      // catch one by listening. It asks instead.
      if (route === '/presence' && req.method === 'GET') {
        const docPath = documentOf(parseKey(url.searchParams.get('app')));
        const frames = [...(looking.get(docPath)?.values() ?? [])];
        return json(res, 200, { frames: visit ? frames.map(forVisitor) : frames });
      }

      if (route === '/presence' && req.method === 'POST') {
        const docPath = parseKey(url.searchParams.get('app'));
        const client = url.searchParams.get('client');
        const body = JSON.parse((await readBody(req, config.maxBodyBytes)).toString('utf8'));
        const ids = Array.isArray(body?.ids) ? body.ids.map(String) : [];
        // Where a person is looking is not a claim on it. The frame is for the
        // wash other tabs draw; conflicts come from writes (see applyOps).
        // Being somewhere and working there are different news: `mode` says which.
        const said = whoIs(url, { visit, client });
        channels.toPresence(docPath, { client, ids, mode: body?.mode === 'write' ? 'write' : 'look', by: 'person', ...(said.who ? { who: said.who } : {}) }, { except: client, me: said.me });
        return json(res, 200, { ok: true });
      }

      // Catch-up: every batch after `since`, oldest first, for a page that
      // missed frames; `{ v, reset: true }` when this host can no longer say
      // them (the page then reloads the document).
      if (route === '/ops' && req.method === 'GET') {
        const docPath = parseKey(url.searchParams.get('app'));
        const since = url.searchParams.get('since');
        if (!/^\d+$/.test(since ?? '')) return json(res, 400, { error: 'since is a version: a whole number', reason: 'bad-since' });
        const { me } = whoIs(url, { visit, client: url.searchParams.get('client') });
        if (!(await store.has(documentOf(docPath)))) return json(res, 404, { error: `no document "${documentOf(docPath)}"` });
        const answer = isOwn(docPath) ? await together.since(docPath, Number(since), me) : await versions.since(docPath, Number(since), me);
        return json(res, 200, answer, { 'X-Marble-Version': String(answer.v) });
      }

      if (route === '/ops' && req.method === 'POST') {
        // What the answer means, so a page knows what to do with its batch:
        //   2xx  landed (or had already landed: `replay: true`); keep going
        //   4xx  refused, and sending it again would be refused again; drop it
        //   5xx  the host could not take it now; send it again, same batch id
        const docPath = parseKey(url.searchParams.get('app'));
        let sent;
        try {
          sent = JSON.parse((await readBody(req, config.maxBodyBytes)).toString('utf8'));
        } catch (err) {
          if (err.status) throw err;
          return json(res, 422, { error: 'the body is not JSON', reason: 'bad-json' });
        }
        // What a page still had waiting as it closed (docs/OPLOG.md): batches in the
        // order they were made, `as` being the query each would have come with. One
        // the host refuses does not hold up the rest, as it would not on the page;
        // one it could not take now does, so none lands ahead of one it was made on.
        if (url.searchParams.get('several') === '1') {
          if (!Array.isArray(sent)) return json(res, 422, { error: 'expected an array of batches', reason: 'not-a-list' });
          const results = [];
          for (const item of sent) {
            const each = new URL(`/ops?${item?.as ?? ''}`, url);
            // Only the document the request itself was let in for.
            const took = each.searchParams.get('app') === url.searchParams.get('app')
              ? await takeOps(docPath, each, item?.ops, { visit })
              : { status: 422, body: { error: 'a batch for another document', reason: 'refused' } };
            results.push({ status: took.status, ...took.body });
            if (took.status >= 500) break;
          }
          return json(res, 200, { ok: results.length === sent.length && results.every((r) => r.ok), results });
        }
        const { status, body, headers } = await takeOps(docPath, url, sent, { visit, header: req.headers['x-marble-batch'] ?? null });
        return json(res, status, body, headers);
      }

      // The file's own bytes, with nothing of the host's added, and the version
      // they are: what a tool that plans ops against it reads (`marble parts`).
      if (route === '/source' && req.method === 'GET') {
        const docPath = parseKey(url.searchParams.get('app'));
        const shot = await shotOf(docPath);
        if (!shot) return json(res, 404, { error: `no document "${docPath}"` });
        return send(res, 200, shot.source, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Marble-Version': String(shot.v) });
      }

      // Who holds what, and who has a version of their own; and asking for
      // either (server/together.js). With `draft`, what is in one of them and
      // what taking it in would come to.
      if (route === '/together' && (req.method === 'GET' || req.method === 'POST')) {
        const docPath = parsePath(url.searchParams.get('app'), { allowRoot: false });
        const client = url.searchParams.get('client');
        const who = { ...whoIs(url, { visit, client }), by: 'person', client };
        const as = { me: who.me, visitor: Boolean(visit) };
        try {
          if (req.method === 'POST') {
            const body = await readJson(req, config.maxBodyBytes);
            return json(res, 200, { ok: true, ...(await enqueue(docPath, () => together.ask(docPath, body ?? {}, who, as))) });
          }
          const id = url.searchParams.get('draft');
          const only = url.searchParams.get('pieces')?.split(',').filter(Boolean) ?? null;
          return json(res, 200, await enqueue(docPath, async () => (id === null ? together.seenBy(await together.stateOf(docPath), as) : together.see(docPath, id, only, as))), { 'Cache-Control': 'no-store' });
        } catch (err) {
          if (!err.status) log.error(`[together] ${docPath}: ${err.stack ?? err.message}`);
          return json(res, err.status ?? 500, { error: err.message });
        }
      }

      // What has been changed here and by whom, newest first; with `take`, the
      // ops that take one of those changes back, which the page files itself.
      if (route === '/changes' && req.method === 'GET') {
        const docPath = parseKey(url.searchParams.get('app'));
        const vs = url.searchParams.get('take');
        const id = url.searchParams.get('id');
        if (vs !== null && !/^\d+(,\d+)*$/.test(vs)) return json(res, 400, { error: 'bad change' });
        if (id !== null && !/^[\w-]{1,64}$/.test(id)) return json(res, 400, { error: 'bad element id' });
        const limit = Math.min(500, Number(url.searchParams.get('limit')) || 100);
        const said = await enqueue(docPath, async () => {
          await together.of(documentOf(docPath));
          return vs === null ? together.changes(docPath, { limit, within: id }) : together.takeBack(docPath, vs.split(',').map(Number));
        });
        if (!said) return json(res, 404, { error: `no document "${docPath}"` });
        return json(res, 200, said, { 'Cache-Control': 'no-store' });
      }

      // One element's versions; with `sha`, its markup then; with `plan`, the
      // ops that make it that again, which the page applies and files itself.
      // The owner's, as the whole document's history is (`visitorMay`).
      if (route === '/element' && req.method === 'GET') {
        const docPath = parsePath(url.searchParams.get('app'), { allowRoot: false });
        const id = url.searchParams.get('id') ?? '';
        const sha = url.searchParams.get('sha');
        if (!/^[\w-]{1,64}$/.test(id)) return json(res, 400, { error: 'bad element id' });
        if (sha !== null && !/^(now|[0-9a-f]{64})$/.test(sha)) return json(res, 400, { error: 'bad version' });
        const shot = await snapshot(docPath);
        if (!shot) return json(res, 404, { error: `no document "${docPath}"` });
        try {
          const said = await elementPast.ask({ docPath, source: shot.source, id, sha, plan: url.searchParams.has('plan') });
          return json(res, 200, { id, ...(sha === null ? {} : { sha }), ...said }, { 'Cache-Control': 'no-store', 'X-Marble-Version': String(shot.v) });
        } catch (err) {
          if (!err.status) throw err;
          return json(res, err.status, { error: err.message, reason: err.reason ?? 'refused' });
        }
      }

      if (route === '/history' && req.method === 'GET') {
        const docPath = parsePath(url.searchParams.get('app'), { allowRoot: false });
        return json(res, 200, await store.history(docPath));
      }

      if (route === '/restore' && req.method === 'POST') {
        const docPath = parsePath(url.searchParams.get('app'), { allowRoot: false });
        const sha = url.searchParams.get('sha');
        if (!/^[0-9a-f]{64}$/.test(sha ?? '')) return json(res, 400, { error: 'bad checkpoint' });
        return json(res, 200, await restoreDocument(docPath, sha));
      }

      if (route === '/intents' && req.method === 'GET') {
        const docPath = parsePath(url.searchParams.get('app'), { allowRoot: false });
        const entry = await intents.lookup(docPath, url.searchParams.get('id'));
        if (!entry) return json(res, 404, { error: 'no record of that intent' });
        return json(res, 200, entry);
      }

      if ((route === '/intent' || route === '/zoom') && req.method === 'POST') {
        const docPath = parsePath(url.searchParams.get('app'), { allowRoot: false });
        const request = await readJson(req, config.maxBodyBytes);
        const run = route === '/intent' ? intents.ask : intents.zoom;

        if (!(req.headers.accept ?? '').includes('text/event-stream')) {
          return json(res, 200, await run(docPath, request));
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive',
        });
        // Past this point the status line is already sent, so a failure is an
        // `error` event rather than a 400. A closed connection stops the work
        // rather than only stopping the writing about it.
        let gone = false;
        const withdrawn = new AbortController();
        req.on('close', () => {
          gone = true;
          withdrawn.abort();
        });
        const emit = (event, data) => {
          if (!gone) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };
        try {
          emit('done', await run(docPath, request, ({ type, ...rest }) => emit(type, rest), withdrawn.signal));
        } catch (err) {
          if (!withdrawn.signal.aborted) emit('error', { error: err.message });
        }
        return res.end();
      }

      // ---------------------------------------------------------- drive verbs

      if (route === '/drive/starters' && req.method === 'GET') {
        return json(res, 200, listStarters());
      }

      // A picture of a starter, so the gallery can show the document instead of
      // describing it. Deliberately not under /a/: there is no document here and
      // none is made by asking. What comes back has had every script taken out of
      // it, and the page mounts it in an empty sandbox on top of that — a preview
      // is a picture, not a second live copy.
      const previewing = /^\/drive\/starters\/([\w-]+)\/preview$/.exec(route);
      if (previewing && req.method === 'GET') {
        try {
          const source = await starterPreview(previewing[1]);
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'private, max-age=300',
          });
          return res.end(source);
        } catch (err) {
          return json(res, err.status ?? 500, { error: err.message });
        }
      }

      // The drive's own choices (server/drive-settings.js): which folders wear
      // a realm, which document /today opens. Empty for a drive with none.
      // Share links for one document (server/shares.js). Only the owner gets
      // here: a link never opens a /drive route.
      if (route === '/drive/shares' && req.method === 'GET') {
        const docPath = parsePath(url.searchParams.get('path'), { allowRoot: false });
        return json(res, 200, { open: gate.open, base: config.publicUrl, links: await shares.forPath(docPath) });
      }
      if (route === '/drive/shares' && req.method === 'POST') {
        const body = await readJson(req, 4096);
        const docPath = parsePath(body.path, { allowRoot: false });
        if (!(await store.has(docPath))) return json(res, 404, { error: `no document "${docPath}"` });
        return json(res, 200, { open: gate.open, base: config.publicUrl, link: await shares.make(docPath, body.role) });
      }
      if (route === '/drive/shares/off' && req.method === 'POST') {
        const body = await readJson(req, 4096);
        return json(res, 200, { ok: await shares.off(String(body.id ?? '')) });
      }

      // One part, for someone else (server/part-shares.js): built to be looked
      // at or saved as a file, or kept and given a link.
      if (route === '/drive/parts' && req.method === 'GET') {
        return json(res, 200, { base: await publicBase(), links: await partShares.list(url.searchParams.get('from')) });
      }
      if (route === '/drive/parts/build' && req.method === 'POST') {
        const { edit, ...raw } = await readJson(req, PART_MAX);
        const { spec, html: page } = await partShares.build(raw, { edit: edit === true });
        return json(res, 200, { title: spec.title, html: page });
      }
      // A change to the copy in the Share panel, asked for in words
      // (server/part-ask.js). Nothing is written: the panel makes the change.
      if (route === '/drive/parts/ask' && req.method === 'POST') {
        const body = await readJson(req, PART_MAX);
        const stop = new AbortController();
        res.on('close', () => stop.abort());
        const said = await askForPart(body, { side: agents?.side ?? null, signal: stop.signal, log });
        if (stop.signal.aborted) return undefined;
        return json(res, said.status ?? 200, said.error ? { error: said.error } : { ops: said.ops, say: said.say });
      }
      if (route === '/drive/parts' && req.method === 'POST') {
        const { from, ...raw } = await readJson(req, PART_MAX);
        return json(res, 200, { open: gate.open, base: await publicBase(), link: await partShares.make(raw, from) });
      }
      if (route === '/drive/parts/off' && req.method === 'POST') {
        const body = await readJson(req, 4096);
        return json(res, 200, { ok: await partShares.off(String(body.id ?? '')) });
      }
      if (route === '/hosts/slack/manifest' && req.method === 'GET') {
        const base = await publicBase();
        return base ? json(res, 200, slackManifest({ base })) : json(res, 409, { error: 'open this drive at its https address once, or set MARBLE_DRIVE_PUBLIC_URL, so Slack has an address to call' });
      }

      // Publish (server/git.js): a folder that is its own git repository,
      // committed and pushed. Owner-only like every /drive route, and a
      // change that leaves the machine, so it also has to come from the
      // Drive's own page — an Origin is required, not just tolerated.
      if (route === '/drive/git' && req.method === 'GET') {
        if (!git) return text(res, 404, 'not found');
        return json(res, 200, await git.status(url.searchParams.get('path') ?? '', { fetch: url.searchParams.get('fetch') === '1' }));
      }
      if (route === '/drive/git/publish' && req.method === 'POST') {
        if (!git) return text(res, 404, 'not found');
        if (!req.headers.origin || !sameOrigin(req)) {
          return json(res, 403, { error: "publishing acts only for the Drive's own page" });
        }
        const body = await readJson(req, 4096);
        const folder = parsePath(body.path, { allowRoot: false });
        // Every write already queued for a document in the folder lands
        // before anything is committed, so a publish never takes half a save.
        await Promise.all([...queues].filter(([docPath]) => isInside(docPath, folder)).map(([, queued]) => queued));
        return json(res, 200, await git.publish(folder, { message: body.message }));
      }

      // ------------------------------------------------- the phone's notices

      if (route === '/drive/notices' && req.method === 'GET') {
        return json(res, 200, {
          notices: await notices.list({ since: url.searchParams.get('since'), limit: url.searchParams.get('limit') }),
          pushing: notices.pushing,
        });
      }

      if (route === '/drive/push/devices' && req.method === 'GET') {
        return json(res, 200, { devices: await notices.devices(), pushing: notices.pushing });
      }

      if (route === '/drive/push/devices' && req.method === 'POST') {
        const body = await readJson(req, 4096);
        try {
          return json(res, 200, await notices.register(body ?? {}));
        } catch (err) {
          return json(res, 400, { error: err.message });
        }
      }

      // A Live Activity the phone started for a conversation, and its token.
      if (route === '/drive/push/live' && req.method === 'POST') {
        const body = await readJson(req, 4096);
        try {
          return json(res, 200, await liveActivities.register(body ?? {}));
        } catch (err) {
          return json(res, 400, { error: err.message });
        }
      }

      // The phone's boards: the agents' (the Lock Screen's one Live
      // Activity, the Agents widgets) and the drive's (the Drive widget).
      if (route === '/drive/glance/agents' && req.method === 'GET') {
        return json(res, 200, await glance.agents({ fresh: url.searchParams.get('fresh') === '1' }));
      }

      if (route === '/drive/glance/drive' && req.method === 'GET') {
        const wait = Math.max(0, Math.min(20_000, Number(url.searchParams.get('wait')) || 0));
        return json(res, 200, await glance.drive({ wait }));
      }

      // The projects the phone last compiled (its Projects tab), for the drive's board.
      if (route === '/drive/glance/projects' && req.method === 'POST') {
        const body = await readJson(req, 16_384);
        const items = (Array.isArray(body?.items) ? body.items : []).slice(0, 12).map((p) => ({
          t: String(p?.t ?? '').slice(0, 60),
          state: String(p?.state ?? 'moving').slice(0, 16),
          ...(Number.isFinite(p?.f) ? { f: Math.max(0, Math.min(1, p.f)) } : {}),
          ...(p?.next ? { next: String(p.next).slice(0, 80) } : {}),
        })).filter((p) => p.t);
        await fsp.mkdir(path.dirname(glanceFile), { recursive: true });
        await fsp.writeFile(glanceFile, `${JSON.stringify({ at: Date.now(), items }, null, 1)}\n`);
        return json(res, 200, { ok: true, items: items.length });
      }

      // The team the phone follows, and its game as the Lock Screen draws it.
      if (route === '/drive/glance/game' && req.method === 'GET') {
        return json(res, 200, await games.answer());
      }

      if (route === '/drive/glance/game' && req.method === 'POST') {
        const body = await readJson(req, 1024);
        try {
          return json(res, 200, await games.setFollow(body?.follow ?? null));
        } catch (err) {
          return json(res, 400, { error: err.message });
        }
      }

      if (route === '/drive/push/live/off' && req.method === 'POST') {
        const body = await readJson(req, 4096);
        return json(res, 200, { removed: await liveActivities.unregister(body?.token) });
      }

      if (route === '/drive/push/devices/off' && req.method === 'POST') {
        const body = await readJson(req, 4096);
        return json(res, 200, { removed: await notices.unregister(body?.token) });
      }

      // The day's page, read for the app's Today (server/day.js).
      if (route === '/drive/day' && req.method === 'GET') {
        const day = await theDay();
        // Whether the day's run is writing it now, and when it runs: what a
        // phone says while yesterday's page is still the newest.
        const writing = agents
          ? (await agents.store.conversations().catch(() => [])).some((c) => c.title === DAY_TITLE && c.running)
          : false;
        return json(res, 200, { day, path: day?.path ?? (await dayPath()), at: config.dayAt ?? null, zone: config.dayZone ?? null, writing });
      }

      // A row on the day's page ticked or unticked from the phone: the same
      // op the page's own check files (data-done on the row), and nothing
      // else, so this cannot be used to change any other part of the page.
      if (route === '/drive/day/tick' && req.method === 'POST') {
        const body = await readJson(req, 4096);
        const day = await theDay();
        if (!day) return json(res, 404, { error: 'this drive has no day page' });
        const row = [...day.focus, ...day.todos].find((r) => r.id && r.id === String(body?.id ?? ''));
        if (!row) return json(res, 404, { error: 'that is not a row on the day’s page' });
        const done = Boolean(body?.done);
        if (row.done !== done) {
          await writeOps(day.path, [{ type: 'setAttr', id: row.id, name: 'data-done', value: done ? '' : null }], { client: 'app' });
        }
        return json(res, 200, { id: row.id, done });
      }

      if (route === '/drive/settings' && req.method === 'GET') {
        const [settings, { seeded }] = await Promise.all([readSettings(), readManifest(store.marbleDir), home.find()]);
        // `seeded`: the pages the host itself put here, where they are now, so
        // a page can tell them from the person's own wherever they are kept.
        // An app whose page is gone is left out; its mark comes with it.
        const apps = (await Promise.all(settings.apps.map(async (app) => {
          const info = await store.stat(app.path).catch(() => null);
          return info && { ...app, icon: info.icon ?? null };
        }))).filter(Boolean);
        return json(res, 200, { ...settings, apps, home: home.now, seeded });
      }

      // Which pages the Apps button opens. `on` false takes one out; `before`
      // puts it ahead of another. The page has to be there to be put in.
      if (route === '/drive/apps' && req.method === 'POST') {
        const body = await readJson(req, config.maxBodyBytes);
        const at = parsePath(body.path ?? '', { allowRoot: false });
        const on = body.on !== false;
        const info = on ? await store.stat(at) : null;
        if (on && !info) return json(res, 404, { error: `no document "${at}"` });
        await updateDriveSettings(store.marbleDir, (raw) => {
          const was = Array.isArray(raw.apps) ? raw.apps : [];
          const same = (entry, p) => (typeof entry === 'string' ? entry : entry?.path) === p;
          const mine = was.find((entry) => same(entry, at)) ?? { path: at, name: splitPath(at).name };
          const apps = was.filter((entry) => !same(entry, at));
          if (on) {
            const before = typeof body.before === 'string' ? apps.findIndex((entry) => same(entry, body.before)) : -1;
            const place = before >= 0 ? before : was.findIndex((entry) => same(entry, at));
            apps.splice(place >= 0 ? place : apps.length, 0, mine);
          }
          return { ...raw, apps };
        });
        const settings = await readSettings();
        channels.toDrive('settings', {});
        return json(res, 200, { ok: true, apps: settings.apps });
      }

      if (route === '/drive/tree' && req.method === 'GET') {
        return answerTree(res, {
          folder: parsePath(url.searchParams.get('folder') ?? ''),
          files: url.searchParams.get('files') !== '0',
          since: url.searchParams.get('since'),
        });
      }

      if (route === '/drive/new' && req.method === 'POST') {
        const body = await readJson(req, config.maxBodyBytes);
        const docPath = await freePath(parsePath(body.path, { allowRoot: false }));
        // A new document wears its own mark from the start: one point in the
        // drive's space, picked by the path it is about to have. A copy keeps
        // the one it was copied with, because it is a copy.
        const source = body.from
          ? await buildStarter(body.from, { name: splitPath(docPath).name, mark: await markFor(store, docPath, body.from) })
          : await copyOf(body.copy, docPath);
        await putDocument(docPath, source, { label: 'created', client: body.client ?? null });
        return json(res, 200, { ok: true, path: docPath, href: `/a/${encodeURIComponent(docPath)}` });
      }

      // A document arriving from outside the drive — dropped onto the page, or
      // posted by anything else that has one. Deliberately shaped like `/ops`
      // rather than like the other drive verbs: the body is the document, not
      // JSON with a document inside it, so a 4 MB file is 4 MB on the wire
      // instead of a JSON string quoting every byte of it.
      //
      // Where it lands is two strings — the folder, and the name the file had
      // on the other machine — because those are the two things a drop knows.
      // Both are sanitised rather than refused: `Q3 Résumé (final).mrbl` is an
      // ordinary filename and three separate refusals in this repo's grammar.
      if (route === '/drive/upload' && req.method === 'POST') {
        const folder = parsePath(safePath(url.searchParams.get('folder') ?? ''));
        const name = safeSegment(withoutDocExt(url.searchParams.get('name') ?? ''));
        const client = url.searchParams.get('client');
        const source = (await readBody(req, config.maxBodyBytes)).toString('utf8');

        const verdict = inspect(name, source);
        if (verdict.error) {
          // A web page somebody saved is not a document of this drive's, and
          // is still a file worth keeping: it lands as the .html it is, and
          // opens on the viewer.
          const page = /\.(html?)$/i.exec(url.searchParams.get('name') ?? '');
          if (!page) return json(res, 400, verdict);
          const put = await store.putFile(await freeFilePath(joinPath(folder, `${name}.${page[1].toLowerCase()}`)), Readable.from([source]), { limit: config.maxFileBytes });
          channels.toDrive('created', { path: put.path, kind: 'file' }, { except: client });
          return json(res, 200, { ok: true, kind: 'file', path: put.path, href: `/drive/file?path=${encodeURIComponent(put.path)}`, bytes: put.bytes, warnings: [] });
        }

        const docPath = await freePath(joinPath(folder, name));
        await putDocument(docPath, source, { label: 'uploaded', client });
        return json(res, 200, {
          ok: true,
          path: docPath,
          href: `/a/${encodeURIComponent(docPath)}`,
          bytes: bytesOf(source),
          warnings: verdict.warnings,
        });
      }

      // A file that is not a document, arriving the same way — the mp3 dropped
      // into the folder beside the mashup that plays it. The body is the bytes
      // and is streamed to disk as it comes, so it has its own ceiling rather
      // than the one sized for documents held in memory. A document never comes
      // in through here: the page sends those to `/drive/upload`, and a .mrbl
      // that arrives anyway is refused. An .html sent here is a web page kept
      // as a file (what an archive held, a saved page), and opens on the viewer.
      if (route === '/drive/upload-file' && req.method === 'POST') {
        const folder = parsePath(safePath(url.searchParams.get('folder') ?? ''));
        const name = cleanFileName(url.searchParams.get('name') ?? '');
        // A size the client declares is checked before a byte is read: above
        // the cap, or more than the disk has room for, is refused now.
        const declared = Number(req.headers['content-length']);
        if (Number.isSafeInteger(declared)) await uploads.room(declared);
        const filePath = await freeFilePath(joinPath(folder, name));
        // Silence, not length, ends an upload (the server has no whole-request
        // deadline, see below). Cutting the socket fails the pipe, and putFile
        // takes its half-written part away.
        req.setTimeout(config.uploadIdleSeconds * 1000, () => req.destroy(new Error('the upload stopped sending')));
        const put = await store.putFile(filePath, req, { limit: config.maxFileBytes });
        channels.toDrive('created', { path: put.path, kind: 'file' }, { except: url.searchParams.get('client') });
        return json(res, 200, {
          ok: true,
          path: put.path,
          href: `/drive/file?path=${encodeURIComponent(put.path)}`,
          bytes: put.bytes,
        });
      }

      // A PowerPoint in the drive, made into a deck of the drive's own beside it
      // (server/pptx.js). The Drive sends a dropped .pptx here once it has
      // landed as a file, so a big deck goes up the way any big file does, and
      // one that cannot be read is left as the file it came in as. Its pictures
      // and clips go to the blob store rather than into the document, the way
      // `extract` would move them, except for the small ones a fetch costs more
      // than. Once the deck is written the PowerPoint goes to the Trash, where
      // it can be got back; `keep` leaves it where it was.
      if (route === '/drive/slides-from' && req.method === 'POST') {
        const body = await readJson(req, config.maxBodyBytes);
        const file = await store.readRaw(body.path ?? '');
        if (!file) return json(res, 404, { error: `no file "${body.path}"` });
        if (!POWERPOINT.test(file.name)) return json(res, 400, { error: `"${file.name}" is not a PowerPoint file` });
        const { parent } = splitPath(file.path);
        const docPath = await freePath(joinPath(parent, safeSegment(file.name.replace(/\.[^.]+$/, ''))));
        const putBlob = async (bytes, type) => {
          if (bytes.length < 16 * 1024) return `src="data:${type};base64,${bytes.toString('base64')}"`;
          const { hash } = await store.blobs.put(bytes, { type });
          return `data-marble-blob="${hash}" data-marble-type="${type}" src="${PLACEHOLDER}"`;
        };
        const deck = await pptxToDeck(file.at, {
          starter: await buildStarter('slides', { name: splitPath(docPath).name, mark: await markFor(store, docPath, 'slides') }),
          fileName: file.name,
          putBlob,
        });
        await putDocument(docPath, deck.source, { label: 'imported', client: body.client ?? null });
        if (!body.keep) channels.toDrive('trashed', await store.trash(file.path), { except: body.client ?? null });
        return json(res, 200, {
          ok: true,
          path: docPath,
          href: `/a/${encodeURIComponent(docPath)}`,
          slides: deck.slides,
          missing: deck.missing,
          hidden: deck.hidden,
        });
      }

      // The same deck without keeping it, for looking at a PowerPoint that is
      // staying a PowerPoint (runtime/viewers/documents.js draws its slides).
      if (route === '/drive/slides-preview' && req.method === 'GET') {
        if (visit) return json(res, 404, { error: 'not found' });
        const file = await store.readRaw(url.searchParams.get('path') ?? '');
        if (!file || !POWERPOINT.test(file.name)) return json(res, 404, { error: 'no PowerPoint file there' });
        const deck = await pptxToDeck(file.at, { starter: await buildStarter('slides', { name: file.name }), fileName: file.name });
        return json(res, 200, { source: deck.source, slides: deck.slides, missing: deck.missing, hidden: deck.hidden });
      }

      // A film or a sound no browser plays, made into one it does
      // (server/convert.js). POST asks for it and says how far it is; once it
      // is ready GET serves it, seekable like any other.
      if (route === '/drive/convert' && (req.method === 'POST' || req.method === 'GET')) {
        if (visit) return json(res, 404, { error: 'not found' });
        const file = await store.readRaw(url.searchParams.get('path') ?? '');
        if (!file) return json(res, 404, { error: 'no file there' });
        if (req.method === 'POST') return json(res, 200, await converter.ask(file));
        const made = await converter.ready(file);
        return made ? sendFile(req, res, made) : json(res, 404, { error: 'not converted yet' });
      }

      if (route === '/drive/mkdir' && req.method === 'POST') {
        const body = await readJson(req, config.maxBodyBytes);
        const made = await store.mkdir(body.path);
        channels.toDrive('created', { path: made.path, kind: 'folder' });
        return json(res, 200, { ok: true, ...made });
      }

      if (route === '/drive/move' && req.method === 'POST') {
        const body = await readJson(req, config.maxBodyBytes);
        const moved = await moveDocument(body.from, body.to);
        return json(res, 200, { ok: true, ...moved });
      }

      if (route === '/drive/trash' && req.method === 'POST') {
        const body = await readJson(req, config.maxBodyBytes);
        const entry = await store.trash(body.path);
        lastKnown.delete(entry.path);
        channels.toDrive('trashed', entry);
        return json(res, 200, { ok: true, ...entry });
      }

      if (route === '/drive/storage' && req.method === 'GET') {
        return json(res, 200, await storage.read({ fresh: url.searchParams.get('fresh') === '1' }));
      }

      if (route === '/drive/trash' && req.method === 'GET') {
        return json(res, 200, await store.listTrash());
      }

      if (route === '/drive/untrash' && req.method === 'POST') {
        const body = await readJson(req, config.maxBodyBytes);
        const entry = await store.untrash(body.id, { to: body.to ?? null });
        channels.toDrive('restored', entry);
        return json(res, 200, { ok: true, ...entry });
      }

      // A file in the drive that is not a document — the bibliography beside
      // the paper, the cover image, the JSON a script reads. The Drive lists
      // these quietly rather than hiding them, and a thing you can see and
      // cannot open is worse than one you cannot see.
      if (route === '/drive/file' && req.method === 'GET') {
        const file = await fileAt(url.searchParams.get('path') ?? '');
        if (!file) return text(res, 404, `no file "${url.searchParams.get('path')}"`);
        // The owner opening a file gets it drawn as what it is, on the viewer;
        // a page reading it still gets the bytes.
        if (!visit && wantsViewer(req, url)) {
          return send(res, 302, '', { Location: viewerHref(file.path), 'Cache-Control': 'no-store' });
        }
        return sendFile(req, res, file);
      }

      // The viewer for a file (server/file-view.js): the owner's, never a
      // share link's.
      if (route.startsWith('/view/') && req.method === 'GET') {
        if (visit) return text(res, 404, 'not found');
        let asked;
        try {
          asked = decodeURIComponent(route.slice('/view/'.length));
        } catch {
          return text(res, 400, 'that address is not a path');
        }
        const file = await fileAt(asked);
        if (!file) return text(res, 404, `no file "${asked}"`);
        const view = await viewOf(file);
        const nonce = crypto.randomBytes(16).toString('base64');
        const page = viewerPage({
          file,
          view,
          runtimeUrl,
          home: home.now,
          nonce,
          editable: isText(view) && file.bytes <= EDIT_MAX,
          site: view === 'html' || view === 'md' ? await siteLinks.link(file.path) : null,
          converts: await converter.can(file),
        });
        return html(res, 200, page, viewerHeaders(nonce));
      }

      // A fresh address for an HTML file's sandbox (and a Markdown file's
      // pictures), for a viewer left open past its link's twelve hours and
      // for the Drive's own previews.
      if (route === '/drive/site-href' && req.method === 'GET') {
        if (visit) return json(res, 404, { error: 'not found' });
        const file = await fileAt(url.searchParams.get('path') ?? '');
        if (!file || !['html', 'md'].includes(await viewOf(file))) return json(res, 404, { error: 'no HTML or Markdown file there' });
        return json(res, 200, { href: await siteLinks.href(file.path), ...(await siteLinks.link(file.path)) });
      }

      // An edit from the viewer, written over the file — if the file is still
      // the version the viewer read (`was`); otherwise 409 and what it is now.
      if (route === '/drive/file/save' && req.method === 'POST') {
        if (visit) return json(res, 404, { error: 'not found' });
        const body = await readJson(req, EDIT_MAX * 2 + 4096);
        if (typeof body.path !== 'string' || typeof body.text !== 'string') {
          return json(res, 400, { error: 'a save needs a path and the text' });
        }
        const file = await store.readRaw(body.path);
        if (!file) return json(res, 404, { error: `no file "${body.path}"` });
        if (!isText(await viewOf(file))) return json(res, 422, { error: 'only files that are text are edited here' });
        if (Buffer.byteLength(body.text) > EDIT_MAX) return json(res, 413, { error: 'that is too large to save from here' });
        try {
          const saved = await store.replaceFile(file.path, body.text, { was: typeof body.was === 'string' ? body.was : null });
          return json(res, 200, { ok: true, ...saved });
        } catch (err) {
          if (err.status === 409) return json(res, 409, { error: err.message, version: err.version });
          throw err;
        }
      }

      // A picture of a file, for the tile it sits in: a PDF's first page, a
      // slide, a photo the browser cannot decode. Made by the system's own
      // thumbnailer and kept; a 404 means "draw it yourself", which is always
      // allowed. Cacheable, because the address names the file's version.
      if (route === '/drive/thumb' && req.method === 'GET') {
        // A document's is drawn from its page. The first one takes a moment,
        // and a browser has six connections to spend on all of them: past
        // `DOC_PICTURE_WAIT` this one is let go, and is there the next time.
        const asked = url.searchParams.get('path') ?? '';
        if (asked.endsWith('.mrbl')) {
          const doc = asked.slice(0, -'.mrbl'.length);
          const info = docPictures ? (await store.stat(doc)) ?? (await store.stat((await moves.resolve(doc, (p) => store.has(p))) ?? doc)) : null;
          const drawn = info && (await Promise.race([docPictures.get(info.path, info), new Promise((ok) => setTimeout(ok, DOC_PICTURE_WAIT, null).unref())]));
          const page = drawn && (await fsp.readFile(drawn).catch(() => null));
          if (!page) return text(res, 404, 'no picture of that document yet');
          return send(res, 200, page, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff' });
        }
        const file = await fileAt(url.searchParams.get('path') ?? '');
        if (!file) return text(res, 404, `no file "${url.searchParams.get('path')}"`);
        const made = await thumbs.get(file, url.searchParams.get('w'));
        if (!made) return text(res, 404, `no picture of "${file.name}"`);
        const bytes = await fsp.readFile(made);
        return send(res, 200, bytes, {
          'Content-Type': made.endsWith('.webp') ? 'image/webp' : 'image/png',
          'Cache-Control': 'private, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        });
      }

      // ------------------------------------------------------- upload sessions
      //
      // A big file, in chunks (server/uploads.js). Start, send each chunk at
      // the offset the host has, finish; a chunk that lands in the wrong
      // place is a 409 that says where the host is, so a retry never
      // duplicates a byte and a reload can carry on.
      if (route === '/drive/uploads' && req.method === 'POST') {
        const body = await readJson(req, 64 * 1024);
        return json(res, 200, await uploads.start(body));
      }
      const session = /^\/drive\/uploads\/([^/]+)(\/finish)?$/.exec(route);
      if (session) {
        const [, id, finishing] = session;
        if (finishing && req.method === 'POST') {
          const put = await uploads.finish(id);
          channels.toDrive('created', { path: put.path, kind: 'file' }, { except: url.searchParams.get('client') });
          return json(res, 200, {
            ok: true,
            path: put.path,
            href: `/drive/file?path=${encodeURIComponent(put.path)}`,
            bytes: put.bytes,
          });
        }
        if (!finishing && req.method === 'PUT') {
          req.setTimeout(config.uploadIdleSeconds * 1000, () => req.destroy(new Error('the upload stopped sending')));
          try {
            return json(res, 200, await uploads.append(id, url.searchParams.get('offset'), req));
          } catch (err) {
            if (err.status === 409) return json(res, 409, { error: err.message, received: err.received });
            throw err;
          }
        }
        if (!finishing && req.method === 'GET') return json(res, 200, await uploads.status(id));
        if (!finishing && req.method === 'DELETE') return json(res, 200, await uploads.cancel(id));
      }

      // A picture the page drew, because this host could not: the first page
      // of a PDF, a frame of a video. Kept beside QuickLook's, for this version
      // of the file, and served before QuickLook is asked. Small PNG or WebP
      // only (server/thumbs.js).
      if (route === '/drive/thumb' && req.method === 'PUT') {
        const file = await store.readRaw(url.searchParams.get('path') ?? '');
        if (!file) return text(res, 404, `no file "${url.searchParams.get('path')}"`);
        await thumbs.put(file, await readBody(req, DRAWN_MAX_BYTES));
        return json(res, 200, { ok: true });
      }

      // ---------------------------------------------------------------- stems

      // A song, split on this machine into its voice and its band, the pair
      // written beside it (server/stems). Asking answers at once with a job;
      // the page watches it by asking again.
      if (route === '/stems' && req.method === 'GET') {
        const folder = url.searchParams.has('folder') ? parsePath(url.searchParams.get('folder') ?? '') : null;
        return json(res, 200, stems.list({ folder }));
      }

      if (route === '/stems/split' && req.method === 'POST') {
        const body = await readJson(req, config.maxBodyBytes);
        const job = await stems.split(body.path ?? '');
        keepAwake.nudge();
        return json(res, 200, { ok: true, job });
      }

      if (route === '/stems/cancel' && req.method === 'POST') {
        const body = await readJson(req, config.maxBodyBytes);
        const job = stems.cancel(body.id ?? '');
        if (!job) return json(res, 404, { error: 'no such job' });
        return json(res, 200, { ok: true, job });
      }

      // ---------------------------------------------------------------- blobs

      if (route.startsWith('/blob/') && req.method === 'GET') {
        const blob = await store.blobs.get(route.slice('/blob/'.length));
        if (!blob) return text(res, 404, 'no such blob');
        // Content-addressed, so the bytes behind a hash never change and this is
        // the one thing in the whole host that is safe to cache forever; private,
        // as it sits behind the gate and no shared cache may keep it.
        const headers = {
          'Content-Type': blob.type,
          'Cache-Control': 'private, max-age=31536000, immutable',
          // A blob is whatever type its uploader said. Never let a browser
          // decide it is a page instead.
          'X-Content-Type-Options': 'nosniff',
          'Accept-Ranges': 'bytes',
        };
        // A clip brought in with a deck is played by seeking into it.
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
        if (range && (range[1] || range[2])) {
          const size = blob.data.length;
          const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
          const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
          if (start >= size || start > end) return send(res, 416, '', { ...headers, 'Content-Range': `bytes */${size}` });
          return send(res, 206, blob.data.subarray(start, end + 1), { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}` });
        }
        return send(res, 200, blob.data, headers);
      }

      if (route === '/blob' && req.method === 'POST') {
        const bytes = await readBody(req, config.maxBlobBytes);
        const put = await store.blobs.put(bytes, { type: req.headers['content-type'] });
        return json(res, 200, { ok: true, ...put, href: `/blob/${put.hash}` });
      }

      if (route === '/drive/extract' && req.method === 'POST') {
        const body = await readJson(req, config.maxBodyBytes);
        const docPath = parsePath(body.path, { allowRoot: false });
        const source = await store.read(docPath);
        if (source === null) return json(res, 404, { error: `no document "${docPath}"` });

        const result = await extract(source, store.blobs, { min: body.min ?? undefined });
        if (!result.extracted.length) return json(res, 200, { ok: true, extracted: 0, bytes: bytesOf(source) });
        await putDocument(docPath, result.source, { label: 'extract', event: 'changed' });
        return json(res, 200, {
          ok: true,
          extracted: result.extracted.length,
          was: bytesOf(source),
          bytes: bytesOf(result.source),
        });
      }

      // The escape hatch that makes blobs safe to take: any document, back to
      // one self-contained file you can hand to somebody.
      if (route === '/drive/download' && req.method === 'GET') {
        const docPath = parsePath(url.searchParams.get('path'), { allowRoot: false });
        const source = await store.read(docPath);
        if (source === null) return text(res, 404, `no document "${docPath}"`);
        // Whole means as it is served, glass marble swapped for the flat one
        // included, and a DPML document's kit put in when it leans on the
        // host's (server/dpml.js); `flatten=0` is the bytes on disk, exactly.
        const whole = url.searchParams.get('flatten') === '0'
          ? { source, inlined: 0 }
          : await flatten(withDpmlCopy(refreshed(source)), store.blobs);
        const { name } = splitPath(docPath);
        return send(res, 200, whole.source, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Disposition': `attachment; filename="${name}.mrbl"`,
          'X-Marble-Blobs-Inlined': String(whole.inlined),
        });
      }

      // The same, for the whole drive: one zip of every document, flattened,
      // and every file, to take away (server/export.js). The door's account
      // page links here as Download my drive. Sent as it is made, so a big
      // drive never sits in memory.
      if (route === '/drive/export.zip' && req.method === 'GET') {
        const name = exportName({ doorName: config.doorName, root: config.root });
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': attachment(`${name}.zip`),
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        try {
          const entries = exportEntries({ root: config.root, blobs: store.blobs, top: name });
          await pipeline(Readable.from(zipStream(entries), { objectMode: false, highWaterMark: 1 << 18 }), res);
        } catch (err) {
          // Half a zip must not pass for a whole one: the connection is cut,
          // and the browser says the download failed. Someone who closed the
          // tab is not a failure worth a line.
          if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') log.error(`[drive] the export stopped: ${err.message}`);
          res.destroy();
        }
        return;
      }

      if (route === '/drive/weigh' && req.method === 'GET') {
        const docPath = parsePath(url.searchParams.get('path'), { allowRoot: false });
        const source = await store.read(docPath);
        if (source === null) return json(res, 404, { error: `no document "${docPath}"` });
        return json(res, 200, weigh(docPath, source));
      }

      if (req.method === 'GET') {
        const beside = await besideReferrer(req, route);
        if (beside) return sendFile(req, res, beside);
      }

      return text(res, 404, 'not found');
    } catch (err) {
      if (!(err instanceof PathError)) log.error(`[drive] ${req.method} ${route} — ${err.message}`);
      // A refusal explains itself; a crash needs the stack to be found.
      if (!(err instanceof PathError) && !err.status && err.stack) log.error(err.stack);
      if (res.headersSent) return res.end();
      return json(res, err.status ?? 400, {
        error: err.message,
        ...(err.hint ? { hint: err.hint } : {}),
      });
    }
  });

  // One WebSocket per tab carrying every stream it opens (server/socket.js).
  // Each stream on it is served by this same handler, with the upgrade
  // request's cookies and auth, so the gate, share links and the idle sweep
  // apply to it exactly as to an EventSource.
  const handleRequest = server.listeners('request')[0];
  const sockets = createSocketHub({
    handle: handleRequest,
    authorize: socketAllowed,
    log,
  });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    sockets.upgrade(req, socket, head).catch((err) => {
      log.error(`[drive] upgrade failed: ${err.message}`);
      socket.destroy();
    });
  });

  /** May this upgrade open a socket? The same people who may open a stream:
   *  the owner (the gate's cookie or bearer, the door's pass), or someone
   *  holding a share link that reads a page. And only from this drive's own
   *  pages: a browser sends cookies with a WebSocket from any site. */
  async function socketAllowed(req) {
    if (!fromOwnPage(req)) return { status: 403, error: 'a socket has to come from this drive’s own pages' };
    if (isOwner(req)) return { ok: true };
    const grants = await shares.visitor(req);
    if (grants) {
      const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
      const asked = await visitorMay(req, url, url.pathname, grants);
      if (asked?.ok) return { ok: true };
      return { status: 403, error: asked?.error ?? 'a shared link opens one page, not the drive' };
    }
    return { status: 401, error: 'this drive is closed' };
  }

  // Node's default gives a whole request five minutes, which capped a dropped
  // file at what the link could carry in five minutes — ~600 MB at 2 MB/s,
  // whatever MARBLE_DRIVE_MAX_FILE said. The deadline cannot be lifted for one
  // route, so it is lifted here and the upload route times silence instead.
  // Headers still have to arrive within `headersTimeout`.
  server.requestTimeout = 0;

  if (!agentsWhy) {
    agents = await createAgents({
      config,
      store,
      // Build mode's History reads who wrote what (server/build/history.js).
      oplog,
      // A document's bytes with the version they are: what an agent reads
      // is what its edits are made on.
      snapshot,
      awake,
      progress,
      streams,
      onActivity: () => keepAwake.nudge(),
      // Turns ending and asks opening become the phone's notices.
      taps: phoneTaps,
      writeOps,
      createDocument,
      restore: restoreDocument,
      // What a build needs beyond a turn (server/build): to put a checkpoint
      // back, and to name and file the app it made.
      putDocument: (docPath, source, options) => putDocument(docPath, source, options),
      moveDocument: (from, to) => moveDocument(from, to),
      // Where a document is now, for words aimed at where it was.
      whereNow: async (docPath) => ((await store.has(docPath)) ? docPath : (await moves.resolve(docPath, (p) => store.has(p))) ?? docPath),
      freePath: (wanted) => freePath(wanted),
      // What a page needs inside it when the iPhone app draws it (server/agent/phone-page.js).
      pageRuntimes: { records: RUNTIME['marble-records.js'], kit: RUNTIME['page-kit.js'] },
      // Who draws an ended build's summary, when not the host's own drawer (a test).
      drawSummary,
      // An agent's turn ending is the end of its claim on what it touched. Kept
      // for the life of the process, a turn's touches forked every later edit
      // near them — the person against an agent that finished an hour ago.
      forgetWriter: (client) => sessionTouched.forget?.(client),
      // Where the bridge calls back: this server, at the address it is bound
      // to, whatever port it ended up on (callbackOrigin).
      origin: () => callbackOrigin(server.address()),
      // An agent's browser is a fresh Chromium, and this host's own gate would
      // turn it away from the drive it is working on. A pass is the gate's own
      // cookie, good for a day, planted for this host only (server/agent/browser.js).
      // Under the plain name: the browser opens the drive at http://127.0.0.1
      // (or the drive's own loopback address on the PC), where that is the
      // name the gate reads (server/gate.js).
      browserPass: gate.open ? null : () => `${gate.cookieName}=${gate.issue(24 * 60 * 60 * 1000)}`,
      providers: agentProviders ?? null,
      log,
      usage,
      usageHistory,
      sandbox: agentSandbox ?? null,
      onLook: (docPath, ids, client, extra = {}) => {
        if (!client) return;
        // Every field a caller hands in rides along — the v5 presence fields
        // (parts, kind, count, step, total, reach, turn, stage, prompt,
        // done…) included — except `client` and `ids`, this look's own.
        const frame = lookFrame(client, ids, extra);
        rememberLook(docPath, frame);
        channels.toPresence(docPath, frame);
      },
    }).catch((err) => {
      if (err.code !== 'EAGENTSHELD') throw err;
      agentsWhy = err.message;
      return null;
    });
    // Every summary and ask the agents publish moves the phone's boards.
    agents?.hub.watch?.((summary, event) => glance.hear(summary, event));
  }

  if (config.connector) {
    const why = config.multiTenant
      ? 'this host is shared by many'
      : gate.open && !door.configured
        ? 'this drive has no passphrase or sign-in, so anyone could let an app in'
        : null;
    if (why) log.info?.(`[connector] off: ${why}`);
    else {
      connector = createConnectorRoutes({
        grants: createGrants({ dir: store.marbleDir }),
        mcp: createMcp({ agents, read: agents ? agents.read : () => ({ error: 'reading needs agents on this host' }), hasDocument: (docPath) => store.has(docPath), log }),
        publicUrl: config.publicUrl,
        isOwner,
        signInAt,
        log,
      });
      log.info?.(`[connector] on at /mcp${agents ? '' : ' (agents off: no chats, and no reading)'}`);
    }
  }

  if (agents) {
    daily = createDaily({
      at: config.dayAt,
      zone: config.dayZone,
      prompt: config.dayPrompt,
      target: config.dayTarget,
      start: agents.startRun,
      conversations: async () => [
        ...(await agents.store.conversations()),
        ...(await agents.store.conversations({ archived: true })),
      ],
      log,
    });
    if (config.alive !== false) {
      alive = createAlive({
        store,
        zone: config.dayZone,
        start: agents.startRun,
        conversations: async () => [
          ...(await agents.store.conversations()),
          ...(await agents.store.conversations({ archived: true })),
        ],
        log,
      });
    }
  }

  const consoleWhy = consoleAllowed(config);
  if (consoleWhy.ok) {
    consoleApp = await createConsole({ config, store, streams, ledger, log, json, readJson, text });
  } else if (config.console) {
    log.error?.(`[console] not started: ${consoleWhy.why}`);
  }
  const gitWhy = gitAllowed(config);
  if (gitWhy.ok) git = createGit({ root: config.root });
  else if (config.git) log.error?.(`[git] publishing is off: ${gitWhy.why}`);

  // ------------------------------------------------------------------ helpers

  /** What a share link may ask for: its document's page, stream, presence and
   *  (by level) ops; the runtime that page loads; the blobs that page names;
   *  the files in folders it names as going with it.
   *  Everything else belongs to the drive and is refused before any route
   *  runs, so a route added later is the owner's until it is listed here.
   *  `{ ok, grant }` with the grant for the document the request is about. */
  async function visitorMay(req, url, route, grants) {
    const { method } = req;
    const grantFor = (docPath) => (grants.has(docPath) ? { ...grants.get(docPath), path: docPath } : null);
    // A version somebody keeps of a document is asked for as `name~id`, and is
    // the document's to allow. Its id goes to nobody but them (server/together.js).
    const named = (raw) => {
      try {
        return documentOf(parseKey(raw));
      } catch {
        return null;
      }
    };
    // The carrier's tab id, and nothing that could pass for an agent's.
    const client = url.searchParams.get('client');
    if (client !== null && !/^[a-z0-9]{1,16}$/i.test(client)) return { error: 'that is not a tab' };

    if (route.startsWith('/runtime/') && method === 'GET') return { ok: true, grant: null };
    // The tab's one socket (server/socket.js): every stream on it is asked
    // for as itself, through this same list, so a link that may read nothing
    // but the page hears nothing else over it.
    if (route === '/sync/ws' && method === 'GET' && [...grants.values()].some((g) => g.role !== 'drop')) return { ok: true, grant: null };
    if (route === '/tab/alive' && method === 'POST') return { ok: true, grant: null };

    if (route.startsWith('/a/') && method === 'GET') {
      const docPath = named(decodeURIComponent(route.slice(3)));
      const grant = docPath && grantFor(docPath);
      if (grant?.role === 'drop') return { addOnly: true, error: 'This link can only add to the page' };
      if (grant) return { ok: true, grant };
      // A page that moved after the link was opened: the link moved with it.
      const went = docPath && (await moves.resolve(docPath, (p) => grants.has(p)));
      if (went) return { redirect: `/a/${encodeURIComponent(went)}${url.search}` };
      return null;
    }

    const docPath = named(url.searchParams.get('app'));
    const grant = docPath && grantFor(docPath);
    // An add-only link files ops and nothing else: no page, no stream, no
    // presence, no blobs. What others added stays the owner's to read.
    if (grant?.role === 'drop') {
      if (route === '/ops' && method === 'POST') return { ok: true, grant };
      return { error: 'This link can only add to the page' };
    }
    if (route === '/events' && grant && !url.searchParams.get('drive')) return { ok: true, grant };
    // Catch-up for a page that missed frames: what the stream would have said.
    if (route === '/ops' && grant && method === 'GET') return { ok: true, grant };
    // A version of their own, for somebody who may change the page.
    if (route === '/together' && grant) {
      if (method === 'GET') return { ok: true, grant };
      if (method === 'POST') return RANK[grant.role] < RANK.edit ? { error: 'This link can only read the page' } : { ok: true, grant };
    }
    // The document as everybody has it, to see a version of their own against.
    if (route === '/source' && grant && method === 'GET' && RANK[grant.role] >= RANK.edit) return { ok: true, grant };
    if (route === '/presence' && grant && (method === 'GET' || method === 'POST')) return { ok: true, grant };
    if (route === '/ops' && grant && method === 'POST') {
      if (RANK[grant.role] < RANK.edit) return { error: 'This link can only read the page' };
      return { ok: true, grant };
    }

    // A file in a folder the page names as going with it (server/share-files.js).
    if (route === '/drive/file' && method === 'GET') {
      const asked = named(url.searchParams.get('path') ?? '');
      if (!asked) return null;
      // Judged by where the file is now (`fileAt` answers the same way), so a
      // page that moved keeps its pictures, and a file moved out of the shared
      // folder is out of the link's reach.
      const there = await store.readRaw(asked).catch(() => null);
      const file = there ? asked : (await moves.resolve(asked, (p) => store.readRaw(p).catch(() => null))) ?? asked;
      for (const [path, { role }] of grants) {
        if (role === 'drop') continue;
        if (insideShared(file, sharedFolders(path, (await store.read(path)) ?? ''))) return { ok: true, grant: grantFor(path) };
      }
      return null;
    }

    if (route.startsWith('/blob/') && method === 'GET') {
      const hash = route.slice('/blob/'.length);
      if (!/^[0-9a-f]{64}$/.test(hash)) return null;
      for (const [path, { role }] of grants) {
        if (role === 'drop') continue;
        if (((await store.read(path)) ?? '').includes(hash)) return { ok: true, grant: grantFor(path) };
      }
      return null;
    }
    return null;
  }

  /** `/s/<token>`: the owner goes straight to the page; anyone else is handed
   *  a cookie for this link and then goes there. A link that is off says so,
   *  and says nothing about what it was for. */
  async function shareDoor(req, res, token) {
    const share = await shares.resolve(token);
    const quiet = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
    if (!share || !(await store.has(share.path))) return linkIsOff(res);
    const to = `/a/${encodeURIComponent(share.path)}`;
    if (isOwner(req)) return send(res, 302, '', { ...quiet, Location: to });
    // When it was last used is the owner's to read; failing to note it is no
    // reason to turn the visitor away.
    await shares.opened(share.id).catch((err) => log.error(`[share] could not note an open: ${err.message}`));
    return send(res, 302, '', { ...quiet, Location: to, 'Set-Cookie': await shares.cookieWith(req, token) });
  }

  /** `/p/<token>`: one shared part, as a page of its own; `.png` is its
   *  picture, `/p/embed.js` the tag another site shows it with, `/oembed` what
   *  an app that knows oEmbed asks. Nothing here looks at who is asking. */
  async function partDoor(req, res, url, route) {
    const quiet = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' };
    if (route === '/p/embed.js') {
      return send(res, 200, await fsp.readFile(path.join(REPO, 'runtime', 'part-embed.js')), { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' });
    }
    const here = (await publicBase()) ?? addressOf(req, { secure: config.secureCookie }).origin;
    if (route === '/oembed') {
      let token = null;
      try { token = /^\/p\/([A-Za-z0-9_-]{38})$/.exec(new URL(url.searchParams.get('url')).pathname)?.[1]; } catch { /* not an address */ }
      const share = token && await partShares.resolve(token);
      if (!share) return json(res, 404, { error: 'not found' }, quiet);
      const src = `${here}/p/${token}`;
      return json(res, 200, {
        version: '1.0', type: 'rich', provider_name: 'Marble', title: share.title, width: 640, height: 420, thumbnail_url: `${src}.png`, thumbnail_width: 1200, thumbnail_height: 630,
        html: `<iframe src="${escapeHtml(src)}" title="${escapeHtml(share.title)}" sandbox="allow-scripts allow-popups" referrerpolicy="no-referrer" width="640" height="420" style="border:0;width:100%"></iframe>`,
      }, { ...quiet, 'Access-Control-Allow-Origin': '*' });
    }
    const asked = /^\/p\/([A-Za-z0-9_-]{38})(\.png)?$/.exec(route);
    const share = asked && await partShares.resolve(asked[1]);
    if (!share) return asked?.[2] ? text(res, 404, 'not found', quiet) : linkIsOff(res);
    if (asked[2]) {
      const png = await partShares.pictureOf(share, { wait: 6000 });
      return png ? send(res, 200, png, { ...quiet, 'Content-Type': 'image/png' }) : text(res, 404, 'not found', quiet);
    }
    if (!isOwner(req) && req.method === 'GET') await partShares.opened(share).catch(() => {});
    const href = `${here}/p/${asked[1]}`;
    const page = await partShares.page(share, {
      words: 'Open it to use it. You get your own copy.', url: href, picture: config.partPictures ? `${href}.png` : null,
      oembed: `${here}/oembed?url=${encodeURIComponent(href)}`,
    });
    return html(res, 200, page, { ...quiet, 'Content-Security-Policy': FRAME_CSP });
  }

  /** The page for a link that opens nothing: it says so, and nothing about
   *  what the link was for or whose drive this is. */
  function linkIsOff(res) {
    return plainPage(res, 404, 'This link doesn’t open anything. Whoever shared it may have turned it off.');
  }

  /** The page for an add-only link opened in a browser: it sends things to
   *  the page, and never shows it. */
  function addOnlyPage(res) {
    return plainPage(res, 403, 'This link sends things to a page. It can’t open the page or show what anyone else sent.');
  }

  function plainPage(res, status, words) {
    return html(res, status, `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Marble Drive</title>
<link rel="icon" href="${iconUri('drive')}">
<style>body{font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:grid;place-items:center;height:100vh;margin:0;padding:0 24px;background:#fafaf7;color:#111111}p{color:#5a5a5a;margin:0}
@media (prefers-color-scheme: dark){body{background:#161616;color:#ededed}p{color:#a3a3a3}}</style>
<p>${escapeHtml(words)}</p>`, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  }

  /** A direct drive's sign-in: /enter#<pass>. The pass rides after the #,
   *  so no server or log on the way sees it; the page posts it back here and
   *  gets the cookie the edge would have set. Without one, it says to open
   *  the link that was sent. */
  function enterRoute(req, res, url) {
    if (req.method === 'POST') {
      return readJson(req, 8192)
        .then((body) => {
          const cookie = door.passCookie(body.pass);
          if (!cookie) return json(res, 401, { error: 'that link has run out or is not for this drive' });
          return json(res, 200, { ok: true }, { 'Set-Cookie': cookie, 'Cache-Control': 'no-store' });
        })
        .catch(() => json(res, 400, { error: 'expected {"pass":"…"}' }));
    }
    const to = escapeHtml(returnPath(url.searchParams.get('to')));
    return html(res, 200, `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Marble Drive</title>
<link rel="icon" href="${iconUri('drive')}">
<style>body{font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:grid;place-items:center;height:100vh;margin:0;padding:0 24px;background:#fafaf7;color:#111111}p{color:#5a5a5a;margin:0;max-width:26rem}
@media (prefers-color-scheme: dark){body{background:#161616;color:#ededed}p{color:#a3a3a3}}</style>
<p data-to="${to}">Opening your drive…</p>
<script>const p=document.querySelector('p');const pass=decodeURIComponent(location.hash.slice(1));history.replaceState(null,'',location.pathname+location.search);const off=()=>{p.textContent='This drive opens with the sign-in link you were sent. Open that link again, or ask the person who sent it for a new one.'};if(!pass)off();else fetch('/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pass})}).then((r)=>r.ok?location.replace(p.dataset.to):off(),off)</script>`, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  }

  async function gateRoute(req, res, url) {
    if (gate.open) {
      if (url.pathname === '/gate') return send(res, 302, '', { Location: '/' });
      // The shell's Settings asks this to know whether to show Passkeys; an
      // open host answers, rather than logging a 404 in every page's console.
      if (url.pathname === '/gate/passkeys/list') return json(res, 200, { open: true });
      return json(res, 404, { error: 'this drive has no passphrase, so there is nothing to sign in to' });
    }
    if (url.pathname !== '/gate') return passkeyRoute(req, res, url);
    // `tools` mode: the passphrase has left the browser. The form is still
    // here at the desk (127.0.0.1, not through a tunnel); from anywhere else
    // it is refused, and the page says where to sign in instead.
    if (strict && !isLocal(req)) {
      if (req.method === 'POST') return json(res, 403, { error: 'this drive opens with Marble Drive sign-in', hint: door.enterUrl({ url: '/' }) });
      const enter = escapeHtml(door.enterUrl({ url: returnPath(url.searchParams.get('to')) }));
      return html(res, 403, `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Marble Drive</title>
<link rel="icon" href="${iconUri('drive')}">
<style>body{font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:grid;place-items:center;height:100vh;margin:0;padding:0 24px;background:#fafaf7;color:#111111}p{color:#5a5a5a}a{color:#4f6070}
@media (prefers-color-scheme: dark){body{background:#161616;color:#ededed}p{color:#a3a3a3}a{color:#9dc0dc}}</style>
<div><p>This drive opens with your Marble Drive sign-in.</p><p><a href="${enter}">Sign in with Marble Drive</a></p></div>`, { 'Cache-Control': 'no-store' });
    }

    if (req.method === 'POST') {
      return readJson(req, 4096)
        .then((body) => {
          // An app's key from a passkey sign-in (server/passkeys.js) is
          // traded for a passkey's cookie, so the app's web view opens pages
          // wherever the app itself is let in.
          const app = passkeys.appFor(body.secret);
          if (app) {
            passkeys.appUsed(app);
            return json(res, 200, { ok: true }, { 'Set-Cookie': gate.cookieHeader(req, { passkey: true }) });
          }
          // Refused before it is checked: from outside, with the switch on,
          // the passphrase is not something to guess at here.
          if (passkeyOnly(req)) return json(res, 403, { error: 'away from its PC, this drive opens with a passkey', passkey: true });
          if (!gate.accepts(body.secret)) return json(res, 401, { error: 'that is not the secret' });
          return json(res, 200, { ok: true }, { 'Set-Cookie': gate.cookieHeader(req) });
        })
        .catch(() => json(res, 400, { error: 'expected {"secret":"…"}' }));
    }

    // One page, and it is the way in. `to` is untrusted: kept only as a path
    // on this host, and handed to the page's fixed script as data, never
    // written into script (server/gate-pages.js). With the door configured,
    // signing in there comes first; a passkey for this address comes next,
    // and the passphrase last, unless the owner has said only a passkey opens
    // the drive from here.
    const to = returnPath(url.searchParams.get('to'));
    const where = addressOf(req, { secure: config.secureCookie });
    return html(
      res,
      200,
      gatePage({
        to,
        enter: door.configured ? escapeHtml(door.enterUrl({ url: to })) : null,
        passkey: passkeys.countHere(where) > 0,
        passphrase: !passkeyOnly(req),
        icon: iconUri('drive'),
      }),
      { 'Cache-Control': 'no-store' },
    );
  }

  /** Everything under /gate/ (server/passkeys.js): signing in with a passkey,
   *  and the app's code, in front of the gate; the owner's Passkeys page and
   *  what it changes, behind it. */
  async function passkeyRoute(req, res, url) {
    const route = url.pathname;
    const post = req.method === 'POST';
    const get = req.method === 'GET' || req.method === 'HEAD';
    const where = addressOf(req, { secure: config.secureCookie });
    const fresh = { 'Cache-Control': 'no-store' };
    const view = () => json(res, 200, passkeys.view(where), fresh);
    try {
      if (route === '/gate/passkey/options' && post) return json(res, 200, passkeys.requestOptions(where), fresh);
      if (route === '/gate/passkey' && post) {
        await passkeys.signIn(where, await readJson(req, 16384));
        return json(res, 200, { ok: true }, { ...fresh, 'Set-Cookie': gate.cookieHeader(req, { passkey: true }) });
      }
      if (route === '/gate/app/key' && post) return json(res, 200, { key: await passkeys.redeem(await readJson(req, 4096)) }, fresh);

      if (!isOwner(req)) {
        if (get && (req.headers.accept ?? '').includes('text/html')) return send(res, 302, '', { Location: signInAt(req) });
        return json(res, 401, { error: 'this drive is closed' });
      }
      if (route === '/gate/passkeys' && get) {
        return html(res, 200, passkeysPage({ view: passkeys.view(where), local: isLocal(req), icon: iconUri('drive') }), fresh);
      }
      if (route === '/gate/passkeys/list' && get) return view();
      if (route === '/gate/passkeys/options' && post) return json(res, 200, await passkeys.creationOptions(where), fresh);
      if (route === '/gate/passkeys' && post) {
        await passkeys.register(where, await readJson(req, 16384), req.headers['user-agent']);
        return view();
      }
      if (route === '/gate/passkeys/remove' && post) {
        await passkeys.remove((await readJson(req, 4096)).id);
        return view();
      }
      if (route === '/gate/passkeys/require' && post) {
        const on = (await readJson(req, 4096)).on === true;
        // Turned on from outside, the next page this browser asks for has to
        // open with a passkey for the address it is on.
        if (on && !isLocal(req) && !(passkeys.countHere(where) > 0)) {
          return json(res, 409, { error: `add a passkey for ${where.rpId} first, or turn this on at the PC` });
        }
        await passkeys.setRequired(on);
        return view();
      }
      if (route === '/gate/apps/remove' && post) {
        await passkeys.signOutApp((await readJson(req, 4096)).id);
        return view();
      }
      if (route === '/gate/app' && get) {
        const challenge = url.searchParams.get('challenge') ?? '';
        const name = String(url.searchParams.get('name') ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) || 'iPhone';
        return html(res, 200, appPage({ challenge: /^[A-Za-z0-9_-]{43}$/.test(challenge) ? challenge : null, name, icon: iconUri('drive') }), fresh);
      }
      if (route === '/gate/app' && post) return json(res, 200, { code: passkeys.grantCode(await readJson(req, 4096)) }, fresh);
      return json(res, 404, { error: 'not found' });
    } catch (err) {
      const status = err.status ?? 500;
      if (status >= 500) log.error?.(`[drive] ${route}: ${err.stack ?? err.message}`);
      return json(res, status, { error: status >= 500 ? 'the drive could not do that' : err.message, ...(err.unknown ? { unknown: true } : {}) }, fresh);
    }
  }

  /** A name that is not taken. Drive appends "(1)" and so does this, because
   *  refusing a click that could have worked is worse than a number. */
  async function freePath(wanted) {
    if (!(await store.has(wanted)) && !(await store.hasFolder(wanted))) return wanted;
    const { parent, name } = splitPath(wanted);
    for (let n = 1; n < 500; n += 1) {
      const candidate = [parent, `${name} ${n}`].filter(Boolean).join('/');
      if (!(await store.has(candidate)) && !(await store.hasFolder(candidate))) return candidate;
    }
    throw new PathError(`too many documents called "${name}"`);
  }

  /** The same, for a file: the number goes before the extension, the way a
   *  desktop does it, so `song.mp3` is followed by `song 1.mp3` and still
   *  plays. Checked against every kind, because a file called `Notes` with no
   *  extension and a document called `Notes` would be one name twice. */
  async function freeFilePath(wanted) {
    const taken = async (candidate) =>
      (await store.hasFile(candidate)) ||
      (await store.hasFolder(candidate)) ||
      (await store.has(candidate));
    if (!(await taken(wanted))) return wanted;
    const { parent, name } = splitPath(wanted);
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let n = 1; n < 500; n += 1) {
      const candidate = [parent, `${stem} ${n}${ext}`].filter(Boolean).join('/');
      if (!(await taken(candidate))) return candidate;
    }
    throw new PathError(`too many files called "${name}"`);
  }

  /** What the drive thinks of a document somebody just handed it: `{error}`,
   *  or `{warnings}` and it goes in.
   *
   *  Two questions decide it, and only two. Is it a document at all — because a
   *  drive that will serve anything as a page is a drive that will serve the
   *  404 page somebody dropped by accident. And does it still address, which is
   *  the one invariant the format has: two nodes under one id means every op
   *  naming it edits the wrong one, silently, from then on.
   *
   *  Everything else the doctor notices comes back as a warning and does not
   *  stop the write. A drive that refuses to hold a document it merely has a
   *  note about is a drive you cannot move your work into.
   */
  function inspect(name, source) {
    if (!source.trim()) return { error: `"${name}" is empty` };
    if (!/<html[\s>]/i.test(source) && !/<!doctype\s+html/i.test(source)) {
      return {
        error: `"${name}" is not a document`,
        hint: 'a .mrbl is an HTML file, and this one has no <html> in it',
      };
    }

    const findings = examine(`${name}.mrbl`, source);
    const errors = findings.filter((finding) => finding.level === 'error');
    if (errors.length) {
      return {
        error: `"${name}" is not addressable — ${errors[0].message}`,
        hint:
          errors.length > 1
            ? `line ${errors[0].line}, and ${errors.length - 1} more like it`
            : `line ${errors[0].line}`,
      };
    }
    return {
      warnings: findings.map((finding) => `line ${finding.line}: ${finding.message}`),
    };
  }

  /** Fork on edit's other half: a copy is a copy of the bytes, because a
   *  document is one file. Nothing else has to happen for it to be yours. */
  async function copyOf(from, to) {
    const source = await store.read(parsePath(from, { allowRoot: false }));
    if (source === null) throw Object.assign(new Error(`no document "${from}"`), { status: 404 });
    return retitled(source, splitPath(to).name);
  }

  /** The document's <title> says `name`, keeping whatever the tag carries
   *  (its data-marble-id most of all). */
  const retitled = (source, name) =>
    source.replace(/<title(\s[^>]*)?>[^<]*<\/title>/i, (_, attrs = '') => `<title${attrs}>${escapeHtml(name)}</title>`);

  /** What a document weighs, in the terms that decide whether blobs are a
   *  nicety or a blocker: total bytes, how many of them are base64, and how
   *  much of it a hand or a model can actually address. */
  function weigh(docPath, source) {
    const inline = [...source.matchAll(/;base64,([A-Za-z0-9+/=\s]+)"/g)]
      .map((match) => Math.floor(match[1].replace(/\s+/g, '').length * 0.75));
    const heavy = inline.reduce((sum, n) => sum + n, 0);
    const bytes = bytesOf(source);
    return {
      path: docPath,
      bytes,
      nodes: (source.match(/data-marble-id="/g) ?? []).length,
      inlineBlobs: inline.length,
      inlineBytes: heavy,
      // The number the decision actually turns on. Over a phone connection a
      // document that is 90% pixels is not a document, it is a download.
      share: bytes ? Number((heavy / bytes).toFixed(3)) : 0,
      blobs: blobsIn(source).length,
    };
  }

  // ----------------------------------------------------------------- watching

  /** Take in what is on disk for a document, inside its queue. `current` is
   *  the file as just read. If it is what this host last wrote (or one of its
   *  own writes the record still holds) nothing happened; otherwise it is an
   *  edit from outside: a restore point of what it replaced, a merge against
   *  what people and agents touched, and the echo. Returns what the document
   *  says afterwards (null when it is gone).
   *
   *  Runs only inside `enqueue(docPath, …)` — from the watcher, or from a
   *  batch that found the file changed under it — so no batch can land
   *  between its read and its write-back, and its write-back can never
   *  overwrite one. */
  async function absorb(docPath, current) {
    const prior = lastKnown.get(docPath);

    if (current === null) {
      // Gone. Either the trash route moved it, in which case the Drive already
      // heard, or somebody deleted the file by hand. Its version is kept in
      // the op log, so a document made again here goes on from it.
      if (prior) {
        lastKnown.delete(docPath);
        const state = versions.peek(docPath) === null ? null : await versions.stateOf(docPath);
        if (state) {
          state.doc = null;
          state.source = null;
          state.fp = null;
        }
        channels.toDrive('removed', { path: docPath });
      }
      return null;
    }

    if (prior?.source === current) {
      // Nothing changed — our own save, already announced by the route that
      // made it, or a second wake for it, or an outside edit that left the
      // bytes as they were. Any marks up to these bytes are spent.
      pendingWrites.take(docPath, shaOf(current));
      return current;
    }

    if (pendingWrites.take(docPath, shaOf(current))) {
      // Bytes this host wrote, though not the last thing it remembers writing
      // here. Matched by content, with no clock: a host blocked for a minute
      // still knows its own save (server/pending-writes.js).
      lastKnown.set(docPath, { source: current, client: prior?.client ?? null });
      return current;
    }

    log.log(`[drive] ${docPath} changed outside the host — patching clients`);
    const state = await versions.stateOf(docPath);

    if (!prior) {
      // First sight of a document made outside: a batch with nothing to replay.
      lastKnown.set(docPath, { source: current, client: null });
      const v = versions.landed(state, { client: 'outside', by: 'outside', reset: true });
      state.source = current;
      state.doc = null;
      state.fp = (await store.version?.(docPath)) ?? null;
      await oplog.mark(docPath, { client: 'outside', v, by: 'outside', label: 'outside' }).catch(() => {});
      await store.thinHistory(docPath).catch(() => {});
      channels.toBatch(docPath, { v, client: 'outside', batch: null, ops: [], by: 'outside', reset: true });
      channels.toDocument(docPath, 'changed');
      channels.toDrive('created', { path: docPath });
      return current;
    }

    // What the document said before the edit, which is the state you want back
    // when the edit is an agent rewriting more of the file than it meant to.
    // There is no way to capture this as it happens: an external write is only
    // ever observed after the fact.
    await store.mark(docPath, prior.source, 'pre-external');
    // A full agent writes with its own file tools, so an agent's own work
    // reaches this branch constantly and a running turn claims it (spec §6).
    // What nobody claims is what this branch was written for: you, in an
    // editor, while a turn happens to be running.
    const claimed = agents?.documentTouched(docPath, shaOf(prior.source));
    if (!claimed) agents?.watchdog(docPath, shaOf(prior.source));
    const conv = typeof claimed === 'string' ? claimed : null;
    const client = conv ? `agent:${conv}` : 'outside';
    const by = conv ? 'agent' : 'outside';

    // The edit as ops on what the document said before it. When the ops say
    // all of it (applied to the prior bytes they make exactly these), every
    // open copy is sent them; when they cannot (a comment, a reordered head),
    // the copies reload instead.
    let ops = [];
    try {
      ops = diffSources(prior.source, current);
    } catch (err) {
      log.error(`[drive] could not read ${docPath}'s outside edit as ops: ${err.message}`);
      ops = null;
    }
    // A remove of the document's own root is never sent as an op: applied by
    // an open tab it empties the page, and the tab's write-back then puts a
    // head-only file on disk (seen 2026-09-18). It is a reload.
    if (ops && rootRemoved(prior.source, ops)) ops = null;
    // To a part somebody is holding, like any other change to one: the file
    // keeps what that part said, and the change is offered to whoever holds it.
    if (ops?.length && (await together.touches(docPath, prior.source, ops).catch(() => false))) {
      await store.mark(docPath, current, 'offered');
      pendingWrites.mark(docPath, shaOf(prior.source));
      await store.write(docPath, prior.source, { label: 'ops', paced: true });
      state.source = prior.source;
      state.doc = null;
      state.fp = (await store.version?.(docPath)) ?? null;
      const to = await together.divert(docPath, ops, { client, by, who: null, me: `by:${client}`, kind: 'agent', batch: null, note: null, change: null, back: null, unseen: null }, async () => ({ concurrent: [], own: null }));
      if (to) return (await store.read(docPath)) ?? prior.source;
    }
    // An agent's own write is rebased over what other writers did since the
    // version that conversation last read or wrote this document at (else its
    // turn's start). Nobody else's write says what it was made on, so it is
    // taken as made on the current version.
    const base = conv ? (agents?.baseFor?.(conv, docPath) ?? state.v) : state.v;
    const gap = await versions.gapFor(docPath, state, base, client);

    let result = current;
    let canonical = null;
    let record = null;
    if (ops?.length) {
      const doc = engineFor(state, prior.source);
      try {
        const next = rebase(doc, ops, { client, by, batch: `outside-${state.v + 1}`, concurrent: gap.concurrent });
        // Do the ops say all of the edit? Over nothing, the rebase is exactly
        // the ops applied; over something, asked of the prior bytes directly.
        const exact = gap.concurrent.length ? applyToSource(prior.source, ops) === current : next.source === current;
        record = next.record;
        if (next.forks?.length || next.dropped?.length || next.fixIds?.length) {
          // Another writer's work is in the way: the rebased document, not the
          // file as written, is what the document now says.
          result = next.source;
          canonical = next.ops;
          log.log(`[drive] ${docPath}: the outside edit by ${client} was rebased over ${gap.concurrent.length} batch(es) it had not seen`);
        } else if (exact && next.source === current) {
          canonical = next.ops;
        } else {
          // Not all of it is in the ops: the file as written wins, and every
          // copy reloads it.
          doc.reset(current);
        }
      } catch (err) {
        log.error(`[drive] rebasing the outside edit to ${docPath} failed, so it stands as written: ${err.message}`);
        state.doc = null;
        canonical = null;
        result = current;
      }
    } else {
      state.doc = null;
    }

    if (result !== current) {
      pendingWrites.mark(docPath, shaOf(result));
      await store.write(docPath, result, { label: 'merge' });
    }
    const reset = !canonical;
    const v = versions.landed(state, { client, by, ops: reset ? null : canonical, record, reset });
    state.source = result;
    if (state.doc && state.doc.source !== result) state.doc = null;
    state.fp = (await store.version?.(docPath)) ?? null;
    lastKnown.set(docPath, { source: result, client: null });
    lastWriter.delete(docPath);
    if (conv) agents?.noteBase?.(conv, docPath, v);
    try {
      if (reset) await oplog.mark(docPath, { client, v, by, label: 'outside' });
      else await oplog.append(docPath, canonical, { client, v, by, label: 'outside', record });
    } catch (err) {
      log.error(`[drive] op log for ${docPath}'s outside edit failed: ${err.message}`);
    }
    await store.thinHistory(docPath).catch(() => {});
    await together.catchUp(docPath).catch((err) => log.error(`[together] ${docPath}: ${err.message}`));
    channels.toBatch(docPath, { v, client, batch: null, ops: reset ? [] : canonical, by, ...(reset ? { reset: true } : {}) });
    // Pages from before versions: the ops when they say it all, else a reload.
    const legacy = reset ? (ops?.length && !rootRemoved(prior.source, ops) && result === current ? ops : null) : canonical;
    channels.toDocument(docPath, 'changed', { ops: legacy?.length ? legacy : null });
    channels.toDrive('changed', { path: docPath });
    const ids = idsOfOps(canonical ?? ops ?? []);
    if (ids.length) {
      channels.toPresence(docPath, {
        client: conv ? `agent:${conv}` : 'outside',
        ids,
        ...(conv ? { phase: 'writing' } : {}),
      });
    }
    return result;
  }

  // The watcher's look waits its turn in the document's queue, behind any
  // batch already there, and reads the file only once it is at the front.
  const watcher = watchDrive(
    store,
    (docPath) =>
      enqueue(docPath, async () => absorb(docPath, await store.read(docPath))).catch((err) => {
        log.error(`[drive] taking in a change to ${docPath} from outside failed: ${err.stack ?? err.message}`);
      }),
    { onError: (docPath, err) => log.error(`[drive] watching ${docPath} failed: ${err.stack ?? err.message}`) },
  );
  // The listing is read once while nobody waits on it, so the first Drive
  // opened after a start does not pay for the walk.
  setTimeout(() => {
    const index = store._fsIndex;
    if (!index?.live) return;
    const t = Date.now();
    index.ensure('')
      .then(() => log.log(`[drive] listing kept: ${index.folders} folders read in ${Date.now() - t} ms`))
      .catch(() => {});
  }, 1500).unref?.();

  /** What every document said before this host was watching it. Reading the
   *  drive once at boot is what makes "every write is preceded by a snapshot"
   *  true of the first write as well — including a write by an agent that
   *  reaches a document no browser has opened. */
  async function seed() {
    await Promise.all([home.find(), readSettings()]);
    for (const doc of await listDocs()) {
      if (lastKnown.has(doc.path)) continue;
      const source = await store.read(doc.path);
      if (source === null) continue;
      lastKnown.set(doc.path, { source, client: null });
      await store.mark(doc.path, source, 'seen');
    }
  }

  const stopBackups = scheduleBackups({
    root: config.root,
    dir: config.backupDir,
    command: config.backupCommand,
    keep: config.backupKeep,
    everyMinutes: config.backupEveryMinutes,
    log: log.log,
  });

  return {
    server,
    store,
    uploads,
    keepAwake,
    ledger,
    channels,
    gate,
    door,
    oplog,
    versions,
    snapshot,
    sockets: {
      get counts() {
        return sockets.counts;
      },
    },
    writeOps,
    genui,
    agents,
    agentsWhy,
    console: consoleApp,
    createDocument,
    putDocument,
    config,
    seed,
    weigh,
    backupNow: () =>
      backupNow({
        root: config.root,
        dir: config.backupDir,
        command: config.backupCommand,
        keep: config.backupKeep,
      }),
    provider: () => {
      try {
        return chooseProvider();
      } catch {
        return null;
      }
    },
    async close() {
      await agents?.close();
      await docPictures?.close();
      converter.close();
      stems.close();
      clearInterval(uploadSweep);
      await keepAwake.stop();
      await ledger.stop();
      memoryGuard?.stop();
      awake.stop();
      streams.close();
      sockets.close();
      consoleApp?.close();
      stopBackups();
      games.stop();
      daily?.stop();
      alive?.stop();
      watcher.close();
      together.close();
      channels.close();
      // Event streams are open by design and keep-alive sockets are open by
      // default, so `close()` alone waits for a client that has no reason to go
      // first. Cut them, then wait for the listener itself.
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
