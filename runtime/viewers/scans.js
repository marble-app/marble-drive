// Medical images: DICOM and NIfTI, with the brightness window to turn.
import { lib, plain } from './kit.js';

/** Drag across for contrast, up and down for brightness, as on a scanner. */
function windowed(ctx, canvas, state, draw) {
  let from = null;
  canvas.addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY, state.width, state.centre]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (!from) return; const k = state.span / 400; state.width = Math.max(state.span / 1000, from[2] + (e.clientX - from[0]) * k); state.centre = from[3] + (e.clientY - from[1]) * k; draw(); });
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => { from = null; });
  ctx.tipWindow = 'Drag on the picture to change its brightness and contrast';
}
function paint(canvas, w, h, px, { centre, width }, invert) {
  canvas.width = w; canvas.height = h;
  const img = new ImageData(w, h);
  const lo = centre - width / 2;
  for (let i = 0; i < w * h; i++) { let v = ((px[i] - lo) / width) * 255; if (invert) v = 255 - v; img.data.set([v, v, v, 255], i * 4); }
  canvas.getContext('2d').putImageData(img, 0, 0);
}
const range = (px) => { let [lo, hi] = [Infinity, -Infinity]; for (const v of px) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };

function unRle(b, size) {
  const d = new DataView(b.buffer, b.byteOffset, b.length);
  const n = d.getUint32(0, true);
  const out = new Uint8Array(size);
  const plane = size / n;
  for (let s = 0; s < n; s++) {
    let p = d.getUint32(4 + s * 4, true);
    const end = s + 1 < n ? d.getUint32(8 + s * 4, true) : b.length;
    let k = 0;
    // The segments run from each number's high byte to its low one.
    const at = (i) => (n === 2 ? i * 2 + (1 - s) : i * n + s);
    while (p < end && k < plane) { const c = d.getInt8(p++); if (c >= 0) for (let i = 0; i <= c && k < plane; i++) out[at(k++)] = b[p++]; else if (c !== -128) { const v = b[p++]; for (let i = 0; i < 1 - c && k < plane; i++) out[at(k++)] = v; } }
  }
  return out;
}

export async function dicom(box, ctx) {
  const { el } = ctx;
  const { dicom: D } = await lib('medical.js');
  const b = await ctx.src.bytes();
  const set = D.parseDicom(b);
  const str = (t) => set.string(t)?.trim() || '';
  const [h, w] = [set.uint16('x00280010'), set.uint16('x00280011')];
  const day = (s) => (/^\d{8}$/.test(s) ? new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6)).toLocaleDateString(undefined, { dateStyle: 'medium' }) : s);
  const facts = ctx.facts([['Patient', str('x00100010').replaceAll('^', ' ')], ['Kind', str('x00080060')], ['Study', str('x00081030')], ['Series', str('x0008103e')], ['Date', day(str('x00080020'))], ['Part of the body', str('x00180015')], ['Made by', [str('x00080070'), str('x00081090')].filter(Boolean).join(' ')], ['Size', w ? `${w} × ${h}` : ''], ['Slice thickness', str('x00180050') && `${str('x00180050')} mm`]]);
  const pixel = set.elements.x7fe00010;
  if (!pixel || !w) { box.append(ctx.note('This DICOM file has no picture in it.'), facts); return; }
  const syntax = str('x00020010') || '1.2.840.10008.1.2';
  const frames = Number(str('x00280008')) || 1;
  const bits = set.uint16('x00280100') || 16;
  const signed = set.uint16('x00280103') === 1;
  const samples = set.uint16('x00280002') || 1;
  const planar = set.uint16('x00280006') === 1;
  const photo = str('x00280004');
  const slope = Number(str('x00281053')) || 1;
  const inter = Number(str('x00281052')) || 0;
  const size = w * h * samples * (bits / 8);
  const canvas = el('canvas', { class: 'sc-pic', role: 'img', 'aria-label': ctx.name });
  const encoded = (i) => {
    if (pixel.fragments.length === frames) return D.readEncapsulatedPixelDataFromFragments(set, pixel, i);
    const offsets = pixel.basicOffsetTable?.length ? pixel.basicOffsetTable : D.createJPEGBasicOffsetTable(set, pixel);
    return D.readEncapsulatedImageFrame(set, pixel, i, offsets);
  };
  async function frame(i) {
    if (/^1\.2\.840\.10008\.1\.2(\.1|\.2)?$/.test(syntax)) return b.subarray(pixel.dataOffset + i * size, pixel.dataOffset + (i + 1) * size);
    if (syntax === '1.2.840.10008.1.2.5') return unRle(encoded(i), size);
    if (syntax === '1.2.840.10008.1.2.4.50') return createImageBitmap(new Blob([encoded(i)], { type: 'image/jpeg' }));
    throw plain('This scan is packed in a way browsers can’t unpack. Export it uncompressed to see it here.');
  }
  const state = { centre: 0, width: 1, span: 1, at: 0 };
  let px = null;
  async function load(i) {
    const raw = await frame(i);
    if (raw instanceof ImageBitmap) { px = null; canvas.width = raw.width; canvas.height = raw.height; canvas.getContext('2d').drawImage(raw, 0, 0); return; }
    if (samples === 3) {
      const img = new ImageData(w, h);
      for (let k = 0; k < w * h; k++) for (let c = 0; c < 3; c++) { img.data[k * 4 + c] = raw[planar ? c * w * h + k : k * 3 + c]; img.data[k * 4 + 3] = 255; }
      canvas.width = w; canvas.height = h; canvas.getContext('2d').putImageData(img, 0, 0); px = null; return;
    }
    const d = new DataView(raw.buffer, raw.byteOffset, raw.length);
    const little = syntax !== '1.2.840.10008.1.2.2';
    px = new Float32Array(w * h);
    for (let k = 0; k < px.length; k++) px[k] = (bits === 8 ? raw[k] : signed ? d.getInt16(k * 2, little) : d.getUint16(k * 2, little)) * slope + inter;
    if (state.span === 1) { const [lo, hi] = range(px); state.span = hi - lo || 1; state.width = parseFloat(str('x00281051')) || state.span; state.centre = parseFloat(str('x00281050')) || (lo + hi) / 2; }
    draw();
  }
  const said = ctx.count();
  const draw = () => { if (px) { paint(canvas, w, h, px, state, photo === 'MONOCHROME1'); said.textContent = `Window ${Math.round(state.width)}, level ${Math.round(state.centre)}`; } };
  windowed(ctx, canvas, state, draw);
  const step = frames > 1 ? el('label', { class: 'fa-range' }, el('output', { text: `Frame 1 of ${frames}` }), el('input', { type: 'range', min: '0', max: String(frames - 1), value: '0', 'aria-label': 'Frame', oninput: (e) => { step.querySelector('output').textContent = `Frame ${Number(e.target.value) + 1} of ${frames}`; load(Number(e.target.value)); } })) : null;
  await load(0);
  box.append(ctx.bar(said, ctx.grow(), step), px ? ctx.note(ctx.tipWindow) : '', el('div', { class: 'sc' }, el('div', { class: 'sc-stage' }, canvas), facts));
}

