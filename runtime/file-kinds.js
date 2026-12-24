// What a file is, so it can open as that: from its name first, then from its
// first bytes when the name does not settle it. The host reads this to pick a
// viewer (server/file-view.js) and the viewer reads it to open what is inside
// an archive or a mail, so both give one file one answer.
//
//   kindOf(name)              → a kind, or null when the name says nothing
//   kindFrom(name, head, size)→ a kind, always: `head` is the first few KB
//   langOf(name)              → the language to colour text as, '' for none
//   KINDS[kind]               → { label, text }
//
// `text` is a kind whose file is words a person can edit; everything else is
// bytes, shown and never written over.

const words = (s) => s.trim().split(/\s+/);

export const KINDS = {
  json: { label: 'JSON', text: true, exts: 'json' },
  md: { label: 'Markdown', text: true, exts: 'md markdown mdown mkd mdx qmd rmd' },
  html: { label: 'Web page', text: true, exts: 'html htm xhtml' },

  image: { label: 'Picture', exts: 'png apng jpg jpeg jpe jfif pjpeg gif webp avif bmp dib ico cur heic heif hif tif tiff psd psb jxl tga icns ppm pgm pbm pnm pam qoi ff exr hdr dds dng cr2 cr3 crw nef nrw arw srf sr2 raf orf rw2 pef srw x3f erf kdc dcr mrw raw 3fr iiq rwl sketch fig xd kra ora procreate afdesign afphoto afpub indd idml xcf jp2 j2k jpf jpx' },
  svg: { label: 'Drawing', text: true, exts: 'svg' },
  svgz: { label: 'Drawing', exts: 'svgz' },
  video: { label: 'Video', exts: 'mp4 m4v webm mov qt ogv mkv avi wmv asf flv f4v mpg mpeg mpe m2v m2ts mts vob 3gp 3g2 divx rm rmvb mxf' },
  audio: { label: 'Sound', exts: 'mp3 wav wave m4a m4b m4r aac flac ogg oga opus aif aiff aifc au snd wma amr caf weba mka ac3 dts ape wv mp2' },
  midi: { label: 'MIDI', exts: 'mid midi kar rmi' },
  pdf: { label: 'PDF', exts: 'pdf ai' },
  docx: { label: 'Document', exts: 'docx docm dotx dotm' },
  doc: { label: 'Document', exts: 'doc wps' },
  odt: { label: 'Document', exts: 'odt ott fodt' },
  rtf: { label: 'Document', exts: 'rtf rtfd' },
  sheet: { label: 'Spreadsheet', exts: 'xlsx xlsm xlsb xltx xltm xls xlt xlw ods ots fods numbers et dbf wk1 wk3 wks wq1 wb1 wb2 wb3 qpw dif slk sylk uos' },
  csv: { label: 'Table', text: true, exts: 'csv tsv tab psv' },
  slides: { label: 'Slides', exts: 'pptx pptm ppsx ppsm potx potm' },
  odp: { label: 'Slides', exts: 'odp otp fodp' },
  ppt: { label: 'Slides', exts: 'ppt pps pot' },
  iwork: { label: 'iWork', exts: 'pages key' },
  book: { label: 'Book', exts: 'epub mobi azw azw3 prc fb2 fbz' },
  comic: { label: 'Comic', exts: 'cbz cbr cb7 cbt' },

  notebook: { label: 'Notebook', text: true, exts: 'ipynb' },
  rows: { label: 'Records', text: true, exts: 'jsonl ndjson jsonlines' },
  config: { label: 'Data', text: true, exts: 'yaml yml toml json5 jsonc webmanifest har' },
  parquet: { label: 'Table', exts: 'parquet pq' },
  arrow: { label: 'Table', exts: 'arrow feather arrows ipc' },
  sqlite: { label: 'Database', exts: 'sqlite sqlite3 db3 s3db sl3 gpkg mbtiles' },
  numpy: { label: 'Arrays', exts: 'npy npz' },
  hdf5: { label: 'HDF5', exts: 'h5 hdf5 hdf he5 h5ad loom nc4 mat73 keras' },
  netcdf: { label: 'NetCDF', exts: 'nc cdf' },

  archive: { label: 'Archive', exts: 'zip zipx jar war ear apk aab ipa xpi crx whl egg nupkg vsix skill mcpb dxt tar tgz tbz tbz2 txz tzst tlz gz bz2 xz zst lzma lz lz4 z 7z rar iso cab lzh lha arj deb rpm cpio ar xar pkg a mtz sb3 oxt conda gem crate unitypackage' },

  geo: { label: 'Map', text: true, exts: 'geojson topojson kml gpx tcx' },
  geobin: { label: 'Map', exts: 'kmz shp' },
  model: { label: '3D model', exts: 'stl obj ply gltf glb fbx dae 3mf amf 3ds wrl vrml usdz usd usda usdc gcode vox pcd vtk vtp lwo off step stp iges igs brep bvh' },
  molecule: { label: 'Molecule', text: true, exts: 'pdb ent cif mmcif sdf mol mol2 xyz pqr cube' },
  dicom: { label: 'Scan', exts: 'dcm dicom' },
  nifti: { label: 'Scan', exts: 'nii' },

  font: { label: 'Font', exts: 'ttf otf ttc otc woff woff2' },
  mail: { label: 'Mail', exts: 'eml emlx msg mht mhtml' },
  mbox: { label: 'Mailbox', exts: 'mbox' },
  calendar: { label: 'Calendar', text: true, exts: 'ics ical ifb icalendar' },
  contacts: { label: 'Contacts', text: true, exts: 'vcf vcard' },
  cues: { label: 'Captions', text: true, exts: 'srt vtt sbv ass ssa lrc' },
  diagram: { label: 'Diagram', text: true, exts: 'mmd mermaid dot gv' },
  link: { label: 'Link', text: true, exts: 'url webloc desktop gdoc gsheet gslides gdraw gform' },

  text: { label: 'Text', text: true, exts: '' },
  bytes: { label: 'File', exts: 'exe dll so dylib o obj_ class pyc pyo wasm bin dat dmg img msi lnk swf pdb_ node pack idx sys elf fcs abf' },
};

