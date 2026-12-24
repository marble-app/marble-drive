// Things with a shape in space: 3D models, molecules, maps.
import { LIB, extOf, inWorker, isDark, latin1, lib, openZip, parseXml, plain, plural, script } from './kit.js';
import { grid } from './grid.js';

// --------------------------------------------------------------- 3D models

/** Formats that call up Z; the rest call it Y. */
const Z_UP = new Set(['stl', 'step', 'stp', 'iges', 'igs', 'brep', '3mf', 'amf', 'gcode', 'pcd', 'ply', 'off', '3ds']);

function meshOf(T, geometry, colour) {
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const tinted = Boolean(geometry.getAttribute('color'));
  return new T.Mesh(geometry, new T.MeshStandardMaterial({ color: colour ?? (tinted ? 0xffffff : 0xb9bec4), vertexColors: tinted, roughness: 0.62, metalness: 0.08, side: T.DoubleSide }));
}
function pointsOf(T, geometry) {
  geometry.computeBoundingSphere();
  return new T.Points(geometry, new T.PointsMaterial({ size: (geometry.boundingSphere?.radius || 1) / 220, vertexColors: Boolean(geometry.getAttribute('color')), color: geometry.getAttribute('color') ? 0xffffff : 0x7f93a6 }));
}
function readOff(T, text) {
  const n = text.replace(/#[^\n]*/g, '').replace(/^\s*[A-Z]*OFF/, '').trim().split(/\s+/).map(Number);
  const [v, f] = n;
  const at = 3 + v * 3;
  const index = [];
  for (let i = 0, p = at; i < f; i++) { const k = n[p]; for (let j = 2; j < k; j++) index.push(n[p + 1], n[p + j], n[p + j + 1]); p += k + 1; }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(n.slice(3, at), 3));
  g.setIndex(index);
  return g;
}

async function loadModel(ctx, T) {
  const b = await ctx.src.bytes();
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  const text = () => new TextDecoder().decode(b);
  const manager = new T.LoadingManager();
  const ext = ctx.ext || (latin1(b.subarray(0, 4)) === 'glTF' ? 'glb' : latin1(b.subarray(0, 7)) === 'Kaydara' ? 'fbx' : 'obj');
  // The textures and buffers a model names sit beside it in the drive.
  const missing = new Set();
  manager.setURLModifier((url) => {
    if (/^(blob:|data:|\/runtime\/)/.test(url)) return url;
    if (/^https?:/.test(url) || !ctx.path) { missing.add(url.split('/').pop()); return 'data:,'; }
    const parts = ctx.folder ? ctx.folder.split('/') : [];
    for (const s of decodeURIComponent(url).replaceAll('\\', '/').split('/')) { if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s); }
    return `/drive/file?path=${encodeURIComponent(parts.join('/'))}&raw=1`;
  });
  manager.onError = (url) => { const p = /path=([^&]+)/.exec(url)?.[1]; missing.add(p ? decodeURIComponent(p).split('/').pop() : url.slice(0, 60)); };
  const done = (object, animations = object.animations ?? []) => ({ object, animations, missing, ext });
  switch (ext) {
    case 'stl': return done(meshOf(T, new T.STLLoader().parse(buf)));
    case 'ply': { const g = new T.PLYLoader().parse(buf); return done(g.index || !g.getAttribute('position') ? meshOf(T, g) : pointsOf(T, g)); }
    case 'obj': {
      const src = text();
      const loader = new T.OBJLoader(manager);
      const named = /^mtllib\s+(.+)$/m.exec(src)?.[1]?.trim();
      if (named && ctx.path) {
        const r = await fetch(manager.resolveURL(named));
        if (r.ok) { const m = new T.MTLLoader(manager).parse(await r.text(), ''); m.preload(); loader.setMaterials(m); } else missing.add(named);
      }
      const object = loader.parse(src);
      if (!named) object.traverse((o) => { if (o.isMesh) o.material = meshOf(T, o.geometry).material; });
      return done(object);
    }
    case 'gltf': case 'glb': {
      const draco = new T.DRACOLoader(manager).setDecoderPath(`${LIB}draco/`);
      const loader = new T.GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(T.MeshoptDecoder);
      const g = await loader.parseAsync(ext === 'glb' ? buf : text(), '');
      draco.dispose();
      return done(g.scene, g.animations);
    }
    case 'fbx': { const o = new T.FBXLoader(manager).parse(buf, ''); return done(o, o.animations); }
    case 'dae': { const c = new T.ColladaLoader(manager).parse(text(), ''); return done(c.scene, c.scene.animations); }
    case '3mf': return done(new T.ThreeMFLoader(manager).parse(buf));
    case 'amf': return done(new T.AMFLoader(manager).parse(buf));
    case '3ds': return done(new T.TDSLoader(manager).parse(buf, ''));
    case 'wrl': case 'vrml': return done(new T.VRMLLoader(manager).parse(text(), ''));
    case 'usdz': case 'usd': case 'usda': case 'usdc': return done(await new T.USDLoader(manager).parse(ext === 'usda' ? text() : buf));
    case 'gcode': return done(new T.GCodeLoader().parse(text()));
    case 'vox': { const r = new T.VOXLoader().parse(buf); const one = r.scene ?? r; if (one.isObject3D) return done(one); throw new Error('no blocks in it'); }
    case 'pcd': return done(new T.PCDLoader().parse(buf));
    case 'vtk': case 'vtp': return done(meshOf(T, new T.VTKLoader().parse(buf, '')));
    case 'lwo': { const r = new T.LWOLoader(manager).parse(buf, '', ctx.name); const g = new T.Group(); g.add(...r.meshes); return done(g); }
    case 'bvh': { const r = new T.BVHLoader().parse(text()); const root = r.skeleton.bones[0]; const g = new T.Group(); g.add(root, new T.SkeletonHelper(root)); return done(g, [r.clip]); }
    case 'off': return done(meshOf(T, readOff(T, text())));
    case 'step': case 'stp': case 'iges': case 'igs': case 'brep': {
      const how = { step: 'ReadStepFile', stp: 'ReadStepFile', iges: 'ReadIgesFile', igs: 'ReadIgesFile', brep: 'ReadBrepFile' }[ext];
      const r = await inWorker('solids', { bytes: b, how });
      if (!r.success || !r.meshes.length) throw new Error('no solid shapes in it');
      const g = new T.Group();
      for (const m of r.meshes) {
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.Float32BufferAttribute(m.position, 3));
        if (m.normal) geo.setAttribute('normal', new T.Float32BufferAttribute(m.normal, 3));
        geo.setIndex(new T.BufferAttribute(m.index, 1));
        const mesh = meshOf(T, geo, m.color?.some((c) => c > 0.02) ? new T.Color(...m.color) : null);
        mesh.name = m.name;
        g.add(mesh);
      }
      return done(g);
    }
    default: throw plain(`There is no reader here for .${ext} models.`);
  }
}

