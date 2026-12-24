import assert from 'node:assert/strict';
import test from 'node:test';

import { TOOL_SCHEMAS } from '../server/agent/tools.js';
import { INSTRUCTIONS, instructionsFor } from '../server/agent/instructions.js';
import { runCommand } from '../server/agent/providers/exec.js';

test('the instructions name every tool and the rules the tools enforce', () => {
  for (const { name } of TOOL_SCHEMAS) {
    const text = ['check_document', 'affordance_script'].includes(name) ? instructionsFor('full') : INSTRUCTIONS;
    assert.ok(text.includes(name), name);
  }
  assert.match(INSTRUCTIONS, /read before you edit/i);
  assert.match(INSTRUCTIONS, /refused/i);
  assert.match(INSTRUCTIONS, /data-marble-id/);
  assert.ok(INSTRUCTIONS.includes('"type":"setText"'));
});

test('a documents agent is told to insert a stub that matches the surrounding UI, then refine it in stages', () => {
  assert.match(INSTRUCTIONS, /insert a stub/i);
  assert.match(INSTRUCTIONS, /surrounding/i);
  assert.match(INSTRUCTIONS, /in stages/i);
  assert.match(INSTRUCTIONS, /three to six stages/i);
  assert.match(INSTRUCTIONS, /whole, plainer version/i);
});

test('a stage keeps its ids, names itself in the note, and retires its filler', () => {
  for (const text of [INSTRUCTIONS, instructionsFor('full')]) {
    assert.match(text, /keeps the id from the stage that introduced it/i);
    assert.match(text, /never remove an element to reinsert its finished form/i);
    assert.match(text, /Stage 2 of 4/);
    assert.match(text, /page itself never narrates/i);
    assert.match(text, /filler/i);
    assert.match(text, /read_guide "Growing the open page"/);
  }
});

test('a full agent grows a document the person is viewing instead of Writing the finished subtree', () => {
  const full = instructionsFor('full');
  assert.match(full, /person is viewing/i);
  assert.match(full, /do not Write the finished/i);
  assert.match(full, /in stages/i);
});

test('a probe reports what the command printed and how it exited', async () => {
  const result = await runCommand(process.execPath, ['-e', 'console.log("hi"); console.error("there"); process.exit(3)']);
  assert.equal(result.code, 3);
  assert.equal(result.stdout, 'hi\n');
  assert.equal(result.stderr, 'there\n');
  assert.equal(result.missing, false);
});

test('a command that is not installed is missing, not an error', async () => {
  const result = await runCommand('marble-definitely-not-a-command', ['--version']);
  assert.equal(result.missing, true);
  assert.equal(result.code, null);
});

test('a probe that hangs is stopped at its timeout', async () => {
  const started = Date.now();
  const result = await runCommand(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { timeout: 200 });
  assert.equal(result.timedOut, true);
  assert.ok(Date.now() - started < 2000);
});

test('an aborted command kills the child and reports aborted', async () => {
  const ac = new AbortController();
  const started = Date.now();
  const running = runCommand(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], {
    timeout: 2000,
    signal: ac.signal,
  });
  await new Promise((resolve) => setTimeout(resolve, 40));
  ac.abort();
  const result = await running;
  assert.equal(result.aborted, true);
  assert.ok(Date.now() - started < 2000);
});

test('onStdout sees each chunk as the child writes', async () => {
  const chunks = [];
  const result = await runCommand(
    process.execPath,
    ['-e', 'process.stdout.write("hello"); process.stdout.write(" "); process.stdout.write("there");'],
    { onStdout: (chunk) => chunks.push(String(chunk)) },
  );
  assert.equal(result.stdout, 'hello there');
  assert.ok(chunks.join('').includes('hello'));
  assert.ok(chunks.length >= 1);
});

test('a probe gets exactly the environment it is given', async () => {
  const result = await runCommand(process.execPath, ['-e', 'console.log(process.env.MARBLE_PROBE ?? "unset")'], {
    env: { PATH: process.env.PATH, MARBLE_PROBE: 'seen' },
  });
  assert.equal(result.stdout.trim(), 'seen');
});

test('an agent is told the file is the state and the markers need the document\'s own script', () => {
  const full = instructionsFor('full');
  assert.match(full, /The file is the app's state/);
  assert.match(full, /window\.marble\.op/);
  assert.match(full, /localStorage or a shadow root/);
  assert.match(full, /host ships no affordances/);
  assert.match(full, /affordance_script/);
  assert.match(full, /create_document from a starter/);
  // A documents agent cannot insert a whole affordance script under the op size
  // limit, so it is pointed at what it can do: markers already wired, starters.
  assert.match(INSTRUCTIONS, /host ships none/);
  assert.match(INSTRUCTIONS, /start a new document from a starter/);
  assert.match(INSTRUCTIONS, /window\.marble\.op/);
});

test('in the Chat app every agent answers with a page; anywhere else in words under the widget, and a reply is never a build', () => {
  for (const [capability, kind] of [['documents', 'drive'], ['full', 'drive'], ['full', 'project']]) {
    const where = `${capability}/${kind}`;
    const page = instructionsFor(capability, kind, 'page');
    const widget = instructionsFor(capability, kind);
    assert.equal(instructionsFor(capability, kind, 'widget'), widget, `${where}: words under the widget unless the Chat app asks`);
    for (const text of [page, widget]) {
      assert.match(text, /A reply in the chat is not a build/, where);
      assert.doesNotMatch(text, /a marble-visual card\)/, `${where}: a chat visual is not a build that needs the design pages read first`);
    }
    assert.match(page, /An answer with parts is one fenced block tagged `marble-visual page`/, where);
    assert.match(page, /The answer comes first, plainly/, where);
    assert.doesNotMatch(page, /host draws this turn as a widget/, where);
    assert.match(widget, /host draws this turn as a widget/, where);
    assert.match(widget, /Write no `marble-visual page`/, where);
    assert.doesNotMatch(widget, /The answer comes first, plainly/, `${where}: no page rules where no page is written`);
    assert.ok(widget.length < page.length - 15000, `${where}: an agent outside the Chat app carries none of the page's examples`);
  }
});

test('an agent at work outside the Chat app ends on a report: words first, then a page that shows what changed', () => {
  for (const [capability, kind] of [['documents', 'drive'], ['full', 'drive'], ['full', 'project']]) {
    const where = `${capability}/${kind}`;
    const report = instructionsFor(capability, kind, 'report');
    assert.match(report, /One or two plain sentences first/, where);
    assert.match(report, /what you checked and what you did not/, where);
    assert.match(report, /reply with a report of what you/, where);
    assert.doesNotMatch(report, /Write no `marble-visual page`/, where);
    assert.doesNotMatch(report, /short plain-language summary/, where);
    assert.doesNotMatch(report, /The answer comes first, plainly/, `${where}: the Chat app's rules stay in the Chat app`);
    assert.ok(report.length < instructionsFor(capability, kind, 'page').length - 15000, `${where}: the parts are read when they are needed`);
  }
  assert.match(instructionsFor('full', 'drive', 'report'), /marble-drive:reporting-back/);
  const documents = instructionsFor('documents', 'drive', 'report');
  assert.doesNotMatch(documents, /marble-drive:reporting-back/, 'a documents agent has no skills to load');
  assert.match(documents, /class="checked"/, 'so it is given the parts');
});
