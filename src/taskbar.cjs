const { translate } = require('./ui/language.js');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { webURL } = require('./urls.cjs');
const { writeJSON } = require('./session-state.cjs');

const lifetime = 15 * 60_000;
const prefix = '--paper-reopen=';
const windowsTasks = ['--paper-new-window', '--paper-private-window'];

function taskbarCommand(args) {
  return args.find(arg => windowsTasks.includes(arg) || /^--paper-reopen=[a-f0-9-]{36}$/.test(arg));
}

function snapshot({ tabs, activeIndex = 0 }) {
  const links = tabs.slice(0, 100).map(url => typeof url === 'string' && url.length <= 16384 && webURL(url)?.href);
  const valid = links.filter(Boolean);
  if (!valid.length) return;
  return { tabs: valid, activeIndex: Math.min(valid.length - 1, links.slice(0, activeIndex).filter(Boolean).length) };
}

class Taskbar {
  constructor(app, storage, file, settings = {}) {
    this.settings = settings;
    this.app = app;
    this.storage = storage;
    this.file = file;
    this.entries = [];
    try {
      const encrypted = JSON.parse(fs.readFileSync(file, 'utf8'));
      const saved = JSON.parse(storage.decryptString(Buffer.from(encrypted, 'base64')));
      for (const entry of saved.slice(0, 5)) {
        if (!taskbarCommand([prefix + entry.id]) || !Number.isFinite(entry.time)) continue;
        const state = snapshot(entry);
        if (state) this.entries.push({ ...state, id: entry.id, time: entry.time });
      }
    } catch { /* First use or an unavailable Windows encryption key. */ }
    this.refresh();
  }

  remember(state) {
    const page = snapshot(state);
    if (!page) return;
    this.entries.unshift({ ...page, id: randomUUID(), time: Date.now() });
    this.entries.length = Math.min(this.entries.length, 5);
    clearTimeout(this.pending);
    this.pending = setTimeout(() => this.refresh(), 160);
  }

  take(command) {
    const found = this.entries.find(entry => prefix + entry.id === command);
    this.entries = this.entries.filter(entry => entry !== found);
    this.refresh();
    if (found && this.fresh(found)) return snapshot(found);
  }

  fresh(entry) {
    const age = Date.now() - entry.time;
    return age >= 0 && age < lifetime;
  }

  clear() {
    this.entries = [];
    this.refresh();
  }

  refresh() {
    clearTimeout(this.pending);
    clearTimeout(this.expiry);
    let removed = [];
    try { removed = this.app.getJumpListSettings().removedItems.map(item => item.args); } catch { /* Shell unavailable. */ }
    this.entries = this.entries.filter(entry => this.fresh(entry) && !removed.includes(prefix + entry.id));
    if (this.entries.length) {
      this.expiry = setTimeout(() => this.refresh(), Math.max(1, this.entries.at(-1).time + lifetime - Date.now()));
      this.expiry.unref();
    }
    // The last window can close immediately after this call. Finish writing before the process exits.
    try {
      if (!this.entries.length || !this.storage.isEncryptionAvailable()) fs.rmSync(this.file, { force: true });
      else writeJSON(this.file, this.storage.encryptString(JSON.stringify(this.entries)).toString('base64'));
    } catch { /* Continue with in-memory entries only. */ }
    const t = key => translate(this.settings.language, key);
    const task = (title, args) => ({ type: 'task', program: process.execPath, args, title,
      iconPath: process.execPath, iconIndex: 0 });
    const tasks = { type: 'tasks', items: [
      task(t('New Window'), windowsTasks[0]), task(t('New Private Window'), windowsTasks[1]),
    ] };
    const recent = this.entries.map(({ id, tabs, activeIndex }) => {
      const host = new URL(tabs[activeIndex]).hostname;
      return task(tabs.length === 1 ? host.slice(0, 120) : `${t('Window')} · ${tabs.length} tabs · ${host.slice(0, 92)}`, prefix + id);
    });
    try {
      const categories = recent.length ? [{ type: 'custom', name: t('Recently closed'), items: recent }, tasks] : [tasks];
      if (this.app.setJumpList(categories) !== 'ok' && recent.length) this.app.setJumpList([tasks]);
    } catch { /* A system policy may prevent customization. */ }
  }
}

module.exports = { Taskbar, taskbarCommand };