export async function model(box, ctx) {
  const { el } = ctx;
  const T = await lib('three.js');
  const { object, animations, missing, ext } = await loadModel(ctx, T);
  if (Z_UP.has(ext)) { const up = new T.Group(); up.rotation.x = -Math.PI / 2; up.add(object); object.userData.up = up; }
  const root = object.userData.up ?? object;
  const scene = new T.Scene();
  scene.add(root, new T.HemisphereLight(0xffffff, 0x8a8f96, 2.1));
  const sun = new T.DirectionalLight(0xffffff, 2.2);
  scene.add(sun, sun.target);
  root.updateMatrixWorld(true);
  const bounds = new T.Box3().setFromObject(root, true);
  if (bounds.isEmpty()) throw plain('This model has no shapes in it.');
  const size = bounds.getSize(new T.Vector3());
  const middle = bounds.getCenter(new T.Vector3());
  const r = size.length() / 2 || 1;
  const camera = new T.PerspectiveCamera(38, 1, r / 200, r * 60);
  const gl = new T.WebGLRenderer({ antialias: true, alpha: true });
  gl.setPixelRatio(Math.min(2, devicePixelRatio));
  const stage = el('div', { class: 'td-stage' }, gl.domElement);
  gl.domElement.setAttribute('role', 'img');
  gl.domElement.setAttribute('aria-label', `${ctx.name}, a 3D model you can turn`);
  const controls = new T.OrbitControls(camera, gl.domElement);
  controls.enableDamping = true;
  controls.listenToKeyEvents(stage);
  stage.tabIndex = 0;
  let mixer = null;
  let playing = false;
  let last = 0;
  let frame = 0;
  // Drawn when something moved, not sixty times a second for a still model.
  const paint = (t) => {
    frame = 0;
    const dt = Math.min(0.1, (t - last) / 1000 || 0);
    last = t;
    if (playing) mixer.update(dt);
    const moved = controls.update();
    sun.position.copy(camera.position).add(new T.Vector3(r * 0.6, r * 1.2, 0));
    sun.target.position.copy(controls.target);
    gl.render(scene, camera);
    if (moved || playing) again();
  };
  const again = () => { frame ||= requestAnimationFrame(paint); };
  controls.addEventListener('change', again);
  manager();
  function manager() { for (const ms of [200, 800, 2500]) setTimeout(() => !ctx.closed && again(), ms); } // textures land after the shapes
  function reset() {
    const far = (r / Math.sin((camera.fov * Math.PI) / 360)) * (camera.aspect < 1 ? 1 / camera.aspect : 1) * 0.95;
    controls.target.copy(middle);
    camera.position.copy(middle).add(new T.Vector3(0.75, 0.5, 1).normalize().multiplyScalar(far));
    controls.update();
    again();
  }
  const fit = () => { const { clientWidth: w, clientHeight: h } = stage; if (!w || !h) return; const first = camera.userData.sized !== true; gl.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); camera.userData.sized = true; if (first) reset(); again(); };
  const seen = new ResizeObserver(fit);
  seen.observe(stage);
  let [tris, dots] = [0, 0];
  root.traverse((o) => { if (o.isMesh) tris += (o.geometry.index?.count ?? o.geometry.getAttribute('position')?.count ?? 0) / 3; if (o.isPoints) dots += o.geometry.getAttribute('position').count; });
  const n = (v) => Number(v.toPrecision(4)).toLocaleString();
  const s = Z_UP.has(ext) ? [size.x, size.z, size.y] : [size.x, size.y, size.z];
  const facts = [tris ? plural(Math.round(tris), 'triangle') : dots ? plural(dots, 'point') : '', `${s.map(n).join(' × ')}${/^(3mf|step|stp|iges|igs|gcode)$/.test(ext) ? ' mm' : ''}`].filter(Boolean).join(', ');
  const wire = ctx.btn('Edges', () => { const on = wire.getAttribute('aria-pressed') !== 'true'; wire.setAttribute('aria-pressed', String(on)); root.traverse((o) => { for (const m of [o.material ?? []].flat()) if ('wireframe' in m) m.wireframe = on; }); again(); }, { 'aria-pressed': 'false' });
  let play = null;
  if (animations.length) {
    mixer = new T.AnimationMixer(object.isGroup && ext === 'bvh' ? object.children[0] : object);
    let action = mixer.clipAction(animations[0]);
    play = ctx.btn('Play', () => { playing = !playing; if (playing) action.play(); play.textContent = playing ? 'Pause' : 'Play'; again(); });
    if (animations.length > 1) play = el('span', { class: 'fa-nav' }, play, ctx.choose(animations.map((a, i) => [i, a.name || `Movement ${i + 1}`]), 0, (i) => { action.stop(); action = mixer.clipAction(animations[i]); action.play(); again(); }, 'Movement'));
  }
  box.append(ctx.bar(ctx.count(facts), ctx.grow(), play, tris ? wire : null, ctx.btn('Reset view', reset)), stage);
  if (missing.size) box.prepend(ctx.note(`Shown without ${[...missing].slice(0, 3).join(', ')}${missing.size > 3 ? ` and ${missing.size - 3} more` : ''}: put ${missing.size === 1 ? 'it' : 'them'} beside the model to see its surfaces.`));
  ctx.onClose(() => { cancelAnimationFrame(frame); seen.disconnect(); controls.dispose(); root.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material ?? []].flat()) m.dispose?.(); }); gl.dispose(); gl.forceContextLoss(); });
}

