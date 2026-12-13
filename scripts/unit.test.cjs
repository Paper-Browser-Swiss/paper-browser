const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const net = require('node:net');
const test = require('node:test');
const { FiltersEngine } = require('@ghostery/adblocker');
const { addressTarget, resolveAddress, searchTarget, webURL } = require('../src/urls.cjs');
const { readSettings, saveSettings } = require('../src/settings.cjs');
const { passwordOrigin, validLogin } = require('../src/password-vault.cjs');
const { Library } = require('../src/library.cjs');
const { TabAudio } = require('../src/tab-audio.cjs');
const { PrivateExtensions, privateSupport, scriptsFor, readContent } = require('../src/private-extensions.cjs');
const { PagePreloader, preloadTarget } = require('../src/page-preload.cjs');
const { Taskbar, taskbarCommand } = require('../src/taskbar.cjs');
const { parseSettingsURL, settingsPage } = require('../src/settings-pages.cjs');
const { permissionValue, sitePermissionRows, validPermission } = require('../src/site-permissions.cjs');
const { storeExtensionId, verifyCRX, newerVersion } = require('../src/web-store.cjs');
const { faviconCandidates } = require('../src/favicons.cjs');
const { shouldBlock, siteKey, loadFilterSources } = require('../src/privacy.cjs');
const { SessionState } = require('../src/session-state.cjs');
const { normalizeProfile } = require('../src/autofill.cjs');
const { compileThreatFilter, phishingDomains, activePhishingDomains } = require('../src/protection.cjs');
const { Updates, verifyManifest } = require('../src/updates.cjs');
const { fetchAsset } = require('../src/network-asset.cjs');
const { readBookmarks, writeBookmarks, readLogins } = require('../src/transfer.cjs');

test('tab audio survives silence and waits ten seconds after the last player pauses', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const audio = new TabAudio();
  const changes = [];
  audio.changed = () => changes.push(audio.visible);
  const main = { isDestroyed: () => false };
  const embedded = { isDestroyed: () => false };
  audio.playback(main, true);
  audio.sound(true);
  audio.sound(false);
  t.mock.timers.tick(60_000);
  audio.playback(embedded, true);
  audio.playback(main, false);
  t.mock.timers.tick(60_000);
  assert.deepEqual(changes, [true]);
  audio.playback(embedded, false);
  t.mock.timers.tick(9_999);
  assert.equal(audio.active, false);
  assert.equal(audio.visible, true);
  audio.playback(main, true);
  t.mock.timers.tick(60_000);
  assert.deepEqual(changes, [true]);
  audio.playback(main, false);
  t.mock.timers.tick(10_000);
  assert.deepEqual(changes, [true, false]);
});

test('tab audio handles detached frames, standalone sound and navigation during the grace period', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const audio = new TabAudio();
  const changes = [];
  audio.changed = () => changes.push(audio.visible);
  const frame = { isDestroyed: () => false };
  audio.playback(frame, true);
  frame.detached = true;
  audio.paused();
  t.mock.timers.tick(10_000);
  assert.deepEqual(changes, [true, false]);
  audio.sound(true);
  audio.sound(false);
  t.mock.timers.tick(5_000);
  assert.equal(audio.visible, true);
  audio.reset();
  assert.equal(audio.visible, false);
  audio.sound(true);
  t.mock.timers.tick(10_000);
  assert.deepEqual(changes, [true, false, true, true]);
});

test('audio from players outside the document stays visible through quiet passages', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const audio = new TabAudio();
  audio.changed = () => {};
  audio.sound(true, true);
  audio.sound(false, true);
  t.mock.timers.tick(30_000);
  assert.equal(audio.visible, true);
  audio.paused();
  t.mock.timers.tick(10_000);
  assert.equal(audio.visible, false);
});

test('the address bar uses HTTPS by default and recognizes explicit HTTP', () => {
  assert.equal(addressTarget('example.org/docs'), 'https://example.org/docs');
  assert.equal(addressTarget('http://127.0.0.1:8080'), 'http://127.0.0.1:8080/');
  assert.equal(addressTarget('[::1]:8080'), 'https://[::1]:8080/');
  assert.equal(addressTarget('Swiss paper & glass'), 'https://www.google.com/search?q=Swiss+paper+%26+glass');
  assert.equal(addressTarget(''), null);
});

test('configured providers receive the same encoded query', () => {
  const query = 'papier & glas';
  for (const [engine, expected] of [
    ['duckduckgo', 'https://duckduckgo.com/'],
    ['brave', 'https://search.brave.com/search'],
    ['bing', 'https://www.bing.com/search'],
  ]) {
    const result = new URL(addressTarget(query, engine));
    assert.equal(result.origin + result.pathname, expected);
    assert.equal(result.searchParams.get('q'), query);
  }
  assert.equal(addressTarget(query, '__proto__'), addressTarget(query));
  assert.equal(addressTarget('example.org', 'bing'), 'https://example.org/');
});

test('search history records query input separately from ordinary navigation', () => {
  assert.deepEqual(resolveAddress('  paper art  '), {
    url: 'https://www.google.com/search?q=paper+art', query: 'paper art',
  });
  assert.deepEqual(resolveAddress('https://www.google.com/search?q=paper+art'), {
    url: 'https://www.google.com/search?q=paper+art', query: null,
  });
  assert.equal(resolveAddress('//example.org/paper').query, null);
});

test('automatic Home shortcuts count separate tabs per domain, survive restart and expire by calendar month', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-automatic-'));
  const file = path.join(directory, 'library.json');
  const start = Date.UTC(2030, 9, 31, 17);
  const later = Date.UTC(2030, 10, 30, 17);
  const expiry = Date.UTC(2031, 1, 28, 17);
  let lib = new Library(file);
  t.after(() => { lib.flush(); fs.unlinkSync(file); fs.rmdirSync(directory); });
  const url = 'https://www.youtube.com/watch?v=example';
  const single = {};
  lib.saveBookmark({ url, title: 'Saved video', folder: 'Watch' });
  lib.saveFavorite({ url, title: 'My video' });
  const bookmarks = structuredClone(lib.bookmarks);
  for (let i = 0; i < 12; i++) {
    lib.recordOpening(single, url + i, { now: start });
    lib.recordOpening({ privateMode: true }, url, { now: start });
    lib.recordOpening({}, url, { now: start, restored: true });
  }
  for (let i = 0; i < 8; i++) lib.recordOpening({}, url, { now: start });
  lib.flush();
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).favoriteVisits, [{ domain: 'youtube.com', count: 9, last: start }]);
  lib = new Library(file);
  assert.equal(lib.favorites.length, 1);
  const lastTab = {};
  lib.recordOpening(lastTab, 'https://m.youtube.com/shorts/123?track=1#test', { now: start });
  assert.equal(lib.favorites[1].url, 'https://youtube.com/');
  assert.equal(lib.favorites[1].title, 'youtube.com');
  assert.equal(lib.favorites[1].automatic, true);
  lib.recordOpening(lastTab, url, { now: later });
  lib.flush();
  lib = new Library(file);
  assert.equal(lib.expireFavorites(expiry - 1), false);
  assert.equal(lib.expireFavorites(expiry), true);
  assert.deepEqual(lib.favorites.map(item => item.url), [url]);
  assert.deepEqual(lib.bookmarks, bookmarks);
  lib.flush();
  assert.deepEqual(new Library(file).bookmarks, bookmarks);
});

test('manual roots and edited tiles survive expiry and clearing history, deleted tiles need ten fresh tabs', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-keep-'));
  const file = path.join(directory, 'library.json');
  const lib = new Library(file);
  t.after(() => { lib.flush(); fs.unlinkSync(file); fs.rmdirSync(directory); });
  const open = (name, count = 10) => {
    for (let i = 0; i < count; i++) lib.recordOpening({}, 'https://' + name + '.github.io/project');
  };
  lib.saveFavorite({ url: 'https://a.github.io/', title: 'Mine' });
  open('a');
  open('b');
  open('c');
  assert.equal(lib.favorites.length, 3);
  assert.equal(lib.saveFavorite({ ...lib.favorites[1], title: 'Keep B' }), '');
  lib.removeFavorite(lib.favorites[2].id);
  open('c', 9);
  assert.equal(lib.favorites.length, 2);
  open('c', 1);
  assert.equal(lib.favorites.length, 3);
  open('d', 9);
  lib.clearHistory();
  open('d', 1);
  assert.equal(lib.favorites.length, 2);
  lib.expireFavorites(Date.now() + 366 * 86400000);
  assert.deepEqual(lib.favorites.map(item => item.title), ['Mine', 'Keep B']);
  assert.deepEqual(lib.bookmarks, []);
});

