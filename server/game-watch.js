// A followed team's game on the phone's Lock Screen and in its Dynamic
// Island: the score, the clock, the ball on the field, the play that just
// happened and who made it.
//
// The drive follows one NFL team (`.marble/games.json`, set from the app's
// Settings or POST /drive/glance/game). It looks at ESPN's public scoreboard
// every ten minutes; from half an hour before kickoff until the game ends it
// looks every twelve seconds, reads the game into the app's
// `GameActivityAttributes` and its `ContentState`
// (ios/Marble/Glance/GameActivity.swift), key for key, and, when that state
// changes, pushes it to every Live Activity the phone started for the game
// (server/live-activities.js, kind `game`). A score, a turnover, the end of
// a half and the final go at high priority with an alert that lights the
// screen; every other play goes at low priority, the newest winning. With a
// start token from the phone the drive starts the activity itself when the
// game is about to begin, once per game.
//
// What changes per play is small (the state stays well under Apple's 4 KB);
// what does not (names, colours, the pictures) is the activity's attributes
// and the `assets` the app fetches once when it sees the game coming:
// both teams' logos and every rostered player's headshot, so the Lock
// Screen can show the face of whoever made the play with the app closed.

import fsp from 'node:fs/promises';
import path from 'node:path';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';
const IDLE_MS = 10 * 60_000;
const LIVE_MS = 12_000;
/** How long before kickoff the game counts as on. */
const LEAD_MS = 30 * 60_000;
/** How long a final stays the game the phone is shown. */
const AFTER_MS = 90 * 60_000;

/** The NFL's teams as the app's picker offers them (abbreviation, name). */
export const NFL_TEAMS = [
  ['ARI', 'Cardinals'], ['ATL', 'Falcons'], ['BAL', 'Ravens'], ['BUF', 'Bills'],
  ['CAR', 'Panthers'], ['CHI', 'Bears'], ['CIN', 'Bengals'], ['CLE', 'Browns'],
  ['DAL', 'Cowboys'], ['DEN', 'Broncos'], ['DET', 'Lions'], ['GB', 'Packers'],
  ['HOU', 'Texans'], ['IND', 'Colts'], ['JAX', 'Jaguars'], ['KC', 'Chiefs'],
  ['LV', 'Raiders'], ['LAC', 'Chargers'], ['LAR', 'Rams'], ['MIA', 'Dolphins'],
  ['MIN', 'Vikings'], ['NE', 'Patriots'], ['NO', 'Saints'], ['NYG', 'Giants'],
  ['NYJ', 'Jets'], ['PHI', 'Eagles'], ['PIT', 'Steelers'], ['SF', '49ers'],
  ['SEA', 'Seahawks'], ['TB', 'Buccaneers'], ['TEN', 'Titans'], ['WSH', 'Commanders'],
];
const TEAM_SET = new Set(NFL_TEAMS.map(([abbr]) => abbr));

const ORDINAL = ['', '1st', '2nd', '3rd', '4th'];

/** ESPN's play text, without the formation in front or the tacklers after. */
export function tidyPlay(text) {
  let t = String(text ?? '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(\((?:No Huddle,? ?)?(?:Shotgun|Pistol|No Huddle|Run formation|Punt formation|Field Goal formation|Kick formation)[^)]*\)\s*)+/i, '');
  const NAME = "[A-Z][a-z]*\\.\\s?[A-Z][A-Za-z'-]+(?:\\s(?:Jr|Sr|II|III)\\.?)?";
  t = t.replace(new RegExp(`\\b${NAME} reported in as eligible\\.\\s*`, 'g'), '');
  t = t.replace(new RegExp(`,?\\s*Center-${NAME}(?:,\\s*Holder-${NAME})?\\.?`, 'g'), '.');
  // "…16 yards.PENALTY on…": a sentence run on.
  t = t.replace(/\.(?=[A-Z]{2})/g, '. ');
  t = t.replace(/\s*\[[^\]]*\]/g, '');
  // Tacklers: "(A.Phillips; A.Reese)" closing a sentence.
  t = t.replace(/\s*\((?:[A-Z][A-Za-z'.-]*\.?[A-Za-z'.-]*(?:[;,]\s*)?)+\)(?=\.|\s|$)/g, '');
  t = t.replace(/\s*\.\s*\./g, '.').replace(/\s{2,}/g, ' ').trim();
  return t.length > 150 ? `${t.slice(0, 147).trimEnd()}…` : t;
}

