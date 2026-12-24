// Apple's push service, spoken to directly (no SDK): what lets the iPhone app
// hear that a chat finished, an agent is waiting on you, a scheduled run
// changed something, or the day's page is ready, with the app closed.
//
// Configured by four values from the owner's Apple Developer account:
//   MARBLE_APNS_KEY_FILE   the .p8 key Apple lets you download once
//   MARBLE_APNS_KEY_ID     its ten-character Key ID
//   MARBLE_APNS_TEAM_ID    the account's Team ID
//   MARBLE_APNS_TOPIC      the app's bundle id (app.marbledrive.Marble)
// Without them, createApns returns null and the app hears about things only
// while it is open (its own feed) or when iOS lets it look in the background.
//
// The token is a JWT signed with the key (ES256), made at most every 50
// minutes: Apple refuses one older than an hour and throttles one made more
// often than every twenty. A device token belongs to one of Apple's two
// servers: an app run from Xcode gets a sandbox token, a TestFlight or App
// Store build a production one. The app says which it thinks it is; a
// BadDeviceToken from one server is tried once on the other, and the answer
// is kept with the device.

import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';

export const APNS_HOSTS = {
  production: 'https://api.push.apple.com',
  sandbox: 'https://api.sandbox.push.apple.com',
};

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** The bearer token Apple asks for: a JWT signed ES256 with the .p8 key. */
export function apnsToken({ key, keyId, teamId, now = Date.now }) {
  const header = b64url(JSON.stringify({ alg: 'ES256', kid: keyId }));
  const claims = b64url(JSON.stringify({ iss: teamId, iat: Math.floor(now() / 1000) }));
  const signature = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
  return `${header}.${claims}.${b64url(signature)}`;
}

/** The JSON Apple delivers: an alert with a title, a line under it and a body,
 *  a thread to group by, and where a tap goes (read by the app). */
export function apnsPayload(notice) {
  const alert = { title: notice.title };
  const aps = {};
  if (notice.subtitle) alert.subtitle = notice.subtitle;
  if (notice.body) alert.body = notice.body;
  // A category gives the notification its buttons on the phone: Allow and
  // Deny for a permission (Marble/App/Notifications.swift).
  if (notice.category) aps.category = notice.category;
  return {
    aps: {
      alert,
      sound: 'default',
      'thread-id': notice.thread ?? notice.kind,
      'interruption-level': notice.kind === 'ask' ? 'time-sensitive' : 'active',
      'relevance-score': notice.kind === 'ask' || notice.kind === 'today' ? 1 : 0.5,
      ...aps,
    },
    notice: { id: notice.id, kind: notice.kind, route: notice.route ?? null, ...(notice.ask ? { ask: notice.ask } : {}) },
  };
}

/** A silent push that takes a notice back off the lock screen. */
export function apnsRetraction(notice) {
  return { aps: { 'content-available': 1 }, retract: { id: notice.id, ...(notice.ask ? { requestId: notice.ask.requestId } : {}) } };
}

/**
 * `send(device, notice)` resolves `{ ok, gone, env }`: delivered; the token
 * is dead and should be forgotten; and which server took it. Never throws.
 * `connect` is http2.connect, swappable in tests.
 */