export async function molecule(box, ctx) {
  const { el } = ctx;
  const M = await script('3dmol.js', '$3Dmol');
  const text = await ctx.words();
  const format = { ent: 'pdb', mmcif: 'cif', mol: 'sdf' }[ctx.ext] ?? ctx.ext;
  const stage = el('div', { class: 'td-stage', role: 'img', 'aria-label': `${ctx.name}, a molecule you can turn` });
  const count = ctx.count();
  let view = null;
  let look = null;
  const looks = {
    ribbon: () => { view.setStyle({}, { cartoon: { color: 'spectrum' } }); view.setStyle({ hetflag: true }, { stick: { radius: 0.18 }, sphere: { scale: 0.25 } }); view.setStyle({ resn: ['HOH', 'WAT'] }, {}); },
    sticks: () => view.setStyle({}, { stick: { radius: 0.14 }, sphere: { scale: 0.26 } }),
    atoms: () => view.setStyle({}, { sphere: {} }),
    lines: () => view.setStyle({}, { line: {} }),
  };
  const set = (name) => { look = name; looks[name](); view.render(); };
  const draw = () => {
    if (ctx.closed) return;
    if (!stage.clientWidth) { requestAnimationFrame(draw); return; }
    view = M.createViewer(stage, { antialias: true });
    // Its colours are linear light: this one is the page's own dark once drawn.
    view.setBackgroundColor(isDark() ? '#030304' : '#ffffff', 0);
    view.addModel(text, format);
    const atoms = view.selectedAtoms({});
    if (!atoms.length) { stage.replaceChildren(ctx.empty('No atoms in this file')); return; }
    const chains = new Set(atoms.filter((a) => !a.hetflag).map((a) => a.chain).filter(Boolean));
    const residues = new Set(atoms.filter((a) => a.atom === 'CA' || a.atom === "C4'").map((a) => `${a.chain}${a.resi}`));
    count.textContent = [plural(atoms.length, 'atom'), residues.size ? plural(residues.size, 'residue') : '', chains.size > 1 ? plural(chains.size, 'chain') : ''].filter(Boolean).join(', ');
    const first = residues.size > 3 ? 'ribbon' : 'sticks';
    choose.paint(first);
    if (residues.size <= 3) choose.querySelector('[data-v="ribbon"]').hidden = true;
    set(first);
    fit();
  };
  // It fits the height; a phone is narrower than it is tall.
  const fit = () => { view.zoomTo(); view.zoom(Math.min(1, stage.clientWidth / stage.clientHeight)); view.render(); };
  const choose = ctx.pick([['ribbon', 'Ribbon'], ['sticks', 'Sticks'], ['atoms', 'Atoms'], ['lines', 'Lines']], 'sticks', (v) => set(v), 'Draw as');
  box.append(ctx.bar(count, ctx.grow(), choose, ctx.btn('Reset view', () => fit())), stage);
  const seen = new ResizeObserver(() => view?.resize());
  seen.observe(stage);
  ctx.on(matchMedia('(prefers-color-scheme: dark)'), 'change', () => { view?.setBackgroundColor(isDark() ? '#030304' : '#ffffff', 0); if (look) set(look); });
  ctx.onClose(() => { seen.disconnect(); view?.clear?.(); });
  requestAnimationFrame(draw);
}

