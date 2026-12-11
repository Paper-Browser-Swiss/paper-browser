const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { WebContentsView } = require('electron');

const noticePath = path.join(__dirname, 'ui', 'notice.html');
const noticeURL = pathToFileURL(noticePath).href;
const margin = 14;
const shadowGutter = { inline: 8, bottom: 12 };

class Notices {
  constructor(window, preferences, theme) {
    this.window = window;
    this.preferences = preferences;
    this.theme = theme;
    this.height = 61;
  }

  show(message) {
    if (typeof message !== 'string' || !message.trim() || this.window.isDestroyed()) return;
    this.message = message.trim().slice(0, 500);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.dismiss(), 5000);
    if (this.view) return this.present();

    const view = new WebContentsView({ webPreferences: { ...this.preferences,
      preload: path.join(__dirname, 'notice-preload.cjs') } });
    this.view = view;
    view.setBackgroundColor('#00000000');
    view.webContents.on('will-frame-navigate', (event) => event.preventDefault());
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    view.webContents.on('render-process-gone', () => { if (this.view === view) this.dispose(); });
    void view.webContents.loadFile(noticePath).then(() => {
      if (this.view !== view) return;
      this.ready = true;
      this.present();
    }).catch(() => this.dispose());
  }

  present() {
    if (!this.ready || !this.message || this.window.isDestroyed()) return;
    this.raise();
    this.view.webContents.send('paper:notice-content', { message: this.message, theme: this.theme() });
  }

  raise() {
    if (!this.ready || !this.message || this.window.isDestroyed()) return;
    this.window.contentView.addChildView(this.view);
    this.attached = true;
    this.layout();
  }

  layout() {
    if (!this.attached || this.window.isDestroyed()) return;
    const [width, height] = this.window.getContentSize();
    const widthWithShadow = Math.min(310, width - margin * 2) + shadowGutter.inline * 2;
    this.view.setBounds({ x: margin - shadowGutter.inline, y: height - this.height - margin + shadowGutter.bottom,
      width: widthWithShadow, height: this.height });
  }

  receive(event, action, value) {
    const page = this.view?.webContents;
    if (!this.attached || !page || page.isDestroyed() || event.sender !== page ||
        !event.senderFrame || event.senderFrame !== page.mainFrame || event.senderFrame.url !== noticeURL) return;
    if (action === 'height' && Number.isInteger(value) && value >= 61 && value <= 184 && value !== this.height) {
      this.height = value;
      this.layout();
    }
    if (action === 'dismiss') this.dismiss();
  }

  dismiss() {
    clearTimeout(this.timer);
    this.message = undefined;
    if (this.attached && !this.window.isDestroyed()) this.window.contentView.removeChildView(this.view);
    this.attached = false;
  }

  dispose() {
    this.dismiss();
    const view = this.view;
    this.view = undefined;
    this.ready = false;
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }
}

module.exports = { Notices };
