// worker/src/door/directory.js
// The Directory: people, their sign-in methods, invites, drives, sessions and
// the audit log, in one Durable Object (docs/superpowers/specs/
// 2026-10-10-accounts-and-sign-in-design.md, "The account model").
//
// One object for the whole service, so a drive name or the last use of an
// invite is decided in one place. Every change runs under one lock, in order,
// so two tabs racing for the same thing get one yes and one no. Secrets are
// kept as SHA-256 hashes: invite codes and session ids are long and random,
// so a slow hash would add nothing. Nothing secret goes into an audit line.
//
// JSON over fetch, like the Lease. The Worker is its only caller; the admin
// routes are reached from outside only through apex.js, behind a token.

import { keepNames, nameProblem } from './names.js';
import { randomId, sha256Hex } from './tokens.js';

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_DAYS = 30;
const NONCE_MS = 2 * 60 * 1000;
const AUDIT_DAYS = 180;
export const DEFAULT_MAX_DRIVES = 10;
export const STEPS = ['machine', 'install', 'check'];
// Starter credit (worker/src/credit.js): what a drive may spend on the owner's
// Anthropic key before it is asked to connect its own Claude. One number, in
// dollars; an invite or a drive can carry its own.
export const DEFAULT_CREDIT_USD = 5;
const MAX_CREDIT_USD = 1000;
const MICROS = 1_000_000;
const CREDIT_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
// A drive handed a spare (docs/ACCOUNTS.md, "The spare drive") has two steps
// instead: its settings written, then its host started with them.
export const SPARE_STEPS = ['name', 'start'];
// A spare's sprite: d-spare-<hex>. No drive name can give that (names.js).
export const SPARE_SPRITE = /^d-spare-[0-9a-f]{6,16}$/;
// Where a drive can live: a sprite of its own on Fly, or the PC host, where
// marble-host runs every drive behind one tunnel (worker/src/pc-host.js).
// A record with no `home` is on Fly, as every drive was before.
export const PCHOST = 'pchost';
const HOMES = new Set(['fly', PCHOST]);
// The probe study (docs/ACCOUNTS.md, "The study"). An invite can carry the
// cohort `study`; its person answers the consent screen before naming a
// drive, and a drive made on the PC host after a yes carries the cohort too,
// which is what marble-host turns the study's settings on by. A drive on Fly
// carries none, because the study runs only on the PC.
export const STUDY = 'study';
const CHOICES = new Set(['given', 'declined']);
// A consent form's version reaches a drive's settings as
// MARBLE_CONSENT=<version>@<at>, so it is a short token: no @, space or quote.
export const CONSENT_VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
// How a drive ends: `removing` when Bryan removes it, `deleting` when its
// owner asks, then `removed` once marble-host has taken it off the PC. The
// record stays, so the name is never given out again and an old link never
// opens a stranger's drive. The edge answers all three itself (router.js).
export const GONE = new Set(['removing', 'deleting', 'removed']);
// What marble-host tells the door about a drive (POST /_door/events), for the
// sign-up timeline and the Console's Activity view. The first two happen
// once, so a second report of either is not logged again.
export const EVENTS = new Set(['agent-connected', 'first-document', 'drive-updated', 'drive-restarted']);
const ONCE = new Set(['agent-connected', 'first-document']);
// An event's detail is a few states and counts (a release, a provider, a
// number), never what someone wrote: a word with no spaces, a number, or
// true/false, so a document's title or a prompt can't ride along.
const DETAIL_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const DETAIL_WORD = /^[A-Za-z0-9._:@/+-]{0,80}$/;
const DETAIL_MAX = 8;

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

class Refusal extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const refuse = (status, message, extra) => {
  throw new Refusal(status, message, extra);
};

const str = (value, max = 200) => (typeof value === 'string' ? value.slice(0, max) : '');

/** A credit amount in dollars, refused unless it is 0 to MAX_CREDIT_USD. */
function creditDollars(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > MAX_CREDIT_USD) refuse(400, `Credit is a number of dollars from 0 to ${MAX_CREDIT_USD}.`);
  return Math.round(n * 100) / 100;
}

/** An event's detail as it is logged, or a refusal that says what fits. */
function eventDetail(detail) {
  if (detail === undefined || detail === null) return {};
  if (typeof detail !== 'object' || Array.isArray(detail)) refuse(400, 'detail is an object of a few short values.');
  const entries = Object.entries(detail);
  if (entries.length > DETAIL_MAX) refuse(400, `detail has at most ${DETAIL_MAX} values.`);
  const out = {};
  for (const [key, value] of entries) {
    if (!DETAIL_KEY.test(key)) refuse(400, 'Each key in detail is a short name: letters, digits, - and _.');
    const fits = value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && DETAIL_WORD.test(value));
    if (!fits) refuse(400, `detail.${key} is a number, true or false, or one word with no spaces (a release, a provider, a state).`);
    out[key] = value;
  }
  return out;
}

/** Why a drive that is ending refuses anything else. */
const goneWhy = (d) => (d.state === 'removed' ? `${d.name} has been removed.` : d.state === 'deleting' ? `${d.name} is being deleted.` : `${d.name} is being removed.`);

export class DirectoryCore {
  constructor(storage, { now = () => Date.now(), maxDrives = DEFAULT_MAX_DRIVES } = {}) {
    this.storage = storage;
    this.now = now;
    this.maxDrives = maxDrives;
    this.queue = Promise.resolve();
  }

