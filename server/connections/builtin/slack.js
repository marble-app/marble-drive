// A Slack workspace, as the owner, over Slack's Web API with a user token
// (xoxp-) from a Slack app the owner made and installed in that workspace
// (docs/CONNECTORS.md has the app manifest). One connection per workspace.
// Messages come back with people's and channels' names, not just their ids,
// so a turn can read them without a lookup per line.

import { NeedsSignIn } from '../upstream.js';
import { textResult } from './index.js';

const API = 'https://slack.com/api';
const SIGNED_OUT = new Set(['invalid_auth', 'not_authed', 'token_revoked', 'token_expired', 'account_inactive']);
const READ = { readOnlyHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false };
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const int = (description, extra = {}) => ({ type: 'integer', description, ...extra });
const obj = (properties, required = []) => ({ type: 'object', properties, required });

export const SLACK_TOOLS = [
  { name: 'slack_search', annotations: { ...READ, title: 'Search messages' },
    description: 'Search messages in this workspace the way Slack’s search box does (in:#channel, from:@name, after:2026-12-01, has:link). Newest first.',
    inputSchema: obj({ query: str('Slack search'), count: int('At most 50', { default: 20 }) }, ['query']) },
  { name: 'slack_list_channels', annotations: { ...READ, title: 'List my channels' },
    description: 'The channels, group DMs and DMs the owner is in, with ids and names.',
    inputSchema: obj({ include_dms: { type: 'boolean', description: 'Also list direct messages', default: false }, limit: int('At most 500', { default: 200 }) }) },
  { name: 'slack_read_channel', annotations: { ...READ, title: 'Read a channel' },
    description: 'Recent messages in a channel or DM, newest last, with names. channel is an id (C…, D…, G…) or #name.',
    inputSchema: obj({ channel: str('Channel id or #name'), limit: int('At most 200', { default: 40 }), oldest: str('Only after this Slack ts or ISO time'), latest: str('Only before this Slack ts or ISO time') }, ['channel']) },
  { name: 'slack_read_thread', annotations: { ...READ, title: 'Read a thread' },
    description: 'Every reply in a thread, with names.',
    inputSchema: obj({ channel: str('Channel id or #name'), ts: str('The thread’s first message ts') }, ['channel', 'ts']) },
  { name: 'slack_find_person', annotations: { ...READ, title: 'Find a person' },
    description: 'Find people in this workspace by name or email; answers their ids for DMs and mentions (<@U…>).',
    inputSchema: obj({ query: str('Name or email') }, ['query']) },
  { name: 'slack_send_message', annotations: { ...WRITE, title: 'Send a message' },
    description: 'Post a message as the owner to a channel or DM, or reply in a thread with thread_ts. To DM someone, give their user id (U…) as channel.',
    inputSchema: obj({ channel: str('Channel id, #name, or a user id for a DM'), text: str('Message, Slack mrkdwn'), thread_ts: str('Reply in this thread') }, ['channel', 'text']) },
  { name: 'slack_add_reaction', annotations: { ...WRITE, title: 'React' },
    description: 'Add an emoji reaction to a message.',
    inputSchema: obj({ channel: str('Channel id or #name'), ts: str('Message ts'), name: str('Emoji name without colons, e.g. thumbsup') }, ['channel', 'ts', 'name']) },
];

const toTs = (value) => {
  if (!value) return undefined;
  if (/^\d+(\.\d+)?$/.test(String(value))) return String(value);
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? (ms / 1000).toFixed(6) : undefined;
};
const isoOf = (ts) => new Date(Number(ts) * 1000).toISOString();

