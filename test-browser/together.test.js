// Two people in one document of the drive: the owner, signed in, and somebody
// with a share link. What each of them sees of the other, and what they never
// do: their own work, an agent's work twice, or a word about anybody reading.
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.MARBLE_TOGETHER_TICK = '150';
const { build } = await import('../server/gallery.js');
const { startDrive } = await import('./harness.js');

const SECRET = 'hunter2';
const TRIP = `<!doctype html>
<html data-marble-id="root"><head data-marble-id="head"><meta charset="utf-8"><title>Trip</title><style data-marble-id="css">body{font:16px/1.5 system-ui;max-width:640px;margin:40px auto}</style></head>
<body data-marble-id="body"><h1 data-marble-id="title" data-marble-editable="write">Trip to Lisbon</h1>
<section data-marble-id="pack"><h2 data-marble-id="packh">Packing</h2><p data-marble-id="p1" data-marble-editable="write">Bring the good umbrella.</p><p data-marble-id="p2" data-marble-editable="write">Two pairs of shoes.</p></section>
<section data-marble-id="food"><h2 data-marble-id="foodh">Food</h2><p data-marble-id="p3" data-marble-editable="write">Book the fish place.</p></section>
<script data-marble-id="scr">
document.addEventListener('focusin', (e) => { if (e.target.matches('[data-marble-editable]')) return; });
for (const el of document.querySelectorAll('[data-marble-editable]')) el.contentEditable = 'plaintext-only';
document.addEventListener('input', (e) => { const x = e.target.closest('[data-marble-editable]'); if (x) window.marble.op({ type: 'setText', id: window.marble.id(x), text: x.textContent }); });
</script></body></html>
`;
const host = await startDrive({ agents: false, documents: { ...Object.fromEntries(['alone', 'words', 'both', 'pick', 'mine', 'held', 'agent', 'changes'].map((name) => [name, TRIP])), notebook: await build('note', { name: 'Notebook' }) }, env: { MARBLE_DRIVE_SECRET: SECRET } });
test.after(() => host.close());
const pages = [], logs = [];
test.afterEach(async () => {
  for (const page of pages.splice(0)) await page.close().catch(() => {});
  assert.deepEqual(logs.splice(0).flatMap((l) => l.flat()).filter((e) => !/WebSocket|ws:\/\//.test(e)), []);
});

const el = (id) => `[data-marble-id="${id}"]`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, says, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) { const got = await what(); if (got) return got; if (Date.now() > end) assert.fail(`timed out: ${says}`); await sleep(60); }
}
async function owner(doc) {
  const { page, errors } = await host.newPage({ shell: false });
  pages.push(page); logs.push(errors);
  assert.equal((await page.request.post(`${host.base}/gate`, { data: { secret: SECRET } })).status(), 200);
  await page.goto(`${host.base}/a/${doc}`);
  await page.waitForFunction(() => Boolean(window.marbleDrivePeople?.available));
  return page;
}
async function guest(me, doc, role = 'modify') {
  const { link } = await (await me.request.post(`${host.base}/drive/shares`, { data: { path: doc, role } })).json();
  const { page, errors } = await host.newPage({ shell: false });
  pages.push(page); logs.push(errors);
  await page.goto(`${host.base}${link.href}`);
  await page.waitForFunction(() => Boolean(window.marble?.shareWrapped && window.marbleDrivePeople?.available));
  return page;
}
const file = (doc) => host.drive.store.read(doc);
const says = (page, id) => page.locator(el(id)).evaluate((x) => x.textContent);
const layer = (page) => page.evaluate(() => Boolean(window.marblePeople));
const shown = (page) => page.evaluate(() => window.marblePeople?.shown() ?? { marks: [], labels: [], active: [] });
const type = async (page, id, words) => { await page.locator(el(id)).click(); await page.keyboard.press('End'); await page.keyboard.type(words); };
const press = (page, name) => page.locator('[data-marble-layer] button, [data-marble-panel] button, marble-people button').filter({ hasText: name }).first();

test('alone, or on two of your own devices: nothing is loaded and nothing is said', async () => {
  const pc = await owner('alone'), phone = await owner('alone');
  await sleep(500);
  assert.equal(await layer(pc), false); assert.equal(await layer(phone), false);
  await type(phone, 'p2', ' And a hat.');
  await until(async () => await says(pc, 'p2') === 'Two pairs of shoes. And a hat.', 'the words on the other device');
  await sleep(300);
  assert.deepEqual((await shown(pc)).marks, [], 'your own words are not marked');
});