/** What kind of play it was, for its tag: td, fg, safety, int, fumble, sack, big, pen, or none. */
export function playKind(play) {
  const type = String(play?.type?.text ?? play?.type ?? '').toLowerCase();
  const text = String(play?.text ?? '').toLowerCase();
  if (/touchdown/.test(type) || /touchdown/.test(text)) return 'td';
  if (/field goal good/.test(type) || /field goal is good/.test(text)) return 'fg';
  if (/safety/.test(type)) return 'safety';
  if (/interception/.test(type) || /intercepted/.test(text)) return 'int';
  if (/fumble recovery \(opponent\)/.test(type) || (/fumble/.test(text) && /recovered by/.test(text))) return 'fumble';
  if (/blocked/.test(type) || /field goal missed/.test(type) || /is no good/.test(text)) return 'miss';
  if (/sack/.test(type)) return 'sack';
  if (/penalty/.test(type)) return 'pen';
  const gain = Number(play?.statYardage);
  if (Number.isFinite(gain) && gain >= 20 && !/kickoff|punt/.test(type)) return 'big';
  return '';
}

/** Plays that say nothing about the game: a timeout, the end of a quarter, two-minute warning. */
const quiet = (play) => /timeout|end period|end of|two-minute|two minute|coin toss|end quarter/i.test(`${play?.type?.text ?? ''} ${play?.text ?? ''}`);

const hex = (c) => (typeof c === 'string' && /^[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null);
const int = (n) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v) : 0;
};

/** One side's fixed facts, for the activity's attributes. */
function teamOf(competitor) {
  const t = competitor?.team ?? {};
  return {
    id: String(t.id ?? ''),
    abbr: String(t.abbreviation ?? '?'),
    name: String(t.shortDisplayName ?? t.name ?? t.abbreviation ?? ''),
    color: hex(t.color) ?? '555555',
    alt: hex(t.alternateColor) ?? 'cccccc',
  };
}

/** The followed team's game in a scoreboard, if this week has one. */
export function findGame(scoreboard, team) {
  for (const event of scoreboard?.events ?? []) {
    const comp = event.competitions?.[0];
    if (comp?.competitors?.some((c) => c.team?.abbreviation === team)) return event;
  }
  return null;
}

/** The activity's fixed attributes for a game. */
export function attributesOf(event, follow) {
  const comp = event.competitions[0];
  const away = comp.competitors.find((c) => c.homeAway === 'away') ?? comp.competitors[0];
  const home = comp.competitors.find((c) => c.homeAway === 'home') ?? comp.competitors[1];
  const tv = comp.broadcasts?.flatMap((b) => b.names ?? [])?.[0] ?? null;
  return {
    league: 'nfl',
    event: String(event.id),
    away: teamOf(away),
    home: teamOf(home),
    follow,
    kickoff: Math.floor(Date.parse(event.date) / 1000) || 0,
    ...(tv ? { tv: String(tv).slice(0, 24) } : {}),
    ...(comp.venue?.fullName ? { venue: String(comp.venue.fullName).slice(0, 40) } : {}),
  };
}

/** Yards from the away team's goal line (the field is drawn with the away
 *  team's end zone on the left), from ESPN's yard line, which counts from
 *  the home team's goal. */
const fromLeft = (yardLine) => (Number.isFinite(Number(yardLine)) && yardLine !== null ? Math.max(0, Math.min(100, 100 - Number(yardLine))) : null);

/** Who made the play: up to two people, the passer and the catcher, say. */
function peopleOf(play) {
  const list = Array.isArray(play?.athletesInvolved) ? play.athletesInvolved : [];
  return list.slice(0, 2).map((a) => ({
    id: String(a.id),
    n: String(a.shortName ?? a.displayName ?? '').slice(0, 24),
    ...(a.team?.id ? { t: String(a.team.id) } : {}),
  })).filter((p) => p.id);
}

/**
 * The activity's state for a game at this moment. `previous` is the state
 * pushed last, so a quiet play (a timeout) keeps the last real play shown.
 */
