// Made-up drives for the phone's boards (server/glance-board.js,
// glance-drive.js): agents in every arrangement a board has to hold, and a
// day's page read at every part of the day. The server's tests run the rules
// over them; ios/tools/glance-fixtures.mjs turns them into the boards the
// app's gallery photographs and its tests measure. Nothing here is anyone's
// real drive: the repository is public.

/** 2:00 pm in San Diego on Friday 4 December 2026. */
export const NOW = Date.UTC(2026, 11, 4, 22, 0, 0);
const min = 60_000;

let seq = 0;
const id = () => `f${String(++seq).padStart(11, '0')}`;

/** A conversation's summary, as the agents' store lists it. */
function chat({ title, target = null, phase, now = null, glance = null, started = 10, moved = 0.5, finished = 20, outcome = 'done' }) {
  const cid = id();
  const turn = `${cid}-t2`;
  const running = phase === 'work' || phase === 'ask';
  return {
    id: cid,
    title,
    target,
    running,
    status: running ? 'running' : outcome,
    asking: phase === 'ask',
    activity: now,
    lastStep: running ? { turn, words: now ?? 'Working' } : null,
    turnStartedAt: running ? NOW - started * min : null,
    updatedAt: running ? NOW - moved * min : NOW - finished * min,
    lastFinishedAt: running ? NOW - 300 * min : NOW - finished * min,
    lastOutcome: running ? 'done' : outcome,
    needsReview: !running && (phase === 'new' || phase === 'fail'),
    glance,
    glanceTurn: glance ? turn : null,
    archived: false,
  };
}

const kyoto = (s = 'now') => ({ title: 'April 10', now: 'Placing the tea house', done: 3, of: 4, rows: [
  { t: 'Nishiki market', s: 'done' }, { t: 'Long lunch, Okazaki', s: 'done' }, { t: 'Philosopher’s Path', s: 'done' }, { t: 'Tea at Hakusasonso', s },
] });
const tests = { title: 'Unit tests', now: 'Running the sync suite', done: 41, of: 58, rows: [{ t: 'Parser', s: 'done' }, { t: 'Merge', s: 'done' }, { t: 'Sync', s: 'now' }, { t: 'Upload', s: 'next' }] };
const deck = { title: 'Twelve slides', now: 'Slide 7, the results chart', done: 6, of: 12 };
const steps = { title: 'Release notes', now: 'Writing the fixes section', rows: [{ t: 'Gather the PRs', s: 'done' }, { t: 'Features', s: 'done' }, { t: 'Fixes', s: 'now' }, { t: 'Credits', s: 'next' }] };

const ask = (title, target, question) => ({ conversation: null, request: { input: { questions: [{ question }] } }, title, target });

