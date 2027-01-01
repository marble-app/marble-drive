'use strict';
// A drive's own pages are at its top, or in an Apps or a System folder there
// once the person has sorted them (server/own-pages.js has the same rule).
const ownName = (doc) => String(doc ?? '').replace(/^(?:Apps|System)\//, '');
module.exports = { ownName };
