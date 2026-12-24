// A file nothing here reads: what its first bytes say it is, the words in it,
// and the bytes themselves.
import { extOf, plural } from './kit.js';

const SIGNS = [
  ['4d5a', 'A Windows program or library'], ['7f454c46', 'A Linux program or library'], ['cffaedfe', 'A Mac program or library'], ['cafebabe', 'A Java class, or a Mac program for two processors'],
  ['0061736d', 'A WebAssembly module'], ['62706c697374', 'An Apple property list, in its binary form'], ['d0cf11e0', 'A container from older Microsoft Office'], ['4c000000011402', 'A Windows shortcut'],
  ['465753', 'A Flash movie'], ['435753', 'A Flash movie'], ['80', 'Possibly a Python pickle'], ['504d4f43434d4f43', 'A Windows migration file'], ['1f9d', 'A file packed with compress'], ['4f626a01', 'An Avro data file'],
  ['4c5a4950', 'A file packed with lzip'], ['213c617263683e', 'A library archive'], ['cefaedfe', 'A Mac program or library'],
];
const ABOUT = {
  dmg: 'A Mac disk image. Open it on a Mac.', exe: 'A Windows program.', msi: 'A Windows installer.', pkl: 'A Python pickle. Opening one runs code, so it is not opened here.', pickle: 'A Python pickle. Opening one runs code, so it is not opened here.',
  pyc: 'Compiled Python.', class: 'Compiled Java.', swf: 'A Flash movie. Browsers stopped playing these in 2021.', dwg: 'An AutoCAD drawing. Export it as DXF, PDF or STEP to see it here.', blend: 'A Blender scene. Export it as GLB to see it here.', mat: 'MATLAB data from before version 7.3.',
  one: 'A OneNote section.', accdb: 'An Access database.', mdb: 'An Access database.', torrent: 'A list of what a torrent holds.', rds: 'R data.', rda: 'R data.', sav: 'SPSS data. Export it as CSV to see it here.', dta: 'Stata data. Export it as CSV to see it here.', sas7bdat: 'SAS data. Export it as CSV to see it here.', djvu: 'A DjVu scan. Convert it to PDF to read it here.', pt: 'PyTorch weights.', pth: 'PyTorch weights.', safetensors: 'Model weights.', onnx: 'A neural network.', gguf: 'Model weights.',
};
const PAGE = 64 * 1024;

export async function bytes(box, ctx) {
  const { el } = ctx;
  if (!ctx.size) { box.append(ctx.empty('This file is empty')); return; }
  const head = await ctx.src.range(0, 16);
  const hex = [...head].map((b) => b.toString(16).padStart(2, '0')).join('');
  const sign = SIGNS.find(([sig]) => sig.length > 2 && hex.startsWith(sig))?.[1];
  const about = ABOUT[extOf(ctx.name)] ?? (sign ? `${sign}.` : 'Nothing here can draw this kind of file. These are its bytes.');
  let at = 0;
  const pages = Math.ceil(ctx.size / PAGE);
  const where = ctx.count();
  const dump = el('pre', { class: 'by-dump', tabindex: '0', 'aria-label': 'Bytes' });
  let mode = 'hex';
  async function draw() {
    const b = await ctx.src.range(at * PAGE, Math.min(ctx.size, (at + 1) * PAGE));
    where.textContent = pages > 1 ? `Part ${at + 1} of ${pages.toLocaleString()}` : plural(ctx.size, 'byte');
    if (mode === 'words') {
      const found = new TextDecoder('latin1').decode(b).match(/[\x20-\x7e\t]{5,}/g) ?? [];
      dump.textContent = found.join('\n') || 'No words in this part.';
      return;
    }
    const lines = [];
    for (let i = 0; i < b.length; i += 16) {
      const row = b.subarray(i, i + 16);
      lines.push(`${(at * PAGE + i).toString(16).padStart(8, '0')}  ${[...row].map((x) => x.toString(16).padStart(2, '0')).join(' ').padEnd(47)}  ${[...row].map((x) => (x > 31 && x < 127 ? String.fromCharCode(x) : '·')).join('')}`);
    }
    dump.textContent = lines.join('\n');
  }
  const step = (d) => { at = Math.max(0, Math.min(pages - 1, at + d)); draw(); };
  box.append(
    ctx.note(about),
    ctx.bar(ctx.pick([['hex', 'Bytes'], ['words', 'Words in it']], mode, (m) => { mode = m; draw(); }, 'Show'), where, ctx.grow(), ...(pages > 1 ? [ctx.btn('Earlier', () => step(-1)), ctx.btn('Later', () => step(1))] : [])),
    dump,
  );
  await draw();
}
