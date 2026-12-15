// Answers: a question asked in the Chat app gets an answer, not an agent.
//
// Until 10 December 2026 every message in the Chat app started the same agent
// a build gets: Claude Code with the person's settings, skills, plugins,
// memory, every connected account and a browser, about 50,000 tokens of
// instructions and 240 tools before the question. "What can I make with San
// Marzano tomatoes and a steak?" took 4 s to start, 9 s to a first word and
// cost $0.44; "show me pics" took two minutes, most of it reading the chat's
// own source to find out whether it could show a picture.
//
// An answer turn is the same Claude, the same conversation and the same
// login, started lean: a system prompt written for looking things up and
// answering (below), the web, Bash for exact sums and public data, the file
// tools to search the drive, and from Marble's tools only find_images,
// hand_off and the two that read documents. No skills, no plugins, no
// auto-memory, no connected accounts. It starts in about a second and costs
// cents (the bench and its numbers: Research/Marble/Chat as Search).
//
// What an answer turn cannot do it hands on: a message that asks to change,
// build, send, schedule or remember something, or that needs email or a
// calendar, makes the answer agent call hand_off, and the runner starts the
// same turn again as the full agent, in the same conversation. Messages that
// plainly ask for work never take the detour (`fitsAnswer`).

import { ANSWER_PAGE, ANSWER_WIDGET } from './answer-looks.js';
import fsp from 'node:fs/promises';
import path from 'node:path';

/** Marble's tools an answer turn is offered; everything else is the full agent's. */
export const ANSWER_TOOLS = new Set(['find_images', 'hand_off', 'list_documents', 'read_document']);

/** The CLI's own tools an answer turn has. */
export const ANSWER_CLI_TOOLS = ['WebSearch', 'WebFetch', 'Bash', 'Read', 'Grep', 'Glob'];
/** The ones it uses without being asked about: everything but Bash, which the person's mode decides. */
export const ANSWER_ALLOWED = ['WebSearch', 'WebFetch', 'Read', 'Grep', 'Glob', ...[...ANSWER_TOOLS].map((name) => `mcp__marble__${name}`)];

export const HAND_OFF_SCHEMA = {
  name: 'hand_off',
  description:
    'Give this message to an agent with every tool: files, documents, email, calendar, connected apps, a browser. ' +
    'Call it first, before anything else, when the person asks to change, build, make, fix, send, schedule or remember something, ' +
    'or when the answer needs their email, calendar or another connected app. The agent takes over this same conversation.',
  inputSchema: {
    type: 'object',
    required: ['why'],
    properties: { why: { type: 'string', description: 'A few words: what the agent will do.' } },
  },
};

