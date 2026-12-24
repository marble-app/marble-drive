// The libraries the file viewers draw with (runtime/viewers), bundled into
// runtime/vendor/viewers and committed there, so a drive with no way out to
// the internet still opens a spreadsheet and a release needs no build step.
//
//   npm install --ignore-scripts && node build.mjs
//
// A viewer imports one of these only when a file needs it. Everything that is
// text is bundled and minified as an ES module; a wasm file and its loader are
// copied as they are, because the loader looks for the wasm beside itself.
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODULES = process.env.VIEWER_LIBS_MODULES ?? path.join(HERE, 'node_modules');
const OUT = path.resolve(HERE, '../../runtime/vendor/viewers');
const from = (p) => path.join(MODULES, p);

await fs.rm(OUT, { recursive: true, force: true });
await fs.mkdir(OUT, { recursive: true });

const LOADERS = {
  STLLoader: 'STLLoader', OBJLoader: 'OBJLoader', MTLLoader: 'MTLLoader', PLYLoader: 'PLYLoader', GLTFLoader: 'GLTFLoader',
  DRACOLoader: 'DRACOLoader', FBXLoader: 'FBXLoader', ColladaLoader: 'ColladaLoader', ThreeMFLoader: '3MFLoader',
  AMFLoader: 'AMFLoader', TDSLoader: 'TDSLoader', VRMLLoader: 'VRMLLoader', USDLoader: 'USDLoader', GCodeLoader: 'GCodeLoader',
  VOXLoader: 'VOXLoader', PCDLoader: 'PCDLoader', VTKLoader: 'VTKLoader', XYZLoader: 'XYZLoader', LWOLoader: 'LWOLoader',
  EXRLoader: 'EXRLoader', HDRLoader: 'HDRLoader', TGALoader: 'TGALoader', DDSLoader: 'DDSLoader', BVHLoader: 'BVHLoader',
};

/** name → what the bundle exports. */
const ENTRIES = {
  'xlsx.js': `export * from 'xlsx'; import * as cptable from 'xlsx/dist/cpexcel.full.mjs'; import { set_cptable } from 'xlsx'; set_cptable(cptable);`,
  'docx.js': `export { renderAsync } from 'docx-preview';`,
  'highlight.js': `export { default } from 'highlight.js';`,
  'config.js': `export { load as yaml, loadAll as yamlAll } from 'js-yaml'; export { parse as toml } from 'smol-toml';`,
  'three.js':
    `export * from 'three'; export { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';` +
    `export { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';` +
    Object.entries(LOADERS).map(([name, file]) => `export { ${name} } from 'three/examples/jsm/loaders/${file}.js';`).join(''),
  'geo.js': `export { default as L } from 'leaflet'; export { kml, gpx, tcx } from '@tmcw/togeojson'; export { feature } from 'topojson-client'; export { default as shp, parseShp, parseDbf, combine } from 'shpjs';`,
  'parquet.js': `export { parquetMetadataAsync, parquetSchema, parquetReadObjects } from 'hyparquet'; export { compressors } from 'hyparquet-compressors';`,
  // Arrow files are often packed; Arrow itself leaves the unpacking to us.
  'arrow.js': `import { compressionRegistry, CompressionType, tableFromIPC } from 'apache-arrow';
    import { decompress as lz4 } from 'lz4js'; import { decompress as zstd } from 'fzstd';
    compressionRegistry.set(CompressionType.LZ4_FRAME, { decode: (b) => lz4(b) });
    compressionRegistry.set(CompressionType.ZSTD, { decode: (b) => zstd(b) });
    export { tableFromIPC };`,
  'h5wasm.js': `export { default } from 'h5wasm';`,
  'netcdf.js': `export { NetCDFReader } from 'netcdfjs';`,
  // Outlook's reader is written for Node, so it is handed Node's Buffer.
  'mail.js': `import { Buffer } from 'buffer'; globalThis.Buffer ??= Buffer; export { default as PostalMime } from 'postal-mime'; import * as msg from '@kenjiuno/msgreader'; export const MsgReader = msg.default?.default ?? msg.default ?? msg.MsgReader;`,
  'tiff.js': `import * as u from 'utif2'; export default u.default ?? u;`,
  'psd.js': `export { readPsd, initializeCanvas } from 'ag-psd';`,
  'medical.js': `import * as d from 'dicom-parser'; export const dicom = d.default ?? d; import * as n from 'nifti-reader-js'; export const nifti = n.default ?? n;`,
};

for (const [name, contents] of Object.entries(ENTRIES)) {
  await build({
    stdin: { contents, resolveDir: HERE, loader: 'js' },
    nodePaths: [MODULES],
    bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'es2022',
    outfile: path.join(OUT, name),
    legalComments: 'none',
    alias: { buffer: from('buffer/index.js') },
    define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
    loader: { '.png': 'dataurl', '.css': 'empty' },
    external: ['module', 'fs', 'path', 'crypto', 'url'],
    logLevel: 'error',
  });
}

