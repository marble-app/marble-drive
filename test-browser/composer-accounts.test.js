// The composer's Account choice: a drive with more than one account to pay
// with offers the account first (Personal, Acme, NORTHLAB), the CLI choice holds
// only what that account pays for, and an account with two Claude plans wears
// the one in use as a tag that swaps them.

import assert from 'node:assert/strict';
import test from 'node:test';

import { GARDEN, startDrive } from './harness.js';

const host = await startDrive({ documents: { garden: GARDEN } });
test.after(() => host.close());

// The real provider list's shape, with the two agents the setups name.
const PROVIDERS = [
  {
    id: 'claude-subscription',
    label: 'Claude',
    installed: true,
    signedIn: true,
    detail: 'signed in',
    defaultModel: null,
    models: [
      { id: 'haiku', label: 'Haiku 4.5' },
      { id: 'sonnet', label: 'Sonnet 5' },
      { id: 'opus', label: 'Opus 5.6' },
      { id: 'fable', label: 'Fable 5.2' },
    ],
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    modes: [{ id: 'auto', label: 'Auto' }, { id: 'plan', label: 'Plan' }],
  },
  {
    id: 'cursor',
    label: 'Cursor',
    installed: true,
    signedIn: true,
    detail: 'signed in',
    defaultModel: null,
    models: [{ id: 'auto', label: 'Cursor models' }, { id: 'grok-4.7', label: 'Grok 4.7' }],
    efforts: [],
    modes: [{ id: 'agent', label: 'Run Everything' }],
  },
  {
    id: 'codex',
    label: 'Codex',
    installed: true,
    signedIn: true,
    detail: 'signed in with ChatGPT',
    defaultModel: null,
    // Codex's catalog: each model with its own efforts, first is its default.
    models: [
      { id: 'gpt-6-astra', label: 'GPT-6-Astra', hasBare: true, efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'].map((id) => ({ id, label: id })) },
      { id: 'gpt-5.6-luna', label: 'GPT-5.6-Luna', hasBare: true, efforts: ['low', 'medium', 'high'].map((id) => ({ id, label: id })) },
    ],
    efforts: ['low', 'medium', 'high', 'xhigh'],
    modes: [{ id: 'full', label: 'Full access' }, { id: 'workspace', label: 'Workspace' }, { id: 'read', label: 'Read only' }],
  },
];

const ACCOUNTS = (ultraUsed = 40) => ({
  accounts: [
    { id: 'personal', label: 'Ultra', group: 'Personal', folders: [], present: true, paused: false, fallback: 'max', kind: 'login', meter: { id: 'claude-subscription', available: true, used: ultraUsed } },
    { id: 'max', label: 'Max', group: 'Personal', folders: [], present: true, paused: false, fallback: 'personal', kind: 'login' },
    { id: 'acme', label: 'Acme', group: 'Acme', folders: ['Acme'], present: true, paused: false, fallback: null, kind: 'login' },
    { id: 'lab-key', label: 'NORTHLAB', group: 'NORTHLAB', folders: [], present: false, unavailable: true, paused: true, fallback: 'personal', kind: 'key' },
  ],
  groups: [
    { id: 'personal', label: 'Personal', logins: ['personal', 'max'], providers: [] },
    { id: 'acme', label: 'Acme', logins: ['acme'], providers: [] },
    { id: 'northlab', label: 'NORTHLAB', logins: ['lab-key'], providers: ['codex'] },
  ],
});

async function mount({ accounts = ACCOUNTS(), meta = null, width = 1400, ready = 'input[name="group"][value="personal"]' } = {}) {
  await host.reset();
  const { page, errors } = await host.newPage();
  await page.goto(`${host.base}/a/garden`);
  await page.waitForFunction(() => Boolean(window.marble?.agent && customElements.get('marble-conversation')));
  await page.setViewportSize({ width: Math.max(width, 600), height: 800 });
  await page.evaluate(([providers, accounts, meta, width]) => {
    window.updates = [];
    window.marble.agent = {
      ...window.marble.agent,
      providers: async () => providers,
      accounts: async () => accounts,
      update: async (id, patch) => { window.updates.push(patch); return {}; },
      ...(meta ? { conversation: async (id) => ({ meta: { id, title: 'Accounts', ...meta }, messages: [] }) } : {}),
    };
    const el = document.createElement('marble-conversation');
    el.setAttribute('data-marble-transient', '');
    if (meta) el.setAttribute('conversation', 'aaaaaaaaaaaa');
    el.style.cssText = `position:fixed;right:0;top:0;width:${width}px;height:100vh;`;
    document.body.append(el);
  }, [PROVIDERS, accounts, meta, width]);
  const view = page.locator('body > marble-conversation');
  await view.locator(ready).waitFor({ state: 'attached' });
  return { page, errors, view };
}

const settled = (view) => view.evaluate(() => new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 80)));
}));

