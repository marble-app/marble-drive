// Slack as a place a shared part can live.
//
// Paste a part's link in Slack and Slack asks this drive what it is. The
// answer is a Work Object: the part's name and picture in the message, and the
// part itself, working, in the panel that opens beside it. Slack puts the page
// in a frame of its own with scripts and no origin, which is what a part's
// page is written for (runtime/part-player.js), so nothing is made for Slack
// but the envelope.
//
// It is an app the owner makes in their own workspace, from the manifest at
// /hosts/slack/manifest. Its signing secret and bot token are this drive's
// settings (MARBLE_SLACK_SIGNING_SECRET, MARBLE_SLACK_BOT_TOKEN); without both
// the route is not there. Requests are believed only with Slack's signature,
// inside five minutes, and what goes back to Slack is about the one part whose
// link somebody already posted there.
//
// A page's link (/s/…) gets nothing: it is live and may be edited, and saying
// its name in a channel is not this file's to decide.

import crypto from 'node:crypto';

const API = 'https://slack.com/api/';
const FRESH_S = 5 * 60;
const EVENT_MAX = 256 * 1024;

export function signedBySlack({ secret, signature, timestamp, body, now = Date.now() }) {
  if (!secret || !/^\d{1,12}$/.test(String(timestamp ?? ''))) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > FRESH_S) return false;
  const wanted = Buffer.from(`v0=${crypto.createHmac('sha256', secret).update(`v0:${timestamp}:`).update(body).digest('hex')}`);
  const given = Buffer.from(String(signature ?? ''));
  return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
}

/** What the owner pastes into api.slack.com to make the app. */
export function slackManifest({ base }) {
  const { hostname, origin } = new URL(base);
  return {
    display_information: { name: 'Marble', description: 'Opens shared Marble parts beside the conversation.' },
    features: {
      bot_user: { display_name: 'Marble', always_online: true },
      unfurl_domains: [hostname],
      rich_previews: { is_active: true, entity_types: ['slack#/entities/file'], domain_allowlist: [hostname] },
    },
    oauth_config: { scopes: { bot: ['links:read', 'links:write'] } },
    settings: {
      event_subscriptions: { request_url: `${origin}/hosts/slack/events`, bot_events: ['link_shared', 'entity_details_requested'] },
      org_deploy_enabled: false,
      socket_mode_enabled: false,
    },
  };
}

const PART_LINK = /^\/p\/([A-Za-z0-9_-]{38})$/;

/** The part a link names, if it is one of this drive's. */
export function partToken(link, hosts) {
  let url;
  try { url = new URL(link); } catch { return null; }
  if (url.protocol !== 'https:' || !hosts.includes(url.hostname)) return null;
  return PART_LINK.exec(url.pathname)?.[1] ?? null;
}

/** The part, as Slack describes a thing. */
export function workObject({ share, href, linked = href }) {
  return {
    app_unfurl_url: linked,
    url: href,
    external_ref: { id: share.id, type: 'marble_part' },
    entity_type: 'slack#/entities/file',
    entity_payload: {
      attributes: {
        title: { text: share.title },
        display_type: 'Interactive part',
        product_name: 'Marble',
        full_size_preview: { is_supported: true, preview_url: href, mime_type: 'application/vnd.slack-embed' },
      },
      fields: {},
    },
  };
}

/** The plain card, for a workspace that has no Work Objects. */
export const plainCard = ({ share, href, picture }) => ({
  title: share.title,
  title_link: href,
  text: 'Open it to use it. You get your own copy.',
  ...(picture ? { image_url: picture } : {}),
});

export function createSlackHost({ secret, token, parts, base, log = console, fetch: ask = fetch }) {
  const on = Boolean(secret && token);
  const seen = new Map();

  async function call(method, body) {
    const res = await ask(`${API}${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const answer = await res.json().catch(() => ({ ok: false, error: `http ${res.status}` }));
    if (!answer.ok) throw Object.assign(new Error(`${method}: ${answer.error}`), { slack: answer.error });
    return answer;
  }

  async function partOf(link) {
    const at = await base();
    const token = at && partToken(link, [new URL(at).hostname]);
    const share = token && await parts.resolve(token);
    return share ? { share, href: `${new URL(at).origin}/p/${token}`, linked: link } : null;
  }

  async function linkShared(event) {
    const found = (await Promise.all((event.links ?? []).slice(0, 5).map((l) => partOf(l.url)))).filter(Boolean);
    if (!found.length) return;
    // A link still in the message box has no channel yet, only an unfurl id.
    const where = event.unfurl_id && event.source ? { unfurl_id: event.unfurl_id, source: event.source } : { channel: event.channel, ts: event.message_ts };
    try {
      await call('chat.unfurl', { ...where, unfurls: {}, metadata: { entities: found.map(workObject) } });
    } catch (err) {
      if (!err.slack) throw err;
      log.error?.(`[slack] ${err.message}; sending the plain card`);
      await call('chat.unfurl', { ...where, unfurls: Object.fromEntries(found.map((f) => [f.linked, plainCard({ ...f, picture: `${f.href}.png` })])) });
    }
  }

  async function detailsRequested(event) {
    const found = await partOf(event.link?.url ?? event.entity_url) ?? await partOf(event.entity_url);
    if (!found) return;
    const { app_unfurl_url: _link, ...metadata } = workObject(found);
    await call('entity.presentDetails', { trigger_id: event.trigger_id, metadata });
  }

  /** One request from Slack: what to answer it with, and the work to do after. */
  async function receive({ headers, body, now = Date.now() }) {
    if (!signedBySlack({ secret, signature: headers['x-slack-signature'], timestamp: headers['x-slack-request-timestamp'], body, now })) return { status: 401, answer: { error: 'not signed by Slack' } };
    let said;
    try { said = JSON.parse(body.toString('utf8')); } catch { return { status: 400, answer: { error: 'that body is not JSON' } }; }
    if (said.type === 'url_verification') return { status: 200, answer: { challenge: String(said.challenge ?? '') } };
    if (said.type !== 'event_callback') return { status: 200, answer: { ok: true } };
    // Slack sends an event again when it did not hear back in time.
    for (const [id, at] of seen) if (now - at > 60 * 60 * 1000) seen.delete(id);
    if (said.event_id && seen.has(said.event_id)) return { status: 200, answer: { ok: true } };
    if (said.event_id) seen.set(said.event_id, now);
    const work = said.event?.type === 'link_shared' ? linkShared : said.event?.type === 'entity_details_requested' ? detailsRequested : null;
    return { status: 200, answer: { ok: true }, after: work ? () => work(said.event).catch((err) => log.error?.(`[slack] ${err.message}`)) : null };
  }

  return { on, receive, bodyMax: EVENT_MAX };
}
