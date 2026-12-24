// Slack asking what a part's link is: believed only when signed, and told only
// about a part this drive shared.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import { createSlackHost, partToken, signedBySlack, slackManifest } from '../server/hosts/slack.js';

const secret = 'shh';
const TOKEN = 'A'.repeat(38);
const LINK = `https://drive.example.com/p/${TOKEN}`;
const signed = (said, { at = Math.floor(Date.now() / 1000), key = secret } = {}) => {
  const body = Buffer.from(JSON.stringify(said));
  return { body, headers: { 'x-slack-request-timestamp': String(at), 'x-slack-signature': `v0=${crypto.createHmac('sha256', key).update(`v0:${at}:${body}`).digest('hex')}` } };
};
const host = (answers = {}) => {
  const calls = [];
  const slack = createSlackHost({
    secret, token: 'xoxb-1', log: { error() {} }, base: async () => 'https://drive.example.com',
    parts: { resolve: async (token) => (token === TOKEN ? { id: 'abc', title: 'Weather' } : null) },
    fetch: async (url, init) => {
      const method = url.split('/').pop();
      calls.push({ method, body: JSON.parse(init.body), auth: init.headers.Authorization });
      const next = answers[method]?.shift() ?? { ok: true };
      return new Response(JSON.stringify(next));
    },
  });
  return { slack, calls };
};
const event = (e, id = 'Ev1') => ({ type: 'event_callback', event_id: id, event: e });

test('a request is believed with Slack’s signature, and only while it is fresh', async () => {
  const { slack } = host();
  const hello = { type: 'url_verification', challenge: 'c1' };
  assert.deepEqual((await slack.receive(signed(hello))).answer, { challenge: 'c1' });
  assert.equal((await slack.receive(signed(hello, { key: 'other' }))).status, 401);
  assert.equal((await slack.receive(signed(hello, { at: Math.floor(Date.now() / 1000) - 301 }))).status, 401);
  assert.equal((await slack.receive({ headers: {}, body: Buffer.from('{}') })).status, 401);
  const kept = signed(hello);
  assert.equal((await slack.receive({ ...kept, body: Buffer.from('{"type":"url_verification","challenge":"c2"}') })).status, 401);
  assert.equal(signedBySlack({ secret: '', signature: 'v0=', timestamp: '1', body: Buffer.from('') }), false);
});

test('a posted link becomes a part that opens in Slack, once', async () => {
  const { slack, calls } = host();
  const said = event({ type: 'link_shared', channel: 'C1', message_ts: '1.2', links: [{ url: LINK }, { url: 'https://drive.example.com/a/Private' }, { url: `https://elsewhere.test/p/${TOKEN}` }] });
  const { status, after } = await slack.receive(signed(said));
  assert.equal(status, 200);
  await after();
  assert.equal((await slack.receive(signed(said))).after, undefined);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].auth, 'Bearer xoxb-1');
  const { channel, ts, metadata } = calls[0].body;
  assert.deepEqual([channel, ts, metadata.entities.length], ['C1', '1.2', 1]);
  assert.equal(metadata.entities[0].entity_payload.attributes.title.text, 'Weather');
  assert.equal(metadata.entities[0].entity_payload.attributes.full_size_preview.preview_url, LINK);
});

test('a workspace without Work Objects gets a plain card; one asked for details gets the part', async () => {
  const { slack, calls } = host({ 'chat.unfurl': [{ ok: false, error: 'invalid_metadata' }] });
  await (await slack.receive(signed(event({ type: 'link_shared', unfurl_id: 'u1', source: 'composer', channel: 'COMPOSER', links: [{ url: LINK }] })))).after();
  assert.equal(calls.length, 2);
  assert.deepEqual([calls[1].body.unfurl_id, calls[1].body.source], ['u1', 'composer']);
  assert.equal(calls[1].body.unfurls[LINK].title, 'Weather');
  await (await slack.receive(signed(event({ type: 'entity_details_requested', trigger_id: 't1', entity_url: LINK }, 'Ev2')))).after();
  assert.equal(calls[2].method, 'entity.presentDetails');
  assert.equal(calls[2].body.metadata.url, LINK);
  assert.equal('app_unfurl_url' in calls[2].body.metadata, false);
});

test('the manifest asks for links and nothing about anyone’s messages', () => {
  const m = slackManifest({ base: 'https://drive.example.com' });
  assert.deepEqual(m.oauth_config.scopes.bot, ['links:read', 'links:write']);
  assert.equal(m.settings.event_subscriptions.request_url, 'https://drive.example.com/hosts/slack/events');
  assert.equal(partToken(LINK, ['drive.example.com']), TOKEN);
  assert.equal(partToken(LINK.replace('https', 'http'), ['drive.example.com']), null);
  assert.equal(createSlackHost({ secret, token: null }).on, false);
});
