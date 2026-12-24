// Claude Code as a Marble agent.
//
// Two invocations, one per capability. A `documents` turn is the 2026-09-16
// spike: no built-in tools (`--tools ""`), only the marble MCP server, no user
// settings (`--setting-sources project` over an empty workspace), prompt on
// stdin. A `full` turn is the 2026-09-18 one: the CLI exactly as the terminal
// runs it — the person's own settings, plugins, skills, hooks, memory, MCP
// servers and subagents — with Marble's MCP server added by `--mcp-config`,
// the working directory set to the conversation's project, and permission
// prompts routed back to Marble over stream-json stdin so the person can
// answer them from the drawer.
//
// The providers differ only in billing: the subscription gets no API key in
// its environment, so the CLI uses its own login (or the long-lived token an
// older Connect your Claude kept, CLAUDE_CODE_OAUTH_TOKEN); the API provider
// hands it one; and starter credit (claude-credit) hands it the drive's own
// credit token with ANTHROPIC_BASE_URL pointed at the credit proxy
// (worker/src/credit.js), which adds the owner's key on the way to Anthropic.

import fs from 'node:fs';
import path from 'node:path';

import { ANSWER_ALLOWED, ANSWER_CLI_TOOLS } from '../answer.js';
import { CLAUDE_MODES } from '../catalog.js';
import { claudeLoginFor, readApiKey } from '../claude-accounts.js';
import { pickEnv } from '../env.js';
import { instructionsFor } from '../instructions.js';
import { PLUGIN_DIR } from '../skills.js';
import { runCommand } from './exec.js';
import { writePrivateFile } from './private-file.js';

export const CLAUDE_MODELS = [
  { id: 'haiku', label: 'Haiku 4.5' },
  { id: 'sonnet', label: 'Sonnet 5' },
  { id: 'opus-5-5', label: 'Opus 5.5' },
  { id: 'opus', label: 'Opus 5.6' },
  { id: 'fable', label: 'Fable 5.2' },
];
// The picker keeps the family id (`opus`) so a saved conversation still
// selects it, and the id maps to the newest Opus the installed CLI knows.
// Claude Code 2.1.280 is the first build that accepts the Opus 5.5 API id.
// 2.1.278 rejects `claude-opus-5-5[1m]` outright ("version 2.1.280 or newer is
// required") and runs the bare alias `opus`. `[1m]` is the CLI's hint that an
// unrecognized model has a 1M window; it is stripped before the request.
// Opus 5.5's window is 1M (platform.claude.com, 2026-09-22). Opus 5.6 is known
// from 2.1.354: 2.1.340 still runs `claude-opus-5-6[1m]` but warns it does not
// recognize it, and from 2.1.354 the bare `opus` is Opus 5.6 at 1M (checked
// 2026-12-22). `opus-5-5` is Opus 5.5 by name, for a chat that wants the one
// before. A folder that has to stay on Opus 5.5 says so in its own
// .claude/settings.json (folder-model.js).
// Fable 5.2 is the same story at 2.1.290: 2.1.281 refuses `claude-fable-5-2`
// ("version 2.1.290 or newer is required") and its `fable` is Fable 5.1, and
// 2.1.290 runs the id but gives it a 200K window without the hint. From
// 2.1.321 the bare `fable` is Fable 5.2 at 1M (checked 2026-11-09).
const claudeCodeAtLeast = (version, least) => {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(String(version ?? ''));
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (major !== 2 || minor !== 1) return major > 2 || (major === 2 && minor > 1);
  return patch >= least;
};
export const claudeCodeAcceptsOpus55 = (version) => claudeCodeAtLeast(version, 280);
export const claudeCodeAcceptsOpus56 = (version) => claudeCodeAtLeast(version, 354);
export const claudeCodeAcceptsFable52 = (version) => claudeCodeAtLeast(version, 290);