export function createApns({ keyFile, keyId, teamId, topic, log = console, now = Date.now, connect = http2.connect, readKey = (file) => fs.readFileSync(file, 'utf8') }) {
  if (!keyFile || !keyId || !teamId || !topic) return null;
  let key;
  try {
    key = crypto.createPrivateKey(readKey(keyFile));
  } catch (err) {
    log.error?.(`[push] the APNs key at ${keyFile} could not be read: ${err.message}`);
    return null;
  }

  let token = null;
  let madeAt = 0;
  const bearer = () => {
    if (!token || now() - madeAt > 50 * 60_000) {
      token = apnsToken({ key, keyId, teamId, now });
      madeAt = now();
    }
    return token;
  };

  const sessions = new Map();
  function session(env) {
    const open = sessions.get(env);
    if (open && !open.closed && !open.destroyed) return open;
    const next = connect(APNS_HOSTS[env]);
    next.on('error', (err) => {
      log.error?.(`[push] ${env}: ${err.message}`);
      sessions.delete(env);
    });
    next.on('goaway', () => sessions.delete(env));
    next.on('close', () => sessions.delete(env));
    // An idle connection should not hold the process open, and Apple drops
    // one that sits quiet for long anyway.
    next.setTimeout?.(10 * 60_000, () => next.close());
    next.unref?.();
    sessions.set(env, next);
    return next;
  }

  function post(env, device, notice, { background = false, live = null } = {}) {
    return new Promise((resolve) => {
      let req;
      try {
        req = session(env).request({
          ':method': 'POST',
          ':path': `/3/device/${device.token}`,
          authorization: `bearer ${bearer()}`,
          // A Live Activity's push goes to the app's own topic with Apple's
          // suffix for activities, and is worth nothing an hour late.
          'apns-topic': `${device.topic || topic}${live ? '.push-type.liveactivity' : ''}`,
          // A silent push must say so and go at low priority, or Apple refuses it.
          'apns-push-type': live ? 'liveactivity' : background ? 'background' : 'alert',
          'apns-priority': live ? String(live.priority ?? 10) : background ? '5' : '10',
          'apns-expiration': String(Math.floor(now() / 1000) + (live ? 3600 : 24 * 3600)),
          ...(!background && !live && notice.id && /^[0-9a-f-]{36}$/i.test(notice.id) ? { 'apns-id': notice.id } : {}),
          ...(notice.collapse ? { 'apns-collapse-id': String(notice.collapse).slice(0, 64) } : {}),
          'content-type': 'application/json',
        });
      } catch (err) {
        resolve({ status: 0, reason: err.message });
        return;
      }
      let status = 0;
      let body = '';
      req.setEncoding('utf8');
      req.on('response', (headers) => { status = Number(headers[':status']) || 0; });
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        let reason = '';
        try { reason = body ? JSON.parse(body).reason ?? '' : ''; } catch {}
        resolve({ status, reason });
      });
      req.on('error', (err) => resolve({ status: 0, reason: err.message }));
      req.setTimeout?.(15_000, () => {
        req.close?.();
        resolve({ status: 0, reason: 'timed out' });
      });
      req.end(JSON.stringify(live ? live.body : background ? apnsRetraction(notice) : apnsPayload(notice)));
    });
  }

  return {
    topic,
    async send(device, notice) {
      const first = device.env === 'sandbox' ? 'sandbox' : 'production';
      let env = first;
      let r = await post(env, device, notice);
      // A token from the other server: try it there once, and say which.
      if (r.status === 400 && r.reason === 'BadDeviceToken') {
        env = first === 'sandbox' ? 'production' : 'sandbox';
        r = await post(env, device, notice);
      }
      if (r.status === 200) return { ok: true, gone: false, env };
      const gone = r.status === 410 || (r.status === 400 && (r.reason === 'BadDeviceToken' || r.reason === 'DeviceTokenNotForTopic'));
      if (!gone) log.error?.(`[push] not delivered (${r.status || 'no answer'}${r.reason ? `, ${r.reason}` : ''})`);
      return { ok: false, gone, env: first };
    },
    /** A Live Activity's new state (server/live-activities.js), sent to the
     *  activity's own token. Resolves like `send`; never throws. */
    async live(activity, body, priority = 10) {
      const first = activity.env === 'sandbox' ? 'sandbox' : 'production';
      let env = first;
      let r = await post(env, activity, {}, { live: { body, priority } });
      if (r.status === 400 && r.reason === 'BadDeviceToken') {
        env = first === 'sandbox' ? 'production' : 'sandbox';
        r = await post(env, activity, {}, { live: { body, priority } });
      }
      if (r.status === 200) return { ok: true, gone: false, env };
      const gone = r.status === 410 || (r.status === 400 && (r.reason === 'BadDeviceToken' || r.reason === 'DeviceTokenNotForTopic'));
      if (!gone) log.error?.(`[push] Live Activity not updated (${r.status || 'no answer'}${r.reason ? `, ${r.reason}` : ''})`);
      return { ok: false, gone, env: first };
    },
    /** Takes a delivered notice back off this phone. Never throws. */
    async retract(device, notice) {
      const r = await post(device.env === 'sandbox' ? 'sandbox' : 'production', device, notice, { background: true });
      return { ok: r.status === 200 };
    },
    close() {
      for (const s of sessions.values()) s.close();
      sessions.clear();
    },
  };
}
