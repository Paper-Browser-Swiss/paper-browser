const { randomUUID, randomBytes } = require('node:crypto');
const { ipcMain } = require('electron');
const { passwordOrigin, validLogin, MAX_USERNAME, MAX_PASSWORD } = require('./password-vault.cjs');

const displayName = (name) => name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
  .trim().slice(0, 100) || 'Password only';
const credentialFields = (login) => [
  { label: 'Email or username', value: login.username, maxLength: MAX_USERNAME },
  { label: 'Password', value: login.password, maxLength: MAX_PASSWORD, required: true, password: true },
];

class Passwords {
  #requests = new Map();
  #working = false;

  constructor(vault, { getWindow, currentPage, settingsVisible, showDialog, sendSaved, notify, t = key => key }) {
    this.vault = vault;
    this.t = t;
    this.getWindow = getWindow;
    this.currentPage = currentPage;
    this.settingsVisible = settingsVisible;
    this.showDialog = showDialog;
    this.sendSaved = sendSaved;
    this.notify = notify;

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
        'Check that secure storage is available and try again.').catch(() => {});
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
          'System encryption and a readable local vault are required.').catch(() => {}),
      };
    }
    if (!this.#isCurrent(context)) return unavailable;
    const accounts = logins.map(({ id, username }) => ({
      label: this.t('Fill') + ' ' + (username ? displayName(username).replaceAll('&', '&&') : this.t('Password only')),
      click: () => this.#fill(context, id),
    }));
    return {
      label: 'Passwords',
      submenu: [
        { label: context.origin, enabled: false },
        ...accounts,
        { type: 'separator' },
        { label: 'Save login from this page', click: () => this.#save(context) },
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
      const known = (await this.vault.list(context.origin)).some(({ username }) => username === login.username);
      await this.#promptSave(context.origin, login, known, () => this.#isCurrent(context));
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
      ({ id, kind: 'password', label: username ? displayName(username) : this.t('Password only'), hint: 'Saved login' })) : [];
  }

  fillSuggestion(context, id) { return this.#fill(context, id); }

  async #promptSave(origin, login, known, permitted) {
    if (!permitted()) return;
    const { response, values } = await this.showDialog({
      title: known ? 'Update saved login' : 'Save login', message: origin, credentials: true,
      fields: credentialFields(login),
      buttons: ['Cancel', known ? 'Update' : 'Save'], cancelId: 0,
    });
    if (response !== 1 || !permitted()) return;
    const edited = { username: values?.[0], password: values?.[1] };
    if (validLogin(edited)) await this.vault.save(origin, edited);
  }

  offer(origin, login, canSave, automatically) {
    if (!validLogin(login) || !canSave()) return;
    return this.#run(async () => {
      const known = (await this.vault.list(origin)).find(({ username }) => username === login.username);
      if (known && (await this.vault.get(origin, known.id))?.password === login.password) return;
      if (!canSave()) return;
      if (automatically()) {
        await this.vault.save(origin, login);
        this.notify('Login saved.');
      } else await this.#promptSave(origin, login, known, canSave);
    });
  }

  hasLoginForm(context) { return this.#requestPage(context, 'has-login'); }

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
    if (this.settingsVisible()) this.sendSaved({ logins, error });
  }

  add() {
    if (!this.settingsVisible()) return;
    return this.#run(async () => {
      let website = '';
      let login = { username: '', password: '' };
      let detail = '';
      while (this.settingsVisible()) {
        const { response, values } = await this.showDialog({
          title: 'Add password', detail, credentials: true, credentialEditor: true,
          fields: [{ label: 'Website', value: website, maxLength: 2048, required: true }, ...credentialFields(login)],
          buttons: ['Cancel', 'Save password'], cancelId: 0,
        });
        if (response !== 1 || !this.settingsVisible() || !values) return;
        website = values[0].trim();
        login = { username: values[1], password: values[2] };
        const origin = passwordOrigin(/^[a-z][\w+.-]*:\/\//i.test(website) ? website : 'https://' + website);
        if (!origin || !validLogin(login)) {
          detail = 'Enter an HTTPS website and a password.';
          continue;
        }
        if (await this.vault.save(origin, login, { replace: false })) {
          await this.showSaved();
          this.notify('Password added.');
          return;
        }
        detail = 'This website already has a saved login for that username.';
      }
    });
  }

  edit(id) {
    if (!this.settingsVisible() || typeof id !== 'string' || id.length > 64) return;
    return this.#run(async () => {
      const entry = (await this.vault.list()).find((login) => login.id === id);
      const original = entry && await this.vault.get(entry.origin, id);
      if (!original) return this.showSaved();
      let draft = original;
      let detail = '';
      while (this.settingsVisible()) {
        const { response, values } = await this.showDialog({
          title: 'Saved login', message: original.origin, detail, credentials: true, credentialEditor: true,
          fields: credentialFields(draft), buttons: ['Cancel', 'Save changes'], cancelId: 0,
        });
        if (response !== 1 || !this.settingsVisible()) return;
        draft = { username: values?.[0], password: values?.[1] };
        if (!validLogin(draft)) return;
        const result = await this.vault.edit(original, draft);
        if (result !== 'duplicate') {
          await this.showSaved();
          this.notify(result === 'saved' ? 'Login updated.' : 'This login changed. Open it again to edit the latest version.');
          return;
        }
        detail = 'A login for this website already uses that username. Choose a different username.';
      }
    });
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
