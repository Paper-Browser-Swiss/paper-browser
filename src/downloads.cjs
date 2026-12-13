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

  constructor(guests, changed, threat, file, desktop = shell, staging) {
    this.staging = staging;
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
      writeJSON(this.file, [...this.#entries.values()].filter(entry => !entry.item && !entry.pending).slice(-100));
    } catch { /* Keep the download itself when history cannot be written. */ }
  }

  clear() {
    for (const [id, entry] of this.#entries) if (!entry.item && !entry.pending) this.#entries.delete(id);
    this.#save();
    this.changed();
  }

  static cleanStaging(directory) {
    // Only on startup under the profile's single-instance lock. Never follow subdirectories.
    try {
      for (const name of fs.readdirSync(directory)) {
        if (/^[0-9a-f-]{36}\.pending(?:\.crdownload)?$/.test(name)) {
          try { fs.unlinkSync(path.join(directory, name)); } catch { /* Possibly still locked. */ }
        }
      }
    } catch { /* No staged downloads. */ }
  }

  dispose() {
    for (const entry of this.#entries.values()) {
      if (!entry.pending || entry.saving) continue;
      entry.destination = undefined;
      if (entry.item) entry.item.cancel();
      else this.#finish(entry, 'cancelled');
    }
  }

  #finish(entry, state, saved = '') {
    if (entry.pending) {
      try { fs.unlinkSync(entry.pending); } catch { /* Removed by Chromium or cleaned on startup. */ }
      delete entry.pending;
      delete entry.saving;
      delete entry.choosing;
      delete entry.destination;
      delete entry.failed;
    }
    entry.state = state;
    entry.review = entry.paused = false;
    entry.path = saved;
    if (saved) entry.filename = path.basename(saved);
    const completed = [...this.#entries.values()].filter(row => !row.item && !row.pending);
    for (const previous of completed.slice(0, -100)) this.#entries.delete(previous.id);
    this.#save();
    this.changed();
  }

  async #publish(entry) {
    // The save dialog may precede the last bytes. Never overwrite a destination
    // that appeared while the transfer was pending.
    entry.saving = true;
    this.changed();
    try {
      await fs.promises.link(entry.pending, entry.destination).catch(async error => {
        if (!['EXDEV', 'EPERM', 'EOPNOTSUPP', 'ENOSYS'].includes(error.code)) throw error;
        await fs.promises.copyFile(entry.pending, entry.destination, fs.constants.COPYFILE_EXCL);
      });
      this.#finish(entry, 'completed', entry.destination);
    } catch {
      entry.saving = false;
      entry.destination = undefined;
      entry.review = true;
      entry.failed = true;
      this.changed();
    }
  }

  async #review(entry, command, choose) {
    if (entry.choosing || entry.saving) return;
    if (command === 'cancel') {
      if (entry.item) entry.item.cancel();
      else this.#finish(entry, 'cancelled');
      return;
    }
    if (command !== 'keep' || !choose) return;
    entry.choosing = true;
    let result;
    try { result = await choose(path.basename(entry.filename)); }
    finally { if (entry.pending) entry.choosing = false; }
    if (!entry.review || !entry.pending || result.canceled || !result.filePath || !path.isAbsolute(result.filePath)) return;
    entry.destination = result.filePath;
    entry.review = false;
    delete entry.failed;
    if (!entry.item) return this.#publish(entry);
    try { entry.item.resume(); }
    catch (error) { entry.review = true; entry.destination = undefined; throw error; }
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
        const entry = { id, filename, item, time: Date.now(), state: 'progressing', total: 0, received: 0,
          paused: false, review: risky };
        if (risky) {
          // Tiny downloads can finish despite pause(). Never stage under their executable name.
          try {
            fs.mkdirSync(this.staging, { recursive: true, mode: 0o700 });
            entry.pending = path.join(this.staging, id + '.pending');
            item.setSavePath(entry.pending);
          } catch {
            item.cancel();
            return;
          }
        }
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
          delete entry.item;
          update(state);
          if (state === 'completed' && entry.pending) {
            if (entry.destination) void this.#publish(entry);
            else this.changed();
            return;
          }
          this.#finish(entry, state, state === 'completed' ? item.getSavePath() : '');
        });
        // No normal Resume action or dismissible dialog can approve a pending file.
        if (risky) item.pause();
        if (!entry.item) return;
        update('progressing');
        this.changed();
      }
    });
  }

  summary() {
    let active = 0, total = 0, received = 0, paused = 0, unknown = false, visible = false, review = 0;
    for (const entry of this.#entries.values()) {
      if (!this.#session.has(entry)) continue;
      visible = true;
      if (!entry.item && !entry.pending) continue;
      active++;
      if (entry.review) review++;
      if (entry.review || entry.paused || entry.state === 'interrupted') paused++;
      if (entry.total <= 0) unknown = true;
      total += entry.total;
      received += entry.received;
    }
    return { visible, active, review, paused: active > 0 && paused === active,
      percent: unknown || !total ? null : Math.max(0, Math.min(100, Math.floor(100 * received / total))) };
  }

  list(sessionOnly = false) {
    return [...this.#entries.values()].filter(entry => !sessionOnly || this.#session.has(entry)).reverse()
      .map(({ id, filename, state, total, received, paused, path: saved, item, time, review = false, failed, pending, saving }) =>
      ({ id, filename, state: saving ? 'saving' : state, total, received, paused, time, review, failed, active: Boolean(item || pending),
        saved: Boolean(saved), canResume: !review && Boolean(item?.canResume()) }))
      .sort((a, b) => Number(b.review) - Number(a.review));
  }

  async act(id, command, confirm, choose) {
    if (command === 'clear') {
      if (await confirm({ title: 'Clear download history?', message: 'Files on your device and active downloads will be kept.',
        buttons: ['Cancel', 'Clear history'] })) this.clear();
      return;
    }
    const entry = this.#entries.get(id);
    if (!entry) return;
    if (entry.review) return this.#review(entry, command, choose);
    if (entry.saving) return;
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