test('older libraries keep every bookmark and receive exactly one independent copy on Home', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-split-'));
  const file = path.join(directory, 'library.json');
  t.after(() => { fs.unlinkSync(file); fs.rmdirSync(directory); });
  const url = 'https://example.org/path';
  const bookmarks = ['A', 'B'].map(folder => ({ id: folder, folder, title: 'Example', url }));
  fs.writeFileSync(file, JSON.stringify({ version: 1, favorites: bookmarks, history: [] }));
  const lib = new Library(file);
  assert.deepEqual(lib.bookmarks, bookmarks);
  assert.deepEqual(lib.favorites.map(item => item.url), [url, url]);
  assert.equal(new Set([...lib.favorites, ...bookmarks].map(item => item.id)).size, 4);
  assert.equal(lib.saveFavorite({ ...lib.favorites[1], title: 'Tile' }), '');
  assert.deepEqual(new Library(file).bookmarks, bookmarks);
  lib.removeBookmark('A');
  assert.equal(lib.favorites.length, 2);
  for (const item of lib.favorites) lib.removeFavorite(item.id);
  lib.importBookmarks([{ url: 'https://new.example/' }]);
  assert.deepEqual(new Library(file).favorites, []);
  assert.equal(lib.bookmarks.length, 2);
  assert.equal(lib.saveFavorite({ url, title: 'Tile' }), '');
  assert.equal(lib.suggest('example.org').length, 1);
  assert.equal(lib.suggest('tile')[0].id, lib.favorites[0].id);
  assert.equal(lib.savedLink(lib.favorites[0].id).url, url);
});

test('library persists bookmarks and searches and offers local matches', (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-library-test-'));
  test.after(() => {
    for (const name of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, name));
    fs.rmdirSync(directory);
  });
  const file = path.join(directory, 'library.json');
  const library = new Library(file);
  assert.equal(library.saveBookmark({ url: 'example.org/paper', title: 'Paper archive' }), '');
  assert.equal(library.saveBookmark({ url: 'javascript:alert(1)' }), 'Enter an HTTP or HTTPS website address.');
  assert.ok(library.saveBookmark({ url: 'https://example.org/paper' }));
  library.search('paper folds');
  library.search('glass art');
  library.search('Paper Folds');
  const reopened = new Library(file);
  assert.deepEqual(reopened.suggest('pap').map(({ label }) => label), ['Paper archive', 'Paper Folds']);
  assert.equal(reopened.history.length, 2);
  assert.deepEqual(reopened.suggest('unmatched'), []);
  assert.equal(reopened.saveBookmark({ ...reopened.bookmarks[0], title: 'Archive' }), '');
  reopened.removeSearch(reopened.history[0].id);
  reopened.clearHistory();
  assert.deepEqual(new Library(file).suggest('archive').map(({ kind }) => kind), ['favorite']);
});

test('batched page visits flush on exit and cannot undo newer edits or a history clear', (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-flush-'));
  const file = path.join(directory, 'library.json');
  const library = new Library(file);
  test.after(() => {
    library.flush();
    fs.unlinkSync(file);
    fs.rmdirSync(directory);
  });
  library.visit('https://one.example/');
  library.visit('https://two.example/');
  assert.equal(fs.existsSync(file), false);
  library.flush();
  assert.equal(new Library(file).pages.length, 2);
  library.visit('https://three.example/');
  library.saveBookmark({ url: 'https://three.example/', title: 'Three' });
  assert.equal(new Library(file).pages.length, 3);
  library.visit('https://four.example/');
  library.clearHistory();
  library.flush();
  const reopened = new Library(file);
  assert.deepEqual(reopened.pages, []);
  assert.equal(reopened.hasBookmark('https://three.example/'), true);
});

test('suggestions rank later exact matches first and invalidate the index after bookmark edits', (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-ranking-'));
  const file = path.join(directory, 'library.json');
  test.after(() => {
    fs.unlinkSync(file);
    fs.rmdirSync(directory);
  });
  const library = new Library(file);
  library.importBookmarks(Array.from({ length: 15 }, (_, i) => ({
    url: 'https://www.site' + i + '.example/', title: 'Article ' + i,
  })));
  library.search('article');
  const matches = library.suggest('article');
  assert.deepEqual(matches.map(item => item.label), ['article', 'Article 0', 'Article 1', 'Article 2', 'Article 3', 'Article 4']);
  library.dismissSuggestion(matches[1]);
  assert.equal(library.suggest('article').at(-1).label, 'Article 5');
  library.saveBookmark({ ...library.bookmarks[1], url: 'https://new.example/', title: 'New' });
  assert.equal(library.hasBookmark('https://www.site1.example/'), false);
  assert.equal(library.suggest('new')[0].inline, 'new.example');
});

test('local site completions keep only the origin and support a previous YouTube search', (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-visited-test-'));
  test.after(() => {
    fs.unlinkSync(path.join(directory, 'library.json'));
    fs.rmdirSync(directory);
  });
  const file = path.join(directory, 'library.json');
  fs.writeFileSync(file, JSON.stringify({ version: 1, favorites: [], history: [] }));
  const library = new Library(file);
  library.visit('https://www.example.org/private?ignored=value#fragment');
  library.visit('https://www.example.org/second-path');
  library.search('YouTube');
  const reopened = new Library(file);
  assert.deepEqual(reopened.visited.map(({ origin }) => origin), ['https://www.example.org']);
  assert.equal(reopened.suggest('E')[0].inline, 'Example.org');
  assert.equal(reopened.resolveSite('https://www.example.org'), 'https://www.example.org/');
  assert.equal(reopened.suggest('y').find(({ kind }) => kind === 'site').inline, 'youtube.com');
  assert.equal(reopened.resolveSite('https://www.youtube.com'), 'https://www.youtube.com/');
  assert.deepEqual(reopened.recentSuggestions().map(({ kind, label, inline }) => [kind, label, inline]), [
    ['search', 'YouTube', undefined], ['site', 'example.org', undefined],
  ]);
  assert.equal(reopened.saveBookmark({ url: 'https://www.example.org/', title: 'Example' }), '');
  assert.deepEqual(reopened.recentSuggestions().map(({ kind }) => kind), ['search', 'favorite']);
  reopened.clearHistory();
  assert.equal(reopened.resolveSite('https://www.youtube.com'), null);
  assert.deepEqual(reopened.recentSuggestions().map(({ kind }) => kind), ['favorite']);
  assert.deepEqual(new Library(null).recentSuggestions(), []);
});

test('visited host labels outrank repeated searches in the address bar only', (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-host-completion-'));
  const file = path.join(directory, 'library.json');
  const library = new Library(file);
  test.after(() => {
    library.flush();
    fs.unlinkSync(file);
    fs.rmdirSync(directory);
  });
  library.search('maps');
  library.visit('https://www.google.com/search?q=maps', 'Google Maps');
  assert.deepEqual(library.suggest('maps').map(item => item.kind), ['search']);
  library.visit('https://maps.google.com/?q=private#here');
  library.visit('https://mapsplus.example/');
  assert.deepEqual(library.suggest('maps').map(item => item.label), ['maps.google.com', 'maps', 'mapsplus.example']);
  assert.equal(library.suggest('Maps')[0].inline, 'Maps.google.com');
  assert.equal(library.suggest('maps.')[0].inline, 'maps.google.com');
  assert.deepEqual(library.suggest('maps', { includeWebsites: false }).map(item => item.label), ['maps']);
  library.search('docs');
  library.visit('https://docs.example.org/a-document');
  assert.equal(library.suggest('docs')[0].inline, 'docs.example.org');
  library.importBookmarks(Array.from({ length: 6 }, (_, i) => ({
    title: 'Docs', url: 'https://example.org/file-' + i,
  })));
  assert.equal(library.suggest('docs')[0].inline, 'docs.example.org');
  library.clearHistory();
  assert.deepEqual(library.suggest('maps'), []);
});

