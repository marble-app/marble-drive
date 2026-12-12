// The services Settings › Connectors offers by name. Each is one of:
//
//   - a service's own MCP servers signed in with an OAuth client the owner
//     made there (`oauth.needsClient`): Google, Asana, Spotify;
//   - a remote MCP server that signs clients up on its own (`auth: 'oauth'`,
//     discovered from the server, nothing for the owner to make first);
//   - a remote MCP server that takes a pasted token (`auth: 'token'`);
//   - a built-in server the drive runs over the service's own API
//     (`builtIn`), signed in with an OAuth client the owner made at that
//     service (`oauth.needsClient`) or with a pasted token;
//   - any other MCP server by address (`custom`), whose sign-in is found out
//     when it is added.
//
// Any number of connections can be made of each, one per account.

const G = 'https://www.googleapis.com/auth/';

// What each of Google's MCP servers asks for (developers.google.com/workspace/guides/configure-mcp-servers).
export const GOOGLE_SCOPES = {
  base: ['openid', 'email'],
  gmail: ['gmail.readonly', 'gmail.compose', 'gmail.modify'].map((s) => G + s),
  calendar: ['calendar.calendarlist.readonly', 'calendar.events.freebusy', 'calendar.events.readonly', 'calendar.events'].map((s) => G + s),
  drive: ['drive.readonly', 'drive.file'].map((s) => G + s),
};

export const KINDS = [
  {
    id: 'google',
    name: 'Google',
    about: 'Gmail, Calendar and Drive for one Google account',
    // Google's own MCP servers (GA 2026-11-24), one per product, all signed
    // in with one token. `v1self` is their address for a client that does not
    // answer form elicitation, which the drive's proxy does not.
    servers: {
      gmail: 'https://gmailmcp.googleapis.com/mcp/v1self',
      calendar: 'https://calendarmcp.googleapis.com/mcp/v1self',
      drive: 'https://drivemcp.googleapis.com/mcp/v1self',
    },
    auth: 'oauth',
    products: ['gmail', 'calendar', 'drive'],
    oauth: {
      needsClient: true,
      issuer: 'https://accounts.google.com',
      authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
      token: 'https://oauth2.googleapis.com/token',
      revoke: 'https://oauth2.googleapis.com/revoke',
      authMethod: 'client_secret_post',
      scopesFor: (connection) => {
        const products = Array.isArray(connection.products) && connection.products.length ? connection.products : ['gmail', 'calendar', 'drive'];
        return [...GOOGLE_SCOPES.base, ...products.flatMap((p) => GOOGLE_SCOPES[p] ?? [])];
      },
      // A refresh token every time, and the account chooser even when one Google account is signed in.
      extra: { access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'true' },
      clientHelp: 'In your Google Cloud project: turn on the Gmail, Google Calendar and Google Drive APIs and their MCP services (gmailmcp, calendarmcp, drivemcp). Then under Google Auth Platform › Clients make a Web application client, tick "Use this client for an AI-powered agent", and add the redirect address below.',
      clientLink: 'https://console.cloud.google.com/auth/clients',
      clientLinkText: 'Open Google Cloud',
    },
  },
  {
    id: 'slack',
    name: 'Slack',
    about: 'Search, read and post in one workspace, as you',
    builtIn: 'slack',
    auth: 'token',
    tokenName: 'User OAuth Token (xoxp-…)',
    tokenHelp: 'In the workspace you are connecting: make a Slack app from the manifest below at api.slack.com/apps (From a manifest), install it, and paste the User OAuth Token from OAuth & Permissions. Slack lets an app of your own into the workspace that made it only, so each workspace needs its own.',
    tokenLink: 'https://api.slack.com/apps?new_app=1',
    manifest: {
      display_information: { name: 'Marble Drive', description: 'Lets the agents in your Marble drive read and post in Slack as you.' },
      oauth_config: {
        scopes: {
          user: [
            'search:read', 'channels:read', 'channels:history', 'groups:read', 'groups:history',
            'im:read', 'im:history', 'im:write', 'mpim:read', 'mpim:history',
            'users:read', 'users:read.email', 'chat:write', 'reactions:write',
          ],
        },
      },
      settings: { org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false },
    },
  },
  {
    id: 'notion',
    name: 'Notion',
    about: 'Pages, databases and comments in your workspaces',
    server: 'https://mcp.notion.com/mcp',
    auth: 'oauth',
    whoami: { tool: 'notion-get-self' },
  },
  {
    id: 'github',
    name: 'GitHub',
    about: 'Repositories, issues, pull requests and Actions',
    server: 'https://api.githubcopilot.com/mcp/',
    auth: 'token',
    tokenName: 'personal access token',
    tokenHelp: 'Make a fine-grained personal access token at github.com/settings/personal-access-tokens with the repositories and permissions agents should have. A token per GitHub account.',
    tokenLink: 'https://github.com/settings/personal-access-tokens/new',
    whoami: { tool: 'get_me' },
  },
  {
    id: 'linear',
    name: 'Linear',
    about: 'Issues, projects and cycles',
    server: 'https://mcp.linear.app/mcp',
    auth: 'oauth',
  },
  {
    id: 'atlassian',
    name: 'Jira and Confluence',
    about: 'Atlassian issues and pages',
    server: 'https://mcp.atlassian.com/v2/mcp',
    auth: 'oauth',
  },
  {
    id: 'asana',
    name: 'Asana',
    about: 'Tasks, projects and goals',
    server: 'https://mcp.asana.com/v2/mcp',
    auth: 'oauth',
    // No sign-up of its own: an "MCP app" made in Asana's developer console.
    oauth: {
      needsClient: true,
      clientHelp: 'Make an MCP app in Asana\u2019s developer console and add the redirect address below to it.',
      clientLink: 'https://app.asana.com/0/my-apps',
      clientLinkText: 'Open Asana\u2019s developer console',
    },
  },
  {
    id: 'granola',
    name: 'Granola',
    about: 'Meeting notes and transcripts',
    server: 'https://mcp.granola.ai/mcp',
    auth: 'oauth',
  },
  {
    id: 'airtable',
    name: 'Airtable',
    about: 'Bases, tables and records',
    server: 'https://mcp.airtable.com/mcp',
    auth: 'oauth',
  },
  {
    id: 'todoist',
    name: 'Todoist',
    about: 'Tasks and projects',
    server: 'https://ai.todoist.net/mcp',
    auth: 'oauth',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    about: 'What is playing, your saved music and playlists',
    // Spotify's own MCP server, still a pilot (found 2026-12-11). It signs in
    // at accounts.spotify.com, which signs no one up on its own, so the owner
    // makes an app in Spotify's developer dashboard. Spotify takes an http
    // redirect only at 127.0.0.1, never at localhost.
    server: 'https://mcp-gateway-external-pilot.spotify.net/mcp',
    auth: 'oauth',
    oauth: {
      needsClient: true,
      clientHelp: 'In Spotify\u2019s developer dashboard, make an app that uses the Web API and add the redirect address below. Spotify refuses localhost, so on this computer open the drive at 127.0.0.1 first. Paste the app\u2019s client ID; the secret can stay empty.',
      clientLink: 'https://developer.spotify.com/dashboard/create',
      clientLinkText: 'Open Spotify\u2019s dashboard',
    },
  },
  {
    id: 'custom',
    name: 'Another MCP server',
    about: 'Any remote MCP server, by its address',
    auth: 'detect',
  },
];

