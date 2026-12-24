// Where notices come from (server/notices.js): the agents' own events, heard
// as they are published, turned into the few a person wants on their phone.
//
//   a chat's turn ends         → `reply`: its title, and the first lines of
//                                what it said (or why it stopped)
//   an agent asks you          → `ask`: the question, or (a permission) what
//                                it would run, with Allow and Deny on the
//                                phone; taken down once answered anywhere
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

/** What a permission ask is for, as its tool names it. */
export function toolName(request) {
  const name = String(request.displayName ?? request.tool ?? 'a tool');
  // An MCP tool's id reads mcp__server__tool; the last part is its name.
  const parts = name.split('__');
  return parts.length > 2 ? parts.slice(2).join(' ').replace(/_/g, ' ') : name;
}

/** The line under a permission notice: what exactly it would do. */
export function permissionLine(request, chat = 'An agent') {
  const input = request.input ?? {};
  if (request.tool === 'ExitPlanMode') return input.plan ? `Its plan: ${plainReply(input.plan)}` : `${chat} has a plan ready for your OK.`;
  const what = input.command ?? input.url ?? input.file_path ?? input.path ?? input.notebook_path ?? input.description ?? input.query ?? input.pattern ?? null;
  return what ? String(what) : `${chat} wants to use ${toolName(request)}.`;
}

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

    /** An ask opening or closing (the hub's publishAsk). `meta` is the chat's. */
    ask(kind, payload, meta = null) {
      if (!payload?.requestId) return;
      const key = `ask:${payload.requestId}`;
      // Answered here, on the web or by the turn ending: the phone takes it down.
      if (kind === 'ask.resolved') {
        notices.retract?.(key).catch((err) => log.error?.(`[notices] ${err.message}`));
        return;
      }
      if (kind !== 'ask') return;
      const request = payload.request ?? {};
      const chat = meta?.title || 'An agent';
      const ask = { conversation: payload.conversation, turn: payload.turn ?? null, requestId: payload.requestId };
      const base = { kind: 'ask', route: { conversation: payload.conversation }, thread: `chat:${payload.conversation}`, key, ask };
      const question = request.input?.questions?.[0]?.question;
      const made = question || request.kind === 'question' || request.tool === 'AskUserQuestion'
        ? notices.add({ ...base, title: `${chat} asks you`, body: question ?? 'It has a question for you.', category: 'question' })
        : notices.add({ ...base, title: request.tool === 'ExitPlanMode' ? 'Go ahead with the plan?' : `Allow ${toolName(request)}?`, subtitle: chat, body: permissionLine(request, chat), category: 'permission' });
      made.catch((err) => log.error?.(`[notices] ${err.message}`));
    },
  };
}
