# Connectors

Settings › Connectors is where the owner connects accounts on other services,
so that every agent turn can use them. That covers Slack workspaces, Google
accounts, Notion, GitHub, Linear and any other MCP server. It is a section of
the Settings window (docs/SETTINGS.md), which the gear in the drive's bar opens.

Each connected account is its own MCP server for agents, named after the
account: `mcp__slack_acme`, `mcp__slack_campus`, `mcp__google_ana_example_org`.
That is what lets an agent tell two Slack workspaces apart, and what lets the
owner allow or refuse each one separately in their Claude settings. Two
accounts of the same service never share a server, a token or a name.

## How it fits together

Three parts, each with one owner.

**The list** is `connections` in the agent store's settings
(`.marble/agents/settings.json`). It holds what is connected, its name, the
account it signs in as, whether agents may use it, and whether it is Read
only. Nothing in it is secret, so it can live in the drive and go with backups.

**The secrets** are in a file outside the drive, one per drive, mode 600:
`~/.config/marble-drive/connections/<hash of the drive root>.json`, or wherever
`MARBLE_DRIVE_CONNECTIONS_FILE` points (`server/connections/secrets.js`). It
holds OAuth clients, access and refresh tokens, and pasted tokens. No route
ever returns a value from it.

**The proxy** is `POST /connections/mcp/<id>`, which a turn's CLI talks to.
Like `/agent/tools` it sits in front of the gate, answers only a loopback
caller with no proxy headers, and only the token of a turn that is running.
On the way out it signs the request with the connection's own token. It
renews that token when it is about to run out or the service refuses it, and
keeps the tool list to what the owner allows. Each tool's description starts with
the account it acts as, for example `[Slack · Acme (Acme · bryan)]`. A
connection that can no longer sign in tells the agent to ask the owner to sign
in again, and shows "Needs sign-in" in Settings.

The runner asks for the servers at the start of every full turn
(`connectors` in `server/agent/runner.js`) and hands them to the provider's
`prepare`. Claude gets them as `type: "http"` entries in its private
`mcp.json`, and Cursor as `url` entries. Both carry the turn's token as a
bearer, so the token dies with the turn. Documents-only turns get none,
because they run with Marble's tools and nothing else. Codex is not wired yet.

Code: `server/connections/` (index, oauth, upstream, secrets, catalog,
builtin/slack), wired in `server/agent/index.js` and `server/app.js`. The
sheet is `MarbleAgentSettings.loadConnections` in `runtime/agent-ui.js`.
Tests: `test/connections.test.js`.

## Signing in

There are three ways a service signs in.

**OAuth the service runs itself.** Notion, Linear, Jira and Confluence,
Granola, Airtable, Todoist and most other remote MCP servers follow the MCP
authorization spec. The drive finds the sign-in server from the MCP server's
401 and protected-resource metadata (RFC 9728) and reads that server's
metadata (RFC 8414), refusing a document that names another issuer. It signs
itself up as a client (RFC 7591), then sends the owner's browser through the
authorization-code flow with PKCE and the `resource` parameter (RFC 8707). On
the way back it checks `iss` (RFC 9207). Nothing has to be made first. The
2026-07-28 spec prefers Client ID Metadata Documents to sign-up. Those need a
public https address the sign-in server can fetch, and a drive behind its gate
has none. Every server in the catalog that signs clients up
still offers registration (checked 2026-12-04).

**OAuth with a client the owner made.** Google, Asana and Spotify do not sign clients
up. The owner makes an OAuth client there once and pastes its ID and secret
into the form. It is kept under `client:<service>` and used for every account
of that service. The form shows the redirect address to register. Register
each address you open the drive from: `http://127.0.0.1:4401/connections/callback`
on the PC, and the drive's web address for signing in from elsewhere.

**A pasted token.** GitHub (a fine-grained personal access token), Slack (a
user token from an app of your own) and any MCP server that takes a bearer
token.

The sign-in opens in a new tab. When it finishes, the callback page tells the
Settings sheet over a `BroadcastChannel`, and the sheet reloads.

## Setting up each service

### Google (Gmail, Calendar, Drive)

Google's own MCP servers went GA on 2026-11-24, one per product:
`gmailmcp`, `calendarmcp` and `drivemcp` `.googleapis.com/mcp/v1self`. The
`v1self` address is for clients that don't answer form elicitation, which
the proxy does not. One Google connection is all three servers behind one
sign-in. A tool name two of them share would be renamed `<product>_<name>`;
today none do. You can untick the products a connection should not have.

In a Google Cloud project:

1. Turn on the Gmail, Google Calendar and Google Drive APIs, and their MCP
   services `gmailmcp.googleapis.com`, `calendarmcp.googleapis.com` and
   `drivemcp.googleapis.com`. Google says both the API and its MCP service
   must be on.
2. Under Google Auth Platform › Clients, make a Web application client. Tick
   **Use this client for an AI-powered agent**, because without it every call
   fails with "invalid token". Add the redirect addresses.
3. Paste the client ID and secret into Settings › Connectors › Google.

Which audience to pick:

- **Personal mode.** It works only for the account that made the project,
  and needs no verification. This means one project per Google account.
- **One External project for several accounts.** Left in Testing, refresh
  tokens die after 7 days. Published without verification, it shows an
  "unverified app" screen at sign-in, and the 7-day limit goes away. Gmail
  and Drive scopes are restricted ones.
