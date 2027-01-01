// Everything agents need, put together for the host. `app.js` asks two
// questions of this file — may agents run here, and what handles their routes —
// and nothing else in the host knows how any of it works.

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { enginePath, examine } from '../engine.js';
import { build as buildStarter, composeScript } from '../gallery.js';
import { isLoopbackAddress } from '../gate.js';
import { createHub } from './hub.js';
import { createCreditReader } from './credit.js';
import { createKeyStore } from './keys.js';
import { createConnections } from '../connections/index.js';
import { isLoopback, isProxied } from './routes.js';
import { createVoice } from './voice/openai.js';
import { createVoiceUsage, voiceSettings } from './voice/settings.js';
import { findProject } from './projects.js';
import { createAgentRoutes } from './routes.js';
import { createClaudeSignIn } from './claude-signin.js';
import { listClaudeAccounts, followAccounts } from './claude-accounts.js';
import { claudeModelArg } from './providers/claude.js';
import { folderModel } from './folder-model.js';
import { runCommand } from './providers/exec.js';
import { pickEnv } from './env.js';
import { createCodexSignIn } from './codex-signin.js';
import { nameConversation } from './namer.js';
import { createChatFiles } from './chat-files.js';
import { drawWithCli } from './drawer.js';
import { shootSketches } from '../build/shots.js';
import { writeOffer } from './offer.js';
import { readIntent } from '../change/intent.js';
import { createRunner } from './runner.js';
import { createSideModel } from './side-model.js';
import { listSkills, skillDirs } from './skills.js';
import { readAbout } from './answer.js';
import { createPhonePages } from './phone-page.js';
import { createPictures } from './pictures.js';
import { createShots } from './shots.js';
import { createAgentStore } from './store.js';
import { createTools } from './tools.js';
import { builtInProviders } from './providers/index.js';
import { collectUsage, collectUsageFromCli, createUsageReader } from './usage.js';
import { createUsageHistory } from './usage-history.js';
import { createBuilds } from '../build/index.js';
import { createBuildRoutes } from '../build/routes.js';
import { createBuildStore } from '../build/store.js';
import { normalizeUndo, undoTurn } from './undo.js';
import { createDriveIndex, suggestPieces } from '../build/pieces.js';
import { replyPlan, writeReply } from '../build/reply.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE = path.resolve(HERE, '..', '..', 'bin', 'marble-mcp.js');
const BROWSER = path.resolve(HERE, '..', '..', 'bin', 'marble-browser-mcp.js');
// Loopback by name, or any address in 127/8 or ::1: a drive the PC hosts for
// someone else is bound to one of its own, such as 127.0.0.37.
const loopbackHost = (host) => host === 'localhost' || isLoopbackAddress(host);
const ANY_HOST = new Set(['0.0.0.0', '::']);

const READS = new Set(['list_documents', 'read_document']);

// What a CLI reads as a key or a plan, when it is in the environment. On a
// drive hosted for someone else every one of them comes from that drive's own
// key file (MARBLE_DRIVE_AGENT_KEYS), never from the host's environment, and
// starter credit is not theirs to run on (docs/HOSTING.md, "Other people's
// drives on the PC").
export const KEY_VARIABLES = ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'CODEX_API_KEY', 'OPENAI_API_KEY', 'CURSOR_API_KEY', 'MARBLE_CREDIT_URL', 'MARBLE_CREDIT_TOKEN'];

/** The host's environment as the agents see it: all of it on the owner's
 *  own drive (its .env.local may hold a key), none of the keys on a guest. */
export function agentHostEnv(config, env = process.env) {
  if (!config.guest) return env;
  return Object.fromEntries(Object.entries(env).filter(([name]) => !KEY_VARIABLES.includes(name)));
}
const CONNECTOR_READER = Object.freeze({ id: 'connector', conversationId: 'connector', quiet: true });