// Books are read by foliate-js, which loads the reader a format needs.
await build({
  entryPoints: { view: from('foliate-js/view.js') },
  bundle: true, minify: true, format: 'esm', splitting: true, platform: 'browser', target: 'es2022',
  outdir: path.join(OUT, 'foliate'), external: ['./pdf.js'], logLevel: 'error',
});

const COPIES = [
  ['pdfjs-dist/build/pdf.min.mjs', 'pdf/pdf.mjs'],
  ['pdfjs-dist/build/pdf.renderer.min.mjs', 'pdf/pdf.renderer.mjs'],
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdf/pdf.worker.mjs'],
  ['pdfjs-dist/web/pdf_viewer.css', 'pdf/pdf_viewer.css'],
  ['pdfjs-dist/web/images', 'pdf/images'],
  ['pdfjs-dist/cmaps', 'pdf/cmaps'],
  ['pdfjs-dist/standard_fonts', 'pdf/standard_fonts'],
  ['pdfjs-dist/wasm', 'pdf/wasm'],
  ['pdfjs-dist/iccs', 'pdf/iccs'],
  ['leaflet/dist/leaflet.css', 'leaflet.css'],
  ['world-atlas/countries-110m.json', 'world.json'],
  ['libarchive.js/dist/libarchive.js', 'libarchive/libarchive.js'],
  ['libarchive.js/dist/worker-bundle.js', 'libarchive/worker-bundle.js'],
  ['libarchive.js/dist/libarchive.wasm', 'libarchive/libarchive.wasm'],
  ['sql.js/dist/sql-wasm-browser.js', 'sql/sql-wasm.js'],
  ['sql.js/dist/sql-wasm-browser.wasm', 'sql/sql-wasm-browser.wasm'],
  ['libheif-js/libheif-wasm/libheif-bundle.js', 'libheif.js'],
  ['@jsquash/jxl/codec/dec/jxl_dec.js', 'jxl/jxl_dec.js'],
  ['@jsquash/jxl/codec/dec/jxl_dec.wasm', 'jxl/jxl_dec.wasm'],
  ['3dmol/build/3Dmol-min.js', '3dmol.js'],
  ['mermaid/dist/mermaid.min.js', 'mermaid.js'],
  ['@viz-js/viz/dist/viz.js', 'viz.js'],
  ['occt-import-js/dist/occt-import-js.js', 'occt/occt-import-js.js'],
  ['occt-import-js/dist/occt-import-js.wasm', 'occt/occt-import-js.wasm'],
  ['three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js', 'draco/draco_wasm_wrapper.js'],
  ['three/examples/jsm/libs/draco/gltf/draco_decoder.wasm', 'draco/draco_decoder.wasm'],
];
for (const [src, dest] of COPIES) {
  const to = path.join(OUT, dest);
  await fs.mkdir(path.dirname(to), { recursive: true });
  // quickjs runs a PDF's own scripts, which this viewer never does.
  await fs.cp(from(src), to, { recursive: true, filter: (at) => !/quickjs/.test(at) });
}
await build({ entryPoints: [from('pdfjs-dist/web/pdf_viewer.mjs')], minify: true, format: 'esm', target: 'es2022', outfile: path.join(OUT, 'pdf/pdf_viewer.mjs'), logLevel: 'error' });

// A source map is not served, so nothing should ask for one.
for (const entry of await fs.readdir(OUT, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !/\.m?js$|\.css$/.test(entry.name)) continue;
  const at = path.join(entry.parentPath, entry.name);
  const text = await fs.readFile(at, 'utf8');
  const clean = text.replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, '\n').replace(/\n?\/\*# sourceMappingURL=\S+ \*\/\s*$/, '\n');
  if (clean !== text) await fs.writeFile(at, clean);
}

// What is here, and on what terms.
const { dependencies } = JSON.parse(await fs.readFile(path.join(HERE, 'package.json'), 'utf8'));
const rows = [];
const notices = [];
for (const name of Object.keys(dependencies)) {
  if (name === 'esbuild') continue;
  const pkg = JSON.parse(await fs.readFile(from(`${name}/package.json`), 'utf8'));
  rows.push(`| [${name}](https://www.npmjs.com/package/${name}) | ${pkg.version} | ${pkg.license} |`);
  for (const file of await fs.readdir(from(name))) {
    if (/^(licen[sc]e|copying|notice)/i.test(file)) notices.push(`==== ${name} ${pkg.version}: ${file}\n\n${(await fs.readFile(from(`${name}/${file}`), 'utf8')).trim()}\n`);
  }
}
await fs.writeFile(path.join(OUT, 'README.md'), `# Libraries the file viewers draw with

Made by \`tools/viewer-libs/build.mjs\`; change versions there, not here. Served
at \`/runtime/lib/<path>\` and loaded only when a file needs one. Licence texts
are in \`LICENSES.txt\`. The two LGPL ones (libheif, occt-import-js) are whole
files of their own, so either can be swapped for another build.

| Package | Version | Licence |
| --- | --- | --- |
${rows.join('\n')}
`);
await fs.writeFile(path.join(OUT, 'LICENSES.txt'), notices.join('\n'));
