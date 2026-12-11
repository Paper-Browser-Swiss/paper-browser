const fs = require('node:fs');
const { webURL } = require('./urls.cjs');
const { parseSettingsURL } = require('./settings-pages.cjs');

function writeJSON(file, value) {
  const temporary = file + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(temporary, file);
}

function readWindows(windows) {
  if (!Array.isArray(windows)) return [];
  return windows.filter((entry) => Array.isArray(entry?.tabs) && entry.tabs.length).slice(0, 15)
    .map(({ tabs, activeIndex }) => ({ tabs: tabs.slice(0, 100).map((url) => typeof url === 'string' &&
      url.length <= 16_384 ? webURL(url)?.href || parseSettingsURL(url)?.url || '' : ''),
    activeIndex: Number.isInteger(activeIndex) ? activeIndex : 0 }));
}

class SessionState {
  constructor(file) { this.file = file; }

  read() {
    try {
      return readWindows(JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch { return []; }
  }

  queue(windows) {
    const key = JSON.stringify(windows);
    if (key === this.pending) return;
    clearTimeout(this.timer);
    this.pending = undefined;
    if (key === this.saved) return;
    this.pending = key;
    this.timer = setTimeout(() => this.write(windows), 300);
  }

  write(windows) {
    clearTimeout(this.timer);
    this.pending = undefined;
    if (!windows.length) return;
    const key = JSON.stringify(windows);
    if (key === this.saved) return;
    try {
      writeJSON(this.file, windows);
      this.saved = key;
    } catch { /* A profile write failure must leave browsing usable. */ }
  }
}

module.exports = { SessionState, writeJSON, readWindows };