export function agentsAllowed(config) {
  if (!config.agents) return { ok: false, why: 'MARBLE_DRIVE_AGENTS is not set' };
  if (config.multiTenant) return { ok: false, why: 'agents are for one owner, and this host is multi-tenant' };
  if (!config.secret && !loopbackHost(config.host)) {
    return { ok: false, why: `an ungated host on ${config.host} would let anyone who reaches it run agents on this machine` };
  }
  // The bridge calls back at the address the host is bound to
  // (server/app.js, callbackOrigin), and only ever on loopback: a host bound
  // to every address is called back at 127.0.0.1, and one bound to some other
  // address alone is refused.
  if (!loopbackHost(config.host) && !ANY_HOST.has(config.host)) {
    return { ok: false, why: `the agent bridge calls back on loopback, and a host bound only to ${config.host} would not answer it` };
  }
  const inside = path.relative(config.root, config.agentWorkdir);
  const outside = inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside);
  if (!outside) {
    return { ok: false, why: `MARBLE_DRIVE_AGENT_WORKDIR is inside the drive (${config.agentWorkdir}); put it where an agent's own tools find nothing` };
  }
  if (config.agentKeysFile) {
    const keysInside = path.relative(config.root, config.agentKeysFile);
    const keysOutside = keysInside === '..' || keysInside.startsWith(`..${path.sep}`) || path.isAbsolute(keysInside);
    if (!keysOutside) {
      return { ok: false, why: `MARBLE_DRIVE_AGENT_KEYS is inside the drive (${config.agentKeysFile}); put it where a backup of the drive does not take it` };
    }
  }
  return { ok: true, why: null };
}

// Locks this process holds, so a second host made in the same process (which
// shares its pid) still counts the first one's lock as held.
const heldHere = new Set();

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
};

/** One host runs agents on a drive at a time. Booting interrupts every turn
 *  the store says is unfinished, which is only true if nobody else is running
 *  them — so the host that does it holds `host.lock`, with its pid in it. A
 *  lock whose pid is gone is a host that crashed, and is taken over. */
