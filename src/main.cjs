const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const {
  app, BrowserWindow, Menu, WebContentsView, clipboard, dialog, ipcMain, nativeTheme, safeStorage, session,
} = require('electron');
const { FiltersEngine } = require('@ghostery/adblocker');
const { configureSession, getPageFilters, siteKey, videoSites } = require('./privacy.cjs');
const { resolveAddress, searchTarget, webURL, SEARCH_ENGINES, isSearchEngine } = require('./urls.cjs');
const { readSettings, saveSettings } = require('./settings.cjs');
const { observePageCertificate, readPageCertificate, certificateRows } = require('./certificate.cjs');
const { PasswordVault, passwordOrigin } = require('./password-vault.cjs');
const { Passwords } = require('./passwords.cjs');
const { Library } = require('./library.cjs');
const { Suggestions } = require('./suggestions.cjs');
const { Dialogs } = require('./dialogs.cjs');
const { Favicons } = require('./favicons.cjs');

const TAB_ROW_HEIGHT = 34;
const CHROME_HEIGHT = 76;
const uiPath = path.join(__dirname, 'ui', 'index.html');
const uiURL = pathToFileURL(uiPath).href;
const uiRoot = pathToFileURL(path.dirname(uiPath) + path.sep).href;
const smokeTest = !app.isPackaged && process.argv.includes('--paper-smoke-test');
const tabSettings = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  webviewTag: false,
  spellcheck: false,
  devTools: false,
};

app.setName('Paper');
app.enableSandbox();
app.commandLine.appendSwitch('site-per-process');
if (smokeTest) {
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'paper-smoke-')));
  app.commandLine.appendSwitch('no-proxy-server');
  const mappings = ['MAP *.paper.test 127.0.0.1', 'MAP 360tag.net 127.0.0.1', 'MAP ad.doubleclick.net 127.0.0.1'];
  if (process.env.PAPER_SMOKE_VIDEO_FIXTURE === '1') mappings.push('MAP m.youtube.com 127.0.0.1');
  app.commandLine.appendSwitch('host-resolver-rules', mappings.join(', '));
}

let window;
let browsing;
let filterEngine;
let settings;
let passwords;
let library;
let suggestions;
let dialogs;
let favicons;
let panel = '';
let connectionDialogOpen = false;
let activeId;
let attached;
let nextId = 1;
let blockUpdate;
let clearing = false;
const tabs = new Map();
const guests = new Map();
const settingsPath = path.join(app.getPath('userData'), 'settings.json');
const searchEngines = Object.entries(SEARCH_ENGINES).map(([id, { label }]) => ({ id, label }));

function activeTab() {
  return tabs.get(activeId);
}

function contents(tab) {
  return tab?.view?.webContents;
}

function passwordPage() {
  if (!window || window.isDestroyed() || panel) return null;
  const tab = activeTab();
  if (!tab?.committed || tab.error) return null;
  const origin = passwordOrigin(tab.url);
  const page = contents(tab);
  if (!origin || !page || page.isDestroyed() || page.getURL() !== tab.url) return null;
  const frame = page.mainFrame;
  if (!frame || frame.detached || frame.url !== tab.url) return null;
  return { frame, origin, url: tab.url, navigation: tab.navigation };
}

function publish() {
  if (!window || window.isDestroyed()) return;
  const tab = activeTab();
  if (!tab) return;
  const page = contents(tab);
  window.webContents.send('paper:state', {
    activeId,
    panel,
    libraryRevision: library.revision,
    libraryError: library.readError,
    favorites: library.favorites,
    searchHistory: panel === 'history' ? library.history : [],
    searchEngine: settings.searchEngine,
    searchEngines,
    tabs: [...tabs.values()].map(({ id, title, url, favicon }) => ({ id, title, hasPage: Boolean(url), favicon })),
    active: tab && {
      url: tab.url,
      addressRevision: tab.addressRevision,
      error: tab.error,
      committed: tab.committed,
      loading: tab.loading,
      blocked: tab.blocked,
      protected: !settings.siteExceptions.has(siteKey(tab.url)),
      canGoBack: page?.navigationHistory.canGoBack(),
      canGoForward: page?.navigationHistory.canGoForward(),
    },
  });
}