export function stateOf(event, attributes, { previous = null, now = Date.now() } = {}) {
  const comp = event.competitions[0];
  const status = event.status ?? comp.status ?? {};
  const type = status.type ?? {};
  const away = comp.competitors.find((c) => c.homeAway === 'away') ?? comp.competitors[0];
  const home = comp.competitors.find((c) => c.homeAway === 'home') ?? comp.competitors[1];
  const s = comp.situation ?? {};
  const period = int(status.period);
  let phase = type.state === 'in' ? 'in' : type.state === 'post' ? 'post' : 'pre';
  if (phase === 'in' && /half/i.test(type.name ?? type.description ?? '')) phase = 'half';
  const clock = String(status.displayClock ?? '0:00');

  let detail;
  if (phase === 'pre') detail = String(type.shortDetail ?? 'Kickoff soon');
  else if (phase === 'half') detail = 'Halftime';
  else if (phase === 'post') detail = period > 4 ? 'Final/OT' : 'Final';
  else if (/end of/i.test(type.detail ?? '')) detail = `End of ${period > 4 ? 'OT' : `Q${period}`}`;
  else detail = `${period > 4 ? 'OT' : `Q${period}`} ${clock}`;

  const side = (c, timeouts) => ({
    score: int(c?.score),
    ...(Number.isFinite(Number(timeouts)) ? { to: int(timeouts) } : {}),
    ...(c?.records?.[0]?.summary ? { rec: String(c.records[0].summary) } : {}),
  });

  const state = {
    phase,
    period,
    clock,
    detail,
    away: side(away, s.awayTimeouts),
    home: side(home, s.homeTimeouts),
    at: Math.floor(now / 1000),
  };

  if (phase === 'in') {
    const possId = s.possession ? String(s.possession) : null;
    const poss = possId === attributes.away.id ? 'away' : possId === attributes.home.id ? 'home' : null;
    if (poss) state.poss = poss;
    const ball = fromLeft(s.yardLine);
    if (ball !== null && poss) {
      state.ball = ball;
      const dist = Number(s.distance);
      if (Number(s.down) > 0 && Number.isFinite(dist) && dist > 0) {
        const toward = poss === 'away' ? 1 : -1;
        state.first = Math.max(0, Math.min(100, ball + toward * dist));
        const goal = poss === 'away' ? 100 - ball : ball;
        state.down = `${ORDINAL[Number(s.down)] ?? ''} & ${dist >= goal ? 'Goal' : dist}`;
      }
      const drive = fromLeft(s.lastPlay?.drive?.start?.yardLine);
      if (drive !== null && s.lastPlay?.team?.id === possId) state.drive = drive;
    }
    if (s.possessionText) state.spot = String(s.possessionText).slice(0, 12);
    if (s.isRedZone) state.red = true;
  }

  // The play the screen shows: the newest one that says something. The try
  // after a touchdown ("(Dominic Zvada Kick)") belongs to the touchdown.
  const last = s.lastPlay;
  const conversion = last?.text && /^\([^()]*\)\.?$/.test(String(last.text).trim());
  if (conversion && previous?.play) {
    const gained = Math.max(int(away?.score) - (previous.away?.score ?? 0), int(home?.score) - (previous.home?.score ?? 0));
    const base = previous.play.text.replace(/\s*(Extra point|Two-point try) good\.$/, '');
    state.play = { ...previous.play, text: gained === 1 ? `${base} Extra point good.` : gained === 2 ? `${base} Two-point try good.` : previous.play.text };
  } else if (last?.text && !conversion && !quiet(last)) {
    const teamId = last.team?.id ? String(last.team.id) : null;
    state.play = {
      text: tidyPlay(last.text),
      kind: playKind(last),
      ...(teamId === attributes.away.id ? { side: 'away' } : teamId === attributes.home.id ? { side: 'home' } : {}),
      ...(Number.isFinite(Number(last.statYardage)) && last.statYardage !== 0 ? { yds: int(last.statYardage) } : {}),
      who: peopleOf(last),
      id: String(last.id ?? ''),
    };
  } else if (previous?.play && phase !== 'pre') {
    state.play = previous.play;
  }
  if (phase === 'post') {
    const a = state.away.score;
    const h = state.home.score;
    const winner = a === h ? null : a > h ? attributes.away : attributes.home;
    state.play = {
      text: winner ? `${winner.name} win ${Math.max(a, h)}–${Math.min(a, h)}` : `Tied ${a}–${h}`,
      kind: 'final',
      ...(winner ? { side: winner === attributes.away ? 'away' : 'home' } : {}),
      who: [],
      id: 'final',
    };
  }

  const p = s.lastPlay?.probability;
  if (phase === 'in' && Number.isFinite(p?.awayWinPercentage)) state.win = Math.round(p.awayWinPercentage * 100) / 100;
  else if (phase === 'in' && previous?.win !== undefined) state.win = previous.win;
  return state;
}