export function claudeModelArg(model, version) {
  if (model === 'opus' && claudeCodeAcceptsOpus56(version)) return 'claude-opus-5-6[1m]';
  if (model === 'opus' && claudeCodeAcceptsOpus55(version)) return 'claude-opus-5-5[1m]';
  // A CLI too old for the id runs its own Opus, as `opus` does there.
  if (model === 'opus-5-5') return claudeCodeAcceptsOpus55(version) ? 'claude-opus-5-5[1m]' : 'opus';
  if (model === 'fable' && claudeCodeAcceptsFable52(version)) return 'claude-fable-5-2[1m]';
  return model;
}
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
// A chat that switched agents can still carry the last one's model or effort.
// Claude would refuse those outright, so they are left out and Claude runs on
// the person's own settings instead.
const OTHER_AGENTS_MODEL = /^(gpt|o\d|codex|grok|composer|auto$)/i;
const claudeModel = (model) => (model && !OTHER_AGENTS_MODEL.test(String(model)) ? model : null);
const claudeEffort = (effort) => (CLAUDE_EFFORTS.includes(effort) ? effort : null);
// The request id Marble gives the stream-json initialize handshake. Its reply
// carries the CLI's own skills list.
export const INIT_REQUEST_ID = 'marble-init';
// The longest one Bash command of a full agent may ask for: half an hour, the
// stall rule's default, against the CLI's own ten minutes.
export const BASH_MAX_TIMEOUT_MS = 30 * 60_000;
const SUMMARY = 200;
const TAIL = 600;

const toolName = (name) => String(name ?? '').replace(/^mcp__[a-zA-Z0-9_-]+__/, '');
const textOf = (content) =>
  Array.isArray(content) ? content.filter((b) => b.type === 'text').map((b) => b.text).join('') : String(content ?? '');
const skill = (name, description = '') => ({ id: String(name), name: String(name), description: String(description ?? '') });

// A tool that failed and a tool that was refused read the same on the wire —
// `is_error: true` — but they mean opposite things to the person watching. A
// command that exited 1 is the agent's own business; a refusal is a decision
// someone made, and the only one worth putting the word "Blocked" on. The CLI
// says which in the text: the auto-mode classifier names itself, a permission
// rule or handler says the request was denied, and a hook says it blocked.
const DENIAL = /\b(denied by the Claude Code auto mode classifier|permission (?:for this action |to use [^\n]*?)?(?:was |is )?denied|requested permissions[^\n]*?(?:denied|rejected)|operation not permitted by (?:a )?hook|blocked by (?:a )?hook)\b/i;

export const isDenial = (text) => DENIAL.test(String(text ?? ''));

// What the credit proxy answers at a drive's cap: a 402 billing_error saying
// "Starter credit used up". The CLI prints the status and the body.
const CREDIT_USED_UP = /starter credit used up|\b402\b[^\n]*billing_error|billing_error[^\n]*\b402\b/i;
export const creditUsedUp = (text) => CREDIT_USED_UP.test(String(text ?? ''));
/** The two settings that put a drive on starter credit, or null. */
export function creditSettings(env = {}) {
  const url = String(env.MARBLE_CREDIT_URL ?? '').trim().replace(/\/+$/, '');
  const token = String(env.MARBLE_CREDIT_TOKEN ?? '').trim();
  return /^https?:\/\/\S+$/.test(url) && token ? { url, token } : null;
}

/** One line of `claude -p --output-format stream-json` as the runner's events.
 *  `state` is the runner's per-turn scratch: what a line means can depend on
 *  the lines before it. */