const BY_ID = new Map(KINDS.map((kind) => [kind.id, kind]));

export const kindOf = (id) => BY_ID.get(String(id ?? '')) ?? null;

// Each service's mark, in logos/ (its README says where they came from).
const LOGOS = { google: 'svg', slack: 'svg', notion: 'svg', github: 'svg', linear: 'svg', atlassian: 'svg', asana: 'svg', airtable: 'svg', todoist: 'svg', spotify: 'svg', granola: 'png' };
export const logoFile = (name) => {
  const match = /^([a-z]+)\.(svg|png)$/.exec(String(name ?? ''));
  return match && LOGOS[match[1]] === match[2] ? match[0] : null;
};

/** What the page is told about a service: how to connect it, never anything secret. */
export function publicKind(kind) {
  return {
    id: kind.id,
    name: kind.name,
    about: kind.about,
    server: kind.server ?? (kind.servers ? Object.values(kind.servers)[0] : null),
    logo: LOGOS[kind.id] ? `/connections/logos/${kind.id}.${LOGOS[kind.id]}` : null,
    auth: kind.auth,
    builtIn: Boolean(kind.builtIn),
    products: kind.products ?? null,
    tokenName: kind.tokenName ?? null,
    tokenHelp: kind.tokenHelp ?? null,
    tokenLink: kind.tokenLink ?? null,
    manifest: kind.manifest ?? null,
    needsClient: Boolean(kind.oauth?.needsClient),
    clientHelp: kind.oauth?.clientHelp ?? null,
    clientLink: kind.oauth?.clientLink ?? null,
    clientLinkText: kind.oauth?.clientLinkText ?? null,
  };
}