test('somebody else’s words arrive as they type them, marked in the words; reading says nothing', async () => {
  const a = await owner('words'), b = await guest(a, 'words');
  await b.locator(el('p3')).click();
  await sleep(600);
  assert.deepEqual((await shown(a)).marks, []); assert.deepEqual((await shown(a)).labels, []);
  assert.equal(await a.evaluate(() => document.querySelectorAll('[class*="mrbl-there"], .marble-looking').length), 0);
  await b.keyboard.press('End');
  const typing = b.keyboard.type(' At eight, by the river, for six of us.', { delay: 45 });
  const part = await until(async () => { const t = await says(a, 'p3'); return t !== 'Book the fish place.' && t; }, 'the first of them');
  assert.ok(part.length < 'Book the fish place. At eight, by the river, for six of us.'.length, `live, not at the end: ${part}`);
  await typing;
  await until(async () => /for six of us\.$/.test(await says(a, 'p3')), 'all of them');
  await until(async () => (await shown(a)).marks.some((m) => m.form === 'words'), 'the mark');
  assert.deepEqual((await shown(b)).marks, [], 'and not on the page of who wrote them');
  assert.doesNotMatch(await file('words'), /marble-people|data-marble-mark|marble-me/);
});

test('two people type in one paragraph at once, and every word of both is there', async () => {
  const a = await owner('both'), b = await guest(a, 'both');
  await a.locator(el('p1')).click(); await a.keyboard.press('Home');
  await b.locator(el('p1')).click(); await b.keyboard.press('End');
  await Promise.all([a.keyboard.type('Please, everybody: ', { delay: 40 }), b.keyboard.type(' It rains there.', { delay: 40 })]);
  const want = 'Please, everybody: Bring the good umbrella. It rains there.';
  await until(async () => await says(a, 'p1') === want && await says(b, 'p1') === want, `both to say it: ${await says(a, 'p1')} | ${await says(b, 'p1')}`);
  await until(async () => (await file('both')).includes(want), 'the file');
});

test('two answers to one thing: the first stays, both can be chosen, and choosing settles it for everyone', async () => {
  const a = await owner('pick'), b = await guest(a, 'pick');
  // Each before hearing of the other.
  const v = Number(await a.evaluate(() => window.marble.version ?? document.querySelector('meta[name="marble-version"]').content));
  await host.drive.writeOps('pick', [{ type: 'setText', id: 'p2', text: 'Three pairs of shoes.' }], { client: 'pc1', by: 'person', me: 'owner', base: v, both: true });
  await host.drive.writeOps('pick', [{ type: 'setText', id: 'p2', text: 'Just sandals.' }], { client: 'cleo1', by: 'person', me: 'v:cleo', who: 'Cleo', base: v, both: true });
  assert.match(await file('pick'), /data-marble-both="[^"]*Just sandals/);
  assert.equal(await says(a, 'p2'), 'Three pairs of shoes.');
  await until(async () => (await shown(a)).labels.length > 0, 'the choice to be offered');
  const labels = (await shown(a)).labels;
  assert.ok(labels.some((l) => /2|both|sandals/i.test(l.words)), JSON.stringify(labels));
  // Pressing the other one: it is what everybody has, and there is no more to choose.
  await a.getByRole('button').filter({ hasText: '2' }).first().click();
  await a.getByRole('button').filter({ hasText: /sandals/i }).first().click();
  await until(async () => await says(a, 'p2') === 'Just sandals.' && await says(b, 'p2') === 'Just sandals.', 'the choice on both pages');
  await until(async () => !/data-marble-both/.test(await file('pick')), 'nothing left to choose');
});

test('a version of your own, from the panel: nobody sees it until it is shared', async () => {
  const a = await owner('mine'), b = await guest(a, 'mine');
  await a.keyboard.press('Alt+KeyP');
  await a.getByRole('switch', { name: /Keep my changes to myself/ }).check();
  await until(() => a.evaluate(() => window.marble.together.state.own?.kind === 'mine'), 'a version of their own');
  await a.keyboard.press('Escape');
  await type(a, 'p1', ' And a book.');
  await sleep(900);
  assert.equal(await says(b, 'p1'), 'Bring the good umbrella.');
  assert.doesNotMatch(await file('mine'), /And a book/);
  await type(b, 'p3', ' For six.');
  await until(async () => /For six/.test(await says(a, 'p3')), 'what others do goes on arriving');
  await a.getByRole('button', { name: /^Share/ }).first().click();
  await until(async () => /And a book/.test(await says(b, 'p1')), 'what was shared');
  await until(() => a.evaluate(() => !window.marble.together.state.own), 'and it is over');
  // A reload is on the document itself.
  await a.reload(); assert.match(await says(a, 'p1'), /And a book/);
});

