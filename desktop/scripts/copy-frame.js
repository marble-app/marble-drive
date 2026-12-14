// The frame the Mac app draws its tabs with is the drive's own
// (runtime/frame.js and frame.css, Marble around Home): copied into ui/ before
// the app starts, is tested or is built, so the app carries it and the tabs
// draw with no network. ui/frame.* are not checked in.
const fs = require('node:fs');
const path = require('node:path');

const from = path.resolve(__dirname, '..', '..', 'runtime');
const to = path.resolve(__dirname, '..', 'ui');
for (const name of ['frame.js', 'frame.css']) {
  fs.copyFileSync(path.join(from, name), path.join(to, name));
}
