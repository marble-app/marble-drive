import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { PERSONAL, accountGroups, claudeLoginFor, describeLogin, followAccounts, limitResetsAt, listClaudeAccounts, publicAccount, readApiKey, sharesSessions } from '../server/agent/claude-accounts.js';

const here = () => true;

test('logins are listed Personal first, one per config dir, named by label or folder', () => {
  const accounts = listClaudeAccounts([
    { folder: 'Acme', configDir: '/h/.claude-acme' },
    { folder: 'Work/Acme Notes', configDir: '/h/.claude-acme' },
    { label: 'Lab', configDir: '/h/.claude-lab', folders: ['Lab'] },
    { folder: 'Rel', configDir: 'relative/dir' },
  ], { exists: here });
  assert.deepEqual(accounts.map((a) => [a.id, a.label, a.folders]), [
    [PERSONAL, 'Personal', []],
    ['acme', 'Acme', ['Acme', 'Work/Acme Notes']],
    ['lab', 'Lab', ['Lab']],
  ]);
  assert.deepEqual(Object.keys(publicAccount(accounts[1])).sort(), ['fallback', 'folders', 'group', 'id', 'kind', 'label', 'paused', 'present'], 'no config dir goes to the page');
});

test('a login goes with its folder when the folder moves', () => {
  const entries = [
    { id: 'personal', label: 'Mine' },
    { folder: 'Acme', configDir: '/h/.claude-acme', label: 'Acme' },
    { folders: ['Research/Lab', 'Other'], configDir: '/h/.claude-lab', label: 'Lab' },
  ];
  const moved = (from, to) => (p) => (p === from ? to : p.startsWith(`${from}/`) ? to + p.slice(from.length) : null);
  const acme = followAccounts(entries, moved('Acme', 'Drive/Acme'));
  assert.equal(claudeLoginFor({ target: 'Drive/Acme/Plan', entries: acme, exists: here }).label, 'Acme');
  assert.equal(claudeLoginFor({ target: 'Acme/Plan', entries: acme, exists: here }).id, PERSONAL);
  // A folder above it moving takes it along, and only the rule that moved changes.
  const both = followAccounts(acme, moved('Research', 'Drive/Research'));
  assert.deepEqual(both[2].folders, ['Drive/Research/Lab', 'Other']);
  assert.deepEqual(both[0], entries[0]);
  assert.equal(followAccounts(entries, moved('Acme Notes', 'x')), null, 'nothing moved is nothing to write');
  assert.equal(followAccounts(undefined, moved('a', 'b')), null);
});

test('a chat on a picked login runs there, wherever its document is', () => {
  const entries = [{ folder: 'Acme', configDir: '/h/.claude-acme' }];
  assert.equal(claudeLoginFor({ target: 'Chat.mrbl', entries, choice: 'acme', exists: here }).configDir, '/h/.claude-acme');
  assert.equal(claudeLoginFor({ target: 'Chat.mrbl', entries, choice: 'acme', exists: here }).how, 'chosen');
  const personal = claudeLoginFor({ target: 'Acme/x.mrbl', entries, choice: PERSONAL, exists: here });
  assert.equal(personal.id, PERSONAL);
  assert.equal(personal.configDir, null);
});

test('without a pick, the folder decides, and a login this machine lacks is skipped', () => {
  const entries = [{ folder: 'Acme', configDir: '/h/.claude-acme' }, { folder: 'Gone', configDir: '/nowhere' }];
  const exists = (dir) => dir !== '/nowhere';
  assert.equal(claudeLoginFor({ target: 'Acme/Orchard/x.mrbl', entries, exists }).how, 'folder');
  assert.equal(claudeLoginFor({ target: 'Acme Notes.mrbl', entries, exists }).id, PERSONAL);
  assert.equal(claudeLoginFor({ target: 'Gone/x.mrbl', entries, exists }).id, PERSONAL);
  assert.equal(claudeLoginFor({ target: 'Acme/x.mrbl', entries, choice: 'gone', exists }).id, 'acme', 'a pick that is not here falls back to the folder');
});