test('a part you hold: the other person is told, their change is offered, and taking it puts it in', async () => {
  const a = await owner('held'), b = await guest(a, 'held');
  await b.evaluate(() => {});
  await a.evaluate(() => window.marbleDrivePeople.show('people'));
  await a.keyboard.press('Escape');
  await a.evaluate(() => window.marblePeople.hold([window.marble.byId('pack')]));
  await until(async () => (await shown(b)).labels.some((l) => /is working on this/.test(l.words)), 'whose it is');
  await type(b, 'p2', ' And boots.');
  await until(() => b.evaluate(() => Boolean(window.marble.together.state.own)), 'it to be put aside for them');
  await sleep(500);
  assert.equal(await says(a, 'p2'), 'Two pairs of shoes.');
  assert.match(await says(b, 'p2'), /And boots/);
  assert.doesNotMatch(await file('held'), /And boots/);
  await a.getByRole('button', { name: 'Take in' }).click({ timeout: 8000 });
  await until(async () => /And boots/.test(await says(a, 'p2')) && /And boots/.test(await file('held')), 'it to be taken in');
  await a.getByRole('button', { name: 'Done' }).click();
  await until(async () => !(await shown(b)).labels.some((l) => /is working on this/.test(l.words)), 'the part to be everybody’s again');
});

test('an agent’s work is drawn once, by the drive', async () => {
  const a = await owner('agent'), b = await guest(a, 'agent');
  await type(b, 'p3', ' Hello.');
  await until(() => layer(a), 'the layer');
  await until(async () => (await shown(a)).marks.length > 0, 'the guest’s mark');
  const before = (await shown(a)).marks.length;
  await host.drive.writeOps('agent', [{ type: 'setText', id: 'p1', text: 'Bring two umbrellas.' }], { client: 'agent:abc123' });
  await until(async () => /two umbrellas/.test(await says(a, 'p1')), 'its words');
  assert.equal((await shown(a)).marks.length, before);
});

test('what has changed, and taking one of them back', async () => {
  const a = await owner('changes'), b = await guest(a, 'changes');
  await type(b, 'p2', ' And boots.'); await sleep(700);
  await a.keyboard.press('Escape'); await a.evaluate(() => document.activeElement?.blur());
  await a.keyboard.press('Alt+KeyH');
  await until(async () => await a.getByRole('button', { name: 'Take back', exact: true }).count(), 'the list');
  await a.getByRole('button', { name: 'Take back', exact: true }).first().click();
  await until(async () => await says(b, 'p2') === 'Two pairs of shoes.', 'it to be taken back for both');
  await until(async () => !/And boots/.test(await file('changes')), 'and in the file');
});

test('a note, with an editor of its own: words arrive while the other keeps writing', async () => {
  const a = await owner('notebook'), b = await guest(a, 'notebook');
  const ids = await a.evaluate(() => [...document.querySelectorAll('article.marble-open p')].map((x) => x.dataset.marbleId));
  const flat = async (page, id) => (await says(page, id)).replace(/\u00a0/g, ' ');
  // On lines of their own: each sees the other's as it is typed.
  await a.locator(el(ids[1])).click(); await a.keyboard.press('ControlOrMeta+ArrowDown'); await a.locator(el(ids[1])).click(); await a.keyboard.press('Home');
  await b.locator(el(ids[2])).click(); await b.keyboard.press('Home');
  await Promise.all([a.keyboard.type('One. ', { delay: 60 }), b.keyboard.type('Two. ', { delay: 60 })]);
  for (const page of [a, b]) await until(async () => /One\. /.test(await flat(page, ids[1])) && /Two\. /.test(await flat(page, ids[2])), 'both lines on both pages');
  // On one line: each keeps their place, and it comes together once they leave it.
  await b.locator(el(ids[1])).click(); await b.keyboard.press('End');
  await Promise.all([a.keyboard.type('Three. ', { delay: 60 }), b.keyboard.type(' Four. ', { delay: 60 })]);
  for (const page of [a, b]) await page.locator(el(ids[3])).click();
  for (const page of [a, b]) await until(async () => { const t = await flat(page, ids[1]); return /Three\./.test(t) && /Four\./.test(t); }, 'the one line on both pages');
  assert.equal(await flat(a, ids[1]), await flat(b, ids[1]));
  assert.doesNotMatch(await file('notebook'), /marble-alt|data-marble-both/);
});

test('the page’s menu opens who is here and what has changed', async () => {
  const { page, errors } = await host.newPage({ shell: true });
  pages.push(page);
  // This drive has no home page for the shell to look ahead to.
  logs.push({ flat: () => errors.filter((e) => !/404/.test(e)) });
  await page.request.post(`${host.base}/gate`, { data: { secret: SECRET } });
  await page.goto(`${host.base}/a/alone`);
  await page.waitForFunction(() => Boolean(window.marbleDrivePeople?.available));
  await page.keyboard.press('Control+\\');
  for (const [pick, words] of [['people', /Keep my changes to myself/], ['changes', /What has changed/]]) {
    await page.locator('[data-act="doc"]').first().click();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/menu.png` });
    await page.locator(`.menu [data-pick="${pick}"]`).click();
    await page.getByText(words).first().waitFor({ timeout: 5000 });
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${pick}.png` });
    await page.keyboard.press('Escape');
  }
});
