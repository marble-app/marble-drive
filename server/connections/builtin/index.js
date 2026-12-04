// Connectors the drive serves itself, over a service's own API, for services
// whose MCP server will not take a client like this one (or has none). They
// look to a turn exactly like a remote server: tools with annotations, called
// by name. A built-in server is `{ listTools, callTool, whoami }`.

import { createSlackServer } from './slack.js';

const SERVERS = { slack: createSlackServer };

export function builtInServer(kind, options) {
  const make = SERVERS[kind];
  if (!make) throw new Error(`no built-in connector "${kind}"`);
  return make(options);
}

/** A tool's result as MCP has it: text for the model, the data alongside. */
export const textResult = (value) => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
  ...(typeof value === 'string' ? {} : { structuredContent: Array.isArray(value) ? { items: value } : value }),
});