test('page suggestions search titles and paths locally, keep the latest visit and persist dismissal', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-suggest-'));
  const file = path.join(directory, 'library.json');
  const library = new Library(file);
  t.after(() => {
    library.flush();
    fs.unlinkSync(file);
    fs.rmdirSync(directory);
  });
  const url = 'https://github.com/Paper-Browser-Swiss/paper-browser/';
  const title = 'GitHub · Paper Browser';
  library.visit(url, 'Obsolete title');
  library.visit('https://github.com/other', 'Other project');
  const id = library.visit(url, title);
  const start = { includeWebsites: false, includePages: true };
  assert.deepEqual(library.suggest('paper').map(item => item.label), [title]);
  assert.equal(library.suggest('SWISS github')[0].id, id);
  assert.deepEqual(library.suggest('obsolete'), []);
  assert.deepEqual(library.suggest('paper disappeared'), []);
  assert.equal(library.suggest('paper', start)[0].inline, '');
  assert.deepEqual(library.recentSuggestions(start), []);
  library.updateTitle(id, url, 'Code hosting');
  assert.equal(library.suggest('paper')[0].label, 'Code hosting');
  assert.equal(library.suggest('hosting swiss')[0].id, id);
  library.flush();
  const reopened = new Library(file);
  const page = reopened.suggest('paper')[0];
  assert.equal(page.hint, 'github.com/Paper-Browser-Swiss/paper-browser/');
  reopened.dismissSuggestion(page);
  const hidden = new Library(file);
  assert.deepEqual(hidden.suggest('paper'), []);
  assert.equal(hidden.pages.length, 3);
  hidden.visit('https://example.org/');
  hidden.visit(url, title);
  assert.deepEqual(hidden.suggest('paper', start), []);
  hidden.clearHistory();
  assert.deepEqual(hidden.suggest('paper'), []);
  hidden.visit(url, title);
  assert.equal(hidden.suggest('paper')[0].label, title);
  hidden.flush();
});

test('address history keeps strong matches amid searches, bookmarks and frequently visited pages', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-matches-'));
  const file = path.join(directory, 'library.json');
  const lib = new Library(file);
  t.after(() => { lib.flush(); fs.unlinkSync(file); fs.rmdirSync(directory); });
  const url = 'https://github.com/Paper-Browser-Swiss/paper-browser/';
  for (let i = 0; i < 8; i++) lib.search('paper query ' + i);
  lib.visit(url, 'Paper Browser');
  lib.visit('https://example.org/', 'Unrelated');
  lib.visit(url, 'Paper Browser');
  lib.visit('https://design.example/1', 'Paper planes');
  const results = lib.suggest('paper');
  assert.equal(results.length, 6);
  assert.deepEqual(results.filter(item => item.kind === 'page').map(item => item.label), ['Paper Browser', 'Paper planes']);
  assert.equal(lib.suggest('git')[0].inline, 'github.com');
  lib.saveBookmark({ url, title: 'Paper Browser' });
  assert.equal(lib.suggest('paper').filter(item => item.label === 'Paper Browser').length, 1);
  lib.saveBookmark({ ...lib.bookmarks[0], title: 'Code' });
  lib.visit(url, 'Folding tutorial');
  assert.equal(lib.suggest('folding')[0].label, 'Folding tutorial');
  lib.visit('https://docs.example.org/caf%C3%A9?session=sensitive#hidden', 'Renamed page');
  assert.equal(lib.suggest('café')[0].label, 'Renamed page');
  assert.deepEqual(lib.suggest('sensitive'), []);
  assert.deepEqual(lib.suggest('hidden'), []);
  assert.doesNotMatch(JSON.stringify(lib.suggest('renamed')), /session|sensitive|hidden/);
});

test('Google Maps paths from existing history offer one removable site without location details', (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-maps-'));
  const file = path.join(directory, 'library.json');
  const library = new Library(file);
  test.after(() => {
    library.flush();
    fs.unlinkSync(file);
    fs.rmdirSync(directory);
  });
  library.search('maps');
  for (const url of ['https://www.google.com/mapsomething', 'https://www.google.com.example.org/maps',
    'https://example.org/maps', 'https://www.google.com/search?q=maps.google.com']) {
    library.visit(url, 'Google Maps');
  }
  const origin = 'https://maps.google.com';
  assert.equal(library.resolveSite(origin), null);
  library.visit('https://www.google.com/maps/place/Test/@47,8,10z?query=private#location');
  library.flush();
  const reopened = new Library(file);
  const [site, search] = reopened.suggest('maps');
  assert.deepEqual(site, { kind: 'site', id: origin, label: 'maps.google.com', hint: 'Website', inline: 'maps.google.com' });
  assert.equal(search.kind, 'search');
  assert.equal(reopened.resolveSite(site.id), origin + '/');
  assert.equal(reopened.suggest('ma')[0].inline, 'maps.google.com');
  assert.deepEqual(reopened.suggest('ma', { includeWebsites: false }).map(item => item.label), ['maps']);
  reopened.visit('https://www.google.ch/maps');
  reopened.visit(origin + '/maps');
  assert.equal(reopened.suggest('maps').filter(item => item.kind === 'site').length, 1);
  reopened.dismissSuggestion(site);
  const remaining = new Library(file).suggest('maps');
  assert.deepEqual(remaining.filter(item => item.kind !== 'page').map(item => item.kind), ['search']);
  assert.ok(remaining.some(item => item.hint === 'example.org/maps'), 'unrelated history stays available');
  assert.ok(!remaining.some(item => /^(?:maps\.google\.com|(?:www\.)?google\.(?:ch|com)\/maps(?:\/|$))/.test(item.hint)));
  reopened.clearHistory();
  assert.equal(reopened.resolveSite(origin), null);
  assert.deepEqual(reopened.suggest('maps'), []);
  reopened.visit('https://www.google.ch/maps');
  assert.equal(reopened.suggest('maps')[0].inline, 'maps.google.com');
  reopened.clearHistory();
});

test('Paper settings routes are canonical and explicitly allowlisted', () => {
  assert.deepEqual(parseSettingsURL('paper://settings'), settingsPage('settings'));
  assert.deepEqual(parseSettingsURL('paper://settings/bookmarks/'), settingsPage('bookmarks'));
  const site = settingsPage('site:https://example.org:8443');
  assert.equal(site.origin, 'https://example.org:8443');
  assert.deepEqual(parseSettingsURL(site.url), site);
  for (const value of ['https://settings/', 'paper://other/', 'paper://settings/assets/library.js',
    'paper://settings//', 'paper://settings/appearance/../privacy', 'paper://settings/%62ookmarks',
    'paper://settings:42/', 'paper://settings/bookmarks?q=local', 'paper://settings/bookmarks#test',
    'paper://settings/site/%zz', 'paper://settings/site/' + encodeURIComponent('https://example.org/path'),
    'paper://settings/site/' + encodeURIComponent('https://example.org@other.org')]) {
    assert.equal(parseSettingsURL(value), undefined);
  }
});

test('site permission grants use the exact origin and keep screen sharing interactive', () => {
  const origin = 'https://example.org:8443';
  const settings = { blockThirdPartyCookies: true, permissions: { [origin]: { camera: true, notifications: false } } };
  assert.equal(permissionValue(settings, origin, 'camera'), 'allow');
  assert.equal(permissionValue(settings, 'https://example.org', 'camera'), 'default');
  assert.equal(validPermission(origin, 'screen', 'allow'), false);
  assert.equal(validPermission('http://example.org:8443', 'microphone', 'allow'), false);
  assert.equal(validPermission('http://example.org:8443', 'popups', 'allow'), true);
  assert.equal(sitePermissionRows(settings, origin).find(({ id }) => id === 'cookies').fallback, 'block');
  assert.equal(sitePermissionRows(settings, origin).find(({ id }) => id === 'notifications').value, 'block');
});