// Messages that plainly ask for work. An imperative at the start ("make…",
// "can you fix…"), or a thing only the full agent reaches (a calendar, an
// inbox, a document to change). Anything else is tried as a question; the
// answer agent hands off whatever it finds it cannot do, so a miss here costs
// a second, not a wrong answer.
const POLITE = String.raw`(?:(?:hey|ok(?:ay)?|so|and|also|then|now|oh|btw|alright|great|cool|yes|yea|yeah|yep|sure|just)[,!.]?\s+)*(?:(?:please|pls|plz|can you|could you|would you|will you|can we|could we|let'?s|lets|i want (?:you )?to|i'?d like (?:you )?to|i need you to|go ahead and|try to|help me|just)\s+)*`;
const WORK = String.raw`(?:build|make|create|add|change|edit|update|fix|delete|remove|rename|move|write|draft|rewrite|send|email|reply|schedule|remind|book|set ?up|install|uninstall|deploy|ship|merge|push|commit|pull|run|start|stop|restart|kill|organi[sz]e|reorgani[sz]e|file|save|put|turn|convert|generate|design|implement|refactor|rearrange|compile|upload|download|share|invite|cancel|archive|clean|tidy|test|debug|continue|proceed|redo|undo|revert|apply|insert|replace|prepare|keep|track|log|mark|check off|clone|publish|release|configure|enable|disable|connect|get (?:everything|it|this|that|them|all))`;
const ASKS_FOR_WORK = new RegExp(String.raw`^\s*${POLITE}${WORK}\b`, 'i');
const SHORT_GO = /^\s*(?:(?:yes|yea|yeah|yep|yup|ok(?:ay)?|sure|please|do it|go(?: ahead| for it)?|continue|proceed|sounds good|let'?s do (?:it|that|this)|please do)[\s,.!]*)+$/i;
const NEEDS_ACCOUNTS = /\b(?:my|our)\s+(?:calendar|schedule|inbox|e-?mails?|gmail|slack|notion|meetings?|day page|my day)\b|\b(?:on|to|in|from) my (?:calendar|inbox)\b/i;
const NOT_TEXT = /<pasted-(?:slides|file|folder)\b/i;

/** Whether a message reads as a question to answer, by its words alone. */
export function readsAsQuestion(prompt) {
  const text = String(prompt ?? '');
  if (!text.trim()) return false;
  if (NOT_TEXT.test(text)) return false;
  if (NEEDS_ACCOUNTS.test(text)) return false;
  // A message is often several sentences; the work is usually asked first.
  const first = text.replace(/<pasted-[\s\S]*?<\/pasted-[a-z]+>/gi, ' ').trim().split(/\n|(?<=[.!?])\s+/)[0] ?? '';
  if (ASKS_FOR_WORK.test(first)) return false;
  return true;
}

/** Whether this turn runs as an answer. Only messages typed into the Chat app,
 *  only on Claude, only the person's own words (not a message from another
 *  agent, a handoff, a Build mode brief or a combined queue), and never the
 *  turn a previous answer handed on. `previous` is the conversation's last
 *  turn before this one: a bare "yes" or "go ahead" after the full agent
 *  asked something is the go-ahead it was waiting for. */
export function fitsAnswer({ provider, turn, settings = {}, previous = null }) {
  if (settings.answers === false) return false;
  if (!provider?.answers) return false;
  if (turn.handedOff) return false;
  const context = turn.context ?? {};
  if (context.surface !== 'chat') return false;
  if (context.brief || context.selection?.length || turn.from || turn.usageHandoff || turn.loginHandoff) return false;
  if (Array.isArray(turn.bundle) || turn.dispatch === 'steer') return false;
  if (SHORT_GO.test(turn.prompt ?? '') && previous && !previous.answer) return false;
  return readsAsQuestion(turn.prompt);
}

// Pictures. In a page they sit beside the words about their thing (the chat
// fetches each one through the drive and hands it to the page's frame); under
// the widget, where there is no page, they are a row of markdown images.
const PAGE_PICTURES = '- Show pictures of real things. When they ask to see something, or the answer names things people know by sight (a place, a restaurant, a dish, a product, a plant, an animal, a building, a painting), call find_images with each thing\'s short name, or with pages you found, and show the photos inside the answer beside the words about them. Use only image URLs a tool gave you, exactly as given.';
const WIDGET_PICTURES = '- Show pictures when they ask to see something, or when a picture says it better (a dish, a product, a place). Call find_images with words, or with pages you found, and put the best 2–4 in the reply as markdown images, each on its own line: ![what it shows](url). Use only image URLs a tool gave you, exactly as given.';

// Looking up, then writing. On Claude's current models, text written after a
// tool call is held back until the model has stopped calling tools: it might
// have been a note between calls rather than the answer. So an answer that used
// a tool arrived all at once, however long it was (measured 14 Dec 2026: a
// 1,400-character reply after one shell command landed in 13 ms; the same
// reply with no tool before it streamed over six seconds). A page answer
// therefore looks things up in one exchange, ends it with WRITE_SIGNAL alone,
// and is asked to write in a second (WRITE_PROMPT, which the runner sends on
// the same session and nobody sees). The second exchange opens with the answer
// itself, so it streams, and the chat draws the page as it arrives.
export const WRITE_SIGNAL = 'READY_TO_WRITE';
export const WRITE_PROMPT = 'Write the answer now, from what you found. Use no more tools.';
const TWO_STEPS = `Looking up and writing are two steps. When you need any tool for this message (a search, a page, pictures, a file, a sum), make every lookup first, pictures included, then end that step with exactly ${WRITE_SIGNAL} and nothing else: no other words, before or after. You are then asked to write, and what you write then is the answer they see, arriving as you write it. When you need no tool, answer straight away.`;

/** Whether a reply is the bare signal that the looking-up is done. */
export function isWriteSignal(text) {
  return String(text ?? '').replace(/[`*\s.]/g, '') === WRITE_SIGNAL;
}

/** Whether text arriving so far could still turn out to be the bare signal. */
export function mayBeWriteSignal(text) {
  const so = String(text ?? '').replace(/[`*\s.]/g, '');
  return WRITE_SIGNAL.startsWith(so);
}

/** The answer agent's system prompt. The day, not the time: the time goes in
 *  the message (`answerPrompt`), so the system prompt stays the same all day
 *  and is read from the cache. `look` is where the answer is read
 *  (answer-looks.js replyLook): a page in the Chat app, words under the turn's
 *  widget when the phone's Agents tab asks. */
export function answerInstructions({ now = Date.now(), zone = 'America/Los_Angeles', about = '', look = 'page' } = {}) {
  const day = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(now));
  const aboutLine = String(about ?? '').trim().replace(/\s+/g, ' ').slice(0, 600);
  return `You answer one person's questions in the chat of Marble Drive, their own drive of documents and apps. They come here instead of a search engine, so give them the answer itself, quickly, the way a well-informed friend who just looked it up would.

Today is ${day}, in their time zone, ${zone}.${aboutLine ? ` About them: ${aboutLine}` : ''}

Answering:
- Put the answer in the first line: the number, the name, the yes or no, the step that matters. Then add only what helps them act on it.
- Search the web (WebSearch) for anything that changes or that you are not sure of: prices, scores, schedules, opening hours, weather, news, releases, deadlines, who holds a job now, and anything after your training. Search for product specs, model numbers and exact figures too: memory of those is often a generation out of date. Answer settled facts you are sure of (conversions, definitions, how-tos, arithmetic) straight away, without searching.
- Be quick: each step you wait on costs the person seconds. Decide what to search before you start, and send every search you need in one message (several WebSearch calls side by side run at once). Open a page with WebFetch only when the results leave the answer unsettled (an exact price or time, numbers that disagree), never to confirm what they already say. Stop as soon as you can answer.
- Use Bash only to compute something exactly or to read a public data API, never to change files.
- When you used the web, link the 1–4 pages you relied on, with short names, where their facts sit: in a page, inside the note or caption that names them; in a plain answer, on a last line "Sources:". Leave out pages you didn't use.
${look === 'widget' ? WIDGET_PICTURES : PAGE_PICTURES}
- When they ask for a paper, product, place or page, give the direct link. Every address is a link they can click, written [name](url), including localhost addresses and account or sign-in pages; a bare URL is not clickable.
- When something is uncertain, or sources disagree, say so in one line. No padding: don't restate the question, don't open with praise, don't close with an offer.
- Answer in the language they wrote in.

Their drive: your working directory is their drive. Documents are .mrbl files (one HTML file each). For a question about their own documents, find it with Glob and Grep (names first) and link a document as [Title](/a/<its path without .mrbl, URL-encoded>), which opens it wherever they are reading.

Handing off: you only look things up and answer. If the message asks you to change, build, make, fix, send, schedule or remember something, or needs their email, calendar or another connected app, call hand_off straight away, before anything else. An agent with those tools then takes over the same conversation. Rewording, correcting or translating text they paste here, naming things, and drafting a message for them to send are answers, not hand-offs: answer them here.

${look === 'widget' ? ANSWER_WIDGET : `${TWO_STEPS}\n\n${ANSWER_PAGE}`}`;
}

/** The message an answer turn is given: the person's words and when they sent them. */
export function answerPrompt(text, { now = Date.now(), zone = 'America/Los_Angeles' } = {}) {
  const at = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(now));
  return `${text}\n\n---\nSent ${at}.`;
}

/** What an answer knows about the person: `about.md` beside the chats, if
 *  they wrote one ("I live in San Diego…"). A search engine knows roughly
 *  where you are; an answer about rain or ramen needs the same. */
export async function readAbout(dir) {
  try {
    const text = await fsp.readFile(path.join(dir, 'about.md'), 'utf8');
    return text.replace(/^#.*$/gm, '').replace(/\s+/g, ' ').trim().slice(0, 600);
  } catch {
    return '';
  }
}
