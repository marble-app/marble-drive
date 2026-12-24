// Parts in Marble Drive: a working part of one app, copied and pasted into a
// note and into another app, keeps its look, values and behaviour there,
// saves into that file, and survives a reload (runtime/parts.js, with
// Marble's lib/records). The host injects no runtime: the paste writes it
// into the file it lands in. A part from somewhere else lands with its script
// held until the owner allows it.

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import { build } from '../server/gallery.js';
import { enginePath } from '../server/engine.js';
import { startDrive } from './harness.js';

const runtime = await fs.readFile(enginePath('lib/records/marble-records.js'), 'utf8');

const KIND = `
  const layer = part.layer('div');
  layer.className = 'dial';
  for (const b of root.querySelectorAll('[data-step]')) b.addEventListener('click', () => part.set('air', part.get('air') + Number(b.dataset.step)));
  part.on(() => { layer.innerHTML = '<svg viewBox="0 0 100 20" width="200" height="40"><circle cx="' + (50 + part.get('air')) + '" cy="10" r="4"/></svg>'; });
`;
// An app made with records: a figure that keeps its own values and runs a kind.
const ANSWER = `<!doctype html>
<html data-marble="1" data-marble-id="h0"><head data-marble-id="h1"><meta charset="utf-8"><title>Answer</title>
<style data-marble-id="st">
:root { --accent: #2a6f97; --line: #d9d4c7; }
.answer .fig { border: 1px solid var(--line); border-radius: 14px; padding: 14px; margin: 0; }
.answer .fig figcaption { font: 13px/1.4 system-ui, sans-serif; color: var(--accent); }
</style></head>
<body data-marble-id="b0"><main class="answer" data-marble-id="m">
  <figure class="fig" data-marble-part="heat-loop" data-marble-kind="loop@1" data-air="-25" data-stage="3" data-marble-id="f">
    <p data-marble-id="fp">Outside air <span class="deg" data-marble-calc="air" data-marble-id="fd"></span> °C</p>
    <button data-step="5" data-marble-id="b2">Warmer</button>
    <button data-marble-do="set stage=2" data-marble-id="b3">Stage 2</button>
    <figcaption data-marble-id="fc">The refrigerant's loop.</figcaption>
    <script type="application/json" data-marble-schema data-marble-id="fsc">{"fields":{"air":{"type":"number"},"stage":{"type":"choice","options":["1","2","3","4"]}}}</script>
  </figure>
</main>
<script type="marble/kind" data-marble-defines="loop@1" data-marble-id="k1">${KIND}</script>
<script data-marble-runtime="records@2" data-marble-id="rt">${runtime}</script>
</body></html>`;

const NOTE =
  '<article class="note" data-marble-id="note0001">' +
  '<p data-marble-id="ln000001" data-marble-rich>Cabin</p>' +
  '<p data-marble-id="ln000002" data-marble-rich>Heating options</p>' +
  '</article>';
const base = await build('note', { name: 'Cabin' });
const cabin = base.replace(/(<div class="notes" id="notes" data-marble-id="[^"]+">)/, `$1\n${NOTE}`);
const PLAIN = '<!doctype html><html data-marble-id="p0"><head data-marble-id="p1"><title>Plain</title></head><body data-marble-id="p2"><main data-marble-id="pm"><h1 data-marble-id="ph">Plain</h1></main></body></html>';

// A part that declares itself (0.4), and a note still carrying the 0.3 runtime,
// which cannot run one.
const HALVES = `<!doctype html><html data-marble-id="t0"><head data-marble-id="t1"><title>Halves</title></head><body data-marble-id="t2">
<p data-marble-part="halves { bill: money, currency USD; half: calc(bill / 2) }" data-bill="40" data-marble-id="tp"><input type="number" data-marble-field="bill" data-marble-id="ti"> <output data-marble-field="half" data-marble-id="th"></output></p>
<script data-marble-runtime="records@2" data-marble-id="rt">${runtime}</script></body></html>`;
const older = cabin.replace('</body>', '<script data-marble-runtime="records@1" data-marble-id="rtold001">// Marble records runtime 1\n</script></body>');

const host = await startDrive({ agents: false, documents: { answer: ANSWER, cabin, plain: PLAIN, halves: HALVES, older } });
test.after(() => host.close());
const disk = (name) => fs.readFile(path.join(host.root, `${name}.mrbl`), 'utf8');

async function waitFor(fn, { timeout = 10000, what = 'a condition' } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 80));
  }
}
// The part as the file holds it (the runtime's source sits in the file too).
const partIn = (source, from) => {
  const k = source.indexOf(`data-marble-copied-from="${from}`);
  if (k < 0) return '';
  const a = source.lastIndexOf('<figure', k);
  return source.slice(a, source.indexOf('</figure>', k) + 9);
};

