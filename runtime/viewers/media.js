// Things to look at and listen to: pictures of every sort, film, sound, MIDI.
import { LIB, colour, extOf, gunzip, inWorker, latin1, lib, mimeOf, openZip, parseXml, plain, plural, script, surface } from './kit.js';

// ---------------------------------------------------------------- pictures

const NATIVE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'image/x-icon', 'image/svg+xml']);

/** A picture's real format, from its first bytes: a .jpg is often a .webp. */
function formatOf(b, name) {
  const s = latin1(b.subarray(0, 16));
  if (b[0] === 0x89 && s.slice(1, 4) === 'PNG') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (s.startsWith('GIF8')) return 'gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'webp';
  if (s.startsWith('BM')) return 'bmp';
  if (s.startsWith('8BPS')) return 'psd';
  if (s.startsWith('qoif')) return 'qoi';
  if (s.startsWith('farbfeld')) return 'ff';
  if (s.startsWith('icns')) return 'icns';
  if (s.startsWith('DDS ')) return 'dds';
  if (s.startsWith('#?')) return 'hdr';
  if (s.startsWith('PK')) return 'zipped';
  if (/^P[1-7]\s/.test(s)) return 'pnm';
  if (b[0] === 0x76 && b[1] === 0x2f) return 'exr';
  if ((b[0] === 0xff && b[1] === 0x0a) || s.slice(4, 8) === 'JXL ') return 'jxl';
  if (s.slice(4, 8) === 'jP  ' || (b[0] === 0xff && b[1] === 0x4f && b[2] === 0xff)) return 'jp2';
  if (s.slice(4, 8) === 'ftyp') return /avi[fs]/.test(s.slice(8, 12)) ? 'avif' : s.slice(8, 12) === 'crx ' ? 'raw' : 'heic';
  const ext = extOf(name);
  if (/^(II\*\0|MM\0\*)/.test(s)) return ['tif', 'tiff'].includes(ext) || !ext ? 'tiff' : 'raw';
  if (['tga', 'ico', 'cur', 'svg'].includes(ext)) return ext;
  return 'raw';
}

function canvasOf(width, height, rgba) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  c.getContext('2d').putImageData(new ImageData(rgba instanceof Uint8ClampedArray ? rgba : new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, width * height * 4), width, height), 0, 0);
  return c;
}
const canLoad = (url) => new Promise((done) => { const i = new Image(); i.onload = () => done(i.naturalWidth > 0); i.onerror = () => done(false); i.src = url; });

/** The biggest whole JPEG or PNG inside a file: every camera raw carries one,
 *  and so does nearly every design file, for its own thumbnail. */
function embedded(b) {
  let best = null;
  for (let i = 0; i + 8 < b.length; i++) {
    if (b[i] === 0xff && b[i + 1] === 0xd8 && b[i + 2] === 0xff) {
      let p = i + 2;
      let dims = null;
      while (p + 9 < b.length && b[p] === 0xff) {
        const m = b[p + 1];
        if (m === 0xff) { p += 1; continue; }
        const len = (b[p + 2] << 8) | b[p + 3];
        // C3 is the lossless kind a raw's own pixels are in: no browser reads it.
        if (m >= 0xc0 && m <= 0xc2) dims = [(b[p + 7] << 8) | b[p + 8], (b[p + 5] << 8) | b[p + 6]];
        else if (m === 0xc3) break;
        if (m === 0xda) { p += 2 + len; while (p + 1 < b.length && !(b[p] === 0xff && b[p + 1] !== 0 && !(b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7))) p++; if (b[p + 1] === 0xd9) break; continue; }
        if (len < 2) break;
        p += 2 + len;
      }
      if (dims && dims[0] * dims[1] > (best?.area ?? 0)) best = { from: i, to: Math.min(b.length, p + 2), area: dims[0] * dims[1], type: 'image/jpeg' };
      if (dims) i = p;
    } else if (b[i] === 0x89 && b[i + 1] === 0x50 && b[i + 2] === 0x4e && b[i + 3] === 0x47 && b[i + 4] === 0x0d) {
      const d = new DataView(b.buffer, b.byteOffset + i);
      const area = d.getUint32(16) * d.getUint32(20);
      let p = i + 8;
      while (p + 8 < b.length) { const len = new DataView(b.buffer, b.byteOffset + p).getUint32(0); const end = latin1(b.subarray(p + 4, p + 8)) === 'IEND'; p += 12 + len; if (end) break; }
      if (area > (best?.area ?? 0) && p <= b.length) best = { from: i, to: p, area, type: 'image/png' };
    }
  }
  return best && new Blob([b.subarray(best.from, best.to)], { type: best.type });
}

/** Float pixels to a screen's eight bits, with an exposure to turn. */
function toneMap({ data, width, height, channels, flip }, stops) {
  const out = new Uint8ClampedArray(width * height * 4);
  const gain = 2 ** stops;
  for (let y = 0; y < height; y++) {
    const sy = flip ? height - 1 - y : y;
    for (let x = 0; x < width; x++) {
      const i = (sy * width + x) * channels;
      const o = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) { const v = Math.max(0, data[channels === 1 ? i : i + c] * gain); out[o + c] = 255 * (v / (1 + v)) ** (1 / 2.2) * 1.25; }
      out[o + 3] = 255;
    }
  }
  return out;
}

