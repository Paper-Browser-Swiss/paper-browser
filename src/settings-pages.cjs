const fs = require('node:fs/promises');
const path = require('node:path');
const { siteOrigin } = require('./site-permissions.cjs');

const settingsOrigin = 'paper://settings';
const sections = new Map([
  ['settings', ['/', 'Settings']], ['appearance', ['/appearance', 'Appearance']],
  ['performance', ['/performance', 'Performance']],
  ['privacy', ['/privacy', 'Privacy']], ['sites', ['/sites', 'Site settings']], ['passwords', ['/passwords', 'Passwords']],
  ['autofill', ['/autofill', 'Autofill']], ['bookmarks', ['/bookmarks', 'Bookmarks']],
  ['history', ['/history', 'Search history']], ['downloads', ['/downloads', 'Downloads']],
  ['extensions', ['/extensions', 'Extensions']], ['about', ['/about', 'About Paper']],
]);
const preferenceSections = new Set(['settings', 'appearance', 'performance', 'privacy', 'passwords', 'about']);
const privateSections = new Set(['settings', 'about', 'sites', 'site']);
const assets = new Map([
  ['downloads.css', 'text/css'], ['download-list.js', 'text/javascript'],
  ['language.js', 'text/javascript'],
  ['settings.css', 'text/css'], ['style.css', 'text/css'], ['themes.css', 'text/css'],
  ['settings.js', 'text/javascript'], ['settings-search.js', 'text/javascript'], ['library.js', 'text/javascript'], ['logo.png', 'image/png'],
  ['extension-icon.js', 'text/javascript'], ['focus-modality.js', 'text/javascript'],
  ['folds.webp', 'image/webp'],
  ...['pink', 'red', 'green', 'dark', 'light', 'blue-dark', 'pink-dark', 'red-dark', 'green-dark']
    .map((theme) => [`logo-${theme}.png`, 'image/png']),
  ['fonts/InterVariable.woff2', 'font/woff2'],
  ['fonts/PaperSymbols.woff2', 'font/woff2'],
]);
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function settingsPage(section) {
  if (typeof section === 'string' && section.startsWith('site:')) {
    const origin = section.slice(5);
    if (siteOrigin(origin) !== origin) return undefined;
    return { section: 'site', key: section, origin,
      url: settingsOrigin + '/site/' + encodeURIComponent(origin), title: new URL(origin).host + ' · Site settings' };
  }
  const page = sections.get(section);
  return page && { section, url: settingsOrigin + page[0], title: page[1] };
}

function parseSettingsURL(input) {
  if (typeof input === 'string' && input.length <= 4096) {
    const site = /^paper:\/\/settings\/site\/([^/?#]+)\/?$/i.exec(input);
    if (site) {
      try { return settingsPage('site:' + decodeURIComponent(site[1])); }
      catch { return undefined; }
    }
  }
  if (typeof input !== 'string' || !/^paper:\/\/settings(?:\/(?:[a-z]+\/?)?)?$/i.test(input)) return undefined;
  const pathname = (input.slice(settingsOrigin.length).toLowerCase().replace(/\/$/, '') || '/');
  const match = [...sections].find(([, [name]]) => name === pathname);
  return match && settingsPage(match[0]);
}

function settingsResource(url) {
  if (parseSettingsURL(url)) return ['settings.html', 'text/html'];
  const prefix = settingsOrigin + '/assets/';
  if (!url.startsWith(prefix)) return undefined;
  const asset = url.slice(prefix.length);
  const mime = assets.get(asset);
  return mime && [asset, mime];
}

function registerSettingsPages(settingsSession, wallpaper) {
  settingsSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, ({ url, resourceType }, respond) =>
    respond({ cancel: !settingsResource(url) && !url.startsWith('data:image/png;base64,') &&
      !wallpaper.allows(url, resourceType) }));
  settingsSession.setPermissionCheckHandler(() => false);
  settingsSession.setPermissionRequestHandler((_page, _permission, decide) => decide(false));
  settingsSession.protocol.handle('paper', async ({ url, method }) => {
    if (url === wallpaper.url) return wallpaper.response({ url, method });
    const resource = method === 'GET' && settingsResource(url);
    if (!resource) return new Response(null, { status: 404 });
    const [file, mime] = resource;
    const body = await fs.readFile(path.join(__dirname, 'ui', file)).catch(() => null);
    if (!body) return new Response(null, { status: 404 });
    return new Response(body, { headers: { 'Content-Type': mime, 'Content-Security-Policy': policy,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  });
}

module.exports = { settingsPage, parseSettingsURL, preferenceSections, privateSections, registerSettingsPages };
