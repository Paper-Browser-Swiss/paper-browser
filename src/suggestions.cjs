const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { WebContentsView } = require('electron');

const popupPath = path.join(__dirname, 'ui', 'suggestions.html');
const popupURL = pathToFileURL(popupPath).href;
const ROW_HEIGHT = 38;

class Suggestions {
  constructor(window, webPreferences, onPick, theme, language) {
    this.window = window;
    this.webPreferences = webPreferences;
    this.onPick = onPick;
    this.theme = theme;
    this.language = language;
    this.serial = 0;
  }

  update({ field, term, anchor, edit, complete }, items) {
    if (!['address', 'search', 'password'].includes(field) || !anchor ||
        !['x', 'top', 'bottom', 'width'].every((key) => Number.isFinite(anchor[key])) || !items.length) {
      this.clear();
      return;
    }
    clearTimeout(this.idleTimer);
    const site = complete ? items.findIndex((item) => item.kind !== 'search' && item.inline) : -1;
    const inline = site >= 0 || !complete ? site : items.findIndex((item) => item.inline);
    this.state = { token: ++this.serial, field, term, anchor, edit, items, inline, selected: -1 };
    this.render();
    if (this.view) return;

    const view = new WebContentsView({
      webPreferences: { ...this.webPreferences, focusOnNavigation: false, preload: path.join(__dirname, 'suggestions-preload.cjs') },
    });
    this.view = view;
    view.webContents.on('render-process-gone', () => { if (view === this.view) this.dispose(); });
    view.setBackgroundColor('#00000000');
    view.webContents.on('will-frame-navigate', (event) => event.preventDefault());
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.render();
    view.webContents.loadFile(popupPath).then(() => {
      if (this.view !== view) return;
      this.ready = true;
      this.render();
    }).catch(() => { if (view === this.view) this.dispose(); });
  }

  reposition(field, anchor) {
    if (this.state?.field !== field) return false;
    this.state.anchor = anchor;
    this.layout();
    return true;
  }

  layout() {
    if (this.view && this.state && !this.window.isDestroyed()) {
      const { anchor, items, field } = this.state;
      const [width, height] = this.window.getContentSize();
      const fullHeight = items.length * ROW_HEIGHT + 2;
      const limit = field === 'address' ? width - 16 : Math.min(width - 16, 640);
      const popupWidth = Math.max(1, Math.min(Math.round(anchor.width), limit));
      const x = Math.max(8, Math.min(width - popupWidth - 8, Math.round(anchor.x)));
      const below = Math.max(0, height - Math.round(anchor.bottom) - 8);
      const above = Math.max(0, Math.round(anchor.top) - 8);
      const openBelow = below >= fullHeight || below >= above;
      const popupHeight = Math.max(1, Math.min(fullHeight, openBelow ? below : above));
      const y = openBelow ? Math.round(anchor.bottom) + 4 : Math.round(anchor.top) - popupHeight - 4;
      this.view.setBounds({ x, y, width: popupWidth, height: popupHeight });
      if (!this.attached) {
        this.window.contentView.addChildView(this.view);
        this.attached = true;
      }
    }
  }

  render() {
    if (!this.state || this.window.isDestroyed()) return;
    const { token, field, term, edit, items, selected, inline } = this.state;
    this.layout();
    if (this.ready) this.view.webContents.send('paper:suggestion-items', {
      token, items, selected, field, theme: this.theme(), language: this.language(),
      terms: field === 'password' ? [] : term.trim().split(/\s+/).filter(Boolean).slice(0, 8),
    });
    if (field === 'password') return;
    this.window.webContents.send('paper:suggestion-state', {
      field, term, edit, count: items.length, selected, label: items[selected]?.label || '',
      completion: items[inline]?.inline || '',
    });
  }

  step({ field, term, direction } = {}) {
    if (!this.state || this.state.field !== field || this.state.term !== term || ![-1, 1].includes(direction)) return;
    const { selected, items } = this.state;
    this.state.selected = selected === -1 && direction === -1
      ? items.length - 1 : (selected + direction + items.length) % items.length;
    this.render();
  }

  accept({ field, term, edit, useCompletion } = {}) {
    if (this.state && this.state.field === field && this.state.term === term && this.state.edit === edit) {
      const { selected, inline } = this.state;
      return this.pick(this.state.token, selected >= 0 ? selected : useCompletion ? inline : -1);
    }
    return false;
  }

  dismiss({ field, term, edit } = {}, getRemaining) {
    const state = this.state;
    if (!state || state.field !== field || field === 'password' || state.term !== term || state.edit !== edit) return;
    this.dismissAt(state.token, state.selected, getRemaining);
  }

  dismissAt(token, index, getRemaining) {
    const state = this.state;
    if (!state || state.token !== token || state.field === 'password' || !Number.isInteger(index)) return;
    const item = state.items[index];
    if (!item) return;
    const remaining = getRemaining(item, state.field, state.term);
    if (!remaining) return;
    if (!remaining.length) {
      this.clear(state.field);
      return true;
    }
    const selected = state.selected > index ? state.selected - 1 : state.selected;
    this.state = { ...state, items: remaining, selected: Math.min(selected, remaining.length - 1),
      inline: -1, token: ++this.serial };
    this.render();
    return true;
  }

  pick(token, index) {
    if (this.state?.token !== token || !Number.isInteger(index)) return false;
    const item = this.state.items[index];
    if (!item) return false;
    this.clear();
    this.onPick(item);
    return true;
  }

  isSender(event) {
    const page = this.view?.webContents;
    return page && !page.isDestroyed() && event.sender === page &&
      event.senderFrame === page.mainFrame && event.senderFrame.url === popupURL;
  }

  isVisibleSender(event) {
    return this.attached && this.isSender(event);
  }

  clear(field) {
    if (!this.state || (field && this.state.field !== field)) return;
    this.state = undefined;
    this.idleTimer = setTimeout(() => this.dispose(), 30_000);
    if (this.attached && !this.window.isDestroyed()) this.window.contentView.removeChildView(this.view);
    this.attached = false;
    if (!this.window.isDestroyed()) this.window.webContents.send('paper:suggestion-state', null);
  }

  dispose() {
    this.clear();
    clearTimeout(this.idleTimer);
    if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close();
    this.view = undefined;
    this.ready = false;
  }
}

module.exports = { Suggestions };