test('private extension content respects host, path, exclusions, frame scope and protected pages', () => {
  const script = { matches: ['*://*.example.com/news/*/read*'], exclude_matches: ['*://*.example.com/news/private/*'],
    js: ['content.js'] };
  const count = (url, top = true) => scriptsFor([{ world: 2000, scripts: [script] }], url, top).length;
  assert.equal(count('https://example.com/news/latest/read?tag=foo#title'), 1);
  assert.equal(count('http://a.b.example.com:8080/news/latest/read'), 1);
  assert.equal(count('https://notexample.com/news/latest/read'), 0);
  assert.equal(count('https://example.com.evil.test/news/latest/read'), 0);
  assert.equal(count('https://example.com/news/private/read'), 0);
  assert.equal(count('https://example.com/news/latest/read', false), 0);
  script.matches = ['<all_urls>'];
  script.all_frames = true;
  assert.equal(count('https://sample.test', false), 1);
  for (const page of ['file:///local.txt', 'paper://settings/', 'chrome-extension://abc/', 'about:blank',
    'https://chromewebstore.google.com/detail/test', 'https://chrome.google.com./webstore']) assert.equal(count(page), 0);
  const support = extra => privateSupport({ manifest: { content_scripts: [script], ...extra } });
  assert.equal(support({}), 'content');
  assert.equal(support({ incognito: 'not_allowed' }), 'forbidden');
  assert.equal(support({ content_scripts: [] }), 'unsupported');
  for (const value of [{ world: 'MAIN' }, { exclude_globs: ['*'] }, { matches: ['file:///*'] }, { matches: 'broken' }]) {
    assert.equal(support({ content_scripts: [{ ...script, ...value }] }), 'unsupported');
  }
});

test('private access binds to approved extension files and refuses paths outside the package', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-private-extension-'));
  const file = path.join(directory, 'content.js');
  t.after(() => { fs.unlinkSync(file); fs.rmdirSync(directory); });
  const script = { matches: ['https://example.org/*'], js: ['content.js'] };
  const extension = { manifest: { content_scripts: [script] }, path: directory, version: '1', id: 'a'.repeat(32) };
  fs.writeFileSync(file, 'window.test=1');
  const { digest } = await readContent(extension);
  const host = new PrivateExtensions(() => []);
  await host.restore(extension, digest);
  assert.ok(host.has(extension.id));
  host.set(extension.id, null);
  fs.writeFileSync(file, 'window.test=2');
  await host.restore(extension, digest);
  assert.ok(!host.has(extension.id));
  fs.writeFileSync(file, 'window.test=1');
  script.matches = ['<all_urls>'];
  await host.restore(extension, digest);
  assert.ok(!host.has(extension.id));
  script.js = ['../outside.js'];
  await assert.rejects(readContent(extension), /Invalid extension path/);
});

test('extension updates use numeric version components and never downgrade', () => {
  assert.ok(newerVersion('1.10', '1.9.9'));
  assert.ok(newerVersion('1.1.0.2', '1.1'));
  assert.equal(newerVersion('1.1', '1.1.0'), false);
  assert.equal(newerVersion('1.12', '2'), false);
  for (const invalid of ['2.0-beta', '2..1', '2.65536', '2.0.0.0.1']) {
    assert.throws(() => newerVersion(invalid, '1'), /Invalid extension/);
  }
});

test('extension install requires a real store listing and a signed package', () => {
  const id = 'ddkjiahejlhfcafbddmgiahcphecmpfh';
  assert.equal(storeExtensionId(`https://chromewebstore.google.com/detail/example/${id}?hl=en`), id);
  assert.equal(storeExtensionId(`https://chromewebstore.google.com/detail/${id}`), id);
  assert.equal(storeExtensionId(`https://example.org/detail/${id}`), '');
  assert.equal(storeExtensionId(`http://chromewebstore.google.com/detail/${id}`), '');
  assert.equal(storeExtensionId(`https://chromewebstore.google.com:4430/detail/${id}`), '');
  assert.throws(() => verifyCRX(Buffer.from('Cr24\x03\0\0\0\x04\0\0\0\x0a\x15\0\0\0'), id), /Truncated extension header/);
});

test('Windows taskbar restores recent windows once and expires closed tabs after 15 minutes', (test) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-jump-test-'));
  const file = path.join(dir, 'recent.bin');
  let menu, removedItems = [];
  const shell = {
    getJumpListSettings: () => ({ removedItems }),
    setJumpList: entries => { menu = entries; return 'ok'; },
  };
  const storage = { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(value),
    decryptString: bytes => bytes.toString() };
  const bar = new Taskbar(shell, storage, file);
  test.after(() => { bar.clear(); fs.rmdirSync(dir); });
  assert.deepEqual(menu[0].items.map(item => item.title), ['New Window', 'New Private Window']);
  assert.equal(taskbarCommand(['--paper-reopen=https://example.org/']), undefined);
  const state = { tabs: ['https://example.org/private-path', 'https://example.com/'], activeIndex: 1 };
  bar.remember(state);
  bar.refresh();
  const command = menu[0].items[0].args;
  assert.ok(!JSON.stringify(menu).includes('private-path'));
  assert.equal(taskbarCommand([command]), command);
  const restored = new Taskbar(shell, storage, file);
  assert.deepEqual(restored.take(command), state);
  assert.equal(restored.take(command), undefined);
  bar.entries[0].time -= 15 * 60_000;
  assert.equal(bar.take(command), undefined);
  bar.remember(state);
  bar.refresh();
  removedItems = [menu[0].items[0]];
  bar.refresh();
  assert.equal(menu.length, 1);
  assert.equal(fs.existsSync(file), false);
});

test('page preloading is opt-in, bounded, skips action links and omits credentials', async t => {
  // A cold first Response can exceed the cooldown on heavily loaded CI runners.
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  for (const url of ['http://example.org/', 'https://localhost/', 'https://a.local/', 'https://192.168.0.1/',
    'https://example.org/profile?token=abc', 'https://example.org/log-out', 'https://example.org/delete/1',
    'https://example.org:8443/', 'https://user@example.org/', 'https://example.org/%6Cogout']) {
    assert.equal(preloadTarget(url), undefined, url);
  }
  const calls = [];
  let enabled = false;
  const loader = new PagePreloader({ fetch: async (url, options) => {
    calls.push([url, options]);
    return new Response('Hello', { headers: { 'Content-Type': 'text/html' } });
  } }, () => enabled, url => url.includes('blocked'));
  await loader.warm('https://example.org/');
  enabled = true;
  await loader.warm('https://blocked.org/');
  await loader.warm('https://example.org/docs#readme');
  await loader.warm('https://example.org/second');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'https://example.org/docs');
  assert.equal(calls[0][1].credentials, 'omit');
  assert.equal(calls[0][1].redirect, 'manual');
});

test('fresh install choices apply before networking and never overwrite an existing profile', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-install-test-'));
  const file = path.join(dir, 'settings.json');
  const options = path.join(dir, 'install-options.txt');
  t.after(() => {
    for (const item of [file, options]) fs.rmSync(item, { force: true });
    fs.rmdirSync(dir);
  });
  assert.equal(readSettings(file, options).autoUpdates, undefined);
  fs.writeFileSync(options, 'no-titles\r\n');
  assert.equal(readSettings(file, options).originalVideoTitles, false);
  assert.equal(readSettings(file, options).hourlyUpdates, undefined);
  fs.writeFileSync(options, 'no-updates\nno-titles\n');
  const first = readSettings(file, options);
  assert.equal(first.autoUpdates, false);
  assert.equal(first.hourlyUpdates, false);
  assert.equal(first.originalVideoTitles, false);
  saveSettings(file, { ...first, autoUpdates: true, originalVideoTitles: true });
  const existing = readSettings(file, options);
  assert.equal(existing.autoUpdates, true);
  assert.equal(existing.originalVideoTitles, true);
  assert.equal(existing.hourlyUpdates, false);
});

test('legacy site exceptions survive adding or updating the search preference', (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-settings-test-'));
  test.after(() => {
    for (const name of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, name));
    fs.rmdirSync(directory);
  });
  const file = path.join(directory, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ siteExceptions: ['example.org'] }));
  const settings = readSettings(file);
  assert.equal(settings.searchEngine, 'google');
  settings.searchEngine = 'brave';
  saveSettings(file, settings);
  assert.deepEqual(readSettings(file), { searchEngine: 'brave', siteExceptions: new Set(['example.org']) });
});

test('Paper accepts only English and German and preserves literal user input in UI labels', () => {
  const { validateSetting } = require('../src/settings.cjs');
  const { translate } = require('../src/ui/language.js');
  for (const code of ['en', 'de']) assert.equal(validateSetting('language', code), code);
  for (const other of [null, true, {}, 'auto', 'fr', 'DE']) assert.equal(validateSetting('language', other), undefined);
  assert.equal(translate(undefined, 'Settings'), 'Settings');
  assert.equal(translate('de', 'Settings'), 'Einstellungen');
  assert.equal(translate('de', 'Search {engine} or type a URL', { engine: 'Settings' }), 'Mit Settings suchen oder URL eingeben');
  assert.equal(translate('de', 'constructor'), 'constructor');
});