test('a working part copied from an app pastes into a note as one of its blocks, and keeps working there', async () => {
  const { page: answer, errors } = await host.newPage({ viewport: { width: 1100, height: 900 } });
  const ctx = answer.context();
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: host.base });
  await answer.goto(`${host.base}/a/answer`);
  await answer.waitForFunction(() => Boolean(window.marbleRecords && window.marbleDriveParts));
  await waitFor(async () => (await answer.locator('[data-marble-id="f"] .dial circle').count()) === 1, { what: 'the figure to draw' });
  const before = await answer.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('[data-marble-id="fc"]'));
    const fig = getComputedStyle(document.querySelector('[data-marble-id="f"]'));
    return { color: cs.color, size: cs.fontSize, radius: fig.borderTopLeftRadius, padding: fig.paddingTop };
  });

  // Copy: the Drive's tool, the same thing Copy in Build mode runs.
  await answer.evaluate(() => window.marbleDriveParts.copy('f'));
  const clip = await answer.evaluate(() => navigator.clipboard.readText());
  assert.match(clip, /^<figure[^>]*data-marble-part="heat-loop"[^>]*data-marble-copied-from="answer#f"/);
  assert.doesNotMatch(clip, /data-marble-id=/);

  // Paste into the note, where the caret is: the note's own paste, whole.
  const note = await ctx.newPage();
  note.on('pageerror', (e) => errors.push(`note: ${e.message}`));
  await note.goto(`${host.base}/a/cabin`);
  await note.waitForFunction(() => Boolean(window.marble && window.marbleDriveParts));
  await note.waitForTimeout(300);
  await note.click('[data-marble-id="ln000002"]');
  await note.keyboard.press('End');
  await note.keyboard.press('Control+v');
  await waitFor(async () => partIn(await disk('cabin'), 'answer#f').includes('data-embed'), { what: 'the part in the note’s file, as an embed' });
  const held = partIn(await disk('cabin'), 'answer#f');
  assert.match(held, /type="marble\/kind" data-marble-defines="loop@1"/, 'my own copy: its kind came in allowed');
  await waitFor(async () => /data-marble-runtime="records@2"/.test(await disk('cabin')), { what: 'the runtime written into the note' });
  const fig = '.note [data-marble-part="heat-loop"]';
  await waitFor(async () => (await note.locator(`${fig} .dial circle`).count()) === 1, { what: 'the figure working in the note' });
  // Chosen just after the paste, it wears the note's ring; the caret moves on.
  await note.click('[data-marble-id="ln000001"]');
  const lookNow = () => note.evaluate((sel) => {
    const cs = getComputedStyle(document.querySelector(`${sel} figcaption`));
    const f = getComputedStyle(document.querySelector(sel));
    return { color: cs.color, size: cs.fontSize, radius: f.borderTopLeftRadius, padding: f.paddingTop };
  }, fig);
  // The ring's corners ease back once it leaves.
  await waitFor(async () => (await lookNow()).radius === before.radius, { what: 'the ring to leave', timeout: 3000 }).catch(() => {});
  assert.deepEqual(await lookNow(), before, 'it looks as it did in the app');

  // It works there; the note takes the change as written down, so typing in a
  // line afterwards does not file the old figure over it.
  await note.click(`${fig} [data-step="5"]`);
  await waitFor(async () => /data-air="-20"/.test(partIn(await disk('cabin'), 'answer#f')), { what: 'Warmer saved in the note' });
  await note.click('[data-marble-id="ln000001"]');
  await note.keyboard.press('End');
  await note.keyboard.type(' house');
  await note.waitForTimeout(1500);
  await waitFor(async () => (await disk('cabin')).includes('Cabin house'), { what: 'typing in the note' });
  assert.match(partIn(await disk('cabin'), 'answer#f'), /data-air="-20"/, 'the figure’s change survives the note’s typing');
  assert.match(await disk('answer'), /data-air="-25"/, 'the app it came from is untouched');

  await note.reload();
  await note.waitForFunction(() => Boolean(window.marbleRecords));
  await waitFor(async () => (await note.locator(`${fig} .deg [data-marble-drawn]`).textContent().catch(() => null)) === '-20', { what: 'the figure after a reload' });
  assert.equal(await note.locator(`${fig} .dial circle`).count(), 1);
  assert.deepEqual(errors, []);
});