function layout() {
  dialogs?.layout();
  if (!window || !attached) return;
  const [width, height] = window.getContentSize();
  const y = activeTab()?.fullscreen ? 0 : CHROME_HEIGHT;
  attached.setBounds({ x: 0, y, width, height: Math.max(0, height - y) });
}

function showActivePage() {
  if (!window || window.isDestroyed()) return;
  const tab = activeTab();
  const view = panel || tab?.error ? undefined : tab?.view;
  if (attached === view) return;
  if (attached) window.contentView.removeChildView(attached);
  attached = view;
  if (view) {
    window.contentView.addChildView(view);
    layout();
    dialogs.raise();
  }
}

function focusAddress() {
  window.webContents.focus();
  window.webContents.send('paper:focus-address');
}

function selectTab(id, focus = true) {
  if (!tabs.has(id)) return;
  const previous = activeTab();
  if (previous?.id !== id && previous?.fullscreen) {
    const page = contents(previous);
    if (page && !page.isDestroyed()) {
      page.executeJavaScript('if (document.fullscreenElement) document.exitFullscreen()').catch(() => {});
    }
  }
  activeId = id;
  panel = '';
  suggestions.clear();
  showActivePage();
  publish();
  if (!focus) return;
  const tab = activeTab();
  if (tab.view && !tab.error) contents(tab).focus();
  else focusAddress();
}

function addTab(url, activate = true) {
  const tab = { id: nextId++, title: 'New tab', url: '', error: '', loading: false, blocked: 0,
    committed: false, navigation: 0, addressRevision: 0 };
  tabs.set(tab.id, tab);
  if (activate) selectTab(tab.id, !url);
  if (url) load(tab, url, activate);
  publish();
  return tab;
}

function closeTab(id, replace = true) {
  const tab = tabs.get(id);
  if (!tab) return;
  if (replace && tabs.size === 1) {
    window.close();
    return;
  }
  const order = [...tabs.keys()];
  const index = order.indexOf(id);
  tabs.delete(id);

  if (id === activeId && replace) {
    const next = order[index + 1] || order[index - 1];
    selectTab(next);
  }
  if (tab.view) {
    const page = contents(tab);
    guests.delete(page.id);
    page.close({ waitForBeforeUnload: false });
  }
  publish();
}

function errorMessage(code) {
  if (code.startsWith('ERR_CERT_') || code === 'ERR_SSL_PROTOCOL_ERROR') {
    return 'Paper couldn’t verify a secure connection to this site.';
  }
  if (code === 'ERR_NAME_NOT_RESOLVED') return 'Paper couldn’t find this address.';
  if (code === 'ERR_INTERNET_DISCONNECTED') return 'Check your internet connection and try again.';
  return 'Paper couldn’t load this page. Check the address or try again.';
}

function markFailed(tab, url, message) {
  if (!tabs.has(tab.id) || (tab.url && tab.url !== url)) return;
  tab.error = message;
  tab.loading = false;
  tab.committed = false;
  if (tab.id === activeId) showActivePage();
  publish();
}

function setNavigation(tab, url, reset = true) {
  const target = webURL(url);
  if (!target) return;
  tab.url = target.href;
  tab.error = '';
  tab.committed = !reset;
  if (reset) {
    if (tab.id === activeId) suggestions.clear();
    tab.navigation++;
    tab.blocked = 0;
    tab.title = target.hostname;
    tab.faviconSource = undefined;
    tab.favicon = favicons.get(target.origin) ||
      library.favorites.find((entry) => entry.icon && new URL(entry.url).origin === target.origin)?.icon;
  }
  if (tab.id === activeId) showActivePage();
  publish();
}

async function refreshTabFavicon(tab, declared = []) {
  if (!tab.committed || tab.error || tab.faviconSource === 'page' || (tab.faviconSource && !declared.length)) return;
  tab.faviconSource = declared.length ? 'page' : 'fallback';
  const source = tab.faviconSource;
  const navigation = tab.navigation;
  const url = tab.url;
  const icon = await favicons.load(url, declared);
  if (!icon || !tabs.has(tab.id) || tab.navigation !== navigation || tab.faviconSource !== source || tab.error) return;
  tab.favicon = icon;
  try {
    library.setFavoriteIcon(new URL(url).origin, icon);
  } catch {
    // A local favorites write failure does not affect the page icon.
  }
  publish();
}