const BY_EXT = new Map();
for (const [kind, k] of Object.entries(KINDS)) for (const ext of words(k.exts)) if (ext) BY_EXT.set(ext, kind);

// Language by extension or whole name, for colouring. A name that is here and
// not above opens as text.
const LANGS = {
  javascript: 'js mjs cjs jsx es6', typescript: 'ts tsx mts cts', python: 'py pyw pyi pyx pxd pxi gyp', bash: 'sh bash zsh fish ksh bashrc zshrc profile bash_profile envrc command',
  c: 'c h', cpp: 'cc cpp cxx c++ hh hpp hxx ino cu', csharp: 'cs csx', java: 'java', kotlin: 'kt kts', swift: 'swift', go: 'go', rust: 'rs', ruby: 'rb rake gemspec podspec gemfile rakefile podfile brewfile',
  php: 'php phtml', perl: 'pl pm t_', lua: 'lua', r: 'r rprofile', julia: 'jl', matlab: 'm', scala: 'scala sbt sc', groovy: 'groovy gradle', dart: 'dart', elixir: 'ex exs', erlang: 'erl hrl', haskell: 'hs lhs',
  clojure: 'clj cljs cljc edn', lisp: 'lisp lsp el cl', scheme: 'scm ss rkt', ocaml: 'ml mli', fsharp: 'fs fsx fsi', fortran: 'f f77 f90 f95 f03 f08 for', objectivec: 'mm', nim: 'nim nims', zig: 'zig', d: 'd_', vbnet: 'vb', vbscript: 'vbs', delphi: 'pas pp dpr', ada: 'adb ads',
  css: 'css', scss: 'scss sass', less: 'less', xml: 'xml xsd xsl xslt rss atom plist storyboard xib resx csproj vcxproj props targets svelte vue astro musicxml drawio wsdl opml xaml jhm tmx xlf xliff entitlements', sql: 'sql psql ddl', graphql: 'graphql gql',
  json: 'json5 jsonc webmanifest map ipynb geojson topojson excalidraw canvas code-workspace har jsonld avsc', yaml: 'yaml yml', ini: 'ini cfg conf toml cnf prefs editorconfig gitconfig npmrc properties inf reg service lock desktop url',
  dockerfile: 'dockerfile containerfile', makefile: 'mk mak makefile gnumakefile', cmake: 'cmake', powershell: 'ps1 psm1 psd1', dos: 'bat cmd', diff: 'diff patch', latex: 'tex sty cls ltx bib bst dtx', markdown: 'rst adoc asciidoc org textile wiki', protobuf: 'proto', nginx: 'nginx', vim: 'vim vimrc',
  verilog: 'v sv svh', vhdl: 'vhd vhdl', x86asm: 'asm s nasm', llvm: 'll', glsl: 'glsl vert frag geom comp hlsl wgsl metal shader', handlebars: 'hbs handlebars mustache', twig: 'twig jinja jinja2 j2 njk liquid', haml: 'haml', coffeescript: 'coffee', wasm: 'wat wast', prolog: 'prolog', stata: 'do ado', sas: 'sas', excel: 'xlf_', nix: 'nix', bnf: 'bnf ebnf',
  '': 'txt text log out err nfo me readme license licence copying authors changelog notice todo gitignore gitattributes gitmodules dockerignore npmignore eslintignore prettierignore env asc pem crt cer csr pub ovpn srx rst_ fasta fa fna faa ffn fastq fq gb gbk gff gff3 gtf bed sam newick nwk nex phy aln sto vmt cue m3u m3u8 pls po pot_ strings tf tfvars hcl ics_ ris enw nbib csl abc ly gpl hex eps ps mtl nfo diz sub plan typed old bak orig tmp conllu ann vsd_ puml plantuml pu tsbuildinfo f2py pyf jsp asp aspx cshtml rest http curl feature robot cfm awk sed tcl rtx_ mo_ srt_ ttl nt nq n3 rq sparql smt2 lean thy agda idr coq dts dtsi kdl ron cson hjson pcss postcss styl pug jade',
};
const LANG_BY = new Map();
for (const [lang, list] of Object.entries(LANGS)) for (const ext of words(list)) LANG_BY.set(ext, lang);