/**
 * Whether a change between two states is worth waking the phone for: news
 * goes at high priority (`urgent`), and a score, a turnover or the final
 * also lights the screen (`alert`). The try after a touchdown is urgent
 * (the score moved) but says nothing new.
 */
export function newsOf(before, after, attributes) {
  if (!before) return null;
  const name = (side) => attributes[side]?.name ?? side;
  const line = `${attributes.away.abbr} ${after.away.score}, ${attributes.home.abbr} ${after.home.score}`;
  if (after.phase === 'post' && before.phase !== 'post') {
    return { title: after.play?.text ?? 'Final', body: `Final: ${line}`, urgent: true, alert: true };
  }
  const da = after.away.score - before.away.score;
  const dh = after.home.score - before.home.score;
  if (da || dh) {
    const side = da > dh ? 'away' : 'home';
    const gained = Math.max(da, dh);
    const kind = after.play?.kind;
    const conversion = (gained === 1 || gained === 2) && before.play?.kind === 'td' && after.play?.id === before.play?.id;
    const what = { td: 'Touchdown', fg: 'Field goal', safety: 'Safety' }[kind] ?? 'Score';
    return { title: `${what} ${name(side)}`, body: `${after.play?.text ?? ''}${after.play?.text ? ' · ' : ''}${line}`.slice(0, 160), urgent: true, alert: !conversion };
  }
  if (after.play && after.play.id !== before.play?.id && (after.play.kind === 'int' || after.play.kind === 'fumble')) {
    const side = after.play.side === 'away' ? 'home' : after.play.side === 'home' ? 'away' : null;
    return { title: `${after.play.kind === 'int' ? 'Interception' : 'Fumble'}${side ? `, ${name(side)} ball` : ''}`, body: after.play.text.slice(0, 160), urgent: true, alert: true };
  }
  if (after.phase !== before.phase || after.period !== before.period) return { title: after.detail, body: line, urgent: true, alert: false };
  return null;
}

/** Logos (dark-background versions) and every rostered player's face, for
 *  the app to keep where its widgets can read them. */
export function assetsOf(attributes, rosters = []) {
  const logo = (abbr) => `https://a.espncdn.com/combiner/i?img=/i/teamlogos/nfl/500-dark/${abbr.toLowerCase()}.png&w=120&h=120`;
  const people = {};
  for (const roster of rosters) {
    for (const group of roster?.athletes ?? []) {
      if (!['offense', 'defense', 'specialTeam'].includes(group.position)) continue;
      for (const a of group.items ?? []) {
        if (!a?.id || !a.headshot?.href) continue;
        const img = String(a.headshot.href).replace(/^https:\/\/a\.espncdn\.com/, '');
        people[String(a.id)] = `https://a.espncdn.com/combiner/i?img=${img}&w=132&h=96&scale=crop`;
      }
    }
  }
  return {
    logos: { [attributes.away.abbr]: logo(attributes.away.abbr), [attributes.home.abbr]: logo(attributes.home.abbr) },
    people,
  };
}

/**
 * Keeps the followed team's game current and on the phone.
 * `live` is server/live-activities.js; `fetchJson(url)` reads ESPN.
 */
