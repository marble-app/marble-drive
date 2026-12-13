// A chat kept as a file (server/agent/chat-files.js), opened by its owner.
//
// The file holds what the chat said, turn by turn, and that is what anyone
// else sees of it: a share link's visitor, a kept copy on a Mac, a drive with
// agents off (runtime/chat-file.css sets it). Its owner, with agents on, gets
// the chat itself: the same <marble-conversation> the drawer and the Agents
// page draw, live, with its composer, so the chat goes on from its file.
//
// A turn sent from here is about what the chat was always about: the app it
// was started in (its target), not this file. So the page is aimed there, the
// way the Drive aims a row, and a chat that was the Chat app's goes on being
// answered as one (surface `chat`). When a turn ends, the host files it into
// this document, which the record below keeps, out of sight while the live
// chat is up.
//
// Everything here is transient: nothing is filed by opening a chat.

(() => {
  const meta = document.querySelector('meta[name="marble-conversation"]');
  const id = meta?.getAttribute('content')?.trim();
  const record = document.querySelector('main.marble-chat');
  if (!id || !/^[0-9a-f]{12}$/.test(id) || !record) return;

  const begin = async (marble) => {
    const agent = marble?.agent;
    if (!agent || !customElements) return;
    // Where turns sent from here go: the chat's own target, as the host has it
    // now (it follows the app when the app moves), else what the file says.
    let about = record.getAttribute('data-about') || null;
    // A chat handed on to another agent goes on in the newest of the chain,
    // which files into this same document.
    let live = id;
    try {
      for (let hops = 0; hops < 8; hops += 1) {
        const said = await agent.conversation(live, { turns: 0 });
        if (said?.meta?.target) about = said.meta.target;
        if (!said?.meta?.handoffTo) break;
        live = said.meta.handoffTo;
      }
    } catch {
      // Gone from the store, or agents unreachable: the record stays the page.
      if (live === id) return;
    }
    if (about) agent.aim(about);
    if (record.getAttribute('data-surface') === 'chat' && typeof agent.send === 'function' && !agent.send.marbleChatFile) {
      const send = agent.send.bind(agent);
      const answering = (conversation, options = {}) => send(conversation, conversation === live ? { surface: 'chat', ...options } : options);
      answering.marbleChatFile = true;
      agent.send = answering;
    }

    await customElements.whenDefined('marble-conversation');
    const room = document.createElement('div');
    room.className = 'marble-chat-room';
    room.setAttribute('data-marble-transient', '');
    const view = document.createElement('marble-conversation');
    view.setAttribute('conversation', live);
    room.append(view);
    document.body.append(room);
    document.documentElement.classList.add('marble-chat-live');
  };

  if (window.marble?.agent) begin(window.marble);
  else addEventListener('marble:ready', (event) => begin(event.detail ?? window.marble), { once: true });
})();