test('custom search preference survives choosing another provider and can be set before its URL', (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-custom-search-test-'));
  const file = path.join(directory, 'settings.json');
  test.after(() => { fs.unlinkSync(file); fs.rmdirSync(directory); });
  saveSettings(file, { searchEngine: 'custom', siteExceptions: new Set() });
  const settings = readSettings(file);
  assert.equal(settings.searchEngine, 'custom');
  assert.equal(searchTarget('paper', settings.searchEngine, settings.customSearch), 'https://www.google.com/search?q=paper');
  const customSearch = 'https://search.example.test/?q={query}';
  saveSettings(file, { ...settings, searchEngine: 'bing', customSearch, searchKeyword: 'p' });
  const saved = readSettings(file);
  assert.equal(saved.customSearch, customSearch);
  assert.equal(saved.searchKeyword, 'p');
  assert.equal(searchTarget('paper', saved.searchEngine, saved.customSearch), 'https://www.bing.com/search?q=paper');
  assert.equal(searchTarget('paper', 'custom', saved.customSearch), 'https://search.example.test/?q=paper');
});

test('former palettes migrate to independent theme colors and modes', (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-themes-test-'));
  const file = path.join(directory, 'settings.json');
  test.after(() => { fs.unlinkSync(file); fs.rmdirSync(directory); });
  for (const [original, theme, mode] of [
    [{ theme: 'forest', appearance: 'system' }, 'green', 'light'],
    [{ theme: 'linen', appearance: 'dark' }, 'default', 'dark'],
    [{ appearance: 'light' }, 'default', 'light'],
    [{ theme: 'dark' }, 'default', 'dark'],
    [{ theme: 'light' }, 'default', 'light'],
    [{ theme: 'pink' }, 'pink', 'light'],
    [{ theme: 'red', themeMode: 'dark' }, 'red', 'dark'],
  ]) {
    fs.writeFileSync(file, JSON.stringify(original));
    const settings = readSettings(file);
    assert.equal(settings.theme, theme);
    assert.equal(settings.themeMode || 'light', mode);
    assert.equal(settings.appearance, undefined);
  }
});

test('top-level URLs are confined to HTTP(S), without embedded credentials', () => {
  for (const value of ['file:///C:/test.txt', 'javascript:alert(1)', 'chrome://settings', 'data:text/html,x',
    'https://example.com@elsewhere.test/', '//user:pass@example.com']) {
    assert.equal(addressTarget(value), null, value);
  }
  assert.equal(webURL('https://example.com').origin, 'https://example.com');
});

test('saved logins use exact HTTPS origins and reject malformed credential data', () => {
  assert.equal(passwordOrigin('https://portal.example.org:9443/sign-in'), 'https://portal.example.org:9443');
  assert.equal(passwordOrigin('http://portal.example.org/sign-in'), null);
  assert.equal(passwordOrigin('https://account@portal.example.org'), null);
  assert.equal(passwordOrigin('data:text/html,test'), null);
  assert.equal(validLogin({ username: '', password: 'synthetic' }), true);
  assert.equal(validLogin({ username: '', password: '' }), false);
  assert.equal(validLogin({ username: '', password: 'x'.repeat(4097) }), false);
});

test('favicon candidates use inline images and same-origin web addresses with a local fallback', () => {
  const inline = 'data:image/svg+xml,%3Csvg%3E%3C%2Fsvg%3E';
  assert.deepEqual(faviconCandidates('https://example.org:444/page', [
    'https://elsewhere.test/icon.svg', '/icon.svg', '/icon.svg', 'https://example.org/icon.png',
    'http://example.org:444/icon.png', inline, 'https://user@example.org:444/private', 'file:///C:/icon.ico',
  ]), [
    'https://example.org:444/icon.svg', inline, 'https://example.org:444/favicon.ico',
  ]);
  assert.deepEqual(faviconCandidates('https://example.org/', []), ['https://example.org/favicon.ico']);
});

test('private registries, ordinary registries and local addresses have distinct site keys', () => {
  assert.equal(siteKey('https://a.shop.co.uk'), 'shop.co.uk');
  assert.equal(siteKey('https://a.github.io'), 'a.github.io');
  assert.equal(siteKey('https://localhost:444'), 'localhost');
  assert.equal(siteKey('http://127.0.0.1:8080'), '127.0.0.1');
  assert.equal(siteKey('file:///C:/test.txt'), '');
});

test('cross-site rules honor exceptions and request type, and spare top-level loads', () => {
  const engine = FiltersEngine.parse([
    '||tracker.test^$script',
    '@@||tracker.test/needed.js$script',
    '||paper.test^',
  ].join('\n'));
  const request = { sourceUrl: 'https://www.paper.test', resourceType: 'script' };
  const check = (url, resourceType = request.resourceType) => shouldBlock(engine, { ...request, url, resourceType });
  assert.equal(check('https://tracker.test/ad.js'), true);
  assert.equal(check('https://tracker.test/needed.js'), false);
  assert.equal(check('https://tracker.test/ad.js', 'image'), false);
  assert.equal(check('https://tracker.test/ad.js', 'mainFrame'), false);
  assert.equal(check('https://a.paper.test/ad.js'), false);
});

test('signing permits only the PE checksum, directory and aligned certificate table to change', () => {
  const { compareSigned, verifyNsis } = require('./check-payload.cjs');
  for (const magic of [0x10b, 0x20b]) {
    const original = Buffer.alloc(301);
    original.writeUInt32LE(64, 60);
    original.writeUInt32LE(0x4550, 64);
    original.writeUInt16LE(magic, 88);
    const signed = Buffer.concat([original, Buffer.alloc(19)]);
    const directory = 88 + (magic === 0x10b ? 96 : 112) + 32;
    signed.writeUInt32LE(12345, 88 + 64);
    signed.writeUInt32LE(304, directory);
    signed.writeUInt32LE(16, directory + 4);
    signed.fill(0x33, 304);
    compareSigned(original, signed);
    for (const pos of [0, 64, 180, directory, directory + 4, 300, 301]) {
      const changed = Buffer.from(signed);
      changed[pos] ^= 1;
      assert.throws(() => compareSigned(original, changed));
    }
    assert.throws(() => compareSigned(original, signed.subarray(0, 319)));
    assert.throws(() => compareSigned(signed, signed), /already has a certificate/);
  }
  assert.throws(() => verifyNsis(Buffer.alloc(512), []), /Missing NSIS header/);
});

test('download controls only act on saved files, keep files when clearing history and handle missing or replaced files', async t => {
  const { Downloads } = require('../src/downloads.cjs');
  const { EventEmitter } = require('node:events');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-downloads-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'history.json');
  const target = path.join(dir, 'report.txt');
  const risky = path.join(dir, 'test.exe');
  for (const name of [risky, target]) fs.writeFileSync(name, 'fixture');
  fs.writeFileSync(file, JSON.stringify([target, risky, dir, path.join(dir, 'missing')].map((path, i) =>
    ({ path, filename: 'old.txt', id: String(i), state: 'completed', item: true }))));
  const calls = [];
  const desktop = { openPath: file => calls.push(file) && '', showItemInFolder: file => calls.push(file),
    trashItem: file => fs.renameSync(file, file + '.trash') };
  const session = new EventEmitter();
  const downloads = new Downloads(new Map([[3, {}]]), () => {}, () => false, file, desktop);
  downloads.attach(session);
  assert.deepEqual(downloads.list(true), []);
  assert.equal(downloads.summary().visible, false);
  const yes = async () => true;
  assert.ok(downloads.list().every(entry => !entry.active && !entry.path));
  await downloads.act('0', 'open');
  await downloads.act('0', 'folder');
  await downloads.act('1', 'open', async () => false);
  assert.deepEqual(calls, [target, target]);
  for (const id of ['2', '3']) assert.match(await downloads.act(id, 'trash', yes), /unavailable/);
  await downloads.act('0', 'trash', async () => false);
  assert.ok(fs.existsSync(target));
  assert.match(await downloads.act('0', 'trash', async () => { fs.appendFileSync(target, 'changed'); return true; }), /changed/);
  await downloads.act('0', 'trash', yes);
  assert.ok(fs.existsSync(target + '.trash'));
  await downloads.act('1', 'remove');
  assert.ok(fs.existsSync(risky));
  assert.equal(new Downloads(null, null, null, file).list().length, 2);
  const item = Object.assign(new EventEmitter(), { getFilename: () => 'test.txt', getURLChain: () => [],
    getTotalBytes: () => 30, getReceivedBytes: () => 5, canResume: () => true, isPaused: () => false });
  session.emit('will-download', {}, item, { id: 3 });
  assert.equal(downloads.summary().percent, 16);
  assert.equal(downloads.list(true).length, 1);
  await downloads.act(downloads.list()[0].id, 'remove');
  await downloads.act(null, 'clear', yes);
  assert.equal(downloads.list().length, 1);
  assert.equal(downloads.list()[0].active, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), []);
  item.emit('done', {}, 'interrupted');
  assert.equal(downloads.summary().active, 0);
  assert.equal(downloads.summary().visible, true);
  assert.equal(downloads.list()[0].canResume, false);
  assert.equal(downloads.list()[0].active, false);
});

