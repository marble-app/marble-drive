// The pure half of runtime/chat-visual.js: what the fence says, what the frame
// is handed, and what a frame is allowed to say back.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LIMITS,
  declarations,
  isDark,
  maskStreamingVisuals,
  innerDocument,
  pageDocument,
  pageInner,
  closesFence,
  readVisualInfo,
  withoutRepeat,
  readVisualMessage,
  visualDocument,
  holdPictures,
  partialPage,
  readArriving,
  FRAME_CSP,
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
  const html = innerDocument({
    source: '<button data-answer="Side by side">Side by side</button>',
    tokens: { ink: '#e8e6e1', paper: '#16181a', accent: '#7fa8c9' },
    dark: true,
  });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /--ink: #e8e6e1;/);
  // The scheme starts at the body; the root is light whatever the page is, as
  // the frame element is, which is what keeps the frame see-through.
  assert.match(html, /<html lang="en" data-scheme="dark">/);
  assert.match(html, /html \{ color-scheme: light !important;/);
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
  assert.deepEqual(readVisualMessage({ marbleVisual: true, what: 'size', height: 240.4 }), { what: 'size', height: 240, want: 0, hang: false });
  // A page may also ask for a width past the column, and say it is for notes.
  assert.deepEqual(readVisualMessage({ marbleVisual: true, what: 'size', height: 240, want: 1016.2, hang: true }), { what: 'size', height: 240, want: 1016, hang: true });
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'size', height: 240, want: 'wide' }).want, 0);
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'size', height: 240, want: 1e9 }).want, 4000);
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'size', height: 240, hang: 'yes' }).hang, false);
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
  const doc = pageInner({ source: '<p>It is 2:41 am.</p><figure class="beside"><svg viewBox="0 0 10 10"></svg></figure>', records: 'window.marbleRecords = { says: "</script>" };', tokens: { ink: '#111111', paper: '#fafaf7' } });
  assert.match(doc, /<p>It is 2:41 am\.<\/p>/);
  assert.match(doc, /figure\.beside \{ float: right/);
  assert.match(doc, /ol\.steps/);
  assert.match(doc, /data-flush/);
  assert.match(doc, /window\.marbleRecords = \{ says: "<\\\/script>" \}/, 'the runtime cannot close its own script early');
  assert.match(doc, /svg\[viewBox\]/, 'drawings are kept near the size they were drawn at');
  // Without a runtime the page is still a page: its words and drawings stand.
  assert.doesNotMatch(pageInner({ source: '<p>x</p>' }), /marbleRecords/);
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
  const doc = pageInner({ source: '<p class="say">Hi.</p><h1>About 59 g</h1>' });
  for (const rule of ['p.say', 'h1 {', 'input.token', '.ask {', '.pick {', '.checks', 'button.primary']) assert.ok(doc.includes(rule), rule);
});

test('a page answer is set in a chat\'s sans and runs the page kit', () => {
  const css = PAGE_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /--read: var\(--ui-font, [^;]*sans-serif\)/, 'the reading voice is the interface\'s sans');
  assert.doesNotMatch(css, /ui-serif|Georgia|Palatino|"New York"/, 'no serif face anywhere in a page answer');
  const doc = pageInner({ source: '<p>Boil for <button class="timer" data-timer="6:30">6:30</button>.</p>', kit: 'window.kit = "</script>";' });
  assert.match(doc, /window\.kit = "<\\\/script>"/, 'the kit rides in the frame, its closing tags escaped');
  for (const part of ['button.timer', '.items', '.item > img.thumb', '.photos', 'figure.photo', 'nav.out', 'details.more']) assert.ok(PAGE_CSS.includes(part), part);
});

test('a card, a drawing and a page reach nothing on the web: the frame refuses any address', () => {
  for (const doc of [innerDocument({ source: '<p>Hi.</p>' }), innerDocument({ source: '<p>Hi.</p>', flush: true }), pageInner({ source: '<p>Hi.</p>' })]) {
    const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(doc)?.[1];
    assert.equal(csp, FRAME_CSP);
    assert.ok(doc.indexOf(csp) < doc.indexOf('<style') && doc.indexOf(csp) < doc.indexOf('<script'), 'the policy comes before anything it governs');
    assert.ok(doc.indexOf('RTCPeerConnection') < doc.indexOf('<p>Hi.</p>'), 'WebRTC is gone before the visual runs');
  }
  assert.match(FRAME_CSP, /default-src 'none'/);
  assert.match(FRAME_CSP, /img-src data: blob:;/);
  assert.match(FRAME_CSP, /frame-src 'none'/);
  assert.doesNotMatch(FRAME_CSP, /https?:|\*/, 'no address is let through');
});