/** Every arrangement of agents, each with what a board for it must say. */
export function agentScenarios() {
  seq = 0;
  const list = [];
  const add = (name, summaries, asks = [], expect = {}) => list.push({ name, summaries, asks, expect });

  add('quiet', [], [], { mode: 'quiet' });

  add('one-working', [
    chat({ title: 'Plan the slow day in Kyoto', target: 'Trips/Kyoto Trip.mrbl', phase: 'work', now: 'Adding a tea house near Nanzen-ji', glance: kyoto() }),
  ], [], { mode: 'single' });

  add('one-working-plain', [
    chat({ title: 'Tidy the reading list', target: 'Reading/Reading Notes.mrbl', phase: 'work', now: 'Reading through the notes' }),
  ], [], { mode: 'single' });

  {
    const g = chat({ title: 'Tidy the grocery list', target: 'Home/Groceries.mrbl', phase: 'ask', now: 'Asking which aisle order you shop in' });
    add('one-asking', [g], [{ ...ask(g.title, g.target, 'Which order do you walk the shop in: produce first, or the back wall?'), conversation: g.id }], { mode: 'ask', focus: g.id });
  }

  add('focus-three', [
    chat({ title: 'Plan the slow day in Kyoto', target: 'Trips/Kyoto Trip.mrbl', phase: 'work', now: 'Placing the tea house', glance: kyoto(), moved: 0.2 }),
    chat({ title: 'Fix the sync tests', target: 'Code/Sync.mrbl', phase: 'work', now: 'Running the sync suite', glance: tests, moved: 1 }),
    chat({ title: 'Draft the lab talk', target: 'Talks/Lab Talk.mrbl', phase: 'work', now: 'Drawing the results chart', glance: deck, moved: 2 }),
  ], [], { mode: 'focus' });

  {
    const g = chat({ title: 'Tidy the grocery list', target: 'Home/Groceries.mrbl', phase: 'ask', now: 'Asking which aisle order you shop in' });
    add('ask-and-work', [
      g,
      chat({ title: 'Plan the slow day in Kyoto', target: 'Trips/Kyoto Trip.mrbl', phase: 'work', now: 'Placing the tea house', glance: kyoto() }),
      chat({ title: 'Fix the sync tests', target: 'Code/Sync.mrbl', phase: 'work', glance: tests }),
      chat({ title: 'Pull quotes from chapter two', target: 'Reading/Reading Notes.mrbl', phase: 'new', now: 'Three quotes, pages 41 to 52', finished: 12 }),
    ], [{ ...ask(g.title, g.target, 'Which order do you walk the shop in?'), conversation: g.id }], { mode: 'ask', focus: g.id });
  }

  {
    const a = chat({ title: 'Update the bike hire form', target: 'Home/Bike Hire.mrbl', phase: 'ask', now: 'Wants to run a command' });
    const b = chat({ title: 'Book the ryokan', target: 'Trips/Kyoto Trip.mrbl', phase: 'ask', now: 'Asking about dates' });
    add('two-asking', [
      a, b,
      chat({ title: 'Fix the sync tests', target: 'Code/Sync.mrbl', phase: 'work', glance: tests }),
      chat({ title: 'Write the release notes', target: 'Code/Release.mrbl', phase: 'work', glance: steps }),
    ], [
      { conversation: a.id, request: { tool: 'Bash', input: { command: 'npm install' } } },
      { ...ask(b.title, b.target, 'Do the 9th to the 12th of April still work?'), conversation: b.id },
    ], { mode: 'ask' });
  }

  add('many', [
    chat({ title: 'Plan the slow day in Kyoto', target: 'Trips/Kyoto Trip.mrbl', phase: 'work', glance: kyoto(), moved: 0.1 }),
    chat({ title: 'Fix the sync tests', target: 'Code/Sync.mrbl', phase: 'work', glance: tests }),
    chat({ title: 'Draft the lab talk', target: 'Talks/Lab Talk.mrbl', phase: 'work', glance: deck }),
    chat({ title: 'Write the release notes', target: 'Code/Release.mrbl', phase: 'work', glance: steps }),
    chat({ title: 'Sort the photo folders', target: 'Home/Photos.mrbl', phase: 'work', now: 'Looking through 2019' }),
    chat({ title: 'Compare three standing desks', target: 'Home/Desk.mrbl', phase: 'work', now: 'Reading reviews' }),
    chat({ title: 'Pull quotes from chapter two', target: 'Reading/Reading Notes.mrbl', phase: 'new', now: 'Three quotes, pages 41 to 52' }),
  ], [], { mode: 'many' });

  add('review', [
    chat({ title: 'Pull quotes from chapter two', target: 'Reading/Reading Notes.mrbl', phase: 'new', now: 'Three quotes, pages 41 to 52', finished: 8 }),
    chat({ title: 'Plan the slow day in Kyoto', target: 'Trips/Kyoto Trip.mrbl', phase: 'new', now: 'April 10 is planned, tea at four', glance: kyoto('done'), finished: 30 }),
    chat({ title: 'Fix the sync tests', target: 'Code/Sync.mrbl', phase: 'fail', now: 'The upload test timed out', outcome: 'failed', finished: 45 }),
  ], [], { mode: 'review' });

  add('wrap', [
    chat({ title: 'Plan the slow day in Kyoto', target: 'Trips/Kyoto Trip.mrbl', phase: 'done', now: 'April 10 is planned', finished: 6 }),
    chat({ title: 'Tidy the grocery list', target: 'Home/Groceries.mrbl', phase: 'done', now: 'Sorted by aisle', finished: 40 }),
  ], [], { mode: 'wrap' });

  add('long-words', [
    chat({ title: 'Rewrite the whole onboarding flow so that a first-time person never sees an empty screen', target: 'Product/Design Notes/Onboarding and First Run Experience.mrbl', phase: 'work', now: 'Reading every screen of the first-run flow and noting each empty state with what it should say instead', glance: { title: 'Every empty state in the first run, with what each should say', now: 'The welcome screen’s empty list, which now says what to make first', done: 7, of: 19, rows: [{ t: 'The sign-in screen when the passphrase is wrong twice in a row', s: 'done' }, { t: 'The welcome screen with no documents yet and no folders', s: 'now' }, { t: 'The agents tab before any conversation has ever been started', s: 'next' }] } }),
    chat({ title: 'Reconcile the November receipts against the card statement line by line', target: 'Money/Receipts/November Receipts and Statement.mrbl', phase: 'work', now: 'Matching the forty-one receipts to their lines on the statement', glance: { done: 28, of: 41 } }),
  ], [], { mode: 'focus' });

  add('old-unread-left-off', [
    chat({ title: 'An old finished chat', target: 'Home/Old.mrbl', phase: 'new', finished: 60 * 30 }),
    chat({ title: 'A chat read two days ago', target: 'Home/Older.mrbl', phase: 'done', finished: 60 * 48 }),
  ], [], { mode: 'quiet' });

  return list;
}