export function parseClaudeLine(line, state = {}) {
  const e = JSON.parse(line);
  switch (e.type) {
    case 'system': {
      // Work the CLI is carrying that its own result does not wait for: a
      // subagent, a backgrounded command. Every task the CLI starts is
      // announced, and every task that ends is notified — including, on a
      // resumed session, tasks this process never started, which is why the
      // count is a set and not a tally.
      if (e.subtype === 'task_started' || e.subtype === 'task_notification') {
        const tasks = (state.tasks ??= new Set());
        if (e.subtype === 'task_started') tasks.add(e.task_id);
        else tasks.delete(e.task_id);
        return [{ type: 'background', pending: tasks.size }];
      }
      // The CLI's own list of what is still out, whenever it changes: the
      // count follows it, so a notification that never came cannot hold a
      // turn open.
      if (e.subtype === 'background_tasks_changed' && Array.isArray(e.tasks)) {
        state.tasks = new Set(e.tasks.map((t) => t?.task_id).filter(Boolean));
        return [{ type: 'background', pending: state.tasks.size }];
      }
      if (e.subtype !== 'init') return [];
      const events = [];
      if (e.session_id) events.push({ type: 'session', id: e.session_id });
      const names = Array.isArray(e.slash_commands) ? e.slash_commands : [];
      if (names.length) {
        events.push({ type: 'catalog', skills: names.map((name) => skill(name)), agents: Array.isArray(e.agents) ? e.agents : [] });
      }
      return events;
    }

    // The CLI needs the person: a permission prompt, or AskUserQuestion.
    case 'control_request': {
      const r = e.request ?? {};
      if (r.subtype !== 'can_use_tool') return [];
      return [{
        type: 'ask',
        requestId: e.request_id,
        tool: r.tool_name,
        displayName: r.display_name ?? r.tool_name,
        input: r.input ?? {},
        interactive: Boolean(r.requires_user_interaction),
      }];
    }

    // The answer to our initialize handshake lists the CLI's skills with
    // descriptions; any other reply is bookkeeping.
    case 'control_response': {
      const r = e.response ?? {};
      if (r.request_id !== INIT_REQUEST_ID || !Array.isArray(r.response?.commands)) return [];
      return [{ type: 'catalog', skills: r.response.commands.map((c) => skill(c.name, c.description)) }];
    }

    // A line with a parent_tool_use_id belongs to a subagent working inside a
    // tool call, not to the turn itself.
    case 'stream_event': {
      if (e.parent_tool_use_id) return [];
      const delta = e.event?.delta;
      return e.event?.type === 'content_block_delta' && delta?.type === 'text_delta' && delta.text
        ? [{ type: 'text.delta', text: delta.text }]
        : [];
    }

    case 'assistant': {
      if (e.parent_tool_use_id) return [];
      const events = [];
      for (const block of e.message?.content ?? []) {
        if (block.type === 'text' && block.text) events.push({ type: 'text', text: block.text });
        if (block.type === 'tool_use') {
          events.push({ type: 'tool.call', name: toolName(block.name), input: block.input ?? {}, callId: block.id });
        }
      }
      return events;
    }

    case 'user': {
      if (e.parent_tool_use_id) return [];
      const events = [];
      for (const block of e.message?.content ?? []) {
        if (block.type !== 'tool_result') continue;
        const text = textOf(block.content);
        events.push({
          type: 'tool.result',
          callId: block.tool_use_id,
          ok: !block.is_error,
          denied: Boolean(block.is_error) && isDenial(text),
          summary: text.slice(0, SUMMARY),
          // Not stored: the runner hands it to the progress drawer and drops
          // it. A test run prints its counts at the end, past the summary.
          ...(text.length > SUMMARY ? { tail: text.slice(-TAIL) } : {}),
        });
      }
      return events;
    }

    case 'result': {
      // A result with no model turns behind it is not an answer. It is what
      // the CLI prints when it flushes a notification queued before this
      // process existed, ahead of reading the prompt it was given. Treating
      // it as the end closed stdin under an agent that had not begun.
      if (e.num_turns === 0) return [];
      const usage = e.usage ?? {};
      return [
        {
          type: 'usage',
          costUsd: e.total_cost_usd ?? null,
          inputTokens: usage.input_tokens ?? null,
          outputTokens: usage.output_tokens ?? null,
        },
        // `error_max_turns` and friends arrive with is_error false.
        e.is_error || e.subtype !== 'success'
          ? { type: 'done', ok: false, error: String(e.result || e.subtype || 'Claude reported an error') }
          : { type: 'done', ok: true },
      ];
    }

    default:
      return [];
  }
}