export function createSlackServer({ token, refresh, fetch: fetchFn = fetch }) {
  const users = new Map();
  const channels = new Map(); // name → id
  let self = null;

  async function slack(method, params = {}, { post = false } = {}) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const bearer = attempt === 0 ? await token() : await refresh?.();
      if (!bearer) throw new NeedsSignIn();
      const body = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]));
      const res = await fetchFn(`${API}/${method}${post ? '' : `?${body}`}`, {
        method: post ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${bearer}`, ...(post ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
        body: post ? body : undefined,
        signal: AbortSignal.timeout(30_000),
      });
      if (res.status === 429) throw new Error(`Slack asked to slow down; try again in ${res.headers.get('retry-after') ?? 'a'} seconds`);
      const out = await res.json().catch(() => ({ ok: false, error: `answered ${res.status}` }));
      if (out.ok) return out;
      if (SIGNED_OUT.has(out.error)) {
        if (attempt === 0 && refresh) continue;
        throw new NeedsSignIn();
      }
      if (out.error === 'missing_scope') throw new Error(`The Slack app is missing the scope ${out.needed ?? ''}. Add it under User Token Scopes and reinstall the app.`);
      throw new Error(`Slack: ${out.error}`);
    }
    throw new NeedsSignIn();
  }

  async function me() {
    self ??= await slack('auth.test');
    return self;
  }

  async function nameOf(id) {
    if (!id) return null;
    if (users.has(id)) return users.get(id);
    const got = await slack('users.info', { user: id }).catch(() => null);
    const name = got?.user?.profile?.display_name || got?.user?.real_name || got?.user?.name || id;
    users.set(id, name);
    return name;
  }

  async function channelId(value) {
    const raw = String(value ?? '').trim();
    if (/^[CDGU][A-Z0-9]{6,}$/.test(raw)) {
      if (raw.startsWith('U')) return (await slack('conversations.open', { users: raw }, { post: true })).channel.id;
      return raw;
    }
    const name = raw.replace(/^#/, '').toLowerCase();
    if (channels.has(name)) return channels.get(name);
    let cursor;
    for (let page = 0; page < 20; page += 1) {
      const got = await slack('users.conversations', { types: 'public_channel,private_channel', limit: 200, exclude_archived: true, cursor });
      for (const c of got.channels ?? []) channels.set(String(c.name).toLowerCase(), c.id);
      if (channels.has(name)) return channels.get(name);
      cursor = got.response_metadata?.next_cursor;
      if (!cursor) break;
    }
    throw new Error(`No channel "${raw}" that the owner is in`);
  }

  async function lines(messages) {
    const out = [];
    for (const m of messages) {
      out.push({
        ts: m.ts,
        at: isoOf(m.ts),
        who: m.user ? await nameOf(m.user) : (m.username ?? m.bot_profile?.name ?? 'bot'),
        text: String(m.text ?? '').replace(/<@([UW][A-Z0-9]+)>/g, (_, id) => `@${users.get(id) ?? id}`),
        thread_ts: m.thread_ts && m.thread_ts !== m.ts ? m.thread_ts : undefined,
        replies: m.reply_count || undefined,
        files: m.files?.length ? m.files.map((f) => f.name) : undefined,
        reactions: m.reactions?.length ? m.reactions.map((r) => `${r.name}×${r.count}`) : undefined,
      });
    }
    return out;
  }

  const run = {
    async slack_search({ query, count = 20 }) {
      const got = await slack('search.messages', { query, count: Math.max(1, Math.min(50, Number(count) || 20)), sort: 'timestamp', sort_dir: 'desc' });
      return (got.messages?.matches ?? []).map((m) => ({
        ts: m.ts, at: isoOf(m.ts), channel: m.channel?.is_im ? 'DM' : `#${m.channel?.name}`, channel_id: m.channel?.id,
        who: m.username, text: m.text, link: m.permalink,
      }));
    },
    async slack_list_channels({ include_dms = false, limit = 200 }) {
      const types = include_dms ? 'public_channel,private_channel,mpim,im' : 'public_channel,private_channel,mpim';
      const out = [];
      let cursor;
      while (out.length < Math.min(500, Number(limit) || 200)) {
        const got = await slack('users.conversations', { types, limit: 200, exclude_archived: true, cursor });
        for (const c of got.channels ?? []) {
          if (c.name) channels.set(String(c.name).toLowerCase(), c.id);
          out.push({ id: c.id, name: c.is_im ? `DM with ${await nameOf(c.user)}` : c.name, private: c.is_private || undefined, kind: c.is_im ? 'dm' : c.is_mpim ? 'group dm' : 'channel' });
        }
        cursor = got.response_metadata?.next_cursor;
        if (!cursor) break;
      }
      return out;
    },
    async slack_read_channel({ channel, limit = 40, oldest, latest }) {
      const id = await channelId(channel);
      const got = await slack('conversations.history', { channel: id, limit: Math.max(1, Math.min(200, Number(limit) || 40)), oldest: toTs(oldest), latest: toTs(latest) });
      return { channel: id, messages: await lines([...(got.messages ?? [])].reverse()) };
    },
    async slack_read_thread({ channel, ts }) {
      const id = await channelId(channel);
      const got = await slack('conversations.replies', { channel: id, ts, limit: 200 });
      return { channel: id, messages: await lines(got.messages ?? []) };
    },
    async slack_find_person({ query }) {
      const q = String(query ?? '').toLowerCase().trim();
      if (q.includes('@')) {
        const got = await slack('users.lookupByEmail', { email: q }).catch(() => null);
        return got?.user ? [{ id: got.user.id, name: got.user.real_name, handle: got.user.name, email: got.user.profile?.email }] : [];
      }
      const out = [];
      let cursor;
      for (let page = 0; page < 10 && out.length < 20; page += 1) {
        const got = await slack('users.list', { limit: 200, cursor });
        for (const u of got.members ?? []) {
          if (u.deleted || u.is_bot) continue;
          const names = [u.name, u.real_name, u.profile?.display_name, u.profile?.email].filter(Boolean).map((n) => n.toLowerCase());
          if (names.some((n) => n.includes(q))) out.push({ id: u.id, name: u.real_name, handle: u.name, title: u.profile?.title || undefined, email: u.profile?.email || undefined });
        }
        cursor = got.response_metadata?.next_cursor;
        if (!cursor) break;
      }
      return out.slice(0, 20);
    },
    async slack_send_message({ channel, text, thread_ts }) {
      const id = await channelId(channel);
      const got = await slack('chat.postMessage', { channel: id, text, thread_ts }, { post: true });
      const link = await slack('chat.getPermalink', { channel: id, message_ts: got.ts }).catch(() => null);
      return { sent: true, channel: id, ts: got.ts, link: link?.permalink };
    },
    async slack_add_reaction({ channel, ts, name }) {
      await slack('reactions.add', { channel: await channelId(channel), timestamp: ts, name: String(name).replace(/:/g, '') }, { post: true });
      return { added: true };
    },
  };

  return {
    async listTools() {
      return SLACK_TOOLS;
    },
    async callTool(name, args) {
      if (!run[name]) throw new Error(`no tool "${name}"`);
      return textResult(await run[name](args ?? {}));
    },
    async whoami() {
      const who = await me();
      return who?.team ? `${who.team} · ${who.user}` : null;
    },
  };
}
