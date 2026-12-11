const origin = 'https://autofill.paper.invalid';
const user = 'Paper autofill';

const fields = ['name', 'bday', 'email', 'tel', 'organization', 'street-address', 'address-line2',
  'address-level2', 'address-level1', 'postal-code', 'country-name', 'cc-name', 'cc-number', 'cc-exp-month', 'cc-exp-year'];

function validCard(number) {
  if (!/^\d{13,19}$/.test(number)) return false;
  const total = [...number].reverse().reduce((sum, character, index) => {
    const digit = Number(character) * (index % 2 ? 2 : 1);
    return sum + (digit > 9 ? digit - 9 : digit);
  }, 0);
  return total % 10 === 0;
}

function profileFields(input) {
  const value = {};
  for (const key of fields) {
    const text = typeof input?.[key] === 'string' ? input[key].trim().slice(0, 200) : '';
    if (text) value[key] = text;
  }
  return value;
}

function normalizeProfile(input) {
  const value = profileFields(input);
  if (value.bday) {
    const date = new Date(value.bday + 'T00:00:00Z');
    const today = new Date();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value.bday) || value.bday.startsWith('0000-') ||
        !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value.bday ||
        date.getTime() > Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) {
      throw new Error('Enter a valid date of birth.');
    }
  }
  if (value['cc-number']) {
    value['cc-number'] = value['cc-number'].replace(/[ -]/g, '');
    if (!validCard(value['cc-number'])) throw new Error('Enter a valid card number.');
    if (!/^(0?[1-9]|1[0-2])$/.test(value['cc-exp-month']) || !/^20\d{2}$/.test(value['cc-exp-year'])) {
      throw new Error('Enter a card expiration month and four-digit year.');
    }
  }
  return value;
}

class Autofill {
  #pending = Promise.resolve();

  constructor(vault) { this.vault = vault; }

  #serialize(operation) {
    const result = this.#pending.then(operation);
    this.#pending = result.catch(() => {});
    return result;
  }

  async #read() {
    const [entry] = await this.vault.list(origin);
    if (!entry) return {};
    return normalizeProfile(JSON.parse((await this.vault.get(origin, entry.id)).password));
  }

  read() { return this.#serialize(() => this.#read()); }

  save(value) {
    return this.#serialize(async () => {
      const changes = normalizeProfile(value);
      if (!Object.keys(changes).length) throw new Error('Enter a detail to save.');
      const previous = await this.#read();
      const profile = normalizeProfile({ ...previous, ...changes });
      await this.vault.save(origin, { username: user, password: JSON.stringify(profile) });
    });
  }

  update(value) {
    return this.#serialize(async () => {
      const profile = await this.#read();
      for (const key of fields) {
        if (typeof value?.[key] !== 'string' || !Object.hasOwn(value, key)) continue;
        if (value[key].trim()) profile[key] = value[key];
        else delete profile[key];
      }
      const saved = normalizeProfile(profile);
      if (Object.keys(saved).length) await this.vault.save(origin, { username: user, password: JSON.stringify(saved) });
      else await this.#clear();
      return saved;
    });
  }

  async #clear() {
    const [entry] = await this.vault.list(origin);
    if (entry) await this.vault.remove(entry.id);
  }

  clear() {
    return this.#serialize(() => this.#clear());
  }
}

module.exports = { Autofill, normalizeProfile };
