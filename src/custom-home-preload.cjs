// Isolated world only. Expose no API to the imported page.
const { ipcRenderer, webFrame } = require('electron');
webFrame.insertCSS('*, *::before, *::after { -webkit-app-region: none !important; }', { cssOrigin: 'user' });

function follow(event) {
  if (!event.isTrusted || event.defaultPrevented || event.button > 1) return;
  const link = event.composedPath().find(element => element instanceof HTMLAnchorElement);
  if (!link || !/^https?:\/\//i.test(link.href)) return;
  event.preventDefault();
  const background = event.button === 1 || event.ctrlKey || event.metaKey;
  ipcRenderer.send('paper:home-link', link.href, background ? 'background' : link.target === '_blank' ? 'new' : 'current');
}
window.addEventListener('click', follow);
window.addEventListener('auxclick', follow);
