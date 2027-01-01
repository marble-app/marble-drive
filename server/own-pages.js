// A drive's own pages (Agents, Chat, Projects, the Design System…) sit at its
// top, or in an `Apps` or `System` folder there once the person has sorted
// them. Code that knows one by name asks here, so either place is that page.
// The same rule is in runtime/shell.js, runtime/projects.js, runtime/agent-ui.js,
// desktop/lib/own-pages.js and ios DriveColors, which cannot import this.
export const ownName = (docPath) => String(docPath ?? '').replace(/^(?:Apps|System)\//, '');