const pick = (view, name, value) => view.evaluate((el, [n, v]) => {
  el.shadowRoot.querySelector(`input[name="${n}"][value="${v}"]`).click();
}, [name, value]);

/** What the row offers: each choice's options, the checked one, the
 *  disabled ones, and whether the CLI choice shows at all. */
const row = (view) => view.evaluate((el) => {
  const root = el.shadowRoot;
  const seg = (name) => [...root.querySelectorAll(`input[name="${name}"]`)].map((input) => ({
    id: input.value,
    text: input.nextElementSibling.firstChild.textContent.trim(),
    tag: input.nextElementSibling.querySelector('.seg-tag')?.textContent ?? '',
    checked: input.checked,
    disabled: input.disabled,
  }));
  return {
    groups: seg('group'),
    clis: seg('agent'),
    models: seg('model').map((item) => item.id),
    cliShown: !root.querySelector('.picker-agent').hidden,
    groupShown: !root.querySelector('.picker-group').hidden,
    oldAccountShown: !root.querySelector('.picker-account').hidden,
    pending: el.pendingAccount ?? null,
  };
});

test('the account comes first: Personal wears its plan, and the CLI choice narrows to the account', async () => {
  const { view, errors } = await mount();
  await settled(view);
  let now = await row(view);
  assert.equal(now.groupShown, true);
  assert.equal(now.oldAccountShown, false, 'the old Account menu gives way');
  assert.deepEqual(now.groups.map((g) => [g.id, g.text, g.tag]), [['personal', 'Personal', 'Ultra'], ['acme', 'Acme', ''], ['northlab', 'NORTHLAB', ''], ['cli-cursor', 'Cursor', '']], 'a ready CLI no account names is its own');
  assert.equal(now.groups.find((g) => g.checked).id, 'personal');
  assert.deepEqual(now.clis.map((c) => c.id), ['claude-subscription']);
  assert.equal(now.cliShown, false, 'one CLI, nothing to choose');
  assert.ok(now.models.includes('opus'));

  await pick(view, 'group', 'northlab');
  await settled(view);
  now = await row(view);
  assert.equal(now.groups.find((g) => g.checked).id, 'northlab');
  assert.deepEqual(now.clis.map((c) => [c.id, c.checked, c.disabled]), [['claude-subscription', false, true], ['codex', true, false]]);
  assert.equal(now.cliShown, true);
  assert.ok(now.models.includes('gpt-6-astra'), 'NORTHLAB offers the GPT models');

  await pick(view, 'group', 'acme');
  await settled(view);
  now = await row(view);
  assert.equal(now.groups.find((g) => g.checked).id, 'acme');
  assert.deepEqual(now.clis.map((c) => c.id), ['claude-subscription']);
  assert.ok(now.models.includes('opus'));
  assert.equal(now.pending, 'acme');
  assert.deepEqual(errors, []);
});

test('a press on the plan tag swaps Ultra and Max, without opening the menu', async () => {
  const { view, errors } = await mount();
  await settled(view);
  const tag = view.locator('[data-seg="group"] .seg-current .seg-tag');
  const box = await tag.boundingBox();
  await view.page().mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await settled(view);
  let now = await row(view);
  assert.equal(now.groups[0].tag, 'Max');
  assert.equal(now.pending, 'max');
  const again = await tag.boundingBox();
  await view.page().mouse.click(again.x + again.width / 2, again.y + again.height / 2);
  await settled(view);
  now = await row(view);
  assert.equal(now.groups[0].tag, 'Ultra');
  assert.equal(now.pending, 'personal');
  assert.equal(await view.evaluate((el) => el.shadowRoot.querySelector('[data-seg="group"]').classList.contains('is-open')), false);
  // In the open menu the tag on the chosen account swaps it too.
  await view.locator('[data-seg="group"] .seg-current').click({ position: { x: 8, y: 8 } });
  const inMenu = view.locator('input[name="group"][value="personal"] + span .seg-tag');
  await inMenu.waitFor({ state: 'visible' });
  const box3 = await inMenu.boundingBox();
  await view.page().mouse.click(box3.x + box3.width / 2, box3.y + box3.height / 2);
  await settled(view);
  assert.equal((await row(view)).pending, 'max');
  assert.deepEqual(errors, []);
});