export async function nifti(box, ctx) {
  const { el } = ctx;
  const { nifti: N } = await lib('medical.js');
  const b = await ctx.src.bytes();
  let buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  if (N.isCompressed(buf)) { const u = N.decompress(buf); buf = u.buffer ?? u; }
  if (!N.isNIFTI(buf)) throw new Error('no NIfTI header');
  const head = N.readHeader(buf);
  const raw = N.readImage(head, buf);
  const Kind = { 2: Uint8Array, 4: Int16Array, 8: Int32Array, 16: Float32Array, 64: Float64Array, 256: Int8Array, 512: Uint16Array, 768: Uint32Array }[head.datatypeCode];
  if (!Kind) throw plain('This scan holds colours or complex numbers, which are not drawn here.');
  if (!head.littleEndian && Kind.BYTES_PER_ELEMENT > 1) { const u = new Uint8Array(raw); for (let i = 0; i < u.length; i += Kind.BYTES_PER_ELEMENT) u.subarray(i, i + Kind.BYTES_PER_ELEMENT).reverse(); }
  const vox = new Kind(raw.slice(0, raw.byteLength - (raw.byteLength % Kind.BYTES_PER_ELEMENT)));
  const [, X, Y, Z, V] = head.dims.map((n) => Math.max(1, n));
  const [, sx, sy, sz] = head.pixDims.map((n) => Math.abs(n) || 1);
  let vol = 0;
  const some = [];
  for (let i = 0; i < vox.length; i += Math.max(1, Math.floor(vox.length / 200_000))) some.push(vox[i]);
  some.sort((p, q) => p - q);
  const [lo, hi] = [some[0], some[Math.floor(some.length * 0.995)] || some.at(-1)];
  const state = { span: hi - lo || 1, width: hi - lo || 1, centre: (lo + hi) / 2 };
  const PLANES = [
    { name: 'From above', w: X, h: Y, n: Z, ratio: (X * sx) / (Y * sy), at: (i, j, k) => i + X * (Y - 1 - j + Y * k) },
    { name: 'From the front', w: X, h: Z, n: Y, ratio: (X * sx) / (Z * sz), at: (i, j, k) => i + X * (k + Y * (Z - 1 - j)) },
    { name: 'From the side', w: Y, h: Z, n: X, ratio: (Y * sy) / (Z * sz), at: (i, j, k) => k + X * (i + Y * (Z - 1 - j)) },
  ].filter((p) => p.w > 1 && p.h > 1);
  const draws = [];
  const all = () => draws.forEach((d) => d());
  const views = PLANES.map((p) => {
    const canvas = el('canvas', { class: 'sc-pic', style: `aspect-ratio:${p.ratio}`, role: 'img', 'aria-label': p.name });
    let k = Math.floor(p.n / 2);
    const said = el('span', { text: `${k + 1} of ${p.n}` });
    const draw = () => { const px = new Float32Array(p.w * p.h); const base = vol * X * Y * Z; for (let j = 0; j < p.h; j++) for (let i = 0; i < p.w; i++) px[j * p.w + i] = vox[base + p.at(i, j, k)]; paint(canvas, p.w, p.h, px, state); said.textContent = `${k + 1} of ${p.n}`; };
    draws.push(draw);
    windowed(ctx, canvas, state, all);
    return el('figure', { class: 'sc-view' }, canvas, el('figcaption', {}, p.name, said, p.n > 1 ? el('input', { type: 'range', min: '0', max: String(p.n - 1), value: String(k), 'aria-label': `${p.name}, slice`, oninput: (e) => { k = Number(e.target.value); draw(); } }) : null));
  });
  const volume = V > 1 ? el('label', { class: 'fa-range' }, el('output', { text: `Volume 1 of ${V}` }), el('input', { type: 'range', min: '0', max: String(V - 1), value: '0', 'aria-label': 'Volume', oninput: (e) => { vol = Number(e.target.value); volume.querySelector('output').textContent = `Volume ${vol + 1} of ${V}`; all(); } })) : null;
  box.append(ctx.bar(ctx.count(`${X} × ${Y} × ${Z}, ${[sx, sy, sz].map((n) => Number(n.toFixed(2))).join(' × ')} mm each`), ctx.grow(), volume), ctx.note(ctx.tipWindow), el('div', { class: 'sc-planes' }, ...views));
  all();
}
