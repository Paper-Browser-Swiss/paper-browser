const fs = require('node:fs');
const { writeJSON } = require('./session-state.cjs');

class BlockedRequests {
  constructor(file, changed) {
    this.file = file;
    this.changed = changed;
    this.total = 0;
    try {
      const total = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Number.isSafeInteger(total) && total >= 0) this.total = total;
    } catch { /* The counter starts at zero on a new profile. */ }
    this.saved = this.total;
  }

  record() {
    if (this.total === Number.MAX_SAFE_INTEGER) return;
    this.total++;
    this.#schedule();
  }

  #schedule(retries = 2) {
    this.timer ??= setTimeout(() => {
      const saved = this.flush();
      this.changed();
      if (!saved && retries) this.#schedule(retries - 1);
    }, 1000).unref();
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.total === this.saved) return true;
    try {
      writeJSON(this.file, this.total);
      this.saved = this.total;
      return true;
    } catch {
      // Keep the in-memory total when the profile is temporarily locked.
      return false;
    }
  }
}

module.exports = { BlockedRequests };
