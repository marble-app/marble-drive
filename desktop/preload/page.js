// What a drive page can tell about the frame it is in. Nothing else of the app
// reaches the page: it runs as it does in a browser.
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('marbleFrame', Object.freeze({ app: 'desktop', platform: process.platform }));
