const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const {
  app, BrowserWindow, Menu, WebContentsView, clipboard, dialog, ipcMain, nativeTheme, safeStorage, session,
} = require('electron');
const { FiltersEngine } = require('@ghostery/adblocker');
const { configureSession, siteKey } = require('./privacy.cjs');
const { addressTarget, webURL, SEARCH_ENGINES, isSearchEngine } = require('./urls.cjs');
const { readSettings, saveSettings } = require('./settings.cjs');
const { observePageCertificate, readPageCertificate, certificateDetail } = require('./certificate.cjs');
const { PasswordVault, passwordOrigin } = require('./password-vault.cjs');
const { Passwords } = require('./passwords.cjs');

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
  app.commandLine.appendSwitch('host-resolver-rules',
    'MAP *.paper.test 127.0.0.1, MAP 360tag.net 127.0.0.1, MAP ad.doubleclick.net 127.0.0.1');
}

let window;
let browsing;
let settings;
let passwords;
let settingsOpen = false;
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
  if (!window || window.isDestroyed() || settingsOpen) return null;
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
    settingsOpen,
    searchEngine: settings.searchEngine,
    searchEngines,
    tabs: [...tabs.values()].map(({ id, title, url }) => ({ id, title, hasPage: Boolean(url) })),
    active: tab && {
      url: tab.url,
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
  if (!window || !attached) return;
  const [width, height] = window.getContentSize();
  const y = activeTab()?.fullscreen ? 0 : CHROME_HEIGHT;
  attached.setBounds({ x: 0, y, width, height: Math.max(0, height - y) });
}

function showActivePage() {
  if (!window || window.isDestroyed()) return;
  const tab = activeTab();
  const view = settingsOpen || tab?.error ? undefined : tab?.view;
  if (attached === view) return;
  if (attached) window.contentView.removeChildView(attached);
  attached = view;
  if (view) {
    window.contentView.addChildView(view);
    layout();
  }
}

function focusAddress() {
  window.webContents.focus();
  window.webContents.send('paper:focus-address');
}

function selectTab(id, focus = true) {
  if (!tabs.has(id)) return;
  activeId = id;
  settingsOpen = false;
  showActivePage();
  publish();
  if (!focus) return;
  const tab = activeTab();
  if (tab.view && !tab.error) contents(tab).focus();
  else focusAddress();
}

