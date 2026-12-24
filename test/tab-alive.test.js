// A forgotten tab lets its sprite sleep: the host closes a stream whose tab
// has not been used for MARBLE_DRIVE_STREAM_UNUSED_MINUTES, tells its reconnect
// to stop (204), and lets it back once the tab says it is used (/tab/alive).

import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');

const { createFakeProvider } = await import('./fixtures/fake-provider.js');

async function host({ agents = false, pageRelease = undefined } = {}) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-tab-alive-'));
  // 0.005 minutes: a tab is forgotten after 300 ms.
  const config = loadConfig({
    ...(agents ? process.env : {}),
    MARBLE_DRIVE_ROOT: root,
    MARBLE_DRIVE_STREAM_UNUSED_MINUTES: '0.005',
    ...(agents ? {
      MARBLE_DRIVE_AGENTS: '1',
      MARBLE_DRIVE_AGENT_NAMING: '0',
      MARBLE_DRIVE_AGENT_WORKDIR: path.join(root, '..', `${path.basename(root)}-work`),
      MARBLE_DRIVE_AGENT_KEYS: path.join(root, '..', `${path.basename(root)}-keys`),
    } : {}),
  });
  const drive = await createDrive(config, {
    log: { log() {}, error() {}, info() {} },
    ...(pageRelease ? { pageRelease } : {}),
    ...(agents ? { agentProviders: new Map([['claude-subscription', createFakeProvider({ id: 'claude-subscription' })]]) } : {}),
  });
  const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
  const base = `http://127.0.0.1:${port}`;
  return { drive, base };
}

const health = async (base) => (await (await fetch(`${base}/health`)).json()).streams;

test('an unused tab loses its stream, is refused on reconnect, and is let back once used', async (t) => {
  const { drive, base } = await host();
  t.after(() => drive.close());

  const first = await fetch(`${base}/events?drive=1&tab=t1`, { headers: { Accept: 'text/event-stream' } });
  assert.equal(first.status, 200);
  const reader = first.body.getReader();
  await reader.read(); // ': connected'
  assert.equal(await health(base), 1);

  // Nobody reports using the tab: the host closes the stream.
  let ended = false;
  const deadline = Date.now() + 3_000;
  while (!ended && Date.now() < deadline) ended = (await reader.read()).done;
  assert.equal(ended, true, 'the stream was closed');
  assert.equal(await health(base), 0);

  const again = await fetch(`${base}/events?drive=1&tab=t1`);
  assert.equal(again.status, 204, 'EventSource stops reconnecting on 204');

  const alive = await fetch(`${base}/tab/alive`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tab: 't1' }) });
  assert.equal(alive.status, 204);
  const back = await fetch(`${base}/events?drive=1&tab=t1`);
  assert.equal(back.status, 200);
  await back.body.cancel();
});

test('the agent stream follows the same rule', async (t) => {
  const { drive, base } = await host({ agents: true });
  t.after(() => drive.close());
  const first = await fetch(`${base}/agent/events?all=1&tab=t2`, { headers: { Accept: 'text/event-stream' } });
  assert.equal(first.status, 200);
  const reader = first.body.getReader();
  let ended = false;
  const deadline = Date.now() + 3_000;
  while (!ended && Date.now() < deadline) ended = (await reader.read()).done;
  assert.equal(ended, true, 'the stream was closed');
  assert.equal((await fetch(`${base}/agent/events?all=1&tab=t2`)).status, 204);
});

// A tab left open across a release keeps its old code, so the page says which
// code it runs, the host answers every ping with the code it serves, and the
// tab reloads itself once nobody is using it (runtime/tab-rest.js). GET /tabs
// lists what the host has heard from.
test('a page names its code; a ping is told the live code; /tabs lists the tab, stale after a release', async (t) => {
  let serving = 'r1';
  const { drive, base } = await host({ pageRelease: () => serving });
  t.after(() => drive.close());
  await drive.createDocument('Notes', '<!DOCTYPE html><html><head><title>Notes</title></head><body><h1>Notes</h1></body></html>', { label: 'test' });

  const page = await (await fetch(`${base}/a/Notes`)).text();
  assert.match(page, /<script src="\/runtime\/tab-rest\.js[^"]*"[^>]* data-release="r1"/);

  const ping = (body) => fetch(`${base}/tab/alive`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const said = await ping({ tab: 'tab1', release: 'r1', page: '/a/Notes' });
  assert.equal(said.status, 204);
  assert.equal(said.headers.get('x-marble-release'), 'r1');

  const listed = await (await fetch(`${base}/tabs`)).json();
  assert.equal(listed.release, 'r1');
  assert.equal(listed.tabs.length, 1);
  assert.equal(listed.tabs[0].tab, 'tab1');
  assert.equal(listed.tabs[0].page, 'Notes');
  assert.equal(listed.tabs[0].stale, false);

  serving = 'r2';
  assert.equal((await ping({ tab: 'tab1', release: 'r1', page: '/a/Notes' })).headers.get('x-marble-release'), 'r2');
  const after = await (await fetch(`${base}/tabs`)).json();
  assert.equal(after.tabs[0].stale, true);
  const health = await (await fetch(`${base}/health`)).json();
  assert.deepEqual(health.tabs, { known: 1, open: 0, stale: 1 });
});

test('the live code is the same name every time, and a hash of what pages run', async () => {
  const { pageRelease } = await import('../server/app.js');
  const first = pageRelease();
  assert.match(first, /^[0-9a-f]{12}$/);
  assert.equal(pageRelease(), first);
});
