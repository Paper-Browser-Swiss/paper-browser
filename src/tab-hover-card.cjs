const path = require('node:path');
const { app, WebContentsView } = require('electron');

const cardPath = path.join(__dirname, 'ui', 'tab-card.html');
const cardWidth = 288;

function rendererIds(page) {
  if (!page || page.isDestroyed() || page.isCrashed()) return new Set();
  const root = page.mainFrame;
  if (!root || root.isDestroyed() || root.detached) return new Set();
  return new Set(root.framesInSubtree.filter((frame) => !frame.isDestroyed() && !frame.detached)
    .map((frame) => frame.osProcessId).filter((pid) => pid > 0));
}

function tabMemory(page, guests, sharedBrowserPage) {
  const ids = rendererIds(page);
  if (!ids.size) return null;
  const shares = new Map([...ids].map((pid) => [pid, 1]));
  if (!sharedBrowserPage) {
    for (const other of guests.values()) {
      const otherPage = other.view?.webContents;
      if (otherPage === page) continue;
      for (const pid of rendererIds(otherPage)) {
        if (shares.has(pid)) shares.set(pid, shares.get(pid) + 1);
      }
    }
  }
  let kib = 0;
  for (const { pid, memory } of app.getAppMetrics()) {
    if (!shares.has(pid) || !Number.isFinite(memory?.workingSetSize)) continue;
    kib += memory.workingSetSize / shares.get(pid);
    shares.delete(pid);
  }
  return shares.size ? null : kib;
}

class TabHoverCard {
  constructor(window, preferences, describe) {
    this.window = window;
    this.preferences = preferences;
    this.describe = describe;
    this.serial = 0;
  }

  show(id, left) {
    clearTimeout(this.leaveTimer);
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    this.current = { id, left, token: ++this.serial, overTab: true };
    if (!this.view) this.create();
    if (this.ready) this.update();
    this.refreshTimer ??= setInterval(() => this.update(), 4000);
  }

  create() {
    const view = new WebContentsView({ webPreferences: { ...this.preferences, focusOnNavigation: false,
      preload: path.join(__dirname, 'tab-card-preload.cjs') } });
    this.view = view;
    view.setBackgroundColor('#00000000');
    const page = view.webContents;
    page.setWindowOpenHandler(() => ({ action: 'deny' }));
    page.on('will-frame-navigate', (event) => event.preventDefault());
    page.on('render-process-gone', () => { if (this.view === view) this.dispose(); });
    // Only this local tooltip view can report its size or extend a hover into the card.
    page.ipc.on('paper:tab-card-sized', (event, token, height) => {
      if (event.senderFrame !== page.mainFrame || token !== this.current?.token || !Number.isFinite(height)) return;
      const [width, availableHeight] = this.window.getContentSize();
      const { left, top } = this.current;
      if (!Number.isFinite(top)) return;
      const w = Math.min(cardWidth, width);
      view.setBounds({ x: Math.max(0, Math.min(left - 6, width - w)), y: top, width: w,
        height: Math.min(availableHeight - top, Math.max(1, Math.ceil(height))) });
      if (!this.attached) {
        this.window.contentView.addChildView(view);
        this.attached = true;
      }
    });
    page.ipc.on('paper:tab-card-pointer', (_event, action, token) => {
      if (!this.current || token !== this.current.token) return;
      if (action === 'enter') clearTimeout(this.leaveTimer);
      else if (action === 'leave' && !this.current.overTab) this.leave();
      else if (action === 'dismiss') this.hide();
    });
    void page.loadFile(cardPath).then(() => {
      if (this.view !== view) return;
      this.ready = true;
      this.update();
    }).catch(() => { if (this.view === view) this.dispose(); });
  }

  update() {
    if (!this.current || !this.ready || this.window.isDestroyed()) return;
    const data = this.describe(this.current.id);
    if (!data) return this.hide();
    const [width, height] = this.window.getContentSize();
    const { top, ...content } = data;
    this.current.top = top;
    if (!this.attached) this.view.setBounds({ x: 0, y: top, width: Math.min(cardWidth, width), height: 1 });
    this.view.webContents.send('paper:tab-card', { ...content, token: this.current.token, maxHeight: height - top });
  }

  leave() {
    if (!this.current) return;
    this.current.overTab = false;
    clearTimeout(this.leaveTimer);
    this.leaveTimer = setTimeout(() => this.hide(), 130);
  }

  hide() {
    clearTimeout(this.leaveTimer);
    clearInterval(this.refreshTimer);
    this.refreshTimer = undefined;
    this.current = undefined;
    if (this.attached && !this.window.isDestroyed()) this.window.contentView.removeChildView(this.view);
    this.attached = false;
    if (this.view && !this.idleTimer) this.idleTimer = setTimeout(() => this.dispose(), 10000);
  }

  dispose() {
    this.hide();
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    const view = this.view;
    this.ready = false;
    this.view = undefined;
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }
}

module.exports = { TabHoverCard, tabMemory };
