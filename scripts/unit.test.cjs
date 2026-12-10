const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const test = require('node:test');
const { FiltersEngine } = require('@ghostery/adblocker');
const { addressTarget, webURL } = require('../src/urls.cjs');
const { readSettings, saveSettings } = require('../src/settings.cjs');
const { passwordOrigin, validLogin } = require('../src/password-vault.cjs');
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
});
