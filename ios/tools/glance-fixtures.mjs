#!/usr/bin/env node
// Writes the boards the app's gallery photographs and its tests measure
// (ios/Marble/Resources/Fixtures/Boards), from the made-up drives in
// test/fixtures/glance-scenarios.js, through the drive's own composers.
//
//   node ios/tools/glance-fixtures.mjs            the rules' boards
//   node ios/tools/glance-fixtures.mjs --model    and a model's design of each,
//                                                 asked as the drive asks it
//
// --model runs `claude -p` with the glance-boards skill as its system
// prompt (Haiku for the agents, Sonnet for the drive, as the drive's
// defaults are) and keeps what it answered, checked against each surface's
// room, beside the rules' board as <name>.model.json.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { agentEntries, composeBoard, designBrief, readDesign } from '../../server/glance-board.js';
import { composeDrive, driveBrief, driveFacts, readDriveDesign } from '../../server/glance-drive.js';
import { agentScenarios, DRIVE_TIMES, NOW, sampleDay, sampleProjects, sanDiego } from '../../test/fixtures/glance-scenarios.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.join(root, 'ios/Marble/Resources/Fixtures/Boards');
const skillFile = path.join(root, 'agent-plugin/skills/glance-boards/SKILL.md');
const withModel = process.argv.includes('--model');
const run = promisify(execFile);

fs.mkdirSync(out, { recursive: true });
const skill = fs.readFileSync(skillFile, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();

async function ask(model, prompt) {
  const { stdout } = await run('claude', ['-p', '--model', model, '--tools', '', '--strict-mcp-config', '--setting-sources', 'project', '--system-prompt', skill, '--output-format', 'text', '--', prompt], {
    env: { ...process.env, MAX_THINKING_TOKENS: '0' }, maxBuffer: 4 << 20, timeout: 180_000,
  });
  return stdout;
}

const write = (name, board) => {
  fs.writeFileSync(path.join(out, `${name}.json`), `${JSON.stringify(board, null, 1)}\n`);
  return name;
};

const names = [];
const jobs = [];

for (const s of agentScenarios()) {
  const entries = agentEntries(s.summaries, s.asks, { now: NOW });
  const rules = composeBoard(entries, { now: NOW });
  names.push(write(`agents-${s.name}`, rules));
  if (withModel && entries.length && !s.name.startsWith('old')) {
    jobs.push(async () => {
      const prompt = ['Design the agents’ board for the phone. The agents, as of now:', '```json', JSON.stringify(designBrief(entries, { now: NOW, last: rules }), null, 1), '```', 'Answer with the design as one JSON object (mode, focus, head, short, lock, island, small, medium, large), nothing else.', 'Every name, number and state you write must be in the facts above; say nothing about an agent that they do not say.'].join('\n');
      const t = Date.now();
      const design = readDesign(await ask('haiku', prompt));
      const board = composeBoard(entries, { now: NOW, design });
      console.log(`agents-${s.name}: ${board.by} in ${((Date.now() - t) / 1000).toFixed(1)} s · ${board.head}`);
      return write(`agents-${s.name}.model`, board);
    });
  }
}

const agentsFor = { morning: 'one-working', midday: 'ask-and-work', 'before-talk': 'focus-three', evening: 'review', night: 'quiet' };
for (const { name, at } of DRIVE_TIMES) {
  const s = agentScenarios().find((x) => x.name === agentsFor[name]);
  const now = sanDiego(at);
  const agents = composeBoard(agentEntries(s.summaries, s.asks, { now: NOW }), { now: NOW });
  const facts = driveFacts({ day: sampleDay(), agents, projects: sampleProjects(), now });
  const rules = composeDrive(facts, { now });
  names.push(write(`drive-${name}`, rules));
  if (withModel) {
    jobs.push(async () => {
      const prompt = ['Design the drive’s board for the phone’s Home Screen. What the drive knows, as of now:', '```json', JSON.stringify(driveBrief(facts, { last: rules }), null, 1), '```', 'Answer with the design as one JSON object (head, sub, small, medium, large), nothing else.', 'Every name, time, number and condition you write must be in the facts above: no weather, event or deadline they do not give.'].join('\n');
      const t = Date.now();
      const design = readDriveDesign(await ask('sonnet', prompt));
      const board = composeDrive(facts, { now, design });
      console.log(`drive-${name}: ${board.by} in ${((Date.now() - t) / 1000).toFixed(1)} s · ${board.head}`);
      return write(`drive-${name}.model`, board);
    });
  }
}

// Three at a time.
const made = [];
for (let i = 0; i < jobs.length; i += 3) {
  made.push(...(await Promise.all(jobs.slice(i, i + 3).map((job) => job().catch((err) => { console.error(err.message); return null; })))));
}
const all = [...names, ...made.filter(Boolean)];
const kept = withModel ? all : [...names, ...fs.readdirSync(out).filter((f) => f.endsWith('.model.json')).map((f) => f.replace(/\.json$/, ''))];
fs.writeFileSync(path.join(out, 'index.json'), `${JSON.stringify([...new Set(kept)].sort(), null, 1)}\n`);
console.log(`${kept.length} boards in ${path.relative(root, out)}`);