test('a part pasted into an app with no runtime brings it; a part from elsewhere waits to be allowed', async () => {
  const { page: answer, errors } = await host.newPage({ viewport: { width: 1100, height: 900 } });
  const ctx = answer.context();
  await answer.goto(`${host.base}/a/answer`);
  await answer.waitForFunction(() => Boolean(window.marbleRecords && window.marbleDriveParts));
  const own = await answer.evaluate(async () => (await window.marbleDriveParts.tools()).copy(document.querySelector('[data-marble-id="f"]')).html);

  const plain = await ctx.newPage();
  plain.on('pageerror', (e) => errors.push(`plain: ${e.message}`));
  await plain.goto(`${host.base}/a/plain`);
  await plain.waitForFunction(() => Boolean(window.marble && window.marbleDriveParts));
  assert.equal(await plain.evaluate(() => Boolean(window.marbleRecords)), false);
  const p = await plain.evaluate((html) => window.marbleDriveParts.paste(html, { parent: document.querySelector('[data-marble-id="pm"]') }).then((r) => ({ id: r.id, runtimeAdded: r.runtimeAdded, trust: r.trust })), own);
  assert.equal(p.trust, 'trust');
  assert.equal(p.runtimeAdded, true);
  await waitFor(async () => /data-marble-runtime="records@2"/.test(await disk('plain')), { what: 'the runtime in the app’s file' });
  await waitFor(async () => (await plain.locator(`[data-marble-id="${p.id}"] .dial circle`).count()) === 1, { what: 'the part working at once' });

  // From somewhere else: its kind is held, and nothing in it runs until allowed.
  const foreign = own.replaceAll('loop@1', 'loop@9').replace('data-marble-copied-from="answer#f"', 'data-marble-copied-from="Someone else#x"').replace('<figcaption', '<img src="x" onerror="window.__ran = 1" alt=""><figcaption');
  const q = await plain.evaluate((html) => window.marbleDriveParts.paste(html, { parent: document.querySelector('[data-marble-id="pm"]') }).then((r) => ({ id: r.id, trust: r.trust, held: r.safety.held, stripped: r.safety.stripped })), foreign);
  assert.deepEqual([q.trust, q.held, q.stripped], ['check', 1, 1]);
  const qs = `[data-marble-id="${q.id}"]`;
  await waitFor(async () => /nothing in it runs until you allow it/.test(await plain.textContent(`${qs} [data-marble-held-notice]`).catch(() => '')), { what: 'the notice' });
  assert.equal(await plain.evaluate(() => window.__ran), undefined);
  assert.equal(await plain.locator(`${qs} .dial`).count(), 0);
  await plain.click(`${qs} [data-marble-held-notice] button:first-of-type`);
  await waitFor(async () => (await plain.locator(`${qs} .dial circle`).count()) === 1, { what: 'the allowed kind to draw' });

  // The owner's switch reaches the key the tools read.
  await plain.evaluate(() => { localStorage.setItem('marble-check-own-parts', '1'); dispatchEvent(new CustomEvent('marble-agent-prefs')); });
  assert.equal(await plain.evaluate(() => localStorage.getItem('marble:paste-own')), 'check');
  await plain.evaluate(() => { localStorage.setItem('marble-check-own-parts', '0'); dispatchEvent(new CustomEvent('marble-agent-prefs')); });
  assert.deepEqual(errors, []);
});

test('a part that declares itself, pasted into a note from Marble 0.3, brings the newer runtime and says to reload', async () => {
  const { page: halves, errors } = await host.newPage({ viewport: { width: 1100, height: 900 } });
  const ctx = halves.context();
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: host.base });
  await halves.goto(`${host.base}/a/halves`);
  await halves.waitForFunction(() => Boolean(window.marbleRecords && window.marbleDriveParts));
  await halves.evaluate(() => window.marbleDriveParts.copy('tp'));
  await waitFor(() => halves.evaluate(() => navigator.clipboard.readText().then((t) => t.includes('halves {'))), { what: 'the part on the clipboard' });

  const note = await ctx.newPage();
  note.on('pageerror', (e) => errors.push(`note: ${e.message}`));
  await note.goto(`${host.base}/a/older`);
  await note.waitForFunction(() => Boolean(window.marble && window.marbleDriveParts));
  await note.waitForTimeout(300);
  await note.click('[data-marble-id="ln000002"]');
  await note.keyboard.press('End');
  await note.keyboard.press('Control+v');
  await waitFor(async () => /<script[^>]*data-marble-id="rtold001"[^>]*>\s*\/\/ Marble records runtime 2/.test(await disk('older')), { what: 'the newer runtime in the note’s own script' });
  await waitFor(() => note.evaluate(() => document.documentElement.innerText.includes('Reload the page to start it') || [...document.querySelectorAll('*')].some((e) => e.shadowRoot?.textContent.includes('Reload the page to start it'))), { what: 'the words that say to reload' });

  await note.reload();
  await note.waitForFunction(() => Boolean(window.marbleRecords));
  await note.locator('.note [data-marble-part^="halves"] input').fill('60');
  await note.keyboard.press('Tab');
  await waitFor(async () => /data-bill="60"/.test(await disk('older')), { what: 'the bill saved in the note' });
  await waitFor(async () => /30/.test(await note.locator('.note [data-marble-part^="halves"] output').innerText()), { what: 'the half worked out' });
  assert.deepEqual(errors, []);
});