export function createGameWatch({ dir, live = null, log = console, now = Date.now, fetchJson = defaultFetch, idleMs = IDLE_MS, liveMs = LIVE_MS } = {}) {
  const file = path.join(dir, 'games.json');
  let config = null;
  let current = null; // { attributes, state, assets, live }
  let timer = null;
  let stopped = false;
  let running = null;

  const load = async () => {
    if (config) return config;
    try {
      config = JSON.parse(await fsp.readFile(file, 'utf8'));
    } catch {
      config = {};
    }
    config.follow = TEAM_SET.has(config.follow) ? config.follow : null;
    config.started = config.started && typeof config.started === 'object' ? config.started : {};
    return config;
  };
  const save = async () => {
    await fsp.mkdir(dir, { recursive: true });
    // Games started long ago need no remembering.
    const cutoff = now() / 1000 - 3 * 86400;
    for (const [id, at] of Object.entries(config.started)) if (at < cutoff) delete config.started[id];
    await fsp.writeFile(file, `${JSON.stringify({ follow: config.follow, started: config.started }, null, 2)}\n`);
  };

  const rosterCache = new Map(); // team id → { at, roster }
  async function roster(teamId) {
    const hit = rosterCache.get(teamId);
    if (hit && now() - hit.at < 12 * 3600_000) return hit.roster;
    try {
      const r = await fetchJson(`${ESPN}/teams/${teamId}/roster`);
      rosterCache.set(teamId, { at: now(), roster: r });
      return r;
    } catch (err) {
      log.error?.(`[game] roster ${teamId}: ${err.message}`);
      return hit?.roster ?? null;
    }
  }

  /** On from half an hour before kickoff until an hour and a half after the final. */
  function isOn(attributes, state) {
    if (state.phase === 'in' || state.phase === 'half') return true;
    if (state.phase === 'pre') return attributes.kickoff * 1000 - now() <= LEAD_MS;
    return current?.endedAt ? now() - current.endedAt < AFTER_MS : true;
  }

  async function look() {
    const cfg = await load();
    if (!cfg.follow) {
      current = null;
      return idleMs;
    }
    let board;
    try {
      board = await fetchJson(`${ESPN}/scoreboard`);
    } catch (err) {
      log.error?.(`[game] scoreboard: ${err.message}`);
      return current?.live ? liveMs : idleMs;
    }
    const event = findGame(board, cfg.follow);
    if (!event) {
      current = null;
      return idleMs;
    }
    const attributes = attributesOf(event, cfg.follow);
    const same = current?.attributes.event === attributes.event;
    const previous = same ? current.state : null;
    const state = stateOf(event, attributes, { previous, now: now() });
    if (!same) {
      const rosters = await Promise.all([roster(attributes.away.id), roster(attributes.home.id)]);
      current = { attributes, state, assets: assetsOf(attributes, rosters), live: false, endedAt: null };
    }
    if (state.phase === 'post' && !current.endedAt) current.endedAt = now();
    current.attributes = attributes;
    const on = isOn(attributes, state);
    const changed = !previous || JSON.stringify({ ...previous, at: 0 }) !== JSON.stringify({ ...state, at: 0 });
    current.state = state;
    current.live = on;
    if (on && live?.pushing) await push(attributes, previous, state, changed);
    if (state.phase === 'pre' && !on) return Math.min(idleMs, Math.max(liveMs, attributes.kickoff * 1000 - LEAD_MS - now()));
    return on && state.phase !== 'post' ? liveMs : idleMs;
  }

  async function push(attributes, previous, state, changed) {
    const cfg = await load();
    const event = attributes.event;
    if (!cfg.started[event] && state.phase !== 'post' && !(await live.hasGame(event))) {
      cfg.started[event] = Math.floor(now() / 1000);
      await save();
      await live.startGame(attributes, state, {
        title: `${attributes.away.name} at ${attributes.home.name}`,
        body: state.phase === 'pre' ? 'Kickoff soon' : state.detail,
      });
      return;
    }
    if (!changed) return;
    const news = newsOf(previous, state, attributes);
    if (state.phase === 'post') {
      await live.endGame(event, state, news);
      return;
    }
    await live.updateGame(event, state, { urgent: Boolean(news?.urgent), alert: news?.alert ? news : null });
  }

  function schedule(ms) {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(tick, ms);
    timer.unref?.();
  }

  async function tick() {
    if (running) return running;
    running = (async () => {
      let next = idleMs;
      try {
        next = await look();
      } catch (err) {
        log.error?.(`[game] ${err.message}`);
      }
      running = null;
      schedule(next);
    })();
    return running;
  }

  return {
    start() {
      stopped = false;
      schedule(5_000);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
    /** One look now (tests, and after the follow changes). */
    tick,
    async follow() {
      return (await load()).follow;
    },
    async setFollow(team) {
      const cfg = await load();
      const next = team === null || team === '' ? null : String(team).toUpperCase();
      if (next !== null && !TEAM_SET.has(next)) throw new Error('not an NFL team');
      if (cfg.follow !== next) current = null;
      cfg.follow = next;
      await save();
      tick().catch(() => {});
      return { follow: next };
    },
    /** What the app reads: the team followed, the teams it can follow, and its game. */
    async answer() {
      const cfg = await load();
      if (cfg.follow && !current) await tick();
      return {
        follow: cfg.follow,
        teams: NFL_TEAMS.map(([abbr, name]) => ({ abbr, name })),
        game: current ? { attributes: current.attributes, state: current.state, assets: current.assets, live: current.live } : null,
        pushing: Boolean(live?.pushing),
      };
    },
  };
}

async function defaultFetch(url) {
  const r = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).pathname}`);
  return r.json();
}