/** A day's page, as server/day.js reads one. */
export function sampleDay() {
  return {
    path: 'Days/today',
    date: '2026-12-04',
    title: 'The lab talk, then a quiet evening',
    greeting: 'Good morning.',
    summary: 'A Friday with the lab talk at 3:30 and the reading group at 5. The Kyoto plan is nearly done.',
    focus: [
      { id: 'r1', key: 'talk-slides', title: 'Finish the results slide before the lab talk', done: false },
      { id: 'r2', key: 'ryokan', title: 'Answer the ryokan about April dates', done: false },
      { id: 'r3', key: 'review-pr', title: 'Review the sync pull request', done: true },
    ],
    todos: [
      { id: 'r4', key: 'library', title: 'Return the two library books', done: false },
      { id: 'r5', key: 'dentist', title: 'Call the dentist to move Tuesday', done: false },
    ],
    hours: [
      { day: 'Today', items: [{ time: '10am', what: 'Stand-up' }, { time: '1pm', what: 'Lunch with Ana' }, { time: '3:30pm', what: 'Lab talk' }, { time: '5pm', what: 'Reading group' }] },
      { day: 'Tomorrow', items: [{ time: '9am', what: 'Farmers market' }, { time: '12pm', what: 'Call home' }] },
    ],
    brief: {
      weather: { city: 'San Diego', unit: 'F', now: 64, feels: 63, label: 'Partly cloudy', sky: 'partly-cloudy', hi: 68, lo: 54, rain: 10, days: [{ date: '2026-12-05', hi: 66, lo: 52, label: 'Showers', sky: 'rain', rain: 60 }] },
      ahead: [{ date: '2026-12-06', label: 'Fellowship forms due' }, { date: '2026-12-08', label: 'Dentist, 2:30pm' }, { date: '2026-12-11', label: 'Kyoto deposit due' }],
      front: [{ kicker: 'Overnight', head: 'The sync tests pass on every phone but one', dek: '' }],
    },
    modified: NOW - 8 * 3600_000,
  };
}

/** The projects a phone last compiled. */
export function sampleProjects() {
  return { at: NOW - 3 * 3600_000, items: [
    { t: 'Kyoto trip', state: 'moving', f: 0.8, next: 'Book the ryokan' },
    { t: 'Lab talk', state: 'needs-you', f: 0.6, next: 'Finish the results slide' },
    { t: 'Sync app', state: 'waiting', f: 0.45 },
  ] };
}

/** Moments across the day, in San Diego, minutes after midnight. */
export const DRIVE_TIMES = [
  { name: 'morning', at: 7 * 60 + 40 },
  { name: 'midday', at: 12 * 60 + 10 },
  { name: 'before-talk', at: 15 * 60 + 5 },
  { name: 'evening', at: 19 * 60 + 30 },
  { name: 'night', at: 23 * 60 + 20 },
];

/** Unix ms of minutes after midnight on 4 December in San Diego (PST, UTC-8). */
export const sanDiego = (minutes) => Date.UTC(2026, 11, 4, 8, 0, 0) + minutes * min;
