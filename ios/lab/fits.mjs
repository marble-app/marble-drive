// Whether the app can read what the translator sends. PageTree.swift says what
// every field is; a field of another kind makes the app refuse the page, and a
// browser on a computer would never notice. So the Swift is read here, and the
// tree is held against it.
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE } from './open.mjs';

const types = () => {
  const src = fs.readFileSync(path.join(ENGINE, 'PageTree.swift'), 'utf8').replace(/\/\/.*$/gm, '');
  const out = {};
  for (const m of src.matchAll(/^(?:struct|final class) (\w+): Decodable[^{]*\{([\s\S]*?)^\}/gm)) {
    const renamed = Object.fromEntries([...m[2].matchAll(/case (\w+) = "(\w+)"/g)].map((r) => [r[1], r[2]]));
    out[m[1]] = [...m[2].matchAll(/^ {4}let (\w+): ([^=\n{]+?)\s*$/gm)].map(([, name, type]) => ({ name: renamed[name] ?? name, type: type.replace(/\?$/, ''), need: !type.endsWith('?') }));
  }
  return out;
};

/** What in the tree the app would refuse, as "nodes.3.c.0.ticks: wants [FigureTick], got boolean". */
export const unfit = (tree, known = types()) => {
  const wrong = [];
  const look = (v, type, at) => {
    if (wrong.length > 20) return;
    const no = () => wrong.push(`${at}: wants ${type}, got ${v === null ? 'nothing' : Array.isArray(v) ? 'a list' : typeof v}`);
    const list = type.match(/^\[(\w+)\]$/);
    const map = type.match(/^\[(\w+): (\w+)\]$/);
    if (list) { if (!Array.isArray(v)) return no(); v.forEach((x, i) => look(x, list[1], `${at}.${i}`)); return undefined; }
    if (map) { if (!v || typeof v !== 'object' || Array.isArray(v)) return no(); for (const [k, x] of Object.entries(v)) look(x, map[2], `${at}.${k}`); return undefined; }
    if (type === 'String') return typeof v === 'string' ? undefined : no();
    if (type === 'Bool') return typeof v === 'boolean' ? undefined : no();
    if (type === 'Int') return Number.isInteger(v) ? undefined : no();
    if (type === 'Double') return typeof v === 'number' && Number.isFinite(v) ? undefined : no();
    const fields = known[type];
    if (!fields) return undefined;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return no();
    for (const f of fields) {
      const x = v[f.name];
      if (x === undefined || x === null) { if (f.need) look(null, f.type, `${at}.${f.name}`); continue; }
      look(x, f.type, at ? `${at}.${f.name}` : f.name);
    }
    return undefined;
  };
  look(JSON.parse(JSON.stringify(tree)), 'PageTree', '');
  return wrong;
};
