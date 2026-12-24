// The Note starter's clipboard, and the things in a note that are not words.
//
// Two promises. What is copied out of a note comes back into a note as it
// was: headings, lists at their depths, ticked boxes, quotes, code, marks and
// links, and an embed whole with names of its own. And everything in a note,
// a table or a figure an agent drew as much as a line of words, answers the
// text cursor: a click or an arrow chooses it, Backspace and Delete take it
// out, typing replaces it, Enter opens a line after it, and undo puts it back.

import assert from 'node:assert/strict';
import test from 'node:test';

import { build } from '../server/gallery.js';
import { startDrive } from './harness.js';

const FIGURE =
  '<div data-marble-id="fig00001" class="probe-fig" data-embed contenteditable="false" style="padding:14px;background:#eee">' +
  '<p data-marble-id="fig00002">Figure words</p><button data-marble-id="fig00003" type="button">Open</button></div>';
const NOTE =
  '<article class="note" data-marble-id="note0001">' +
  '<p data-marble-id="ln000001" data-marble-rich>Probe</p>' +
  '<p data-marble-id="ln000002" data-marble-rich>Alpha line</p>' +
  FIGURE +
  '<p data-marble-id="ln000003" data-marble-rich>Bravo line</p>' +
  '<h3 data-marble-id="ln000004" data-marble-rich>A subheading</h3>' +
  '<p data-marble-id="ln000005" data-marble-rich data-list="bullet">One <b>bold</b> point</p>' +
  '<p data-marble-id="ln000006" data-marble-rich data-list="bullet" data-indent="1">Under it, with <a href="https://example.com/">a link</a></p>' +
  '<p data-marble-id="ln000007" data-marble-rich data-list="check" data-done>Done thing</p>' +
  '<p data-marble-id="ln000008" data-marble-rich>Last line</p>' +
  '</article>';

const base = await build('note', { name: 'Clip' });
const clip = base.replace(/(<div class="notes" id="notes" data-marble-id="[^"]+">)/, `$1\n${NOTE}`);
const host = await startDrive({ agents: false, documents: { clip } });
test.after(() => host.close());

const pages = [];
test.after(async () => {
  for (const page of pages.splice(0)) await page.close().catch(() => {});
});

const open = async () => {
  for (const page of pages.splice(0)) await page.close().catch(() => {});
  await host.reset();
  const { page, errors } = await host.newPage({ viewport: { width: 1100, height: 900 } });
  pages.push(page);
  await page.goto(`${host.base}/a/clip`);
  await page.waitForFunction(() => Boolean(window.marble));
  await page.waitForTimeout(200);
  return { page, errors };
};

/** The open note's blocks: tag, id, the attributes a line keeps, words. */
const blocks = (page) =>
  page.evaluate(() =>
    [...document.querySelector('.note.marble-open').children].map((el) => ({
      id: el.getAttribute('data-marble-id'),
      tag: el.tagName,
      embed: el.hasAttribute('data-embed'),
      list: el.getAttribute('data-list'),
      indent: el.getAttribute('data-indent'),
      done: el.hasAttribute('data-done'),
      html: el.innerHTML,
      text: el.textContent,
    })),
  );

const filed = async (page) => {
  await page.evaluate(() => window.marble.flush());
  const answer = await fetch(`${host.base}/a/clip`, { headers: { accept: 'text/html' } });
  return answer.text();
};

const caretIn = (page, id, where) =>
  page.evaluate(([id, where]) => {
    const el = document.querySelector(`[data-marble-id="${id}"]`);
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(where === 'start');
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.querySelector('.note.marble-open').focus();
  }, [id, where]);

/** Select from `at` characters into one line to `to` characters into another. */
const selectAcross = (page, from, at, until, to) =>
  page.evaluate(([from, at, until, to]) => {
    const text = (id) => {
      const walk = document.createTreeWalker(document.querySelector(`[data-marble-id="${id}"]`), NodeFilter.SHOW_TEXT);
      return walk.nextNode();
    };
    const range = document.createRange();
    range.setStart(text(from), at);
    range.setEnd(text(until), to);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.querySelector('.note.marble-open').focus();
  }, [from, at, until, to]);

/** A copy or cut, with the clipboard it filled. */
const copy = (page, type = 'copy') =>
  page.evaluate((type) => {
    const data = new DataTransfer();
    const event = new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true });
    document.querySelector('.note.marble-open').dispatchEvent(event);
    return { handled: event.defaultPrevented, html: data.getData('text/html'), text: data.getData('text/plain'), note: data.getData('application/x-marble-note') };
  }, type);

