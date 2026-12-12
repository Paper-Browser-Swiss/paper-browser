const fs = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const { resolveAddress, webURL } = require('./urls.cjs');
const { isFavicon } = require('./favicon-data.cjs');
const { getDomain } = require('tldts');

const LIBRARY_LIMIT = 300;
const PAGE_LIMIT = 2500;
const ADDRESS_LIMIT = 16_384;
const AUTO_THRESHOLD = 10;

function domainOf(url) {
  const host = url.hostname.replace(/\.$/, '');
  return getDomain(host, { allowPrivateDomains: true }) || host;
}

function rootDomain(url) {
  return url.href === url.origin + '/' ? domainOf(url) : '';
}

function expiresAt(last) {
  const date = new Date(last);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + 3, 1);
  const end = new Date(date);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, end.getUTCDate()));
  return date.getTime();
}
// Old builds validated before percent encoding. Keep their expanded links readable and editable.
const LEGACY_URL_LIMIT = ADDRESS_LIMIT * 9 + 32;
const YOUTUBE = 'https://www.youtube.com';
const GOOGLE_MAPS = 'https://maps.google.com';
// Google also serves Maps under /maps on its main and regional search hosts.
const mapsPage = /^https:\/\/(?:www\.)?google\.(?:com|(?:co\.|com\.)?[a-z]{2})\/maps(?:[/?#]|$)/;
const searchResults = /^(?:www\.)?(?:google\.(?:com|(?:co\.|com\.)?[a-z]{2})|bing\.com|search\.brave\.com)$/;

const fold = (text) => text.normalize('NFKC').toLowerCase();
const words = (text) => text.split(/[^\p{L}\p{N}]+/u);

function searchField(text) {
  const value = fold(text);
  return { value, parts: words(value) };
}
const suggestionKey = ({ kind, id }) => kind + ':' + id;
const hiddenPage = url => 'page:' + createHash('sha256').update(url).digest('hex');

function indexPage(page) {
  const url = webURL(page.url);
  // Keep search results and Maps locations out of the dropdown. Their existing
  // query and service shortcuts have separate completion and dismissal rules.
  if (!url || mapsPage.test(page.url) || url.hostname === 'maps.google.com' ||
      (url.searchParams.has('q') && ((searchResults.test(url.hostname) && url.pathname === '/search') ||
        /^(?:www\.)?duckduckgo\.com$/.test(url.hostname)))) return null;
  const address = url.host + (url.pathname === '/' ? '' : url.pathname);
  const title = page.title.trim().replace(/[\u202a-\u202e\u2066-\u2069]/g, '');
  const named = title && title !== url.hostname && title !== page.url && title !== address;
  let location = address;
  try { location = decodeURI(address); } catch { /* Malformed escapes remain searchable as typed. */ }
  const label = named ? title : address;
  const titleField = named ? fold(title) : '';
  location = fold(location);
  return { page, origin: url.origin, address, label, title: titleField, location,
    words: words(titleField + ' ' + location), base: page.url.split('#', 1)[0] };
}

function pageRank(entry, query, terms) {
  const { title, location } = entry;
  if (title === query || location === query) return 0;
  if (title.startsWith(query)) return 1;
  if (!terms.every(term => title.includes(term) || location.includes(term))) return Infinity;
  return terms.every(term => entry.words.some(word => word.startsWith(term))) ? 2 : 3;
}

function validFavorite(entry) {
  return typeof entry?.id === 'string' && typeof entry.title === 'string' && entry.title.length <= 160 &&
    typeof entry.url === 'string' && entry.url.length <= LEGACY_URL_LIMIT && webURL(entry.url)?.href === entry.url;
}

function validSearch(entry) {
  return typeof entry?.id === 'string' && typeof entry.query === 'string' &&
    entry.query.length > 0 && entry.query.length <= ADDRESS_LIMIT &&
    Number.isFinite(entry.used) && Math.abs(entry.used) <= 8.64e15;
}

function displaySite(address, typed) {
  const url = new URL(address);
  if (/^https?:/i.test(typed)) return url.origin;
  return /^www\./i.test(typed) ? url.host : url.host.replace(/^www\./i, '');
}

function completion(text, typed) {
  return text.length > typed.length && text.toLowerCase().startsWith(typed.toLowerCase())
    ? typed + text.slice(typed.length) : '';
}

class Library {
  #mapsPageCached;
  #pageIndex;
  #pageFields = new WeakMap();
  #opened = new WeakMap();
  #counts = new Map();

  constructor(file) {
    this.file = file;
    this.bookmarks = [];
    this.favorites = [];
    this.favoritesRevision = 0;
    this.history = [];
    this.visited = [];
    this.pages = [];
    this.dismissedSuggestions = new Set();
    this.revision = 0;
    this.bookmarksRevision = 0;
    if (!file) return;
    try {
      const contents = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (contents?.version !== 1 || !Array.isArray(contents.favorites) || !Array.isArray(contents.history) ||
          !contents.favorites.every(validFavorite) || !contents.history.every(validSearch)) {
        throw new Error('Paper could not read its search history and favorites.');
      }
      this.bookmarks = contents.favorites.map(({ icon, ...entry }) =>
        isFavicon(icon) ? { ...entry, icon } : entry);
      // Keep the legacy "favorites" field for bookmarks, including folders, duplicates and IDs.
      // Only a missing Home list means an upgrade. An empty one is a deliberate choice.
      if (contents.homeFavorites === undefined) {
        this.favorites = this.bookmarks.map(({ url, title, icon }) => ({
          id: randomUUID(), url, title, ...(icon && { icon }),
        }));
      } else {
        this.favorites = contents.homeFavorites.map(({ icon, ...entry }) => {
          if (!validFavorite(entry)) throw new Error('Invalid Home favorite');
          return isFavicon(icon) ? { ...entry, icon } : entry;
        });
      }
      this.history = contents.history.slice(0, LIBRARY_LIMIT);
      if (Array.isArray(contents.favoriteVisits)) {
        for (const item of contents.favoriteVisits.slice(-PAGE_LIMIT)) {
          if (typeof item?.domain === 'string' && item.domain.length <= 253 &&
              Number.isInteger(item.count) && item.count > 0 && item.count < AUTO_THRESHOLD &&
              Number.isFinite(item.last)) this.#counts.set(item.domain, item);
        }
      }
      if (Array.isArray(contents.dismissedSuggestions)) {
        this.dismissedSuggestions = new Set(contents.dismissedSuggestions.filter((key) => typeof key === 'string' &&
          key.length <= ADDRESS_LIMIT + 9 && /^(?:(?:search|site|favorite):.+|page:[a-f0-9]{64}$)/.test(key)).slice(0, LIBRARY_LIMIT));
      }
      if (Array.isArray(contents.pages)) this.pages = contents.pages.filter((entry) => typeof entry?.id === 'string' &&
        typeof entry.url === 'string' && entry.url.length <= ADDRESS_LIMIT && webURL(entry.url) &&
        typeof entry.title === 'string' && entry.title.length <= 256 && Number.isFinite(entry.used)).slice(0, PAGE_LIMIT);
      if (Array.isArray(contents.visited)) {
        this.visited = contents.visited.filter((item) => typeof item?.origin === 'string' &&
          webURL(item.origin)?.origin === item.origin && Number.isFinite(item.used)).slice(0, LIBRARY_LIMIT)
          .map(({ icon, ...entry }) => isFavicon(icon) ? { ...entry, icon } : entry);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') this.readError = true;
    }
    this.expireFavorites();
  }

  #write(bookmarks, history, visited = this.visited, pages = this.pages, dismissedSuggestions = this.dismissedSuggestions,
    defer = false, home = this.favorites) {
    if (this.readError) throw new Error('Paper could not read its search history and favorites.');
    if (defer) {
      this.flushTimer ??= setTimeout(() => this.flush(), 250);
    } else {
      this.#persist(bookmarks, history, visited, pages, dismissedSuggestions, home);
    }
    if (this.bookmarks !== bookmarks) {
      this.bookmarksRevision++;
      this.bookmarkIndex = undefined;
    }
    this.bookmarks = bookmarks;
    if (this.favorites !== home) {
      this.favorites = home;
      this.favoritesRevision++;
      this.homeIndex = undefined;
    }
    this.history = history;
    this.visited = visited;
    if (this.pages !== pages) {
      this.#mapsPageCached = undefined;
      this.#pageIndex = undefined;
    }
    this.pages = pages;
    this.dismissedSuggestions = dismissedSuggestions;
    this.revision++;
  }

  #persist(bookmarks, history, visited, pages, dismissedSuggestions, homeFavorites = this.favorites) {
    const temporary = this.file + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify({
      version: 1, favorites: bookmarks, homeFavorites, history, visited, pages, dismissedSuggestions: [...dismissedSuggestions],
      favoriteVisits: [...this.#counts.values()],
    }), { mode: 0o600 });
    fs.renameSync(temporary, this.file);
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
  }

  flush() {
    if (!this.flushTimer) return;
    try {
      this.#persist(this.bookmarks, this.history, this.visited, this.pages, this.dismissedSuggestions);
    } catch {
      this.flushTimer = undefined;
    }
  }

  search(query) {
    if (typeof query !== 'string' || !query.trim() || query.length > ADDRESS_LIMIT) return;
    const key = fold(query);
    const existing = this.history.find((search) => fold(search.query) === key);
    const previous = this.history.filter((search) => search !== existing);
    const updated = { id: existing?.id || randomUUID(), query, used: Date.now() };
    this.#write(this.bookmarks, [updated, ...previous].slice(0, LIBRARY_LIMIT));
  }

  removeSearch(id) {
    const remaining = this.history.filter((item) => item.id !== id);
    if (remaining.length !== this.history.length) this.#write(this.bookmarks, remaining);
  }

  clearAutomaticFavorites() {
    if (this.readError || (!this.#counts.size && !this.favorites.some(item => item.automatic))) return;
    this.#counts.clear();
    this.#opened = new WeakMap();
    this.#write(this.bookmarks, this.history, this.visited, this.pages, this.dismissedSuggestions, true,
      this.favorites.filter(item => !item.automatic));
    this.flush();
  }

  clearHistory() {
    if (this.history.length || this.visited.length || this.pages.length || this.dismissedSuggestions.size ||
        this.#counts.size || this.favorites.some(item => item.automatic)) {
      this.#counts.clear();
      this.#opened = new WeakMap();
      this.#write(this.bookmarks, [], [], [], new Set(), false, this.favorites.filter(item => !item.automatic));
    }
  }

  // Tab objects survive drag transfers and renderer suspension. Never store IDs or paths in counters.
  recordOpening(tab, address, { restored = false, sameDocument = false, now = Date.now(), icon } = {}) {
    const url = webURL(address);
    if (!url || !this.file || this.readError || tab.privateMode) return;
    const domain = domainOf(url);
    if (!domain) return;
    let seen = this.#opened.get(tab);
    if (!seen) this.#opened.set(tab, seen = new Set());
    const first = !seen.has(domain);
    seen.add(domain);
    if (restored) return;
    const tile = this.#homeIndex().roots.get(domain);
    if (tile) {
      if (!tile.automatic || now <= tile.lastOpened) return;
      tile.lastOpened = now;
    } else {
      if (!first || sameDocument) return;
      const previous = this.#counts.get(domain);
      const count = (previous && expiresAt(previous.last) > now ? previous.count : 0) + 1;
      this.#counts.delete(domain);
      if (count >= AUTO_THRESHOLD) {
        url.hostname = domain;
        const entry = { id: randomUUID(), url: url.origin + '/', title: domain.slice(0, 160), automatic: true, lastOpened: now };
        if (isFavicon(icon)) entry.icon = icon;
        this.#write(this.bookmarks, this.history, this.visited, this.pages, this.dismissedSuggestions, true, [...this.favorites, entry]);
        return;
      }
      this.#counts.set(domain, { domain, count, last: now });
      if (this.#counts.size > PAGE_LIMIT) this.#counts.delete(this.#counts.keys().next().value);
    }
    this.flushTimer ??= setTimeout(() => this.flush(), 250);
  }

  expireFavorites(now = Date.now()) {
    if (!this.file || this.readError) return false;
    let dirty = false;
    for (const [domain, entry] of this.#counts) {
      if (expiresAt(entry.last) <= now) {
        this.#counts.delete(domain);
        dirty = true;
      }
    }
    const keep = this.favorites.filter(item => item.automatic !== true || expiresAt(item.lastOpened) > now);
    if (keep.length !== this.favorites.length) {
      this.#write(this.bookmarks, this.history, this.visited, this.pages, this.dismissedSuggestions, true, keep);
      return true;
    }
    if (dirty) this.flushTimer ??= setTimeout(() => this.flush(), 250);
    return false;
  }

  dismissSuggestion(item) {
    const page = item.kind === 'page' && this.pages.find(entry => entry.id === item.id);
    if (item.kind === 'page' && !page) return;
    const key = page ? hiddenPage(page.url) : suggestionKey(item);
    if (this.dismissedSuggestions.has(key)) return;
    const dismissed = new Set([key, ...this.dismissedSuggestions].slice(0, LIBRARY_LIMIT));
    this.#write(this.bookmarks, this.history, this.visited, this.pages, dismissed);
  }

  visit(address, title = '', redirectedFrom) {
    const url = webURL(address);
    if (!url || url.href.length > ADDRESS_LIMIT) return;
    const { origin } = url;
    const used = Date.now();
    let visited = this.visited;
    const remember = (origin) => {
      const latest = visited[0];
      if (latest?.origin === origin && used - latest.used < 60_000) return;
      const known = visited.find(entry => entry.origin === origin);
      visited = [{ ...known, origin, used }, ...visited.filter(entry => entry !== known)].slice(0, LIBRARY_LIMIT);
    };
    // Keep the original host available for completion without creating a second history page.
    if (redirectedFrom && redirectedFrom !== origin && webURL(redirectedFrom)?.origin === redirectedFrom) {
      remember(redirectedFrom);
    }
    remember(origin);
    const previous = this.pages[0];
    const repeat = previous?.url === url.href && used - previous.used < 60_000;
    const name = title.trim().slice(0, 256) || url.hostname;
    if (repeat && name === previous.title && visited === this.visited) return previous.id;
    const entry = { id: repeat ? previous.id : randomUUID(), url: url.href, title: name, used: repeat ? previous.used : used };
    const pages = [entry, ...(repeat ? this.pages.slice(1) : this.pages)].slice(0, PAGE_LIMIT);
    this.#write(this.bookmarks, this.history, visited, pages, this.dismissedSuggestions, true);
    return entry.id;
  }

  updateTitle(id, url, title) {
    if (!id || !title) return;
    const index = this.pages.findIndex(entry => entry.id === id && entry.url === url);
    if (index === -1 || this.pages[index].title === title) return;
    const pages = this.pages.slice();
    pages[index] = { ...pages[index], title };
    this.#write(this.bookmarks, this.history, this.visited, pages, this.dismissedSuggestions, true);
  }

  importBookmarks(entries) {
    const favorites = [...this.bookmarks];
    // Consume one matching existing bookmark per record so repeating an import is idempotent.
    const key = ({ url, title, folder }) => JSON.stringify([url, title, folder || '']);
    const remaining = new Map();
    for (const favorite of favorites) {
      const id = key(favorite);
      remaining.set(id, (remaining.get(id) || 0) + 1);
    }
    for (const item of entries) {
      const url = typeof item.url === 'string' && item.url.length <= ADDRESS_LIMIT && webURL(item.url);
      if (!url || url.href.length > ADDRESS_LIMIT || favorites.length >= 2000) continue;
      const folder = typeof item.folder === 'string' ? item.folder.trim().slice(0, 120) : '';
      const title = typeof item.title === 'string' ? item.title.trim().slice(0, 160) : '';
      const record = { url: url.href, title: title || url.hostname.slice(0, 160), ...(folder && { folder }) };
      const id = key(record);
      if (remaining.get(id)) remaining.set(id, remaining.get(id) - 1);
      else favorites.push({ id: randomUUID(), ...record });
    }
    if (favorites.length > this.bookmarks.length) this.#write(favorites, this.history);
  }

  #hasYouTubeSearch() {
    return this.history.some(({ query }) => /^youtube$/i.test(query.trim()));
  }

  #hasMapsPage() {
    return this.#mapsPageCached ??= this.pages.some(({ url }) => mapsPage.test(url));
  }

  resolveSite(origin) {
    if (this.visited.some((item) => item.origin === origin) ||
        (origin === GOOGLE_MAPS && this.#hasMapsPage()) ||
        (origin === YOUTUBE && this.#hasYouTubeSearch())) return new URL('/', origin).href;
    return null;
  }

  saveBookmark(input, icon) {
    return this.#saveLink(input, icon, false);
  }

  saveFavorite(input) {
    return this.#saveLink(input, undefined, true);
  }

  #saveLink(input, icon, home) {
    if (typeof input?.url !== 'string' || input.url.length > ADDRESS_LIMIT) {
      return 'Enter a website address.';
    }
    const resolved = resolveAddress(input.url);
    if (!resolved || resolved.query) return 'Enter an HTTP or HTTPS website address.';
    const { url } = resolved;
    if (url.length > ADDRESS_LIMIT) return 'This website address is too long.';
    const id = input.id ?? randomUUID();
    const items = home ? this.favorites : this.bookmarks;
    let slot = items.findIndex(item => item.id === id);
    if (input.id != null && slot < 0) return home ? 'This favorite has already been removed.' : 'This bookmark has already been removed.';
    const domain = home && rootDomain(new URL(url));
    const root = domain && this.#homeIndex().roots.get(domain);
    if (slot < 0 && root?.automatic) slot = items.indexOf(root);
    if (items[slot]?.url !== url && items.some(item => item.url === url)) {
      return home ? 'This site is already in favorites.' : 'This page is already bookmarked.';
    }

    const name = typeof input.title === 'string' ? input.title.trim().slice(0, 160) : '';
    const entry = { id, url, title: name || new URL(url).hostname.slice(0, 160) };
    const updated = [...items];
    const previous = updated[slot];
    const folder = typeof input.folder === 'string' ? input.folder.trim().slice(0, 120) : previous?.folder;
    if (!home && folder) entry.folder = folder;
    if (home) {
      const { origin } = new URL(url);
      icon = this.bookmarkIcon(origin) || this.visited.find(site => site.origin === origin)?.icon;
    }
    if (isFavicon(icon)) entry.icon = icon;
    else if (previous?.icon && new URL(previous.url).origin === new URL(url).origin) entry.icon = previous.icon;
    if (slot < 0) updated.push(entry);
    else updated[slot] = entry;
    if (home) {
      if (domain) this.#counts.delete(domain);
      this.#saveHome(root?.automatic && previous !== root ? updated.filter(item => item !== root) : updated);
    }
    else this.#write(updated, this.history);
    return '';
  }

  #saveHome(home) {
    this.#write(this.bookmarks, this.history, this.visited, this.pages, this.dismissedSuggestions, false, home);
  }

  removeFavorite(id) {
    const remaining = this.favorites.filter(item => item.id !== id);
    if (remaining.length !== this.favorites.length) this.#saveHome(remaining);
  }

  savedLink(id) {
    return this.bookmarks.find(item => item.id === id) || this.favorites.find(item => item.id === id);
  }

  removeBookmark(id) {
    const remaining = this.bookmarks.filter((item) => item.id !== id);
    if (remaining.length !== this.bookmarks.length) this.#write(remaining, this.history);
  }

  duplicateBookmark(id) {
    const index = this.bookmarks.findIndex((item) => item.id === id);
    if (index < 0) return 'This bookmark has already been removed.';
    if (this.bookmarks.length >= 2000) return 'Remove a bookmark before creating another.';
    const copy = { ...this.bookmarks[index], id: randomUUID() };
    this.#write(this.bookmarks.toSpliced(index + 1, 0, copy), this.history);
    return '';
  }

  moveBookmark(change) {
    const { id, anchor, before } = change || {};
    if (typeof id !== 'string' || typeof anchor !== 'string' || typeof before !== 'boolean' || id === anchor) return;
    const from = this.bookmarks.findIndex((entry) => entry.id === id);
    const near = this.bookmarks.findIndex((entry) => entry.id === anchor);
    if (from < 0 || near < 0) return 'The bookmarks changed before the move could be saved.';
    const to = near - Number(from < near) + Number(!before);
    if (to === from) return;
    const favorites = [...this.bookmarks];
    const [bookmark] = favorites.splice(from, 1);
    favorites.splice(to, 0, bookmark);
    this.#write(favorites, this.history);
  }

  rememberIcon(origin, icon) {
    if (!isFavicon(icon)) return;
    const index = this.#bookmarkIndex();
    const home = this.#homeIndex();
    const root = home.roots.get(domainOf(new URL(origin)));
    const tiles = home.origins.has(origin) || root?.automatic ? this.favorites.map((entry, i) =>
      (home.entries[i].origin === origin || (entry === root && entry.automatic && !entry.icon)) && entry.icon !== icon ?
        { ...entry, icon } : entry) : this.favorites;
    const changedTiles = tiles !== this.favorites && tiles.some((entry, i) => entry !== this.favorites[i]);
    const updated = index.origins.has(origin) ? this.bookmarks.map((entry, i) =>
      index.entries[i].origin === origin && entry.icon !== icon ? { ...entry, icon } : entry) : this.bookmarks;
    const visited = this.visited.map((entry) => entry.origin === origin && entry.icon !== icon
      ? { ...entry, icon } : entry);
    const changed = updated !== this.bookmarks && updated.some((entry, i) => entry !== this.bookmarks[i]);
    if (changed || changedTiles || visited.some((entry, index) => entry !== this.visited[index])) {
      this.#write(changed ? updated : this.bookmarks, this.history, visited, this.pages, this.dismissedSuggestions, true,
        changedTiles ? tiles : this.favorites);
    }
  }

  historyIcons() {
    const icons = new Map(this.#bookmarkIndex().icons);
    for (const { origin, icon } of this.visited) if (icon) icons.set(origin, icon);
    return Object.fromEntries(icons);
  }

  hasBookmark(url) {
    return this.#bookmarkIndex().urls.has(url);
  }

  bookmarkIcon(origin) {
    return this.#bookmarkIndex().icons.get(origin);
  }

  #bookmarkIndex() {
    return this.bookmarkIndex ??= this.#index(this.bookmarks);
  }

  #homeIndex() {
    if (!this.homeIndex) {
      this.homeIndex = this.#index(this.favorites);
      this.homeIndex.roots = new Map();
      for (const item of this.favorites) {
        const root = rootDomain(new URL(item.url));
        if (root) this.homeIndex.roots.set(root, item);
      }
    }
    return this.homeIndex;
  }

  #index(items) {
    const origins = new Set();
    const urls = new Set();
    const icons = new Map();
    const entries = items.map(({ id, title, url, icon }) => {
      const { origin, host } = new URL(url);
      urls.add(url);
      origins.add(origin);
      if (icon) icons.set(origin, icon);
      return { id, title, url, origin, host };
    });
    return { origins, urls, icons, entries };
  }

  #searchEntries(index) {
    index.search ??= index.entries.map(({ id, title, url, origin, host }) => {
      const hostname = searchField(host);
      return { id, title, url, origin: searchField(origin), host: hostname,
        site: host.startsWith('www.') ? searchField(host.slice(4)) : hostname,
        titleField: searchField(title), urlField: searchField(url) };
    });
    return index.search;
  }

  recentSuggestions({ includeWebsites = true } = {}) {
    const visible = (kind, id) => !this.dismissedSuggestions.has(suggestionKey({ kind, id }));
    const searches = this.history.filter(({ id }) => visible('search', id)).slice(0, 6).map(({ id, query }) => ({
      id, kind: 'search', label: query, hint: 'Search history',
    }));
    if (!includeWebsites) return searches;
    const favoriteURLs = this.#bookmarkIndex().urls;
    const homeURLs = this.#homeIndex().urls;
    const sites = this.visited.filter(({ origin }) => !favoriteURLs.has(origin + '/') && !homeURLs.has(origin + '/') && visible('site', origin)).slice(0, 6)
      .map(({ origin }) => ({ id: origin, kind: 'site', label: displaySite(origin, ''), hint: 'Recent site' }));
    const favorites = [...this.bookmarks, ...this.favorites.filter(item => !favoriteURLs.has(item.url))]
      .filter(({ id }) => visible('favorite', id)).slice(0, 6).map(({ id, title, url }) => ({
      id, kind: 'favorite', label: title, hint: displaySite(url, ''),
    }));
    return [...searches.slice(0, 3), ...sites.slice(0, 2), ...favorites.slice(0, 1),
      ...searches.slice(3), ...sites.slice(2), ...favorites.slice(1)].slice(0, 6);
  }

  #indexedPages() {
    if (this.#pageIndex) return this.#pageIndex;
    // Visits are newest first. Keep the latest title, and count older visits
    // without adding another row or writing another index to the profile.
    const unique = new Map();
    for (const page of this.pages) {
      const previous = unique.get(page.url);
      if (previous) previous.visits++;
      else {
        // Visits and title changes replace records, so unchanged entries can
        // reuse their normalized fields across navigations.
        if (!this.#pageFields.has(page)) this.#pageFields.set(page, indexPage(page));
        const fields = this.#pageFields.get(page);
        if (fields) unique.set(page.url, { ...fields, visits: 1 });
      }
    }
    return this.#pageIndex = [...unique.values()];
  }

  #pageMatches(query, includeWebsites, bookmarked) {
    if (query.length < 2 || query.length > 512) return [];
    const terms = [...new Set(query.split(/\s+/))];
    const origins = includeWebsites && new Set(this.visited.map(entry => entry.origin));
    const best = [];
    for (const entry of this.#indexedPages()) {
      const { page, origin, title } = entry;
      if (!includeWebsites && !title) continue;
      if (bookmarked?.has(page.url) || bookmarked?.has(entry.base)) continue;
      // A root URL already has a site row when typing its hostname.
      if (origins && page.url === origin + '/' && entry.location.includes(query) && origins.has(origin)) continue;
      const rank = pageRank(entry, query, terms);
      if (!Number.isFinite(rank)) continue;
      if (this.dismissedSuggestions.size && this.dismissedSuggestions.has(entry.key ??= hiddenPage(page.url))) continue;
      if (best.some(item => item.entry.address === entry.address && item.entry.label === entry.label)) continue;
      // Break ties by recent repeat visits, then by the most recent visit.
      const weight = page.used + Math.min(entry.visits - 1, 5) * 86_400_000;
      const position = best.findIndex(item => item.rank > rank || (item.rank === rank && item.weight < weight));
      if (position === -1 && best.length === 6) continue;
      best.splice(position < 0 ? best.length : position, 0, { entry, rank, weight });
      if (best.length > 6) best.pop();
    }
    return best;
  }

  suggest(term, { includeWebsites = true, includePages = includeWebsites } = {}) {
    const query = fold(term.trim());
    if (!query) return [];
    const score = ({ value, parts }) => {
      if (value === query) return 0;
      if (value.startsWith(query)) return 1;
      if (!value.includes(query)) return Infinity;
      return parts.some((word) => word.startsWith(query)) ? 2 : 3;
    };
    const withoutPadding = term === term.trim();
    // Only the first six matches at any rank can reach the dropdown. Preserve source order within each rank.
    const hostMatches = [];
    const ranked = [[], [], [], []];
    const matchedBookmarks = includeWebsites ? new Set() : null;
    const offer = (rank, kind, id, label, hint, text) => {
      // Keep exact host labels visible even when six bookmark titles match the same search.
      const matches = kind !== 'search' && !query.includes('.') && text.startsWith(query + '.')
        ? hostMatches : ranked[rank];
      if (!matches || matches.length === 6 || this.dismissedSuggestions.has(suggestionKey({ kind, id }))) return;
      matches.push({ id, kind, label, hint, inline: withoutPadding ? completion(text, term) : '' });
    };
    if (includeWebsites) {
      const index = this.#bookmarkIndex();
      const home = this.#homeIndex();
      const display = /^https?:/i.test(term) ? 'origin' : /^www\./i.test(term) ? 'host' : 'site';
      for (const source of [index, home]) for (const entry of this.#searchEntries(source)) {
        if (source === home && matchedBookmarks.has(entry.url)) continue;
        const site = entry[display].value;
        const rank = Math.min(score(entry.titleField), score(entry.urlField), score(entry[display]));
        if (Number.isFinite(rank)) matchedBookmarks.add(entry.url);
        offer(rank, 'favorite', entry.id, entry.title, site, site);
      }
      const origins = this.visited.map(({ origin }) => origin);
      if (!origins.includes(GOOGLE_MAPS) && this.#hasMapsPage()) origins.push(GOOGLE_MAPS);
      if (this.#hasYouTubeSearch() && !origins.some((origin) => displaySite(origin, '') === 'youtube.com')) {
        origins.push(YOUTUBE);
      }
      for (const origin of origins) {
        if (index.origins.has(origin) || home.origins.has(origin)) continue;
        const site = displaySite(origin, term);
        offer(score(searchField(site)), 'site', origin, site, 'Website', site);
      }
    }
    for (const { id, query: text } of this.history) {
      offer(score(searchField(text)), 'search', id, text, 'Search history', text);
    }
    const pages = includePages ? this.#pageMatches(query, includeWebsites, matchedBookmarks) : [];
    const matches = hostMatches.concat(...ranked);
    if (!pages.length) return matches.slice(0, 6);
    const rows = pages.map(({ entry }) => ({
      kind: 'page', id: entry.page.id, label: entry.label, hint: entry.address,
      icon: this.visited.find(site => site.origin === entry.origin)?.icon || this.bookmarkIcon(entry.origin), inline: '',
    }));
    // Retain direct host completions and exact matches. Reserve a place for
    // the best history result even when many searches match the same prefix.
    const preferred = matches[0]?.inline ? 1 : 0;
    const first = Math.min(5, Math.max(preferred, hostMatches.length + ranked[0].length));
    matches.splice(first, 0, rows.shift());
    matches.splice(Math.max(first + 1, Math.min(3, matches.length)), 0, ...rows);
    return matches.slice(0, 6);
  }
}

module.exports = { Library };