// A folder of the drive can be worked on under another Claude login (a
// second plan, say), and a chat can be put on one by hand
// (claude-accounts.js). This is the folder rule alone, kept for its callers:
// the config dir a turn on `target` gets, or null for the default login.
export function claudeAccountFor(target, accounts, exists = fs.existsSync) {
  if (typeof target !== 'string' || !target || !Array.isArray(accounts)) return null;
  return claudeLoginFor({ target, entries: accounts, exists }).configDir ?? null;
}

export function createClaudeProvider({ auth = 'subscription', exec = runCommand, env = process.env, secrets, version = null } = {}) {
  const api = auth === 'api';
  const credit = auth === 'credit';
  const live = () => ({ ...env, ...(typeof secrets === 'function' ? secrets() : secrets ?? {}) });
  let cliVersion = version;
  // One name for both: which one pays is a switch in Agents settings, not a
  // second agent to pick (server/agent/routes.js, claudeAuth).
  const label = 'Claude';

  return {
    id: api ? 'claude-api' : credit ? 'claude-credit' : 'claude-subscription',
    label,
    capability: 'full',

    async detect() {
      // The same allowlist a turn starts from. Asked with a key in the
      // environment, the CLI answers about the key, so the subscription is
      // asked without one. `secrets` is read now, not at boot, so a key set
      // in the settings panel is visible without a restart.
      const current = live();
      const probeEnv = pickEnv(current);
      if (api && current.ANTHROPIC_API_KEY) probeEnv.ANTHROPIC_API_KEY = current.ANTHROPIC_API_KEY;
      // A plan token an older Connect kept: the CLI reads it from its
      // environment and answers as signed in. A login made from the browser
      // now is the CLI's own (claude-signin.js) and needs nothing here.
      if (!api && current.CLAUDE_CODE_OAUTH_TOKEN) probeEnv.CLAUDE_CODE_OAUTH_TOKEN = current.CLAUDE_CODE_OAUTH_TOKEN;
      const probe = await exec('claude', ['auth', 'status'], { env: probeEnv });
      if (probe.missing) return { installed: false, signedIn: false, detail: 'claude is not installed' };
      if (cliVersion == null) {
        const versionProbe = await exec('claude', ['--version'], { env: probeEnv });
        cliVersion = /(\d+\.\d+\.\d+)/.exec(`${versionProbe.stdout}\n${versionProbe.stderr}`)?.[1] ?? '';
      }

      if (credit) {
        return creditSettings(current)
          ? { installed: true, signedIn: true, detail: 'on starter credit' }
          : { installed: true, signedIn: false, detail: 'this drive has no starter credit' };
      }

      if (api) {
        return current.ANTHROPIC_API_KEY
          ? { installed: true, signedIn: true, detail: 'ANTHROPIC_API_KEY is set' }
          : { installed: true, signedIn: false, detail: 'set ANTHROPIC_API_KEY to use Claude on the API' };
      }

      let status = null;
      try {
        status = JSON.parse(probe.stdout);
      } catch {
        // Not JSON: an older CLI, or one that failed. Either way, not signed in as far as we can tell.
      }
      if (status?.loggedIn) {
        return { installed: true, signedIn: true, detail: `signed in (${status.authMethod ?? 'claude'})` };
      }
      return {
        installed: true,
        signedIn: false,
        detail: probe.timedOut ? 'claude auth status timed out' : 'run `claude` once to sign in',
      };
    },

    models: CLAUDE_MODELS,
    efforts: CLAUDE_EFFORTS,
    modes: CLAUDE_MODES,
    // Questions in the Chat app can run as answers (server/agent/answer.js).
    answers: true,

    async prepare({ workspace, mcp, browser = null, capability = 'documents', connections = [] }) {
      const config = { mcpServers: { marble: { command: mcp.command, args: mcp.args, env: mcp.env } } };
      if (capability === 'full' && browser) config.mcpServers.browser = browser;
      // Settings › Connectors: each connected account, through the drive.
      if (capability === 'full') {
        for (const server of connections) {
          if (!config.mcpServers[server.name]) config.mcpServers[server.name] = { type: 'http', url: server.url, headers: server.headers };
        }
      }
      // The token in here is good for one turn, and nobody else's business.
      await writePrivateFile(path.join(workspace, 'mcp.json'), JSON.stringify(config, null, 2));
    },

    spawn({ workspace, prompt, resume = null, model = null, effort = null, mode = null, capability = 'documents', kind = 'drive', cwd = null, target = null, folder = null, accounts = null, account = null, accountsOut = null, answer = null, look = 'widget' }) {
      const current = live();
      // Only the login has a folder of its own; a key or starter credit pays the same everywhere.
      const login = !api && !credit ? claudeLoginFor({ target, entries: accounts, choice: account, out: accountsOut }) : null;
      const configDir = login?.configDir ?? null;
      const full = capability === 'full';
      // A conversation from before modes had `auto` stored `default`.
      const permission = !mode || mode === 'default' ? 'auto' : mode;
      const args = full && answer
        ? [
            // An answer: the same CLI and login, without the person's
            // settings, skills, plugins, memory or connected accounts. Its own
            // system prompt is never snapshotted into the session, so a
            // conversation goes from answers to work and back, each turn on
            // its own instructions (checked with 2.1.321).
            '-p', '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--include-partial-messages',
            '--permission-mode', permission,
            '--permission-prompts', 'host', '--permission-prompt-tool', 'stdio',
            '--system-prompt', answer.instructions, '--system-prompt-snapshot', 'off',
            '--tools', ANSWER_CLI_TOOLS.join(','),
            '--allowedTools', ...ANSWER_ALLOWED,
            '--strict-mcp-config', '--mcp-config', path.join(workspace, 'mcp.json'),
            '--setting-sources', 'project', '--disable-slash-commands',
          ]
        : full
        ? [
            '-p', '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--include-partial-messages',
            // The person's own mode; whatever it would prompt for comes to us on stdout.
            '--permission-mode', permission,
            '--permission-prompts', 'host', '--permission-prompt-tool', 'stdio',
            // Marble's server is added to whatever the person configured, not swapped for it.
            '--mcp-config', path.join(workspace, 'mcp.json'),
            // The app's own skills (visuals in the chat, growing an open page,
            // GenUI), wherever the drive is — never found by walking up from it.
            '--plugin-dir', PLUGIN_DIR,
            '--append-system-prompt', instructionsFor('full', kind, look),
          ]
        : [
            '-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
            '--tools', '', '--strict-mcp-config', '--mcp-config', path.join(workspace, 'mcp.json'),
            '--allowedTools', 'mcp__marble', '--setting-sources', 'project',
            '--append-system-prompt', instructionsFor('documents', 'drive', look),
          ];
      if (full && permission === 'bypassPermissions') args.push('--allow-dangerously-skip-permissions');
      if (!full && mode && mode !== 'default') {
        args.push('--permission-mode', mode);
        if (mode === 'bypassPermissions') args.push('--allow-dangerously-skip-permissions');
      }
      // No model or effort means the person's own settings.json — the terminal
      // default. A folder that keeps its own model beats the chat's pick.
      if (folder?.model) args.push('--model', folder.model);
      else if (claudeModel(model)) args.push('--model', claudeModelArg(model, cliVersion));
      if (claudeEffort(effort)) args.push('--effort', effort);
      if (resume) args.push('--resume', resume);
      // Without a key the CLI would fall back to the login, and bill the
      // subscription for a conversation someone chose to put on the API.
      if (api && !current.ANTHROPIC_API_KEY) {
        throw new Error('No Claude API key is set — add one in Agents settings, or switch Claude to your login');
      }
      const loginKey = login?.apiKeyFile ? readApiKey(login.apiKeyFile) : null;
      if (login?.apiKeyFile && !loginKey) throw new Error(`The ${login.label} account's API key file has no key in it`);
      const onCredit = credit ? creditSettings(current) : null;
      if (credit && !onCredit) throw new Error('This drive has no starter credit. Connect your Claude in Agents settings.');
      // A full turn speaks stream-json: the initialize handshake first (it is
      // what makes AskUserQuestion available and answers with the skills
      // list), then the prompt as a user message. stdin stays open for the
      // control responses that answer prompts.
      const stdin = full
        ? `${JSON.stringify({ type: 'control_request', request_id: INIT_REQUEST_ID, request: { subtype: 'initialize', hooks: {} } })}\n${JSON.stringify({ type: 'user', message: { role: 'user', content: prompt } })}\n`
        : prompt;
      return {
        command: 'claude',
        args,
        env: {
          // What the folder's own settings say the model aliases mean, so a
          // subagent asked for as `opus` runs the folder's Opus too.
          ...(folder?.env ?? {}),
          // A full agent runs the project's tests itself, and a whole suite
          // outlasts the CLI's ten-minute ceiling on one command. Its default
          // per command is unchanged.
          ...(full ? { BASH_MAX_TIMEOUT_MS: String(BASH_MAX_TIMEOUT_MS) } : {}),
          // An answer reads nothing of the agent's memory: twelve thousand
          // tokens of someone's work notes do not help find a recipe.
          ...(answer ? { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' } : {}),
          ...(api ? { ANTHROPIC_API_KEY: current.ANTHROPIC_API_KEY } : {}),
          // The drive's own token, never the owner's key: the proxy holds that.
          ...(onCredit ? { ANTHROPIC_BASE_URL: onCredit.url, ANTHROPIC_API_KEY: onCredit.token } : {}),
          // The folder's own login, and not the default one's token, which the CLI would prefer.
          ...(configDir ? { CLAUDE_CONFIG_DIR: configDir } : {}),
          // A login that pays with a key: the CLI prefers ANTHROPIC_API_KEY to
          // any plan signed in under its config dir.
          ...(loginKey ? { ANTHROPIC_API_KEY: loginKey } : {}),
          ...(!api && !onCredit && !configDir && current.CLAUDE_CODE_OAUTH_TOKEN ? { CLAUDE_CODE_OAUTH_TOKEN: current.CLAUDE_CODE_OAUTH_TOKEN } : {}),
        },
        stdin,
        ...(full ? { stdinOpen: true } : {}),
        // A full agent works in its project. A documents agent keeps its empty
        // workspace, where its own tools — if any ever got through — find
        // nothing.
        ...(full && cwd ? { cwd } : {}),
      };
    },

    // Which login a turn would pay with, for the chat to show: the same pick
    // spawn makes. Null on a key or starter credit, which pay the same everywhere.
    loginFor({ target = null, accounts = null, account = null, accountsOut = null } = {}) {
      // With one login there is nothing to tell apart, and nothing is said.
      if (api || credit || !Array.isArray(accounts) || !accounts.length) return null;
      const login = claudeLoginFor({ target, entries: accounts, choice: account, out: accountsOut });
      return { id: login.id, label: login.label, how: login.how, ...(login.from ? { from: login.from, fromLabel: login.fromLabel } : {}) };
    },

    parse: (line, state) => parseClaudeLine(line, state),

    // The proxy said this drive's starter credit is spent.
    ...(credit ? { creditUsedUp } : {}),

    // `--resume` with a session the CLI has deleted.
    lostSession: (error) => /no conversation found/i.test(String(error ?? '')),
  };
}