function createView(tab) {
  const view = new WebContentsView({
    webPreferences: { ...tabSettings, session: browsing, preload: path.join(__dirname, 'password-forms.cjs') },
  });
  const page = view.webContents;
  guests.set(page.id, tab);
  page.setWindowOpenHandler(({ url, disposition }) => {
    if (webURL(url) && ['foreground-tab', 'background-tab'].includes(disposition)) {
      addTab(url, disposition !== 'background-tab' && tab.id === activeId && !dialogs.isOpen);
    }
    return { action: 'deny' };
  });
  page.on('will-frame-navigate', (event) => {
    if (event.isMainFrame && !webURL(event.url)) event.preventDefault();
  });
  page.on('will-redirect', (event) => {
    if (event.isMainFrame && !webURL(event.url)) event.preventDefault();
  });
  page.on('did-start-navigation', (event) => {
    if (event.isMainFrame && !event.isSameDocument) setNavigation(tab, event.url);
  });
  page.on('did-redirect-navigation', (event) => {
    if (event.isMainFrame) setNavigation(tab, event.url);
  });
  page.on('did-navigate', (_event, url, status) => {
    setNavigation(tab, url, false);
    if (status >= 200 && status < 400) {
      try {
        library.visit(url);
      } catch {
        // Search and navigation continue when the local history is unavailable.
      }
    }
  });
  page.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (isMainFrame) setNavigation(tab, url, false);
  });
  page.on('dom-ready', () => {
    const url = page.getURL();
    if (url !== tab.url || settings.siteExceptions.has(siteKey(url))) return;
    const { styles } = getPageFilters(filterEngine, url);
    if (styles) page.insertCSS(styles, { cssOrigin: 'user' }).catch(() => {});
  });
  page.on('did-start-loading', () => {
    tab.loading = true;
    publish();
  });
  page.on('did-stop-loading', () => {
    tab.loading = false;
    if (!tab.favicon) refreshTabFavicon(tab);
    publish();
  });
  page.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (isMainFrame && code !== -3) markFailed(tab, url, errorMessage(description));
  });
  page.on('render-process-gone', () => markFailed(tab, tab.url, 'This tab stopped responding.'));
  page.on('page-title-updated', (_event, title) => {
    if (title?.trim()) tab.title = title.trim().slice(0, 256);
    publish();
  });
  page.on('page-favicon-updated', (_event, icons) => refreshTabFavicon(tab, icons));
  page.on('enter-html-full-screen', () => {
    suggestions.clear();
    tab.fullscreen = true;
    layout();
  });
  page.on('leave-html-full-screen', () => {
    tab.fullscreen = false;
    layout();
  });
  page.on('context-menu', (_event, params) => pageMenu(tab, params));
  installShortcuts(page);
  observePageCertificate(page, () => tab.url);
  return view;
}

function load(tab, url, focus = true) {
  if (!tab || !webURL(url) || clearing) return;
  if (focus && tab.id === activeId) tab.addressRevision++;
  tab.view ??= createView(tab);
  setNavigation(tab, url);
  const page = contents(tab);
  page.loadURL(url).catch((error) => {
    if (error.code !== 'ERR_ABORTED') markFailed(tab, url, errorMessage(error.code || ''));
  });
  if (focus && tab.id === activeId) page.focus();
}

