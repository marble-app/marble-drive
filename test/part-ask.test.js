// A change to a part about to be shared, asked for in words: what the model is
// told, and what is made of its answer.
import assert from 'node:assert/strict';
import test from 'node:test';

import { askForPart, askPrompt, PROMPT_MAX, readBlocks } from '../server/part-ask.js';

const quiet = { error() {} };
const BODY = { title: 'Trip', ask: 'make it blue', html: '<p data-marble-id="a">Hi</p>' };
const side = (result) => ({ run: async () => ({ code: 0, stdout: '', stderr: '', ...result }) });

test('an answer’s blocks become changes, and what is said around them does not', () => {
  const { ops, say } = readBlocks('Here you go:\n=== replace a\n```html\n<p data-marble-id="a">Hello</p>\n```\n=== remove "b"\n=== style\n<style>p { color: blue; }</style>\n=== script own-0 ===\nlet a = 1 === 2;\n=== replace c\nnot markup\n=== say\nIt is blue\nnow.');
  assert.deepEqual(ops, [
    { type: 'replace', id: 'a', html: '<p data-marble-id="a">Hello</p>' },
    { type: 'remove', id: 'b' },
    { type: 'style', css: 'p { color: blue; }' },
    { type: 'script', id: 'own-0', text: 'let a = 1 === 2;' },
  ]);
  assert.equal(say, 'It is blue now.');
  assert.deepEqual(readBlocks('Sorry, no.'), { ops: [], say: '' });
});

test('the model is told what is picked, by name or by where a script drew it', () => {
  const prompt = askPrompt({ ...BODY, picks: [{ id: 'a', kind: 'paragraph', says: 'Hi' }, { at: 'list', tag: 'li', text: 'Camera' }], hidden: true });
  assert.match(prompt, /- the paragraph with data-marble-id="a", which reads "Hi"/);
  assert.match(prompt, /- a <li> a script draws inside data-marble-id="list", which reads "Camera"/);
  assert.match(prompt, /too long to show/);
  assert.match(prompt, /make it blue$/);
});

test('what went wrong is said in words, and nothing is asked that cannot be answered', async () => {
  const ask = (body, options) => askForPart({ ...BODY, ...body }, { log: quiet, ...options });
  assert.equal((await ask({ ask: ' ' })).status, 400);
  assert.equal((await ask({})).status, 503);
  assert.equal((await ask({}, { side: side({ missing: true }) })).status, 503);
  assert.equal((await ask({ html: 'é'.repeat(PROMPT_MAX / 2) }, { side: side() })).status, 413);
  assert.equal((await ask({}, { side: side({ timedOut: true, code: null }) })).status, 504);
  assert.equal((await ask({}, { side: side({ code: 1 }) })).status, 502);
  assert.equal((await ask({}, { side: side({ stdout: 'Hm.' }) })).status, 502);
  assert.deepEqual(await ask({}, { side: side({ stdout: '=== say\nIt has no price.' }) }), { ops: [], say: 'It has no price.' });
});