/** A paste of whatever types are given, at the selection. */
const paste = (page, types) =>
  page.evaluate((types) => {
    const data = new DataTransfer();
    for (const [type, value] of Object.entries(types)) data.setData(type, value);
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    const sel = getSelection();
    const node = sel.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
    (node ?? document.querySelector('.note.marble-open')).dispatchEvent(event);
  }, types);

const ringed = (page) => page.evaluate(() => [...document.querySelectorAll('.marble-chosen')].map((el) => el.getAttribute('data-marble-id')));

test('a copy carries the lines as they are: styles, lists, marks, links and the embed between them', async () => {
  const { page, errors } = await open();
  await selectAcross(page, 'ln000002', 0, 'ln000008', 4);
  const out = await copy(page);
  assert.ok(out.handled, 'the note made the copy');
  assert.match(out.html, /data-marble-note/);
  assert.match(out.html, /<h3>A subheading<\/h3>/, 'a subheading is a heading');
  assert.match(out.html, /<ul><li data-list="bullet">One <b>bold<\/b> point<ul><li data-list="bullet" data-indent="1">Under it, with <a href="https:\/\/example.com\/">a link<\/a><\/li><\/ul><\/li><\/ul>/, 'bullets nest as a list');
  assert.match(out.html, /data-list="check" data-done=""><input type="checkbox" checked=""> Done thing/, 'a ticked box is ticked');
  assert.match(out.html, /data-embed[^>]*>.*Figure words/, 'the figure goes whole');
  assert.equal(out.text, 'Alpha line\nFigure words\nOpen\nBravo line\n## A subheading\n- One bold point\n  - Under it, with a link\n[x] Done thing\nLast');
  assert.ok(!out.html.includes('marble-chosen'), 'nothing of the page goes with it');
  assert.deepEqual(errors, []);
});

test('pasted back, it is the same lines, and the embed comes back with names of its own', async () => {
  const { page, errors } = await open();
  await selectAcross(page, 'ln000002', 0, 'ln000007', 10);
  const out = await copy(page);
  await caretIn(page, 'ln000008', 'end');
  await paste(page, { 'text/html': out.html, 'text/plain': out.text });
  await page.waitForTimeout(300);
  const after = await blocks(page);
  const fresh = after.slice(9);
  assert.equal(after[8].text, 'Last lineAlpha line', 'the first pasted line joins the line the caret was in');
  assert.ok(fresh[0].embed, 'then the figure');
  assert.notEqual(fresh[0].id, 'fig00001', 'with a name of its own');
  assert.equal(new Set(after.map((b) => b.id)).size, after.length, 'no name is used twice');
  assert.equal(fresh[1].text, 'Bravo line');
  assert.equal(fresh[2].tag, 'H3');
  assert.deepEqual([fresh[3].list, fresh[3].indent], ['bullet', null]);
  assert.match(fresh[3].html, /One <b[^>]*>bold<\/b> point/);
  assert.deepEqual([fresh[4].list, fresh[4].indent], ['bullet', '1']);
  assert.match(fresh[4].html, /<a [^>]*href="https:\/\/example.com\/"/);
  assert.deepEqual([fresh[5].list, fresh[5].done, fresh[5].text], ['check', true, 'Done thing']);
  const source = await filed(page);
  assert.equal((source.match(/Figure words/g) ?? []).length, 2, 'the copy reached the file');

  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForTimeout(300);
  assert.equal((await blocks(page)).length, 9, 'and one undo takes the whole paste back');
  assert.deepEqual(errors, []);
});