test('a login that is out hands its turns to its fallback, and only then', () => {
  const entries = [{ folder: 'Acme', configDir: '/h/.claude-acme', fallback: 'personal' }];
  assert.equal(claudeLoginFor({ target: 'Acme/x.mrbl', entries, exists: here }).id, 'acme');
  const stand = claudeLoginFor({ target: 'Acme/x.mrbl', entries, out: new Set(['acme']), exists: here });
  assert.deepEqual([stand.id, stand.how, stand.from, stand.configDir], [PERSONAL, 'fallback', 'acme', null]);
  assert.equal(claudeLoginFor({ target: 'Chat.mrbl', entries, choice: 'acme', out: new Set(['acme']), exists: here }).id, PERSONAL, 'a hand pick falls back too');
  const none = [{ folder: 'Acme', configDir: '/h/.claude-acme' }];
  assert.equal(claudeLoginFor({ target: 'Acme/x.mrbl', entries: none, out: new Set(['acme']), exists: here }).id, 'acme', 'no fallback named, no move');
  const both = claudeLoginFor({ target: 'Acme/x.mrbl', entries, out: new Set(['acme', PERSONAL]), exists: here });
  assert.equal(both.id, 'acme', 'a fallback that is out too is no help');
});

test('a paused login gives its folders back to Personal, but not a chat that picked it', () => {
  const entries = [{ folder: 'Acme', configDir: '/h/.claude-acme', paused: true }];
  assert.equal(claudeLoginFor({ target: 'Acme/x.mrbl', entries, exists: here }).id, PERSONAL);
  assert.equal(claudeLoginFor({ target: 'Acme/x.mrbl', entries, choice: 'acme', exists: here }).id, 'acme');
  assert.equal(listClaudeAccounts(entries, { exists: here })[1].paused, true);
});

test('the reset a limit message names is read in its own time zone', () => {
  const now = Date.parse('2026-11-01T15:30:00-08:00');
  const spend = "You've hit your individual spend limit · run /usage-credits to ask your admin for a higher limit · your weekly limit resets Nov 2, 12pm (America/Los_Angeles)";
  assert.equal(new Date(limitResetsAt(spend, { now })).toISOString(), '2026-11-02T20:00:00.000Z');
  assert.equal(new Date(limitResetsAt('resets 10:30am (America/Los_Angeles)', { now })).toISOString(), '2026-11-02T18:30:00.000Z', 'a time already past today is tomorrow');
  assert.equal(new Date(limitResetsAt('resets 7pm (America/Los_Angeles)', { now })).toISOString(), '2026-11-02T03:00:00.000Z');
  assert.equal(limitResetsAt('Claude reported an error', { now }), null);
});

test('two logins share sessions when their projects folders are one folder', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'accts-'));
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
  fs.mkdirSync(path.join(home, '.claude-acme'));
  fs.symlinkSync(path.join(home, '.claude', 'projects'), path.join(home, '.claude-acme', 'projects'));
  fs.mkdirSync(path.join(home, '.claude-lab', 'projects'), { recursive: true });
  assert.equal(sharesSessions(null, path.join(home, '.claude-acme'), { home }), true);
  assert.equal(sharesSessions(null, path.join(home, '.claude-lab'), { home }), false);
  fs.rmSync(home, { recursive: true, force: true });
});

test('who a login is comes from auth status under its config dir', async () => {
  const seen = [];
  const exec = async (cmd, args, { env }) => {
    seen.push(env.CLAUDE_CONFIG_DIR ?? null);
    return { stdout: JSON.stringify({ loggedIn: true, email: 'a@b.org', orgName: 'Acme', subscriptionType: 'enterprise', accessToken: 'nope' }) };
  };
  const who = await describeLogin({ id: 'acme', configDir: '/h/.claude-acme' }, { exec });
  assert.deepEqual(who, { signedIn: true, email: 'a@b.org', org: 'Acme', plan: 'enterprise' });
  assert.deepEqual(seen, ['/h/.claude-acme']);
  assert.deepEqual(await describeLogin({ id: 'x', configDir: null }, { exec: async () => ({ stdout: '{"loggedIn":false}' }) }), { signedIn: false });
  assert.deepEqual(await describeLogin({ id: 'x', configDir: null }, { exec: async () => { throw new Error('timed out'); } }), { signedIn: null }, 'a check that failed is not a sign-out');
});

