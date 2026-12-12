const { ipcRenderer, webFrame } = require('electron');

// This preload runs only in private sessions with an approved extension.
// Execute each extension in its own world, never in the page or Paper's preload.
for (const { world, css, js, when } of ipcRenderer.sendSync('paper:private-content')) {
  for (const style of css) webFrame.insertCSS(style);
  const run = () => {
    for (const source of js) {
      webFrame.executeJavaScriptInIsolatedWorld(world, [{ code: source + '\n;void 0;' }]).catch(() => {});
    }
  };
  if (when === 'document_start') run();
  else if (when === 'document_end') document.addEventListener('DOMContentLoaded', run, { once: true });
  else window.addEventListener('load', run, { once: true });
}
