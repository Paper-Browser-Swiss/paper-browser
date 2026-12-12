const fs = require('node:fs/promises');
const { webURL } = require('./urls.cjs');
const { readWindows } = require('./session-state.cjs');

const lifetime = 24 * 60 * 60_000;
const maxBytes = 64 * 1024 * 1024;

// Retain the normal rectangle separately from maximized, minimized and F11 state.
// A disconnected monitor must not strand the title bar off screen.
function visibleBounds(bounds, displays, primary) {
  if (!bounds || !['x', 'y', 'width', 'height'].every(key => Number.isSafeInteger(bounds[key]))) return;
  const { x, y, width, height } = bounds;
  if (width < 640 || height < 460 || width > 65536 || height > 65536) return;
  if (displays.some(({ workArea: area }) => y >= area.y - 8 && y + 32 <= area.y + area.height &&
      Math.min(x + width, area.x + area.width) - Math.max(x, area.x) >= 160)) return { x, y, width, height };
  const area = primary.workArea;
  return { x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) };
}

// Only signed in-app updates with live windows use this file. Ordinary session
// restore stays URL-only. Never downgrade to a plaintext snapshot.
class UpdateSession {
  constructor(file, encryption) {
    this.file = file;
    this.encryption = encryption;
  }

  async clear() {
    await Promise.all([this.file, this.file + '.tmp'].map(file => fs.rm(file, { force: true })));
  }

  async save(windows) {
    if (!windows.length) return;
    if (!await this.encryption.isAsyncEncryptionAvailable()) throw new Error('Secure storage is unavailable');
    const data = JSON.stringify({ version: 1, saved: Date.now(), windows });
    if (Buffer.byteLength(data) > maxBytes) throw new Error('The update session is too large.');
    const bytes = await this.encryption.encryptStringAsync(data);
    if (!bytes.length || (process.platform === 'linux' && bytes.subarray(0, 3).toString() === 'v10')) {
      throw new Error('Secure storage is unavailable');
    }
    try {
      await fs.writeFile(this.file + '.tmp', bytes, { mode: 0o600, flush: true });
      await fs.rename(this.file + '.tmp', this.file);
    } catch (error) {
      await this.clear();
      throw error;
    }
    return () => this.clear();
  }

  async read() {
    try {
      const { size } = await fs.stat(this.file);
      if (!size || size > maxBytes + 4096) return [];
      const { result } = await this.encryption.decryptStringAsync(await fs.readFile(this.file));
      const data = JSON.parse(result);
      const age = Date.now() - data.saved;
      if (data.version !== 1 || !Number.isFinite(age) || age < -60_000 || age > lifetime ||
          !Array.isArray(data.windows)) return [];
      return data.windows.flatMap(entry => {
        const [window] = readWindows([entry]);
        if (!window || !Array.isArray(entry.states) || window.tabs.length !== entry.states.length ||
            !entry.states.every(state => state && typeof state === 'object')) return [];
        for (const [index, state] of entry.states.entries()) {
          const history = state.history;
          if (!history) continue;
          if (!Array.isArray(history.entries) || !Number.isInteger(history.index) ||
              history.entries[history.index]?.url !== window.tabs[index] ||
              !history.entries.every(item => webURL(item?.url))) {
            delete state.history;
            continue;
          }
          history.entries = history.entries.map(({ url, title }) => ({ url, title }));
        }
        // Never pass deserialized options or webPreferences to BrowserWindow.
        return [{ ...window, update: entry }];
      });
    } catch { return []; }
  }
}

// Ask the isolated preload in each HTTP(S) frame only once, just before exit.
// A stalled frame cannot hold up the installer or discard other frames' replies.
async function captureFrames(page, url) {
  if (!page || page.isDestroyed() || page.getURL() !== url || !webURL(url)) return [];
  const frames = page.mainFrame.framesInSubtree.filter(frame => webURL(frame.url) && frame.url.length <= 16384);
  const replies = await Promise.all(frames.map(frame => new Promise(resolve => {
    const address = frame.url;
    const main = frame === page.mainFrame;
    const ipc = frame.ipc;
    const finish = (event, data) => {
      clearTimeout(timer);
      ipc.off('paper:update-state', finish);
      if (!data || event.senderFrame !== frame || frame.isDestroyed() || frame.detached || frame.url !== address ||
          (!data.scroll && !data.players?.length && !data.panels?.length)) return resolve();
      resolve({ ...data, address, main });
    };
    const timer = setTimeout(finish, 850);
    ipc.once('paper:update-state', finish);
    try { frame.send('paper:capture-update'); } catch { finish(); }
  })));
  return replies.filter(Boolean);
}

function restoreFrames(page, url, frames) {
  if (!frames?.length) return;
  const pending = frames.slice();
  const seen = new Set();
  const stop = () => {
    clearTimeout(timer);
    page.off('destroyed', stop);
    page.off('did-navigate', committed);
    page.off('did-navigate-in-page', within);
    page.off('dom-ready', ready);
    page.off('did-frame-finish-load', frameLoaded);
  };
  let loaded = false;
  function committed(_event, target) {
    if (loaded || target !== url) return stop();
    loaded = true;
  }
  function within(_event, target, main) {
    if (main && target !== url) stop();
  }
  function ready() { deliver(page.mainFrame); }
  function frameLoaded(_event, isMain, processId, routingId) {
    if (!isMain) deliver(require('electron').webFrameMain.fromId(processId, routingId));
  }
  function deliver(frame) {
    if (!loaded || page.getURL() !== url) return;
    if (!frame || frame.isDestroyed() || frame.detached || frame.top !== page.mainFrame || seen.has(frame.frameToken)) return;
    const index = pending.findIndex(item => item.main === (frame === page.mainFrame) && item.address === frame.url);
    if (index < 0) return;
    try { frame.send('paper:restore-update', pending[index]); } catch { return; }
    seen.add(frame.frameToken);
    pending.splice(index, 1);
    if (!pending.length) stop();
  }
  const timer = setTimeout(stop, 45_000);
  page.once('destroyed', stop);
  page.on('did-navigate', committed);
  page.on('did-navigate-in-page', within);
  page.on('dom-ready', ready);
  page.on('did-frame-finish-load', frameLoaded);
}

module.exports = { UpdateSession, visibleBounds, captureFrames, restoreFrames };
