// The pure half of runtime/chat-visual.js: what the fence says, what the frame
// is handed, and what a frame is allowed to say back.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LIMITS,
  declarations,
  isDark,
  maskStreamingVisuals,
  pageDocument,
  closesFence,
  readVisualInfo,
  withoutRepeat,
  readVisualMessage,
  visualDocument,
  PAGE_CSS,
} from '../runtime/chat-visual.js';

test('the info string names a visual and carries its caption', () => {
  assert.deepEqual(readVisualInfo('marble-visual'), { caption: '' });
  assert.deepEqual(readVisualInfo('  marble-visual  Three ways to lay out the card '), { caption: 'Three ways to lay out the card' });
  assert.deepEqual(readVisualInfo('MARBLE-VISUAL Loud'), { caption: 'Loud' });
  assert.equal(readVisualInfo('html'), null);
  assert.equal(readVisualInfo('marble-visuals'), null);
  assert.equal(readVisualInfo(''), null);
  assert.equal(readVisualInfo(undefined), null);
});

test('a half-written visual never reaches the log as markup', () => {
  const closed = maskStreamingVisuals('Two ways.\n\n```marble-visual Options\n<div onclick="x">a</div>\n```\n\nPick one.');
  assert.equal(closed.visuals, 1);
  assert.equal(closed.text, 'Two ways.\n\nPick one.');

  const open = maskStreamingVisuals('Two ways.\n\n```marble-visual Options\n<div onclick="x">half');
  assert.equal(open.visuals, 1);
  assert.equal(open.text, 'Two ways.');
  assert.equal(open.text.includes('<div'), false);

  const two = maskStreamingVisuals('a\n```marble-visual\n<b>\n```\nb\n```marble-visual\n<i>\n```\nc');
  assert.equal(two.visuals, 2);
  assert.equal(two.text, 'a\nb\nc');
});

test('an ordinary code block is left alone', () => {
  const masked = maskStreamingVisuals('Run it:\n\n```bash\nnpm test\n```\n\nThen look.');
  assert.equal(masked.visuals, 0);
  assert.match(masked.text, /npm test/);
});

test('only tokens that are tokens are written into the frame', () => {
  const css = declarations({
    ink: '#111111',
    accent: 'rgb(155, 182, 207)',
    'ui-font': '"Google Sans", Roboto, sans-serif',
    // A document declares these, so a document could close the rule.
    paper: '#fff; } body { display: none } :root {',
    card: '<script>',
    faint: '',
    nonsense: 'red',
  });
  assert.match(css, /--ink: #111111;/);
  assert.match(css, /--accent: rgb\(155, 182, 207\);/);
  assert.match(css, /--ui-font: "Google Sans", Roboto, sans-serif;/);
  assert.equal(css.includes('display: none'), false);
  assert.equal(css.includes('script'), false);
  assert.equal(css.includes('--faint'), false);
  assert.equal(css.includes('nonsense'), false);
});

test('the frame is a whole document: palette, base sheet, bridge, fragment', () => {
  const html = visualDocument({
    source: '<button data-answer="Side by side">Side by side</button>',
    tokens: { ink: '#e8e6e1', paper: '#16181a', accent: '#7fa8c9' },
    dark: true,
  });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /--ink: #e8e6e1;/);
  assert.match(html, /color-scheme: dark/);
  // The fragment goes in as written — the frame's parser is the only thing
  // that ever sees it.
  assert.match(html, /<button data-answer="Side by side">Side by side<\/button>/);
  assert.match(html, /class="marble-fit"/);
  assert.match(html, /window\.marble = \{/);
  assert.match(html, /ResizeObserver/);
  assert.match(html, /\.pick\[aria-pressed="true"\]/);
});

test('paper says which scheme the frame is in', () => {
  assert.equal(isDark('#16181a'), true);
  assert.equal(isDark('#fafaf7'), false);
  assert.equal(isDark('rgb(22, 24, 26)'), true);
  assert.equal(isDark('rgba(250, 250, 247, 0.9)'), false);
  assert.equal(isDark('#123'), true);
  assert.equal(isDark('oklch(.2 0 0)'), false);
  assert.equal(isDark(''), false);
  assert.equal(isDark(undefined), false);
});

test('a frame may say three things, and nothing else', () => {
  assert.deepEqual(readVisualMessage({ marbleVisual: true, what: 'size', height: 240.4 }), { what: 'size', height: 240 });
  assert.deepEqual(readVisualMessage({ marbleVisual: true, what: 'answer', text: ' Side by side ' }), { what: 'answer', text: 'Side by side' });
  assert.deepEqual(readVisualMessage({ marbleVisual: true, what: 'draft', text: 'Stacked' }), { what: 'draft', text: 'Stacked' });

  // Not ours, malformed, or empty.
  assert.equal(readVisualMessage({ what: 'answer', text: 'x' }), null);
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'eval', text: 'x' }), null);
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'answer', text: '   ' }), null);
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'size', height: -4 }), null);
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'size', height: 'tall' }), null);
  assert.equal(readVisualMessage(null), null);
  assert.equal(readVisualMessage('size'), null);
});

