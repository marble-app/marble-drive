// A page, for the iPhone app.
//
// The app draws a ```marble-visual block in a web view of its own, with a copy
// of the chat's base sheet built into the app (LiveCard.swift). It knows cards;
// it has never been given the page sheet, the records runtime or the page kit,
// so a `marble-visual page` came out as bare text with "page" for a caption.
// The app is updated rarely and the drive often, so the drive sends the app a
// page that brings what it needs: the same block as a card, with the sheet, the
// runtimes and its screenshots inside it.

import fsp from 'node:fs/promises';

import { PAGE_CSS } from '../../runtime/chat-visual.js';
import { readShot } from './shots.js';

/** The app's own requests: URLSession names CFNetwork and Darwin, which no
 *  browser does, and the Mac app is a Chromium. */
export const isPhoneApp = (req) => /\bCFNetwork\/\S+ Darwin\//.test(String(req?.headers?.['user-agent'] ?? ''));

const OPEN = /^[ \t]*(`{3,}|~{3,})[ \t]*marble-visual[ \t]+page\b.*$/i;
/** The most one screenshot may add to a reply. */
const PICTURE_MAX = 1_500_000;

const inScript = (text) => String(text ?? '')
  .replace(/<\/script/gi, '<\\/script')
  // The app ends a block at any line that starts with three backticks.
  .replace(/^[ \t]*```/gm, '');

export function createPhonePages({ files = {}, shots = null, log = console }) {
  const read = new Map();
  const runtime = (name) => {
    if (!read.has(name)) {
      read.set(name, files[name]
        ? fsp.readFile(files[name](), 'utf8').then(inScript).catch((err) => { log.warn?.(`[phone page] ${name}: ${err.message}`); return ''; })
        : Promise.resolve(''));
    }
    return read.get(name);
  };

  async function withPictures(html) {
    const addresses = [...new Set([...html.matchAll(/\bsrc\s*=\s*["'](shot:[^"']+)["']/gi)].map((m) => m[1]))];
    let out = html;
    for (const address of addresses) {
      const body = shots && readShot(address) ? await shots.read(address) : null;
      const data = body && body.length <= PICTURE_MAX ? `data:image/png;base64,${body.toString('base64')}` : '';
      out = out.replaceAll(address, data);
    }
    return out.replace(/<img\b[^>]*\bsrc\s*=\s*(["'])\1[^>]*>/gi, '');
  }

  async function text(source) {
    const lines = String(source ?? '').split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i += 1) {
      const open = OPEN.exec(lines[i]);
      if (!open) { out.push(lines[i]); continue; }
      const closes = new RegExp(`^[ \\t]*${open[1][0]}{${open[1].length},}[ \\t]*$`);
      const body = [];
      i += 1;
      while (i < lines.length && !closes.test(lines[i])) { body.push(lines[i]); i += 1; }
      const page = await withPictures(body.join('\n'));
      const records = /\bdata-marble-/.test(page) ? await runtime('records') : '';
      const kit = await runtime('kit');
      out.push(
        '```marble-visual',
        `<style>${PAGE_CSS}</style>`,
        page.replace(/^[ \t]*```/gm, ''),
        ...(records ? [`<script>${records}</script>`] : []),
        ...(kit ? [`<script>${kit}</script>`] : []),
        '```',
      );
    }
    return out.join('\n');
  }

  /** One stored event, as the app should hear it. */
  async function event(said) {
    if (said?.type !== 'text' || !/marble-visual[ \t]+page\b/i.test(said.text ?? '')) return said;
    return { ...said, text: await text(said.text) };
  }

  /** One line of the event stream (`id: …\ndata: {…}\n\n`). */
  async function payload(line) {
    if (!/marble-visual[ \t]+page\b/i.test(line)) return line;
    const m = /^([\s\S]*?^data: )(.*)(\n[\s\S]*)$/m.exec(line);
    if (!m) return line;
    try {
      return `${m[1]}${JSON.stringify(await event(JSON.parse(m[2])))}${m[3]}`;
    } catch {
      return line;
    }
  }

  return { text, event, payload };
}