test('a paste from Google Docs keeps its headings, bold and nested bullets, not its dressing', async () => {
  const { page, errors } = await open();
  await caretIn(page, 'ln000008', 'end');
  const html =
    '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234">' +
    '<h1 dir="ltr"><span style="font-size:20pt;font-weight:400">Plan</span></h1>' +
    '<p dir="ltr"><span style="font-weight:700">Bold</span><span style="font-weight:400"> and </span><span style="font-style:italic">italic</span></p>' +
    '<ul><li dir="ltr" aria-level="1"><p dir="ltr"><span>First</span></p></li>' +
    '<li dir="ltr" aria-level="2"><p dir="ltr"><span>Second, deeper</span></p></li></ul></b>';
  await paste(page, { 'text/html': html, 'text/plain': 'Plan\nBold and italic\nFirst\nSecond, deeper' });
  await page.waitForTimeout(300);
  const after = await blocks(page);
  const fresh = after.slice(9);
  assert.equal(after[8].text, 'Last linePlan', 'the first line joins the caret\'s');
  assert.match(fresh[0].html, /^<b[^>]*>Bold<\/b> and <i[^>]*>italic<\/i>$/, 'bold and italic, and a <b> set to normal is nothing');
  assert.deepEqual([fresh[1].list, fresh[1].indent, fresh[1].text], ['bullet', null, 'First']);
  assert.deepEqual([fresh[2].list, fresh[2].indent, fresh[2].text], ['bullet', '1', 'Second, deeper']);
  assert.ok(!/style=|span|dir=/.test(after.map((b) => b.html).join('')), 'no dressing reached the note');
  assert.deepEqual(errors, []);
});

test('a heading pasted onto an empty line keeps its style; Ctrl+Shift+V pastes the words alone', async () => {
  const { page, errors } = await open();
  await caretIn(page, 'ln000008', 'end');
  await page.keyboard.press('Enter');
  await paste(page, { 'text/html': '<h2>Section</h2>', 'text/plain': 'Section' });
  await page.waitForTimeout(250);
  let after = await blocks(page);
  assert.deepEqual([after.at(-1).tag, after.at(-1).text], ['H3', 'Section'], 'a web page\'s h2 is a subheading here');

  await page.keyboard.press('Enter');
  // The keys as the page hears them, without the browser reading the real clipboard.
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'V', ctrlKey: true, shiftKey: true })));
  await paste(page, { 'text/html': '<h2>Plain</h2>', 'text/plain': 'Plain' });
  await page.waitForTimeout(250);
  after = await blocks(page);
  assert.deepEqual([after.at(-1).tag, after.at(-1).text], ['P', 'Plain'], 'matched to the line it went into');
  assert.deepEqual(errors, []);
});

test('Backspace beside an embed chooses it, the next one takes it out, and undo puts it back', async () => {
  const { page, errors } = await open();
  await caretIn(page, 'ln000003', 'start');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(100);
  assert.deepEqual(await ringed(page), ['fig00001'], 'chosen, and ringed');
  assert.ok((await blocks(page)).some((b) => b.id === 'fig00001'), 'not gone yet');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(200);
  assert.ok(!(await blocks(page)).some((b) => b.embed), 'gone');
  assert.ok(!(await filed(page)).includes('fig00001'), 'from the file too');
  await page.keyboard.type('!');
  await page.waitForTimeout(150);
  assert.equal((await blocks(page))[1].text, 'Alpha line!', 'the caret went to the end of the line before');

  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForTimeout(250);
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForTimeout(250);
  assert.ok((await filed(page)).includes('fig00001'), 'undo put it back, name and all');
  assert.deepEqual(errors, []);
});

test('Delete before an embed chooses it, and Delete again takes it out', async () => {
  const { page, errors } = await open();
  await caretIn(page, 'ln000002', 'end');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(100);
  assert.deepEqual(await ringed(page), ['fig00001']);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(200);
  const after = await blocks(page);
  assert.ok(!after.some((b) => b.embed));
  await page.keyboard.type('>');
  await page.waitForTimeout(150);
  assert.equal((await blocks(page))[2].text, '>Bravo line', 'the caret went to the start of the line after');
  assert.deepEqual(errors, []);
});

