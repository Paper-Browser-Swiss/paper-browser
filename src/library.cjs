const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { resolveAddress, webURL } = require('./urls.cjs');
const { isFavicon } = require('./favicon-data.cjs');

const LIBRARY_LIMIT = 300;
const ADDRESS_LIMIT = 16_384;

const fold = (text) => text.normalize('NFKC').toLowerCase();

function validFavorite(entry) {
  return typeof entry?.id === 'string' && typeof entry.title === 'string' && entry.title.length <= 160 &&
    typeof entry.url === 'string' && entry.url.length <= ADDRESS_LIMIT && webURL(entry.url)?.href === entry.url;
}

function validSearch(entry) {
  return typeof entry?.id === 'string' && typeof entry.query === 'string' &&
    entry.query.length > 0 && entry.query.length <= ADDRESS_LIMIT &&
    Number.isFinite(entry.used) && Math.abs(entry.used) <= 8.64e15;
}

class Library {
  constructor(file) {
    this.file = file;
    this.favorites = [];
    this.history = [];
    this.revision = 0;
    try {
      const contents = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (contents?.version !== 1 || !Array.isArray(contents.favorites) || !Array.isArray(contents.history) ||
          !contents.favorites.every(validFavorite) || !contents.history.every(validSearch)) {
        throw new Error('Paper could not read its search history and favorites.');
      }
      this.favorites = contents.favorites.map(({ icon, ...entry }) =>
        isFavicon(icon) ? { ...entry, icon } : entry);
      this.history = contents.history.slice(0, LIBRARY_LIMIT);
    } catch (error) {
      if (error.code !== 'ENOENT') this.readError = true;
    }
  }

  #write(favorites, history) {
    if (this.readError) throw new Error('Paper could not read its search history and favorites.');
    const temporary = this.file + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify({ version: 1, favorites, history }, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, this.file);
    this.favorites = favorites;
    this.history = history;
    this.revision++;
  }

  search(query) {
    if (typeof query !== 'string' || !query.trim() || query.length > ADDRESS_LIMIT) return;
    const key = fold(query);
    const existing = this.history.find((search) => fold(search.query) === key);
    const previous = this.history.filter((search) => search !== existing);
    const updated = { id: existing?.id || randomUUID(), query, used: Date.now() };
    this.#write(this.favorites, [updated, ...previous].slice(0, LIBRARY_LIMIT));
  }

  removeSearch(id) {
    const remaining = this.history.filter((item) => item.id !== id);
    if (remaining.length !== this.history.length) this.#write(this.favorites, remaining);
  }

  clearHistory() {
    if (this.history.length) this.#write(this.favorites, []);
  }

  saveFavorite(input, icon) {
    if (typeof input?.url !== 'string' || input.url.length > ADDRESS_LIMIT) {
      return 'Enter a website address.';
    }
    const resolved = resolveAddress(input.url);
    if (!resolved || resolved.query) return 'Enter an HTTP or HTTPS website address.';
    const { url } = resolved;
    const id = input.id ?? randomUUID();
    const slot = this.favorites.findIndex((favorite) => favorite.id === id);
    if (input.id != null && slot < 0) return 'This favorite has already been removed.';
    if (this.favorites.some((favorite) => favorite.url === url && favorite.id !== id)) {
      return 'This site is already in favorites.';
    }

    const name = typeof input.title === 'string' ? input.title.trim().slice(0, 160) : '';
    const entry = { id, url, title: name || new URL(url).hostname };
    const favorites = [...this.favorites];
    const previous = favorites[slot];
    if (isFavicon(icon)) entry.icon = icon;
    else if (previous?.icon && new URL(previous.url).origin === new URL(url).origin) entry.icon = previous.icon;
    if (slot < 0) favorites.push(entry);
    else favorites[slot] = entry;
    this.#write(favorites, this.history);
    return '';
  }

  removeFavorite(id) {
    const remaining = this.favorites.filter((item) => item.id !== id);
    if (remaining.length !== this.favorites.length) this.#write(remaining, this.history);
  }

  setFavoriteIcon(origin, icon) {
    if (!isFavicon(icon)) return;
    const updated = this.favorites.map((entry) => new URL(entry.url).origin === origin && entry.icon !== icon
      ? { ...entry, icon } : entry);
    if (updated.some((entry, index) => entry !== this.favorites[index])) this.#write(updated, this.history);
  }

  suggest(term) {
    const query = fold(term.trim());
    if (!query) return [];
    const score = (text) => {
      const value = fold(text);
      if (value === query) return 0;
      if (value.startsWith(query)) return 1;
      if (value.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(query))) return 2;
      return value.includes(query) ? 3 : Infinity;
    };
    const favorites = this.favorites.map(({ id, title, url }) => ({
      id, kind: 'favorite', label: title, hint: new URL(url).host, score: Math.min(score(title), score(url)),
    }));
    const history = this.history.map(({ id, query }) => ({
      id, kind: 'search', label: query, hint: 'Search history', score: score(query),
    }));
    return [...favorites, ...history].filter((entry) => Number.isFinite(entry.score))
      .sort((left, right) => left.score - right.score).slice(0, 6)
      .map(({ id, kind, label, hint }) => ({ id, kind, label, hint }));
  }
}

module.exports = { Library };
