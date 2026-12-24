// Who hears about agent work as it happens. Two kinds of listener, the same
// split as the Drive's own channels: one conversation's full stream, for the
// drawer and the transcript, and a summary of every conversation, for lists and
// boards that only need to know a card moved.

const KEEPALIVE = 25_000;

export function createHub() {
  const listeners = new Map();
  // Code in the host that wants every summary and ask as it is published
  // (server/glance-keeper.js), without a stream of its own.
  const watchers = new Set();
  const tell = (summary, event) => {
    for (const fn of watchers) {
      try { fn(summary, event); } catch { /* a watcher's trouble is its own */ }
    }
  };

  function subscribe(key, res) {
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key).add(res);
    return () => {
      listeners.get(key)?.delete(res);
      if (listeners.get(key)?.size === 0) listeners.delete(key);
    };
  }

  const write = (res, payload) => {
    try {
      res.write(payload);
    } catch {
      // Gone between the check and the write; its close handler unsubscribes it.
    }
  };

  function publish(conversationId, event, summary = null) {
    const idLine = event.seq ? `id: ${event.seq}\n` : '';
    for (const res of listeners.get(conversationId) ?? []) write(res, `${idLine}data: ${JSON.stringify(event)}\n\n`);
    if (summary) {
      for (const res of listeners.get('*') ?? []) write(res, `event: summary\ndata: ${JSON.stringify(summary)}\n\n`);
      tell(summary, event);
    }
  }

  function publishFolders(payload) {
    for (const res of listeners.get('*') ?? []) {
      write(res, `event: folders\ndata: ${JSON.stringify(payload)}\n\n`);
    }
  }

  /** An ask opened or closed somewhere. Lists want to know without holding
   *  every conversation's stream. */
  function publishAsk(kind, payload) {
    for (const res of listeners.get('*') ?? []) {
      write(res, `event: ${kind}\ndata: ${JSON.stringify(payload)}\n\n`);
    }
    tell(null, { type: kind, ...payload });
  }

  const beat = setInterval(() => {
    for (const set of listeners.values()) for (const res of set) write(res, ': ping\n\n');
  }, KEEPALIVE);
  beat.unref?.();

  return {
    subscribe,
    publish,
    publishFolders,
    publishAsk,
    /** Hears every summary and ask published; returns how to stop. */
    watch(fn) {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
    close() {
      clearInterval(beat);
      listeners.clear();
      watchers.clear();
    },
  };
}