export const extOf = (name) => {
  const leaf = String(name ?? '').split('/').pop().toLowerCase();
  const dot = leaf.lastIndexOf('.');
  return dot < 0 ? '' : leaf.slice(dot + 1);
};
/** `Makefile` and `.gitignore` have no extension and are known by name. */
const keyOf = (name) => extOf(name) || String(name ?? '').split('/').pop().toLowerCase();

export const langOf = (name) => LANG_BY.get(keyOf(name)) ?? '';

/** Extensions two formats share, where only the bytes can say which. */
const SHARED = new Set(['ts', 'key', 'vcf', 'obj', 'pdb', 'mat', 'db', 'dat', 'bin', 'mts', 'mod', 'm', 'doc', 'xls', 'ppt', 'cif', 'map', 'sub', 'raw', 'img', 'pages', 'nc', 'cdf', 'pkg', 'a', 'z', 'pot', 'numbers', 'cube', 'model', 'cache', 'data', 'dot', 'fig', 'cdr', 'ent', 'mol', 'ipc', 'ai', 'gz', 'zip', 'xml', 'url', 'dot', 'webarchive', 'lwo', 'wps', 'azw', 'prc', 'emlx', 'mbox', 'hdf', 'idx', 'off', 'ff', 'fa', 'step']);

export function kindOf(name) {
  const key = keyOf(name);
  if (/\.nii\.gz$/i.test(name)) return 'nifti';
  if (/\.(tar\.\w+)$/i.test(name)) return 'archive';
  if (/\.excalidraw\.(svg|png)$/i.test(name)) return key === 'svg' ? 'svg' : 'image';
  return BY_EXT.get(key) ?? (LANG_BY.has(key) ? 'text' : null);
}

const latin = (b, from, to) => {
  let s = '';
  for (let i = from; i < Math.min(to, b.length); i++) s += String.fromCharCode(b[i]);
  return s;
};
const starts = (b, sig, at = 0) => sig.every((v, i) => b[at + i] === v);

