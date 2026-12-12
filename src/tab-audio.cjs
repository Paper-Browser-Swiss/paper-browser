const PAUSE_GRACE_MS = 10_000;

// One indicator per live page, including its embedded players. Keep the timer
// with the tab when it moves between windows, independent of renderer throttling.
class TabAudio {
  #frames = new Set();
  #timer;
  #audible = false;
  #untrackedPlayer = false;
  visible = false;

  get active() { return this.#audible || this.#untrackedPlayer || this.#frames.size > 0; }

  playback(frame, playing) {
    if (playing) {
      this.#frames.add(frame);
      this.#untrackedPlayer = false;
    } else this.#frames.delete(frame);
    this.#refresh();
  }

  // A detached element or a player inside a shadow root can bypass document
  // listeners. After hearing it once, hold the indicator until Chromium pauses it.
  sound(audible, playing) {
    this.#audible = audible;
    if (audible && playing && !this.#frames.size) this.#untrackedPlayer = true;
    this.#refresh();
  }

  paused() {
    this.#untrackedPlayer = false;
    this.#refresh();
  }

  #refresh() {
    for (const frame of this.#frames) {
      if (frame.isDestroyed() || frame.detached) this.#frames.delete(frame);
    }
    if (this.active) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
      if (!this.visible) {
        this.visible = true;
        this.changed();
      }
    } else if (this.visible && !this.#timer) {
      this.#timer = setTimeout(() => {
        this.#timer = undefined;
        this.visible = false;
        this.changed();
      }, PAUSE_GRACE_MS);
      this.#timer.unref();
    }
  }

  reset() {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#frames.clear();
    this.#untrackedPlayer = this.#audible = this.visible = false;
  }
}

module.exports = { TabAudio };
