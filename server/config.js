// Every knob, read once, with the default written next to it.
//
// A deployment is configured by environment because a container is, and the
// alternative — a config file inside the drive root — would be a document the
// Drive can see and edit, which is a lovely idea and a terrible way to hold the
// secret that guards it.

import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { parseDoorKeys } from './door.js';

/** An http(s) origin, or null: a path or a query on it would only mislead. */
function originOf(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

export function loadConfig(env = process.env) {
  // Read off the env that was handed in, not off `process.env` — a test that
  // builds a second configuration to check the gate has to be able to say so
  // without editing the environment of the whole process.
  const str = (name, fallback) => {
    const value = env[name];
    return value === undefined || value === '' ? fallback : value;
  };

  const num = (name, fallback) => {
    const value = Number(env[name]);
    return Number.isFinite(value) ? value : fallback;
  };

  const bool = (name, fallback) => {
    const value = str(name, null);
    if (value === null) return fallback;
    return /^(1|true|yes|on)$/i.test(value);
  };

  // The drive root is the only path anything needs to know. Documents live
  // under it; so does the single `.marble/` that holds the history and the op
  // log. One tree, decided here, so that a deployment cannot end up with the
  // two this checkout's ancestor had.
  const root = path.resolve(str('MARBLE_DRIVE_ROOT', path.join(process.cwd(), 'drive')));

  // G2's switch. Unset is G0/G1 unchanged: one drive at `root`, the gate in
  // front of it. Set it and the host is multi-tenant — every account and every
  // person's drive lives under here, and `MARBLE_DRIVE_ROOT` is ignored. See
  // docs/ACCOUNTS.md.
  //
  //   <data>/accounts/     the identity log — not under any drive root
  //   <data>/users/<id>/   one person's drive, exactly what `root` is today
  const dataDir = str('MARBLE_DRIVE_DATA', null);
  const dataResolved = dataDir ? path.resolve(dataDir) : null;

  // Marble's history module resolves its own directory from MARBLE_APPS, and it
  // reads it when it is called rather than when it is imported. Pointing it at
  // the drive root is what makes `<root>/.marble/` the one history tree — the
  // two this checkout's ancestor had were a `npm run dev` tree and a
  // `marble <path>` tree, and a deployment can only have one.
  //
  // Set on the real environment as well as the one handed in, because the code
  // that reads it lives in another package and only ever sees `process.env`.
  env.MARBLE_APPS = root;
  process.env.MARBLE_APPS = root;

  // A tab rests, closing its streams, once hidden this long or shown with no
  // input this long (runtime/tab-rest.js, which reads them off its tag).
  const tabHiddenSeconds = num('MARBLE_DRIVE_TAB_HIDDEN_SECONDS', 60);
  const tabIdleMinutes = num('MARBLE_DRIVE_TAB_IDLE_MINUTES', 10);

  return {
    root,
    port: num('PORT', 4400),
    portIsExplicit: Boolean(str('PORT', null)),
    // Loopback. The way in from another device is a proxy on this machine —
    // Tailscale Serve, see docs/DEPLOY.md — and a container, which has to
    // listen on every interface to be reached at all, says so in its image.
    host: str('HOST', '127.0.0.1'),

    // The document the Drive lands on. An ordinary document with no standing —
    // delete it and `/` falls back to whatever exists.
    home: str('MARBLE_DRIVE_HOME', 'drive'),

    // `/today`'s bookmark: a stable address for whichever document a
    // recurring skill keeps mirroring the latest run into. Unset here, the
    // drive's own `drive.json` names it (server/drive-settings.js); named
    // nowhere, `/today` lands on whatever's newest, like `/`.
    latestDoc: str('MARBLE_DRIVE_LATEST_DOC', null),

    // Push to the owner's iPhone (server/apns.js): the .p8 key from their
    // Apple Developer account, its Key ID, their Team ID and the app's bundle
    // id. Without the first three the app hears only while it is open.
    apnsKeyFile: str('MARBLE_APNS_KEY_FILE', null),
    apnsKeyId: str('MARBLE_APNS_KEY_ID', null),
    apnsTeamId: str('MARBLE_APNS_TEAM_ID', null),
    apnsTopic: str('MARBLE_APNS_TOPIC', 'app.marbledrive.Marble'),

    // G0's gate. Unset means an open host, which is right for a laptop and
    // wrong for anything with a domain in front of it — so it says so, loudly,
    // once, at boot. On a multi-tenant host this same value is the session
    // signing key rather than a password, and it is required: an unsigned
    // multi-tenant session is every account at once.
    secret: str('MARBLE_DRIVE_SECRET', null),
    cookieName: str('MARBLE_DRIVE_COOKIE', 'marble_drive'),
    sessionCookie: str('MARBLE_DRIVE_SESSION_COOKIE', 'marble_session'),
    // The door (server/door.js): people sign in at marbledrive.app, and the
    // edge hands their browser a pass this drive checks with public keys.
    // All three set, or the door is not there and the gate decides alone.
    // A malformed key list stops the boot, naming the setting, not its value.
    doorKeys: parseDoorKeys(str('MARBLE_DOOR_KEYS', null)),
    doorName: str('MARBLE_DOOR_NAME', null),
    doorOwner: str('MARBLE_DOOR_OWNER', null),
    // A drive on the PC with no door in front of it (docs/HOSTING.md, "Direct
    // mode"): marble-host signs its pass, and the person's sign-in link brings
    // it to this drive's /enter.
    doorDirect: bool('MARBLE_DOOR_DIRECT', false),
    // `on`: the passphrase form and the door, as before. `tools`: browsers come
    // in by the door; the passphrase is still a bearer for scripts and still
    // opens the drive at 127.0.0.1, but not through a tunnel or the edge.
    // Anything else is `on`, so a typo never locks anyone out.
    gateMode: /^tools$/i.test(str('MARBLE_DRIVE_GATE', 'on')) ? 'tools' : 'on',
    sessionDays: num('MARBLE_DRIVE_SESSION_DAYS', 30),
    secureCookie: bool('MARBLE_DRIVE_SECURE_COOKIE', str('NODE_ENV', '') === 'production'),
    // The address other people reach this drive at, when it is not the one
    // its owner has open: a drive at home on the Mac is opened at 127.0.0.1,
    // and a share link made there would open only on that Mac. Share links
    // are written against this origin (`https://dora.marbledrive.app`).
    publicUrl: originOf(str('MARBLE_DRIVE_PUBLIC_URL', null)),
    // A shared part's link has a picture of it, for the app it is pasted in
    // (server/part-picture.js). Drawn by the Chromium the agents use.
    partPictures: bool('MARBLE_PART_PICTURES', true),
    // Pictures of documents for the Drive's map (server/doc-picture.js), drawn
    // by the same Chromium.
    docPictures: bool('MARBLE_DOC_PICTURES', true),
    // Slack, as a place shared parts open (server/hosts/slack.js). Both, from
    // the owner's own Slack app, or the drive answers Slack nothing.
    slackSigningSecret: str('MARBLE_SLACK_SIGNING_SECRET', null),
    slackBotToken: str('MARBLE_SLACK_BOT_TOKEN', null),

    // Multi-tenant, or not, and where its data lives. `accountsDir` is
    // deliberately not under any drive root — a file the Drive can see is a
    // file it can edit, and a password hash is not content.
    multiTenant: Boolean(dataResolved),
    dataDir: dataResolved,
    accountsDir: dataResolved ? path.join(dataResolved, 'accounts') : null,
    usersDir: dataResolved ? path.join(dataResolved, 'users') : null,

    // Per account, once there is more than one: a document ceiling and a byte
    // ceiling, checked against what `marble-drive weigh` already computes.
    quotaDocs: num('MARBLE_DRIVE_QUOTA_DOCS', 500),
    quotaBytes: num('MARBLE_DRIVE_QUOTA_BYTES', 512 * 1024 * 1024),

    // Backups off the box. A directory is the honest default: a bind mount, a
    // network share, or a path something else syncs to object storage. A
    // command is the escape hatch for the object storage case proper.
    backupDir: str('MARBLE_DRIVE_BACKUP_DIR', null),
    backupCommand: str('MARBLE_DRIVE_BACKUP_CMD', null),
    backupEveryMinutes: num('MARBLE_DRIVE_BACKUP_MINUTES', 60),
    backupKeep: num('MARBLE_DRIVE_BACKUP_KEEP', 24),

    // A run the host starts on its own once a day: at `dayAt` (HH:MM) in
    // `dayZone`, `dayPrompt` aimed at `dayTarget`. Off unless both a time and
    // a target are set. A sprite asleep at that hour runs it on waking.
    dayAt: str('MARBLE_DRIVE_DAY_AT', null),
    dayZone: str('MARBLE_DRIVE_DAY_TZ', 'America/Los_Angeles'),
    dayPrompt: str('MARBLE_DRIVE_DAY_PROMPT', '/my-day'),
    dayTarget: str('MARBLE_DRIVE_DAY_TARGET', null),
    // Automations whose data-marble-on is a schedule run on it, in dayZone
    // (server/alive.js). On unless turned off.
    alive: bool('MARBLE_DRIVE_ALIVE', true),

    // A document that carries megabytes of base64 is the case blobs exist for,
    // and `marble-drive weigh` is how you find out before deciding.
    maxBodyBytes: num('MARBLE_DRIVE_MAX_BODY', 16 * 1024 * 1024),
    maxBlobBytes: num('MARBLE_DRIVE_MAX_BLOB', 64 * 1024 * 1024),
    // A file that is not a document is streamed to disk rather than held, so
    // this is a ceiling on a mistake, not on memory. A long 4K video fits; the
    // disk is checked separately (server/uploads.js).
    maxFileBytes: num('MARBLE_DRIVE_MAX_FILE', 20 * 1024 * 1024 * 1024),
    // A big file goes up in chunks of this size through a session, so a
    // dropped connection costs one chunk and a proxy never sees the whole file.
    uploadChunkBytes: num('MARBLE_DRIVE_UPLOAD_CHUNK', 32 * 1024 * 1024),
    // Room kept back on the drive's disk: an upload that would leave less than
    // this is refused before a byte is sent.
    uploadMarginBytes: num('MARBLE_DRIVE_UPLOAD_MARGIN', 1024 * 1024 * 1024),
    // A path on the disk the drive's own disk lives on, when that is a file on
    // a bigger one (WSL's virtual disk on C:, so /mnt/c on the PC): the Drive's
    // storage meter counts that disk's size and room (server/storage.js).
    storageVolume: str('MARBLE_DRIVE_STORAGE_VOLUME', null),
    // An upload is timed by silence, not by length: a 2 GB file over a slow
    // link takes as long as it takes, and one that stops sending is cut.
    uploadIdleSeconds: num('MARBLE_DRIVE_UPLOAD_IDLE_SECONDS', 60),
    // macOS's own thumbnailer, for the kinds a page cannot draw itself. On by
    // default where it exists; off makes a Mac behave like any other host.
    quicklook: bool('MARBLE_DRIVE_QUICKLOOK', true),
    // A Fly Sprite's own API. Present only on a sprite; there, the host holds
    // a task on it while work runs so the sprite cannot pause mid-turn.
    spriteSocket: str('MARBLE_DRIVE_SPRITE_SOCKET', '/.sprite/api.sock'),
    // The console: every drive, from one page (server/console). admin-p2 only.
    console: bool('MARBLE_DRIVE_CONSOLE', false),
    // Publish: commit and push a folder that is its own git repository
    // (server/git.js). Off by default, and off anyway without a passphrase.
    git: bool('MARBLE_DRIVE_GIT', false),
    // Stop the heaviest thing an agent runs before the machine runs out of
    // memory (server/memory-guard.js); off only to see a machine without it.
    memoryGuard: bool('MARBLE_DRIVE_MEMORY_GUARD', true),
    // Bring this drive's own app pages (Drive, Agents, Chat, Board, notes made
    // from the Note starter) forward to the templates this release ships, by a
    // three-way merge that keeps what their owner changed (server/app-updates.js).
    // Off for a drive whose pages are where the templates come from.
    appUpdates: bool('MARBLE_DRIVE_APP_UPDATES', true),
    consoleOrg: str('MARBLE_DRIVE_CONSOLE_ORG', 'marble-drive'),
    consoleSrc: str('MARBLE_DRIVE_CONSOLE_SRC', '/home/sprite/src'),
    consoleSprite: str('MARBLE_DRIVE_CONSOLE_SPRITE', 'sprite'),
    // The drive a change is tried on before everyone's. Unset, it is the
    // owner's own trial, t-<HUB_DRIVE>, when the hub settings name a drive.
    consoleTrial: str('MARBLE_DRIVE_CONSOLE_TRIAL', ''),
    consoleSelf: str('MARBLE_DRIVE_CONSOLE_SELF', ''),
    // The Console's people on the PC (server/console/pchost.js): marble-host's
    // and the door's settings files, and the backups' status folder. Unset, a
    // drive running from a release reads the owner's own files in
    // ~/.config/marble-drive; a checkout (a test, a dev host) reads only the
    // files it is pointed at, so no test reaches the owner's door.
    consoleHostEnv: str('MARBLE_DRIVE_CONSOLE_HOST_ENV', ''),
    consoleDoorEnv: str('MARBLE_DRIVE_CONSOLE_DOOR_ENV', ''),
    consoleBackupStatus: str('MARBLE_DRIVE_CONSOLE_BACKUP_STATUS', '/var/lib/marble-backup/status'),
    // What keeps a sprite awake with no tab open (server/hold.js). A question
    // nobody answers holds it this long; work that has stopped getting anywhere
    // this long; anything at all this long after anyone last used the drive.
    // Letting go freezes the work, it does not end it.
    tabHiddenSeconds,
    tabIdleMinutes,
    // A live stream whose tab has gone this long unused is closed (server/streams.js).
    // Unless set, it outlasts the tab's own limits: a tab says it is used only
    // on input while shown, so it can sit idle and then hidden, silent the
    // whole time, and a shorter cut would put to sleep a drive its limits were
    // raised to keep up.
    streamUnusedMinutes: num('MARBLE_DRIVE_STREAM_UNUSED_MINUTES', Math.max(15, tabIdleMinutes + tabHiddenSeconds / 60 + 1)),
    askHoldMinutes: num('MARBLE_DRIVE_ASK_HOLD_MINUTES', 10),
    noProgressMinutes: num('MARBLE_DRIVE_NO_PROGRESS_MINUTES', 30),
    awakeMaxHours: num('MARBLE_DRIVE_AWAKE_MAX_HOURS', 24),

    open: bool('MARBLE_DRIVE_OPEN', false),
    // The hub (server/hub/): a file of settings when this drive has two homes
    // (the owner's Mac and Fly), unset for every other drive. Never defaulted,
    // so a test host or the dev checkout can never upload anything.
    hubEnv: str('MARBLE_HUB_ENV', null),

    // Agents: Claude, Cursor or Codex running on this machine and editing the
    // drive through Marble's tools. Off unless asked for, because it is a
    // process on this machine acting for whoever got through the gate. See
    // docs/AGENTS.md.
    agents: bool('MARBLE_DRIVE_AGENTS', false),
    // The drive as an MCP server for Claude and ChatGPT (server/connector):
    // /mcp, with an OAuth sign-in the owner says yes to. Off unless asked for,
    // and never on a host without a gate or on one shared by many.
    connector: bool('MARBLE_DRIVE_CONNECTOR', false),
    agentProvider: str('MARBLE_DRIVE_AGENT_PROVIDER', 'claude-subscription'),
    // Starter credit (docs/ACCOUNTS.md): the credit proxy's address and this
    // drive's own token for it, written by the door when it makes the drive.
    // With both, Claude can run as claude-credit before anyone brings a key.
    creditUrl: str('MARBLE_CREDIT_URL', null),
    creditToken: str('MARBLE_CREDIT_TOKEN', null),
    // One switch that holds every provider down to the 2026-09-16 boundary,
    // whatever each adapter declares. The rollback, if a full turn goes wrong.
    agentPower: str('MARBLE_DRIVE_AGENT_POWER', ''),
    // Each conversation's scratch workspace. Deliberately not under the drive
    // root: an agent's own tools should find nothing there worth touching.
    agentWorkdir: path.resolve(str('MARBLE_DRIVE_AGENT_WORKDIR', path.join(os.homedir(), '.cache', 'marble-drive', 'agents'))),
    // Whether a new chat gets named by a model once its first turn is over.
    // On, because the alternative is a board of prompt fragments; a switch,
    // because it spawns a CLI of its own and a test host wants none of that.
    agentNaming: bool('MARBLE_DRIVE_AGENT_NAMING', true),
    // Whether every chat is also kept as a file in Chats/, its turns filed
    // as they end (server/agent/chat-files.js). On; a switch, so a drive can
    // keep its chats in the agent store alone.
    chatFiles: bool('MARBLE_DRIVE_CHAT_FILES', true),
    // Which model writes those names. Small and fast on purpose.
    agentNamingModel: str('MARBLE_DRIVE_AGENT_NAMING_MODEL', 'haiku'),
    // Whether a small model draws each turn's progress widget while it runs
    // (server/agent/drawer.js). Off wherever naming is off unless set: both
    // spawn a CLI of their own, and a test host wants neither.
    agentDrawing: bool('MARBLE_DRIVE_AGENT_DRAWING', bool('MARBLE_DRIVE_AGENT_NAMING', true)),
    agentDrawingModel: str('MARBLE_DRIVE_AGENT_DRAWING_MODEL', 'haiku'),
    // Whether a model designs the phone's boards (server/glance-keeper.js):
    // the agents' when the shape of the work changes, the drive's now and
    // then. Off, the rules design both.
    glanceDesign: bool('MARBLE_DRIVE_GLANCE_DESIGN', bool('MARBLE_DRIVE_AGENT_DRAWING', bool('MARBLE_DRIVE_AGENT_NAMING', true))),
    glanceModel: str('MARBLE_DRIVE_GLANCE_MODEL', 'haiku'),
    glanceDriveModel: str('MARBLE_DRIVE_GLANCE_DRIVE_MODEL', 'sonnet'),
    // Which model draws a build's summary when it ends (server/build/summary.js):
    // once per build, read in full, so a larger one than the running drawings.
    agentSummaryModel: str('MARBLE_DRIVE_AGENT_SUMMARY_MODEL', 'sonnet'),
    // Whether a build photographs the sketches it takes over the app, in a
    // headless Chromium, for its brief (server/build/shots.js).
    buildSketchShots: bool('MARBLE_DRIVE_BUILD_SKETCH_SHOTS', true),
    agentStallMinutes: num('MARBLE_DRIVE_AGENT_STALL_MINUTES', 30),
    // 0 is no cap: every conversation the person has started runs at once.
    agentMaxRunning: num('MARBLE_DRIVE_AGENT_MAX_RUNNING', 0),
    // 0 is no cap: a person stops a turn, a timer does not.
    agentMaxMinutes: num('MARBLE_DRIVE_AGENT_MAX_MINUTES', 0),
    // API keys the settings panel writes. Gitignored, and not under the drive
    // root, so a backup of `.marble/` does not take them. Every key an agent
    // reads or is given goes through this one file. A drive hosted for
    // someone else is always told where its own is (run-guest); were it not,
    // it would still keep it in its own home, never beside the release that
    // every such drive shares.
    agentKeysFile: path.resolve(str('MARBLE_DRIVE_AGENT_KEYS', str('MARBLE_GUEST', '') === '1'
      ? path.join(str('HOME', os.homedir()), '.config', 'marble-drive', 'agent-keys')
      : path.join(process.cwd(), '.agent-keys.local'))),
    // The tokens of the accounts connected in Settings › Connectors
    // (server/connections): outside the drive for the same reason as the keys,
    // and one file per drive, so two drives on one machine never share a login.
    connectionsFile: path.resolve(str('MARBLE_DRIVE_CONNECTIONS_FILE', path.join(str('HOME', os.homedir()), '.config', 'marble-drive', 'connections',
      `${crypto.createHash('sha256').update(root).digest('hex').slice(0, 16)}.json`))),
    // Where a pasted API key is checked before it is kept (server/agent/key-check.js).
    anthropicBase: str('MARBLE_DRIVE_ANTHROPIC_BASE', 'https://api.anthropic.com'),
    openaiBase: str('MARBLE_DRIVE_OPENAI_BASE', 'https://api.openai.com'),
    // The longest clip voice sends to be written down (server/agent/voice).
    voiceMaxSeconds: num('MARBLE_DRIVE_VOICE_MAX_SECONDS', 120),
    // How long Connect your Claude waits for the code from Claude's page
    // before it ends the sign-in it started (server/agent/claude-signin.js).
    claudeSignInSeconds: num('MARBLE_DRIVE_CLAUDE_SIGNIN_SECONDS', 600),
    // How long ChatGPT's device sign-in waits for the person on OpenAI's page:
    // the life of its one-time code (server/agent/codex-signin.js).
    codexSignInSeconds: num('MARBLE_DRIVE_CODEX_SIGNIN_SECONDS', 900),
    // A drive hosted for someone else on the owner's PC (docs/HOSTING.md,
    // "Other people's drives on the PC"): run-guest sets MARBLE_GUEST=1. Such
    // a drive reads nothing of its agent's login (the usage meter waits for
    // the CLI to say), has no starter credit, and keeps its keys only in its
    // own file.
    guest: str('MARBLE_GUEST', '') === '1',
    // Whether a guest's usage meter asks Claude Code's own `/usage`. Off: in
    // print mode Claude Code 2.1.281 answers `/usage` with a breakdown of what
    // used the plan, not its limits, so there is nothing for the meter to read,
    // and each ask starts a whole Claude Code (about 6 s and 9 s of CPU, seen on
    // the PC on Oct 25). Until a version prints the limits, a guest shows no
    // Claude meter, which locks nothing: an unknown meter never greys a model.
    cliUsage: bool('MARBLE_DRIVE_CLI_USAGE', false),
    // Who hosts this drive, for words like "Dora never sees your password".
    // A plain name or nothing: it is shown on the page as it is.
    hostOwner: (() => {
      const name = str('MARBLE_HOST_OWNER', '').replace(/\s+/g, ' ').trim();
      return /^[\p{L}\p{M}][\p{L}\p{M}' .-]{0,39}$/u.test(name) ? name : null;
    })(),
    // A drive whose person is taking part in the probe study, with their
    // consent on file: marble-host writes MARBLE_STUDY=1 then, and takes it
    // away once they leave (docs/HOSTING.md, "The study on each drive"). It
    // seeds the Study page and answers GET /health/study.
    study: str('MARBLE_STUDY', '') === '1',

    // Recursive Subquestions on Monitor. The key never lives in a document.
    typesafeApiKey: str('TYPESAFE_API_KEY', null),

    // Fast GenUI: where Space₀ lives. Read-only to the host. The default is
    // where the build that makes the Atlas writes it in a drive.
    genuiAtlas: path.resolve(str('MARBLE_DRIVE_GENUI_ATLAS', path.join(root, 'Research', 'Design Pattern Generation', 'atlas.json'))),
  };
}

export const config = loadConfig();
