const fs = require('node:fs');
const { DEFAULT_SEARCH_ENGINE, customSearchURL, isSearchEngine, webURL } = require('./urls.cjs');
const { writeJSON } = require('./session-state.cjs');

const switches = new Set(['restoreSession', 'httpsOnly', 'blockThirdPartyCookies', 'fingerprintProtection',
  'clearOnExit', 'clearExitHistory', 'clearExitCookies', 'clearExitCache', 'autoFilterUpdates', 'autoUpdates',
  'offerPasswords', 'toolbarBookmarks']);
const appearances = new Set(['system', 'light', 'dark']);
const themes = new Set(['paper', 'linen', 'forest', 'dusk']);

function validateSetting(name, value) {
  if (switches.has(name)) return typeof value === 'boolean' ? value : undefined;
  if (name === 'appearance') return appearances.has(value) ? value : undefined;
  if (name === 'theme') return themes.has(value) ? value : undefined;
  if (name === 'startupPage' || name === 'homePage') return value === '' ? '' :
    typeof value === 'string' && value.length <= 16_384 ? webURL(value)?.href : undefined;
  if (name === 'customSearch') return value === '' ? '' : customSearchURL(value) || undefined;
  if (name === 'searchKeyword') return typeof value === 'string' && /^[a-z\d-]{0,20}$/i.test(value) ? value.toLowerCase() : undefined;
  if (name === 'secureDns') return ['automatic', 'off', 'cloudflare', 'quad9'].includes(value) ? value : undefined;
}

function readSettings(file) {
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    saved = {};
  }
  const result = {
    searchEngine: isSearchEngine(saved?.searchEngine) || (saved?.searchEngine === 'custom' && customSearchURL(saved.customSearch))
      ? saved.searchEngine : DEFAULT_SEARCH_ENGINE,
    siteExceptions: new Set(Array.isArray(saved?.siteExceptions)
      ? saved.siteExceptions.filter((key) => typeof key === 'string')
      : []),
  };
  for (const key of [...switches, 'appearance', 'theme', 'startupPage', 'homePage', 'customSearch', 'searchKeyword', 'secureDns']) {
    const value = validateSetting(key, saved?.[key]);
    if (value !== undefined) result[key] = value;
  }
  if (saved?.zoomLevels) result.zoomLevels = Object.fromEntries(Object.entries(saved.zoomLevels)
    .filter(([origin, scale]) => webURL(origin)?.origin === origin && typeof scale === 'number' && scale >= 0.5 && scale <= 3).slice(-300));
  if (saved?.permissions) result.permissions = Object.fromEntries(Object.entries(saved.permissions)
    .filter(([origin, entry]) => webURL(origin)?.origin === origin && entry && typeof entry === 'object').slice(-300));
  if (saved?.hiddenElements) result.hiddenElements = Object.fromEntries(Object.entries(saved.hiddenElements)
    .filter(([host, rules]) => /^[a-z\d.-]+$/i.test(host) && Array.isArray(rules)).slice(-300)
    .map(([host, rules]) => [host, rules.filter((item) => typeof item === 'string' && /^[.#][a-z_-][\w-]{0,80}$/i.test(item)).slice(-100)]));
  if (Array.isArray(saved?.extensions)) result.extensions = saved.extensions.filter((entry) => typeof entry === 'string').slice(0, 50);
  return result;
}

function saveSettings(file, { siteExceptions, ...value }) {
  writeJSON(file, { ...value, siteExceptions: [...siteExceptions].sort() });
}

module.exports = { readSettings, saveSettings, validateSetting };
