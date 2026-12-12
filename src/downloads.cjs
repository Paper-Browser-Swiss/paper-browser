const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { shell } = require('electron');
const { writeJSON } = require('./session-state.cjs');
const { popupOpener } = require('./page-windows.cjs');

const riskyFile = (name) => /\.(?:ade|appimage|appx|bat|cab|cmd|com|command|cpl|deb|desktop|dll|dmg|exe|hta|iso|js|jse|lnk|msi|msix|msixbundle|msp|pif|pkg|ps1|reg|rpm|run|scr|sh|vbe|vbs|wsf)$/i.test(name);

class Downloads {
  #entries = new Map();

  constructor(guests, changed, threat, file) {
    this.guests = guests;
    this.changed = changed;
    this.threat = threat;
    this.file = file;
    try {
      const records = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const entry of records.slice(-100)) if (entry?.id && typeof entry.filename === 'string') this.#entries.set(entry.id, entry);
    } catch { /* Downloading remains available if its history cannot be read. */ }
  }

  #save() {
    try {
      writeJSON(this.file, [...this.#entries.values()].filter((entry) => !entry.item).slice(-100));
    } catch { /* Keep the download itself when history cannot be written. */ }
  }

  clear() {
    for (const [id, entry] of this.#entries) if (!entry.item) this.#entries.delete(id);
    this.#save();
    this.changed();
  }

  attach(session, privateMode) {
    session.on('will-download', (_event, item, contents) => {
      const tab = this.guests.get(contents?.id) || popupOpener(contents);
      if (!tab) return; // Internal saves and fixture downloads have their own handling.
      const filename = item.getFilename();
      if (item.getURLChain().some((url) => this.threat(url))) {
        item.cancel();
        void tab.showDialog({ title: 'Download blocked', message: 'This download came from a site on the harmful-site list.' });
        return;
      }
      const risky = riskyFile(filename);
      tab.downloadCount = (tab.downloadCount || 0) + 1;
      item.once('done', () => { tab.downloadCount--; });
      const id = randomUUID();
      if (!privateMode) {
        const entry = { id, filename, item, state: 'progressing', total: 0, received: 0, paused: false };
        this.#entries.set(id, entry);
        const update = (state) => {
          entry.state = state;
          entry.total = item.getTotalBytes();
          entry.received = item.getReceivedBytes();
          entry.paused = item.isPaused();
          this.changed();
        };
        item.on('updated', (_event, state) => update(state));
        item.on('done', (_event, state) => {
          entry.path = state === 'completed' ? item.getSavePath() : '';
          update(state);
          if (state === 'completed' || state === 'cancelled' || !item.canResume()) delete entry.item;
          const completed = [...this.#entries.values()].filter((download) => !download.item);
          for (const previous of completed.slice(0, -100)) this.#entries.delete(previous.id);
          this.#save();
        });
        update('progressing');
      }
      if (risky) {
        let done = false;
        item.once('done', () => { done = true; });
        item.pause();
        void tab.showDialog({ title: 'Potentially dangerous download', message: filename, literalMessage: true,
          detail: 'This file can run code on your computer. Keep it only if you trust its source.',
          buttons: ['Cancel download', 'Keep download'], cancelId: 0,
        }).then(({ response }) => {
          if (done) return;
          if (response === 1) item.resume();
          else item.cancel();
        }, () => { if (!done) item.cancel(); });
      }
    });
  }

  list() {
    return [...this.#entries.values()].reverse().map(({ id, filename, state, total, received, paused, path: saved, item }) =>
      ({ id, filename, state, total, received, paused, saved: Boolean(saved), canResume: Boolean(item?.canResume()) }));
  }

  act(id, command) {
    const entry = this.#entries.get(id);
    if (!entry) return;
    if (command === 'folder' && entry.state === 'completed' && typeof entry.path === 'string' && path.isAbsolute(entry.path)) {
      shell.showItemInFolder(entry.path);
    }
    if (command === 'cancel') entry.item?.cancel();
    if (command === 'pause') entry.item?.pause();
    if (command === 'resume' && entry.item?.canResume()) entry.item.resume();
    this.changed();
  }
}

module.exports = { Downloads, riskyFile };