function pageMenu(tab, { linkURL, selectionText, isEditable }) {
  const link = webURL(linkURL)?.href;
  const items = [];
  if (link) {
    items.push(
      { label: 'Open link in new tab', click: () => addTab(link, false) },
      { label: 'Copy link', click: () => clipboard.writeText(link) },
      { type: 'separator' },
    );
  }
  if (isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' });
  else if (selectionText) items.push({ role: 'copy' });
  else items.push(
    { label: 'Back', enabled: contents(tab).navigationHistory.canGoBack(), click: () => perform('back') },
    { label: 'Forward', enabled: contents(tab).navigationHistory.canGoForward(), click: () => perform('forward') },
    { label: 'Reload', click: () => perform('reload') },
  );
  Menu.buildFromTemplate(items).popup({ window });
}

function toggleSite(tab) {
  const key = siteKey(tab?.url);
  if (!key) return;
  const { siteExceptions } = settings;
  if (siteExceptions.has(key)) siteExceptions.delete(key);
  else siteExceptions.add(key);
  try {
    saveSettings(settingsPath, settings);
  } catch {
    if (siteExceptions.has(key)) siteExceptions.delete(key);
    else siteExceptions.add(key);
    notice('Paper couldn’t save this site’s protection preference.');
    return;
  }
  load(tab, tab.url, false);
}

function blockerMenu(position) {
  const tab = activeTab();
  const site = siteKey(tab?.url);
  const enabled = !settings.siteExceptions.has(site);
  const items = [
    { label: 'Paper protection', enabled: false },
    { label: site ? `${tab.blocked} requests blocked on this page` : 'Ad and tracker blocking is on', enabled: false },
    { type: 'separator' },
    { label: 'Block ads and trackers on this site', type: 'checkbox', checked: enabled, enabled: Boolean(site),
      click: () => toggleSite(tab) },
  ];
  showMenu(items, position);
}

function showMenu(items, position) {
  suggestions.clear();
  const [width] = window.getContentSize();
  const x = Number.isFinite(position) ? Math.max(0, Math.min(width - 1, Math.round(position))) : 0;
  Menu.buildFromTemplate(items).popup({ window, x, y: CHROME_HEIGHT - 2 });
}

async function paperMenu(position) {
  const passwordMenu = await passwords.menu(passwordPage());
  if (!window || window.isDestroyed()) return;
  const tab = activeTab();
  const favorite = tab?.committed && library.favorites.find((entry) => entry.url === tab.url);
  showMenu([
    { label: 'Settings', accelerator: 'Ctrl+,', click: () => showPanel('settings') },
    { label: 'Search history', accelerator: 'Ctrl+H', click: () => showPanel('history') },
    favorite
      ? { label: 'Remove from favorites', click: () => {
        const error = updateLibrary(() => library.removeFavorite(favorite.id));
        if (error) notice(error);
      } }
      : { label: 'Add to favorites', accelerator: 'Ctrl+D', enabled: !panel && Boolean(tab?.committed),
        click: () => favoritePage(tab) },
    passwordMenu,
    { type: 'separator' },
    { label: 'Copy page address', enabled: Boolean(tab?.url), click: () => clipboard.writeText(tab.url) },
    { label: 'About Paper', click: () => dialogs.show({
      title: 'About Paper',
      rows: [
        ['Paper', app.getVersion()],
        ['Chromium', process.versions.chrome],
        ['Electron', process.versions.electron],
      ],
    }) },
  ], position);
}

function showPanel(next) {
  if (next === panel) return;
  suggestions.clear();
  panel = next;
  showActivePage();
  if (panel) window.webContents.focus();
  publish();
  if (!panel) {
    if (attached) attached.webContents.focus();
    else focusAddress();
  }
}

function notice(message) {
  if (window && !window.isDestroyed()) window.webContents.send('paper:notice', message);
}

function updateLibrary(operation) {
  try {
    const error = operation();
    if (error) return error;
    publish();
    return '';
  } catch {
    return 'Paper couldn’t save your favorites or search history.';
  }
}

function favoritePage(tab) {
  if (panel || tab !== activeTab() || !tab?.committed) return;
  const error = updateLibrary(() => library.saveFavorite({ url: tab.url, title: tab.title }, tab.favicon));
  notice(error || 'Added to favorites.');
}

function visit(destination) {
  if (clearing) return;
  suggestions.clear();
  panel = '';
  if (destination.query) {
    try {
      library.search(destination.query);
    } catch {
      notice('Paper couldn’t save this search to history.');
    }
  }
  load(activeTab(), destination.url);
}

function submitAddress(value) {
  const destination = typeof value === 'string' && value.length <= 16_384 && resolveAddress(value, settings.searchEngine);
  if (destination) visit(destination);
  else {
    suggestions.clear();
    window.webContents.send('paper:address-error');
  }
}

function openLibraryItem({ kind, id }) {
  if (kind === 'favorite') {
    const item = library.favorites.find((entry) => entry.id === id);
    if (item) visit({ url: item.url });
  } else if (kind === 'search') {
    const item = library.history.find((entry) => entry.id === id);
    if (item) visit({ url: searchTarget(item.query, settings.searchEngine), query: item.query });
  } else if (kind === 'site') {
    const url = library.resolveSite(id);
    if (url) visit({ url });
  }
}

async function clearSearchHistory() {
  try {
    const { response } = await dialogs.show({
      title: 'Clear search history',
      message: 'Clear saved searches and visited-site suggestions?',
      buttons: ['Cancel', 'Clear history'],
      defaultId: 0,
      cancelId: 0,
    });
    if (response === 1) {
      const error = updateLibrary(() => library.clearHistory());
      if (error) notice(error);
    }
  } catch {
    notice('Paper couldn’t clear search history.');
  }
}

function changeSearchEngine(engine) {
  if (!isSearchEngine(engine) || engine === settings.searchEngine) return;
  try {
    saveSettings(settingsPath, { ...settings, searchEngine: engine });
    settings.searchEngine = engine;
  } catch {
    notice('Paper couldn’t save your search preference.');
  }
  publish();
}

async function showConnectionInfo(tab) {
  const url = webURL(tab?.url);
  if (!url || connectionDialogOpen) return;
  connectionDialogOpen = true;
  try {
    let detail;
    let rows;
    if (url.protocol === 'http:') {
      detail = 'This page uses HTTP. The connection is unencrypted, so there is no certificate.';
    } else if (!tab.committed) {
      detail = tab.error || 'Certificate information is available once the page connects.';
    } else {
      const navigation = tab.navigation;
      const certificate = await readPageCertificate(contents(tab), url.origin);
      if (panel || tab !== activeTab() || navigation !== tab.navigation || tab.error) return;
      if (certificate) rows = certificateRows(certificate);
      else detail = 'Chromium did not provide certificate details for this page.';
    }
    await dialogs.show({ title: 'Connection information', message: url.host, detail, rows });
  } catch {
    notice('Paper couldn’t show the connection details.');
  } finally {
    connectionDialogOpen = false;
  }
}

async function clearBrowsingData() {
  const result = await dialogs.show({
    title: 'Clear browsing data',
    message: 'Clear Paper’s browsing data?',
    detail: 'Open tabs will close. Search history, visited-site suggestions, cookies, cache, and site storage will be cleared.',
    buttons: ['Cancel', 'Clear data'],
    defaultId: 0,
    cancelId: 0,
  });
  if (result.response !== 1 || clearing || !window) return;
  clearing = true;
  try {
    addTab();
    for (const id of [...tabs.keys()]) if (id !== activeId) closeTab(id);
    await browsing.clearData();
    library.clearHistory();
    publish();
  } catch {
    notice('Paper couldn’t clear all browsing data.');
  } finally {
    clearing = false;
  }
}

function perform(action, value) {
  if (!window || window.isDestroyed()) return;
  if (dialogs.isOpen) {
    dialogs.focus();
    return;
  }
  const tab = activeTab();
  const page = contents(tab);
  switch (action) {
    case 'new': addTab(); break;
    case 'close': closeTab(Number.isInteger(value) ? value : activeId); break;
    case 'select': selectTab(value); break;
    case 'back':
      if (panel) showPanel('');
      else if (page?.navigationHistory.canGoBack()) {
        tab.addressRevision++;
        page.navigationHistory.goBack();
      }
      break;
    case 'forward':
      if (!panel && page?.navigationHistory.canGoForward()) {
        tab.addressRevision++;
        page.navigationHistory.goForward();
      }
      break;
    case 'reload':
      if (panel) break;
      if (tab?.loading) page?.stop();
      else if (tab?.error) load(tab, tab.url);
      else if (page) {
        tab.addressRevision++;
        page.reload();
      }
      break;
    case 'retry': load(tab, tab?.url); break;
    case 'navigate': submitAddress(value); break;
    case 'focus': focusAddress(); break;
    case 'settings': showPanel('settings'); break;
    case 'history': showPanel('history'); break;
    case 'close-settings': if (panel === 'settings') showPanel(''); break;
    case 'close-history': if (panel === 'history') showPanel(''); break;
    case 'search-engine': if (panel === 'settings') changeSearchEngine(value); break;
    case 'clear-data': if (panel === 'settings') clearBrowsingData(); break;
    case 'clear-history': if (panel === 'history') clearSearchHistory(); break;
    case 'favorite-page': favoritePage(tab); break;
    case 'open-favorite': openLibraryItem({ kind: 'favorite', id: value }); break;
    case 'repeat-search': if (panel === 'history') openLibraryItem({ kind: 'search', id: value }); break;
    case 'remove-search':
      if (panel === 'history') {
        const error = updateLibrary(() => library.removeSearch(value));
        if (error) notice(error);
      }
      break;
    case 'suggest':
      if (typeof value?.term === 'string' && value.term.length <= 16_384 &&
          ['address', 'search'].includes(value.field) &&
          (value.field === 'address' || (!panel && !tab?.url))) {
        suggestions.update(value, library.suggest(value.term));
      }
      break;
    case 'suggest-step': if (value) suggestions.step(value); break;
    case 'suggest-accept':
      if (value && !suggestions.accept(value)) submitAddress(value.fallback);
      break;
    case 'suggest-close': suggestions.clear(value); break;
    case 'show-passwords': passwords.showSaved(); break;
    case 'remove-password': passwords.remove(value); break;
    case 'connection': if (!panel) showConnectionInfo(tab); break;
    case 'protection': blockerMenu(value); break;
    case 'menu': paperMenu(value); break;
  }
}

function installShortcuts(page) {
  page.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (dialogs.isOpen) {
      event.preventDefault();
      dialogs.focus();
      return;
    }
    const key = input.key.toLowerCase();
    let action;
    if (input.control && !input.alt && !input.shift) {
      action = { l: 'focus', t: 'new', w: 'close', r: 'reload', d: 'favorite-page', h: 'history', ',': 'settings' }[key];
    }
    else if (input.alt && !input.control) action = { arrowleft: 'back', arrowright: 'forward' }[key];
    else if (key === 'f5') action = 'reload';

    if (action) {
      event.preventDefault();
      perform(action);
    } else if (input.control && !input.alt && key === 'tab') {
      event.preventDefault();
      const ids = [...tabs.keys()];
      const index = ids.indexOf(activeId) + (input.shift ? -1 : 1);
      selectTab(ids[(index + ids.length) % ids.length]);
    }
  });
}