test('a click on an embed chooses it; its own buttons and words are still its own', async () => {
  const { page, errors } = await open();
  await caretIn(page, 'ln000008', 'end');
  await page.locator('[data-marble-id="fig00003"]').click();
  await page.waitForTimeout(100);
  assert.deepEqual(await ringed(page), [], 'its button is a button');
  const box = await page.locator('[data-marble-id="fig00001"]').boundingBox();
  await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2);
  await page.waitForTimeout(100);
  assert.deepEqual(await ringed(page), ['fig00001'], 'a click anywhere else chooses it');
  assert.deepEqual(errors, []);
});

test('chosen, Enter opens a line after it, typing replaces it, and the arrows step past it', async () => {
  const { page, errors } = await open();
  await caretIn(page, 'ln000003', 'start');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(80);
  assert.deepEqual(await ringed(page), ['fig00001'], 'Left from the line after chooses it');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('1');
  await page.waitForTimeout(150);
  assert.equal((await blocks(page))[1].text, 'Alpha line1', 'and Left again goes past it');

  await caretIn(page, 'ln000003', 'start');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Between');
  await page.waitForTimeout(200);
  let after = await blocks(page);
  assert.ok(after[2].embed);
  assert.equal(after[3].text, 'Between', 'Enter opened a line just after it');

  await caretIn(page, 'ln000003', 'start');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(150);
  await caretIn(page, 'ln000002', 'end');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(80);
  assert.deepEqual(await ringed(page), ['fig00001'], 'Right from the line before chooses it');
  await page.keyboard.type('Words instead');
  await page.waitForTimeout(250);
  after = await blocks(page);
  assert.ok(!after.some((b) => b.embed), 'typing replaced it');
  assert.ok(after.some((b) => b.text === 'Words instead'), 'with the words');
  assert.deepEqual(errors, []);
});

test('Ctrl+X on a chosen embed cuts it, and a paste puts it back somewhere else', async () => {
  const { page, errors } = await open();
  await caretIn(page, 'ln000003', 'start');
  await page.keyboard.press('ArrowLeft');
  const out = await copy(page, 'cut');
  await page.waitForTimeout(200);
  assert.ok(out.handled);
  assert.ok(!(await blocks(page)).some((b) => b.embed), 'cut out');
  await caretIn(page, 'ln000008', 'end');
  await paste(page, { 'text/html': out.html, 'text/plain': out.text });
  await page.waitForTimeout(250);
  const after = await blocks(page);
  assert.ok(after.at(-1).embed, 'pasted at the end');
  assert.deepEqual(await ringed(page), [after.at(-1).id], 'and chosen, so the next key acts on it');
  assert.deepEqual(errors, []);
});

test('a selection running across an embed rings it, and Backspace takes it with the words', async () => {
  const { page, errors } = await open();
  await selectAcross(page, 'ln000002', 3, 'ln000003', 3);
  await page.waitForTimeout(80);
  assert.deepEqual(await ringed(page), ['fig00001']);
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(200);
  const after = await blocks(page);
  assert.equal(after[1].text, 'Alpvo line', 'the two lines joined');
  assert.ok(!after.some((b) => b.embed));
  assert.deepEqual(errors, []);
});

test('pasted HTML cannot run anything, even dressed as a note', async () => {
  const { page, errors } = await open();
  await page.evaluate(() => { window.ran = false; });
  await caretIn(page, 'ln000008', 'end');
  const html = '<div data-marble-note=""><div data-embed="" contenteditable="false"><img src="x" onerror="window.ran = true">' +
    '<a href="javascript:window.ran=true">x</a><script>window.ran = true</script></div></div>';
  await paste(page, { 'text/html': html, 'text/plain': 'x' });
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.ran), false);
  const pasted = (await blocks(page)).find((b) => b.embed && b.id !== 'fig00001');
  assert.ok(pasted, 'the embed came in');
  assert.ok(!/onerror|javascript:|<script/.test(pasted.html), 'without anything that runs');
  await filed(page);
  assert.deepEqual(errors.filter((e) => !/404/.test(e)), [], 'the broken picture is the only complaint');
});
