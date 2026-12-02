// Where notices come from (server/notices.js): the agents' own events, heard
// as they are published, turned into the few a person wants on their phone.
//
//   a chat's turn ends         → `reply`: its title, and the first lines of
//                                what it said (or why it stopped)
//   an agent asks you          → `ask`: the question, or what it wants to run
//   a scheduled run ends       → `scheduled`, only when it changed something
//                                or failed: a run that found nothing new is
//                                not news
//   the day's run ends         → `today`: the day's title and its few things
//
// Not told: a turn the person stopped, and a turn another agent started by
// writing to this one (agents talking among themselves); what that leads to
// reaches the person through the chat they started.

import { DAY_TITLE } from './daily.js';
import { plainReply } from './notices.js';

const ALIVE = 'Kept alive · ';

const docName = (docPath) => String(docPath ?? '').split('/').pop() || null;

export function createNoticeTaps({ notices, readDay = async () => null, dayTitle = DAY_TITLE, log = console }) {
  // What each running turn has said and done so far, by turn id.
  const turns = new Map();
  const of = (id) => {
    if (!turns.has(id)) turns.set(id, { said: '', changed: false, fromAgent: false });
    return turns.get(id);
  };

  async function ended(conversationId, event, summary) {
    const seen = turns.get(event.turn) ?? { said: '', changed: false, fromAgent: false };
    turns.delete(event.turn);
    if (event.type === 'turn.cancelled' || seen.fromAgent) return;
    const failed = event.type === 'turn.failed';
    const title = summary?.title || 'A conversation';
    const target = summary?.target ?? null;
    const thread = `chat:${conversationId}`;

    if (title === dayTitle) {
      if (failed) {
        await notices.add({ kind: 'today', title: 'Today’s page didn’t finish', body: event.error ?? summary?.activity ?? '', route: { conversation: conversationId }, thread: 'today', key: `today-failed:${event.turn}` });
        return;
      }
      const day = await readDay(target).catch(() => null);
      const open = (day?.focus ?? []).filter((row) => !row.done).map((row) => row.title);
      await notices.add({
        kind: 'today',
        title: 'Your day is ready',
        subtitle: day?.title ?? null,
        body: open.length ? open.join(' · ') : (day?.summary ?? 'Open it to see the day.'),
        route: { today: true, path: day?.path ?? target },
        thread: 'today',
        // Once per day's page: a second run on the same date is a rebuild, not news.
        key: day?.date ? `today:${day.date}:${day.title}` : `today:${event.turn}`,
      });
      return;
    }

    if (title.startsWith(ALIVE)) {
      if (!failed && !seen.changed && !(event.applied > 0)) return;
      const page = docName(target) ?? title.slice(ALIVE.length).split(' · ')[0];
      await notices.add({
        kind: 'scheduled',
        title: failed ? `${page}: the scheduled run stopped` : `${page} was updated`,
        body: failed ? (event.error ?? '') : plainReply(seen.said) || summary?.activity || '',
        route: target ? { path: target, conversation: conversationId } : { conversation: conversationId },
        thread: `scheduled:${target ?? conversationId}`,
        key: `turn:${event.turn}`,
      });
      return;
    }

    await notices.add({
      kind: 'reply',
      title,
      ...(target && target !== 'Agents' && docName(target) !== title ? { subtitle: docName(target) } : {}),
      body: failed ? `Stopped: ${event.error ?? 'something went wrong'}` : plainReply(seen.said) || summary?.activity || 'Finished.',
      route: { conversation: conversationId },
      thread,
      key: `turn:${event.turn}`,
    });
  }

  return {
    /** Every event a turn publishes (server/agent/index.js's publish). */
    event(conversationId, event, summary) {
      if (!event?.turn || typeof event.type !== 'string') return;
      switch (event.type) {
        case 'user':
          if (event.from) of(event.turn).fromAgent = true;
          return;
        case 'text':
          // The last thing it said is the answer; earlier text is narration.
          if (event.text) of(event.turn).said = String(event.text);
          return;
        case 'ops.applied':
        case 'document.changed':
          of(event.turn).changed = true;
          return;
        case 'turn.completed':
        case 'turn.failed':
        case 'turn.cancelled':
          ended(conversationId, event, summary).catch((err) => log.error?.(`[notices] ${err.message}`));
          return;
        default:
      }
    },

    /** An ask opening (the hub's publishAsk). `title` and `target` are the chat's. */
    ask(kind, payload, meta = null) {
      if (kind !== 'ask' || !payload?.requestId) return;
      const request = payload.request ?? {};
      const question = request.input?.questions?.[0]?.question;
      const tool = request.displayName ?? request.tool ?? 'a tool';
      const input = request.input ?? {};
      const what = question ?? (input.command ?? input.description ?? input.file_path ?? input.path ?? null);
      notices.add({
        kind: 'ask',
        title: `${meta?.title || 'An agent'} needs you`,
        body: question ? question : what ? `Wants to run ${tool}: ${what}` : `Wants to run ${tool}`,
        route: { conversation: payload.conversation },
        thread: `chat:${payload.conversation}`,
        key: `ask:${payload.requestId}`,
      }).catch((err) => log.error?.(`[notices] ${err.message}`));
    },
  };
}