function trusted(event) {
  return window && !window.isDestroyed() && event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame && event.senderFrame.url === uiURL;
}

async function start() {
  filterEngine = FiltersEngine.deserialize(fs.readFileSync(path.join(__dirname, 'filter-cache.bin')));
  settings = readSettings(settingsPath);
  library = new Library(path.join(app.getPath('userData'), 'library.json'));
  passwords = new Passwords(new PasswordVault(path.join(app.getPath('userData'), 'passwords.bin'), safeStorage), {
    getWindow: () => window,
    currentPage: passwordPage,
    settingsVisible: () => panel === 'settings' && Boolean(window && !window.isDestroyed()),
    showDialog: (options) => dialogs.show(options),
  });
  browsing = session.fromPartition('persist:paper-web');
  browsing.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'video-filter-preload.cjs') });
  configureSession(browsing, filterEngine, guests, settings.siteExceptions, (tab) => {
    tab.blocked++;
    if (tab.id !== activeId || blockUpdate) return;
    blockUpdate = setTimeout(() => {
      blockUpdate = undefined;
      publish();
    }, 80);
  }, (tab) => Boolean(window && !window.isDestroyed() && tab?.id === activeId &&
    tab.committed && !tab.error && !panel && !dialogs.isOpen));
  const chromeSession = session.fromPartition('paper-chrome');
  chromeSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, ({ url }, respond) =>
    respond({ cancel: !url.startsWith(uiRoot) }),
  );
  chromeSession.setPermissionCheckHandler(() => false);
  chromeSession.setPermissionRequestHandler((_page, _permission, decide) => decide(false));
  const iconSession = session.fromPartition('paper-icons');
  iconSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, ({ url }, respond) =>
    respond({ cancel: !(url.startsWith(uiRoot) || url.startsWith('data:')) }),
  );
  iconSession.setPermissionCheckHandler(() => false);
  iconSession.setPermissionRequestHandler((_page, _permission, decide) => decide(false));
  favicons = new Favicons(browsing, { ...tabSettings, session: iconSession });

  const overlay = () => ({
    color: '#00000000',
    symbolColor: nativeTheme.shouldUseDarkColors ? '#dce1fa' : '#2c355c',
    height: TAB_ROW_HEIGHT,
  });
  window = new BrowserWindow({
    width: 1260,
    height: 800,
    minWidth: 640,
    minHeight: 460,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#15182c' : '#e8eeff',
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    title: 'Paper',
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay(),
    autoHideMenuBar: true,
    webPreferences: { ...tabSettings, session: chromeSession, preload: path.join(__dirname, 'preload.cjs') },
  });
  window.setMenu(null);
  suggestions = new Suggestions(window, { ...tabSettings, session: chromeSession }, openLibraryItem);
  dialogs = new Dialogs(window, { ...tabSettings, session: chromeSession }, TAB_ROW_HEIGHT, () => suggestions.clear());
  nativeTheme.on('updated', () => {
    if (window && !window.isDestroyed()) window.setTitleBarOverlay(overlay());
  });
  window.webContents.on('will-frame-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.on('resize', layout);
  window.on('enter-full-screen', layout);
  window.on('leave-full-screen', layout);
  window.on('blur', () => suggestions.clear());
  window.on('close', () => {
    dialogs.dispose();
    suggestions.dispose();
    favicons.dispose();
    if (attached) window.contentView.removeChildView(attached);
    attached = undefined;
    for (const id of tabs.keys()) closeTab(id, false);
    activeId = undefined;
  });
  window.on('closed', () => { window = undefined; });

  ipcMain.on('paper:ready', (event) => {
    if (trusted(event)) publish();
  });
  ipcMain.on('paper:action', (event, name, value) => {
    if (trusted(event)) perform(name, value);
  });
  ipcMain.on('paper:video-scriptlets', (event, url) => {
    const tab = guests.get(event.sender.id);
    const target = typeof url === 'string' && url.length <= 16_384 && webURL(url);
    const site = target && siteKey(target.href);
    event.returnValue = Boolean(tab && event.senderFrame && event.senderFrame === event.sender.mainFrame &&
      target?.protocol === 'https:' && webURL(tab.url)?.origin === target.origin &&
      videoSites.has(site) && !settings.siteExceptions.has(site));
  });
  ipcMain.on('paper:suggestion-pick', (event, token, index) => {
    if (suggestions.isSender(event)) suggestions.pick(token, index);
  });
  ipcMain.on('paper:dialog-response', (event, token, response) => dialogs.receive(event, token, response));
  ipcMain.handle('paper:edit-favorite', (event, change) => {
    if (!trusted(event) || dialogs.isOpen || panel || activeTab()?.url) return 'Open a new tab to edit favorites.';
    if (change?.remove === true) return updateLibrary(() => library.removeFavorite(change.id));
    return updateLibrary(() => library.saveFavorite(change));
  });
  installShortcuts(window.webContents);
  addTab(undefined, false);
  activeId = tabs.keys().next().value;
  if (!smokeTest) window.once('ready-to-show', () => window.show());
  await window.loadFile(uiPath);
  publish();

  if (smokeTest) {
    const { runSmokeTest } = require('../scripts/smoke.cjs');
    await runSmokeTest({ window, activeTab, siteExceptions: settings.siteExceptions, toggleSite });
    window?.close();
    app.quit();
  }
}

app.on('certificate-error', (event, _contents, _url, _error, decide) => {
  event.preventDefault();
  decide(false);
});
app.on('window-all-closed', () => { if (!smokeTest) app.quit(); });

if (smokeTest || app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.whenReady().then(start).catch((error) => {
    console.error(error);
    if (!smokeTest) dialog.showErrorBox('Paper couldn’t start', error.message);
    app.exit(1);
  });
} else app.quit();