- **Workspace accounts (Acme).** An admin can block outside agents under
  Security › API Controls.

The scopes asked for are `gmail.readonly`, `gmail.compose`, `gmail.modify`,
the calendar list and events scopes, `drive.readonly` and `drive.file`, plus
`openid email`. The email is what names the connection.

### Slack

Slack's own MCP server takes only Marketplace or internal apps, and an
internal app installs only in the workspace that made it. So each workspace
needs an app of its own whichever way it connects. The drive connects Slack
with a user token, over Slack's Web API, as the owner
(`server/connections/builtin/slack.js`). Its tools are search, list my
channels, read a channel, read a thread, find a person, send a message, and
react.

In each workspace: at api.slack.com/apps choose Create New App › From a
manifest, and paste the manifest the form shows. Install the app (an admin
may have to approve it), then copy the **User OAuth Token** (`xoxp-…`) from
OAuth & Permissions into the form.

### GitHub

GitHub's remote server is `https://api.githubcopilot.com/mcp/`. Make a
fine-grained personal access token with the repositories and permissions
agents should have. Use one token per GitHub account.

### Spotify

Spotify's own MCP server is `https://mcp-gateway-external-pilot.spotify.net/mcp`.
It is a pilot, with no developer page from Spotify yet (as of 2026-12-11). It
signs in at accounts.spotify.com, which lets no app sign itself up and does
not read Client ID Metadata Documents, so the owner makes an app first:

1. At developer.spotify.com/dashboard, create an app that uses the Web API.
2. Add the redirect address the form shows. Spotify takes plain http only
   at a loopback IP, so on the PC that is
   `http://127.0.0.1:4401/connections/callback`. It refuses `localhost`, so
   open the drive at 127.0.0.1 to sign in.
3. Paste the app's client ID into Settings › Connectors › Spotify. The
   secret can stay empty: the sign-in uses PKCE.

An app in Spotify's Development Mode lets in only the account that made it
and the accounts listed under its User Management. To connect another
Spotify account, add it there first. The sign-in asks for the scopes the
server lists (playback state and control, library, follows, private
playlists). The server may only take sign-ins from apps it knows. If the
sign-in works but its tools are refused, that is the reason, and only
Spotify can change it.

### Anything else

Choose **Another MCP server**, paste its address, and either leave the token
empty to sign in or paste one. If the server cannot sign the drive up, the
form asks for a client ID from an app you made there. Figma's server takes
only clients on its own allowlist, so it does not work here yet. Zoom, Box,
Dropbox, HubSpot and Microsoft 365 each need an app made in their developer
consoles first.

## Routes

| Route | Who | What |
|---|---|---|
| `GET /connections` | owner | services offered, connections, the redirect address |
| `POST /connections` | owner | add `{kind, label?, server?, token?, products?, policy?, clientId?, clientSecret?}`; answers `signIn` when the browser must go sign in |
| `PATCH /connections/<id>` | owner | `{label, policy: all\|read, on, token}` |
| `DELETE /connections/<id>` | owner | remove, revoke where the service can be told, forget the tokens |
| `POST /connections/<id>/sign-in` | owner | a new sign-in address |
| `POST /connections/<id>/check` | owner | ask the service for its tools now |
| `PUT`/`DELETE /connections/clients/<service>` | owner | the OAuth client the owner made at Google or Asana |
| `GET /connections/callback` | owner's browser | where a sign-in comes back |
| `POST /connections/mcp/<id>` | a running turn, loopback | the proxy |

Changes have to come from the drive's own pages (`sameOrigin`). A share link
never reaches any of these routes.

## Read only

Read only keeps a connection's tools to the ones that only read. That means
the server's `readOnlyHint` where it gives one, and the tool's name where it
does not (`search_…`, `get_…`, `list_…`). A tool left out is also refused if
an agent calls it anyway. "See tools" in Settings shows which are which.

## What comes next

The owner's aim is to use their own apps in Marble as standalone apps (an
inbox that holds email and Slack, a calendar), and then a meeting recorder.
Connectors are the base for both.

**Phase 2: pages that call connections.** A document cannot fetch on its
own. The plan is a route for pages, `POST /connections/call {connection,
tool, arguments}`. It would be the same proxy and the same Read only rules,
behind the gate, and allowed per document. The document names the
connections it wants in a `<meta name="marble-connections">`, and the owner
allows that once. An Inbox app is then a document that lists threads from
`google_*` and `slack_*` connections through this route and keeps its own
state (read, snoozed, labels) in its file. Agents still do the heavy work,
such as triage, drafts and summaries. A Calendar app is the same, over
`calendar_list_events`. Standalone means the shell can open one document
full-window as its own app, on the desk and on the phone.

**Phase 3: a meeting recorder.** This is a Marble app that records the
microphone and the meeting tab (`getDisplayMedia` with tab audio) in chunks
into the drive's blob store. While it records, the owner types rough notes in
the document. Afterwards an agent writes the meeting's notes from the
transcript and those rough notes, linked to the calendar event from the
Google connection. Transcription is the open choice. It could run on this
machine, or go to the speech service voice already uses (`server/agent/voice`).
Granola's MCP server is in the catalog meanwhile, so meetings already
recorded there can be read today.
