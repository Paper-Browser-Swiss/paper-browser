const path = require('node:path');
const { WebContentsView, webContents } = require('electron');

const backdropPath = path.join(__dirname, 'ui', 'extension-backdrop.html');

function isExtensionPage(id, address) {
  const url = URL.parse(address);
  return Boolean(/^[a-p]{32}$/.test(id || '') && url?.protocol === 'chrome-extension:' && url.hostname === id &&
    !url.username && !url.password && !url.port);
}

function extensionPage(extension, options = false) {
  const manifest = extension?.manifest;
  const file = options ? manifest?.options_ui?.page || manifest?.options_page :
    (manifest?.action || manifest?.browser_action || manifest?.page_action)?.default_popup;
  if (typeof file !== 'string' || !file.trim()) return undefined;
  const url = URL.parse(file, `chrome-extension://${extension.id}/`);
  if (url && url.pathname !== '/' && isExtensionPage(extension.id, url.href)) return url.href;
}

class ExtensionPanels {
  constructor(window, webPreferences, chromeSession, browsing, extensionViews, top, toolbarChanged) {
    this.window = window;
    this.webPreferences = webPreferences;
    this.chromeSession = chromeSession;
    this.browsing = browsing;
    this.extensionViews = extensionViews;
    this.top = top;
    this.toolbarChanged = toolbarChanged;
  }

  layout() {
    if (!this.current || this.window.isDestroyed()) return;
    const { cover, view, options, right, preferred } = this.current;
    const [width, height] = this.window.getContentSize();
    const coverTop = this.current.toolbarButton ? this.top : 0;
    cover.setBounds({ x: 0, y: coverTop, width, height: height - coverTop });
    const y = this.top + (options ? 12 : 5);
    const w = Math.min(width - 16, options ? 900 : Math.max(220, Math.min(preferred.width, 540)));
    const h = Math.min(height - y - 8, options ? 740 : Math.max(64, Math.min(preferred.height, 600)));
    const x = options ? Math.round((width - w) / 2) : Math.max(8, width - w - right);
    view.setBounds({ x, y, width: w, height: h });
  }

  async open(extensionId, url, options, position, toolbarButton) {
    this.close();
    const cover = new WebContentsView({ webPreferences: { ...this.webPreferences, session: this.chromeSession, focusOnNavigation: false } });
    const view = new WebContentsView({ webPreferences: { ...this.webPreferences, session: this.browsing,
      enablePreferredSizeMode: !options } });
    const page = view.webContents;
    const current = {
      extensionId, cover, view, options, toolbarButton, pageId: page.id, previousFocus: webContents.getFocusedWebContents(),
      right: Number.isFinite(position) ? Math.max(8, Math.round(position)) : 39,
      preferred: { width: 380, height: 400 },
    };
    this.current = current;
    if (toolbarButton) this.toolbarChanged();
    this.extensionViews.set(page.id, extensionId);
    cover.setBackgroundColor('#00000000');
    view.setBackgroundColor('#ffffff');
    view.setBorderRadius(8);
    const dismiss = (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault();
        this.close();
      }
    };
    cover.webContents.on('before-input-event', dismiss);
    page.on('before-input-event', dismiss);
    cover.webContents.on('before-mouse-event', (event, input) => {
      if (input.type === 'mouseDown') {
        event.preventDefault();
        this.close();
      }
    });
    cover.webContents.on('will-frame-navigate', (event) => event.preventDefault());
    cover.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    page.setWindowOpenHandler(() => ({ action: 'deny' }));
    const checkNavigation = (event) => {
      if (event.isMainFrame && !isExtensionPage(extensionId, event.url)) event.preventDefault();
    };
    page.on('will-frame-navigate', checkNavigation);
    page.on('will-redirect', checkNavigation);
    page.on('will-prevent-unload', (event) => event.preventDefault());
    page.on('preferred-size-changed', (_event, size) => {
      if (this.current !== current || !size.width || !size.height) return;
      current.preferred = size;
      this.layout();
    });
    for (const contents of [cover.webContents, page]) {
      contents.once('render-process-gone', () => { if (this.current === current) this.close(); });
      contents.once('destroyed', () => { if (this.current === current) this.close(); });
    }
    this.window.contentView.addChildView(cover);
    this.window.contentView.addChildView(view);
    this.layout();
    try {
      await Promise.all([cover.webContents.loadFile(backdropPath), page.loadURL(url)]);
      if (this.current === current) page.focus();
    } catch {
      if (this.current === current) {
        this.close();
        throw new Error('Paper couldn’t open this extension page.');
      }
    }
  }

  close(restoreFocus = true) {
    if (!this.current) return;
    const { cover, view, pageId, previousFocus, toolbarButton } = this.current;
    this.current = undefined;
    if (toolbarButton) this.toolbarChanged();
    this.extensionViews.delete(pageId);
    for (const child of [cover, view]) {
      if (!this.window.isDestroyed()) this.window.contentView.removeChildView(child);
      const page = child.webContents;
      if (!page.isDestroyed()) page.close();
    }
    if (restoreFocus && previousFocus && !previousFocus.isDestroyed()) previousFocus.focus();
  }

  unload(id) {
    if (this.current?.extensionId === id) this.close();
  }
}

module.exports = { ExtensionPanels, extensionPage, isExtensionPage };
