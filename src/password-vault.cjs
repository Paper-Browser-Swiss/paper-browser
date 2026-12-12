const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { webURL } = require('./urls.cjs');

const MAX_USERNAME = 1024;
const MAX_PASSWORD = 4096;
const MAX_LOGINS = 1000;

function passwordOrigin(value) {
  if (typeof value !== 'string') return null;
  const url = webURL(value);
  return url?.protocol === 'https:' ? url.origin : null;
}

function validLogin(value) {
  return value && typeof value.username === 'string' && value.username.length <= MAX_USERNAME &&
    typeof value.password === 'string' && value.password.length > 0 && value.password.length <= MAX_PASSWORD;
}

class PasswordVault {
  #pending = Promise.resolve();

  constructor(file, encryption, onChange) {
    this.onChange = onChange;
    this.file = file;
    this.encryption = encryption;
  }

  #serialize(operation) {
    const result = this.#pending.then(operation);
    this.#pending = result.catch(() => {});
    return result;
  }

  async #read() {
    if (!await this.encryption.isAsyncEncryptionAvailable()) throw new Error('Secure storage is unavailable');
    if (process.platform === 'linux' && !['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6']
      .includes(this.encryption.getSelectedStorageBackend())) {
      throw new Error('Unlock a system keyring to use secure storage');
    }
    const data = await fs.readFile(this.file).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!data) return [];

    const { result, shouldReEncrypt } = await this.encryption.decryptStringAsync(data);
    const contents = JSON.parse(result);
    if (contents?.version !== 1 || !Array.isArray(contents.logins) || contents.logins.length > MAX_LOGINS ||
        !contents.logins.every((entry) => validLogin(entry) && typeof entry.id === 'string' &&
          entry.origin && passwordOrigin(entry.origin) === entry.origin)) {
      throw new Error('The password vault is unreadable');
    }
    if (shouldReEncrypt) await this.#write(contents.logins, false);
    return contents.logins;
  }

  async #write(logins, notify = true) {
    const encrypted = await this.encryption.encryptStringAsync(JSON.stringify({ version: 1, logins }));
    // Chromium's legacy Linux v10 format uses a fixed password when the keyring is unavailable.
    if (process.platform === 'linux' && encrypted.toString('ascii', 0, 3) === 'v10') {
      throw new Error('The system keyring is unavailable');
    }
    const temporary = this.file + '.' + randomUUID() + '.tmp';
    await fs.writeFile(temporary, encrypted, { flag: 'wx', mode: 0o600 });
    try {
      await fs.rename(temporary, this.file);
      if (notify) this.onChange?.();
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }

  list(origin) {
    return this.#serialize(async () => (await this.#read())
      .filter((entry) => origin === undefined || origin === entry.origin)
      .map(({ id, origin, username }) => ({ id, origin, username })));
  }

  get(origin, id) {
    return this.#serialize(async () => (await this.#read())
      .find((entry) => entry.origin === origin && entry.id === id));
  }

  save(origin, login, { replace = true } = {}) {
    return this.#serialize(async () => {
      if (!origin || passwordOrigin(origin) !== origin || !validLogin(login)) throw new Error('Invalid login');
      const { username, password } = login;
      const logins = await this.#read();
      const existing = logins.find((entry) => entry.origin === origin && entry.username === username);
      if (existing && !replace) return false;
      if (existing) existing.password = password;
      else {
        if (logins.length >= MAX_LOGINS) throw new Error('The password vault is full');
        logins.push({ id: randomUUID(), origin, username, password });
      }
      await this.#write(logins);
      return true;
    });
  }

  edit(original, login) {
    return this.#serialize(async () => {
      if (!validLogin(login)) throw new Error('Invalid login');
      const logins = await this.#read();
      const entry = logins.find(({ id, origin }) => id === original.id && origin === original.origin);
      if (!entry || entry.username !== original.username || entry.password !== original.password) return 'changed';
      if (logins.some((other) => other !== entry && other.origin === entry.origin && other.username === login.username)) {
        return 'duplicate';
      }
      if (entry.username !== login.username || entry.password !== login.password) {
        entry.username = login.username;
        entry.password = login.password;
        await this.#write(logins);
      }
      return 'saved';
    });
  }

  remove(id) {
    return this.#serialize(async () => {
      const logins = await this.#read();
      const remaining = logins.filter((entry) => entry.id !== id);
      if (remaining.length !== logins.length) await this.#write(remaining);
    });
  }

  import(entries) {
    return this.#serialize(async () => {
      const logins = await this.#read();
      let added = 0;
      for (const entry of entries) {
        if (logins.length >= MAX_LOGINS) break;
        const origin = passwordOrigin(entry?.origin);
        if (!origin || !validLogin(entry) || logins.some((login) => login.origin === origin && login.username === entry.username)) continue;
        logins.push({ id: randomUUID(), origin, username: entry.username, password: entry.password });
        added++;
      }
      if (added) await this.#write(logins);
      return added;
    });
  }

  export() {
    return this.#serialize(async () => (await this.#read()).map(({ origin, username, password }) => ({ origin, username, password })));
  }
}

module.exports = { PasswordVault, passwordOrigin, validLogin, MAX_USERNAME, MAX_PASSWORD };