  /** One change at a time, in the order they came. */
  exclusive(fn) {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  iso() {
    return new Date(this.now()).toISOString();
  }

  async audit(kind, { account = null, ip = null, detail = null } = {}) {
    const at = this.iso();
    await this.storage.put(`audit:${at}:${randomId(4)}`, { at, kind, account, ip: ip ? str(ip, 64) : null, detail });
  }

  // ------------------------------------------------------------- invites

  /** The invite a code names: `{ ok, hash, invite }`, or `{ ok: false, why }`
   *  with why one of unknown, spent, expired. */
  async inviteFor(code) {
    if (typeof code !== 'string' || !/^[0-9a-f]{16,64}$/.test(code)) return { ok: false, why: 'unknown' };
    return this.inviteByHash(await sha256Hex(code));
  }

  async inviteByHash(hash) {
    const invite = hash ? await this.storage.get(`invite:${hash}`) : null;
    if (!invite) return { ok: false, why: 'unknown' };
    if (invite.off || invite.uses <= 0) return { ok: false, why: 'spent', hash, invite };
    if (Date.parse(invite.expires) <= this.now()) return { ok: false, why: 'expired', hash, invite };
    if (invite.owner && (await this.storage.get('meta:owner'))) return { ok: false, why: 'spent', hash, invite };
    return { ok: true, hash, invite };
  }

  async makeInvite({ note = '', uses = 1, days = 14, drive = null, sprite = null, owner = false, credit = null, study = false } = {}) {
    return this.exclusive(async () => {
      if (owner && (await this.storage.get('meta:owner'))) refuse(409, 'There is already an owner.');
      // The study asks before a drive is named, so its invite makes a new one.
      if (study === true && (owner || drive)) refuse(400, 'A study invite makes a new drive: it can’t hand one over or make the owner.');
      if (drive) {
        const why = nameProblem(drive, { claiming: true });
        if (why) refuse(400, why);
      }
      const n = Math.floor(Number(uses));
      const d = Number(days);
      if (!(n >= 1 && n <= 100)) refuse(400, 'Uses is a whole number from 1 to 100.');
      if (!(d > 0 && d <= 365)) refuse(400, 'Days is a number from 1 to 365.');
      const cap = credit === null || credit === undefined || credit === '' ? null : creditDollars(credit);
      const code = randomId(16);
      const hash = await sha256Hex(code);
      const invite = {
        id: hash.slice(0, 8),
        note: str(note),
        uses: owner ? 1 : n,
        made: this.iso(),
        expires: new Date(this.now() + d * DAY).toISOString(),
        drive: drive || null,
        sprite: sprite ? str(sprite, 64) : null,
        owner: Boolean(owner),
        // The starter credit a drive made with this invite gets, in dollars;
        // null is the default (DEFAULT_CREDIT_USD).
        credit: cap,
        // `study` for the probe study's invites, null for every other.
        cohort: study === true ? STUDY : null,
      };
      await this.storage.put(`invite:${hash}`, invite);
      await this.audit('invite-made', { detail: { invite: invite.id, uses: invite.uses, drive: invite.drive, owner: invite.owner, cohort: invite.cohort } });
      return { code, invite };
    });
  }

  async listInvites() {
    const all = await this.storage.list({ prefix: 'invite:' });
    return [...all.values()].sort((a, b) => a.made.localeCompare(b.made));
  }

  // ------------------------------------------------------------- people

  view(acct) {
    if (!acct) return null;
    return {
      id: acct.id,
      name: acct.name,
      email: acct.email,
      role: acct.role,
      state: acct.state,
      drives: acct.drives ?? [],
      methods: (acct.methods ?? []).map((m) => ({ provider: m.provider, email: m.email })),
      created: acct.created,
      study: this.studyView(acct),
    };
  }

  /** The account's answer on the consent screen and what it did after:
   *  `{ consent: { version, at, choice } | null, withdrawn, deleteAsked }`. */
  studyView(acct) {
    const s = acct?.study ?? {};
    return { consent: s.consent ?? null, withdrawn: s.withdrawn ?? null, deleteAsked: s.deleteAsked ?? null };
  }

  /** What this account may do next, for the apex to route on. `studyInvite`
   *  is a live study invite with a drive still to make, and `askConsent` that
   *  its consent screen has not been answered: until it is, no drive. */
  async standing(acct) {
    const held = acct.held ? await this.inviteByHash(acct.held) : null;
    const claim = held?.ok && held.invite.drive ? held.invite.drive : null;
    const mayMake =
      acct.state === 'active' &&
      (acct.role === 'owner' || (acct.drives ?? []).length === 0) &&
      Boolean(acct.role === 'owner' || acct.approved || (held?.ok && !held.invite.drive));
    const studyInvite = Boolean(mayMake && held?.ok && held.invite.cohort === STUDY);
    return { claim, mayMake, studyInvite, askConsent: studyInvite && !acct.study?.consent };
  }

  async accountView(id) {
    const acct = id ? await this.storage.get(`acct:${id}`) : null;
    if (!acct) return null;
    return { ...this.view(acct), ...(await this.standing(acct)) };
  }

  async identity({ provider, subject, email, name, invite, ip }) {
    if (!['google', 'github'].includes(provider) || typeof subject !== 'string' || !subject) refuse(400, 'provider and subject are required');
    return this.exclusive(async () => {
      const identKey = `ident:${provider}:${subject}`;
      const known = await this.storage.get(identKey);
      if (known) {
        const acct = await this.storage.get(`acct:${known}`);
        if (!acct) refuse(500, 'that sign-in names an account that is gone');
        acct.seen = this.iso();
        // A signed-in person who opens another invite keeps it for their next
        // step: a claim invite for a drive, or a first drive. One they held
        // that has lapsed or been used up gives way to it, as Bryan's second
        // invite to someone who let the first run out. An answer they gave
        // its consent screen goes with it, since no drive was made from it:
        // the new invite asks for itself.
        const lapsed = acct.held ? !(await this.inviteByHash(acct.held)).ok : false;
        if (invite && (!acct.held || lapsed)) {
          const inv = await this.inviteFor(invite);
          const hasRoom = acct.role === 'owner' || (acct.drives ?? []).length === 0;
          if (inv.ok && !inv.invite.owner && (inv.invite.drive || hasRoom)) {
            if (lapsed && (acct.drives ?? []).length === 0) delete acct.study;
            acct.held = inv.hash;
            acct.invite = inv.invite.id;
          }
        }
        await this.storage.put(`acct:${acct.id}`, acct);
        await this.audit('signed-in', { account: acct.id, ip, detail: { provider } });
        return { state: acct.state === 'held' ? 'held' : 'active', account: { ...this.view(acct), ...(await this.standing(acct)) } };
      }

      const inv = invite ? await this.inviteFor(invite) : { ok: false, why: null };
      const reqId = await this.storage.get(`reqident:${provider}:${subject}`);
      const request = reqId ? await this.storage.get(`request:${reqId}`) : null;
      if (!inv.ok && request?.state !== 'approved') {
        return { state: request ? 'asked' : 'new-needs-invite', why: inv.why ?? null };
      }

      const id = randomId(8);
      const owner = Boolean(inv.ok && inv.invite.owner);
      const acct = {
        id,
        name: str(name) || str(email) || 'Someone',
        email: str(email),
        role: owner ? 'owner' : 'member',
        state: 'active',
        created: this.iso(),
        seen: this.iso(),
        drives: [],
        methods: [{ provider, subject, email: str(email), added: this.iso() }],
        held: inv.ok && !owner ? inv.hash : null,
        // The invite it came in on, by its id (never its code), for the
        // people list once the invite is spent and no longer held.
        invite: inv.ok ? inv.invite.id : null,
        approved: !inv.ok && request?.state === 'approved',
      };
      await this.storage.put(`acct:${id}`, acct);
      await this.storage.put(identKey, id);
      if (owner) {
        // The bootstrap invite is spent by making the owner: it makes no drive.
        await this.storage.put('meta:owner', id);
        await this.storage.put(`invite:${inv.hash}`, { ...inv.invite, uses: 0 });
      }
      if (request && !inv.ok) await this.storage.put(`request:${request.id}`, { ...request, state: 'used', account: id });
      await this.audit('account-made', { account: id, ip, detail: { provider, role: acct.role, invite: inv.ok ? inv.invite.id : null } });
      return { state: 'active', account: { ...this.view(acct), ...(await this.standing(acct)) } };
    });
  }

  async request({ provider, subject, email, name, ip }) {
    if (!['google', 'github'].includes(provider) || typeof subject !== 'string' || !subject) refuse(400, 'provider and subject are required');
    return this.exclusive(async () => {
      const key = `reqident:${provider}:${subject}`;
      const have = await this.storage.get(key);
      if (have) return { request: have, already: true };
      const id = randomId(6);
      await this.storage.put(`request:${id}`, { id, provider, subject, email: str(email), name: str(name), at: this.iso(), state: 'asked' });
      await this.storage.put(key, id);
      await this.audit('access-asked', { ip, detail: { request: id } });
      return { request: id, already: false };
    });
  }

  async listRequests() {
    const all = await this.storage.list({ prefix: 'request:' });
    return [...all.values()].filter((r) => r.state === 'asked').map(({ subject, ...r }) => r).sort((a, b) => a.at.localeCompare(b.at));
  }

  async approve({ request, account }) {
    return this.exclusive(async () => {
      if (request) {
        const r = await this.storage.get(`request:${request}`);
        if (!r) refuse(404, 'No such request.');
        await this.storage.put(`request:${request}`, { ...r, state: 'approved' });
        await this.audit('access-approved', { detail: { request } });
        return { ok: true };
      }
      const acct = account ? await this.storage.get(`acct:${account}`) : null;
      if (!acct) refuse(404, 'No such account.');
      await this.storage.put(`acct:${account}`, { ...acct, approved: true });
      await this.audit('access-approved', { account });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------- drives

  async liveDriveCount() {
    const all = await this.storage.list({ prefix: 'drive:' });
    return [...all.values()].filter((d) => d.state !== 'removed' && !d.claimed).length;
  }

  async claimDrive({ account, name, home = 'fly' }) {
    if (!HOMES.has(home)) refuse(400, 'home is fly or pchost');
    return this.exclusive(async () => {
      const acct = account ? await this.storage.get(`acct:${account}`) : null;
      if (!acct) refuse(404, 'No such account.');
      if (acct.state !== 'active') refuse(403, 'This account is on hold.');
      const held = acct.held ? await this.inviteByHash(acct.held) : null;

      if (held?.invite?.drive) {
        // A claim invite: it hands over a drive that already exists.
        if (!held.ok) refuse(410, held.why === 'expired' ? 'This invite has expired.' : 'This invite has been used.');
        const target = held.invite.drive;
        if (name && name !== target) refuse(400, `This invite is for ${target}.`);
        const existing = await this.storage.get(`drive:${target}`);
        if (existing?.owner && existing.owner !== acct.id) refuse(409, `${target} is taken.`);
        const drive = {
          name: target,
          owner: acct.id,
          sprite: held.invite.sprite ?? existing?.sprite ?? null,
          homes: existing?.homes ?? {},
          state: 'ready',
          claimed: true,
          created: existing?.created ?? this.iso(),
          steps: {},
        };
        await this.storage.put(`drive:${target}`, drive);
        await this.storage.put(`invite:${held.hash}`, { ...held.invite, uses: held.invite.uses - 1 });
        await this.storage.put(`acct:${acct.id}`, { ...acct, held: null, drives: [...new Set([...(acct.drives ?? []), target])] });
        await this.audit('drive-claimed', { account: acct.id, detail: { drive: target, invite: held.invite.id } });
        return { drive: this.driveView(drive) };
      }

      const why = nameProblem(name);
      if (why) refuse(400, why);
      if (acct.role !== 'owner' && (acct.drives ?? []).length >= 1) refuse(409, 'You already have a drive.');
      const may = acct.role === 'owner' || acct.approved || held?.ok;
      if (!may) refuse(403, held ? (held.why === 'expired' ? 'Your invite has expired.' : 'Your invite has been used.') : 'You need an invite to make a drive.');
      // A study invite's consent screen comes first, whichever way the drive
      // is asked for, so no study drive is ever made without an answer.
      const study = held?.ok && held.invite.cohort === STUDY;
      if (study && !acct.study?.consent) refuse(409, 'Say whether you’ll take part in the study first.', { consent: 'ask' });
      if (await this.storage.get(`drive:${name}`)) refuse(409, `${name} is taken.`);
      if ((await this.liveDriveCount()) >= this.maxDrives) refuse(503, 'Bryan has made as many drives as he can for now. Your invite still works; try again later.');

      // On the PC host marble-host makes it: no sprite, no spare, and no
      // starter credit whatever the invite says, because Anthropic's terms
      // don't let Bryan pay for the Claude his drives' people use. It is in
      // the study only when its person said yes; a no makes it all the same.
      if (home === PCHOST) {
        const cohort = study && acct.study.consent.choice === 'given' ? STUDY : null;
        const drive = { name, owner: acct.id, home: PCHOST, homes: { pchost: true }, sprite: null, state: 'queued', created: this.iso(), steps: {}, credit: 0, cohort };
        await this.storage.put(`drive:${name}`, drive);
        if (held?.ok) await this.storage.put(`invite:${held.hash}`, { ...held.invite, uses: held.invite.uses - 1 });
        await this.storage.put(`acct:${acct.id}`, { ...acct, held: null, approved: false, drives: [...(acct.drives ?? []), name] });
        await this.audit('drive-asked', { account: acct.id, detail: { drive: name, invite: held?.ok ? held.invite.id : null, spare: null, home: PCHOST, cohort } });
        return { drive: this.driveView(drive) };
      }

      // A spare that is ready becomes this drive: the door sprite only names
      // it, writes its settings and restarts it. Fly can't rename a sprite,
      // so it keeps its own name and this record maps the drive's name to it.
      // `credit` is the invite's starter credit, in dollars (null: the
      // default); the token is minted for the drive's name either way.
      const spare = await this.takeSpare(name);
      const credit = held?.ok ? held.invite.credit ?? null : null;
      const drive = spare
        ? { name, owner: acct.id, sprite: spare.sprite, spare: { sprite: spare.sprite, url: spare.url }, homes: {}, state: 'queued', created: this.iso(), steps: {}, credit }
        : { name, owner: acct.id, sprite: `d-${name}`, homes: {}, state: 'queued', created: this.iso(), steps: {}, credit };
      await this.storage.put(`drive:${name}`, drive);
      if (held?.ok) await this.storage.put(`invite:${held.hash}`, { ...held.invite, uses: held.invite.uses - 1 });
      await this.storage.put(`acct:${acct.id}`, { ...acct, held: null, approved: false, drives: [...(acct.drives ?? []), name] });
      await this.audit('drive-asked', { account: acct.id, detail: { drive: name, invite: held?.ok ? held.invite.id : null, spare: spare?.sprite ?? null } });
      return { drive: this.driveView(drive) };
    });
  }

  driveView(d) {
    if (!d) return null;
    return { name: d.name, owner: d.owner, home: d.home ?? 'fly', homes: d.homes ?? {}, sprite: d.sprite ?? null, spare: d.spare ?? null, state: d.state, steps: d.steps ?? {}, failed: d.failed ?? null, created: d.created, cohort: d.cohort ?? null };
  }

  async drive(name) {
    return this.driveView(await this.storage.get(`drive:${name}`));
  }

  async listDrives() {
    const all = await this.storage.list({ prefix: 'drive:' });
    return [...all.values()].map((d) => this.driveView(d)).sort((a, b) => a.created.localeCompare(b.created));
  }

  /** The drives still to be made, oldest first, each saying its `home`; a
   *  drive handed a spare carries it as `spare`. `home` keeps to one maker's
   *  share: the door sprite makes Fly's, marble-host the PC host's. Its
   *  starter credit is not here: the door sprite mints the drive's token
   *  itself when it makes or hands it over. */
  async queued({ home = null } = {}) {
    return (await this.listDrives()).filter((d) => d.state === 'queued' && (!home || d.home === home));
  }

  async step(name, { step, state, url, sprite, home }) {
    return this.exclusive(async () => {
      const d = await this.storage.get(`drive:${name}`);
      if (!d) refuse(404, 'No such drive.');
      // marble-host's last word on a drive that was being removed or deleted:
      // it is off the PC. The record stays, as removed, so the name is never
      // given out again. Said twice, the second is a no-op.
      if (state === 'removed') {
        if (d.home !== PCHOST) refuse(409, `${name} is not on the PC host.`);
        if (d.state === 'removed') return { ok: true, already: true };
        if (d.state !== 'removing' && d.state !== 'deleting') refuse(409, `${name} isn’t being removed or deleted.`);
        await this.storage.put(`drive:${name}`, { ...d, state: 'removed', removed: this.iso() });
        await this.audit('drive-removed', { account: d.owner, detail: { drive: name, home: PCHOST, was: d.state } });
        return { ok: true };
      }
      // Nothing brings an ending drive back: a step from a maker that was
      // half way through it is refused, and the maker stops there.
      if (GONE.has(d.state)) refuse(409, goneWhy(d));
      // A drive on the PC host is ready when marble-host says so. It has no
      // sprite URL: the router sends it to PC_HOST_URL under its own name.
      if (state === 'ready' && (home === PCHOST || d.home === PCHOST)) {
        if (d.home !== PCHOST) refuse(409, `${name} was not asked for on the PC host.`);
        if (home !== PCHOST) refuse(400, `${name} lives on the PC host: ready says home: pchost, not a sprite URL`);
        const steps = Object.fromEntries(STEPS.map((s) => [s, 'done']));
        await this.storage.put(`drive:${name}`, { ...d, state: 'ready', homes: { ...(d.homes ?? {}), pchost: true }, steps, failed: null });
        await this.audit('drive-ready', { account: d.owner, detail: { drive: name, home: PCHOST } });
        return { ok: true };
      }
      if (state === 'ready') {
        let origin;
        try {
          origin = new URL(url);
        } catch {
          refuse(400, 'ready needs the sprite URL');
        }
        if (origin.protocol !== 'https:') refuse(400, 'the sprite URL is https');
        const steps = Object.fromEntries((d.spare ? SPARE_STEPS : STEPS).map((s) => [s, 'done']));
        await this.storage.put(`drive:${name}`, { ...d, state: 'ready', homes: { ...(d.homes ?? {}), fly: origin.origin }, sprite: sprite ? str(sprite, 64) : d.sprite, steps, failed: null });
        await this.audit('drive-ready', { account: d.owner, detail: { drive: name } });
        return { ok: true };
      }
      const known = d.spare ? SPARE_STEPS : STEPS;
      if (!known.includes(step)) refuse(400, `step is one of ${known.join(', ')}`);
      if (state === 'failed') {
        await this.storage.put(`drive:${name}`, { ...d, state: 'failed', failed: step, steps: { ...(d.steps ?? {}), [step]: 'failed' } });
        await this.audit('drive-failed', { account: d.owner, detail: { drive: name, step } });
        return { ok: true };
      }
      if (!['now', 'done'].includes(state)) refuse(400, 'state is now, done, failed or ready');
      await this.storage.put(`drive:${name}`, { ...d, state: 'making', steps: { ...(d.steps ?? {}), [step]: state } });
      return { ok: true };
    });
  }

  /** A spare that couldn't be handed over: the drive goes back to the queue
   *  to be made from nothing, and the spare is kept as failed for Bryan to
   *  look at and remove. */
  async unspare(name) {
    return this.exclusive(async () => {
      const d = await this.storage.get(`drive:${name}`);
      if (!d) refuse(404, 'No such drive.');
      if (GONE.has(d.state)) refuse(409, goneWhy(d));
      if (!d.spare) refuse(409, `${name} was not given a spare.`);
      const { spare, ...rest } = d;
      await this.storage.put(`drive:${name}`, { ...rest, sprite: `d-${name}`, homes: {}, state: 'queued', steps: {}, failed: null });
      await this.storage.put(`spare:${spare.sprite}`, { sprite: spare.sprite, url: spare.url ?? null, state: 'failed', made: this.iso(), failedFor: name });
      await this.audit('spare-failed', { account: d.owner, detail: { drive: name, spare: spare.sprite } });
      return { ok: true };
    });
  }

  async hold(name, on) {
    return this.exclusive(async () => {
      const d = await this.storage.get(`drive:${name}`);
      if (!d) refuse(404, 'No such drive.');
      // A hold remembers the state to go back to, and an ending drive has none.
      if (GONE.has(d.state)) refuse(409, goneWhy(d));
      const next = on ? { ...d, state: 'held', before: d.state === 'held' ? d.before : d.state } : { ...d, state: d.before ?? 'ready', before: undefined };
      await this.storage.put(`drive:${name}`, next);
      await this.audit(on ? 'drive-held' : 'drive-released', { account: d.owner, detail: { drive: name } });
      return { drive: this.driveView(next) };
    });
  }

  // ------------------------------------------------------------- ending a drive

  /** Bryan takes a drive away, its name typed as `confirm`. From now on the
   *  edge answers "This drive has been removed" (within the half minute a
   *  router keeps a record), every session of its owner ends, and
   *  marble-host takes it off the PC and says `removed` through step. A drive
   *  on Fly stays `removing`: its sprite is removed by hand. */
  async remove(name, { confirm } = {}) {
    return this.exclusive(async () => {
      const d = await this.storage.get(`drive:${name}`);
      if (!d) refuse(404, 'No such drive.');
      if (confirm !== name) refuse(400, `To remove ${name}, confirm is its name.`);
      if (GONE.has(d.state)) return { drive: this.driveView(d), sessions: 0, already: true };
      const next = { ...d, state: 'removing' };
      await this.storage.put(`drive:${name}`, next);
      await this.audit('drive-remove-asked', { account: d.owner ?? null, detail: { drive: name, home: d.home ?? 'fly' } });
      const sessions = d.owner ? (await this.revokeAll(d.owner)).count : 0;
      return { drive: this.driveView(next), sessions };
    });
  }

  /** Its owner asks for a drive to be deleted, from the account page with its
   *  name typed: `deleting` until marble-host has deleted it from the PC. Only
   *  a drive on the PC host, because on Fly nothing would carry it out. */
  async askDelete(name, { account, confirm } = {}) {
    return this.exclusive(async () => {
      const d = await this.storage.get(`drive:${name}`);
      // Someone else's drive reads the same as no drive at all.
      if (!d || !account || d.owner !== account) refuse(404, 'No such drive.');
      if (confirm !== name) refuse(400, `Type ${name} to delete it.`);
      if (d.home !== PCHOST) refuse(409, 'Bryan deletes this drive for you. Ask him.');
      if (GONE.has(d.state)) return { drive: this.driveView(d), already: true };
      const next = { ...d, state: 'deleting' };
      await this.storage.put(`drive:${name}`, next);
      await this.audit('drive-delete-asked', { account, detail: { drive: name } });
      return { drive: this.driveView(next) };
    });
  }

  // ------------------------------------------------------------- the study

  /** The account's own drive in the study, or null. */
  async studyDrive(acct) {
    for (const name of acct.drives ?? []) {
      const d = await this.storage.get(`drive:${name}`);
      if (d?.cohort === STUDY && d.owner === acct.id) return d;
    }
    return null;
  }

  /** The consent screen's answer, `{ version, at, choice }`, kept on the
   *  account. Only while it holds a study invite with its drive still to make;
   *  answered twice (two tabs), the later answer is the one kept. */
  async consent({ account, version, choice } = {}) {
    if (typeof version !== 'string' || !CONSENT_VERSION_RE.test(version)) refuse(400, 'version is the consent form’s version.');
    if (!CHOICES.has(choice)) refuse(400, 'choice is given or declined.');
    return this.exclusive(async () => {
      const acct = account ? await this.storage.get(`acct:${account}`) : null;
      if (!acct) refuse(404, 'No such account.');
      if (!(await this.standing(acct)).studyInvite) refuse(409, 'There’s nothing to answer: your invite isn’t for the study, or your drive is already made.');
      const next = { ...acct, study: { consent: { version, at: this.iso(), choice }, withdrawn: null, deleteAsked: null } };
      await this.storage.put(`acct:${acct.id}`, next);
      await this.audit(choice === 'given' ? 'consent-given' : 'consent-declined', { account: acct.id, detail: { version, invite: acct.invite ?? null } });
      return { study: this.studyView(next) };
    });
  }

  /** Leaving the study, from the account page. marble-host takes the study's
   *  settings off the drive at its next look; what was collected stays until
   *  its person asks for that too (askStudyDelete), a separate choice. */
  async leaveStudy({ account } = {}) {
    return this.withdrawFrom(account, { notIn: 'You aren’t taking part in the study.' });
  }

  /** Bryan takes someone out of the study (the Console's Withdraw, behind
   *  /_door): the same as their own Leave the study, logged as his. */
  async withdraw(id) {
    return this.withdrawFrom(id, { by: 'owner', notIn: 'They aren’t taking part in the study.' });
  }

  async withdrawFrom(account, { by = null, notIn }) {
    return this.exclusive(async () => {
      const acct = account ? await this.storage.get(`acct:${account}`) : null;
      if (!acct) refuse(404, 'No such account.');
      const drive = await this.studyDrive(acct);
      if (!drive || acct.study?.consent?.choice !== 'given') refuse(409, notIn);
      if (acct.study.withdrawn) return { study: this.studyView(acct), already: true };
      const next = { ...acct, study: { ...acct.study, withdrawn: this.iso() } };
      await this.storage.put(`acct:${acct.id}`, next);
      await this.audit('consent-withdrawn', { account: acct.id, detail: { drive: drive.name, version: acct.study.consent.version, ...(by ? { by } : {}) } });
      return { study: this.studyView(next) };
    });
  }

  /** After leaving, what was collected is to be deleted. The door keeps the
   *  ask and when it came; Bryan carries it out. */
  async askStudyDelete({ account } = {}) {
    return this.exclusive(async () => {
      const acct = account ? await this.storage.get(`acct:${account}`) : null;
      if (!acct) refuse(404, 'No such account.');
      if (!acct.study?.withdrawn) refuse(409, 'Leave the study first.');
      if (acct.study.deleteAsked) return { study: this.studyView(acct), already: true };
      const next = { ...acct, study: { ...acct.study, deleteAsked: this.iso() } };
      await this.storage.put(`acct:${acct.id}`, next);
      await this.audit('study-delete-asked', { account: acct.id, detail: { drive: (await this.studyDrive(acct))?.name ?? null } });
      return { study: this.studyView(next) };
    });
  }

  // ------------------------------------------------------------- people

  /** Bryan ends every session of an account. */
  async revokeAccount(id) {
    return this.exclusive(async () => {
      if (!(await this.storage.get(`acct:${id}`))) refuse(404, 'No such account.');
      return this.revokeAll(id);
    });
  }

  /** marble-host's report on a drive, into the audit log under the drive's
   *  owner. `agent-connected` and `first-document` are logged the first time
   *  only, so a report repeated after marble-host restarts adds nothing. */
  async event({ drive, kind, detail } = {}) {
    if (!EVENTS.has(kind)) refuse(400, `kind is one of ${[...EVENTS].join(', ')}.`);
    if (typeof drive !== 'string' || !/^[a-z0-9-]{1,40}$/.test(drive)) refuse(400, 'drive is a drive’s name.');
    const extra = eventDetail(detail);
    return this.exclusive(async () => {
      const d = await this.storage.get(`drive:${drive}`);
      if (!d) refuse(404, 'No such drive.');
      if (ONCE.has(kind)) {
        if (d.once?.[kind]) return { ok: true, already: true };
        await this.storage.put(`drive:${drive}`, { ...d, once: { ...(d.once ?? {}), [kind]: this.iso() } });
      }
      await this.audit(kind, { account: d.owner ?? null, detail: { ...extra, drive } });
      return { ok: true };
    });
  }

  /** Everyone the door hosts or has invited, for the Console's People view
   *  and marble-host's look every five minutes: a row per account with a
   *  drive or an open invite, then one per open invite nobody has signed in
   *  with yet (`account: null`). Bryan's own account is not a row; his drives
   *  are in listDrives. Never an invite code, a session, a sign-in subject,
   *  or anything from inside a drive. */
  async people() {
    const now = this.now();
    const invites = [...(await this.storage.list({ prefix: 'invite:' }))].map(([key, inv]) => ({ ...inv, hash: key.slice('invite:'.length) }));
    const byId = new Map(invites.map((i) => [i.id, i]));
    const byHash = new Map(invites.map((i) => [i.hash, i]));
    const open = (i) => Boolean(i) && !i.owner && !i.off && i.uses > 0 && Date.parse(i.expires) > now;
    // The audit log, oldest first, each account's own lines together.
    const lines = [...(await this.storage.list({ prefix: 'audit:' })).values()].sort((a, b) => a.at.localeCompare(b.at));
    const byAccount = new Map();
    for (const line of lines) {
      if (!line.account) continue;
      if (!byAccount.has(line.account)) byAccount.set(line.account, []);
      byAccount.get(line.account).push(line);
    }

    const rows = [];
    const signedInWith = new Set();
    for (const acct of (await this.storage.list({ prefix: 'acct:' })).values()) {
      if (acct.role === 'owner') continue;
      const log = byAccount.get(acct.id) ?? [];
      // Older accounts kept no invite id; their account-made line has it.
      const inviteId = acct.invite ?? log.find((l) => l.kind === 'account-made')?.detail?.invite ?? null;
      const held = acct.held ? byHash.get(acct.held) ?? null : null;
      const invite = held ?? (inviteId ? byId.get(inviteId) ?? null : null);
      if (invite) signedInWith.add(invite.id);
      // A member has one drive at most.
      const name = (acct.drives ?? [])[0];
      const d = name ? await this.storage.get(`drive:${name}`) : null;
      if (!d && !open(held)) continue;
      rows.push(this.personRow({ acct, d, invite, log }));
    }
    for (const invite of invites) {
      if (open(invite) && !signedInWith.has(invite.id)) rows.push(this.personRow({ invite }));
    }
    const when = (r) => r.timeline.invited ?? r.timeline.signedIn ?? '';
    return rows.sort((a, b) => when(a).localeCompare(when(b)));
  }

  /** One row of people(). Each step of the timeline is the first time it
   *  happened, except `updated`, the last release the drive moved to. */
  personRow({ acct = null, d = null, invite = null, log = [] }) {
    const first = (pred) => log.find(pred)?.at ?? null;
    const last = (pred) => log.findLast(pred)?.at ?? null;
    const ofDrive = (...kinds) => (l) => kinds.includes(l.kind) && l.detail?.drive === d?.name;
    const study = this.studyView(acct);
    // Before a drive is made, an invite to the study is the cohort unless its
    // person said no; after, the drive says.
    const cohort = d ? d.cohort ?? null : invite?.cohort === STUDY && study.consent?.choice !== 'declined' ? STUDY : null;
    return {
      account: acct ? { id: acct.id, name: acct.name, email: acct.email, created: acct.created, seen: acct.seen ?? null } : null,
      drive: d ? { name: d.name, state: d.state, home: d.home ?? 'fly', created: d.created } : null,
      invite: invite
        ? {
            id: invite.id,
            note: invite.note,
            made: invite.made,
            expires: invite.expires,
            // When this person spent it, by naming a drive; null until then.
            used: acct ? first((l) => (l.kind === 'drive-asked' || l.kind === 'drive-claimed') && l.detail?.invite === invite.id) : null,
            study: invite.cohort === STUDY,
          }
        : null,
      study: { cohort, ...study },
      timeline: {
        invited: invite?.made ?? null,
        signedIn: acct ? first((l) => l.kind === 'account-made') ?? acct.created : null,
        consented: study.consent?.choice === 'given' ? study.consent.at : null,
        named: d ? first(ofDrive('drive-asked', 'drive-claimed')) ?? d.created : null,
        ready: d ? first(ofDrive('drive-ready', 'drive-claimed')) : null,
        agentConnected: d ? first(ofDrive('agent-connected')) ?? d.once?.['agent-connected'] ?? null : null,
        firstDocument: d ? first(ofDrive('first-document')) ?? d.once?.['first-document'] ?? null : null,
        updated: d ? last(ofDrive('drive-updated')) : null,
      },
    };
  }

  // ------------------------------------------------------------- credit
  //
  // Each drive on starter credit has a token of its own (kept here as a
  // hash), a cap and what it has spent, in millionths of a dollar so sums
  // never drift. Kept apart from `drive:` records: a drive made by hand has
  // credit without being a door drive, and the router reads `drive:`.

  creditView(rec) {
    if (!rec) return null;
    const cap = rec.cap / MICROS;
    const spent = rec.spent / MICROS;
    return { name: rec.name, cap, spent, left: Math.max(0, (rec.cap - rec.spent) / MICROS), by: rec.by ?? null, on: Boolean(rec.hash), minted: rec.minted ?? null, last: rec.last ?? null, requests: rec.requests ?? 0 };
  }

  /** The drive a credit token names, or null. */
  async creditByHash(hash) {
    const name = hash ? await this.storage.get(`credtok:${hash}`) : null;
    const rec = name ? await this.storage.get(`credit:${name}`) : null;
    return rec && rec.hash === hash ? this.creditView(rec) : null;
  }

  async credit(name) {
    return this.creditView(await this.storage.get(`credit:${name}`));
  }

  async listCredit() {
    const all = await this.storage.list({ prefix: 'credit:' });
    return [...all.values()].map((r) => this.creditView(r)).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The owner's first name, for "On Bryan's starter credit". */
  async ownerName() {
    const id = await this.storage.get('meta:owner');
    const acct = id ? await this.storage.get(`acct:${id}`) : null;
    const first = String(acct?.name ?? '').trim().split(/\s+/)[0];
    return first && !first.includes('@') ? str(first, 40) : null;
  }

  /** A new token for a drive, returned once. Minting again replaces the token
   *  and keeps what was spent. Its cap is the one given, else the one it
   *  had, else its invite's, else DEFAULT_CREDIT_USD. */
  async mintCredit(name, { cap = null, by = null } = {}) {
    if (typeof name !== 'string' || !CREDIT_NAME.test(name)) refuse(400, 'A drive name is 1 to 40 of a-z, 0-9 and -.');
    const capGiven = cap === null || cap === undefined || cap === '' ? null : creditDollars(cap);
    return this.exclusive(async () => {
      const before = await this.storage.get(`credit:${name}`);
      if (before?.hash) await this.storage.delete(`credtok:${before.hash}`);
      const drive = await this.storage.get(`drive:${name}`);
      const dollars = capGiven ?? (before ? before.cap / MICROS : drive?.credit ?? DEFAULT_CREDIT_USD);
      const token = `mdc_${randomId(24)}`;
      const hash = await sha256Hex(token);
      const rec = {
        name,
        hash,
        cap: Math.round(dollars * MICROS),
        spent: before?.spent ?? 0,
        by: by ? str(by, 40) : before?.by ?? (await this.ownerName()),
        minted: this.iso(),
        last: before?.last ?? null,
        requests: before?.requests ?? 0,
      };
      await this.storage.put(`credit:${name}`, rec);
      await this.storage.put(`credtok:${hash}`, name);
      await this.audit('credit-minted', { account: drive?.owner ?? null, detail: { drive: name, cap: dollars } });
      return { token, credit: this.creditView(rec) };
    });
  }

  /** A drive's cap or the name its credit is said to come from; `reset`
   *  sets what it has spent back to nothing. */
  async setCredit(name, { cap, by, reset = false } = {}) {
    return this.exclusive(async () => {
      const rec = await this.storage.get(`credit:${name}`);
      if (!rec) refuse(404, 'That drive has no credit. Mint it a token first.');
      const next = { ...rec };
      if (cap !== undefined && cap !== null && cap !== '') next.cap = Math.round(creditDollars(cap) * MICROS);
      if (typeof by === 'string') next.by = by.trim() ? str(by.trim(), 40) : null;
      if (reset) next.spent = 0;
      await this.storage.put(`credit:${name}`, next);
      await this.audit('credit-set', { detail: { drive: name, cap: next.cap / MICROS, reset: Boolean(reset) } });
      return { credit: this.creditView(next) };
    });
  }

  /** The token stops working; what was spent stays on record. */
  async revokeCredit(name) {
    return this.exclusive(async () => {
      const rec = await this.storage.get(`credit:${name}`);
      if (!rec) refuse(404, 'That drive has no credit.');
      if (rec.hash) await this.storage.delete(`credtok:${rec.hash}`);
      const next = { ...rec, hash: null };
      await this.storage.put(`credit:${name}`, next);
      await this.audit('credit-revoked', { detail: { drive: name } });
      return { credit: this.creditView(next) };
    });
  }

  /** Add one request's cost, in millionths of a dollar. */
  async spend(name, micros) {
    const n = Math.ceil(Number(micros));
    if (!Number.isFinite(n) || n < 0) refuse(400, 'micros is a number of millionths of a dollar');
    return this.exclusive(async () => {
      const rec = await this.storage.get(`credit:${name}`);
      if (!rec) refuse(404, 'That drive has no credit.');
      const next = { ...rec, spent: rec.spent + n, requests: (rec.requests ?? 0) + 1, last: this.iso() };
      await this.storage.put(`credit:${name}`, next);
      // Once, the moment it runs out, so the log says when.
      if (rec.spent < rec.cap && next.spent >= next.cap) await this.audit('credit-used-up', { detail: { drive: name, cap: rec.cap / MICROS } });
      return { credit: this.creditView(next) };
    });
  }

  // ------------------------------------------------------------- spares

  async listSpares() {
    const all = await this.storage.list({ prefix: 'spare:' });
    return [...all.values()].sort((a, b) => a.made.localeCompare(b.made));
  }

  /** The spares, and how many more drives sign-up may make: a spare past
   *  that would never be given out. */
  async spares() {
    return { spares: await this.listSpares(), room: Math.max(0, this.maxDrives - (await this.liveDriveCount())) };
  }

  /** The door sprite's word on one spare: `making` when it starts one,
   *  `ready` with its URL when it is made and asleep, `failed` if not. */
  async spareStep({ sprite, state, url }) {
    if (typeof sprite !== 'string' || !SPARE_SPRITE.test(sprite)) refuse(400, 'sprite is d-spare-<hex>');
    return this.exclusive(async () => {
      const key = `spare:${sprite}`;
      const have = await this.storage.get(key);
      if (state === 'making') {
        if (have) refuse(409, `${sprite} is already known.`);
        await this.storage.put(key, { sprite, url: null, state: 'making', made: this.iso() });
        return { ok: true };
      }
      if (!have) refuse(404, 'No such spare.');
      if (state === 'ready') {
        let origin;
        try {
          origin = new URL(url);
        } catch {
          refuse(400, 'ready needs the sprite URL');
        }
        if (origin.protocol !== 'https:') refuse(400, 'the sprite URL is https');
        await this.storage.put(key, { ...have, url: origin.origin, state: 'ready', ready: this.iso() });
        await this.audit('spare-ready', { detail: { spare: sprite } });
        return { ok: true };
      }
      if (state === 'failed') {
        await this.storage.put(key, { ...have, state: 'failed' });
        await this.audit('spare-failed', { detail: { spare: sprite } });
        return { ok: true };
      }
      refuse(400, 'state is making, ready or failed');
    });
  }

  /** Forget a spare: no sign-up is given it. Its sprite is left as it is. */
  async forgetSpare(sprite) {
    return this.exclusive(async () => {
      if (!(await this.storage.get(`spare:${sprite}`))) refuse(404, 'No such spare.');
      await this.storage.delete(`spare:${sprite}`);
      await this.audit('spare-forgotten', { detail: { spare: sprite } });
      return { ok: true };
    });
  }

  /** The oldest ready spare, taken off the list for `name`. Called inside
   *  claimDrive's lock, so two sign-ups never get the same one. */
  async takeSpare(name) {
    const ready = (await this.listSpares()).find((s) => s.state === 'ready' && s.url);
    if (!ready) return null;
    await this.storage.delete(`spare:${ready.sprite}`);
    await this.audit('spare-given', { detail: { spare: ready.sprite, drive: name } });
    return ready;
  }

  // ------------------------------------------------------------- sessions

  async openSession({ account, method, device, ip }) {
    const acct = account ? await this.storage.get(`acct:${account}`) : null;
    if (!acct) refuse(404, 'No such account.');
    const sid = randomId(32);
    const hash = await sha256Hex(sid);
    await this.storage.put(`session:${hash}`, { account, created: this.iso(), seen: this.iso(), method: str(method, 20), device: str(device, 120) });
    await this.audit('session-opened', { account, ip, detail: { method: str(method, 20) } });
    return { sid, hash };
  }

  async session(hash) {
    const s = hash ? await this.storage.get(`session:${hash}`) : null;
    if (!s || s.revoked) return { live: false };
    if (Date.parse(s.created) + SESSION_DAYS * DAY <= this.now()) return { live: false };
    const acct = await this.storage.get(`acct:${s.account}`);
    if (!acct || acct.state !== 'active') return { live: false };
    return { live: true, account: s.account, method: s.method, created: s.created };
  }

  async revoke(hash) {
    const s = hash ? await this.storage.get(`session:${hash}`) : null;
    if (!s) return { ok: false };
    await this.storage.put(`session:${hash}`, { ...s, revoked: this.iso() });
    await this.audit('session-revoked', { account: s.account });
    return { ok: true };
  }

  async revokeAll(account) {
    const all = await this.storage.list({ prefix: 'session:' });
    let n = 0;
    for (const [key, s] of all) {
      if (s.account !== account || s.revoked) continue;
      await this.storage.put(key, { ...s, revoked: this.iso() });
      n += 1;
    }
    await this.audit('sessions-revoked', { account, detail: { count: n } });
    return { ok: true, count: n };
  }

  // ------------------------------------------------------------- one-offs

  /** True the first time a grant's nonce is seen within its life. */
  async nonce(n) {
    return this.exclusive(async () => {
      if (typeof n !== 'string' || !/^[0-9a-f]{16,64}$/.test(n)) return false;
      const now = this.now();
      const seen = await this.storage.get(`nonce:${n}`);
      if (seen && seen > now) return false;
      await this.storage.put(`nonce:${n}`, now + NONCE_MS);
      const all = await this.storage.list({ prefix: 'nonce:' });
      for (const [key, until] of all) if (until <= now) await this.storage.delete(key);
      return true;
    });
  }

  /** A fixed-window counter for rate limits. */
  async count({ key, limit, windowSeconds }) {
    return this.exclusive(async () => {
      const now = this.now();
      const k = `count:${str(key, 160)}`;
      let rec = await this.storage.get(k);
      if (!rec || now >= rec.start + windowSeconds * 1000) rec = { start: now, n: 0 };
      if (rec.n >= limit) return { ok: false, retryAfter: Math.max(1, Math.ceil((rec.start + windowSeconds * 1000 - now) / 1000)) };
      await this.storage.put(k, { ...rec, n: rec.n + 1 });
      return { ok: true };
    });
  }

  /** What the Worker's own check on the PC host last found, and when it last
   *  told Bryan (worker/src/pc-host.js); null before its first look. */
  async watch() {
    return (await this.storage.get('meta:pchost-watch')) ?? null;
  }

  async setWatch(b = {}) {
    const when = (v) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null);
    await this.storage.put('meta:pchost-watch', { down: b.down === true, since: when(b.since), alerted: when(b.alerted), checked: when(b.checked), detail: b.detail ? str(b.detail, 120) : null });
    return { ok: true };
  }

  async log({ account = null, limit = 200 } = {}) {
    const all = await this.storage.list({ prefix: 'audit:' });
    const cutoff = new Date(this.now() - AUDIT_DAYS * DAY).toISOString();
    const lines = [];
    for (const [key, line] of all) {
      if (line.at < cutoff) {
        await this.storage.delete(key);
        continue;
      }
      if (!account || line.account === account) lines.push(line);
    }
    return lines.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  }
}

// ---------------------------------------------------------------- the object

async function body(request) {
  try {
    const value = await request.json();
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

export class Directory {
  constructor(state, env = {}) {
    keepNames(env.KEPT_NAMES);
    const max = Number(env.MAX_DRIVES);
    this.core = new DirectoryCore(state.storage, { maxDrives: Number.isFinite(max) && env.MAX_DRIVES !== '' && env.MAX_DRIVES !== undefined ? max : DEFAULT_MAX_DRIVES });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const c = this.core;
    try {
      let m;
      if (method === 'POST' && path === '/identity') return json(200, await c.identity(await body(request)));
      if (method === 'POST' && path === '/request') return json(200, await c.request(await body(request)));
      if (method === 'POST' && path === '/approve') return json(200, await c.approve(await body(request)));
      if (method === 'POST' && path === '/invite') {
        const { code, invite } = await c.makeInvite(await body(request));
        return json(200, { code, invite });
      }
      if (method === 'POST' && path === '/invite/peek') {
        const r = await c.inviteFor((await body(request)).code);
        return json(200, { ok: r.ok, why: r.ok ? null : r.why, drive: r.invite?.drive ?? null, owner: Boolean(r.invite?.owner), study: r.invite?.cohort === STUDY });
      }
      if (method === 'GET' && path === '/invites') return json(200, { invites: await c.listInvites() });
      if (method === 'GET' && path === '/requests') return json(200, { requests: await c.listRequests() });
      if (method === 'POST' && path === '/drive') return json(200, await c.claimDrive(await body(request)));
      if (method === 'GET' && path === '/drives') return json(200, { drives: await c.listDrives() });
      if (method === 'GET' && path === '/queue') return json(200, { drives: await c.queued({ home: url.searchParams.get('home') }) });
      if ((m = /^\/drives\/([a-z0-9-]{1,40})$/.exec(path)) && method === 'GET') {
        const d = await c.drive(m[1]);
        return d ? json(200, d) : json(404, { why: 'No such drive.' });
      }
      if ((m = /^\/drives\/([a-z0-9-]{1,40})\/step$/.exec(path)) && method === 'POST') return json(200, await c.step(m[1], await body(request)));
      if ((m = /^\/drives\/([a-z0-9-]{1,40})\/hold$/.exec(path)) && method === 'POST') return json(200, await c.hold(m[1], (await body(request)).on !== false));
      if ((m = /^\/drives\/([a-z0-9-]{1,40})\/unspare$/.exec(path)) && method === 'POST') return json(200, await c.unspare(m[1]));
      if ((m = /^\/drives\/([a-z0-9-]{1,40})\/remove$/.exec(path)) && method === 'POST') return json(200, await c.remove(m[1], await body(request)));
      // The drive's owner, from the account page; never behind /_door.
      if ((m = /^\/drives\/([a-z0-9-]{1,40})\/delete$/.exec(path)) && method === 'POST') return json(200, await c.askDelete(m[1], await body(request)));
      if (method === 'GET' && path === '/people') return json(200, { people: await c.people() });
      if (method === 'POST' && path === '/events') return json(200, await c.event(await body(request)));
      // The consent screen and the account page's study choices; never behind /_door.
      if (method === 'POST' && path === '/consent') return json(200, await c.consent(await body(request)));
      if (method === 'POST' && path === '/study/leave') return json(200, await c.leaveStudy(await body(request)));
      if (method === 'POST' && path === '/study/delete') return json(200, await c.askStudyDelete(await body(request)));
      if (method === 'GET' && path === '/spares') return json(200, await c.spares());
      if (method === 'POST' && path === '/spares') return json(200, await c.spareStep(await body(request)));
      if ((m = /^\/spares\/(d-spare-[0-9a-f]{6,16})$/.exec(path)) && method === 'DELETE') return json(200, await c.forgetSpare(m[1]));
      if ((m = /^\/accounts\/([0-9a-f]{16})$/.exec(path)) && method === 'GET') {
        const a = await c.accountView(m[1]);
        return a ? json(200, a) : json(404, { why: 'No such account.' });
      }
      if ((m = /^\/accounts\/([0-9a-f]{16})\/sessions$/.exec(path)) && method === 'DELETE') return json(200, await c.revokeAll(m[1]));
      if ((m = /^\/accounts\/([0-9a-f]{16})\/revoke$/.exec(path)) && method === 'POST') return json(200, await c.revokeAccount(m[1]));
      // Bryan's Withdraw, from the Console; the person's own is /study/leave.
      if ((m = /^\/accounts\/([0-9a-f]{16})\/withdraw$/.exec(path)) && method === 'POST') return json(200, await c.withdraw(m[1]));
      if (method === 'POST' && path === '/session') return json(200, await c.openSession(await body(request)));
      if ((m = /^\/session\/([0-9a-f]{64})$/.exec(path))) {
        if (method === 'GET') return json(200, await c.session(m[1]));
        if (method === 'DELETE') return json(200, await c.revoke(m[1]));
      }
      if ((m = /^\/nonce\/([0-9a-f]{16,64})$/.exec(path)) && method === 'POST') return json(200, { fresh: await c.nonce(m[1]) });
      if (method === 'POST' && path === '/count') {
        const b = await body(request);
        return json(200, await c.count({ key: String(b.key ?? ''), limit: Number(b.limit) || 1, windowSeconds: Number(b.windowSeconds) || 60 }));
      }
      if ((m = /^\/credit\/token\/([0-9a-f]{64})$/.exec(path)) && method === 'GET') {
        const cr = await c.creditByHash(m[1]);
        return cr ? json(200, cr) : json(404, { why: 'No drive has that credit token.' });
      }
      if (method === 'POST' && path === '/credit/spend') {
        const b = await body(request);
        return json(200, await c.spend(String(b.name ?? ''), b.micros));
      }
      if (method === 'GET' && path === '/credit') return json(200, { drives: await c.listCredit() });
      if ((m = /^\/credit\/([a-z0-9-]{1,40})$/.exec(path))) {
        if (method === 'GET') {
          const cr = await c.credit(m[1]);
          return cr ? json(200, cr) : json(404, { why: 'That drive has no credit.' });
        }
        if (method === 'POST') return json(200, await c.setCredit(m[1], await body(request)));
      }
      if ((m = /^\/credit\/([a-z0-9-]{1,40})\/token$/.exec(path))) {
        if (method === 'POST') return json(200, await c.mintCredit(m[1], await body(request)));
        if (method === 'DELETE') return json(200, await c.revokeCredit(m[1]));
      }
      if (method === 'GET' && path === '/log') return json(200, { lines: await c.log({ account: url.searchParams.get('account'), limit: Number(url.searchParams.get('limit')) || 200 }) });
      // The Worker's own: never behind /_door, so nothing outside reads or sets it.
      if (path === '/watch/pchost') {
        if (method === 'GET') return json(200, { watch: await c.watch() });
        if (method === 'POST') return json(200, await c.setWatch(await body(request)));
      }
      return json(404, { why: 'no such route' });
    } catch (err) {
      if (err instanceof Refusal) return json(err.status, { why: err.message, ...err.extra });
      return json(500, { why: 'the directory failed' });
    }
  }
}

/** The Worker's handle on the one Directory object. */
export function directory(env) {
  const stub = env.DIRECTORY.get(env.DIRECTORY.idFromName('directory'));
  return async (method, path, payload) => {
    const res = await stub.fetch(new Request(`https://directory${path}`, {
      method,
      headers: payload ? { 'content-type': 'application/json' } : {},
      body: payload ? JSON.stringify(payload) : undefined,
    }));
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    return { status: res.status, ok: res.ok, data };
  };
}
