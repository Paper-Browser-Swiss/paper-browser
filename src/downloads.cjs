const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { shell } = require('electron');
const { writeJSON } = require('./session-state.cjs');
const { popupOpener } = require('./page-windows.cjs');

const riskyFile = (name) => /\.(?:ade|appimage|appx|bat|cab|cmd|com|command|cpl|deb|desktop|dll|dmg|exe|hta|iso|js|jse|lnk|msi|msix|msixbundle|msp|pif|pkg|ps1|reg|rpm|run|scr|sh|vbe|vbs|wsf)$/i.test(name);

class Downloads {
  #entries = new Map();
  #session = new WeakSet();

  constructor(guests, changed, threat, file, desktop = shell) {
    this.desktop = desktop;
    this.guests = guests;
    this.changed = changed;
    this.threat = threat;
    this.file = file;
    if (!file) return; // Private windows share only their temporary partition.
    try {
      const records = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const entry of records.slice(-100)) {
        if (typeof entry?.id !== 'string' || typeof entry.filename !== 'string' ||
            !['completed', 'cancelled', 'interrupted'].includes(entry.state)) continue;
        const saved = entry.state === 'completed' && typeof entry.path === 'string' && path.isAbsolute(entry.path);
        this.#entries.set(entry.id, { id: entry.id, filename: saved ? path.basename(entry.path) : entry.filename,
          state: entry.state, path: saved ? entry.path : '', received: entry.received, total: entry.total,
          time: Number.isSafeInteger(entry.time) && entry.time > 0 && entry.time <= Date.now() ? entry.time : 0 });
      }
    } catch { /* Downloading remains available if its history cannot be read. */ }
  }

  #save() {
    if (!this.file) return;
    try {
      writeJSON(this.file, [...this.#entries.values()].filter((entry) => !entry.item).slice(-100));
    } catch { /* Keep the download itself when history cannot be written. */ }
  }

  clear() {
    for (const [id, entry] of this.#entries) if (!entry.item) this.#entries.delete(id);
    this.#save();
    this.changed();
  }

  attach(session) {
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
      {
        const id = randomUUID();
        const entry = { id, filename, item, time: Date.now(), state: 'progressing', total: 0, received: 0, paused: false };
        this.#session.add(entry);
        this.#entries.set(id, entry);
        const update = (state) => {
          entry.state = state;
          entry.total = item.getTotalBytes();
          entry.received = item.getReceivedBytes();
          entry.paused = Boolean(entry.item && item.isPaused());
        };
        item.on('updated', (_event, state) => { update(state); this.changed(); });
        item.once('done', (_event, state) => {
          entry.path = state === 'completed' ? item.getSavePath() : '';
          if (entry.path) entry.filename = path.basename(entry.path);
          delete entry.item;
          update(state);
          const completed = [...this.#entries.values()].filter((download) => !download.item);
          for (const previous of completed.slice(0, -100)) this.#entries.delete(previous.id);
          this.#save();
          this.changed();
        });
        update('progressing');
        this.changed();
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

  summary() {
    let active = 0, total = 0, received = 0, paused = 0, unknown = false, visible = false;
    for (const entry of this.#entries.values()) {
      if (!this.#session.has(entry)) continue;
      visible = true;
      if (!entry.item) continue;
      active++;
      if (entry.paused || entry.state === 'interrupted') paused++;
      if (entry.total <= 0) unknown = true;
      total += entry.total;
      received += entry.received;
    }
    return { visible, active, paused: active > 0 && paused === active,
      percent: unknown || !total ? null : Math.max(0, Math.min(100, Math.floor(100 * received / total))) };
  }

  list(sessionOnly = false) {
    return [...this.#entries.values()].filter(entry => !sessionOnly || this.#session.has(entry)).reverse()
      .map(({ id, filename, state, total, received, paused, path: saved, item, time }) =>
      ({ id, filename, state, total, received, paused, time, active: Boolean(item),
        saved: Boolean(saved), canResume: Boolean(item?.canResume()) }));
  }

  async act(id, command, confirm) {
    if (command === 'clear') {
      if (await confirm({ title: 'Clear download history?', message: 'Files on your device and active downloads will be kept.',
        buttons: ['Cancel', 'Clear history'] })) this.clear();
      return;
    }
    const entry = this.#entries.get(id);
    if (!entry) return;
    if (entry.item) {
      if (command === 'cancel') entry.item.cancel();
      if (command === 'pause') entry.item.pause();
      if (command === 'resume' && entry.item.canResume()) entry.item.resume();
      this.changed();
      return;
    }
    if (command === 'remove') {
      this.#entries.delete(id);
      this.#save();
      this.changed();
      return;
    }
    if (!['folder', 'open', 'trash'].includes(command) || entry.state !== 'completed' ||
        !entry.path || !path.isAbsolute(entry.path)) return;
    // The renderer supplies an opaque ID only. Recheck the saved file after a prompt.
    const file = entry.path;
    const stat = await fs.promises.lstat(file).catch(() => null);
    if (!stat?.isFile()) return 'File unavailable. It may have been moved or deleted.';
    if (command === 'trash' || (command === 'open' && riskyFile(entry.filename))) {
      const deleting = command === 'trash';
      if (!await confirm({ title: deleting ? 'Delete file?' : 'Open this file?', message: file, literalMessage: true,
        detail: deleting ? 'Move this file to the system trash and remove it from download history.' :
          'This file can run code on your computer. Open it only if you trust its source.',
        buttons: ['Cancel', deleting ? 'Delete file' : 'Open'] })) return;
      const current = await fs.promises.lstat(file).catch(() => null);
      if (!current?.isFile() || current.dev !== stat.dev || current.ino !== stat.ino || current.mtimeMs !== stat.mtimeMs ||
          current.size !== stat.size) return 'File changed. Try again.';
    }
    if (this.#entries.get(id) !== entry) return;
    if (command === 'folder') this.desktop.showItemInFolder(file);
    if (command === 'open' && await this.desktop.openPath(file)) return 'Could not open the file.';
    if (command === 'trash') {
      await this.desktop.trashItem(file);
      this.#entries.delete(id);
      this.#save();
      this.changed();
      return 'File moved to trash.';
    }
  }
}

module.exports = { Downloads, riskyFile };
