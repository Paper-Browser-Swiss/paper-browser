const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const test = require('node:test');
const { FiltersEngine } = require('@ghostery/adblocker');
const { addressTarget, resolveAddress, webURL } = require('../src/urls.cjs');
const { readSettings, saveSettings } = require('../src/settings.cjs');
const { passwordOrigin, validLogin } = require('../src/password-vault.cjs');
const { Library } = require('../src/library.cjs');
const { faviconCandidates } = require('../src/favicons.cjs');
const { shouldBlock, siteKey, loadFilterSources } = require('../src/privacy.cjs');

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

test('library persists favorites and searches and offers local matches', (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-library-test-'));
  test.after(() => {
    for (const name of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, name));
    fs.rmdirSync(directory);
  });
  const file = path.join(directory, 'library.json');
  const library = new Library(file);
  assert.equal(library.saveFavorite({ url: 'example.org/paper', title: 'Paper archive' }), '');
  assert.equal(library.saveFavorite({ url: 'javascript:alert(1)' }), 'Enter an HTTP or HTTPS website address.');
  assert.ok(library.saveFavorite({ url: 'https://example.org/paper' }));
  library.search('paper folds');
  library.search('glass art');
  library.search('Paper Folds');
  const reopened = new Library(file);
  assert.deepEqual(reopened.suggest('pap').map(({ label }) => label), ['Paper archive', 'Paper Folds']);
  assert.equal(reopened.history.length, 2);
  assert.deepEqual(reopened.suggest('unmatched'), []);
  assert.equal(reopened.saveFavorite({ ...reopened.favorites[0], title: 'Archive' }), '');
  reopened.removeSearch(reopened.history[0].id);
  reopened.clearHistory();
  assert.deepEqual(new Library(file).suggest('archive').map(({ kind }) => kind), ['favorite']);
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
  reopened.clearHistory();
  assert.equal(reopened.resolveSite('https://www.youtube.com'), null);
  assert.equal(reopened.suggest('e').length, 0);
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