test('a visual is sealed one frame further in, by a frame with nothing of the agent\'s in it', () => {
  const source = '<p title="a &quot;b&quot;">x &amp; y</p></iframe><script>go("&")</script>';
  for (const [doc, inner] of [[visualDocument({ source }), innerDocument({ source })], [pageDocument({ source }), pageInner({ source })]]) {
    const held = /<iframe sandbox="allow-scripts"[^>]*? srcdoc="([^"]*)"><\/iframe>/.exec(doc);
    assert.equal(held[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'), inner, 'the visual, whole, and nothing cut short');
    const around = doc.replace(held[1], '');
    assert.ok(around.includes(`content="${FRAME_CSP}"`), 'the frame around it holds the policy that refuses a redirect');
    assert.doesNotMatch(around, /go\(|x &amp; y/);
  }
});

test('a page\'s pictures are held back for the host to bring in through the drive', () => {
  const { source, pictures } = holdPictures([
    '<div class="item"><img class="thumb" src="https://upload.wikimedia.org/a.jpg?w=1&amp;h=2" alt="B. Patisserie"><h3>B. Patisserie</h3></div>',
    "<figure class=\"photo\"><img alt='Mister Jiu’s' src='https://live.staticflickr.com/b.jpg' srcset='https://x.example/b-2x.jpg 2x'></figure>",
    '<img src=https://upload.wikimedia.org/a.jpg?w=1&h=2 alt="again">',
    '<img src="http://insecure.example/c.jpg" alt="plain http">',
    '<img src="data:image/png;base64,iVBORw0KGgo=" alt="drawn">',
    '<img alt="no address">',
  ].join('\n'));
  assert.deepEqual(pictures, ['https://upload.wikimedia.org/a.jpg?w=1&h=2', 'https://live.staticflickr.com/b.jpg'], 'each address once, decoded');
  assert.doesNotMatch(source, /\ssrc(set)?=["']?https?:/, 'no web address is left for the frame to load');
  assert.match(source, /<img data-picture="https:\/\/upload\.wikimedia\.org\/a\.jpg\?w=1&amp;h=2" class="thumb" alt="B\. Patisserie">/);
  assert.match(source, /<img data-picture="https:\/\/live\.staticflickr\.com\/b\.jpg" alt='Mister Jiu’s'>/);
  assert.match(source, /<img alt="plain http">/, 'a plain-http picture is dropped');
  assert.match(source, /<img src="data:image\/png;base64,iVBORw0KGgo=" alt="drawn">/, 'a picture drawn into the page stays');
  assert.deepEqual(holdPictures('<p>No pictures.</p>'), { source: '<p>No pictures.</p>', pictures: [] });
});

test('Copy in a page asks the host, within a size', () => {
  assert.deepEqual(readVisualMessage({ marbleVisual: true, what: 'copy', text: 'npm run dev' }), { what: 'copy', text: 'npm run dev' });
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'copy', text: '   ' }), null);
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'copy', text: 'x'.repeat(LIMITS.copy + 1) }), null);
});

test('a link in a page opens through the host, and only on the web', () => {
  assert.deepEqual(readVisualMessage({ marbleVisual: true, what: 'open', href: 'https://support.apple.com/120340' }), { what: 'open', href: 'https://support.apple.com/120340' });
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'open', href: 'javascript:alert(1)' }), null);
  assert.equal(readVisualMessage({ marbleVisual: true, what: 'open', href: 'not a url' }), null);
});

test('a page still arriving is drawn up to its last whole tag, with nothing half written', () => {
  assert.equal(partialPage('<h1>B. Patisserie</h1>\n<p>The kouign-am'), '<h1>B. Patisserie</h1>\n<p>The kouign-am');
  assert.equal(partialPage('<h1>B. Patisserie</h1>\n<p class="sa'), '<h1>B. Patisserie</h1>\n', 'no half tag');
  assert.equal(partialPage('<p>Salt &amp; pep</p><p>a &am'), '<p>Salt &amp; pep</p><p>a ', 'no half entity');
  assert.equal(partialPage('<style>.a{color:red}</style><h1>x</h1><style>.b{col'), '<style>.a{color:red}</style><h1>x</h1>', 'a style still being written waits');
  assert.equal(partialPage('<p>x</p><script type="application/json" data-marble-schema>{"fields":'), '<p>x</p>', 'so does a script');
  assert.equal(partialPage(''), '');
});

test('what a reply still arriving holds of a visual: its info, its body so far, and whether it closed', () => {
  assert.deepEqual(readArriving('```marble-visual page\n<h1>Hi</h1>\n<p>Th'), { caption: '', page: true, info: 'marble-visual page', body: '<h1>Hi</h1>\n<p>Th', closed: false });
  assert.equal(readArriving('````marble-visual page\n<p>```x```</p>\n```\n<p>more</p>\n````\nAfter.').body, '<p>```x```</p>\n```\n<p>more</p>', 'a longer fence holds a shorter one');
  assert.equal(readArriving('````marble-visual page\n<p>x</p>\n````').closed, true);
  assert.equal(readArriving('```marble-visual Two layouts\n<div>').page, undefined, 'a card is not a page');
  assert.equal(readArriving('```bash\nnpm test'), null);
});

test('nothing in a page asks how wide the window is: a pane, a phone and a copy are all just room', () => {
  assert.deepEqual(PAGE_CSS.match(/@media[^{]*(?:width|height)[^{]*/g), null);
  assert.match(pageInner({ source: '<p>x</p>', records: '', kit: '', tokens: {} }), /data-marble-fit="each"/);
});
