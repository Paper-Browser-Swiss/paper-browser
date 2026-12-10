const origin = 'https://autofill.paper.invalid';
const user = 'Paper autofill';

const fields = ['name', 'email', 'tel', 'street-address', 'address-level2', 'address-level1', 'postal-code',
  'country-name', 'cc-name', 'cc-number', 'cc-exp-month', 'cc-exp-year'];

function validCard(number) {
  if (!/^\d{13,19}$/.test(number)) return false;
  const total = [...number].reverse().reduce((sum, character, index) => {
    const digit = Number(character) * (index % 2 ? 2 : 1);
    return sum + (digit > 9 ? digit - 9 : digit);
  }, 0);
  return total % 10 === 0;
}

function normalizeProfile(input) {
  const value = {};
  for (const key of fields) {
    const text = typeof input?.[key] === 'string' ? input[key].trim().slice(0, 200) : '';
    if (text) value[key] = text;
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
  constructor(vault) { this.vault = vault; }

  async read() {
    const [entry] = await this.vault.list(origin);
    if (!entry) return {};
    return normalizeProfile(JSON.parse((await this.vault.get(origin, entry.id)).password));
  }

  async save(value) {
    const profile = normalizeProfile(value);
    if (!Object.keys(profile).length) return this.clear();
    await this.vault.save(origin, { username: user, password: JSON.stringify(profile) });
  }

  async clear() {
    const [entry] = await this.vault.list(origin);
    if (entry) await this.vault.remove(entry.id);
  }
}

module.exports = { Autofill, normalizeProfile };