test('the setups follow the account: Claude ones on Personal, Codex on NORTHLAB', async () => {
  const { view, errors } = await mount();
  await settled(view);
  const presets = () => view.evaluate((el) => [...el.shadowRoot.querySelectorAll('input[name="preset"]')].map((input) => input.value).sort());
  assert.deepEqual(await presets(), ['fable-high', 'opus-high', 'sonnet-high']);
  await view.locator('[data-seg="group"] .seg-current').click({ position: { x: 8, y: 8 } });
  await view.locator('input[name="group"][value="northlab"]').click();
  await settled(view);
  assert.deepEqual(await presets(), ['codex-high']);
  assert.deepEqual(errors, []);
});

test('with Ultra used up the tag says Max, and Claude stays open', async () => {
  const { view, errors } = await mount({ accounts: ACCOUNTS(100) });
  await settled(view);
  const now = await row(view);
  assert.equal(now.groups[0].tag, 'Max');
  assert.equal(now.clis.find((c) => c.id === 'claude-subscription').disabled, false);
  assert.ok(!(await view.evaluate((el) => [...el.shadowRoot.querySelectorAll('input[name="model"]')].every((input) => input.disabled))), 'models are not locked');
  assert.deepEqual(errors, []);
});

test('a started Codex chat opens on NORTHLAB, and picking Claude in Acme saves the login', async () => {
  const { view, errors } = await mount({ meta: { provider: 'codex', model: 'gpt-6-astra', effort: 'high' } });
  await settled(view);
  let now = await row(view);
  assert.equal(now.groups.find((g) => g.checked)?.id, 'northlab');
  await pick(view, 'group', 'acme');
  await settled(view);
  now = await row(view);
  assert.equal(now.clis.find((c) => c.checked).id, 'claude-subscription');
  const updates = await view.page().evaluate(() => window.updates);
  assert.ok(updates.some((patch) => patch.account === 'acme'), JSON.stringify(updates));
  assert.ok(updates.some((patch) => patch.provider === 'claude-subscription'), JSON.stringify(updates));
  assert.deepEqual(errors, []);
});

test('a drive with one account keeps the CLI row as it was', async () => {
  const { view, errors } = await mount({
    ready: 'input[name="agent"][value="codex"]',
    accounts: { accounts: [{ id: 'personal', label: 'Personal', group: 'Personal', folders: [], present: true }], groups: [{ id: 'personal', label: 'Personal', logins: ['personal'], providers: [] }] },
  });
  await settled(view);
  const now = await row(view);
  assert.equal(now.groupShown, false);
  assert.equal(now.cliShown, true);
  assert.deepEqual(now.clis.map((c) => c.id).sort(), ['claude-subscription', 'codex', 'cursor']);
  assert.deepEqual(errors, []);
});

test('the account is a word in the main row, its plan a tag of its own', async () => {
  const { view, errors } = await mount({ width: 420 });
  await settled(view);
  const word = await view.evaluate((el) => {
    const box = el.shadowRoot.querySelector('[data-seg="group"]');
    const current = box.querySelector('.seg-current');
    return {
      drop: box.classList.contains('is-drop'),
      inRow: Boolean(box.closest('.setup-row')),
      text: current?.firstChild?.textContent ?? '',
      tag: current?.querySelector('.seg-tag')?.textContent ?? '',
      shown: Boolean(current && current.getBoundingClientRect().width > 0),
    };
  });
  assert.deepEqual(word, { drop: true, inRow: true, text: 'Personal', tag: 'Ultra', shown: true });
  assert.deepEqual(errors, []);
});