test('a frame cannot fill the composer with a novel, or the page with a mile', () => {
  const long = readVisualMessage({ marbleVisual: true, what: 'answer', text: 'x'.repeat(LIMITS.answer * 3) });
  assert.equal(long.text.length, LIMITS.answer);
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'size', height: 1e9 }).height, 20_000);
});

test('a page answer is a visual that says so on its info line', () => {
  assert.deepEqual(readVisualInfo('marble-visual page'), { caption: '', page: true });
  assert.deepEqual(readVisualInfo('marble-visual page  The day '), { caption: 'The day', page: true });
  // A caption that starts with the word is still a caption.
  assert.deepEqual(readVisualInfo('marble-visual Page layouts'), { caption: 'Page layouts' });
  assert.deepEqual(readVisualInfo('marble-visual pages to read'), { caption: 'pages to read' });
});

test('a page is set in the page sheet, flush, with the records runtime that runs its parts', () => {
  const doc = pageDocument({ source: '<p>It is 2:41 am.</p><figure class="beside"><svg viewBox="0 0 10 10"></svg></figure>', records: 'window.marbleRecords = { says: "</script>" };', tokens: { ink: '#111111', paper: '#fafaf7' } });
  assert.match(doc, /<p>It is 2:41 am\.<\/p>/);
  assert.match(doc, /figure\.beside \{ float: right/);
  assert.match(doc, /ol\.steps/);
  assert.match(doc, /data-flush/);
  assert.match(doc, /window\.marbleRecords = \{ says: "<\\\/script>" \}/, 'the runtime cannot close its own script early');
  assert.match(doc, /svg\[viewBox\]/, 'drawings are kept near the size they were drawn at');
  // Without a runtime the page is still a page: its words and drawings stand.
  assert.doesNotMatch(pageDocument({ source: '<p>x</p>' }), /marbleRecords/);
});

test('a page that repeats the paragraph above it drops its copy, and nothing else', () => {
  const page = '<p><b>Swap the cable first.</b> Many USB-C cables only charge.</p><ol class="steps"><li>One</li></ol>';
  assert.equal(withoutRepeat(page, 'Swap the cable first. Many USB-C cables only charge.'), '<ol class="steps"><li>One</li></ol>');
  assert.equal(withoutRepeat(page, 'Here is how to fix it, step by step, from the top.'), page);
  assert.equal(withoutRepeat(page, ''), page);
  assert.equal(withoutRepeat('<figure></figure><p>Swap the cable first. Many USB-C cables only charge.</p>', 'Swap the cable first. Many USB-C cables only charge.'), '<figure></figure><p>Swap the cable first. Many USB-C cables only charge.</p>', 'only an opening paragraph is a repeat');
});

test('a fence of four backticks is a fence, and closes only on four or more', () => {
  const four = 'Here.\n````marble-visual page\n<p>Says ```x``` inside.</p>\n```\n<p>still the page</p>\n````\nAfter.';
  assert.deepEqual(maskStreamingVisuals(four), { text: 'Here.\nAfter.', visuals: 1 });
  assert.equal(closesFence('````', '````'), true);
  assert.equal(closesFence('```', '````'), false, 'a shorter run is part of the block');
  assert.equal(closesFence('`````', '````'), true);
  assert.equal(closesFence('~~~', '```'), false, 'tildes do not close backticks');
  assert.equal(closesFence('``` js', '```'), false, 'a closing fence carries no info');
  assert.deepEqual(maskStreamingVisuals('~~~marble-visual\n<b>x</b>\n~~~'), { text: '', visuals: 1 });
});

test('the page is set the way the mockups are: reading voice, the answer as headline, values in sentences', () => {
  const doc = pageDocument({ source: '<p class="say">Hi.</p><h1>About 59 g</h1>' });
  for (const rule of ['p.say', 'h1 {', 'input.token', '.ask {', '.pick {', '.checks', 'button.primary']) assert.ok(doc.includes(rule), rule);
});

test('a page answer is set in one serif and runs the page kit', () => {
  assert.doesNotMatch(PAGE_CSS.replace(/\/\*[\s\S]*?\*\//g, ''), /sans-serif/, 'no sans serif anywhere in a page answer');
  const doc = pageDocument({ source: '<p>Boil for <button class="timer" data-timer="6:30">6:30</button>.</p>', kit: 'window.kit = "</script>";' });
  assert.match(doc, /window\.kit = "<\\\/script>"/, 'the kit rides in the frame, its closing tags escaped');
  assert.match(PAGE_CSS, /button\.timer/);
});

test('a link in a page opens through the host, and only on the web', () => {
  assert.deepEqual(readVisualMessage({ marbleVisual: true, what: 'open', href: 'https://support.apple.com/120340' }), { what: 'open', href: 'https://support.apple.com/120340' });
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'open', href: 'javascript:alert(1)' }), null);
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'open', href: 'not a url' }), null);
});
