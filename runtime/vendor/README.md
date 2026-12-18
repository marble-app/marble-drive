# Vendored for the file viewer

Pinned copies, served by the host as `/runtime/marked.js` and `/runtime/purify.js`
(server/app.js, `RUNTIME`), so a drive with no way out to the internet still
draws Markdown. Each file keeps its own licence header.

| File | Package | Version | Licence |
| --- | --- | --- | --- |
| `marked.umd.js` | [marked](https://github.com/markedjs/marked) `lib/marked.umd.js` | 18.4.2 | MIT |
| `purify.min.js` | [DOMPurify](https://github.com/cure53/DOMPurify) `dist/purify.min.js` | 3.5.1 | Apache-2.0 or MPL-2.0 |

To update one, `npm pack <name>@<version>`, copy the same file over, drop its
`sourceMappingURL` line, and change the version here.
