// Two readers here (CAD solids, and Apple's HEIC photos) are C++ compiled to
// WebAssembly with bindings that write JavaScript as they load, which the
// viewer page never allows. They run in this worker instead. A worker's policy
// is its own response's (server/file-view.js WORKER_POLICY): it may do that,
// and may reach nothing but this drive's own libraries.
const LIB = '/runtime/lib/';

const WORK = {
  async solids({ bytes, how }) {
    importScripts(`${LIB}occt/occt-import-js.js`);
    const occt = await self.occtimportjs({ locateFile: (f) => `${LIB}occt/${f}` });
    const r = occt[how](bytes, null);
    if (!r.success) return { success: false, meshes: [] };
    return { success: true, meshes: r.meshes.map((m) => ({ name: m.name, color: m.color, position: Float32Array.from(m.attributes.position.array), normal: m.attributes.normal ? Float32Array.from(m.attributes.normal.array) : null, index: Uint32Array.from(m.index.array) })) };
  },
  async heic({ bytes }) {
    importScripts(`${LIB}libheif.js`);
    const heif = typeof self.libheif === 'function' ? await self.libheif() : self.libheif;
    const images = new heif.HeifDecoder().decode(bytes);
    const out = [];
    for (const image of images) {
      const [width, height] = [image.get_width(), image.get_height()];
      const data = new Uint8ClampedArray(width * height * 4);
      await new Promise((ok, no) => image.display({ data, width, height }, (r) => (r ? ok() : no(new Error('the picture could not be decoded')))));
      out.push({ width, height, data });
    }
    return out;
  },
};

self.onmessage = async ({ data }) => {
  try { self.postMessage({ ok: await WORK[data.work](data) }); } catch (err) { self.postMessage({ error: String(err?.message ?? err) }); }
};