/** What the first bytes say, whatever the name: null when they say nothing. */
export function sniff(b) {
  if (!b || !b.length) return null;
  const s4 = latin(b, 0, 4);
  const s8 = latin(b, 0, 8);
  if (/^FCS\d\.\d/.test(s8)) return 'bytes';
  if (starts(b, [0x89, 0x50, 0x4e, 0x47]) || starts(b, [0xff, 0xd8, 0xff]) || s4 === 'GIF8' || s4 === 'qoif' || s4 === '8BPS' || s8 === 'farbfeld') return 'image';
  if (s4 === 'icns' || s4 === 'DDS ' || starts(b, [0x76, 0x2f, 0x31, 0x01]) || starts(b, [0xff, 0x0a]) || latin(b, 4, 8) === 'JXL ' || s8.startsWith('gimp xcf') || latin(b, 0, 10) === '#?RADIANCE') return 'image';
  if (starts(b, [0x49, 0x49, 0x2a, 0]) || starts(b, [0x4d, 0x4d, 0, 0x2a]) || starts(b, [0x49, 0x49, 0x55, 0]) || s8.startsWith('FUJIFILM')) return 'image';
  if (s4 === 'RIFF') {
    const of = latin(b, 8, 12);
    if (of === 'WEBP') return 'image';
    if (of === 'WAVE') return 'audio';
    if (of === 'AVI ') return 'video';
    if (of === 'RMID') return 'midi';
  }
  if (latin(b, 4, 8) === 'ftyp') {
    const brand = latin(b, 8, 12);
    if (/^(avif|avis|heic|heix|hevc|heim|heis|mif1|msf1|crx )$/.test(brand)) return 'image';
    if (/^M4[ABP] $/.test(brand)) return 'audio';
    return 'video';
  }
  if (starts(b, [0x1a, 0x45, 0xdf, 0xa3]) || s4 === 'FLV\u0001' || starts(b, [0x30, 0x26, 0xb2, 0x75]) || starts(b, [0, 0, 1, 0xba]) || starts(b, [0, 0, 1, 0xb3])) return 'video';
  if (b[0] === 0x47 && b.length > 376 && b[188] === 0x47 && b[376] === 0x47) return 'video';
  if (s4 === 'ID3\u0003' || s4 === 'ID3\u0004' || s4 === 'ID3\u0002' || s4 === 'fLaC' || s4 === 'OggS' || s4 === '.snd' || s4 === 'caff' || latin(b, 0, 5) === '#!AMR') return 'audio';
  if (s4 === 'FORM' && /^AIF[FC]$/.test(latin(b, 8, 12))) return 'audio';
  if (s4 === 'MThd') return 'midi';
  if (latin(b, 0, 1024).includes('%PDF-')) return 'pdf';
  if (s4 === 'PK\u0003\u0004' || s4 === 'PK\u0005\u0006') return 'archive';
  if (s4 === 'Rar!' || starts(b, [0x37, 0x7a, 0xbc, 0xaf]) || starts(b, [0x1f, 0x8b]) || s4.startsWith('BZh') || starts(b, [0xfd, 0x37, 0x7a, 0x58]) || starts(b, [0x28, 0xb5, 0x2f, 0xfd]) || s4 === 'MSCF' || s4 === 'xar!' || s8 === '!<arch>\n' || latin(b, 257, 262) === 'ustar') return 'archive';
  if (starts(b, [0xd0, 0xcf, 0x11, 0xe0])) return 'ole';
  if (latin(b, 0, 15) === 'SQLite format 3') return 'sqlite';
  if (starts(b, [0x89, 0x48, 0x44, 0x46])) return 'hdf5';
  if (s4 === 'PAR1') return 'parquet';
  if (latin(b, 0, 6) === 'ARROW1') return 'arrow';
  if (starts(b, [0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59])) return 'numpy';
  if (s4 === 'CDF\u0001' || s4 === 'CDF\u0002') return 'netcdf';
  if (latin(b, 128, 132) === 'DICM') return 'dicom';
  if (s4 === 'glTF' || latin(b, 0, 18) === 'Kaydara FBX Binary') return 'model';
  if (s4 === 'wOFF' || s4 === 'wOF2' || s4 === 'OTTO' || s4 === 'ttcf' || s4 === 'true' || starts(b, [0, 1, 0, 0, 0])) return 'font';
  if (latin(b, 60, 68) === 'BOOKMOBI') return 'book';
  if (latin(b, 0, 5) === '{\\rtf') return 'rtf';
  return null;
}

