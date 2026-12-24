// Every kind of file opens as itself on the viewer (runtime/viewers), and a
// file dropped where a page has no use for it goes in the page's folder
// (runtime/file-drop.js).
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

import { build } from '../server/gallery.js';
import { makePptx } from '../test/fixtures/pptx.js';
import { startDrive } from './harness.js';

const host = await startDrive({ agents: false, documents: { 'Work/garden': '<!doctype html><html><head><title>G</title></head><body data-marble-id="b"><h1 data-marble-id="h">Garden</h1></body></html>', 'Work/notes': await build('note', { name: 'notes' }) } });
test.after(() => host.close());

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function tar(name, body) {
  const head = Buffer.alloc(512);
  head.write(name, 0);
  head.write('0000644\0', 100);
  head.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124);
  head.write('00000000000\0', 136);
  head.write('        0', 148);
  head.write('ustar\x0000', 257);
  head.write(`${head.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
  return Buffer.concat([head, body, Buffer.alloc(512 - (body.length % 512)), Buffer.alloc(1024)]);
}
function npy() {
  const head = "{'descr': '<f8', 'fortran_order': False, 'shape': (2, 2), }".padEnd(117) + '\n';
  const b = Buffer.alloc(10 + head.length + 32);
  b.write('\x93NUMPY', 0, 'latin1'); b[6] = 1; b.writeUInt16LE(head.length, 8); b.write(head, 10);
  [1, 2, 3, 4.5].forEach((v, i) => b.writeDoubleLE(v, 10 + head.length + i * 8));
  return b;
}
const wav = () => { const b = Buffer.alloc(44 + 8000); b.write('RIFF', 0); b.writeUInt32LE(8036, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(8000, 40); b.fill(128, 44); return b; };
const pdf = () => Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n');

// name → bytes, and what the page must then hold.
const FILES = {
  'pic.png': [PNG, 'img.im-pic'],
  'draw.svg': ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><script>window.top.bad = 1</script><circle r="4"/></svg>', '.im-pic'],
  'paper.pdf': [pdf(), '.pdfViewer .page canvas'],
  'sheet.csv': ['name,n\nPeach,1\n"Plum, red",2\n', '.gr-c:text("Plum, red")'],
  'rows.jsonl': ['{"a":1}\n{"a":2}\n', '.gr-c'],
  'conf.yaml': ['trees:\n  - peach\n', 'text=peach'],
  'sound.wav': [wav(), 'audio'],
  'files.tar.gz': [zlib.gzipSync(tar('in/words.txt', Buffer.from('hello'))), '.ar-name:text("words.txt")'],
  'array.npy': [npy(), 'text=64-bit decimals'],
  'study.ipynb': [JSON.stringify({ nbformat: 4, metadata: {}, cells: [{ cell_type: 'code', execution_count: 1, source: 'x = 1', outputs: [{ output_type: 'display_data', data: { 'text/html': '<b>bold</b><img src=x onerror="window.bad=1"><script>window.bad = 1</script>' } }] }] }), '.nb-html b'],
  'letter.eml': ['From: Ana <a@example.com>\r\nTo: b@example.com\r\nSubject: Plums\r\nContent-Type: text/html\r\n\r\n<p>Hello</p><script>top.bad = 1</script>', '.ml h2:text("Plums")'],
  'days.ics': ['BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261224T090000Z\r\nSUMMARY:Prune\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n', '.cl-ev:has-text("Prune")'],
  'people.vcf': ['BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ana Ruiz\r\nEND:VCARD\r\n', '.ct strong:text("Ana Ruiz")'],
  'film.srt': ['1\n00:00:01,000 --> 00:00:02,000\nHello there\n', '.cu p:text("Hello there")'],
  'flow.mmd': ['graph TD\n A --> B\n', '.im-pic'],
  'spots.geojson': [JSON.stringify({ type: 'Point', coordinates: [1, 2] }), '.leaflet-container path'],
  'site.url': ['[InternetShortcut]\r\nURL=https://example.com/\r\n', '.lk a[href="https://example.com/"]'],
  'talk.pptx': [makePptx(), 'iframe.sl-frame'],
  'notes.txt': ['Plain words', 'text=Plain words'],
  'odd.qqq': [Buffer.from([0, 255, 1, 2]), '.by-dump'],
};

test('each kind of file opens as itself, and nothing in one runs', async () => {
  for (const [name, [body]] of Object.entries(FILES)) await fsp.writeFile(path.join(host.root, 'Work', name), body);
  const { page, errors } = await host.newPage();
  for (const [name, [, holds]] of Object.entries(FILES)) {
    await page.goto(`${host.base}/drive/file?path=${encodeURIComponent(`Work/${name}`)}`);
    assert.match(page.url(), /\/view\/Work\//, name);
    await page.locator(holds).first().waitFor({ state: 'attached', timeout: 15_000 }).catch(() => assert.fail(`${name}: no ${holds} — ${errors.join(' | ')}`));
    assert.equal(await page.evaluate(() => window.bad), undefined, name);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} is no wider than the page`);
  }
  await page.close();
});

test('a table of words can be edited and saved from the viewer', async () => {
  await fsp.writeFile(path.join(host.root, 'Work', 'edit.csv'), 'a,b\n1,2\n');
  const { page } = await host.newPage();
  await page.goto(`${host.base}/view/Work/edit.csv`);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.locator('textarea').fill('a,b\n3,4\n');
  await page.getByRole('button', { name: 'Save' }).click();
  for (let i = 0; i < 40 && (await fsp.readFile(path.join(host.root, 'Work', 'edit.csv'), 'utf8')) !== 'a,b\n3,4\n'; i += 1) await new Promise((r) => setTimeout(r, 50));
  assert.equal(await fsp.readFile(path.join(host.root, 'Work', 'edit.csv'), 'utf8'), 'a,b\n3,4\n');
  await page.close();
});

const drop = (page, at, files) => page.evaluate(([sel, list]) => {
  const data = new DataTransfer();
  for (const [name, type] of list) data.items.add(new File([`in ${name}`], name, { type }));
  const el = document.querySelector(sel);
  for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, composed: true, cancelable: true, dataTransfer: data }));
}, [at, files]);
const landed = async (name) => {
  for (let i = 0; i < 60; i += 1) { if (await host.drive.store.hasFile(name)) return true; await new Promise((r) => setTimeout(r, 50)); }
  return false;
};

test('a file dropped on a page with no use for it goes in the page\'s folder', async () => {
  const { page, errors } = await host.newPage();
  await page.goto(`${host.base}/a/Work/garden`);
  await page.waitForFunction(() => window.marble?.drive?.takeFiles);
  await drop(page, 'h1', [['dropped.xyz', '']]);
  assert.ok(await landed('Work/dropped.xyz'));
  await page.locator('#marble-file-drop p:has-text("Added dropped.xyz to Work.")').waitFor();
  assert.match(page.url(), /\/a\/Work\/garden$/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a note keeps its pictures and passes on the rest', async () => {
  const { page } = await host.newPage();
  await page.goto(`${host.base}/a/Work/notes`);
  await page.waitForFunction(() => window.marble?.drive?.takeFiles && document.querySelector('.note.marble-open'));
  await drop(page, '.note.marble-open', [['scan.heic', 'image/heic'], ['paper.docx', '']]);
  assert.ok(await landed('Work/scan.heic'));
  assert.ok(await landed('Work/paper.docx'));
  await page.close();
});
