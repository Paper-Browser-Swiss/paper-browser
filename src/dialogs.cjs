const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { WebContentsView, webContents } = require('electron');

const dialogPath = path.join(__dirname, 'ui', 'dialog.html');
const dialogURL = pathToFileURL(dialogPath).href;
const fadingMenus = new Set(['connection', 'extension-menu', 'menu']);

class Dialogs {
  constructor(window, webPreferences, top, toolbarHeight, beforeShow, theme, toolbarChanged, language) {
    this.window = window;
    this.webPreferences = webPreferences;
    this.top = top;
    this.toolbarHeight = toolbarHeight;
    this.toolbarChanged = toolbarChanged;
    this.beforeShow = beforeShow;
    this.theme = theme;
    this.language = language;
    this.serial = 0;
  }

  get isOpen() {
    return Boolean(this.current);
  }

  get isProtectionOpen() {
    return Boolean(this.current?.protection);
  }

  show(options) {
    const buttons = options.buttons || ['Done'];
    const cancelId = options.cancelId ?? 0;
    if (this.current || this.window.isDestroyed()) return Promise.resolve({ response: cancelId });
    clearTimeout(this.idleTimer);
    clearTimeout(this.hideTimer);
    this.beforeShow();
    const previousFocus = webContents.getFocusedWebContents();
    return new Promise((resolve) => {
      this.current = { ...options, fade: fadingMenus.has(options.toolbarButton), buttons, cancelId,
        token: ++this.serial, resolve, previousFocus };
      if (options.toolbarButton) this.toolbarChanged();
      if (this.view) {
        this.present();
        return;
      }
      const view = new WebContentsView({
        webPreferences: { ...this.webPreferences, preload: path.join(__dirname, 'dialog-preload.cjs') },
      });
      this.view = view;
      view.setBackgroundColor('#00000000');
      view.webContents.ipc.on('paper:dialog-hidden', (_event, token) => this.detach(token));
      view.webContents.on('will-frame-navigate', (event) => event.preventDefault());
      view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      view.webContents.on('render-process-gone', () => { if (view === this.view) this.dispose(); });
      this.present();
      view.webContents.loadFile(dialogPath).then(() => {
        if (this.view !== view) return;
        this.ready = true;
        this.present();
      }).catch(() => { if (view === this.view) this.dispose(); });
    });
  }

  layout() {
    if (!this.current || this.window.isDestroyed() || !this.view) return;
    const [width, height] = this.window.getContentSize();
    const y = this.current.toolbarButton ? this.toolbarHeight : 0;
    this.view.setBounds({ x: 0, y, width, height: Math.max(0, height - y) });
  }

  raise() {
    if (!this.current || !this.view || this.window.isDestroyed()) return;
    this.window.contentView.addChildView(this.view);
    this.layout();
  }

  present() {
    if (!this.current || this.window.isDestroyed()) return;
    this.raise();
    if (this.ready) {
      const { resolve, previousFocus, onMenuAction, ...content } = this.current;
      this.view.webContents.send('paper:dialog-content', { ...content, top: this.top - this.view.getBounds().y, theme: this.theme(), language: this.language() });
      this.view.webContents.focus();
    }
  }

  refreshMenu(menu) {
    if (this.current?.menu === menu) this.present();
  }

  updateProtection(protection) {
    const current = this.current?.protection;
    if (!current) return;
    if (current.tabId !== protection.tabId || current.hostname !== protection.hostname) {
      this.dismissMenu();
      return;
    }
    if (Object.keys(protection).every((key) => current[key] === protection[key])) return;
    this.current.protection = protection;
    this.present();
  }

  updateDownloads(transfers) {
    if (!this.current?.transfers) return;
    this.current.transfers = transfers;
    if (this.ready) this.view.webContents.send('paper:transfers', this.current.token, transfers);
  }

  updateZoom(zoom) {
    const current = this.current?.zoom;
    if (!current) return;
    if (!zoom || current.tabId !== zoom.tabId || current.navigation !== zoom.navigation || current.key !== zoom.key || zoom.percent === 100) {
      this.dismissMenu();
      return;
    }
    if (current.percent === zoom.percent) return;
    this.current.zoom = zoom;
    this.present();
  }

  isSender(event) {
    const page = this.view?.webContents;
    return page && !page.isDestroyed() && event.sender === page && event.senderFrame === page.mainFrame &&
      event.senderFrame?.url === dialogURL;
  }

  isZoomSender(event) {
    return Boolean(this.current?.zoom && this.isSender(event));
  }

  receive(event, token, response, values) {
    if (!this.isSender(event) || !this.current || token !== this.current.token ||
        !Number.isInteger(response) || response < 0 || response >= this.current.buttons.length) return;
    const fields = this.current.fields;
    if (fields && response !== this.current.cancelId && (!Array.isArray(values) || values.length !== fields.length ||
        !values.every((value, index) => typeof value === 'string' && value.length <= fields[index].maxLength))) return;
    if (this.current.onMenuAction?.(response)) {
      this.present();
      return;
    }
    this.finish(response, true, fields || (this.current.transfers && typeof values === 'string') ? values : undefined);
  }

  focus() {
    if (this.ready && this.current) this.view.webContents.focus();
  }

  dismissMenu(restoreFocus = false) {
    if (this.current?.menu || this.current?.transfers || this.current?.protection || this.current?.siteInfo || this.current?.zoom) {
      this.finish(this.current.cancelId, restoreFocus);
    }
  }

  detach(token) {
    if (this.current || this.serial !== token || !this.view || this.window.isDestroyed()) return;
    clearTimeout(this.hideTimer);
    this.window.contentView.removeChildView(this.view);
  }

  finish(response, restoreFocus = true, values) {
    if (!this.current) return;
    const { resolve, previousFocus, credentials, token, toolbarButton, fade } = this.current;
    this.current = undefined;
    if (toolbarButton) this.toolbarChanged();
    if (credentials && this.ready && !this.view.webContents.isDestroyed()) this.view.webContents.send('paper:dialog-clear', token);
    if (!this.window.isDestroyed()) {
      // Release focus and dispatch the action immediately. Only the visual layer lingers.
      if (fade && this.ready && !this.view.webContents.isDestroyed()) {
        this.view.webContents.send('paper:dialog-hide', token);
        this.hideTimer = setTimeout(() => this.detach(token), 180);
      } else this.detach(token);
      if (restoreFocus) {
        if (previousFocus && !previousFocus.isDestroyed()) previousFocus.focus();
        else this.window.webContents.focus();
      }
    }
    this.idleTimer = setTimeout(() => this.dispose(), 30_000);
    resolve({ response, values });
  }

  dispose() {
    if (this.current) this.finish(this.current.cancelId, false);
    clearTimeout(this.idleTimer);
    clearTimeout(this.hideTimer);
    const view = this.view;
    this.view = undefined;
    this.ready = false;
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }
}

module.exports = { Dialogs };
