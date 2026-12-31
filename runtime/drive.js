// The Drive's extension to the carrier surface.
//
// Marble's carrier answers "what does this document need in order to be
// editable": address a node, file an op, hear that the file moved, ask what
// documents exist. That is the right surface for a document and it is not
// enough for a Drive, which has to make folders, clone starters, move things,
// and throw them away.
//
// So this adds `window.marble.drive`. It is deliberately a namespace rather
// than new top-level members: everything under it is a *proposal* for the
// carrier surface, not part of it yet, and a document can tell the difference
// by checking whether it is there. See docs/CARRIER-DRIVE.md.
//
// What matters is the same thing that matters about the rest of the carrier: a
// document never names a route. `drive.mrbl` asks `marble.drive.tree()` what
// exists, and if it ever runs against a host with no Drive underneath it, the
// answer is "nothing" rather than a broken fetch.

(() => {
  // The Drive page, opened with no folder named, opens on the person's work
  // once that has a folder of its own (server/drive-settings.js `workspace`).
  // Here because the page reads its fragment as it starts, before anything
  // could ask the host.
  const work = globalThis.document?.currentScript?.dataset?.workspace;
  if (work && !location.hash) history.replaceState(history.state, '', `${location.pathname}${location.search}#/${encodeURIComponent(work)}`);

  // `~` is the home screen's place in the Drive's address (runtime/apps.js),
  // not a folder: what is made or dropped there goes where the work is.
  const real = (p) => (typeof p === 'string' && /^~(?=\/|$)/.test(p) ? `${work ?? ''}${p.slice(1)}`.replace(/^\//, '') : p);

  // ------------------------------------------------------- the tree, kept
  //
  // A Drive asks for the whole tree each time it draws: every folder opened,
  // and again on every change anywhere in the drive, which with agents at
  // work is every few seconds. On the owner's PC that tree is 40,000 entries
  // and 12 MB. So each tab keeps the last tree it was given and asks the host
  // only what changed since (`since`, server/store/live-index.js): nothing,
  // the folders that did, or, when it cannot say, the whole tree again.
  //
  // Every call still answers with its own copy. Pages write onto what they
  // are handed (the owner's Activities view hangs its sittings on each entry),
  // and the tree kept here must not carry one caller's notes into the next.

  const copyTree = (node) => (node.children ? { ...node, children: node.children.map(copyTree) } : { ...node });

  /** `tree` with each folder in `patch` listing what it lists now: a
   *  patch's folders come without children, and keep the ones the tree
   *  already holds for them. Null when the patch names a folder the tree
   *  does not hold, which is a patch for some other tree. */
  function patchTree(tree, patch) {
    const listings = new Map(patch.map((item) => [item.path, item.children]));
    // Every folder on the way down to one that changed.
    const onTheWay = new Set();
    for (const changed of listings.keys()) {
      for (let at = changed; !onTheWay.has(at); at = at.slice(0, Math.max(0, at.lastIndexOf('/')))) {
        onTheWay.add(at);
        if (at === '') break;
      }
    }
    let placed = 0;
    const redo = (node, fields) => {
      const at = fields ? fields.path : node.path;
      const listing = listings.get(at);
      let children;
      if (listing) {
        placed += 1;
        const had = new Map();
        for (const child of node?.children ?? []) if (child.kind === 'folder') had.set(child.path, child);
        children = listing.map((entry) => (entry.kind === 'folder' ? redo(had.get(entry.path) ?? null, entry) : entry));
      } else if (!node) {
        children = [];
      } else if (onTheWay.has(at)) {
        children = node.children.map((child) => (child.kind === 'folder' && onTheWay.has(child.path) ? redo(child, null) : child));
      } else {
        children = node.children;
      }
      return fields ? { ...fields, children } : { ...node, children };
    };
    const next = redo(tree, null);
    return placed === listings.size ? next : null;
  }

  // For the tests, which run this file without a page.
  globalThis.marbleDriveTree = { patchTree, copyTree };

  // A live stream on the tab's one socket. runtime/tab-rest.js stands in for
  // EventSource on every drive page and rides `marble.stream` underneath,
  // resting with the tab; without it, the carrier's stream; else native.
  const liveStream = (url) => (window.marbleTabRest ? new EventSource(url) : window.marble?.stream?.(url) ?? new EventSource(url));
  const attach = (marble) => {
    if (marble.drive) return;

    const CLIENT = Math.random().toString(36).slice(2, 10);

    // `raw` is for the one verb whose body is a document rather than a
    // description of one. It goes up as itself: a 4 MB file JSON-quoted is a
    // 4 MB string with every byte of it escaped, and the client id travels in
    // the query instead, the way `/ops` already does it.
    const ask = async (route, { method = 'GET', body = null, raw = null } = {}) => {
      const response = await fetch(route, {
        method,
        cache: 'no-store',
        headers: raw !== null
          ? { 'Content-Type': 'text/html; charset=utf-8' }
          : body
            ? { 'Content-Type': 'application/json' }
            : undefined,
        body: raw !== null ? raw : body ? JSON.stringify({ client: CLIENT, ...body }) : undefined,
      });
      const answer = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(answer.error ?? `${route} answered ${response.status}`);
      return answer;
    };

    // ------------------------------------------------------------- the folder

    // `{ files: false }` for a caller that draws only folders and documents:
    // in a drive with a dataset in it, the files are most of the answer.
    const kept = new Map();
    const askTree = (folder, files, since) =>
      ask(`/drive/tree?folder=${encodeURIComponent(folder)}${files ? '' : '&files=0'}&since=${encodeURIComponent(since ?? '')}`);

    async function freshTree(folder, files, keep) {
      let answer = await askTree(folder, files, keep.v);
      // A host from before `since` answers with the tree itself.
      if (!answer || !('v' in answer)) {
        keep.v = null;
        keep.tree = null;
        return answer;
      }
      let next = answer.tree ?? null;
      if (!next && answer.same) next = keep.tree;
      if (!next && answer.patch && keep.tree) next = patchTree(keep.tree, answer.patch);
      if (!next) {
        answer = await askTree(folder, files, '');
        next = answer.tree;
      }
      keep.v = answer.v;
      keep.tree = next;
      return next;
    }

    const tree = (folder = '', { files = true } = {}) => {
      const key = `${folder}\n${files ? 1 : 0}`;
      if (!kept.has(key)) kept.set(key, { v: null, tree: null, out: null, again: null });
      const keep = kept.get(key);
      const run = () => {
        keep.out = freshTree(folder, files, keep).finally(() => {
          keep.out = null;
        });
        return keep.out;
      };
      // One question at a time for each tree. A call made while one is out
      // is asked again once it is answered (what prompted it may have landed
      // after the first answer was made), and every call made meanwhile
      // shares that second question.
      let asking;
      if (keep.out) {
        keep.again ??= keep.out.catch(() => {}).then(() => {
          keep.again = null;
          return run();
        });
        asking = keep.again;
      } else {
        asking = run();
      }
      return asking.then(copyTree).catch(() => ({
        kind: 'folder',
        path: '',
        title: 'My Drive',
        children: [],
      }));
    };

    const starters = () => ask('/drive/starters').catch(() => []);

    // The drive's own choices (`.marble/drive.json`): which folders wear a
    // realm's colour, which document /today opens, which pages are its apps
    // (`apps`), what the whole drive is called (`root`) and which folder the
    // person's work is in (`workspace`); and from the host, `seeded`: where the
    // pages it put here are now, by app. A host that predates them, or a drive
    // with none, is simply no choices.
    const settings = () =>
      ask('/drive/settings')
        .then((s) => ({
          realms: s?.realms ?? {},
          latest: s?.latest ?? null,
          root: s?.root ?? null,
          workspace: s?.workspace ?? null,
          apps: s?.apps ?? [],
          seeded: s?.seeded ?? {},
        }))
        .catch(() => ({ realms: {}, latest: null }));

    // A page put among the drive's apps, or taken out (runtime/apps.js).
    const setApp = (path, on = true) => ask('/drive/apps', { method: 'POST', body: { path, on } });

    // What a starter looks like, for a gallery that shows the document rather
    // than describing it. A href rather than the bytes, because it is mounted in
    // an iframe and a document is not the thing that decides what a preview may
    // run — and a href rather than a path the page builds, because a document
    // never names a route.
    const starterPreviewHref = (id) => `/drive/starters/${encodeURIComponent(id)}/preview`;
    const trash = () => ask('/drive/trash').catch(() => []);
    // How much the drive takes on its disk, and the disk's size and room left:
    // { used, files, total, free, at }, in bytes (server/storage.js).
    const storage = ({ fresh = false } = {}) => ask(fresh ? '/drive/storage?fresh=1' : '/drive/storage');

    const create = ({ path, from = null, copy = null }) =>
      ask('/drive/new', { method: 'POST', body: { path: real(path), from, copy } });

    const mkdir = (path) => ask('/drive/mkdir', { method: 'POST', body: { path: real(path) } });

    // A document from somewhere else, into a folder here. `name` is the name it
    // had where it came from — the host is the one that knows what names this
    // drive accepts, so it sanitises rather than making every caller guess.
    const upload = ({ folder = '', name, source }) =>
      ask(
        `/drive/upload?folder=${encodeURIComponent(real(folder))}` +
          `&name=${encodeURIComponent(name)}&client=${CLIENT}`,
        { method: 'POST', raw: source },
      );

    // A PowerPoint already in the drive, made into a deck beside it. The
    // PowerPoint goes to the Trash unless `keep` says to leave it.
    const slidesFrom = ({ path, keep = false }) => ask('/drive/slides-from', { method: 'POST', body: { path, keep } });

    // A file that is not a document — a song, a picture, a PDF — as its own
    // bytes. `file` is a Blob (what a drop hands you), sent as the body with
    // no encoding at all, because a 40 MB WAV base64-quoted is 53 MB of string.
    //
    // XHR rather than fetch, because fetch cannot say how far an upload has
    // got, and a song going up over a slow link with nothing moving looks
    // exactly like a drop that did nothing. `onProgress(sent, total)` hears it;
    // `signal` stops it.
    // A file bigger than this goes up in chunks through a session the host
    // keeps (server/uploads.js), so a dropped connection costs one chunk and a
    // reload does not cost the file.
    const SESSION_ABOVE = 32 * 1024 * 1024;
    const uploadFile = ({ folder = '', ...rest }) => sendFile({ ...rest, folder: real(folder) });
    const sendFile = (opts) => (opts.file.size > SESSION_ABOVE ? uploadInChunks(opts) : uploadWhole(opts));

    const uploadWhole = ({ folder = '', name, file, onProgress = null, signal = null }) =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(
          'POST',
          `/drive/upload-file?folder=${encodeURIComponent(folder)}` +
            `&name=${encodeURIComponent(name)}&client=${CLIENT}`,
        );
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        xhr.responseType = 'text';
        if (onProgress) xhr.upload.onprogress = (event) => onProgress(event.loaded, event.total || file.size);
        xhr.onload = () => {
          let answer = {};
          try {
            answer = JSON.parse(xhr.responseText || '{}');
          } catch {
            // A proxy's HTML error page is not an answer; the status still is.
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            // Drawn now, while the page still holds the file.
            if (answer.path) drawThumb({ path: answer.path, file });
            return resolve(answer);
          }
          // A host started before it knew about files has no route for them,
          // and "404" says nothing about what to do.
          if (xhr.status === 404) return reject(new Error('the host needs a restart before it can take files'));
          if (xhr.status === 413) return reject(new Error('too large for this host'));
          reject(new Error(answer.error ?? `upload answered ${xhr.status}`));
        };
        xhr.onerror = () => reject(new Error('the connection dropped'));
        xhr.onabort = () => reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
        if (signal) {
          if (signal.aborted) return xhr.onabort();
          signal.addEventListener('abort', () => xhr.abort(), { once: true });
        }
        xhr.send(file);
      });

    // ----------------------------------------------------- chunked uploads
    //
    // Start a session (or pick up one this browser remembers for the same
    // file in the same folder), send each chunk at the offset the host says it
    // has, and finish. A chunk the network drops is retried after 1, 2, 4, 8
    // and 16 seconds, reading back what the host has first; after that the
    // file fails as `retryable` and the session is kept, so dropping the same
    // file again — even after a reload, when the page no longer holds it —
    // carries on from there.

    const REMEMBERED = 'marble-drive:uploads';
    const BACKOFF = [1, 2, 4, 8, 16];
    const remembered = () => {
      try {
        const list = JSON.parse(localStorage.getItem(REMEMBERED) || '[]');
        return Array.isArray(list) ? list : [];
      } catch {
        return [];
      }
    };
    const remember = (list) => {
      try {
        localStorage.setItem(REMEMBERED, JSON.stringify(list));
      } catch {
        // A private window: a reload starts over, which is still correct.
      }
    };
    const sameFile = (r, folder, name, file) =>
      r.folder === folder && r.name === name && r.bytes === file.size && r.modified === file.lastModified;
    const forget = (id) => remember(remembered().filter((r) => r.id !== id));

    /** Uploads this browser started and did not finish: drop the same file
     *  again to carry on. */
    const pendingUploads = () => remembered().map(({ folder, name, bytes }) => ({ folder, name, bytes }));

    const cancelled = () => Object.assign(new Error('cancelled'), { name: 'AbortError' });
    const wait = (seconds, signal) => new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, seconds * 1000);
      signal?.addEventListener('abort', () => { clearTimeout(timer); reject(cancelled()); }, { once: true });
    });

    /** One chunk as one XHR, so its progress can be heard. Answers the host's
     *  JSON with the status beside it; a dropped connection rejects. */
    const sendChunk = (href, body, { onProgress, signal }) => new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', href);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      if (onProgress) xhr.upload.onprogress = (event) => onProgress(event.loaded);
      xhr.onload = () => {
        let answer = {};
        try {
          answer = JSON.parse(xhr.responseText || '{}');
        } catch {
          // A proxy's page, not an answer.
        }
        resolve({ status: xhr.status, answer });
      };
      xhr.onerror = () => reject(new Error('the connection dropped'));
      xhr.onabort = () => reject(cancelled());
      if (signal) {
        if (signal.aborted) return xhr.onabort();
        signal.addEventListener('abort', () => xhr.abort(), { once: true });
      }
      xhr.send(body);
    });

    async function uploadInChunks({ folder = '', name, file, onProgress = null, onState = null, signal = null }) {
      let session = null;
      const mine = remembered().find((r) => sameFile(r, folder, name, file));
      if (mine) {
        session = await ask(`/drive/uploads/${mine.id}`)
          .then((s) => ({ id: mine.id, chunk: s.chunk, received: s.received }))
          .catch(() => (forget(mine.id), null));
      }
      if (!session) {
        session = await ask('/drive/uploads', { method: 'POST', body: { folder, name, bytes: file.size, modified: file.lastModified } });
        remember([...remembered(), { id: session.id, folder, name, bytes: file.size, modified: file.lastModified }]);
      }
      const { id } = session;
      const chunk = Math.max(64 * 1024, Number(session.chunk) || SESSION_ABOVE);
      let received = session.received;
      let tries = 0;
      onProgress?.(received, file.size);

      while (received < file.size) {
        if (signal?.aborted) break;
        const end = Math.min(file.size, received + chunk);
        try {
          const { status, answer } = await sendChunk(
            `/drive/uploads/${id}?offset=${received}&client=${CLIENT}`,
            file.slice(received, end),
            { signal, onProgress: (loaded) => onProgress?.(Math.min(received + loaded, file.size), file.size) },
          );
          if (status === 200 || status === 409) {
            // The host's count is the truth, zero included: a host that lost
            // the part says 0, and resending at the old offset would never end.
            const at = Number(answer.received);
            if (Number.isSafeInteger(at) && at >= 0) received = at;
            if (tries) onState?.('going');
            tries = 0;
            continue;
          }
          if (status === 404) forget(id);
          throw Object.assign(new Error(answer.error ?? `upload answered ${status}`), { status });
        } catch (err) {
          if (err.name === 'AbortError') break;
          if (err.status) throw err;
          if (tries >= BACKOFF.length) {
            onState?.('paused');
            throw Object.assign(new Error('the connection dropped — drop the file again to carry on'), { retryable: true });
          }
          onState?.('reconnecting');
          await wait(BACKOFF[tries], signal);
          tries += 1;
          // Where is the host now? A chunk whose answer was lost may have landed.
          received = await ask(`/drive/uploads/${id}`).then((s) => s.received, () => received);
        }
      }
      if (signal?.aborted) {
        await ask(`/drive/uploads/${id}`, { method: 'DELETE' }).catch(() => {});
        forget(id);
        throw cancelled();
      }
      const answer = await ask(`/drive/uploads/${id}/finish?client=${CLIENT}`, { method: 'POST', body: {} });
      forget(id);
      if (answer.path) drawThumb({ path: answer.path, file });
      return answer;
    }

    const move = (from, to) => ask('/drive/move', { method: 'POST', body: { from, to: real(to) } });
    const remove = (path) => ask('/drive/trash', { method: 'POST', body: { path } });
    const restore = (id, to = null) => ask('/drive/untrash', { method: 'POST', body: { id, to } });
    const weigh = (path) => ask(`/drive/weigh?path=${encodeURIComponent(path)}`);

    // Share links: one document each, at a level — 'view', 'edit', 'modify'
    // or 'drop' (server/shares.js). `make` hands back the link that is on at
    // that level, or a new one; `off` stops one opening anything.
    const shares = {
      list: (path) => ask(`/drive/shares?path=${encodeURIComponent(path)}`),
      make: (path, role) => ask('/drive/shares', { method: 'POST', body: { path, role } }),
      off: (id) => ask('/drive/shares/off', { method: 'POST', body: { id } }),
      // The parts sent from a page, each a copy with a link of its own
      // (server/part-shares.js). They are made in the Share panel for a part.
      parts: (path) => ask(`/drive/parts?from=${encodeURIComponent(path)}`),
      partOff: (id) => ask('/drive/parts/off', { method: 'POST', body: { id } }),
    };

    // Publish: a folder that is its own git repository, committed and pushed
    // (server/git.js). Only where the drive turned it on — elsewhere both
    // answer 404, and the shell never offers it.
    const git = {
      status: (path, { fetch = false } = {}) =>
        ask(`/drive/git?path=${encodeURIComponent(path)}${fetch ? '&fetch=1' : ''}`),
      publish: (path, { message = '' } = {}) =>
        ask('/drive/git/publish', { method: 'POST', body: { path, message } }),
    };

    // A self-contained copy, blobs and all. The promise that makes blobs safe
    // to take is only a promise if it is one click away.
    const downloadHref = (path) => `/drive/download?path=${encodeURIComponent(path)}`;

    // Where a file that is not a document lives. `tree()` reports these as
    // `kind: 'file'` and their path carries its extension, so this is the one
    // address in the drive that is not a document's. The host decides what is
    // safe to render and what is only safe to download; a document asking for
    // the href is not making that call.
    const fileHref = (path) => `/drive/file?path=${encodeURIComponent(path)}`;

    // A picture of that file, `w` pixels wide or a little more, from the host's
    // thumbnailer. It may answer 404 — no thumbnailer here, or none for this
    // kind — and a page that asks has to have something else to draw. `v` is
    // the file's version (its modified time), so an edited file is a new
    // address and a cached picture of the old one is never shown for it.
    const thumbHref = (path, { w = 640, v = '' } = {}) =>
      `/drive/thumb?path=${encodeURIComponent(path)}&w=${w}` + (v ? `&v=${encodeURIComponent(v)}` : '');

    // -------------------------------------------------------- pictures drawn
    //
    // A host that cannot picture a file (anything but a Mac's QuickLook, or a
    // kind QuickLook does not know) is not the end of it: the page can draw
    // an image, a PDF's first page and a video's frame itself. It draws once,
    // hands the picture to the host to keep for this version of the file, and
    // every later visit, on any device, gets it from `thumbHref` instead.
    //
    // Right after an upload the page still holds the file, so it draws from
    // that and costs the network nothing; otherwise it reads the file back —
    // a PDF and a video only as far as they need to. `drawThumb` answers an
    // object URL of what it drew, or null for a kind no browser can draw.

    const DRAWN = {
      image: new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico']),
      video: new Set(['mp4', 'm4v', 'webm', 'mov', 'ogv']),
      pdf: new Set(['pdf']),
    };
    const drawnKind = (ext) => Object.keys(DRAWN).find((k) => DRAWN[k].has(String(ext || '').toLowerCase())) ?? null;
    // Pinned. The browser loads it, not the host, so a host needs no way out
    // to the internet for a PDF to get a picture; offline, a PDF keeps its glyph.
    const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
    const WIDE = 640;
    const LONGEST = 1280;
    const MOST_BYTES = 512 * 1024;

    // Two at once: a folder of forty photos is forty asks, and forty decodes
    // at once is the machine, not the page.
    let drawing = 0;
    const turns = [];
    const turn = () => new Promise((resolve) => {
      if (drawing < 2) {
        drawing += 1;
        resolve();
      } else turns.push(resolve);
    });
    const done = () => {
      const next = turns.shift();
      if (next) next();
      else drawing -= 1;
    };

    const canvasFor = (w, h) => {
      const scale = Math.min(1, WIDE / w, LONGEST / h);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      return canvas;
    };
    const once = (el, ok, ms = 20_000) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out')), ms);
      el.addEventListener(ok, () => { clearTimeout(timer); resolve(); }, { once: true });
      el.addEventListener('error', () => { clearTimeout(timer); reject(new Error('no picture')); }, { once: true });
    });

    async function drawImage(source) {
      const blob = source instanceof Blob ? source : await (await fetch(source)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = canvasFor(bitmap.width, bitmap.height);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close?.();
      return canvas;
    }

    async function drawVideo(source) {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      const own = source instanceof Blob ? URL.createObjectURL(source) : null;
      video.src = own ?? source;
      try {
        await once(video, 'loadeddata');
        // A recorded clip can say its length is Infinity; its first frame will do.
        const at = Number.isFinite(video.duration) ? Math.min(1, video.duration / 10) : 0;
        if (at > 0) {
          video.currentTime = at;
          await once(video, 'seeked');
        }
        const canvas = canvasFor(video.videoWidth, video.videoHeight);
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        return canvas;
      } finally {
        video.removeAttribute('src');
        video.load();
        if (own) URL.revokeObjectURL(own);
      }
    }

    async function drawPdf(source) {
      const lib = await import(`${PDFJS}pdf.min.mjs`);
      lib.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.min.mjs`;
      const doc = await lib.getDocument(
        source instanceof Blob ? { data: new Uint8Array(await source.arrayBuffer()) } : { url: source, disableAutoFetch: true },
      ).promise;
      try {
        const page = await doc.getPage(1);
        const natural = page.getViewport({ scale: 1 });
        const canvas = canvasFor(natural.width, natural.height);
        const viewport = page.getViewport({ scale: canvas.width / natural.width });
        const g = canvas.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: g, viewport }).promise;
        return canvas;
      } finally {
        doc.destroy();
      }
    }

    const encode = async (canvas) => {
      for (const quality of [0.8, 0.6, 0.4]) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
        if (blob && blob.size <= MOST_BYTES) return blob;
      }
      return null;
    };

    const drawing$ = new Map();
    function drawThumb({ path, ext = null, file = null } = {}) {
      const kind = drawnKind(ext ?? String(path).split('.').pop());
      if (!kind || !path) return Promise.resolve(null);
      if (drawing$.has(path)) return drawing$.get(path);
      const work = (async () => {
        await turn();
        try {
          const source = file ?? fileHref(path);
          const canvas = await (kind === 'image' ? drawImage(source) : kind === 'video' ? drawVideo(source) : drawPdf(source));
          const blob = await encode(canvas);
          if (!blob) return null;
          const kept = await fetch(`/drive/thumb?path=${encodeURIComponent(path)}`, {
            method: 'PUT',
            headers: { 'Content-Type': blob.type || 'image/webp' },
            body: blob,
          });
          return kept.ok ? URL.createObjectURL(blob) : null;
        } catch {
          // A codec this browser lacks, a PDF it cannot read, no network for
          // pdf.js: the tile keeps its glyph.
          return null;
        } finally {
          done();
        }
      })();
      drawing$.set(path, work);
      work.finally(() => setTimeout(() => drawing$.delete(path), 0));
      return work;
    }

    // ------------------------------------------------------------- the events
    //
    // One stream for the whole drive, and a document subscribes to it the way
    // it would subscribe to anything else. Kept separate from the per-document
    // stream Marble's carrier already opens: that one answers "this file
    // moved", and this one answers "the folder did".

    const handlers = new Map();
    let stream = null;

    function listen() {
      if (stream || typeof EventSource === 'undefined') return;
      stream = liveStream(`/events?drive=1&client=${CLIENT}`);
      for (const name of ['created', 'changed', 'moved', 'trashed', 'restored', 'removed', 'settings']) {
        stream.addEventListener(name, (event) => {
          let data = {};
          try {
            data = JSON.parse(event.data);
          } catch {
            // A malformed frame is not worth taking the listener down for.
          }
          for (const fn of handlers.get(name) ?? []) fn(data);
          for (const fn of handlers.get('*') ?? []) fn({ event: name, ...data });
        });
      }
    }

    function on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(fn);
      listen();
      return () => handlers.get(name)?.delete(fn);
    }

    // -------------------------------------------------------------- the blobs
    //
    // A document that has had its heavy bytes extracted carries
    // `data-marble-blob="<hash>"` and a placeholder src. Resolving it is the
    // host's job, not the file's — which is what keeps "one file, one app" true
    // of a document that has been split: hand it to somebody with the bytes
    // inlined and it is whole again, with no attribute left pointing anywhere.

    function resolveBlobs(root = document.body) {
      const scope = root.querySelectorAll ? root : document.body;
      const found = [
        ...(scope.matches?.('[data-marble-blob]') ? [scope] : []),
        ...scope.querySelectorAll('[data-marble-blob]'),
      ];
      for (const el of found) {
        const hash = el.getAttribute('data-marble-blob');
        const href = `/blob/${hash}`;
        if (el.getAttribute('src') === href) continue;
        // The attribute is set on the page and never filed: the file's own src
        // is the placeholder, and writing a route into it would be the document
        // naming this server.
        el.setAttribute('src', href);
      }
    }

    // Re-resolved through `register`, which the carrier calls for anything
    // newly inserted and again over the whole body after reconciling against
    // the file — which is exactly when a resolved src has just been replaced by
    // the placeholder the file holds. Deliberately not `pageOnly('src')`: that
    // would make every src in the document page-only, including the ones a
    // person is entitled to edit in the file.
    marble.register?.(resolveBlobs);

    marble.drive = {
      client: CLIENT,
      tree,
      starters,
      settings,
      setApp,
      drawThumb,
      starterPreviewHref,
      trash,
      storage,
      create,
      mkdir,
      upload,
      uploadFile,
      slidesFrom,
      pendingUploads,
      move,
      remove,
      restore,
      weigh,
      shares,
      git,
      downloadHref,
      fileHref,
      thumbHref,
      on,
      resolveBlobs,
    };

    dispatchEvent(new CustomEvent('marble:drive', { detail: marble.drive }));
  };

  if (window.marble) attach(window.marble);
  else addEventListener('marble:ready', (event) => attach(event.detail), { once: true });
})();

// ⌘Z and ⇧⌘Z on a page written in Marble's language.
//
// Marble keeps the undo and leaves the keys to the page. A page made with
// affordances brings its own (their `history` part), and so do the Drive's
// editors. A page whose parts declare themselves has no script that could:
// Marble's runtime wires ⌥Z for one selected part and nothing for ⌘Z. So here
// the key takes back the last change, unless the page took it. In a field
// somebody is typing in, the browser takes back typing first (which the page
// files as it goes), and the key goes on to the page's changes when there is
// none left. Anywhere else the browser's own undo is held back: it reaches
// into fields nobody is in, behind the page's record of what changed.
(() => {
  let typedIn = null;
  let typings = 0;
  addEventListener('input', (event) => { typedIn = event.composedPath()[0]; typings += 1; }, true);
  addEventListener('focusout', () => { typedIn = null; }, true);

  const wanted = (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.isComposing) return null;
    const key = event.key.toLowerCase();
    if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
    return key === 'y' && event.ctrlKey && !event.shiftKey ? 'redo' : null;
  };
  const TYPED = '[contenteditable]:not([contenteditable=false]), textarea, input:not([type=checkbox], [type=radio], [type=range], [type=color])';

  const last = (event) => {
    const way = wanted(event);
    if (!way || event.defaultPrevented || !window.marbleRecords || !window.marble?.[way]) return;
    const target = event.composedPath()[0];
    if (target?.closest?.('[data-marble-transient]')) return;
    if (typedIn && target === typedIn && target.matches?.(TYPED)) {
      const before = typings;
      setTimeout(() => { if (typings === before) window.marble[way](); });
      return;
    }
    event.preventDefault();
    window.marble[way]();
  };
  // Added again at each press, so it runs after every listener of the page's.
  addEventListener('keydown', (event) => {
    removeEventListener('keydown', last);
    if (wanted(event)) addEventListener('keydown', last, { once: true });
  }, true);
})();
