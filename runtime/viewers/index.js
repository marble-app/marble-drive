// The viewers: one per kind of file (runtime/file-kinds.js), each loaded when
// a file needs it. `open(box, page)` draws a file into `box` and answers with
// a function that lets it go. `page` is what runtime/file-view.js knows: the
// file's name, address and size, and the page's own helpers.
import { context } from './kit.js';

const MODULES = {
  media: ['image', 'svg', 'svgz', 'video', 'audio', 'midi'],
  documents: ['pdf', 'docx', 'doc', 'odt', 'rtf', 'slides', 'odp', 'ppt', 'iwork', 'book', 'comic'],
  tables: ['sheet', 'csv', 'rows', 'config', 'parquet', 'arrow', 'sqlite', 'numpy', 'hdf5', 'netcdf'],
  archive: ['archive'],
  space: ['geo', 'geobin', 'model', 'molecule'],
  scans: ['dicom', 'nifti'],
  personal: ['notebook', 'mail', 'mbox', 'calendar', 'contacts', 'cues', 'diagram', 'link', 'font'],
  bytes: ['bytes'],
};
const MODULE_OF = new Map(Object.entries(MODULES).flatMap(([name, kinds]) => kinds.map((kind) => [kind, name])));

let styled = null;
const style = () => (styled ??= new Promise((done) => {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/runtime/viewers/viewers.css';
  link.onload = link.onerror = done;
  document.head.append(link);
}));

export async function open(box, page) {
  // Nothing in it: no reader could say more.
  if (page.size === 0) page = { ...page, kind: 'bytes' };
  const name = MODULE_OF.get(page.kind) ?? 'bytes';
  const [module] = await Promise.all([import(`./${name}.js`), style()]);
  const ctx = context(page, box, open);
  try {
    await module[page.kind](box, ctx);
  } catch (err) {
    ctx.close();
    throw err;
  }
  return ctx.close;
}