test('an API key login reads its key from a bare file or an env file, and never says where it is', async () => {
  const files = {
    '/k/bare': 'sk-ant-api03-abc_DEF-9\n',
    '/k/env': '# comment\nexport ANTHROPIC_API_KEY=\'sk-ant-api03-xyz\'\nVITE_X=1\n',
    '/k/empty': 'ANTHROPIC_API_KEY=\n',
    '/k/other': 'OPENAI_API_KEY=sk-123\n',
  };
  const read = (name) => {
    if (!(name in files)) throw new Error('ENOENT');
    return files[name];
  };
  assert.equal(readApiKey('/k/bare', { read }), 'sk-ant-api03-abc_DEF-9');
  assert.equal(readApiKey('/k/env', { read }), 'sk-ant-api03-xyz');
  assert.equal(readApiKey('/k/empty', { read }), null);
  assert.equal(readApiKey('/k/other', { read }), null);
  assert.equal(readApiKey('/k/missing', { read }), null);

  const [, key] = listClaudeAccounts([{ folder: 'Lab', configDir: '/h/.claude-lab', label: 'Lab key', apiKeyFile: '/k/env' }], { exists: here });
  assert.equal(key.apiKeyFile, '/k/env');
  const shown = publicAccount(key);
  assert.equal(shown.kind, 'key');
  assert.equal(JSON.stringify(shown).includes('/k/'), false, 'the page is not told the path');
  const [, gone] = listClaudeAccounts([{ folder: 'Lab', configDir: '/h/.claude-lab', apiKeyFile: '/k/env' }], { exists: (p) => p !== '/k/env' });
  assert.equal(gone.present, false, 'no key file, no login');

  let asked = false;
  const exec = async () => { asked = true; return { stdout: '{}' }; };
  assert.deepEqual(await describeLogin(key, { exec, read }), { signedIn: true, email: '', org: '', plan: 'api' });
  assert.equal(asked, false, 'a key login is not asked who is signed in');
  assert.equal((await describeLogin({ ...key, apiKeyFile: '/k/empty' }, { exec, read })).signedIn, false);
});

test('an entry for Personal names it and backs it with another plan', () => {
  const entries = [
    { id: 'personal', label: 'Ultra', fallback: 'max' },
    { id: 'max', label: 'Max', configDir: '/h/.claude-max', fallback: 'personal' },
    { folder: 'Acme', configDir: '/h/.claude-acme', fallback: 'personal' },
  ];
  const accounts = listClaudeAccounts(entries, { exists: here });
  assert.deepEqual(accounts.map((a) => [a.id, a.label, a.fallback]), [[PERSONAL, 'Ultra', 'max'], ['max', 'Max', PERSONAL], ['acme', 'Acme', PERSONAL]]);
  assert.equal(claudeLoginFor({ target: 'Chat.mrbl', entries, exists: here }).id, PERSONAL);
  const stand = claudeLoginFor({ target: 'Chat.mrbl', entries, out: new Set([PERSONAL]), exists: here });
  assert.deepEqual([stand.id, stand.how, stand.from, stand.configDir], ['max', 'fallback', PERSONAL, '/h/.claude-max']);
  assert.equal(claudeLoginFor({ target: 'Chat.mrbl', entries, choice: PERSONAL, out: new Set([PERSONAL]), exists: here }).id, 'max', 'a hand pick of Personal falls back too');
  assert.equal(claudeLoginFor({ target: 'Chat.mrbl', entries, choice: 'max', exists: here }).id, 'max', 'Max can be picked by hand');
  assert.equal(claudeLoginFor({ target: 'Acme/x.mrbl', entries, out: new Set(['acme', PERSONAL]), exists: here }).id, 'max', 'the chain goes on past an out fallback');
  assert.equal(claudeLoginFor({ target: 'Chat.mrbl', entries, out: new Set([PERSONAL, 'max']), exists: here }).id, PERSONAL, 'all out, no loop');
  assert.equal(listClaudeAccounts([{ id: 'personal', fallback: 'personal' }], { exists: here })[0].fallback, null);
});

test('logins sit under the account their group names, with other CLIs filed there by settings', () => {
  const entries = [
    { id: 'personal', label: 'Ultra', fallback: 'max' },
    { id: 'max', label: 'Max', group: 'Personal', configDir: '/h/.claude-max' },
    { folder: 'Acme', configDir: '/h/.claude-acme' },
    { id: 'north', label: 'NORTHLAB Claude', group: 'NORTHLAB', configDir: '/h/.claude-north', unavailable: true },
  ];
  const accounts = listClaudeAccounts(entries, { exists: here });
  assert.deepEqual(accountGroups(accounts, { codex: 'NORTHLAB' }), [
    { id: 'personal', label: 'Personal', logins: [PERSONAL, 'max'], providers: [] },
    { id: 'acme', label: 'Acme', logins: ['acme'], providers: [] },
    { id: 'northlab', label: 'NORTHLAB', logins: ['north'], providers: ['codex'] },
  ]);
  const north = accounts.find((a) => a.id === 'north');
  assert.deepEqual([north.present, publicAccount(north).unavailable, publicAccount(north).group], [false, true, 'NORTHLAB']);
  assert.equal(claudeLoginFor({ target: 'x.mrbl', entries, choice: 'north', exists: here }).id, PERSONAL, 'an unavailable login is never used');
  assert.deepEqual(accountGroups(listClaudeAccounts([], { exists: here })), [{ id: 'personal', label: 'Personal', logins: [PERSONAL], providers: [] }]);
});
