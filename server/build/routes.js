// Build mode over HTTP, behind the agent routes' own checks (the gate, this
// origin for a change): `/agent/builds…` for an app's marks and builds, and
// `/agent/pieces…` for the gallery.

import { json, readBody, readJson, send } from '../http.js';
import { IMAGE_BYTES_MAX } from './store.js';
import { parsePath } from '../paths.js';

const BUILD = /^\/agent\/builds\/(b\d{1,5}|origin)\/(pause|resume|stop|view)$/;
const PIECE = /^\/agent\/pieces\/([\w-]{1,64})$/;
const DRAWN = /^\/agent\/builds\/(b\d{1,5})\/drawn$/;
const TALK = /^\/agent\/builds\/(b\d{1,5})\/reply$/;

export function createBuildRoutes({ builds, hub, maxBody, streams = null }) {
  const pathOf = (url) => parsePath(String(url.searchParams.get('path') ?? ''), { allowRoot: false });

  /** One app's changes as they happen: its state now, then each change. A
   *  forgotten tab's is closed and kept out like its others, and a tab holds
   *  only so many copies of it (server/streams.js). */
  function stream(req, res, docPath, url) {
    if (streams && !streams.admit(req, url)) {
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      return true;
    }
    streams?.track(req, res, url);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': open\n\n');
    const off = hub.subscribe(builds.channel(docPath), res);
    // Closed from either end: the tab went, or the host closed it.
    req.on('close', off);
    res.on('close', off);
    builds.read(docPath)
      .then((state) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify({ type: 'state', state })}\n\n`); })
      .catch(() => {});
  }

  async function handle(req, res, url) {
    const route = url.pathname;
    const method = req.method;
    const client = url.searchParams.get('client') || null;
    try {
      if (route === '/agent/builds' && method === 'GET') return json(res, 200, await builds.read(pathOf(url)));
      // A picture pasted onto a note: its bytes up, its name back; and the
      // picture by that name.
      if (route === '/agent/builds/image' && method === 'POST') {
        const bytes = await readBody(req, IMAGE_BYTES_MAX);
        const { name } = await builds.putImage(bytes, req.headers['content-type']);
        return json(res, 201, { name });
      }
      if (route === '/agent/builds/image' && method === 'GET') {
        const found = await builds.image(String(url.searchParams.get('name') ?? ''));
        if (!found) return json(res, 404, { error: 'no such picture' });
        res.writeHead(200, { 'Content-Type': found.type, 'Content-Length': found.bytes.length, 'Cache-Control': 'private, max-age=31536000, immutable' });
        res.end(found.bytes);
        return true;
      }
      if (route === '/agent/builds/events' && method === 'GET') return stream(req, res, pathOf(url), url);

      if (route === '/agent/builds/marks') {
        const docPath = pathOf(url);
        if (method === 'PUT') {
          const body = await readJson(req, maxBody);
          return json(res, 200, { mark: await builds.putMark(docPath, body.mark, { client }) });
        }
        if (method === 'DELETE') {
          const body = await readJson(req, maxBody);
          const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
          return json(res, 200, { removed: await builds.removeMarks(docPath, ids, { client }) });
        }
      }

      if (route === '/agent/builds/start' && method === 'POST') {
        const body = await readJson(req, maxBody);
        // Pressed while a build runs, it queues; steer sends into the build.
        const options = {
          marks: Array.isArray(body.marks) ? body.marks : null,
          words: typeof body.words === 'string' ? body.words : '',
          anchor: typeof body.anchor === 'string' ? body.anchor : null,
          client,
        };
        if (body.steer === true) return json(res, 202, await builds.steer(pathOf(url), options));
        return json(res, 202, await builds.startOrJoin(pathOf(url), options));
      }

      const action = BUILD.exec(route);
      if (action && method === 'POST') {
        const [, id, verb] = action;
        const docPath = pathOf(url);
        if (verb === 'view') return json(res, 200, await builds.view(docPath, id));
        if (id === 'origin') return json(res, 400, { error: 'origin can only be viewed' });
        return json(res, 200, await builds[verb](docPath, id));
      }

      if (route === '/agent/builds/comment' && method === 'POST') {
        const body = await readJson(req, maxBody);
        return json(res, 200, await builds.comment(pathOf(url), String(body.id ?? ''), body.text, { client, images: Array.isArray(body.images) ? body.images : [] }));
      }
      const talkTo = TALK.exec(route);
      if (talkTo && method === 'POST') {
        const body = await readJson(req, maxBody);
        return json(res, 200, await builds.talk(pathOf(url), talkTo[1], body.text, { client, images: Array.isArray(body.images) ? body.images : [] }));
      }
      if (route === '/agent/builds/offer' && method === 'POST') {
        const body = await readJson(req, maxBody);
        return json(res, 200, await builds.takeOffer(pathOf(url), String(body.id ?? ''), body.take === true, { client }));
      }
      if (route === '/agent/builds/hold' && method === 'POST') {
        const body = await readJson(req, maxBody);
        return json(res, 200, await builds.hold(pathOf(url), String(body.id ?? ''), body.held === true, { client }));
      }
      if (route === '/agent/builds/history' && method === 'GET') return json(res, 200, await builds.history(pathOf(url)));
      if (route === '/agent/builds/send' && method === 'POST') {
        const body = await readJson(req, maxBody);
        return json(res, 200, await builds.send(pathOf(url), String(body.id ?? ''), { client }));
      }
      if (route === '/agent/builds/archive' && method === 'POST') {
        const body = await readJson(req, maxBody);
        return json(res, 200, await builds.archive(pathOf(url), body.ids, body.archived === true, { client }));
      }
      if (route === '/agent/builds/resolve' && method === 'POST') {
        const body = await readJson(req, maxBody);
        return json(res, 200, await builds.resolve(pathOf(url), String(body.id ?? ''), body.resolved === true, { client }));
      }
      const drawnFor = DRAWN.exec(route);
      if (drawnFor && method === 'GET') return json(res, 200, await builds.drawnOf(pathOf(url), drawnFor[1]));
      if (route === '/agent/builds/folder' && method === 'POST') {
        const body = await readJson(req, maxBody);
        if (body.dismiss === true) return json(res, 200, await builds.dismissFolder(pathOf(url)));
        return json(res, 200, await builds.file(pathOf(url), body.folder));
      }

      if (route === '/agent/pieces' && method === 'GET') return json(res, 200, await builds.pieces(pathOf(url)));
      if (route === '/agent/pieces/suggested' && method === 'GET') return json(res, 200, await builds.suggested(pathOf(url)));
      if (route === '/agent/pieces' && method === 'POST') {
        const body = await readJson(req, maxBody);
        return json(res, 201, await builds.savePiece(body));
      }
      if (route === '/agent/pieces/preview' && method === 'GET') {
        const html = await builds.preview({
          id: url.searchParams.get('id'),
          path: url.searchParams.get('path'),
          at: url.searchParams.get('at'),
        });
        if (html === null) return json(res, 404, { error: 'no such piece' });
        // Drawn in a frame with an empty sandbox: nothing in it runs, and it
        // has no origin to reach the drive from.
        return send(res, 200, html, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:",
        });
      }
      const piece = PIECE.exec(route);
      if (piece && method === 'DELETE') return json(res, 200, { removed: await builds.removePiece(piece[1]) });
    } catch (err) {
      if (err.status) return json(res, err.status, { error: err.message });
      if (err.name === 'PathError') return json(res, 400, { error: err.message });
      throw err;
    }
    return null;
  }

  return { handle };
}