const DECODE = {
  async tiff(b) {
    const UTIF = await lib('tiff.js').then((m) => m.default);
    const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
    const pages = UTIF.decode(buf).filter((p) => p.t256 && p.t257);
    return {
      frames: pages.length,
      frame(i) { const p = pages[i]; if (!p.data) UTIF.decodeImage(buf, p); return canvasOf(p.width, p.height, new Uint8ClampedArray(UTIF.toRGBA8(p))); },
    };
  },
  async heic(b) {
    const images = await inWorker('heic', { bytes: b });
    if (!images.length) throw new Error('no picture in it');
    return {
      frames: images.length,
      frame: (i) => canvasOf(images[i].width, images[i].height, images[i].data),
    };
  },
  async psd(b) {
    const { readPsd } = await lib('psd.js');
    const psd = readPsd(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), { skipLayerImageData: true, skipThumbnail: true });
    if (!psd.canvas) throw plain('This Photoshop file was saved without a flattened copy, so there is nothing to show without Photoshop. Saving it with “Maximize compatibility” on adds one.');
    const names = [];
    const walk = (list, depth) => { for (const l of [...(list ?? [])].reverse()) { names.push([depth, l.name || 'Layer', l.hidden]); if (l.children) walk(l.children, depth + 1); } };
    walk(psd.children, 0);
    return { frames: 1, frame: () => psd.canvas, layers: names };
  },
  async jxl(b) {
    const { default: make } = await lib('jxl/jxl_dec.js');
    const mod = await make({ locateFile: (f) => `${LIB}jxl/${f}` });
    const img = mod.decode(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    if (!img) throw new Error('the picture could not be decoded');
    return { frames: 1, frame: () => canvasOf(img.width, img.height, img.data) };
  },
  async tga(b) {
    const { TGALoader } = await lib('three.js');
    const t = new TGALoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    // Its rows come bottom first, which is how a graphics card wants them.
    const out = new Uint8ClampedArray(t.data.length);
    const row = t.width * 4;
    for (let y = 0; y < t.height; y++) out.set(t.data.subarray((t.height - 1 - y) * row, (t.height - y) * row), y * row);
    return { frames: 1, frame: () => canvasOf(t.width, t.height, t.flipY === false ? new Uint8ClampedArray(t.data) : out) };
  },
  async float(b, format) {
    const three = await lib('three.js');
    const loader = format === 'exr' ? new three.EXRLoader() : new three.HDRLoader();
    loader.setDataType(three.FloatType);
    const t = loader.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    const channels = Math.round(t.data.length / (t.width * t.height));
    const px = { data: t.data, width: t.width, height: t.height, channels, flip: format === 'exr' };
    return { frames: 1, exposure: true, frame: (i, stops = 0) => canvasOf(t.width, t.height, toneMap(px, stops)) };
  },
  async dds(b) {
    const three = await lib('three.js');
    const t = new three.DDSLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), false);
    const tex = new three.CompressedTexture(t.mipmaps.slice(0, 1), t.width, t.height, t.format);
    tex.minFilter = three.LinearFilter;
    tex.colorSpace = three.SRGBColorSpace;
    tex.needsUpdate = true;
    const gl = new three.WebGLRenderer({ alpha: true, preserveDrawingBuffer: true });
    gl.setSize(t.width, t.height, false);
    const scene = new three.Scene();
    const plane = new three.Mesh(new three.PlaneGeometry(2, 2), new three.MeshBasicMaterial({ map: tex, transparent: true }));
    plane.scale.y = -1;
    plane.material.side = three.DoubleSide;
    scene.add(plane);
    gl.render(scene, new three.OrthographicCamera(-1, 1, 1, -1, -1, 1));
    const c = document.createElement('canvas');
    c.width = t.width; c.height = t.height;
    c.getContext('2d').drawImage(gl.domElement, 0, 0);
    gl.dispose();
    return { frames: 1, frame: () => c };
  },
  pnm(b) {
    let p = 0;
    const token = () => {
      for (;;) { while (b[p] <= 32) p++; if (b[p] !== 35) break; while (b[p] !== 10 && p < b.length) p++; }
      const from = p;
      while (b[p] > 32) p++;
      return latin1(b.subarray(from, p));
    };
    const kind = Number(token().slice(1));
    let [w, h, max, depth] = [0, 0, 255, 1];
    if (kind === 7) {
      for (let t = token(); t !== 'ENDHDR'; t = token()) { if (t === 'WIDTH') w = +token(); else if (t === 'HEIGHT') h = +token(); else if (t === 'MAXVAL') max = +token(); else if (t === 'DEPTH') depth = +token(); }
    } else {
      w = +token(); h = +token();
      if (kind !== 1 && kind !== 4) max = +token();
      depth = kind === 3 || kind === 6 ? 3 : 1;
    }
    p += 1;
    const out = new Uint8ClampedArray(w * h * 4);
    const wide = max > 255;
    for (let i = 0; i < w * h; i++) {
      const px = [];
      if (kind === 4) { const row = Math.ceil(w / 8); const x = i % w; px.push((b[p + Math.floor(i / w) * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 255); }
      else for (let c = 0; c < depth; c++) {
        let v;
        if (kind === 1) { while (b[p] <= 32) p++; v = b[p++] === 49 ? 0 : 255; } else if (kind < 4) v = (+token() * 255) / max; else { v = wide ? (b[p] << 8) | b[p + 1] : b[p]; p += wide ? 2 : 1; v = (v * 255) / max; }
        px.push(v);
      }
      const grey = px.length < 3;
      out.set([px[0], grey ? px[0] : px[1], grey ? px[0] : px[2], px.length === 2 ? px[1] : px[3] ?? 255], i * 4);
    }
    return { frames: 1, frame: () => canvasOf(w, h, out) };
  },
  ff(b) {
    const d = new DataView(b.buffer, b.byteOffset);
    const [w, h] = [d.getUint32(8), d.getUint32(12)];
    const out = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < out.length; i++) out[i] = b[16 + i * 2];
    return { frames: 1, frame: () => canvasOf(w, h, out) };
  },
  qoi(b) {
    const d = new DataView(b.buffer, b.byteOffset);
    const [w, h] = [d.getUint32(4), d.getUint32(8)];
    const out = new Uint8ClampedArray(w * h * 4);
    const seen = new Uint8Array(256);
    let [r, g, bl, a, p, run] = [0, 0, 0, 255, 14, 0];
    for (let i = 0; i < out.length; i += 4) {
      if (run > 0) run--;
      else {
        const t = b[p++];
        if (t === 0xfe) { r = b[p++]; g = b[p++]; bl = b[p++]; } else if (t === 0xff) { r = b[p++]; g = b[p++]; bl = b[p++]; a = b[p++]; } else if (t >> 6 === 0) { r = seen[t * 4]; g = seen[t * 4 + 1]; bl = seen[t * 4 + 2]; a = seen[t * 4 + 3]; } else if (t >> 6 === 1) { r = (r + ((t >> 4) & 3) - 2) & 255; g = (g + ((t >> 2) & 3) - 2) & 255; bl = (bl + (t & 3) - 2) & 255; } else if (t >> 6 === 2) { const n = b[p++]; const dg = (t & 63) - 32; r = (r + dg - 8 + (n >> 4)) & 255; g = (g + dg) & 255; bl = (bl + dg - 8 + (n & 15)) & 255; } else run = t & 63;
        seen.set([r, g, bl, a], ((r * 3 + g * 5 + bl * 7 + a * 11) % 64) * 4);
      }
      out[i] = r; out[i + 1] = g; out[i + 2] = bl; out[i + 3] = a;
    }
    return { frames: 1, frame: () => canvasOf(w, h, out) };
  },
  /** JPEG 2000 is a thing PDFs hold, so it is handed to the PDF reader as one. */
  async jp2(b) {
    let [w, h] = [0, 0];
    for (let i = 0; i < Math.min(b.length, 4000); i++) {
      if (b[i] === 0x69 && b[i + 1] === 0x68 && b[i + 2] === 0x64 && b[i + 3] === 0x72) { const d = new DataView(b.buffer, b.byteOffset + i + 4); h = d.getUint32(0); w = d.getUint32(4); break; }
      if (b[i] === 0xff && b[i + 1] === 0x51) { const d = new DataView(b.buffer, b.byteOffset + i + 6); w = d.getUint32(0) - d.getUint32(8); h = d.getUint32(4) - d.getUint32(12); break; }
    }
    if (!w || !h) throw new Error('its size could not be read');
    const parts = [];
    let at = 0;
    const offs = [];
    const add = (x) => { const u = typeof x === 'string' ? new TextEncoder().encode(x) : x; parts.push(u); at += u.length; };
    const obj = (n, x) => { offs[n] = at; add(`${n} 0 obj\n`); for (const y of x) add(y); add('\nendobj\n'); };
    const draw = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
    add('%PDF-1.7\n');
    obj(1, ['<</Type/Catalog/Pages 2 0 R>>']);
    obj(2, ['<</Type/Pages/Kids[3 0 R]/Count 1>>']);
    obj(3, [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</I 5 0 R>>>>/Contents 4 0 R>>`]);
    obj(4, [`<</Length ${draw.length}>>stream\n${draw}\nendstream`]);
    obj(5, [`<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/Filter/JPXDecode/Length ${b.length}>>stream\n`, b, '\nendstream']);
    const xref = at;
    add(`xref\n0 6\n0000000000 65535 f \n${offs.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
    const { openPdf } = await import('./documents.js');
    const pdf = await openPdf(new Uint8Array(await new Blob(parts).arrayBuffer()));
    const page = await pdf.getPage(1);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    await page.render({ canvas, viewport: page.getViewport({ scale: 1 }) }).promise;
    return { frames: 1, frame: () => canvas };
  },
};

/** What to put on the stage: an <img>'s address, or canvases drawn from bytes. */
async function pictures(ctx) {
  const head = await ctx.src.range(0, 64);
  const format = formatOf(head, ctx.name);
  const type = mimeOf(`x.${format}`);
  if (NATIVE.has(type)) {
    const url = format === 'svg' || !['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico'].includes(ctx.ext) || ctx.blob
      ? URL.createObjectURL(await ctx.src.blob(type)) : ctx.url;
    if (url.startsWith('blob:')) ctx.onClose(() => URL.revokeObjectURL(url));
    if (await canLoad(url)) return { url, frames: 1, format };
    if (NATIVE.has(type) && !['avif', 'bmp'].includes(format)) throw new Error('the picture could not be decoded');
  }
  const b = await ctx.src.bytes();
  if (format === 'heic' || format === 'jxl') {
    // Safari reads these itself.
    const url = URL.createObjectURL(new Blob([b], { type }));
    ctx.onClose(() => URL.revokeObjectURL(url));
    if (await canLoad(url)) return { url, frames: 1, format };
  }
  if (format === 'exr' || format === 'hdr') return DECODE.float(b, format);
  if (format === 'zipped') return fromZip(ctx);
  if (format === 'icns') return fromIcns(ctx, b);
  if (DECODE[format]) {
    try { return await DECODE[format](b); } catch (err) { if (err.plain) throw err; console.warn(err); }
  }
  const inside = embedded(b);
  // A raw with no preview saved in it can still be a plain enough TIFF.
  if (!inside && /^(II\*|MM\0)/.test(latin1(b.subarray(0, 4)))) { try { const t = await DECODE.tiff(b); const one = t.frames && t.frame(0); if (one && one.getContext('2d').getImageData(0, 0, one.width, Math.min(64, one.height)).data.some((v) => v)) return t; } catch (err) { console.warn(err); } }
  if (!inside) throw plain('This format keeps its picture in a way only its own app can read, and the file has no preview saved in it.');
  const url = URL.createObjectURL(inside);
  ctx.onClose(() => URL.revokeObjectURL(url));
  return { url, frames: 1, preview: true };
}

/** Sketch, Figma, Krita, Procreate and the rest are zips with a picture of
 *  the canvas in them, under a name of each one's own. */
async function fromZip(ctx) {
  const zip = await openZip(ctx.src);
  const pics = zip.entries.filter((e) => /\.(png|jpe?g|webp)$/i.test(e.name) && e.size > 0);
  const best = pics.sort((a, b) => score(b) - score(a))[0];
  function score(e) { return (/merged/i.test(e.name) ? 4e12 : /preview/i.test(e.name) ? 3e12 : /thumb/i.test(e.name) ? 2e12 : 0) + e.size; }
  if (!best) throw plain('This file has no preview saved in it, so only its own app can show it.');
  const url = URL.createObjectURL(await zip.blob(best));
  ctx.onClose(() => URL.revokeObjectURL(url));
  return { url, frames: 1, preview: true };
}
async function fromIcns(ctx, b) {
  const d = new DataView(b.buffer, b.byteOffset);
  const urls = [];
  for (let p = 8; p + 8 < b.length;) {
    const len = d.getUint32(p + 4);
    if (len < 8) break;
    const body = b.subarray(p + 8, p + len);
    if (body[0] === 0x89 && body[1] === 0x50) urls.push([new DataView(body.buffer, body.byteOffset).getUint32(16), body]);
    p += len;
  }
  if (!urls.length) throw plain('This icon is saved in an old form with no picture a browser can read.');
  urls.sort((x, y) => y[0] - x[0]);
  const made = urls.map(([, body]) => URL.createObjectURL(new Blob([body], { type: 'image/png' })));
  ctx.onClose(() => made.forEach((u) => URL.revokeObjectURL(u)));
  return { frames: made.length, frameUrl: (i) => made[i], word: 'Size' };
}

export async function image(box, ctx) {
  const { el } = ctx;
  const pic = await pictures(ctx);
  let at = 0;
  let stops = 0;
  let zoom = null; // null is “fit”
  let x = 0;
  let y = 0;
  let node = null;
  const stage = el('div', { class: 'im-stage', 'data-plain': ctx.kind === 'diagram', tabindex: '0', 'aria-label': ctx.name });
  const size = ctx.count();
  const level = ctx.btn('Fit', () => setZoom(zoom === null ? 1 : null), { 'data-tip': 'Fit or actual size', 'data-key': '0' });
  const natural = () => [node.naturalWidth || node.width || 300, node.naturalHeight || node.height || 300];
  const fit = () => { const [w, h] = natural(); return Math.min(1, (stage.clientWidth - 32) / w, (stage.clientHeight - 32) / h) || 1; };
  function place() {
    const z = zoom ?? fit();
    const [w, h] = natural();
    const slack = (a, b) => Math.max(0, (a * z - b) / 2 + 40);
    x = Math.max(-slack(w, stage.clientWidth), Math.min(slack(w, stage.clientWidth), x));
    y = Math.max(-slack(h, stage.clientHeight), Math.min(slack(h, stage.clientHeight), y));
    if (zoom === null) x = y = 0;
    node.style.width = `${w * z}px`;
    node.style.height = `${h * z}px`;
    node.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
    node.toggleAttribute('data-px', z >= 3);
    level.textContent = zoom === null ? 'Fit' : `${Math.round(z * 100)}%`;
  }
  function setZoom(z, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2) {
    const was = zoom ?? fit();
    zoom = z === null ? null : Math.max(0.02, Math.min(40, z));
    if (zoom !== null) {
      // The point under the pointer stays under it.
      const k = zoom / was;
      x = (cx - stage.clientWidth / 2) * (1 - k) + x * k;
      y = (cy - stage.clientHeight / 2) * (1 - k) + y * k;
    }
    place();
  }
  async function show() {
    let next;
    if (pic.url || pic.frameUrl) {
      next = el('img', { src: pic.url ?? pic.frameUrl(at), alt: ctx.name, draggable: 'false' });
      await next.decode().catch(() => {});
    } else {
      next = await pic.frame(at, stops);
      next.setAttribute('role', 'img');
      next.setAttribute('aria-label', ctx.name);
    }
    node?.remove();
    node = next;
    node.classList.add('im-pic');
    stage.append(node);
    const [w, h] = natural();
    size.textContent = ctx.kind === 'svg' || ctx.kind === 'svgz' || ctx.kind === 'diagram' ? '' : `${w.toLocaleString()} × ${h.toLocaleString()}${pic.preview ? ', the preview saved in the file' : ''}`;
    place();
  }
  const tools = [size];
  if (pic.frames > 1) {
    const which = ctx.count();
    const word = pic.word ?? 'Page';
    const step = (d) => { at = (at + d + pic.frames) % pic.frames; which.textContent = `${word} ${at + 1} of ${pic.frames}`; show(); };
    which.textContent = `${word} 1 of ${pic.frames}`;
    tools.push(ctx.icons('<path d="m12 5-5 5 5 5"/>', `Previous ${word.toLowerCase()}`, () => step(-1)), which, ctx.icons('<path d="m8 5 5 5-5 5"/>', `Next ${word.toLowerCase()}`, () => step(1)));
  }
  if (pic.exposure) {
    tools.push(el('label', { class: 'fa-range' }, 'Exposure', el('input', { type: 'range', min: '-6', max: '6', step: '0.5', value: '0', oninput: (e) => { stops = Number(e.target.value); show(); } })));
  }
  const nav = el('span', { class: 'fa-nav' });
  box.append(
    ctx.bar(...tools, ctx.grow(), nav, ctx.icons('<path d="M5 10h10"/>', 'Smaller', () => setZoom((zoom ?? fit()) / 1.25), '-'), level, ctx.icons('<path d="M5 10h10M10 5v10"/>', 'Larger', () => setZoom((zoom ?? fit()) * 1.25), '+')),
    stage,
  );
  if (pic.layers?.length) {
    box.append(el('details', { class: 'im-layers' }, el('summary', { text: plural(pic.layers.length, 'layer') }), el('ul', {}, ...pic.layers.slice(0, 400).map(([d, name, hidden]) => el('li', { style: `--d:${d}`, 'data-off': hidden, text: hidden ? `${name} (hidden)` : name })))));
  }
  await show();

  const seen = new ResizeObserver(() => node && place());
  seen.observe(stage);
  ctx.onClose(() => seen.disconnect());
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey || zoom === null) setZoom((zoom ?? fit()) * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top);
    else { x -= e.deltaX; y -= e.deltaY; place(); }
  }, { passive: false });
  const fingers = new Map();
  let pinch = 0;
  stage.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, e); stage.setPointerCapture(e.pointerId); pinch = 0; });
  stage.addEventListener('pointermove', (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    fingers.set(e.pointerId, e);
    if (fingers.size === 1) { if (zoom !== null) { x += e.clientX - was.clientX; y += e.clientY - was.clientY; place(); } return; }
    const [a, b] = [...fingers.values()];
    const gap = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const r = stage.getBoundingClientRect();
    if (pinch) setZoom((zoom ?? fit()) * (gap / pinch), (a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top);
    pinch = gap;
  });
  for (const type of ['pointerup', 'pointercancel']) stage.addEventListener(type, (e) => { fingers.delete(e.pointerId); pinch = 0; });
  stage.addEventListener('dblclick', (e) => { const r = stage.getBoundingClientRect(); setZoom(zoom === null ? Math.max(1, fit() * 2) : null, e.clientX - r.left, e.clientY - r.top); });

  let go = () => {};
  ctx.on(document, 'keydown', (e) => {
    if (e.target.closest?.('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '+' || e.key === '=') setZoom((zoom ?? fit()) * 1.25);
    else if (e.key === '-') setZoom((zoom ?? fit()) / 1.25);
    else if (e.key === '0') setZoom(zoom === null ? 1 : null);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'ArrowRight') go(1);
  });
  ctx.beside(['image', 'svg', 'svgz']).then((list) => {
    const i = list.indexOf(ctx.path);
    if (i < 0 || list.length < 2 || ctx.closed) return;
    go = (d) => { const to = list[(i + d + list.length) % list.length]; location.replace(`/view/${to.split('/').map(encodeURIComponent).join('/')}`); };
    nav.append(ctx.icons('<path d="m12 5-5 5 5 5"/>', 'Previous picture in the folder', () => go(-1), '←'), ctx.count(`${i + 1} of ${list.length}`), ctx.icons('<path d="m8 5 5 5-5 5"/>', 'Next picture in the folder', () => go(1), '→'));
  });
}

export async function svg(box, ctx) {
  // An icon sheet holds shapes for other pages to use and draws none itself.
  const root = parseXml(await ctx.words()).documentElement;
  if (root?.querySelector('symbol') && ![...root.children].some((n) => !/^(symbol|defs|style|title|desc|metadata|script)$/i.test(n.localName))) {
    box.append(ctx.note(`A sheet of ${plural(root.querySelectorAll('symbol').length, 'shape')} for other pages to use. It draws nothing on its own; its source lists them.`));
    return;
  }
  // Drawn as a picture, never as a page: an <img> runs no script in it.
  await image(box, { ...ctx, blob: true, src: { ...ctx.src, blob: async () => new Blob([await ctx.words()], { type: 'image/svg+xml' }), range: async () => new TextEncoder().encode('<svg') }, name: 'x.svg' });
}
export async function svgz(box, ctx) {
  const text = new TextDecoder().decode(await gunzip(await ctx.src.bytes()));
  await svg(box, { ...ctx, words: async () => text });
}

// ------------------------------------------------------------- film, sound

const clock = (s) => (Number.isFinite(s) ? `${s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}` : Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}` : '');

/** Plays it if the browser can; else asks the drive for a copy it can. */
async function playable(ctx, media, holder) {
  const plays = (url) => new Promise((done) => {
    const settle = (ok) => () => { media.onloadedmetadata = media.onerror = null; done(ok); };
    media.onloadedmetadata = () => settle(media.tagName !== 'VIDEO' || media.videoWidth > 0 || ctx.kind === 'audio')();
    media.onerror = settle(false);
    media.src = url;
  });
  if (await plays(await ctx.src.url())) return true;
  const what = ctx.kind === 'video' ? 'film' : 'sound';
  const name = (ctx.ext || what).toUpperCase();
  if (!ctx.converts) {
    holder.replaceChildren(ctx.empty(`Browsers can’t play this ${name} file`, `Download it and open it in a player such as VLC. ${ctx.path ? 'With ffmpeg installed on the computer this drive runs on, it would play here.' : ''}`));
    return false;
  }
  const meter = ctx.el('progress', { max: '1' });
  const words = ctx.el('p', { text: `Browsers can’t play ${name}, so the drive is making a copy that plays. Your file stays as it is.` });
  holder.replaceChildren(ctx.el('div', { class: 'fv-empty' }, ctx.el('strong', { text: 'Getting it ready to play' }), words, meter));
  const at = `/drive/convert?path=${encodeURIComponent(ctx.path)}`;
  while (!ctx.closed) {
    const job = await fetch(at, { method: 'POST' }).then((r) => r.json()).catch(() => null);
    if (job?.state === 'ready') break;
    if (!job || job.state === 'failed' || job.state === 'none') {
      holder.replaceChildren(ctx.empty(`This ${what} could not be made playable`, job?.error ?? 'Download it and open it in a player such as VLC.'));
      return false;
    }
    if (job.done) meter.value = job.done;
    await new Promise((r) => setTimeout(r, 700));
  }
  holder.replaceChildren(media);
  return plays(at);
}

export async function video(box, ctx) {
  const media = ctx.el('video', { controls: true, playsinline: true, preload: 'metadata' });
  const holder = ctx.el('div', { class: 'vd-stage' }, media);
  const facts = ctx.count();
  const speed = ctx.choose([['0.5', '0.5×'], ['1', '1×'], ['1.25', '1.25×'], ['1.5', '1.5×'], ['2', '2×'], ['3', '3×']], '1', (v) => { media.playbackRate = Number(v); }, 'Speed');
  const frame = ctx.btn('Save this frame', async () => {
    const c = document.createElement('canvas');
    c.width = media.videoWidth; c.height = media.videoHeight;
    c.getContext('2d').drawImage(media, 0, 0);
    ctx.download(await new Promise((r) => c.toBlob(r, 'image/png')), `${ctx.name.replace(/\.[^.]+$/, '')} ${clock(media.currentTime).replaceAll(':', '.')}.png`);
  });
  const bar = ctx.bar(facts, ctx.grow(), frame, speed);
  box.append(bar, holder);
  ctx.onClose(() => { media.pause(); media.removeAttribute('src'); media.load(); });
  // Waiting for a copy may take minutes, and the page is already the page.
  playable(ctx, media, holder).then((ok) => {
    if (ok) facts.textContent = [`${media.videoWidth} × ${media.videoHeight}`, clock(media.duration)].filter(Boolean).join(', ');
    else for (const n of [frame, speed]) n.hidden = true;
  });
  // Captions beside the film under the same name, as a player would find them.
  const stem = ctx.path?.replace(/\.[^.]+$/, '');
  if (stem) ctx.beside(['cues']).then(async (list) => {
    const { toVtt } = await import('./personal.js');
    for (const path of list.filter((p) => p.startsWith(stem))) {
      const text = await fetch(`/drive/file?path=${encodeURIComponent(path)}&raw=1`).then((r) => r.text());
      const url = URL.createObjectURL(new Blob([toVtt(text)], { type: 'text/vtt' }));
      ctx.onClose(() => URL.revokeObjectURL(url));
      media.append(ctx.el('track', { kind: 'captions', src: url, label: path.slice(stem.length + 1) }));
    }
  }).catch(() => {});
}

/** Sound with no compression at all (AIFF, AU) needs only a WAV header. */
function wavOf(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.length);
  let fmt = null;
  if (latin1(b.subarray(0, 4)) === 'FORM') {
    let [ch, bits, rate, data, little] = [0, 0, 0, null, false];
    for (let p = 12; p + 8 <= b.length;) {
      const id = latin1(b.subarray(p, p + 4));
      const len = d.getUint32(p + 4);
      if (id === 'COMM') {
        ch = d.getUint16(p + 8); bits = d.getUint16(p + 14);
        rate = (d.getUint32(p + 18) * 2 ** ((d.getUint16(p + 16) & 0x7fff) - 16383 - 31));
        const codec = len > 18 ? latin1(b.subarray(p + 26, p + 30)) : 'NONE';
        little = codec === 'sowt';
        if (!['NONE', 'sowt', 'twos'].includes(codec)) return null;
      }
      if (id === 'SSND') data = b.subarray(p + 16, p + 8 + len);
      p += 8 + len + (len & 1);
    }
    if (data && ch) fmt = { ch, bits, rate, data, little };
  } else if (latin1(b.subarray(0, 4)) === '.snd') {
    const bits = { 2: 8, 3: 16, 4: 24, 5: 32 }[d.getUint32(12)];
    if (bits) fmt = { ch: d.getUint32(20), bits, rate: d.getUint32(16), data: b.subarray(d.getUint32(4)), little: false };
  }
  if (!fmt) return null;
  const step = Math.ceil(fmt.bits / 8);
  const n = Math.floor(fmt.data.length / step) * step;
  const out = new Uint8Array(44 + n);
  const o = new DataView(out.buffer);
  const put = (at, s) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  put(0, 'RIFF'); o.setUint32(4, 36 + n, true); put(8, 'WAVEfmt '); o.setUint32(16, 16, true); o.setUint16(20, 1, true); o.setUint16(22, fmt.ch, true);
  o.setUint32(24, fmt.rate, true); o.setUint32(28, fmt.rate * fmt.ch * step, true); o.setUint16(32, fmt.ch * step, true); o.setUint16(34, step * 8, true); put(36, 'data'); o.setUint32(40, n, true);
  if (step === 1) for (let i = 0; i < n; i++) out[44 + i] = fmt.data[i] ^ 0x80; // WAV's bytes are unsigned
  else if (fmt.little) out.set(fmt.data.subarray(0, n), 44);
  else for (let i = 0; i < n; i += step) for (let k = 0; k < step; k++) out[44 + i + k] = fmt.data[i + step - 1 - k];
  return new Blob([out], { type: 'audio/wav' });
}

export async function audio(box, ctx) {
  const media = ctx.el('audio', { controls: true, preload: 'metadata' });
  const holder = ctx.el('div', { class: 'au-stage' }, media);
  let peaks = null;
  const wave = surface(ctx, (g, w, h) => {
    const n = Math.floor(w / 3);
    const played = media.duration ? media.currentTime / media.duration : 0;
    const [on, off] = [colour(wave, '--accent-ink'), colour(wave, '--line')];
    for (let i = 0; i < n; i++) {
      const v = peaks ? peaks[Math.floor((i / n) * peaks.length)] : 0;
      const tall = Math.max(2, v * (h - 6));
      g.fillStyle = i / n < played ? on : off;
      g.fillRect(i * 3, (h - tall) / 2, 2, tall);
    }
  }, { class: 'au-wave', 'aria-hidden': 'true' });
  wave.addEventListener('pointerdown', (e) => { if (media.duration) { media.currentTime = (e.offsetX / wave.clientWidth) * media.duration; media.play(); } });
  const facts = ctx.count();
  const speed = ctx.choose([['0.75', '0.75×'], ['1', '1×'], ['1.25', '1.25×'], ['1.5', '1.5×'], ['2', '2×']], '1', (v) => { media.playbackRate = Number(v); }, 'Speed');
  box.append(ctx.bar(facts, ctx.grow(), speed), ctx.el('div', { class: 'au' }, ctx.el('strong', { text: ctx.name.replace(/\.[^.]+$/, '') }), wave, holder));
  ctx.onClose(() => { media.pause(); media.removeAttribute('src'); media.load(); });
  for (const type of ['timeupdate', 'seeked', 'play']) media.addEventListener(type, wave.redraw);

  if (['aif', 'aiff', 'aifc', 'au', 'snd'].includes(ctx.ext)) {
    const made = wavOf(await ctx.src.bytes());
    if (made) {
      const url = URL.createObjectURL(made);
      ctx.onClose(() => URL.revokeObjectURL(url));
      ctx.src.url = async () => url;
      ctx.src.sound = made;
    }
  }
  playable(ctx, media, holder).then(async (ok) => {
    if (!ok) { wave.hidden = true; speed.hidden = true; return; }
    facts.textContent = clock(media.duration);
    // Decoding all of an hour's talk only to draw it is not worth the memory.
    if (ctx.size > 60 * 1024 * 1024 || !(media.duration < 1800)) { wave.hidden = true; return; }
    try {
      const data = await fetch(media.src).then((r) => r.arrayBuffer());
      const buf = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(data);
      const ch = buf.getChannelData(0);
      const n = 1200;
      const step = Math.max(1, Math.floor(ch.length / n));
      const out = new Float32Array(n);
      let top = 0.01;
      for (let i = 0; i < n; i++) { let m = 0; for (let k = i * step; k < (i + 1) * step; k += 4) m = Math.max(m, Math.abs(ch[k] ?? 0)); out[i] = m; top = Math.max(top, m); }
      peaks = out.map((v) => v / top);
      facts.textContent = [clock(media.duration), buf.numberOfChannels === 1 ? 'mono' : buf.numberOfChannels === 2 ? 'stereo' : `${buf.numberOfChannels} channels`].join(', ');
      wave.redraw();
    } catch { wave.hidden = true; }
  });
}

// -------------------------------------------------------------------- MIDI

export function readMidi(b) {
  let d = new DataView(b.buffer, b.byteOffset, b.length);
  if (latin1(b.subarray(0, 4)) === 'RIFF') { const at = latin1(b).indexOf('MThd'); b = b.subarray(at); d = new DataView(b.buffer, b.byteOffset, b.length); }
  if (latin1(b.subarray(0, 4)) !== 'MThd') throw new Error('no MIDI header');
  const division = d.getUint16(12);
  const tracks = [];
  const tempos = [[0, 500000]];
  let p = 8 + d.getUint32(4);
  while (p + 8 <= b.length) {
    const len = d.getUint32(p + 4);
    const isTrack = latin1(b.subarray(p, p + 4)) === 'MTrk';
    let q = p + 8;
    const end = Math.min(b.length, q + len);
    p = end;
    if (!isTrack) continue;
    const vlq = () => { let v = 0; let c; do { c = b[q++]; v = v * 128 + (c & 127); } while (c & 128 && q < end); return v; };
    const track = { name: '', program: 0, channel: 0, notes: [] };
    const open = new Map();
    let [tick, status] = [0, 0];
    while (q < end) {
      tick += vlq();
      if (b[q] & 128) status = b[q++];
      if (status === 0xff) {
        const type = b[q++]; const n = vlq();
        if (type === 0x51) tempos.push([tick, (b[q] << 16) | (b[q + 1] << 8) | b[q + 2]]);
        if (type === 3) track.name = new TextDecoder().decode(b.subarray(q, q + n));
        q += n;
      } else if (status === 0xf0 || status === 0xf7) q += vlq();
      else {
        const [kind, ch, a] = [status >> 4, status & 15, b[q++]];
        const v = kind === 12 || kind === 13 ? 0 : b[q++];
        if (kind === 12) track.program = a;
        const key = ch * 128 + a;
        if ((kind === 9 && v === 0) || kind === 8) { const n = open.get(key); if (n) { n.to = tick; open.delete(key); } } else if (kind === 9) {
          open.get(key) && (open.get(key).to = tick);
          const n = { from: tick, to: tick, pitch: a, vel: v / 127, drum: ch === 9, program: track.program };
          track.channel = ch; track.notes.push(n); open.set(key, n);
        }
      }
    }
    if (track.notes.length) tracks.push(track);
  }
  tempos.sort((x, y) => x[0] - y[0]);
  const secs = (tick) => {
    if (division & 0x8000) return tick / ((256 - (division >> 8)) * (division & 255));
    let [t, at, per] = [0, 0, 500000];
    for (const [when, us] of tempos) { if (when > tick) break; t += ((when - at) / division) * (per / 1e6); at = when; per = us; }
    return t + ((tick - at) / division) * (per / 1e6);
  };
  let length = 0;
  for (const t of tracks) for (const n of t.notes) { n.t0 = secs(n.from); n.t1 = Math.max(n.t0 + 0.05, secs(n.to)); length = Math.max(length, n.t1); }
  return { tracks, length };
}

export async function midi(box, ctx) {
  const { el } = ctx;
  const song = readMidi(await ctx.src.bytes());
  if (!song.tracks.length) throw plain('This MIDI file has no notes in it.');
  const notes = song.tracks.flatMap((t, i) => t.notes.map((n) => ({ ...n, track: i }))).sort((a, b) => a.t0 - b.t0);
  let [low, high] = [127, 0];
  for (const n of notes) { low = Math.min(low, n.pitch); high = Math.max(high, n.pitch); }
  low -= 2; high += 2;
  const muted = new Set();
  let audioCtx = null;
  let startAt = 0;
  let pos = 0;
  let next = 0;
  let timer = 0;
  const now = () => (audioCtx && timer ? Math.min(song.length, audioCtx.currentTime - startAt) : pos);
  // A plain voice per note: what a MIDI file says, without a sampled piano.
  function sound(n) {
    const t = Math.max(audioCtx.currentTime, startAt + n.t0);
    const g = audioCtx.createGain();
    const end = startAt + n.t1;
    g.connect(audioCtx.master);
    if (n.drum) {
      const s = audioCtx.createBufferSource();
      s.buffer = audioCtx.noise;
      const f = audioCtx.createBiquadFilter();
      f.type = n.pitch < 42 ? 'lowpass' : 'highpass';
      f.frequency.value = n.pitch < 37 ? 160 : n.pitch < 42 ? 1800 : 6000;
      g.gain.setValueAtTime(n.vel * 0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      s.connect(f).connect(g); s.start(t); s.stop(t + 0.15);
      return;
    }
    const o = audioCtx.createOscillator();
    o.type = n.program < 24 ? 'triangle' : n.program < 40 ? 'sawtooth' : n.program < 80 ? 'triangle' : 'square';
    o.frequency.value = 440 * 2 ** ((n.pitch - 69) / 12);
    const loud = n.vel * (o.type === 'triangle' ? 0.22 : 0.07);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + 0.008); g.gain.exponentialRampToValueAtTime(Math.max(0.0005, loud * 0.4), Math.max(t + 0.02, end)); g.gain.exponentialRampToValueAtTime(0.0004, Math.max(t + 0.03, end) + 0.12);
    o.connect(g); o.start(t); o.stop(Math.max(t, end) + 0.15);
  }
  function tick() {
    const t = now();
    while (next < notes.length && notes[next].t0 < t + 0.25) { const n = notes[next++]; if (n.t1 > t && !muted.has(n.track)) sound(n); }
    roll.redraw();
    if (t >= song.length) stop(0);
  }
  function stop(at = now()) { pos = at; clearInterval(timer); timer = 0; audioCtx?.close(); audioCtx = null; play.textContent = 'Play'; roll.redraw(); }
  function start() {
    audioCtx = new AudioContext();
    audioCtx.master = audioCtx.createDynamicsCompressor();
    audioCtx.master.connect(audioCtx.destination);
    audioCtx.noise = audioCtx.createBuffer(1, 8000, 44100);
    const ch = audioCtx.noise.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    startAt = audioCtx.currentTime + 0.05 - pos;
    next = notes.findIndex((n) => n.t1 > pos);
    if (next < 0) next = 0;
    timer = setInterval(tick, 40);
    play.textContent = 'Pause';
  }
  const play = el('button', { type: 'button', class: 'btn-fill', onclick: () => (timer ? stop() : start()) }, 'Play');
  ctx.onClose(() => stop());
  const hue = (i) => `hsl(${(210 + i * 47) % 360} 42% ${matchMedia('(prefers-color-scheme: dark)').matches ? 66 : 46}%)`;
  const PER = 90; // pixels a second
  const roll = surface(ctx, (g, w, h) => {
    const t = now();
    const at = Math.max(0, t - w / PER / 3);
    const row = h / (high - low);
    g.fillStyle = colour(roll, '--paper-2');
    for (let p = low; p < high; p++) if ([1, 3, 6, 8, 10].includes(p % 12)) g.fillRect(0, h - (p - low + 1) * row, w, row);
    for (const n of notes) {
      if (n.t1 < at || n.t0 > at + w / PER || muted.has(n.track)) continue;
      g.globalAlpha = n.t0 <= t && n.t1 >= t ? 1 : 0.35 + n.vel * 0.4;
      g.fillStyle = hue(n.track);
      g.beginPath();
      g.roundRect((n.t0 - at) * PER, h - (n.pitch - low + 1) * row, Math.max(3, (n.t1 - n.t0) * PER - 1), Math.max(3, row - 1), 2);
      g.fill();
    }
    g.globalAlpha = 1;
    g.fillStyle = colour(roll, '--ink');
    g.fillRect((t - at) * PER, 0, 1.5, h);
    where.textContent = `${clock(t)} of ${clock(song.length)}`;
    seek.value = t;
  }, { class: 'mi-roll', role: 'img', 'aria-label': 'The notes, over time' });
  const where = ctx.count();
  const seek = el('input', { type: 'range', min: '0', max: String(song.length), step: '0.01', value: '0', 'aria-label': 'Place in the song', oninput: () => { const on = Boolean(timer); if (on) stop(Number(seek.value)); pos = Number(seek.value); if (on) start(); roll.redraw(); } });
  box.append(
    ctx.bar(play, where, el('label', { class: 'fa-range wide' }, seek)),
    roll,
    el('div', { class: 'mi-tracks' }, ...song.tracks.map((t, i) => el('label', { style: `--c:${hue(i)}` }, el('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) muted.delete(i); else muted.add(i); roll.redraw(); } }), el('i'), `${t.name.trim() || `Track ${i + 1}`}, ${plural(t.notes.length, 'note')}`))),
  );
}