test('session progress weighs bytes, handles unknown lengths and keeps private partitions in memory', () => {
  const { EventEmitter } = require('node:events');
  const { Downloads } = require('../src/downloads.cjs');
  const session = new EventEmitter();
  const downloads = new Downloads(new Map([[4, {}]]), () => {}, () => false);
  downloads.attach(session);
  function begin(total, received) {
    const item = Object.assign(new EventEmitter(), { getFilename: () => 'file.txt', getURLChain: () => [],
      getTotalBytes: () => total, getReceivedBytes: () => received, canResume: () => true, isPaused: () => false });
    session.emit('will-download', {}, item, { id: 4 });
    return item;
  }
  const first = begin(100, 50);
  const second = begin(300, 10);
  assert.deepEqual(downloads.summary(), { visible: true, active: 2, review: 0, percent: 15, paused: false });
  const stream = begin(0, 15);
  assert.equal(downloads.summary().percent, null);
  stream.emit('done', {}, 'cancelled');
  second.emit('done', {}, 'interrupted');
  first.isPaused = () => true;
  first.emit('updated', {}, 'progressing');
  assert.deepEqual(downloads.summary(), { visible: true, active: 1, review: 0, percent: 50, paused: true });
  first.emit('done', {}, 'cancelled');
  assert.equal(downloads.list(true).length, 3);
  assert.equal(downloads.file, undefined);
  downloads.clear();
  assert.equal(downloads.summary().visible, false);
});

test('risky downloads need an explicit decision in either list, independent of progress and history', async () => {
  const { EventEmitter } = require('node:events');
  const { Downloads } = require('../src/downloads.cjs');
  const session = new EventEmitter();
  const tab = { showDialog: () => assert.fail('no page dialog') };
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-review-'));
  const downloads = new Downloads(new Map([[4, tab]]), () => {}, () => false, undefined, {}, staging);
  const choose = async name => ({ filePath: path.join(staging, name) });
  downloads.attach(session);
  const calls = [];
  function begin(name) {
    const item = Object.assign(new EventEmitter(), { getFilename: () => name, getURLChain: () => [],
      getTotalBytes: () => 15, getReceivedBytes: () => 1, canResume: () => true, isPaused: () => true,
      pause: () => calls.push('pause'), resume: () => calls.push('resume'),
      setSavePath: file => { item.target = file; },
      cancel: () => { calls.push('cancel'); item.emit('done', {}, 'cancelled'); } });
    session.emit('will-download', {}, item, { id: 4 });
    return item;
  }
  const first = begin('test.EXE');
  const id = downloads.list()[0].id;
  const second = begin('test.dmg');
  const other = downloads.list(true)[0].id;
  begin('normal.txt');
  assert.equal(downloads.list()[0].id, other);
  assert.equal(downloads.summary().review, 2);
  first.emit('updated', {}, 'interrupted');
  assert.equal(downloads.list(true)[1].canResume, false);
  for (const command of ['pause', 'resume', 'remove', 'open', 'trash']) await downloads.act(id, command);
  downloads.clear();
  assert.deepEqual(calls, ['pause', 'pause']);
  assert.ok(downloads.list(true).find(entry => entry.id === id).review);
  await downloads.act(id, 'keep', null, choose);
  await downloads.act(id, 'keep', null, choose);
  await downloads.act(other, 'cancel');
  await downloads.act(other, 'keep');
  assert.deepEqual(calls, ['pause', 'pause', 'resume', 'cancel']);
  assert.equal(downloads.summary().review, 0);
  assert.equal(second.listenerCount('done'), 0);
  assert.ok(downloads.list().every(entry => !entry.review));
  first.emit('done', {}, 'interrupted');
  const tiny = begin('tiny.exe');
  assert.match(tiny.target, /\.pending$/);
  fs.writeFileSync(tiny.target, 'inert');
  tiny.emit('done', {}, 'completed');
  const completed = downloads.list()[0];
  assert.equal(completed.review, true);
  assert.equal(completed.saved, false);
  assert.equal(completed.active, true);
  assert.ok(!JSON.stringify(completed).includes(staging));
  await downloads.act(completed.id, 'keep', null, async () => ({ canceled: true }));
  assert.equal(downloads.list()[0].review, true);
  const destination = path.join(staging, 'tiny.exe');
  fs.writeFileSync(destination, 'original');
  await downloads.act(completed.id, 'keep', null, choose);
  assert.equal(fs.readFileSync(destination, 'utf8'), 'original');
  assert.equal(downloads.list()[0].failed, true);
  fs.unlinkSync(destination);
  await downloads.act(completed.id, 'keep', null, choose);
  assert.equal(fs.readFileSync(destination, 'utf8'), 'inert');
  assert.equal(downloads.list()[0].saved, true);
  assert.equal(fs.existsSync(tiny.target), false);
  const pending = begin('waiting.exe');
  fs.writeFileSync(pending.target, 'inert');
  pending.emit('done', {}, 'completed');
  downloads.dispose();
  assert.equal(fs.existsSync(pending.target), false);
  fs.unlinkSync(destination);
  fs.rmdirSync(staging);
});

test('Windows resources use the numeric form of the release alongside its full beta string', () => {
  const { windowsVersion } = require('./windows-version.cjs');
  assert.equal(windowsVersion('0.4.97-beta.128'), '0.4.97.0');
  assert.equal(windowsVersion('1.0.0'), '1.0.0.0');
  for (const invalid of ['1.2', '65535.0.1', '1.2.3-beta.0', '2.0.0"']) {
    assert.throws(() => windowsVersion(invalid), /Unsupported/);
  }
});

test('release sources include Paper’s license and reviewed production package licenses', () => {
  const pkg = require('../package.json');
  const lock = require('../package-lock.json');
  assert.equal(pkg.license, 'GPL-3.0-only');
  assert.equal(lock.packages[''].license, pkg.license);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'LICENSE'), 'utf8'), /GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/);
  for (const [name, info] of Object.entries(lock.packages)) {
    if (name && !info.dev) assert.ok(['MIT', 'MPL-2.0', 'BSD-2-Clause'].includes(info.license),
      'Review the upstream license and notices for ' + name);
  }
});

test('bundled lists match their snapshot manifest and block known third-party requests', () => {
  const directory = path.join(__dirname, '..', 'vendor', 'filters');
  for (const { file, sha256 } of JSON.parse(fs.readFileSync(path.join(directory, 'sources.json'), 'utf8'))) {
    assert.equal(createHash('sha256').update(fs.readFileSync(path.join(directory, file))).digest('hex'), sha256);
  }
  const engine = FiltersEngine.deserialize(loadFilterSources(directory).serialize());
  const request = { sourceUrl: 'https://www.paper.test', resourceType: 'script' };
  for (const url of ['https://www.google-analytics.com/analytics.js', 'https://ad.doubleclick.net/tag.js']) {
    assert.equal(shouldBlock(engine, { ...request, url }), true, url);
  }
  request.sourceUrl = 'https://www.youtube.com/watch?v=fixture';
  assert.equal(shouldBlock(engine, { ...request, url: 'https://www.youtube.com/pagead/fixture.js' }), true);
  assert.equal(shouldBlock(engine, { ...request, url: 'https://www.youtube.com/youtubei/v1/player', resourceType: 'xhr' }), false);
  assert.equal(shouldBlock(engine, { ...request, url: 'https://rr1.example.googlevideo.com/videoplayback?id=fixture',
    resourceType: 'media' }), false);
});