async function claimHost(dir) {
  const file = path.join(dir, 'host.lock');
  const mine = `${process.pid}\n${crypto.randomBytes(8).toString('hex')}\n`;
  await fsp.mkdir(dir, { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await fsp.writeFile(file, mine, { flag: 'wx' });
      heldHere.add(file);
      return {
        held: null,
        async release() {
          heldHere.delete(file);
          const now = await fsp.readFile(file, 'utf8').catch(() => null);
          if (now === mine) await fsp.unlink(file).catch(() => {});
        },
      };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
    const pid = Number.parseInt(await fsp.readFile(file, 'utf8').catch(() => ''), 10);
    const stale = !Number.isInteger(pid) || !alive(pid) || (pid === process.pid && !heldHere.has(file));
    if (!stale) return { held: pid };
    await fsp.unlink(file).catch(() => {});
  }
  return { held: null, release: null, why: 'could not take host.lock' };
}

export async function createAgents({ config, store, oplog = null, snapshot = null, writeOps, createDocument, putDocument = null, moveDocument = null, freePath = null, origin, browserPass = null, providers, log = console, usage = null, usageHistory = null, sandbox = null, restore = null, onLook = null, forgetWriter = null, awake, progress, streams = null, onActivity = null, drawSummary = null, taps = null, pageRuntimes = {}, whereNow = undefined }) {
  const dir = path.join(store.marbleDir, 'agents');
  const lock = await claimHost(dir);
  if (!lock.release) {
    const why = lock.held
      ? `another host (pid ${lock.held}) is running agents on this drive`
      : lock.why;
    throw Object.assign(new Error(why), { code: 'EAGENTSHELD' });
  }
  try {
    return await boot({ config, store, oplog, snapshot, writeOps, createDocument, putDocument, moveDocument, freePath, origin, browserPass, providers, log, dir, lock, usage, usageHistory, sandbox, restore, onLook, forgetWriter, awake, progress, streams, onActivity, drawSummary, taps, pageRuntimes, whereNow });
  } catch (err) {
    await lock.release();
    throw err;
  }
}

async function boot({ config, store, oplog = null, snapshot = null, writeOps, createDocument, putDocument = null, moveDocument = null, freePath = null, origin, browserPass, providers, log, dir, lock, usage, usageHistory = null, sandbox = null, restore = null, onLook = null, forgetWriter = null, awake, progress, streams = null, onActivity = null, drawSummary = null, taps = null, pageRuntimes = {}, whereNow = undefined }) {
  const agentStore = createAgentStore({ dir, defaultProvider: config.agentProvider, log });
  await agentStore.ready();
  // The pictures answers found, which are the only ones a chat loads.
  const pictures = createPictures({ file: path.join(dir, 'pictures.json'), log });
  // The screenshots an agent took of its work, which a reply may show.
  const shots = createShots({ dir, workdir: config.agentWorkdir, log });
  const phonePages = createPhonePages({ files: pageRuntimes, shots, log });
  const keys = createKeyStore({ file: config.agentKeysFile });
  // Settings › Connectors (server/connections). Not on a drive hosted for
  // someone else: the owner's accounts are the owner's.
  let runnerRef = null;
  const connections = config.guest ? null : createConnections({
    store: agentStore,
    file: config.connectionsFile,
    turnForToken: (token) => runnerRef?.turnForToken(token) ?? null,
    isLocalCall: (req) => isLoopback(req) && !isProxied(req),
    log,
  });
  const hostEnv = agentHostEnv(config);
  const liveProviders = providers ?? builtInProviders({ env: hostEnv, secrets: () => keys.asEnv() });
  // The small jobs beside a turn (titles, drawings, suggestions, fan_out's
  // workers) run on whichever CLI this drive has connected, on its own login
  // or key (side-model.js).
  const side = createSideModel({ env: hostEnv, secrets: () => keys.asEnv(), log });
  // The CLI's version, asked once, so a side job named `opus` runs the Opus a
  // chat runs (claudeModelArg) and not whatever the bare alias means there.
  let claudeVersion = null;
  const sideClaudeVersion = async () => {
    claudeVersion ??= runCommand('claude', ['--version'], { env: pickEnv(hostEnv), timeout: 8_000 })
      .then((r) => /(\d+\.\d+\.\d+)/.exec(`${r.stdout ?? ''}\n${r.stderr ?? ''}`)?.[1] ?? '')
      .catch(() => '');
    return claudeVersion;
  };
  const skills = await listSkills(skillDirs({ home: os.homedir(), root: config.root }));
  const hub = createHub();

  // A look goes two ways. Outward, to the document, it is the construction zone
  // other tabs draw around the element. Inward, to the conversation, it is how a
  // chat being read somewhere else can say where its hands are and offer to take
  // you there. Same frame, one call site, both audiences.
  //
  // Published, never appended: this is live state, not transcript. A page that
  // opens mid-turn has no zone until the next look, and a turn's end already
  // sends `ids: []`, which clears it.
  const look = (docPath, ids, client, extra = {}) => {
    onLook?.(docPath, ids, client, extra);
    const name = String(client ?? '');
    if (!name.startsWith('agent:')) return;
    hub.publish(name.slice('agent:'.length), {
      type: 'zone',
      path: docPath,
      ids: Array.isArray(ids) ? ids.map(String) : [],
      ...(extra.phase ? { phase: extra.phase } : {}),
      ...(extra.note ? { note: extra.note } : {}),
    });
  };

  // Late-bound: the runner needs the tools, and the tools need the runner's
  // messaging. `messaging` is created empty here, handed to the tools, and
  // filled in once the runner exists — see below.
  const messaging = {};
  // The same for Build mode: the build_plan tool hands its plan to the
  // builds, which need the runner to exist first.
  const building = {};
  const tools = createTools({
    store,
    writeOps,
    createDocument,
    buildStarter,
    composeAffordances: composeScript,
    guidePath: enginePath('skills/build-in-marble/SKILL.md'),
    partsRuntime: () => fsp.readFile(enginePath('lib/records/marble-records.js'), 'utf8'),
    examine,
    onLook: look,
    messaging,
    building,
    side,
    snapshot,
    pictures,
    log,
  });
  const projects = { find: async (id) => findProject({ settings: await agentStore.settings(), root: config.root }, id) };
  const runner = createRunner({
    store: agentStore,
    tools,
    providers: liveProviders,
    workdir: config.agentWorkdir,
    driveRoot: config.root,
    projects,
    power: config.agentPower,
    sandbox,
    shots,
    origin,
    bridgePath: BRIDGE,
    // Answers are told the day in the drive's own zone (server/agent/answer.js).
    zone: config.dayZone ?? 'America/Los_Angeles',
    about: () => readAbout(dir),
    connectors: connections ? (input) => connections.forTurn(input) : null,
    browserPath: BROWSER,
    browserPass,
    readDocument: (docPath) => store.read(docPath),
    whereNow,
    // A restore point before every turn, of the document as the turn found it:
    // ops writes are paced (server/store/fs-store.js), so this is what keeps
    // an undo's "back to where it started" (turn.origins) restorable.
    markOrigin: async (docPath, source, turn = null) => {
      // The version the turn found the document at: the base of a file-tool
      // write it makes before it reads the document any other way.
      if (turn?.conversationId && snapshot) {
        const shot = await snapshot(docPath).catch(() => null);
        if (shot && Number.isInteger(shot.v)) tools.noteStart(turn.conversationId, docPath, shot.v);
      }
      return store.mark?.(docPath, source, 'turn-start');
    },
    // The host's own clock and measure, so the stall rule and keep-awake agree
    // on what "awake" and "progress" mean. Undefined falls to the runner's own.
    awake,
    progress,
    // Every event a turn publishes is a sign of work, and the host's keep-awake
    // looks at once rather than at its next check (server/keep-awake.js).
    publish: (...args) => {
      hub.publish(...args);
      onActivity?.();
      // A build is a turn: Build mode hears it end (server/build).
      building.onEvent?.(args[0], args[1]);
      // A turn ending is a notice for the owner's phone (server/notice-taps.js).
      try {
        taps?.event(...args);
      } catch (err) {
        log.error(`[notices] ${err.message}`);
      }
    },
    publishAsk: (kind, payload) => {
      hub.publishAsk(kind, payload);
      if (taps && (kind === 'ask' || kind === 'ask.resolved') && payload?.conversation) {
        agentStore.conversation(payload.conversation)
          .then((meta) => taps.ask(kind, payload, meta))
          .catch((err) => log.error(`[notices] ${err.message}`));
      }
    },
    limits: {
      maxRunning: config.agentMaxRunning,
      stallMs: config.agentStallMinutes * 60_000,
      maxMs: config.agentMaxMinutes * 60_000,
      killGraceMs: 3_000,
      // A result stands for half a second before the runner acts on it, and
      // five once the background work it left running has ended. While that
      // work is out, only the stall rule ends the turn.
      settleMs: 500,
      drainedSettleMs: 5_000,
    },
    log,
    skills,
    onLook: look,
    // Who names a new chat once its first turn is over. Null switches naming
    // off entirely — a host running fabricated providers should not be
    // spawning a real CLI to write labels.
    // Naming runs on whichever CLI this drive has connected, on the login
    // when there is one, then a key (side-model.js).
    nameConversation: config.agentNaming
      ? (input) => nameConversation({ ...input, model: config.agentNamingModel, side })
      : null,
    // Who draws a turn's progress widget: a small model, told how by the
    // drawing-progress skill. Null switches it off, and the card keeps its
    // own views.
    drawProgress: config.agentDrawing
      ? (input) => drawWithCli({ ...input, model: config.agentDrawingModel, side, log })
      : null,
    // A turn's ops were filed as `agent:<id>` and its undo as `agent-undo:<id>`;
    // both are that conversation, and both are done when the turn is.
    onFinish: (conversationId) => {
      forgetWriter?.(`agent:${conversationId}`);
      forgetWriter?.(`agent-undo:${conversationId}`);
    },
  });

  // Three functions by name, not the runner itself, so tools stay testable
  // with a stub. Bound before boot, because boot may start delivery turns
  // whose agents call these tools immediately.
  Object.assign(messaging, {
    peers: (turn) => runner.peers(turn),
    deliver: (turn, input) => runner.deliver(turn, input),
    wait: (turn, seconds) => runner.wait(turn, seconds),
  });

  await runner.boot();

  // Every chat is also a file in Chats/ (chat-files.js): made at its first
  // message, each turn filed as it ends, renamed and shelved with the chat.
  // It hears what the agents publish, so nothing in the runner waits on it.
  const chatFiles = config.chatFiles === false ? null : createChatFiles({
    agentStore,
    driveStore: store,
    createDocument,
    writeOps,
    moveDocument,
    freePath: freePath ?? (async (wanted) => wanted),
    publish: (id, event, summary) => hub.publish(id, event, summary),
    log,
  });
  if (chatFiles) hub.watch((summary, event) => chatFiles.hear(summary, event));

  // The ears and the voice (docs/AGENTS.md, "Voice"): OpenAI's, on the key
  // the drive keeps for Codex. A drive with no OpenAI key has no voice; one
  // whose agents run on the owner's login does not borrow the owner's.
  const voice = createVoice({
    keys,
    baseURL: config.openaiBase,
    settings: async () => voiceSettings((await agentStore.settings()).voice),
  });
  // Names the drive spells its own way, so they come back spelled that way:
  // the open document's title and what is at the top of the drive.
  const voiceTitles = async (doc) => {
    const titles = [];
    if (doc) {
      const found = await store.stat(doc).catch(() => null);
      if (found?.title) titles.push(found.title);
    }
    for (const entry of await store.list({ folder: '', recursive: false }).catch(() => [])) {
      const name = String(entry.title || entry.name || '').trim();
      if (name && !titles.includes(name)) titles.push(name);
    }
    return titles.slice(0, 40);
  };

  runnerRef = runner;

  const usageReader = usage ?? createUsageReader({
    // Each other login in settings (claudeAccounts) is read from its own
    // config dir, so the Usage tab shows every account the drive runs on.
    collect: async () => {
      if (config.guest) return config.cliUsage ? collectUsageFromCli({ env: hostEnv }) : { meters: [] };
      const settings = (await agentStore.settings().catch(() => null)) ?? {};
      const accounts = listClaudeAccounts(settings.claudeAccounts);
      const logins = accounts
        .filter((account) => account.configDir && account.present && !account.apiKeyFile)
        .map((account) => ({ id: account.id, label: account.label, credentialsFile: path.join(account.configDir, '.credentials.json') }));
      return collectUsage({ logins, personalLabel: accounts[0].label });
    },
    file: path.join(store.marbleDir, 'usage-last.json'),
  });

  const routes = createAgentRoutes({
    store: agentStore,
    runner,
    tools,
    pictures,
    shots,
    phonePages,
    hub,
    providers: liveProviders,
    writeOps,
    restore,
    maxBody: config.maxBodyBytes,
    gated: Boolean(config.secret),
    keys,
    // Starter credit's balance, read with this drive's own token.
    credit: createCreditReader({ url: config.creditUrl, token: config.creditToken }),
    anthropicBase: config.anthropicBase,
    openaiBase: config.openaiBase,
    skills,
    // Not a plain 60 s cache: the usage API rate-limits, and retrying on that
    // cadence keeps the limit tripped while the sliders read Unavailable. The
    // reader backs off and keeps serving the last good reading, on disk so a
    // restart mid-limit still has numbers.
    // On a drive hosted for someone else the meter never opens their login.
    // It shows nothing for Claude until Claude Code's own /usage can say the
    // plan's limits (usage.js, collectUsageFromCli; config.cliUsage says why).
    usage: usageReader,
    usageHistory: usageHistory ?? createUsageHistory(),
    root: config.root,
    streams,
    // The callout's suggestions for one element, on the same terms as
    // naming: the login's small model, and off where naming is off.
    offer: config.agentNaming ? (input) => writeOffer({ ...input, model: config.agentNamingModel, side }) : null,
    // A few words about the look of the page, as one rule (change-line.js),
    // on the same terms: the login's small model, off where naming is off.
    intent: config.agentNaming ? (input) => readIntent({ ...input, model: config.agentNamingModel, side }) : null,
    readSource: (docPath) => store.read(docPath),
    onLook: look,
    voice,
    voiceUsage: createVoiceUsage({ dir }),
    voiceTitles,
    voiceMaxSeconds: config.voiceMaxSeconds ?? 120,
    claudeSignIn: createClaudeSignIn({ waitMs: (config.claudeSignInSeconds ?? 600) * 1000, log }),
    codexSignIn: (options) => createCodexSignIn({ ...options, waitMs: (config.codexSignInSeconds ?? 900) * 1000 }),
    hostOwner: config.hostOwner ?? null,
    guest: Boolean(config.guest),
    // A sign-in, a sign-out or a key changes which CLI the side jobs run on.
    onAgentsChanged: () => side.forget(),
    log,
  });

  // Build mode (server/build): an app's marks, builds and pieces.
  const builds = createBuilds({
    buildStore: createBuildStore({ dir: path.join(store.marbleDir, 'builds') }),
    store,
    oplog,
    runner,
    agentStore,
    hub,
    startConversation: (body) => routes.startConversation(body),
    defaultProvider: () => routes.defaultProvider(),
    putDocument: putDocument ?? ((docPath, source, options) => createDocument(docPath, source, options)),
    moveDocument,
    freePath,
    // A comment is answered on the model and effort a new chat starts on, or
    // on the model chosen on the note it was sent from.
    reply: config.agentNaming ? async (input) => {
      const plan = replyPlan({ settings: await agentStore.settings(), provider: await routes.defaultProvider(), picked: input.model });
      // A comment on a page in a folder that keeps its own model is answered on that model.
      const pinned = input.docPath ? await folderModel({ driveRoot: config.root, target: input.docPath }).catch(() => null) : null;
      return writeReply({ ...input, ...plan, model: pinned?.model ?? claudeModelArg(plan.model, await sideClaudeVersion()), side, log });
    } : null,
    suggest: config.agentNaming ? (input) => suggestPieces({ ...input, model: config.agentNamingModel, side, log }) : null,
    driveRegions: createDriveIndex({ store }),
    // A build's sketches, photographed over the app for its brief.
    shoot: config.buildSketchShots ? (input) => shootSketches({ ...input, origin: origin(), cookie: browserPass?.() ?? null, log }) : null,
    // An ended build's summary is drawn once, by the drawer's skill, with a
    // larger model and longer to answer than a running drawing gets.
    drawSummary: drawSummary ?? (config.agentDrawing ? (input) => drawWithCli({ ...input, model: config.agentSummaryModel, timeout: 120_000, side, log }) : null),
    // Take back one build's own turns, op by op, leaving any other build's
    // work on the same app where it is (Stop, with builds side by side).
    undoTurns: async (turnIds) => {
      for (const id of [...turnIds].reverse()) {
        const turn = await agentStore.turn(id);
        if (!turn || turn.undoneAt || turn.status === 'queued' || turn.status === 'running') continue;
        const saved = normalizeUndo(await agentStore.undoRecords(id));
        await undoTurn({ records: saved.steps, restores: [], writeOps, restore, client: `agent-undo:${turn.conversationId}`, turn: id, log });
        await agentStore.updateTurn(id, { undoneAt: Date.now() });
      }
    },
    log,
  });
  await builds.boot();
  Object.assign(building, {
    plan: (turn, input) => builds.plan(turn, input),
    onEvent: (conversationId, event) => {
      builds.onEvent(conversationId, event).catch((err) => log.error(`[builds] ${err.message}`));
    },
  });
  routes.useBuilds(createBuildRoutes({ builds, hub, maxBody: config.maxBodyBytes, streams }));

  return {
    handle: routes.handle,
    /** Settings › Connectors' routes and the agents' proxy (server/connections), or null. */
    connections,
    startRun: routes.startRun,
    handleTools: routes.handleTools,
    /** Reading, for a door that is not a turn (server/connector): the same
     *  tools an agent reads with, under a reader of their own, so what they
     *  hand over is what an agent would be shown. Nothing that writes. */
    read: (name, input) => (READS.has(name) ? tools.call(name, input, CONNECTOR_READER) : { error: `no tool "${name}"` }),
    watchdog: (docPath, sha) => runner.watchdog(docPath, sha),
    documentTouched: (docPath, sha) => runner.documentTouched(docPath, sha),
    /** The version a conversation's file-tool write to this document was made
     *  on, as far as this host can tell (server/agent/tools.js), or null. */
    baseFor: (conversationId, docPath) => tools.fileBase(conversationId, docPath),
    /** That write landed as version `v`. */
    noteBase: (conversationId, docPath, v) => tools.noteWrote(conversationId, docPath, v),
    running: () => runner.running(),
    /** The plans' usage, as the Usage tab reads it (cached, backs off on limits). */
    usage: usageReader,
    store: agentStore,
    runner,
    hub,
    /** The small jobs' model (side-model.js), for the host's own side jobs. */
    side,
    /** A document moved (server/app.js): the conversations aimed at it aim
     *  where it went, so the next turn writes to the document and not to its
     *  old address. `at` maps an old path to its new one, or null. */
    builds,
    /** Chats kept as files (chat-files.js), or null where they are not. */
    chatFiles,
    async followMove(at) {
      // First, so a turn starting while the chats follow already goes by the
      // folder's new name.
      try {
        const accounts = followAccounts((await agentStore.settings()).claudeAccounts, at);
        if (accounts) await agentStore.saveSettings({ claudeAccounts: accounts });
      } catch (err) {
        log.error(`[accounts] the folders' logins did not follow a move: ${err.message}`);
      }
      await builds.move(at).catch((err) => log.error(`[builds] ${err.message}`));
      const every = [...await agentStore.conversations(), ...await agentStore.conversations({ archived: true })];
      // A chat's own file moved: the chat goes with it.
      await chatFiles?.followMove(at, every).catch((err) => log.error(`[chats] ${err.message}`));
      for (const summary of every) {
        const next = at(summary.target);
        if (!next) continue;
        // Not news: a moved folder must not bring its every old chat back as
        // one that was just active.
        await agentStore.updateConversation(summary.id, { target: next }, { touch: false });
        hub.publish(summary.id, { type: 'meta' }, await agentStore.summary(summary.id));
      }
    },
    async close() {
      routes.close();
      await runner.close();
      // The last turns' files are written before the host lets go of the drive.
      await chatFiles?.idle().catch((err) => log.error(`[chats] ${err.message}`));
      hub.close();
      await lock.release();
    },
  };
}
