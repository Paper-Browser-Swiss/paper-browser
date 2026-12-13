const fs = require('node:fs');
const { DEFAULT_SEARCH_ENGINE, customSearchURL, isSearchEngine, webURL } = require('./urls.cjs');
const { writeJSON } = require('./session-state.cjs');
const { validPermission } = require('./site-permissions.cjs');

const switches = new Set(['restoreSession', 'httpsOnly', 'blockThirdPartyCookies', 'fingerprintProtection',
  'clearOnExit', 'clearExitHistory', 'clearExitCookies', 'clearExitCache', 'autoFilterUpdates', 'autoUpdates', 'hourlyUpdates',
  'offerPasswords', 'autoSavePasswords', 'toolbarBookmarks', 'showFavorites', 'showClock', 'showBlockedRequests', 'hardwareAcceleration', 'memorySaver',
  'energySaver', 'preloadPages', 'autoFavorites', 'originalVideoTitles']);
const DEFAULT_THEME = 'blue';
const DEFAULT_THEME_MODE = 'light';
const ERROR_PAGE_ZOOM = 'paper://new-tab'; // Error pages previously shared this saved level with New Tab.
const SETTINGS_PAGE_ZOOM = 'paper://settings';
const themes = new Set(['default', 'pink', 'blue', 'red', 'green']);
const previousThemes = new Map([['paper', 'blue'], ['linen', 'red'], ['forest', 'green'], ['dusk', 'pink']]);

function validateSetting(name, value) {
  if (switches.has(name)) return typeof value === 'boolean' ? value : undefined;
  if (name === 'clockFormat') return ['system', '12', '24'].includes(value) ? value : undefined;
  if (name === 'language') return ['en', 'de'].includes(value) ? value : undefined;
  if (name === 'theme') return themes.has(value) ? value : undefined;
  if (name === 'themeMode') return ['light', 'dark'].includes(value) ? value : undefined;
  if (name === 'websiteTheme') return ['system', 'light', 'dark'].includes(value) ? value : undefined;
  if (name === 'startupPage' || name === 'homePage') return value === '' ? '' :
    typeof value === 'string' && value.length <= 16_384 ? webURL(value)?.href : undefined;
  if (name === 'customSearch') return value === '' ? '' : customSearchURL(value) || undefined;
  if (name === 'searchKeyword') return typeof value === 'string' && /^[a-z\d-]{0,20}$/i.test(value) ? value.toLowerCase() : undefined;
  if (name === 'secureDns') return ['automatic', 'off', 'cloudflare', 'quad9'].includes(value) ? value : undefined;
}

function readSettings(file, installOptions) {
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    saved = {};
    if (installOptions && error.code === 'ENOENT' && fs.existsSync(installOptions)) {
      const choices = fs.readFileSync(installOptions, 'utf8').split(/\r?\n/);
      if (choices.includes('no-updates')) saved.autoUpdates = saved.hourlyUpdates = false;
      if (choices.includes('no-titles')) saved.originalVideoTitles = false;
    }
  }
  const result = {
    searchEngine: isSearchEngine(saved?.searchEngine) || saved?.searchEngine === 'custom'
      ? saved.searchEngine : DEFAULT_SEARCH_ENGINE,
    siteExceptions: new Set(Array.isArray(saved?.siteExceptions)
      ? saved.siteExceptions.filter((key) => typeof key === 'string')
      : []),
  };
  for (const key of [...switches, 'language', 'theme', 'themeMode', 'websiteTheme', 'clockFormat', 'startupPage', 'homePage', 'customSearch', 'searchKeyword', 'secureDns']) {
    const value = validateSetting(key, saved?.[key]);
    if (value !== undefined) result[key] = value;
  }
  if (!result.theme) {
    const previous = previousThemes.get(saved?.theme);
    const previousNeutral = validateSetting('themeMode', saved?.theme);
    if (previousNeutral || saved?.appearance === 'dark') {
      result.theme = 'default';
      result.themeMode = previousNeutral || 'dark';
    } else if (previous) result.theme = previous;
    else if (saved?.appearance === 'light') result.theme = 'default';
  }
  if (saved?.zoomLevels) result.zoomLevels = Object.fromEntries(Object.entries(saved.zoomLevels)
    .filter(([origin, scale]) => (origin === ERROR_PAGE_ZOOM || origin === SETTINGS_PAGE_ZOOM || webURL(origin)?.origin === origin) &&
      typeof scale === 'number' && scale >= 0.5 && scale <= 3).slice(-300));
  if (saved?.permissions) result.permissions = Object.fromEntries(Object.entries(saved.permissions)
    .filter(([origin, entry]) => webURL(origin)?.origin === origin && entry && typeof entry === 'object')
    .map(([origin, entry]) => [origin, Object.fromEntries(Object.entries(entry).filter(([id, value]) =>
      typeof value === 'boolean' && validPermission(origin, id, value ? 'allow' : 'block')))])
    .filter(([, entry]) => Object.keys(entry).length).slice(-300));
  if (saved?.hiddenElements) result.hiddenElements = Object.fromEntries(Object.entries(saved.hiddenElements)
    .filter(([host, rules]) => /^[a-z\d.-]+$/i.test(host) && Array.isArray(rules)).slice(-300)
    .map(([host, rules]) => [host, rules.filter((item) => typeof item === 'string' && /^[.#][a-z_-][\w-]{0,80}$/i.test(item)).slice(-100)]));
  if (Array.isArray(saved?.extensions)) result.extensions = saved.extensions.filter((entry) => typeof entry === 'string').slice(0, 50);
  if (saved?.privateExtensions && typeof saved.privateExtensions === 'object') {
    result.privateExtensions = Object.fromEntries(Object.entries(saved.privateExtensions)
      .filter(([id, hash]) => /^[a-p]{32}$/.test(id) && typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)).slice(0, 50));
  }
  if (Array.isArray(saved?.pinnedExtensions)) result.pinnedExtensions = [...new Set(saved.pinnedExtensions
    .filter((id) => typeof id === 'string' && /^[a-p]{32}$/.test(id)))].slice(0, 50);
  return result;
}

function appearanceTheme({ theme = DEFAULT_THEME, themeMode = DEFAULT_THEME_MODE }) {
  if (theme === 'default') return themeMode;
  return themeMode === 'dark' ? theme + '-dark' : theme;
}

function saveSettings(file, { siteExceptions, ...value }) {
  writeJSON(file, { ...value, siteExceptions: [...siteExceptions].sort() });
}

module.exports = { DEFAULT_THEME, DEFAULT_THEME_MODE, ERROR_PAGE_ZOOM, SETTINGS_PAGE_ZOOM,
  readSettings, saveSettings, validateSetting, appearanceTheme };