test('session restore retains safe URLs and empty tabs and rejects local file addresses', (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-session-test-'));
  const file = path.join(directory, 'session.json');
  test.after(() => { fs.unlinkSync(file); fs.rmdirSync(directory); });
  const state = new SessionState(file);
  state.write([{ tabs: ['https://example.org/paper', '', 'file:///private'], activeIndex: 1 }]);
  assert.deepEqual(state.read(), [{ tabs: ['https://example.org/paper', '', ''], activeIndex: 1 }]);
});

test('bookmark transfer preserves folders and escapes HTML while logins accept browser CSV', () => {
  const records = [{ title: 'A & B < news', url: 'https://example.org/', folder: 'Work' }];
  assert.deepEqual(readBookmarks(writeBookmarks(records)), records);
  assert.deepEqual(readLogins('url,username,password\nhttps://example.org/,"name, with comma",fixture\n', 'browser.csv'),
    [{ origin: 'https://example.org/', username: 'name, with comma', password: 'fixture' }]);
});

test('local payment profile normalizes a test card and never stores a security code', () => {
  assert.deepEqual(normalizeProfile({ 'cc-number': '4111 1111 1111 1111', 'cc-exp-month': '10', 'cc-exp-year': '2030', 'cc-csc': '123' }),
    { 'cc-number': '4111111111111111', 'cc-exp-month': '10', 'cc-exp-year': '2030' });
  assert.throws(() => normalizeProfile({ 'cc-number': '1234' }), /card number/);
});

test('autofill stores only a valid full calendar birthday and preserves older profile fields', () => {
  const previous = { name: 'Paper Fixture', 'street-address': '12 Fixture Lane' };
  assert.deepEqual(normalizeProfile(previous), previous);
  assert.deepEqual(normalizeProfile({ ...previous, bday: ' 1992-02-29 ', 'bday-month': '02' }),
    { ...previous, bday: '1992-02-29' });
  for (const bday of ['1991-02-29', '2020-02-30', '1990-1-01', '0000-01-01', '2999-01-01']) {
    assert.throws(() => normalizeProfile({ bday }), /date of birth/);
  }
});

test('navigation defenses load only valid phishing hosts and document threat rules', () => {
  const feed = fs.readFileSync(path.join(__dirname, '..', 'vendor', 'filters', 'phishing-domains.txt'), 'utf8');
  assert.ok(activePhishingDomains(feed).size > 1000);
  assert.throws(() => activePhishingDomains(feed.slice(0, 8000)), /invalid list/);
  assert.throws(() => activePhishingDomains(feed + '\ngithub.com\n'), /invalid list/);
  assert.deepEqual([...phishingDomains('# Example\nPHISH.example.org\nhttps://example.org/\ncom\n')], ['phish.example.org']);
  assert.equal(compileThreatFilter('||threat.example^$document\n||ad.example^$image').getFilters().networkFilters.length, 1);
});

test('other desktop builds skip the Windows update feed and installer', async () => {
  for (const [platform, arch] of [['darwin', 'x64'], ['darwin', 'arm64'], ['linux', 'x64'], ['win32', 'arm64']]) {
    let requests = 0;
    const updater = new Updates('unused', {
      platform, arch, application: { isPackaged: true }, fetch: () => { requests++; },
    });
    assert.equal(await updater.check(), null);
    assert.equal(await updater.applyAtStartup({ enabled: true }), false);
    assert.equal(await updater.install('1.0.0'), false);
    assert.equal(requests, 0);
  }
});

test('update installer metadata is accepted only if signed and newer', () => {
  const { generateKeyPairSync, sign } = require('node:crypto');
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const release = { version: '0.2.0', size: 2_000_000, sha256: '1'.repeat(64) };
  const bytes = Buffer.from(JSON.stringify(release));
  const signature = sign(null, bytes, privateKey);
  assert.deepEqual(verifyManifest(bytes, signature, publicKey, '0.1.8'), release);
  assert.equal(verifyManifest(bytes, signature, publicKey, '0.2.0'), null);
  assert.throws(() => verifyManifest(Buffer.from('{}'), signature, publicKey, '0.1.8'), /signature/);
  const beta = { ...release, version: '0.3.0-beta.10' };
  const betaBytes = Buffer.from(JSON.stringify(beta));
  assert.deepEqual(verifyManifest(betaBytes, sign(null, betaBytes, privateKey), publicKey, '0.3.0-beta.9'), beta);
  assert.equal(verifyManifest(betaBytes, sign(null, betaBytes, privateKey), publicKey, '0.3.0'), null);
});

test('the beta updater chooses the latest published compatible tag and verifies its manifest', async (test) => {
  const { generateKeyPairSync, sign } = require('node:crypto');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-beta-update-'));
  test.after(() => fs.rmSync(directory, { recursive: true }));
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyPath = path.join(directory, 'test-public.pem');
  fs.writeFileSync(publicKeyPath, publicKey.export({ type: 'spki', format: 'pem' }));
  const info = { version: '0.3.0-beta.10', size: 2_000_000, sha256: 'a'.repeat(64) };
  const manifest = Buffer.from(JSON.stringify(info));
  const releases = (tags) => Buffer.from(JSON.stringify(tags.map((tag_name) => ({
    tag_name, draft: tag_name === 'v0.9.0', assets: [{ name: 'paper-update.json' }],
  }))));
  const updates = new Updates(directory, {
    platform: 'win32', arch: 'x64',
    application: { isPackaged: true, getVersion: () => '0.3.0-beta.1' },
    publicKeyPath,
    fetch: async (url) => {
      if (new URL(url).hostname === 'api.github.com') return releases(['v0.3.0-beta.2', 'v0.9.0', 'v0.3.0-beta.10', 'v0.2.11']);
      assert.match(url, /\/releases\/download\/v0\.3\.0-beta\.10\//);
      return url.endsWith('.sig') ? sign(null, manifest, privateKey) : manifest;
    },
  });
  assert.deepEqual(await updates.check(), { version: '0.3.0-beta.10' });
});

test('one hourly check verifies releases silently and never installs while browsing', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { generateKeyPairSync, sign } = require('node:crypto');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-hourly-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyPath = path.join(directory, 'test-public.pem');
  fs.writeFileSync(publicKeyPath, publicKey.export({ type: 'spki', format: 'pem' }));
  const info = { version: '1.0.2', size: 2_000_000, sha256: 'a'.repeat(64) };
  const manifest = Buffer.from(JSON.stringify(info));
  let requests = 0, changed = 0, installs = 0, enabled = true, mode = 'current';
  const updates = new Updates(directory, {
    platform: 'win32', arch: 'x64', publicKeyPath,
    application: { isPackaged: true, getVersion: () => mode === 'current' ? '1.0.2' : '1.0.1' },
    async fetch(url) {
      if (url.endsWith('.json')) requests++;
      if (mode === 'offline') throw new Error('offline');
      if (url.endsWith('.sig')) return mode === 'invalid' ? Buffer.alloc(64) : sign(null, manifest, privateKey);
      return manifest;
    },
  });
  updates.install = () => { installs++; };
  const hour = 3_600_000;
  const advance = async ms => {
    t.mock.timers.tick(ms);
    await updates.checking?.catch(() => {});
    await new Promise(resolve => setImmediate(resolve));
  };
  updates.monitor(() => enabled, () => changed++);
  updates.monitor(() => true, () => changed++);
  await advance(hour - 1);
  assert.equal(requests, 0);
  await advance(1);
  assert.deepEqual([requests, changed, updates.available], [1, 0, null]);
  for (mode of ['offline', 'invalid', 'available']) await advance(hour);
  assert.deepEqual([requests, changed, updates.available.version], [4, 1, '1.0.2']);
  updates.prompting = true;
  await advance(hour);
  updates.prompting = false;
  enabled = false;
  await advance(hour);
  assert.equal(requests, 4);
  enabled = true;
  mode = 'current';
  await advance(hour);
  updates.stopMonitoring();
  await advance(hour);
  assert.deepEqual([requests, changed, updates.available, installs], [5, 2, null, 0]);
});

