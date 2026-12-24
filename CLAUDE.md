# Marble Drive

The host that serves a drive of Marble documents: `server/` (the host),
`runtime/` (page code every document loads), `templates/` (the Drive and Agents
pages a new drive starts with), `starters/` (the new-document gallery),
`agent-plugin/` (the app's own agent skills), `desktop/` and `ios/` (the apps),
`worker/` (the front door on Cloudflare), `tools/` (deploying and upkeep).
The `marble` package (the format and its carrier) is a sibling checkout,
`../marble`, published to npm as `@bdhmin/marble`.

This repository is public. Never commit anything about a real person or their
drive: names of people who use it, titles or text from their documents, email
addresses, machine names, or a key of any kind. Examples and fixtures are
invented (Ana, Acme, a garden). The operator's own notes go in
`CLAUDE.local.md`, which git ignores.

## Making a change

1. Run `npm test`, and the browser tests the change touches:
   `node tools/browser-tests.mjs test-browser/<file>.test.js` (any number of
   files; none means all). It runs them one file at a time; plain `node --test`
   on several starts a Chromium per core and can run a machine out of memory.
2. A change to `marble` too: bump its version and publish it from `../marble`,
   then point this repo at that version.
3. Branch, open a pull request, and merge once its checks pass.

## Rules

- Each person's Drive, Agents, Chat, Board, Design System and Design Don'ts
  pages, and the notes they make, are their own documents. On start the host
  brings them forward to this release's templates by a three-way merge
  (`server/app-updates.js`): only a clean merge that passes the document check
  is written, and a page whose owner changed the same lines is left as it is
  (`marble-drive apps` shows which). After changing a template or starter listed
  in `server/app-lineage.js`, run `node tools/app-lineage.mjs` and commit
  `templates/lineage/` with it. The versions already in `templates/lineage/`
  reach further back than this repository's history; never delete them.
- The Claude Code version every hosted drive runs is `tools/sprite/claude-version`,
  and the Codex version `tools/sprite/codex-version`. Bump each in its own commit.