function addTab(url, activate = true) {
  const tab = { id: nextId++, title: 'New tab', url: '', error: '', loading: false, blocked: 0,
    committed: false, navigation: 0 };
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
    tab.navigation++;
    tab.blocked = 0;
    tab.title = target.hostname;
  }
  if (tab.id === activeId) showActivePage();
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
      addTab(url, disposition !== 'background-tab' && tab.id === activeId);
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
  page.on('did-navigate', (_event, url) => setNavigation(tab, url, false));
  page.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (isMainFrame) setNavigation(tab, url, false);
  });
  page.on('did-start-loading', () => {
    tab.loading = true;
    publish();
  });
  page.on('did-stop-loading', () => {
    tab.loading = false;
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
  page.on('enter-html-full-screen', () => {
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
    dialog.showErrorBox('Privacy setting', 'Paper couldn’t save this site’s preference.');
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
  const [width] = window.getContentSize();
  const x = Number.isFinite(position) ? Math.max(0, Math.min(width - 1, Math.round(position))) : 0;
  Menu.buildFromTemplate(items).popup({ window, x, y: CHROME_HEIGHT - 2 });
}

async function paperMenu(position) {
  const passwordMenu = await passwords.menu(passwordPage());
  if (!window || window.isDestroyed()) return;
  const tab = activeTab();
  showMenu([
    { label: 'Settings', accelerator: 'Ctrl+,', click: () => toggleSettings(true) },
    passwordMenu,
    { type: 'separator' },
    { label: 'Copy page address', enabled: Boolean(tab?.url), click: () => clipboard.writeText(tab.url) },
    { label: 'About Paper', click: () => dialog.showMessageBox(window, {
      type: 'info',
      title: 'About Paper',
      message: 'Paper ' + app.getVersion(),
      detail: 'Chromium ' + process.versions.chrome + '  •  Electron ' + process.versions.electron,
    }) },
  ], position);
}

function toggleSettings(open) {
  if (open === settingsOpen) return;
  settingsOpen = open;
  showActivePage();
  if (open) window.webContents.focus();
  publish();
  if (!open) {
    if (attached) attached.webContents.focus();
    else focusAddress();
  }
}

function changeSearchEngine(engine) {
  if (!isSearchEngine(engine) || engine === settings.searchEngine) return;
  try {
    saveSettings(settingsPath, { ...settings, searchEngine: engine });
    settings.searchEngine = engine;
  } catch {
    dialog.showErrorBox('Search engine', 'Paper couldn’t save your search preference.');
  }
  publish();
}

async function showConnectionInfo(tab) {
  const url = webURL(tab?.url);
  if (!url || connectionDialogOpen) return;
  connectionDialogOpen = true;
  try {
    let detail;
    if (url.protocol === 'http:') {
      detail = 'This page uses HTTP. The connection is unencrypted, so there is no certificate.';
    } else if (!tab.committed) {
      detail = tab.error || 'Certificate information is available once the page connects.';
    } else {
      const navigation = tab.navigation;
      const certificate = await readPageCertificate(contents(tab), url.origin);
      if (settingsOpen || tab !== activeTab() || navigation !== tab.navigation || tab.error) return;
      detail = certificate ? certificateDetail(certificate) : 'Chromium did not provide certificate details for this page.';
    }
    if (window && !window.isDestroyed()) {
      await dialog.showMessageBox(window, {
        type: 'info', title: 'Connection information', message: url.host, detail,
      });
    }
  } catch {
    if (window && !window.isDestroyed()) {
      dialog.showErrorBox('Connection information', 'Paper couldn’t show the connection details.');
    }
  } finally {
    connectionDialogOpen = false;
  }
}

async function clearBrowsingData() {
  const result = await dialog.showMessageBox(window, {
    type: 'warning',
    title: 'Clear browsing data',
    message: 'Clear Paper’s browsing data?',
    detail: 'Open tabs will close. Cookies, cache and site storage will be cleared.',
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
  } catch {
    dialog.showErrorBox('Browsing data', 'Paper couldn’t clear all browsing data.');
  } finally {
    clearing = false;
  }
}

function perform(action, value) {
  if (!window || window.isDestroyed()) return;
  const tab = activeTab();
  const page = contents(tab);
  switch (action) {
    case 'new': addTab(); break;
    case 'close': closeTab(Number.isInteger(value) ? value : activeId); break;
    case 'select': selectTab(value); break;
    case 'back':
      if (settingsOpen) toggleSettings(false);
      else if (page?.navigationHistory.canGoBack()) page.navigationHistory.goBack();
      break;
    case 'forward':
      if (!settingsOpen && page?.navigationHistory.canGoForward()) page.navigationHistory.goForward();
      break;
    case 'reload':
      if (settingsOpen) break;
      if (tab?.loading) page?.stop();
      else if (tab?.error) load(tab, tab.url);
      else page?.reload();
      break;
    case 'retry': load(tab, tab?.url); break;
    case 'navigate': {
      const url = typeof value === 'string' && value.length <= 16_384 && addressTarget(value, settings.searchEngine);
      if (url) {
        settingsOpen = false;
        load(tab, url);
      }
      else window.webContents.send('paper:address-error');
      break;
    }
    case 'focus': focusAddress(); break;
    case 'settings': toggleSettings(true); break;
    case 'close-settings': toggleSettings(false); break;
    case 'search-engine': if (settingsOpen) changeSearchEngine(value); break;
    case 'clear-data': if (settingsOpen) clearBrowsingData(); break;
    case 'show-passwords': passwords.showSaved(); break;
    case 'remove-password': passwords.remove(value); break;
    case 'connection': if (!settingsOpen) showConnectionInfo(tab); break;
    case 'protection': blockerMenu(value); break;
    case 'menu': paperMenu(value); break;
  }
}

function installShortcuts(page) {
  page.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = input.key.toLowerCase();
    let action;
    if (input.control && !input.alt && !input.shift) {
      action = { l: 'focus', t: 'new', w: 'close', r: 'reload', ',': 'settings' }[key];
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
  const engine = FiltersEngine.deserialize(fs.readFileSync(path.join(__dirname, 'filter-cache.bin')));
  settings = readSettings(settingsPath);
  passwords = new Passwords(new PasswordVault(path.join(app.getPath('userData'), 'passwords.bin'), safeStorage), {
    getWindow: () => window,
    currentPage: passwordPage,
    settingsVisible: () => settingsOpen && Boolean(window && !window.isDestroyed()),
  });
  browsing = session.fromPartition('persist:paper-web');
  configureSession(browsing, engine, guests, settings.siteExceptions, (tab) => {
    tab.blocked++;
    if (tab.id !== activeId || blockUpdate) return;
    blockUpdate = setTimeout(() => {
      blockUpdate = undefined;
      publish();
    }, 80);
  });
  const chromeSession = session.fromPartition('paper-chrome');
  chromeSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, ({ url }, respond) =>
    respond({ cancel: !url.startsWith(uiRoot) }),
  );
  chromeSession.setPermissionCheckHandler(() => false);
  chromeSession.setPermissionRequestHandler((_page, _permission, decide) => decide(false));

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
  nativeTheme.on('updated', () => {
    if (window && !window.isDestroyed()) window.setTitleBarOverlay(overlay());
  });
  window.webContents.on('will-frame-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.on('resize', layout);
  window.on('close', () => {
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
