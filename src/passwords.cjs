const { randomUUID, randomBytes } = require('node:crypto');
const { ipcMain } = require('electron');
const { validLogin, MAX_USERNAME, MAX_PASSWORD } = require('./password-vault.cjs');

const displayName = (name) => name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
  .trim().slice(0, 100) || 'Password only';

class Passwords {
  #requests = new Map();
  #working = false;

  constructor(vault, { getWindow, currentPage, settingsVisible, showDialog }) {
    this.vault = vault;
    this.getWindow = getWindow;
    this.currentPage = currentPage;
    this.settingsVisible = settingsVisible;
    this.showDialog = showDialog;

    this.receive = (event, id, result) => {
      if (typeof id !== 'string') return;
      const request = this.#requests.get(id);
      if (!request || event.senderFrame !== request.context.frame) return;
      request.finish(this.#isCurrent(request.context) ? result : null);
    };
    ipcMain.on('paper:password-result', this.receive);
  }

  dispose() {
    ipcMain.off('paper:password-result', this.receive);
    for (const { finish } of this.#requests.values()) finish(null);
  }

  #isCurrent(context) {
    const active = this.currentPage();
    return active?.frame === context.frame && active.url === context.url &&
      active.navigation === context.navigation;
  }

  #requestPage(context, action, login) {
    if (!this.#isCurrent(context)) return Promise.resolve(null);
    return new Promise((resolve) => {
      const id = randomUUID();
      const finish = (value) => {
        clearTimeout(timeout);
        this.#requests.delete(id);
        resolve(value);
      };
      const timeout = setTimeout(() => finish(null), 2500);
      this.#requests.set(id, { context, finish });
      try {
        context.frame.send('paper:password-form', {
          id, action, origin: context.origin, url: context.url, login,
          limits: { username: MAX_USERNAME, password: MAX_PASSWORD },
        });
      } catch {
        finish(null);
      }
    });
  }

  #message(message, detail) {
    const window = this.getWindow();
    if (!window || window.isDestroyed()) return Promise.resolve();
    return this.showDialog({ title: 'Paper passwords', message, detail });
  }

  async #run(task) {
    if (this.#working) return;
    this.#working = true;
    try {
      await task();
    } catch {
      await this.#message('Paper couldn’t access saved passwords.',
        'Check that Windows encryption is available and try again.').catch(() => {});
    } finally {
      this.#working = false;
    }
  }

  async menu(context) {
    const unavailable = { label: 'Passwords', enabled: false };
    if (!context) return unavailable;
    let logins;
    try {
      logins = await this.vault.list(context.origin);
    } catch {
      return {
        label: 'Passwords',
        click: () => this.#message('Paper couldn’t open the password vault.',
          'Windows encryption and a readable local vault are required.').catch(() => {}),
      };
    }
    if (!this.#isCurrent(context)) return unavailable;
    const accounts = logins.map(({ id, username }) => ({
      label: 'Fill ' + displayName(username).replaceAll('&', '&&'),
      click: () => this.#fill(context, id),
    }));
    return {
      label: 'Passwords',
      submenu: [
        { label: context.origin, enabled: false },
        ...accounts,
        { type: 'separator' },
        { label: 'Save login from this page…', click: () => this.#save(context) },
      ],
    };
  }

  #save(context) {
    return this.#run(async () => {
      const login = await this.#requestPage(context, 'capture');
      if (!this.#isCurrent(context)) return;
      if (!validLogin(login)) {
        await this.#message('Paper couldn’t find a login to save.',
          'Enter your login in a visible sign-in form on this page, then choose Save login again.');
        return;
      }
      const { response } = await this.showDialog({
        title: 'Save login',
        message: 'Save this login?',
        detail: context.origin + '\n' + displayName(login.username) + '\n\nWindows encrypts the login on this PC.',
        buttons: ['Cancel', 'Save'],
        defaultId: 0,
        cancelId: 0,
      });
      if (response === 1 && this.#isCurrent(context)) await this.vault.save(context.origin, login);
    });
  }

  #fill(context, id) {
    return this.#run(async () => {
      if (!this.#isCurrent(context)) return;
      const login = await this.vault.get(context.origin, id);
      if (!this.#isCurrent(context)) return;
      const success = login && await this.#requestPage(context, 'fill', {
        username: login.username, password: login.password,
      });
      if (success !== true && this.#isCurrent(context)) {
        await this.#message('Paper couldn’t fill this login.',
          'Open a visible sign-in form on this site and choose the account again.');
      }
    });
  }

  async suggestions(context) {
    const logins = await this.vault.list(context.origin);
    return this.#isCurrent(context) ? logins.slice(0, 6).map(({ id, username }) =>
      ({ id, kind: 'password', label: displayName(username), hint: 'Saved login' })) : [];
  }

  fillSuggestion(context, id) { return this.#fill(context, id); }

  offer(context, login) {
    if (!this.#isCurrent(context) || !validLogin(login)) return;
    return this.#run(async () => {
      const known = (await this.vault.list(context.origin)).find(({ username }) => username === login.username);
      if (known && (await this.vault.get(context.origin, known.id))?.password === login.password) return;
      const { response } = await this.showDialog({ title: known ? 'Update saved login' : 'Save login',
        message: known ? 'Update this password?' : 'Save this login?', detail: context.origin + '\n' + displayName(login.username),
        buttons: ['Cancel', known ? 'Update' : 'Save'], cancelId: 0 });
      if (response === 1) await this.vault.save(context.origin, login);
    });
  }

  generate(context) {
    return this.#run(async () => {
      const accepted = await this.#requestPage(context, 'generate', { password: 'P8!' + randomBytes(25).toString('base64url') });
      if (accepted !== true && this.#isCurrent(context)) await this.#message('Focus a supported new-password field first.');
    });
  }

  async fillProfile(context, profile) {
    return this.#requestPage(context, 'profile', profile);
  }

  async showSaved() {
    if (!this.settingsVisible()) return;
    let logins = [];
    let error = '';
    try {
      logins = await this.vault.list();
    } catch {
      error = 'Paper couldn’t open the password vault.';
    }
    if (this.settingsVisible()) this.getWindow().webContents.send('paper:saved-passwords', { logins, error });
  }

  remove(id) {
    if (!this.settingsVisible() || typeof id !== 'string' || id.length > 64) return;
    return this.#run(async () => {
      const entry = (await this.vault.list()).find((login) => login.id === id);
      if (!entry || !this.settingsVisible()) return;
      const { response } = await this.showDialog({
        title: 'Remove saved login',
        message: 'Remove this saved login?',
        detail: entry.origin + '\n' + displayName(entry.username),
        buttons: ['Cancel', 'Remove'],
        defaultId: 0,
        cancelId: 0,
      });
      if (response === 1 && this.settingsVisible()) {
        await this.vault.remove(id);
        await this.showSaved();
      }
    });
  }
}

module.exports = { Passwords };
