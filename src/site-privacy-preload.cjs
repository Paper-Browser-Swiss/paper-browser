const { contextBridge, ipcRenderer, webFrame } = require('electron');

// A site's installed-app title bar must never turn part of Paper's page view into a window handle.
webFrame.insertCSS('*, *::before, *::after { -webkit-app-region: none !important; }', { cssOrigin: 'user' });

// Report a single playback flag per frame. Decoded audio includes silent samples,
// while a video-only stream never produces audio bytes.
if (location.protocol === 'https:' || location.protocol === 'http:' || location.protocol === 'about:') {
  const players = new Set();
  function update(event) {
    const player = event.target;
    if (!event.isTrusted || !(player instanceof HTMLMediaElement)) return;
    const active = !player.paused && !player.ended && !player.error && event.type !== 'emptied' &&
      (player.webkitAudioDecodedByteCount > 0 || player.audioTracks?.length ||
        player.srcObject?.getAudioTracks?.().some(track => track.readyState === 'live'));
    if (Boolean(active) === players.has(player)) return;
    if (active) {
      players.add(player);
      // Removing a player can deliver its pause after it has left the document.
      player.addEventListener('pause', update);
      if (players.size === 1) ipcRenderer.send('paper:audio-playback', true);
    } else {
      players.delete(player);
      player.removeEventListener('pause', update);
      if (!players.size) ipcRenderer.send('paper:audio-playback', false);
    }
  }
  for (const type of ['playing', 'timeupdate', 'ended', 'emptied', 'error']) {
    window.addEventListener(type, update, true);
  }
  window.addEventListener('pagehide', () => {
    if (players.size) ipcRenderer.send('paper:audio-playback', false);
  });
  window.addEventListener('pageshow', () => {
    if (players.size) ipcRenderer.send('paper:audio-playback', true);
  });
}

// Report only that a document has edits, never any field content.
if (location.protocol === 'https:' || location.protocol === 'http:') {
  if (process.isMainFrame) {
    const position = () => ipcRenderer.send('paper:scroll-position', scrollX, scrollY);
    window.addEventListener('scrollend', position);
    ipcRenderer.once('paper:restore-scroll', (_event, { x, y }) => {
      window.scrollTo({ left: x, top: y, behavior: 'instant' });
    });
  }
  const edited = () => {
    ipcRenderer.send('paper:document-edited');
    window.removeEventListener('input', edited, true);
    window.removeEventListener('change', edited, true);
  };
  window.addEventListener('input', edited, true);
  window.addEventListener('change', edited, true);
}

if (process.isMainFrame && (location.protocol === 'https:' || location.protocol === 'http:') &&
    ipcRenderer.sendSync('paper:restrict-fingerprinting', location.href)) {
  contextBridge.executeInMainWorld({ func: () => {
    function restrict(prototype, key) {
      if (!prototype || typeof prototype[key] !== 'function') return;
      Object.defineProperty(prototype, key, { configurable: false, writable: false,
        value() { throw new DOMException('Canvas readback is blocked by Paper', 'SecurityError'); } });
    }
    restrict(globalThis.CanvasRenderingContext2D?.prototype, 'getImageData');
    restrict(globalThis.OffscreenCanvasRenderingContext2D?.prototype, 'getImageData');
    for (const context of [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]) {
      restrict(context?.prototype, 'readPixels');
      const original = context?.prototype.getExtension;
      if (original) Object.defineProperty(context.prototype, 'getExtension', { configurable: false, writable: false,
        value(name) { return String(name).toLowerCase() === 'webgl_debug_renderer_info' ? null : original.call(this, name); } });
    }
    restrict(globalThis.HTMLCanvasElement?.prototype, 'toDataURL');
    restrict(globalThis.HTMLCanvasElement?.prototype, 'toBlob');
    restrict(globalThis.OffscreenCanvas?.prototype, 'convertToBlob');
  } });
}
