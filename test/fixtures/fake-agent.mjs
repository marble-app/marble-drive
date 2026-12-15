#!/usr/bin/env node
// A stand-in for `claude -p` or `cursor-agent -p`, driven by a script instead
// of a model. It does what a real CLI does with Marble: starts the MCP bridge it
// was configured with, speaks MCP to it, and prints a JSON line per thing that
// happens. The runner cannot tell it from the real thing, which is the point.

import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import readline from 'node:readline';

const script = JSON.parse(process.env.FAKE_SCRIPT ?? '[]');
// Background work the CLI is carrying, by id: a subagent or a backgrounded
// command that outlives the message the agent has already sent.
const background = new Set();
const mcp = process.env.FAKE_MCP ? JSON.parse(process.env.FAKE_MCP) : null;
const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The first line is the prompt (its later lines are context and ignored).
// Anything after that which parses as a control_response answers an ask.
const stdin = readline.createInterface({ input: process.stdin });
const answers = [];
let waiter = null;
const users = [];
let userWaiter = null;
const nextUser = () => (users.length ? Promise.resolve(users.shift()) : new Promise((resolve) => { userWaiter = resolve; }));
let prompt = null;
let promptReady;
const promptSeen = new Promise((resolve) => { promptReady = resolve; });
stdin.on('line', (line) => {
  if (prompt === null) {
    prompt = line;
    promptReady();
    return;
  }
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  // A user message on the same process: the next exchange (an answer's "now
  // write it").
  if (msg?.type === 'user') {
    if (userWaiter) { const w = userWaiter; userWaiter = null; w(msg); } else users.push(msg);
    return;
  }
  if (msg?.type !== 'control_response') return;
  if (waiter) { const w = waiter; waiter = null; w(msg); } else answers.push(msg);
});
const nextAnswer = () => (answers.length ? Promise.resolve(answers.shift()) : new Promise((resolve) => { waiter = resolve; }));
await promptSeen;

let bridge = null;
let nextId = 1;
const pending = new Map();

async function rpc(method, params) {
  if (!bridge) {
    bridge = spawn(mcp.command, mcp.args, { env: { ...process.env, ...mcp.env }, stdio: ['pipe', 'pipe', 'inherit'] });
    readline.createInterface({ input: bridge.stdout }).on('line', (line) => {
      const message = JSON.parse(line);
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    });
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake', version: '0' } });
    bridge.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  }
  const id = nextId++;
  const reply = new Promise((resolve) => pending.set(id, resolve));
  bridge.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  return reply;
}

const vars = {};
const resolve = (value) => {
  if (Array.isArray(value)) return value.map(resolve);
  if (value && typeof value === 'object') {
    if (typeof value.$ref === 'string') {
      return value.$ref.split('.').reduce((at, key) => at?.[key], vars);
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v)]));
  }
  return value;
};

out({ kind: 'session', id: process.env.FAKE_RESUME || `fake-${process.pid}` });
out({ kind: 'text', text: `prompt:${prompt.split('\n')[0]}` });

for (const step of script) {
  if (step.ignoreTerm) process.on('SIGTERM', () => {});
  // Text arriving in pieces, the way a CLI streams a long answer: one delta
  // per chunk, and usually a `say` after it for the finished message.
  if (step.stream) {
    for (const chunk of step.stream) {
      out({ kind: 'delta', text: chunk });
      await sleep(step.every ?? 40);
    }
  }
  if (step.say) {
    if (!step.stream) out({ kind: 'delta', text: step.say.slice(0, 3) });
    out({ kind: 'text', text: step.say });
  }
  // What the runner put in this process's environment, said back as text.
  if (step.sayEnv) out({ kind: 'text', text: `${step.sayEnv}=${process.env[step.sayEnv] ?? ''}` });
  if (step.sleep) await sleep(step.sleep);
  // What a CLI does when it needs the person: print the prompt, wait for the
  // answer on stdin, say what it got.
  if (step.ask) {
    const requestId = `ask-${nextId++}`;
    out({ kind: 'ask', requestId, tool: step.ask.tool, input: step.ask.input ?? {} });
    const msg = await nextAnswer();
    const r = msg.response?.response ?? {};
    out({ kind: 'text', text: `answered:${r.behavior}${r.updatedInput?.answers ? ':' + Object.values(r.updatedInput.answers).join(',') : ''}` });
  }
  // Wait for the next user message on stdin; `echo` says what it was.
  if (step.awaitUser) {
    const msg = await nextUser();
    if (step.echo) out({ kind: 'text', text: `asked:${msg.message?.content ?? ''}` });
  }
  if (step.silent) await sleep(step.silent);
  // A result that is not the end: what a real CLI prints when it has answered
  // but is still carrying work, or when it flushes a queued notification
  // before it starts on the prompt at all.
  if (step.done) out({ kind: 'done', ok: true });
  if (step.bg) {
    if (step.bg === 'start') background.add(step.id ?? 'task');
    else background.delete(step.id ?? 'task');
    out({ kind: 'background', pending: background.size });
  }
  // A process that will not leave on its own: the timer is what keeps it up
  // once the runner has closed its stdin.
  if (step.hang) {
    setInterval(() => {}, 1_000);
    await new Promise(() => {});
  }
  if (step.call) {
    const callId = `call-${nextId}`;
    const args = resolve(step.args ?? {});
    out({ kind: 'call', name: step.call, input: args, callId });
    const reply = await rpc('tools/call', { name: step.call, arguments: args });
    const text = reply.result?.content?.[0]?.text ?? '{}';
    const body = JSON.parse(text);
    if (step.as) vars[step.as] = body;
    out({ kind: 'result', callId, ok: !reply.result?.isError, summary: text.slice(0, 200) });
  }
  // A CLI's own tool (Bash, Read, …): the host only ever sees the call and
  // the result, never a bridge round trip.
  if (step.tool) {
    const callId = `call-${nextId++}`;
    out({ kind: 'call', name: step.tool, input: step.input ?? {}, callId });
    out({ kind: 'result', callId, ok: step.ok !== false, denied: step.denied === true, summary: step.summary ?? '' });
  }
  // The same tool, its call and its result apart: a foreground command that
  // runs silent in between.
  if (step.toolStart) out({ kind: 'call', name: step.toolStart, input: {}, callId: step.id });
  if (step.toolEnd) out({ kind: 'result', callId: step.toolEnd, ok: true, denied: false, summary: '' });
  // What a full agent does that a documents agent cannot: write the file
  // itself, with no op and no bridge. The host hears it from the watcher.
  if (step.write) {
    await fsp.writeFile(step.write.file, step.write.text);
    out({ kind: 'text', text: `wrote ${step.write.file}` });
  }
  // What a CLI says when asked to resume a session it no longer has.
  if (step.lostWhenResumed && process.env.FAKE_RESUME) {
    out({ kind: 'done', ok: false, error: step.lostWhenResumed });
    bridge?.kill();
    process.exit(1);
  }
  if (step.fail) {
    out({ kind: 'done', ok: false, error: step.fail });
    bridge?.kill();
    process.exit(1);
  }
  if (step.exit !== undefined) {
    bridge?.kill();
    process.exit(step.exit);
  }
}

out({ kind: 'done', ok: true });
bridge?.kill();
// What a CLI reading stream-json does after its result: wait for more input,
// and leave only when stdin closes.
if (script.some((step) => step.lingerUntilEof)) await new Promise((resolve) => stdin.on('close', resolve));
process.exit(0);