test('update snapshots expire, roll back and never fall back to plain text', async t => {
  const { UpdateSession, visibleBounds } = require('../src/update-session.cjs');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-update-session-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'session.bin');
  const windows = [{ tabs: ['https://paper.test/', 'file:///sensitive'], activeIndex: 0, states: [{}, {}],
    webPreferences: { nodeIntegration: true } }];
  const encryption = {
    isAsyncEncryptionAvailable: async () => false,
    encryptStringAsync: async input => Buffer.from(input).reverse(),
    decryptStringAsync: async bytes => ({ result: bytes.reverse().toString() }),
  };
  const handoff = new UpdateSession(file, encryption);
  await assert.rejects(handoff.save(windows), /Secure storage/);
  assert.ok(!fs.existsSync(file));
  encryption.isAsyncEncryptionAvailable = async () => true;
  const rollback = await handoff.save(windows);
  const [saved] = await handoff.read();
  assert.deepEqual(saved.tabs, ['https://paper.test/', '']);
  assert.equal(saved.webPreferences, undefined);
  await rollback();
  assert.deepEqual(fs.readdirSync(directory), []);
  fs.writeFileSync(file, await encryption.encryptStringAsync(JSON.stringify({ version: 1, saved: 1, windows })));
  assert.deepEqual(await handoff.read(), []);
  fs.writeFileSync(file, 'broken');
  assert.deepEqual(await handoff.read(), []);
  const primary = { workArea: { x: 0, y: 0, width: 1152, height: 870 } };
  const left = { workArea: { x: -1600, y: -90, width: 1600, height: 1000 } };
  const bounds = { x: -1400, y: -40, width: 1234, height: 740 };
  assert.deepEqual(visibleBounds({ ...bounds, transparent: true }, [primary, left], primary), bounds);
  assert.deepEqual(visibleBounds(bounds, [primary], primary), { x: 0, y: 0, width: 1152, height: 740 });
});

test('startup installs a verified newer release and opens normally when the update fails or is skipped', async (test) => {
  const { generateKeyPairSync, sign } = require('node:crypto');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-startup-update-'));
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyPath = path.join(directory, 'test-public.pem');
  fs.writeFileSync(publicKeyPath, publicKey.export({ type: 'spki', format: 'pem' }));
  test.after(() => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const item = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        for (const name of fs.readdirSync(item)) fs.unlinkSync(path.join(item, name));
        fs.rmdirSync(item);
      } else fs.unlinkSync(item);
    }
    fs.rmdirSync(directory);
  });

  const installer = Buffer.alloc(1_000_000, 123);
  const manifest = Buffer.from(JSON.stringify({ version: '0.2.4', size: installer.length,
    sha256: createHash('sha256').update(installer).digest('hex') }));
  const signature = sign(null, manifest, privateKey);
  const events = [];
  let network = 'available';
  const options = {
    platform: 'win32', arch: 'x64',
    application: { isPackaged: true, getVersion: () => '0.2.3', quit: () => events.push('quit') },
    publicKeyPath,
    async fetch(url, { signal, idleTimeout, onChunk }) {
      if (network === 'offline') throw Error('Host unavailable');
      assert.ok(signal instanceof AbortSignal);
      if (url.endsWith('.json')) return manifest;
      if (url.endsWith('.sig')) return signature;
      assert.match(url, /Paper-Setup-0\.2\.4-x64\.exe$/);
      assert.equal(idleTimeout, 8000);
      await onChunk(installer.subarray(0, 1024));
      if (network === 'stalled') throw Error('Download timed out');
      if (network === 'short') return;
      if (network === 'oversize') return onChunk(installer);
      await onChunk(network === 'corrupt' ? Buffer.alloc(installer.length - 1024) : installer.subarray(1024));
    },
    async launch(file) {
      assert.deepEqual(fs.readFileSync(file), installer);
      events.push('launch');
    },
  };
  const updater = new Updates(directory, options);
  const beforeLaunch = async () => { await new Promise(resolve => setImmediate(resolve)); events.push('handoff'); };
  for (const state of ['offline', 'stalled', 'corrupt', 'short', 'oversize']) {
    network = state;
    assert.equal(await updater.applyAtStartup({ enabled: true, beforeLaunch }), false, state);
    assert.deepEqual(fs.readdirSync(directory), ['test-public.pem']);
    assert.deepEqual(events, []);
  }
  network = 'available';
  assert.equal(await updater.applyAtStartup({ enabled: false, beforeLaunch }), false);
  assert.equal(await updater.applyAtStartup({ enabled: true, restarted: true, beforeLaunch }), false);
  assert.deepEqual(events, []);
  assert.equal(await updater.applyAtStartup({ enabled: true, beforeLaunch }), true);
  assert.deepEqual(events, ['handoff', 'launch', 'quit']);

  events.length = 0;
  let handoffFails = false;
  const visible = new Updates(directory, { ...options,
    async openProgress({ folder, version }) {
      assert.equal(version, '0.2.4');
      events.push('show');
      return {
        download(received, total) { assert.ok(received <= total); if (received === total) events.push('download'); },
        verifying() { events.push('verify'); },
        async install() {
          assert.deepEqual(fs.readFileSync(path.join(folder, 'Paper-Setup-0.2.4-x64.exe')), installer);
          if (handoffFails) throw new Error('The progress window closed');
          events.push('install');
        },
        close() { events.push('close'); },
      };
    },
  });
  assert.equal(await visible.applyAtStartup({ enabled: true, beforeLaunch }), true);
  assert.deepEqual(events, ['show', 'download', 'verify', 'handoff', 'install', 'quit']);
  events.length = 0;
  network = 'corrupt';
  assert.equal(await visible.applyAtStartup({ enabled: true, beforeLaunch }), false);
  assert.deepEqual(events, ['show', 'download', 'verify', 'close']);
  events.length = 0;
  network = 'available';
  handoffFails = true;
  assert.deepEqual(await visible.check(), { version: '0.2.4' });
  await assert.rejects(visible.install('0.2.4', {
    idleTimeout: 8000, signal: AbortSignal.timeout(5000),
    async beforeLaunch() {
      events.push('handoff');
      return async () => { await new Promise(resolve => setImmediate(resolve)); events.push('rollback'); };
    },
  }), /progress window closed/);
  assert.deepEqual(events, ['show', 'download', 'verify', 'handoff', 'rollback', 'close']);
  events.length = 0;
  await assert.rejects(visible.install('0.2.4', {
    idleTimeout: 8000, signal: AbortSignal.timeout(5000),
    async beforeLaunch() { throw new Error('Secure storage is unavailable'); },
  }), /Secure storage/);
  assert.deepEqual(events, ['show', 'download', 'verify', 'close']);
});

test('the update request deadline covers a host that accepts a connection but never completes TLS', async () => {
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    await assert.rejects(fetchAsset(`https://127.0.0.1:${port}/paper-update.json`, {
      allowed: new Set(['127.0.0.1']), limit: 4096, signal: AbortSignal.timeout(100),
    }), { code: 'ABORT_ERR' });
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('session reader retains all windows and tabs past the original limits', () => {
  const { readWindows } = require('../src/session-state.cjs');
  const windows = Array.from({ length: 16 }, () => ({ tabs: Array(105).fill(''), activeIndex: 104 }));
  assert.deepEqual(readWindows(windows), windows);
});

test('single search operators remain queries and unsupported URL schemes remain blocked', () => {
  for (const q of ['site:example.com', 'filetype:pdf', 'intitle:Paper', 'after:2026-01-01']) {
    assert.deepEqual(resolveAddress(q, 'bing'), { query: q, url: searchTarget(q, 'bing') });
  }
  assert.equal(resolveAddress('javascript:alert(0)'), null);
  assert.equal(resolveAddress('file:///example'), null);
});

test('decimal numbers and dates are queries while canonical dotted quads and explicit addresses navigate', () => {
  for (const query of ['2.5', '15.12.2026', '3.14159', '01.02.03', '300.300.300.300']) {
    assert.equal(resolveAddress(query).query, query);
  }
  assert.equal(addressTarget('127.0.0.1:8080/test'), 'https://127.0.0.1:8080/test');
  assert.equal(addressTarget('192.168.1.1'), 'https://192.168.1.1/');
  assert.equal(addressTarget('http://127.1'), 'http://127.0.0.1/');
});