// -------------------------------------------------------------------- maps

async function mapOf(box, ctx, data) {
  const { el } = ctx;
  const { L, feature } = await lib('geo.js');
  if (!document.getElementById('leaflet-css')) await new Promise((done) => { document.head.append(el('link', { id: 'leaflet-css', rel: 'stylesheet', href: `${LIB}leaflet.css`, onload: done, onerror: done })); });
  const layers = [data].flat();
  const features = layers.flatMap((d) => (d.type === 'FeatureCollection' ? d.features : d.type === 'Feature' ? [d] : d.type ? [{ type: 'Feature', properties: {}, geometry: d }] : [])).filter((f) => f?.geometry);
  if (!features.length) throw plain('There are no places in this file.');
  const mapBox = el('div', { class: 'gm-stage' });
  const tableBox = el('div', { hidden: true });
  const streets = ctx.btn('Show streets', () => { const on = streets.getAttribute('aria-pressed') !== 'true'; streets.setAttribute('aria-pressed', String(on)); streets.textContent = on ? 'Hide streets' : 'Show streets'; if (on) tiles.addTo(map); else tiles.remove(); }, { 'aria-pressed': 'false', 'data-tip': 'Loads map pictures from openstreetmap.org, which sees which area you look at' });
  const pick = ctx.pick([['map', 'Map'], ['table', 'Table']], 'map', (v) => { mapBox.hidden = v !== 'map'; tableBox.hidden = v !== 'table'; streets.hidden = v !== 'map'; if (v === 'table' && !tableBox.firstChild) table(); if (v === 'map') map.invalidateSize(); }, 'Show as');
  let length = 0;
  const R = 6371;
  const rad = Math.PI / 180;
  const walk = (line) => { for (let i = 1; i < line.length; i++) { const [a, b] = [line[i - 1], line[i]]; const h = Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2; length += 2 * R * Math.asin(Math.sqrt(h)); } };
  for (const f of features) { if (f.geometry.type === 'LineString') walk(f.geometry.coordinates); if (f.geometry.type === 'MultiLineString') f.geometry.coordinates.forEach(walk); }
  box.append(ctx.bar(ctx.count([plural(features.length, 'place'), length > 0.05 ? `${length < 10 ? length.toFixed(2) : Math.round(length).toLocaleString()} km of line` : ''].filter(Boolean).join(', ')), ctx.grow(), streets, pick), mapBox, tableBox);
  const map = L.map(mapBox, { preferCanvas: features.length > 1500, worldCopyJump: true, attributionControl: false, zoomControl: true, maxZoom: 19 });
  L.control.attribution({ prefix: false }).addTo(map);
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors', referrerPolicy: 'origin', className: 'gm-tiles' });
  fetch(`${LIB}world.json`).then((r) => r.json()).then((w) => { if (!ctx.closed) L.geoJSON(feature(w, w.objects.countries), { interactive: false, className: 'gm-land', renderer: L.svg({ padding: 0.5 }), style: { weight: 0.7 } }).addTo(map).bringToBack(); }).catch(() => {});
  const about = (p) => el('dl', { class: 'fa-facts' }, ...Object.entries(p ?? {}).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object').slice(0, 24).flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: String(v).replace(/<[^>]+>/g, ' ').slice(0, 400) })]));
  const shapes = L.geoJSON(features, {
    className: 'gm-shape',
    style: (f) => { const c = f.properties?.stroke; return { weight: 2.5, color: /^#[0-9a-f]{3,8}$/i.test(c ?? '') ? c : '#4f7ea6', fillOpacity: 0.18 }; },
    pointToLayer: (f, at) => L.circleMarker(at, { radius: 6 }),
    onEachFeature: (f, layer) => { if (Object.keys(f.properties ?? {}).length) layer.bindPopup(() => about(f.properties), { maxWidth: 320 }); },
  }).addTo(map);
  const frame = () => { map.invalidateSize(); const b = shapes.getBounds(); if (b.isValid()) map.fitBounds(b, { padding: [28, 28], maxZoom: 15, animate: false }); else map.setView([0, 0], 1); };
  map.setView([0, 0], 1);
  const seen = new ResizeObserver(() => { if (mapBox.clientWidth) { seen.disconnect(); frame(); } });
  seen.observe(mapBox);
  ctx.onClose(() => { seen.disconnect(); map.remove(); });
  function table() {
    const keys = [...new Set(features.slice(0, 2000).flatMap((f) => Object.keys(f.properties ?? {})))];
    tableBox.append(grid(ctx, { columns: [...keys.map((name) => ({ name })), { name: 'Shape' }], rows: features.map((f) => [...keys.map((k) => f.properties?.[k]), f.geometry.type]), unit: 'place' }));
  }
}

async function fromXml(text, ext) {
  const G = await lib('geo.js');
  const x = parseXml(text);
  if (x.querySelector('parsererror')) throw new Error('its XML is broken');
  return G[ext === 'kmz' ? 'kml' : ext](x);
}
export async function geo(box, ctx) {
  const text = await ctx.words();
  let data;
  if (['kml', 'gpx', 'tcx'].includes(ctx.ext)) data = await fromXml(text, ctx.ext);
  else {
    data = JSON.parse(text);
    if (data.type === 'Topology') { const { feature } = await lib('geo.js'); data = Object.values(data.objects).map((o) => feature(data, o)); }
  }
  await mapOf(box, ctx, data);
}
export async function geobin(box, ctx) {
  if (extOf(ctx.name) === 'kmz') {
    const zip = await openZip(ctx.src);
    const main = zip.has('doc.kml') ? 'doc.kml' : zip.entries.find((e) => /\.kml$/i.test(e.name))?.name;
    if (!main) throw new Error('no KML in it');
    return mapOf(box, ctx, await fromXml(await zip.text(main), 'kmz'));
  }
  const G = await lib('geo.js');
  const b = await ctx.src.bytes();
  // A shapefile is three files: the shapes, their table, where on Earth.
  const beside = async (ext) => { if (!ctx.path) return null; const r = await fetch(`/drive/file?path=${encodeURIComponent(ctx.path.replace(/\.shp$/i, `.${ext}`))}&raw=1`); return r.ok ? r.arrayBuffer() : null; };
  const [dbf, prj] = await Promise.all([beside('dbf'), beside('prj')]);
  const shapes = G.parseShp(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), prj ? new TextDecoder().decode(prj) : undefined);
  const data = dbf ? G.combine([shapes, G.parseDbf(dbf)]) : { type: 'FeatureCollection', features: shapes.map((geometry) => ({ type: 'Feature', properties: {}, geometry })) };
  if (!dbf) box.append(ctx.note('The shapes alone. Put the .dbf beside this file for their names and values.'));
  return mapOf(box, ctx, data);
}