/** Whether the bytes read as words: UTF-8 or UTF-16 with a mark, no zeros and
 *  hardly any control characters. A character cut by the end is forgiven. */
export function looksText(b) {
  if (!b || !b.length) return true;
  if (starts(b, [0xff, 0xfe]) || starts(b, [0xfe, 0xff]) || starts(b, [0xef, 0xbb, 0xbf])) return true;
  let odd = 0;
  for (const c of b) {
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32 && c !== 27)) odd += 1;
  }
  return odd / b.length < 0.02;
}

/** The start of a file with words in it, when the name was no help. */
function wordsKind(b) {
  const s = new TextDecoder().decode(b.subarray(0, 2048)).replace(/^\ufeff/, '').trimStart();
  if (/^<svg[\s>]|^<\?xml[^>]*>\s*(<!--[\s\S]*?-->\s*)?(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(s)) return 'svg';
  if (/^<!doctype html|^<html[\s>]/i.test(s)) return 'html';
  if (/^BEGIN:VCALENDAR/i.test(s)) return 'calendar';
  if (/^BEGIN:VCARD/i.test(s)) return 'contacts';
  if (/^From \S+ .*\d{4}\r?\n/.test(s)) return 'mbox';
  if (/^WEBVTT/.test(s)) return 'cues';
  return 'text';
}

/** An Office file of before 2007 says which one it is by the streams in it,
 *  named in UTF-16 in its directory, which may be anywhere in the file. */
const OLE = { doc: 'doc', dot: 'doc', wps: 'doc', xls: 'sheet', xlt: 'sheet', xlw: 'sheet', ppt: 'ppt', pps: 'ppt', pot: 'ppt', msg: 'mail', et: 'sheet' };

export function kindFrom(name, head, size = head?.length ?? 0) {
  const ext = extOf(name);
  const named = kindOf(name);
  if (!head || !size) return named ?? 'text';
  if (named && !SHARED.has(ext) && named !== 'bytes') {
    // A name that promises words over bytes that are not any: a binary plist,
    // an encrypted .env. Shown as what it is, never offered for editing.
    // A .webloc is as often the binary kind of plist, and still one link.
    if (KINDS[named].text && !looksText(head) && ext !== 'webloc') {
      const real = sniff(head);
      return real && real !== 'ole' ? real : 'bytes';
    }
    return named;
  }
  const real = sniff(head);
  if (real === 'ole') return OLE[ext] ?? 'bytes';
  if (real) {
    // A zip is also what a Keynote, a Sketch and a .xlsx saved as .xls are.
    if (real === 'archive' && named && !KINDS[named].text && named !== 'bytes') return named === 'doc' ? 'docx' : named === 'ppt' ? 'slides' : named;
    if (real === 'hdf5' || real === 'pdf') return real;
    return real;
  }
  if (looksText(head)) {
    const said = wordsKind(head);
    if (ext === 'vcf') return said === 'contacts' ? 'contacts' : 'text';
    if (ext === 'doc') return said === 'html' ? 'html' : 'text';
    if (ext === 'xls') return 'sheet';
    if (ext === 'off') return /^\s*(C?N?OFF)\b/.test(latin(head, 0, 40)) ? 'model' : 'text';
    if (ext === 'cube') return /^\s*(TITLE|LUT_|DOMAIN|#)/m.test(latin(head, 0, 400)) ? 'text' : 'molecule';
    if (ext === 'dot') return /\b(di)?graph\b/i.test(latin(head, 0, 4096)) ? 'diagram' : 'text';
    if (ext === 'fa' || ext === 'key' || ext === 'pages' || ext === 'numbers' || ext === 'cache' || ext === 'pkg') return said;
    if (named && KINDS[named].text) return named;
    if (named && ['model', 'mail', 'mbox'].includes(named)) return named;
    return said;
  }
  // Formats that are only ever words, over bytes that are not: a compiler's
  // .obj, a debugger's .pdb.
  if (['mat', 'obj', 'pdb', 'off', 'step', 'mol', 'ent', 'cif'].includes(ext)) return 'bytes';
  return named && named !== 'text' && !KINDS[named].text ? named : 'bytes';
}

export const isText = (kind) => Boolean(KINDS[kind]?.text);
