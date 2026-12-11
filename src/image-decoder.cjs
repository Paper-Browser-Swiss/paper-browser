const path = require('node:path');
const { WebContentsView } = require('electron');

const decoderPath = path.join(__dirname, 'ui', 'favicon-decoder.html');

class ImageDecoder {
  constructor(webPreferences) {
    this.webPreferences = webPreferences;
  }

  async normalize(image, command, size, timeout) {
    if (!image?.type || !image.bytes.length || this.closed) return null;
    clearTimeout(this.idleTimer);
    if (!this.view) {
      const view = new WebContentsView({ webPreferences: { ...this.webPreferences, backgroundThrottling: false } });
      this.view = view;
      view.webContents.on('will-frame-navigate', (event) => event.preventDefault());
      view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      view.webContents.on('render-process-gone', () => { if (this.view === view) this.#release(); });
      this.ready = view.webContents.loadFile(decoderPath).catch((error) => {
        if (this.view === view) this.#release();
        throw error;
      });
    }
    const view = this.view;
    await this.ready;
    if (this.closed || view !== this.view || view.webContents.isDestroyed()) return null;
    const source = 'data:' + image.type + ';base64,' + image.bytes.toString('base64');
    let timer;
    try {
      const result = await Promise.race([
        view.webContents.executeJavaScript(`window[${JSON.stringify(command)}](${JSON.stringify(source)}, ${size})`),
        new Promise((resolve) => { timer = setTimeout(resolve, timeout); }),
      ]);
      if (result === undefined && this.view === view) this.#release();
      return result ?? null;
    } finally {
      clearTimeout(timer);
      if (view === this.view) {
        clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => this.#release(), 30_000);
      }
    }
  }

  #release() {
    clearTimeout(this.idleTimer);
    const view = this.view;
    this.view = undefined;
    this.ready = undefined;
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }

  dispose() {
    this.closed = true;
    this.#release();
  }
}

module.exports = { ImageDecoder };
