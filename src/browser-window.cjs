const { translate } = require('./ui/language.js');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const {
  app, BrowserWindow, Menu, WebContentsView, clipboard, dialog, ipcMain, screen, shell,
} = require('electron');
const { getPageFilters, siteKey } = require('./privacy.cjs');
const { imageActions, renderImage, saveImage } = require('./image-save.cjs');
const { homeURL } = require('./custom-home.cjs');
const { TabHoverCard, tabMemory } = require('./tab-hover-card.cjs');
const { TabAudio } = require('./tab-audio.cjs');
const { resolveAddress, searchTarget, webURL, SEARCH_ENGINES, isSearchEngine } = require('./urls.cjs');
const { DEFAULT_THEME, DEFAULT_THEME_MODE, ERROR_PAGE_ZOOM, SETTINGS_PAGE_ZOOM, appearanceTheme, validateSetting } = require('./settings.cjs');
const { observePageCertificate, readPageCertificate, certificateRows } = require('./certificate.cjs');
const { passwordOrigin, validLogin } = require('./password-vault.cjs');
const { Passwords } = require('./passwords.cjs');
const { Suggestions } = require('./suggestions.cjs');
const { Dialogs } = require('./dialogs.cjs');
const { ExtensionPanels, extensionPage } = require('./extension-panels.cjs');
const { privateSupport, readContent } = require('./private-extensions.cjs');
const { Notices } = require('./notices.cjs');
const { Library } = require('./library.cjs');
const { PDF_LIMIT } = require('./documents.cjs');
const { captureFrames, restoreFrames, visibleBounds } = require('./update-session.cjs');
const { chooseText, saveText, readBookmarks, writeBookmarks, readLogins } = require('./transfer.cjs');
const { safeSelector } = require('./protection.cjs');
const { Favicons } = require('./favicons.cjs');
const { WEB_STORE, storeExtensionId, storeDirectoryId, extensionAccess, newerVersion, removeStoreDirectory } = require('./web-store.cjs');
const { settingsPage, parseSettingsURL, preferenceSections, privateSections } = require('./settings-pages.cjs');
const { siteOrigin, sitePermissionRows, validPermission } = require('./site-permissions.cjs');
const { installPageWindows } = require('./page-windows.cjs');

const TAB_ROW_HEIGHT = 34;
const CHROME_HEIGHT = 76;
const MIN_ZOOM_PERCENT = 50;
const MAX_ZOOM_PERCENT = 300;
const SW_RESTORE = 9;
const WM_SYSCOMMAND = 0x0112;
const WM_LBUTTONUP = 0x0202;
const WM_MOVING = 0x0216;
const WM_ENTERSIZEMOVE = 0x0231;
const WM_EXITSIZEMOVE = 0x0232;
const SC_MOVE = 0xf010;
const HTCAPTION = 2;
const settingsActions = new Set(['settings-section', 'close-panel', 'setting', 'search-engine', 'clear-data',
  'clear-history', 'repeat-search', 'remove-search', 'history-page', 'open-favorite', 'open-favorite-in-tab', 'toggle-bookmarks-bar',
  'import-bookmarks', 'export-bookmarks', 'import-passwords', 'export-passwords', 'passkeys', 'autofill-settings',
  'show-passwords', 'add-password', 'edit-password', 'remove-password', 'open-web-store', 'add-extension',
  'remove-extension', 'open-extension', 'extension-options', 'pin-extension', 'extension-listing', 'update-extension',
  'private-extension', 'download-action',
  'import-home', 'reset-home',
  'choose-wallpaper', 'reset-wallpaper', 'site-settings', 'site-permission', 'site-reset', 'site-clear',
  'default-browser', 'update-check', 'open-website', 'open-repository', 'open-license', 'open-privacy', 'report-issue', 'restart-graphics',
  'filter-import', 'filter-update', 'suggest-close']);
const storeInstalls = new Set();
const isMac = process.platform === 'darwin';
const { homepage: website, repository: gitURL } = require('../package.json');
const repository = gitURL.replace(/\.git$/, '');
const issues = repository + '/issues';
const license = repository + '/blob/main/LICENSE';
const privacy = repository + '/blob/main/PRIVACY.md';
const tabStripLeft = isMac ? 80 : 0;
const uiPath = path.join(__dirname, 'ui', 'index.html');
const uiURL = pathToFileURL(uiPath).href;
const uiRoot = pathToFileURL(path.dirname(uiPath) + path.sep).href;
const tabSettings = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  webviewTag: false,
  spellcheck: false,
  devTools: false,
};
let showNativeWindow;
let nativeMouse;

function nativeWindowHandle(window) {
  const handle = window.getNativeWindowHandle();
  return handle.length === 8 ? handle.readBigUInt64LE() : handle.readUInt32LE();
}

function restoreWindowForDrag(window) {
  if (process.platform !== 'win32') return window.unmaximize();
  // Win32 can restore the window directly while Chromium still has mouse capture.
  showNativeWindow ??= require('koffi').load('user32.dll').func('int __stdcall ShowWindow(uintptr_t hwnd, int command)');
  showNativeWindow(nativeWindowHandle(window), SW_RESTORE);
}

function windowsMouse() {
  if (process.platform !== 'win32') return null;
  if (nativeMouse) return nativeMouse;
  const user32 = require('koffi').load('user32.dll');
  const getKey = user32.func('short __stdcall GetAsyncKeyState(int key)');
  const getMetric = user32.func('int __stdcall GetSystemMetrics(int index)');
  const releaseCapture = user32.func('int __stdcall ReleaseCapture()');
  const sendMessage = user32.func('intptr_t __stdcall SendMessageW(uintptr_t hwnd, uint32_t message, uintptr_t wparam, intptr_t lparam)');
  const postMessage = user32.func('int __stdcall PostMessageW(uintptr_t hwnd, uint32_t message, uintptr_t wparam, intptr_t lparam)');
  return nativeMouse = {
    primaryDown: () => getKey(getMetric(23) ? 2 : 1) < 0, // SM_SWAPBUTTON and VK_RBUTTON/VK_LBUTTON.
    escapeDown: () => getKey(0x1b) < 0,
    move(window, done) {
      const { x, y } = screen.dipToScreenPoint(screen.getCursorScreenPoint());
      const point = (x & 0xffff) | ((y & 0xffff) << 16);
      releaseCapture();
      // Windows keeps the drag in its native move loop until release or cancellation.
      sendMessage.async(nativeWindowHandle(window), WM_SYSCOMMAND, SC_MOVE | HTCAPTION, point, done);
    },
    // Finish the window's move at its current position. The physical button stays held for the tab drag.
    finishMove: (window) => postMessage(nativeWindowHandle(window), WM_LBUTTONUP, 0, 0),
  };
}

async function createBrowserWindow(services, options = {}) {
  const { privateMode = false, tabs: initialTabs = [], activeIndex = 0, hidden = false, bounds, sharedPrivate } = options;
  const update = !privateMode && options.update;
  let lastFocus = update?.focused || 0;
  let maximized = false;
  const browsing = sharedPrivate?.browsing || services.sessionFor(privateMode);
  const downloads = services.downloadSessions.get(browsing);
  const settings = sharedPrivate?.settings || (privateMode ? { ...services.settings, permissions: {}, zoomLevels: {}, hiddenElements: {},
    siteExceptions: new Set(services.settings.siteExceptions) } : services.settings);
  const t = (key, values) => translate(settings.language, key, values);
  const language = () => settings.language || 'en';
  function displayTitle(tab) {
    if (tab.sections) {
      const route = settingsRoute(tab);
      return route?.origin ? new URL(route.origin).host + ' · ' + t('Site settings') : t(tab.title);
    }
    if (tab.source) return tab.title.replace(/^Source · /, t('Source') + ' · ');
    return tab.url ? tab.title : t('New tab');
  }
  function nativeMenu(items) {
    const localize = (item) => {
      if (item.label && !item.literal) item.label = t(item.label);
      if (item.submenu) item.submenu.forEach(localize);
      delete item.literal;
    };
    items.forEach(localize);
    Menu.buildFromTemplate(items).popup({ window });
  }
  const library = privateMode ? new Library(null) : services.library;
  const { chromeSession, iconSession } = services;
  let window;
  let passwords;
  let suggestions;
  let dialogs;
  let extensionPanels;
  let notices;
  let tabCard;
  let favicons;
  let panel = '';
  let settingsView;
  let homeView;
  const customStart = () => !privateMode && services.customHome.enabled;
  let connectionDialogOpen = false;
  let activeId;
  let attached;
  let nextId = 1;
  let blockUpdate;
  let sentBookmarksRevision;
  let sentFavoritesRevision;
  let sentPanel;
  let sentPanelRevision;
  let sentTabs;
  let clearing = false;
  let closing = false;
  let browserFullscreen = false;
  let showAddressInFullscreen = false;
  let find;
  let bookmarkBarHeight = 0;
  let savingPage = false;
  let pendingFilter = '';
  let tabWindowDrag;
  let incomingTabFrame;
  let tabStripRight;
  let passwordSuggestion;
  const extensionIcons = new Map();
  const storeRoot = path.join(app.getPath('userData'), 'store-extensions');
  const fromStore = (extension) => storeDirectoryId(storeRoot, extension.path) === extension.id;
  const closedTabs = [];
  const tabs = new Map();
  const guests = services.guests;
  const saveSettings = (_path, value) => { if (!privateMode) services.savePreferences(value); };
  const settingsPath = services.settingsPath;
  const searchEngines = [...Object.entries(SEARCH_ENGINES).map(([id, { label }]) => ({ id, label })), { id: 'custom', label: 'Custom' }];

  function activeTab() {
    return tabs.get(activeId);
  }

  function settingsRoute(tab = activeTab()) {
    return settingsPage(tab?.sections?.[tab.sectionIndex]);
  }

  function contents(tab) {
    return tab?.view?.webContents;
  }

  function passwordPage() {
    if (privateMode || !window || window.isDestroyed() || panel) return null;
    const tab = activeTab();
    if (!tab?.committed || tab.error || tab.source) return null;
    const origin = passwordOrigin(tab.url);
    const page = contents(tab);
    if (!origin || !page || page.isDestroyed() || page.getURL() !== tab.url) return null;
    const frame = page.mainFrame;
    if (!frame || frame.detached || frame.url !== tab.url) return null;
    return { frame, origin, url: tab.url, navigation: tab.navigation };
  }

  function extensionArt(extension) {
    const { id } = extension;
    const existing = extensionIcons.get(id);
    if (existing) return existing;
    const cached = {};
    extensionIcons.set(id, cached);
    cached.pending = favicons.extensionIcon(extension).catch(() => null).then((icon) => {
      cached.pending = undefined;
      if (!icon || extensionIcons.get(id) !== cached) return null;
      cached.icon = icon;
      publish();
      return icon;
    });
    return cached;
  }

  function publish(tabHandoff, reset = false) {
    if (!window || window.isDestroyed() || closing) return;
    if (settingsView && !panel && ![...tabs.values()].some((entry) => entry.sections)) {
      const page = settingsView.webContents;
      settingsView = undefined;
      if (!page.isDestroyed()) page.close();
    }
    const tab = activeTab();
    if (!tab) return;
    const page = contents(tab);
    const zoom = zoomState(tab);
    const storeId = !privateMode && !panel && tab.committed && !tab.error && !tab.source && storeExtensionId(tab.url);
    if (storeId && page && !page.isDestroyed()) page.send('paper:store-state', {
      id: storeId, labels: [t('Add to Paper'), t('Checking extension'), t('Added to Paper')], busy: storeInstalls.has(storeId), installed: Boolean(browsing.extensions.getExtension(storeId)),
    });
    const installedExtensions = privateMode ? [] : browsing.extensions.getAllExtensions();
    const pinnedIds = settings.pinnedExtensions || [];
    const describeExtension = (extension) => {
      const { id, name, version } = extension;
      return { id, name, version, icon: extensionArt(extension).icon, pinned: pinnedIds.includes(id),
        hasPopup: Boolean(extensionPage(extension)), hasOptions: Boolean(extensionPage(extension, true)) };
    };
    const route = settingsRoute(tab);
    const managedOrigins = panel === 'sites' ? [...new Set([
      ...Object.keys(settings.permissions || {}),
      ...[...tabs.values()].filter((entry) => !entry.source).map(({ url }) => siteOrigin(url)).filter(Boolean),
    ])].sort() : undefined;
    const state = {
      activeId, language: language(),
      tabHandoff,
      panel,
      settingsURL: route?.url || '',
      managedOrigins,
      site: route?.origin && { origin: route.origin, rules: sitePermissionRows(settings, route.origin),
        changed: Boolean(settings.permissions?.[route.origin]) },
      version: app.getVersion(),
      savingEnergy: services.savingEnergy(),
      preloadPages: !privateMode && settings.preloadPages === true && !services.savingEnergy(),
      privateMode,
      theme: appearanceTheme(settings),
      wallpaperURL: services.wallpaper.url || '',
      wallpaperBusy: Boolean(services.wallpaper.busy),
      customStart: customStart(), importingHome: Boolean(services.customHome.busy),
      pendingFilter,
      checkingUpdate: Boolean(services.updates.prompting),
      updateAvailable: !privateMode && Boolean(services.updates.available),
      blockedRequests: !privateMode && settings.showBlockedRequests !== false ? services.blockedRequests.total : null,
      libraryRevision: library.revision,
      libraryError: library.readError,
      bookmarksRevision: library.bookmarksRevision,
      toolbarBookmarks: !privateMode && Boolean(settings.toolbarBookmarks),
      showFavorites: !privateMode && !customStart() && settings.showFavorites !== false,
      startClock: settings.showClock === false ? null :
        (settings.clockFormat && settings.clockFormat !== 'system' ? settings.clockFormat : services.systemClockFormat),
      searchEngine: settings.searchEngine,
      searchEngines,
      settingAvailability: panel ? { 'custom-search': settings.searchEngine === 'custom', 'clear-on-exit': Boolean(settings.clearOnExit),
        'password-saving': settings.offerPasswords !== false, 'paper-start': !customStart(),
        'home-favorites': !customStart() && settings.showFavorites !== false,
        'start-clock': !customStart() && settings.showClock !== false } : undefined,
      tabs: [...tabs.values()].map((entry) => ({
        id: entry.id, title: displayTitle(entry), paperPage: !entry.url || Boolean(entry.sections) || entry.source,
        favicon: entry.favicon, loading: entry.loading, showAudio: entry.audio?.visible, muted: entry.muted,
      })),
      find: Boolean(find),
      options: panel ? {
        language: language(),
        hardwareAcceleration: settings.hardwareAcceleration !== false,
        memorySaver: Boolean(settings.memorySaver),
        energySaver: Boolean(settings.energySaver),
        preloadPages: Boolean(settings.preloadPages),
        theme: settings.theme || DEFAULT_THEME,
        themeMode: settings.themeMode || DEFAULT_THEME_MODE,
        websiteTheme: settings.websiteTheme || 'system',
        startupPage: settings.startupPage || '', homePage: settings.homePage || '', restoreSession: settings.restoreSession !== false,
        httpsOnly: Boolean(settings.httpsOnly), blockThirdPartyCookies: Boolean(settings.blockThirdPartyCookies),
        fingerprintProtection: Boolean(settings.fingerprintProtection), clearOnExit: Boolean(settings.clearOnExit),
        clearExitHistory: Boolean(settings.clearExitHistory), clearExitCookies: settings.clearExitCookies !== false,
        clearExitCache: settings.clearExitCache !== false,
        secureDns: settings.secureDns || 'automatic', customSearch: settings.customSearch || '', searchKeyword: settings.searchKeyword || '',
        autoUpdates: settings.autoUpdates !== false, hourlyUpdates: settings.hourlyUpdates !== false,
        autoFilterUpdates: Boolean(settings.autoFilterUpdates),
        originalVideoTitles: settings.originalVideoTitles !== false,
        offerPasswords: settings.offerPasswords !== false,
        autoSavePasswords: settings.autoSavePasswords === true,
        toolbarBookmarks: Boolean(settings.toolbarBookmarks),
        showFavorites: settings.showFavorites !== false,
        autoFavorites: settings.autoFavorites !== false,
        showClock: settings.showClock !== false, clockFormat: settings.clockFormat || 'system',
        showBlockedRequests: settings.showBlockedRequests !== false,
      } : undefined,
      hasExtensions: installedExtensions.length > 0,
      pinnedExtensions: pinnedIds.flatMap((id) => {
        const extension = installedExtensions.find((entry) => entry.id === id);
        return extension ? [describeExtension(extension)] : [];
      }),
      active: tab && {
        url: tab.source ? 'view-source:' + tab.url : tab.url,
        zoom: zoom?.percent ?? 100,
        source: tab.source,
        bookmarked: !privateMode && tab.committed && !tab.source && library.hasBookmark(tab.url),
        document: tab.url === tab.documentURL ? tab.documentTitle : '',
        addressRevision: tab.addressRevision,
        error: tab.error,
        committed: tab.committed,
        loading: tab.loading,
        blocked: tab.blocked,
        protected: !settings.siteExceptions.has(siteKey(tab.url)),
        canGoBack: panel ? tab.sectionIndex > 0 || tabs.size > 1 : page?.navigationHistory.canGoBack(),
        canGoForward: panel ? tab.sectionIndex < tab.sections.length - 1 : page?.navigationHistory.canGoForward(),
      },
    };
    if (panel) {
      if (panel === 'performance') state.graphics = services.graphicsStatus();
      if (panel === 'about') state.about = { website, repository, issues, license, privacy, chromium: process.versions.chrome, electron: process.versions.electron };
      const revision = panel === 'bookmarks' ? library.bookmarksRevision : library.revision;
      const refresh = reset || sentPanel !== panel || sentPanelRevision !== revision;
      sendSettings('paper:state', {
        ...state, tabs: undefined, pinnedExtensions: undefined,
        restoredScroll: tab.settingsScroll,
        ...(refresh && panel === 'bookmarks' && { bookmarks: library.bookmarks }),
        ...(refresh && panel === 'history' && {
          searchHistory: library.history, visitHistory: library.pages, historyIcons: library.historyIcons(),
        }),
        downloads: panel === 'downloads' && !privateMode ? downloads.list() : [],
        extensions: panel === 'extensions' ? installedExtensions.map((extension) => ({
          ...describeExtension(extension), access: extensionAccess(extension.manifest), fromStore: fromStore(extension),
          busy: storeInstalls.has(extension.id), privateSupport: privateSupport(extension),
          privateAllowed: services.privateExtensions.has(extension.id),
        })) : [],
      });
      sentPanelRevision = revision;
    }
    sentPanel = panel;
    const home = !panel && !tab.url && state.showFavorites;
    if (!state.showFavorites) sentFavoritesRevision = undefined;
    if (home && (reset || sentFavoritesRevision !== library.favoritesRevision)) {
      state.favorites = library.favorites;
      sentFavoritesRevision = library.favoritesRevision;
    }
    if (state.toolbarBookmarks && (reset || sentBookmarksRevision !== library.bookmarksRevision)) {
      state.bookmarks = library.bookmarks;
      sentBookmarksRevision = library.bookmarksRevision;
    }
    if (!reset && !tabHandoff && sentTabs?.length === state.tabs.length && state.tabs.every((item, i) => {
      const last = sentTabs[i];
      return last.id === item.id && last.title === item.title && last.paperPage === item.paperPage &&
        last.favicon === item.favicon && last.loading === item.loading &&
        last.showAudio === item.showAudio && last.muted === item.muted;
    })) delete state.tabs;
    else sentTabs = state.tabs;
    window.webContents.send('paper:state', state);
    if (reset) publishDownloads();
    if (dialogs?.isProtectionOpen) dialogs.updateProtection(protectionMenuState(tab));
    dialogs?.updateZoom(zoom);
    if (!privateMode) services.changed();
  }

  function layout() {
    dialogs?.layout();
    notices?.layout();
    extensionPanels?.layout();
    if (!window || !attached) return;
    sizePage(attached);
    if (passwordSuggestion) layoutPasswordSuggestion();
  }

  function sizePage(view) {
    const [width, height] = window.getContentSize();
    const hideToolbar = (activeTab()?.fullscreen || browserFullscreen) && !find && !showAddressInFullscreen;
    const y = hideToolbar ? 0 : CHROME_HEIGHT + (find ? 42 : 0) + bookmarkBarHeight;
    view.setBounds({ x: 0, y, width, height: Math.max(0, height - y) });
  }

  function openHomeView() {
    if (homeView) return homeView;
    const view = new WebContentsView({ webPreferences: { ...tabSettings, session: services.customHome.session,
      preload: path.join(__dirname, 'custom-home-preload.cjs'), disableDialogs: true, navigateOnDragDrop: false } });
    homeView = view;
    const page = view.webContents;
    view.setBackgroundColor(settings.themeMode === 'dark' ? '#191b20' : '#ffffff');
    page.setWindowOpenHandler(() => ({ action: 'deny' }));
    page.on('will-frame-navigate', event => event.preventDefault());
    page.on('focus', dismissSearchSuggestions);
    page.on('before-mouse-event', (_event, mouse) => {
      if (mouse.type === 'mouseDown') dismissSearchSuggestions();
    });
    page.ipc.on('paper:home-link', (event, url, disposition) => {
      if (view !== attached || event.senderFrame !== page.mainFrame || page.getURL().split('#')[0] !== homeURL ||
          typeof url !== 'string' || url.length > 16384 || !webURL(url)) return;
      if (disposition === 'current') load(activeTab(), url);
      else addTab(url, disposition !== 'background');
    });
    installShortcuts(page);
    page.loadURL(homeURL).catch(() => {
      if (homeView === view && !closing) notice('Paper couldn’t open this start page.');
    });
    return view;
  }

  function closeHomeView() {
    if (!homeView) return;
    const page = homeView.webContents;
    homeView = undefined;
    if (!page.isDestroyed()) page.close();
  }

  function showActivePage() {
    if (!window || window.isDestroyed()) return;
    const tab = activeTab();
    const view = panel ? openSettingsView() : tab?.error ? undefined :
      tab && !tab.url && customStart() ? openHomeView() : tab?.view;
    if (attached === view) return;
    if (attached && attached === settingsView) sendSettings('paper:settings-hidden');
    if (attached) window.contentView.removeChildView(attached);
    if (homeView && view !== homeView) closeHomeView();
    attached = view;
    if (view) {
      window.contentView.addChildView(view);
      layout();
      notices.raise();
      dialogs.raise();
    }
  }

  function sendSettings(channel, value) {
    const page = settingsView?.webContents;
    if (page && !page.isDestroyed() && parseSettingsURL(page.getURL())) page.send(channel, value);
  }

  function openSettingsView() {
    if (settingsView) return settingsView;
    const view = new WebContentsView({ webPreferences: { ...tabSettings, session: services.settingsSession,
      additionalArguments: services.updates.supported ? ['--paper-updates'] : [],
      preload: path.join(__dirname, 'settings-preload.cjs') } });
    settingsView = view;
    view.webContents.setZoomMode('isolated');
    const applyZoom = () => view.webContents.setZoomFactor(settings.zoomLevels?.[SETTINGS_PAGE_ZOOM] || 1);
    view.webContents.on('did-navigate', applyZoom);
    view.webContents.on('zoom-changed', (_event, direction) => {
      if (panel && attached === view) zoomFromSurface(direction === 'in' ? 1 : -1);
    });
    view.setBackgroundColor(settings.themeMode === 'dark' ? '#191b20' : '#eef2f7');
    view.webContents.on('will-frame-navigate', (event) => event.preventDefault());
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    view.webContents.on('focus', dismissSearchSuggestions);
    view.webContents.on('before-mouse-event', (_event, mouse) => {
      if (mouse.type === 'mouseDown') dismissSearchSuggestions();
    });
    installShortcuts(view.webContents);
    void view.webContents.loadURL(settingsRoute().url).catch(() => {
      if (settingsView === view) notice('Paper couldn’t open Settings.');
    });
    return view;
  }

  function focusAddress(showRecent = false) {
    if (browserFullscreen || activeTab()?.fullscreen) {
      showAddressInFullscreen = true;
      layout();
    }
    window.webContents.focus();
    window.webContents.send('paper:focus-address', showRecent);
  }

  function selectTab(id, focus = true, tabHandoff) {
    const tab = tabs.get(id);
    if (!tab) return;
    extensionPanels?.close(false);
    const previous = activeTab();
    if (previous?.id !== id) closeFind();
    if (previous?.id !== id && previous?.fullscreen) {
      const page = contents(previous);
      if (page && !page.isDestroyed()) {
        page.executeJavaScript('if (document.fullscreenElement) document.exitFullscreen()').catch(() => {});
      }
    }
    if (previous && previous.id !== id) previous.lastActive = Date.now();
    activeId = id;
    panel = settingsRoute()?.section || '';
    clearSuggestions();
    if (tab.deferred) load(tab, tab.url, false, tab.source);
    showActivePage();
    publish(tabHandoff);
    if (focus) focusSelectedTab();
  }

  function focusSelectedTab() {
    const tab = activeTab();
    if (panel) settingsView.webContents.focus();
    else if (tab.view && !tab.error) contents(tab).focus();
    else focusAddress();
  }

  function addTab(url, activate = true, defer = false) {
    const tab = { id: nextId++, title: 'New tab', url: '', error: '', loading: false, blocked: 0, lastActive: Date.now(),
      committed: false, navigation: 0, addressRevision: 0 };
    tabs.set(tab.id, tab);
    const route = parseSettingsURL(url);
    if (route && (!privateMode || privateSections.has(route.section))) setSection(tab, route.key || route.section);
    if (url && !route && (defer || activate)) {
      tab.deferred = true;
      tab.url = url;
      tab.title = new URL(url).hostname;
    } else if (url && !route) load(tab, url, false);
    if (activate) selectTab(tab.id);
    return tab;
  }

  function tabNavigation(tab) {
    if (tab.source || tab.documentURL || tab.error || tab.hasSubmission || !webURL(tab.url)) return;
    const page = contents(tab);
    const live = page && !page.isDestroyed() && page.navigationHistory;
    const entries = live ? live.getAllEntries() : tab.history?.entries;
    const index = live ? live.getActiveIndex() : tab.history?.index;
    if (entries?.[index]?.url !== tab.url || entries.some(item => !webURL(item.url))) return;
    // A recently closed tab must not carry form state or a POST body into another renderer.
    return { index, entries: entries.map(({ url, title }) => ({ url, title })), scroll: tab.scroll };
  }

  function updateKey() {
    return JSON.stringify([activeId, ...[...tabs.values()].map(tab => [
      tab.id, tab.navigation, tab.url, tab.sections?.[tab.sectionIndex], tab.muted, tab.source,
    ])]);
  }

  async function updateSnapshot(budget) {
    if (privateMode || closing) throw new Error('This window cannot be saved.');
    const ordered = [...tabs.values()];
    const selected = activeTab();
    const snapshot = { activeIndex: ordered.indexOf(selected),
      bounds: window.getNormalBounds(), maximized: window.isMaximized() || (window.isMinimized() && maximized),
      minimized: window.isMinimized(),
      fullscreen: browserFullscreen, focused: window.isFocused() ? Date.now() : lastFocus,
      tabs: ordered.map(tab => settingsRoute(tab)?.url || webURL(tab.url)?.href || '') };
    snapshot.states = await Promise.all(ordered.map(async tab => {
      if (tab.sections) {
        const page = settingsView?.webContents;
        let scroll = 0;
        if (tab === selected && page && !page.isDestroyed() && !page.isLoading()) {
          const position = page.executeJavaScript('document.getElementById("settings-content")?.scrollTop');
          scroll = await Promise.race([position.catch(() => 0), new Promise(resolve => setTimeout(resolve, 850, 0))]);
        }
        return { sections: tab.sections, sectionIndex: tab.sectionIndex, scroll,
          returnTo: ordered.findIndex(item => item.id === tab.returnTo), reusedStartPage: tab.reusedStartPage };
      }
      if (tab.documentURL && tab.url === tab.documentURL) {
        const bytes = services.documents.snapshot(browsing, tab.documentURL);
        if (!bytes || (budget.remaining -= bytes.length) < 0) {
          throw new Error('Close large document tabs before updating Paper.');
        }
        return { document: bytes.toString('base64'), title: tab.documentTitle };
      }
      if (!webURL(tab.url)) return {};
      if (tab.url.length > 16384) throw new Error('The update session is too large.');
      if (tab.source) return { source: true, title: tab.title };
      const history = tabNavigation(tab);
      if (history) delete history.scroll;
      const frames = tab.updateFrames?.slice() ?? await captureFrames(contents(tab), tab.url);
      if (!frames.some(frame => frame.main) && tab.scroll && !tab.view) {
        frames.push({ main: true, address: tab.url, scroll: tab.scroll });
      }
      return { title: tab.title, muted: tab.muted, history, frames };
    }));
    return snapshot;
  }

  function restoreUpdateTab(tab, saved, selected) {
    if (tab.sections) {
      if (Array.isArray(saved.sections) && saved.sections.every(key => settingsPage(key)) &&
          saved.sections[saved.sectionIndex] === tab.sections[0]) {
        tab.sections = saved.sections;
        tab.sectionIndex = saved.sectionIndex;
        tab.returnTo = [...tabs.keys()][saved.returnTo];
        tab.reusedStartPage = saved.reusedStartPage;
        if (selected && saved.scroll > 0) tab.settingsScroll = saved.scroll;
      }
      return;
    }
    if (saved.document) {
      tab.url = tab.documentURL = services.documents.add(browsing, Buffer.from(saved.document, 'base64'));
      tab.documentTitle = saved.title;
      tab.deferred = true;
    }
    if (!tab.deferred) return;
    if (saved.title) tab.title = saved.title;
    tab.source = Boolean(saved.source);
    tab.muted = Boolean(saved.muted);
    if (saved.history) tab.history = saved.history;
    tab.updateFrames = saved.frames;
    // A playing tab must start even when Settings or another tab was selected.
    if (selected || saved.frames?.some(frame => frame.players?.some(item => item.playing))) {
      load(tab, tab.url, false, tab.source);
    }
  }

  function reopenTab() {
    if (clearing || !closedTabs.length) return;
    const { url, index, source, history, document } = closedTabs.shift();
    const before = [...tabs.keys()][index];
    // Insert before loading so the first published frame already has the final order and selection.
    const tab = addTab(document ? undefined : url, false, true);
    if (document) {
      tab.documentURL = services.documents.add(browsing, document.bytes);
      tab.documentTitle = document.title;
      tab.url = tab.documentURL;
      tab.deferred = true;
    }
    if (source) tab.source = true;
    if (history) tab.history = history;
    if (before !== undefined) reorderTabs({ id: tab.id, before }, false);
    selectTab(tab.id);
  }

  function requestTabClose(tab) {
    const page = contents(tab);
    if (tab.closePending) return;
    tab.closePending = true;
    const history = tabNavigation(tab);
    const id = tab.id;
    const finish = () => {
      if (tabs.get(id) !== tab) return;
      guests.delete(pageId);
      tab.detach();
      delete tab.view;
      closeTab(id, { confirmed: true, history });
    };
    const pageId = page.id;
    const stay = () => {
      page.off('destroyed', finish);
      tab.closePending = false;
      if (closing || tabs.get(id) !== tab) return;
      selectTab(id);
      const revision = tab.navigation;
      void dialogs.show({ title: 'Leave this page?', message: 'Changes you made may not be saved.',
        buttons: ['Stay', 'Leave'], cancelId: 0 }).then(({ response }) => {
        if (response === 1 && tabs.get(id) === tab && revision === tab.navigation) closeTab(id, { confirmed: true });
      });
    };
    page.once('will-prevent-unload', stay);
    page.once('destroyed', finish);
    page.close({ waitForBeforeUnload: true });
  }

  function closeTab(id, { replace = true, redraw = true, index, confirmed = false, history } = {}) {
    const tab = tabs.get(id);
    if (!tab) return;
    if (replace && !confirmed && !clearing && tab.view && tab.interacted && !contents(tab).isDestroyed()) {
      requestTabClose(tab);
      return;
    }
    if (tabCard.current?.id === id) tabCard.hide();
    clearLoginAttempt(tab);
    if (replace && tabs.size === 1) {
      window.close();
      return;
    }
    const order = id === activeId && replace ? [...tabs.keys()] : null;
    if (order) index = order.indexOf(id);
    const preview = tab.documentURL && tab.documentURL === tab.url;
    if (replace && !clearing && (!tab.url || webURL(tab.url) || preview)) {
      index ??= [...tabs.keys()].indexOf(id);
      if (!preview && !privateMode && tab.url && !tab.source) services.taskbar?.remember({ tabs: [tab.url] });
      const bytes = preview && services.documents.take(browsing, tab.documentURL);
      if (!preview || bytes) closedTabs.unshift({ url: settingsRoute(tab)?.url || tab.url, index, source: tab.source,
        history: history || tabNavigation(tab), document: bytes && { bytes, title: tab.documentTitle } });
      closedTabs.length = Math.min(closedTabs.length, 30);
      // Keep at most one PDF_LIMIT of closed documents. Drop the oldest previews first.
      let retained = 0;
      for (const entry of closedTabs.slice()) {
        if (!entry.document) continue;
        if (retained + entry.document.bytes.length > PDF_LIMIT) closedTabs.splice(closedTabs.indexOf(entry), 1);
        else retained += entry.document.bytes.length;
      }
    }
    tabs.delete(id);
    if (tab.documentURL) services.documents.remove(tab.documentURL);

    if (order) {
      const next = tabs.has(tab.returnTo) ? tab.returnTo : order[index + 1] || order[index - 1];
      selectTab(next);
    }
    if (tab.view) {
      const page = contents(tab);
      guests.delete(page.id);
      tab.detach();
      page.close({ waitForBeforeUnload: false });
    }
    if (!order && redraw) publish();
  }

  function releaseInactiveTabs(now = Date.now()) {
    if (privateMode || !settings.memorySaver || closing || clearing || savingPage || tabWindowDrag) return;
    for (const tab of tabs.values()) {
      if (tab.closePending || tab.id === activeId || now - tab.lastActive < 30 * 60_000 || tab.suspending || !tab.committed ||
          tab.error || tab.loading || tab.source || tab.documentURL || !webURL(tab.url) || tab.edited || tab.loginAttempt ||
          tab.hasSubmission || tab.popupCount || tab.downloadCount || tab.mediaAccess || tab.playing || tab.audio?.active ||
          tab.fullscreen || tab.muted) continue;
      const page = contents(tab);
      if (!page || page.isDestroyed() || page.isDevToolsOpened() || page.isBeingCaptured() || page.isCurrentlyAudible() ||
          page.isLoading() || page.getURL() !== tab.url) continue;
      const history = page.navigationHistory;
      const entries = history.getAllEntries();
      const index = history.getActiveIndex();
      if (entries[index]?.url !== tab.url || entries.some(entry => !webURL(entry.url))) continue;
      // Keep navigation state only in memory. Let a page with an unload warning veto suspension.
      const id = page.id;
      const cancel = () => {
        tab.suspending = false;
        tab.edited = true;
        page.off('destroyed', suspended);
      };
      const suspended = () => {
        tab.suspending = false;
        if (guests.get(id) !== tab) return;
        guests.delete(id);
        tab.detach();
        delete tab.detach;
        delete tab.blockedRequest;
        delete tab.isForeground;
        delete tab.zoomFromWheel;
        delete tab.owner;
        delete tab.showDialog;
        delete tab.fail;
        delete tab.view;
        delete tab.passwordDocument;
        delete tab.previousPasswordDocument;
        tab.history = { entries, index };
        tab.committed = false;
        tab.deferred = true;
        if (tab.id === activeId && !closing) selectTab(activeId);
      };
      tab.suspending = true;
      page.once('will-prevent-unload', cancel);
      page.once('destroyed', suspended);
      page.close({ waitForBeforeUnload: true });
    }
  }

  function closeBackgroundTabs() {
    // Only the active tab can precede a remaining tab as we close from left to right.
    let index = 0;
    for (const id of tabs.keys()) {
      if (id === activeId) index++;
      else closeTab(id, { redraw: false, index });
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
    clearLoginAttempt(tab);
    if (tabs.get(tab.id) !== tab || (tab.url && tab.url !== url)) return;
    tab.error = services.protection.dangerous(url) ? 'Paper blocked a site on the harmful-site list.' : message;
    tab.loading = false;
    tab.committed = false;
    if (tab.id === activeId) showActivePage();
    publish();
  }

  // A download or a 204 response ends a provisional load without replacing the document.
  function restoreDocument(tab, page) {
    if (tab.committed || tab.error || tab.source || page.isDestroyed() || !tab.lastDocument) return;
    const doc = tab.lastDocument;
    if (page.getURL() !== doc.url) return;
    Object.assign(tab, doc);
    tab.committed = true;
    tab.loading = false;
    tab.addressRevision++;
    delete tab.lastDocument;
    if (tab.id === activeId) showActivePage();
    publish();
  }

  function setNavigation(tab, url, reset = true) {
    const target = webURL(url) || (tab.documentURL === url && URL.parse(url));
    if (!target) return;
    if (tab.id === activeId && tab.url !== target.href) extensionPanels?.close(false);
    if (reset && tab.committed && !tab.source) {
      const { url, siteOrigin, siteDomain, title, blocked, favicon, faviconSource } = tab;
      tab.lastDocument = { url, siteOrigin, siteDomain, title, blocked, favicon, faviconSource };
    } else if (!reset) delete tab.lastDocument;
    tab.url = target.href;
    tab.siteOrigin = target.origin;
    tab.siteDomain = siteKey(target.href);
    tab.error = '';
    tab.committed = !reset;
    if (reset) {
      if (tab.id === activeId) clearSuggestions();
      tab.navigation++;
      tab.blocked = 0;
      tab.title = tab.source ? 'Source · ' + target.hostname : tab.documentURL === url ? tab.documentTitle : target.hostname;
      tab.faviconSource = undefined;
      tab.favicon = tab.source ? undefined : favicons.get(target.origin) || library.bookmarkIcon(target.origin);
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
    if (!icon || tabs.get(tab.id) !== tab || tab.navigation !== navigation || tab.faviconSource !== source || tab.error) return;
    tab.favicon = icon;
    const revision = library.favoritesRevision;
    try {
      library.rememberIcon(new URL(url).origin, icon);
    } catch {
      // A local favorites write failure does not affect the page icon.
    }
    if (revision !== library.favoritesRevision) services.publishAll();
    else publish();
  }

  function updateHistory(operation) {
    const revision = library.revision;
    const favorites = library.favoritesRevision;
    try { operation(); } catch { return; }
    if (favorites !== library.favoritesRevision) services.publishAll();
    else if (revision !== library.revision) {
      for (const entry of services.allWindows()) entry.refreshHistory();
    }
  }

  function createView(tab, existingView, webContents) {
    const view = existingView || new WebContentsView({
      ...(webContents && { webContents }),
      // Let Electron run the wheel preload in iframes under the same sandbox and context isolation.
      webPreferences: { ...tabSettings, nodeIntegrationInSubFrames: true, session: browsing, plugins: true,
        devTools: !privateMode, ...(!privateMode && { preload: path.join(__dirname, 'password-forms.cjs') }) },
    });
    const page = view.webContents;
    page.setZoomMode('isolated');
    const listeners = [];
    function on(event, listener) {
      listeners.push([event, listener]);
      page.on(event, listener);
    }
    guests.set(page.id, tab);
    tab.blockedRequest = () => {
      tab.blocked++;
      if (tab.id !== activeId || blockUpdate) return;
      blockUpdate = setTimeout(() => { blockUpdate = undefined; publish(); }, 80);
    };
    tab.isForeground = () => Boolean(window && !window.isDestroyed() && tab.id === activeId &&
      tab.committed && !tab.error && !tab.source && !panel && !dialogs.isOpen);
    tab.zoomFromWheel = (steps) => { if (tab.id === activeId && attached === view) zoomFromSurface(steps); };
    tab.settings = settings;
    tab.privateMode = privateMode;
    tab.owner = () => window;
    tab.showDialog = (options) => dialogs.show(options);
    tab.fail = (url, message) => markFailed(tab, url, message);
    installPageWindows(page, tab, on, { ...tabSettings, session: browsing }, (url, foreground, nativePost) => {
      const activate = foreground && tab.id === activeId && !dialogs.isOpen;
      if (!nativePost) return addTab(url, activate);
      const child = addTab(undefined, false);
      child.view = createView(child, undefined, nativePost);
      setNavigation(child, url);
      if (activate) selectTab(child.id);
      return contents(child);
    });
    on('will-frame-navigate', (event) => {
      if (event.isMainFrame && (tab.source || !canNavigate(tab, event.url))) event.preventDefault();
    });
    on('will-redirect', (event) => {
      if (event.isMainFrame && !canNavigate(tab, event.url)) event.preventDefault();
    });
    let requestedOrigin;
    on('did-start-navigation', (event) => {
      if (!event.isMainFrame || event.isSameDocument) return;
      setNavigation(tab, event.url);
      requestedOrigin = !privateMode && !tab.source ? webURL(event.url)?.origin : undefined;
    });
    on('did-redirect-navigation', (event) => {
      if (event.isMainFrame) setNavigation(tab, event.url);
    });
    on('did-navigate', (_event, url, status) => {
      const scale = settings.zoomLevels?.[webURL(url)?.origin] || 1;
      page.setZoomFactor(scale);
      tab.audio.reset();
      setNavigation(tab, url, false);
      delete tab.scroll;
      tab.hasSubmission = Boolean(tab.pendingSubmission);
      delete tab.pendingSubmission;
      tab.mediaAccess = false;
      tab.edited = false;
      tab.interacted = false;
      tab.playing = false;
      if (tab.source) return;
      tab.previousPasswordDocument = tab.passwordDocument;
      tab.passwordDocument = { frame: page.mainFrame, url, navigation: tab.navigation, seen: Date.now() };
      delete tab.visitId;
      tab.responseStatus = status;
      const restored = tab.restored;
      delete tab.restored;
      if (status >= 200 && status < 400 && !privateMode) {
        updateHistory(() => {
          // Keep the first host of a successful same-site redirect, never intermediate tracking hops.
          const redirectedFrom = requestedOrigin && requestedOrigin !== tab.siteOrigin &&
            new URL(requestedOrigin).protocol === new URL(url).protocol &&
            siteKey(requestedOrigin) === tab.siteDomain ? requestedOrigin : undefined;
          tab.visitId = library.visit(url, tab.title, redirectedFrom);
          if (settings.autoFavorites !== false && settings.showFavorites !== false && !customStart()) {
            library.recordOpening(tab, url, { restored, icon: tab.favicon });
          }
        });
      }
    });
    on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) {
        setNavigation(tab, url, false);
        if (!privateMode && !tab.source && webURL(url)) {
          updateHistory(() => {
            tab.visitId = library.visit(url, page.getTitle() || tab.title);
            if (settings.autoFavorites !== false && settings.showFavorites !== false && !customStart() &&
                tab.responseStatus >= 200 && tab.responseStatus < 400) {
              library.recordOpening(tab, url, { sameDocument: true });
            }
          });
        }
      }
    });
    on('dom-ready', () => {
      const url = page.getURL();
      if (tab.source || url !== tab.url || settings.siteExceptions.has(siteKey(url))) return;
      const { styles } = getPageFilters(services.engine(), url);
      const hidden = settings.hiddenElements?.[webURL(url)?.hostname] || [];
      const custom = hidden.length ? hidden.join(',') + '{display:none!important}' : '';
      if (styles || custom) page.insertCSS(styles + '\n' + custom, { cssOrigin: 'user' }).catch(() => {});
    });
    on('did-start-loading', () => {
      tab.loading = true;
      publish();
    });
    on('did-stop-loading', () => {
      tab.loading = false;
      if (!tab.committed && !tab.error && tab.lastDocument) {
        restoreDocument(tab, page);
        if (tab.committed) return;
      }
      if (tab.committed && !tab.source && !tab.documentURL && page.getURL() === tab.url) {
        tab.title = page.getTitle().trim().slice(0, 256) || tab.title;
      }
      if (!tab.source && !tab.favicon) refreshTabFavicon(tab);
      if (!privateMode && !tab.source && tab.committed && webURL(tab.url)) {
        updateHistory(() => library.updateTitle(tab.visitId, tab.url, tab.title));
      }
      publish();
      if (!tab.source) checkSubmittedLogin(tab);
    });
    on('will-prevent-unload', () => {
      if (!tab.closePending && !tab.suspending) restoreDocument(tab, page);
    });
    on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (isMainFrame && code === -3 && tab.url === url && !page.isLoadingMainFrame()) restoreDocument(tab, page);
      if (isMainFrame && code !== -3) markFailed(tab, url, errorMessage(description));
    });
    on('render-process-gone', () => {
      tab.audio.reset();
      markFailed(tab, tab.url, 'This tab stopped responding.');
    });
    on('page-title-updated', (_event, title) => {
      const name = title?.trim().slice(0, 256);
      if (tab.source || !name || name === tab.title) return;
      tab.title = name;
      if (tab.committed && !privateMode) updateHistory(() => library.updateTitle(tab.visitId, tab.url, name));
      publish();
    });
    on('page-favicon-updated', (_event, icons) => { if (!tab.source) refreshTabFavicon(tab, icons); });
    tab.audio ??= new TabAudio();
    tab.audio.changed = publish;
    on('ipc-message', (event, channel, playing) => {
      if (channel !== 'paper:audio-playback' || typeof playing !== 'boolean') return;
      const frame = event.senderFrame;
      if (frame && !frame.detached && frame.top === page.mainFrame) tab.audio.playback(frame, playing);
    });
    on('audio-state-changed', ({ audible }) => tab.audio.sound(audible, tab.playing));
    on('media-started-playing', () => { tab.playing = true; });
    on('media-paused', () => {
      tab.playing = false;
      tab.lastActive = Date.now();
      tab.audio.paused();
    });
    on('found-in-page', (_event, result) => {
      if (find?.request === result.requestId && tab.id === activeId) window.webContents.send('paper:find-result', result);
    });
    on('focus', () => {
      if (tab.id === activeId && attached === tab.view) dismissSearchSuggestions();
    });
    on('before-mouse-event', (_event, mouse) => {
      if (mouse.type === 'mouseDown') tab.interacted = true;
      if (mouse.type === 'mouseDown' && tab.id === activeId && attached === tab.view) dismissSearchSuggestions();
    });
    on('zoom-changed', (_event, direction) => tab.zoomFromWheel(direction === 'in' ? 1 : -1));
    on('enter-html-full-screen', () => {
      clearSuggestions();
      tab.fullscreen = true;
      layout();
    });
    on('leave-html-full-screen', () => {
      tab.fullscreen = false;
      showAddressInFullscreen = false;
      layout();
    });
    if (!privateMode) on('devtools-opened', () => applyDevToolsDefaults(page));
    on('context-menu', (_event, params) => pageMenu(tab, params));
    const removeShortcuts = installShortcuts(page, tab);
    tab.detach = (moving = false) => {
      if (!moving) {
        tab.audio.reset();
        delete tab.audio;
      }
      for (const [event, listener] of listeners) page.off(event, listener);
      removeShortcuts();
    };
    if (!existingView) observePageCertificate(page, () => tab.url);
    return view;
  }

  function load(tab, url, focus = true, source = false) {
    if (!tab || !canNavigate(tab, url) || clearing) return;
    clearLoginAttempt(tab);
    if (tab.sections) {
      delete tab.sections;
      delete tab.sectionIndex;
      delete tab.returnTo;
      delete tab.reusedStartPage;
      if (tab.id === activeId) panel = '';
    }
    if (focus && tab.id === activeId) tab.addressRevision++;
    tab.source = source;
    delete tab.deferred;
    tab.view ??= createView(tab);
    setNavigation(tab, url);
    const page = contents(tab);
    if (tab.muted) page.setAudioMuted(true);
    if (tab.updateFrames) {
      if (tab.view !== attached) sizePage(tab.view);
      restoreFrames(page, url, tab.updateFrames);
      delete tab.updateFrames;
    }
    const history = tab.history;
    delete tab.history;
    const restore = history && history.entries[history.index].url === url && !source;
    if (restore && history.scroll) {
      page.once('did-finish-load', () => {
        if (page.getURL() === url) page.send('paper:restore-scroll', history.scroll);
      });
    }
    const loading = restore ? page.navigationHistory.restore({ index: history.index, entries: history.entries })
      : page.loadURL(source ? 'view-source:' + url : url);
    loading.catch((error) => {
      if (error.code !== 'ERR_ABORTED') markFailed(tab, url, errorMessage(error.code || ''));
      else if (tab.url === url && tabs.get(tab.id) === tab && !page.isDestroyed() && !page.isLoadingMainFrame()) {
        restoreDocument(tab, page);
      }
    });
    if (focus && tab.id === activeId) page.focus();
  }

  function pageFileActions(tab, imageItems = []) {
    const available = Boolean(!panel && tab?.committed && !tab.error && contents(tab));
    const sameTab = (action) => () => { if (tab === activeTab()) perform(action); };
    return [
      { label: 'Save webpage', accelerator: 'CmdOrCtrl+S', enabled: isWebPage(tab), click: sameTab('save-page') },
      ...imageItems,
      { label: 'Print', accelerator: 'CmdOrCtrl+P', enabled: available, click: sameTab('print') },
      { label: 'Print preview', enabled: available, click: sameTab('print-preview') },
      { label: 'Save as PDF', enabled: available, click: sameTab('save-pdf') },
      { label: 'View page source', accelerator: 'CmdOrCtrl+U', enabled: isWebPage(tab), click: sameTab('view-source') },
    ];
  }

  function applyDevToolsDefaults(page) {
    // Electron undocks right-side DevTools at startup when the window has a title bar overlay.
    // Start docked, then move the frontend beside the webpage, below Paper's toolbar.
    const frontend = page.devToolsWebContents;
    if (!frontend || !frontend.getURL().startsWith('devtools://devtools/bundled/devtools_app.html?')) return;
    void frontend.executeJavaScript(`(async () => {
      // The bundled frontend handles keys itself while a DevTools panel has focus.
      window.addEventListener('keydown', event => {
        if (event.key !== 'F12' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) globalThis.InspectorFrontendHost.closeWindow();
      }, true);
      const [common, ui] = await Promise.all([
        import('devtools://devtools/bundled/core/common/common.js'),
        import('devtools://devtools/bundled/ui/legacy/legacy.js'),
      ]);
      ui.DockController.DockController.instance().setDockSide('right');
      const preferences = await new Promise(resolve => globalThis.InspectorFrontendHost.getPreferences(resolve));
      const theme = common.Settings.Settings.instance().moduleSetting('ui-theme');
      // Reapply the saved theme because the frontend can reopen with the host's colors.
      theme.set(Object.hasOwn(preferences, 'ui-theme') ? theme.get() : 'dark');
    })()`).catch(() => {});
  }

  function pageMenu(tab, params) {
    const { x, y, linkURL, selectionText, isEditable, formControlType } = params;
    const page = contents(tab);
    if (tab !== activeTab() || panel || !page || page.isDestroyed() || closing) return;
    const link = webURL(linkURL)?.href;
    const items = [];
    const imageItems = [];
    const image = imageActions(params);
    if (image) {
      const navigation = tab.navigation;
      const valid = () => !closing && tab === activeTab() && navigation === tab.navigation && !page.isDestroyed();
      const options = { page, source: image, x, y, decoderPreferences: { ...tabSettings, session: iconSession },
        dangerous: url => services.protection.dangerous(url) };
      items.push({ label: 'Open image in new tab', click: async () => {
        if (!valid()) return;
        const url = webURL(image.url);
        if (url) return addTab(url.href, false);
        // Never navigate to page-supplied data or blob documents. Only expose rendered pixels.
        try {
          const png = await renderImage(options);
          if (valid()) openDocumentTab(services.documents.add(browsing, png), 'image.png', false);
        } catch { if (valid()) notice('Paper couldn’t open this image.'); }
      } });
      if (!link) items.push({ type: 'separator' });
      const save = async format => {
        if (!valid()) return;
        try {
          const saved = await saveImage({ ...options, window, format });
          if (saved && !closing) notice('Image saved');
        } catch { if (!closing) notice('Paper couldn’t save this image in that format.'); }
      };
      imageItems.push({ label: image.convert ? 'Save image as' : 'Save image as…', click: () => save() });
      if (image.convert) imageItems.push({ label: 'Convert image as', formats: ['png', 'jpg'].map(format => ({
        label: format.toUpperCase(), click: () => save(format),
      })) });
    }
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
    if (isEditable && !privateMode && passwordPage()) {
      if (formControlType === 'input-password') items.push({ label: 'Generate password', click: () => perform('generate-password') });
      items.push({ label: 'Fill saved details', click: () => perform('fill-profile') });
    }
    items.push({ type: 'separator' }, ...pageFileActions(tab, imageItems));
    const canHide = isWebPage(tab) && !settings.siteExceptions.has(siteKey(tab.url));
    if (canHide || !privateMode) items.push({ type: 'separator' });
    if (canHide) items.push({ label: 'Hide an element', click: () => {
      if (activeTab() === tab) perform('hide-element');
    } });
    if (!privateMode) items.push({ label: 'Inspect', click: () => {
      if (activeTab() !== tab || page.isDestroyed()) return;
      if (!page.isDevToolsOpened()) page.openDevTools({ mode: 'bottom' });
      page.inspectElement(Math.round(x), Math.round(y));
    } });
    if (image) {
      const editLabels = { cut: 'Cut', copy: 'Copy', paste: 'Paste', selectAll: 'Select all' };
      for (const item of items) {
        if (!item.role) continue;
        const role = item.role;
        item.label = editLabels[role];
        item.enabled = params.editFlags?.['can' + role[0].toUpperCase() + role.slice(1)] !== false;
        item.click = () => { if (!page.isDestroyed()) page[role](); };
      }
      const bounds = tab.view.getBounds();
      showMenu(items, { x: x + bounds.x, y: y + bounds.y }, null);
    } else nativeMenu(items);
  }

  function closeFind() {
    if (!find) return;
    contents(activeTab())?.stopFindInPage('clearSelection');
    find = undefined;
    layout();
  }

  function searchPage(text, direction) {
    const page = contents(activeTab());
    if (!find || !page || typeof text !== 'string' || text.length > 4096) return;
    if (!text) { page.stopFindInPage('clearSelection'); return; }
    const continuing = Boolean(direction && find.text === text);
    find.text = text;
    find.request = page.findInPage(text, { forward: direction !== 'previous', findNext: !continuing });
  }

  function zoomKey(tab) {
    if (!tab) return;
    if (settingsRoute(tab)) return SETTINGS_PAGE_ZOOM;
    if (tab.error) return ERROR_PAGE_ZOOM;
    if (tab.committed) return webURL(tab.url)?.origin;
  }

  function zoomState(tab) {
    const key = zoomKey(tab);
    if (key) return { tabId: tab.id, navigation: tab.navigation, key,
      percent: Math.round((settings.zoomLevels?.[key] || 1) * 100) };
  }

  function zoomFromSurface(steps) {
    const fromZoomPanel = Boolean(dialogs.current?.zoom);
    if (dialogs.isOpen && !fromZoomPanel) return;
    const tab = activeTab();
    setZoom(tab, steps, true);
    if (fromZoomPanel && zoomState(tab)?.percent === 100) (attached?.webContents || window.webContents).focus();
  }

  function setZoom(tab, steps, quiet = false) {
    const zoom = zoomState(tab);
    if (!zoom) return;
    const percent = steps === 0 ? 100 : Math.max(MIN_ZOOM_PERCENT, Math.min(MAX_ZOOM_PERCENT, zoom.percent + steps * 10));
    if (percent === zoom.percent) return;
    const scale = percent / 100;
    if (webURL(zoom.key)) {
      for (const candidate of guests.values()) {
        if (candidate.settings === settings && candidate.committed && webURL(candidate.url)?.origin === zoom.key) {
          const targetPage = contents(candidate);
          if (targetPage && !targetPage.isDestroyed()) targetPage.setZoomFactor(scale);
        }
      }
    }
    const levels = settings.zoomLevels ||= {};
    if (percent === 100) delete levels[zoom.key];
    else levels[zoom.key] = scale;
    saveSettings(settingsPath, settings);
    for (const browser of services.allWindows()) if (browser.settings === settings) browser.refreshZoom(zoom.key);
    if (!quiet || tab.fullscreen || browserFullscreen) notice(`${percent}% zoom`);
  }

  function zoomMenu(tab, position) {
    const zoom = zoomState(tab);
    if (!zoom || zoom.percent === 100) return;
    const right = Number.isFinite(position?.right) ? Math.round(position.right) : 8;
    void dialogs.show({
      title: 'Page zoom', toolbarButton: 'page-zoom', zoom, right, pointer: position?.pointer === true,
      buttons: ['Zoom out', 'Zoom in', 'Reset', 'Close'], cancelId: 3,
      minPercent: MIN_ZOOM_PERCENT, maxPercent: MAX_ZOOM_PERCENT,
      onMenuAction(response) {
        if (response === 3) return false;
        if (tab === activeTab() && zoom.navigation === tab.navigation && zoom.key === zoomKey(tab)) {
          setZoom(tab, [-1, 1, 0][response], true);
          if (zoomState(tab)?.percent === 100) (attached?.webContents || window.webContents).focus();
        }
        return true;
      },
    });
  }

  function muteTab(id) {
    const tab = tabs.get(id);
    if (!tab?.view) return;
    tab.muted = !tab.muted;
    contents(tab).setAudioMuted(tab.muted);
    publish();
  }

  function reorderTabs({ id, before } = {}, announce = true) {
    if (id === before || !tabs.has(id) || (before !== null && !tabs.has(before))) return;
    const order = [...tabs.keys()];
    if ((order[order.indexOf(id) + 1] ?? null) === before) return;
    const tab = tabs.get(id);
    const entries = [...tabs].filter(([key]) => key !== id);
    const index = before === null ? entries.length : entries.findIndex(([key]) => key === before);
    entries.splice(index, 0, [id, tab]);
    tabs.clear();
    for (const [key, entry] of entries) tabs.set(key, entry);
    if (announce) publish();
  }

  function shiftTab(offset) {
    const order = [...tabs.keys()];
    const index = order.indexOf(activeId);
    if (!order[index + offset]) return;
    reorderTabs({ id: activeId, before: order[index + (offset < 0 ? -1 : 2)] ?? null });
  }

  function duplicateTab(tab) {
    if (tab.source) return openSource(tab.url);
    if (tab.documentURL === tab.url) {
      const copy = services.documents.duplicate(browsing, tab.documentURL);
      if (copy) return openDocumentTab(copy, tab.documentTitle);
    }
    const copy = addTab(settingsRoute(tab)?.url || webURL(tab.url)?.href, false, true);
    copy.history = tabNavigation(tab);
    selectTab(copy.id);
    return copy;
  }

  function tabMenu(id) {
    const tab = tabs.get(id);
    if (!tab) return;
    const url = webURL(tab.url)?.href;
    const otherWindows = services.allWindows().filter((entry) => entry !== api && !entry.privateMode);
    nativeMenu([
      { label: 'Duplicate tab', click: () => duplicateTab(tab) },
      { label: tab.muted ? 'Unmute tab' : 'Mute tab', enabled: Boolean(tab.view), click: () => muteTab(id) },
      { label: 'Move tab to window', enabled: !privateMode && Boolean(url), submenu: [
        { label: 'New window', click: () => moveTab(id) },
        ...otherWindows.map((entry) => ({ literal: true, label: entry.activeTab() ? displayTitle(entry.activeTab()) : 'Paper', click: () => moveTab(id, entry) })),
      ] },
      { type: 'separator' },
      { label: 'Close other tabs', enabled: tabs.size > 1, click: () => {
        selectTab(id);
        closeBackgroundTabs();
      } },
      { label: 'Close tab', click: () => closeTab(id) },
    ]);
  }

  async function moveTab(id, destination) {
    const tab = tabs.get(id);
    if (privateMode || !tab || !webURL(tab.url) || tab.fullscreen) return;
    const target = destination || await services.open({ hidden: true });
    if (!transferTab(tab, target, !destination, true)) {
      if (!destination && target && !target.window.isDestroyed()) target.window.close();
      return;
    }
    if (!destination) target.window.show();
    target.window.focus();
    if (!tabs.size) window.close();
  }

  function transferTab(tab, target, replaceBlank, focus, before = null, tabHandoff) {
    if (closing || tab.closePending || tab.suspending || !target || target === api || target.window.isDestroyed() || target.browsing !== browsing ||
        tabs.get(tab.id) !== tab || tab.fullscreen) return false;
    const id = tab.id;
    if (id === activeId) {
      const order = [...tabs.keys()];
      const index = order.indexOf(id);
      const next = order[index + 1] || order[index - 1];
      if (next) selectTab(next, false);
      else {
        closeFind();
        if (attached) window.contentView.removeChildView(attached);
        attached = undefined;
      }
    }
    tab.detach?.(true);
    tabs.delete(id);
    target.accept(tab, replaceBlank, focus, before, tabHandoff);
    if (tabs.size) publish();
    return true;
  }

  function findTabDropTarget(drag, point) {
    const entries = services.allWindows().toReversed().filter((entry) =>
      entry !== drag.source && entry !== drag.floating && entry.browsing === browsing);
    entries.sort((a, b) => Number(b.window.isFocused()) - Number(a.window.isFocused()));
    for (const entry of entries) {
      const x = entry.tabDropPoint(point);
      if (x !== undefined) return { entry, x };
    }
  }

  async function attachDraggedTab(drag, { entry, x }) {
    drag.joining = true;
    try {
      const before = await entry.window.webContents.executeJavaScript('tabDropSlot(' + x + ')');
      if (tabWindowDrag !== drag || (drag.released && !drag.focus)) return;
      const point = drag.releasePoint || screen.getCursorScreenPoint();
      const currentX = entry.tabDropPoint(point);
      if (currentX === undefined) return;
      const floating = drag.floating.window;
      const bounds = entry.window.getContentBounds();
      const from = drag.mouse && drag.source === drag.floating ? floating.getContentBounds() :
        { x: point.x - drag.offset.x, y: point.y - drag.offset.y };
      const handoff = { x: currentX, grabX: drag.offset.x, left: from.x - bounds.x, top: from.y - bounds.y };
      if (!drag.source.transferDraggedTab(drag.tab, entry, before, handoff)) return;
      drag.source.setDraggedTabPosition(null);
      drag.source = entry;
      drag.lastStripX = currentX;
      if (floating.isVisible()) await entry.waitForTabFrame(drag.tab.id);
      if (tabWindowDrag !== drag) return;
      if (entry.window.isDestroyed()) {
        void finishTabWindowDrag(drag.id, false);
        return;
      }
      if (!floating.isDestroyed()) floating.hide();
      entry.window.moveTop();
    } catch {
      // The destination may have closed while its tab strip was being read.
    } finally {
      drag.joining = false;
      if (drag.released && tabWindowDrag === drag) finishTabWindowDrag(drag.id, drag.focus);
    }
  }

  async function finishTabWindowDrag(id, focus) {
    const drag = tabWindowDrag;
    if (!drag || drag.id !== id) return;
    drag.released = true;
    drag.focus = focus;
    if (focus) drag.releasePoint ??= screen.getCursorScreenPoint();
    clearInterval(drag.timer);
    if (!drag.floating || drag.joining || drag.nativeMoving) return;
    if (focus && drag.source === drag.floating && !drag.releaseJoinTried) {
      drag.releaseJoinTried = true;
      const hit = findTabDropTarget(drag, drag.releasePoint);
      if (hit) return attachDraggedTab(drag, hit);
    }
    tabWindowDrag = undefined;
    if (!window.isDestroyed()) window.webContents.send('paper:tab-window-drag-ended');
    if (drag.source === drag.floating) {
      if (focus && !drag.floating.window.isDestroyed()) drag.floating.window.focus();
      return;
    }
    const destination = drag.source;
    if (!destination.window.isDestroyed()) {
      const before = await destination.window.webContents.executeJavaScript('tabMotion.endExternalDrag(' + drag.tab.id + ')').catch(() => undefined);
      destination.completeDraggedTab(drag.tab, focus, before);
    }
    if (!drag.floating.window.isDestroyed()) drag.floating.window.close();
  }

  function followTabWindow(drag, useNativeMove = true) {
    const { floating, offset } = drag;
    const target = floating.window;
    const follow = () => {
      if (drag.released || target.isDestroyed() || drag.source.window.isDestroyed()) {
        void finishTabWindowDrag(drag.id, drag.focus);
        return;
      }
      const point = screen.getCursorScreenPoint();
      const released = drag.mouse && !drag.mouse.primaryDown();
      if (drag.mouse?.escapeDown()) {
        void finishTabWindowDrag(drag.id, false);
        return;
      }
      if (drag.source !== floating) {
        const x = drag.source.tabDropPoint(point, true);
        if (x !== undefined) {
          if (x !== drag.lastStripX) {
            drag.lastStripX = x;
            drag.source.setDraggedTabPosition({ id: drag.tab.id, x, grabX: offset.x });
          }
          if (released) void finishTabWindowDrag(drag.id, true);
          return;
        }
      }
      const hit = findTabDropTarget(drag, point);
      if (hit) {
        if (!drag.joining) void attachDraggedTab(drag, hit);
        if (released) void finishTabWindowDrag(drag.id, true);
        return;
      }
      if (drag.joining) {
        if (released) void finishTabWindowDrag(drag.id, true);
        return;
      }
      const { x, y } = drag.position(point);
      if (drag.source !== floating) {
        if (!drag.source.transferDraggedTab(drag.tab, floating, null)) {
          void finishTabWindowDrag(drag.id, false);
          return;
        }
        drag.source.setDraggedTabPosition(null);
        drag.source = floating;
        useNativeMove = true;
      }
      if (x !== drag.lastX || y !== drag.lastY) {
        target.setPosition(x, y);
        drag.lastX = x;
        drag.lastY = y;
      }
      if (!target.isVisible()) {
        target.showInactive();
        target.moveTop();
      }
      if (released) void finishTabWindowDrag(drag.id, true);
      else if (useNativeMove && drag.mouse) moveTabWindowNatively(drag);
    };
    follow();
    if (tabWindowDrag === drag && !drag.released && !drag.nativeMoving) drag.timer = setInterval(follow, 16);
  }

  function moveTabWindowNatively(drag) {
    const target = drag.floating.window;
    const { mouse } = drag;
    clearInterval(drag.timer);
    drag.nativeMoving = true;
    let entered = false;
    let released = false;
    let joining = false;
    target.hookWindowMessage(WM_ENTERSIZEMOVE, () => { entered = true; });
    target.hookWindowMessage(WM_MOVING, () => {
      if (tabWindowDrag !== drag || joining || services.allWindows().length < 2 || !mouse.primaryDown()) return;
      if (findTabDropTarget(drag, screen.getCursorScreenPoint())) joining = Boolean(mouse.finishMove(target));
    });
    target.hookWindowMessage(WM_EXITSIZEMOVE, () => { released = !mouse.primaryDown(); });
    mouse.move(target, () => {
      if (!target.isDestroyed()) {
        target.unhookWindowMessage(WM_ENTERSIZEMOVE);
        target.unhookWindowMessage(WM_MOVING);
        target.unhookWindowMessage(WM_EXITSIZEMOVE);
      }
      if (tabWindowDrag !== drag) return;
      drag.nativeMoving = false;
      if (drag.released) void finishTabWindowDrag(drag.id, drag.focus);
      else if (joining) followTabWindow(drag);
      else if (!entered && mouse.primaryDown()) followTabWindow(drag, false);
      else void finishTabWindowDrag(drag.id, released);
    });
  }

  function moveSingleTabWindow(drag) {
    if (drag.mouse) return moveTabWindowNatively(drag);
    try {
      if (window.isMaximized()) restoreWindowForDrag(window);
    } catch (error) {
      console.warn('Paper could not restore the window for dragging:', error.message);
      void finishTabWindowDrag(drag.id, false);
      return;
    }
    followTabWindow(drag);
  }

  async function beginTabWindowDrag({ id, grabX, grabY, moveWindow = false } = {}) {
    const tab = tabs.get(id);
    if (tabWindowDrag || !tab || tab.fullscreen || window.isFullScreen() || moveWindow !== (tabs.size === 1) ||
        !Number.isFinite(grabX) || !Number.isFinite(grabY)) {
      window.webContents.send('paper:tab-window-drag-ended');
      return;
    }
    const offset = { x: Math.round(Math.max(0, Math.min(grabX, 200))),
      y: Math.round(Math.max(0, Math.min(grabY, TAB_ROW_HEIGHT))) };
    const position = (point = screen.getCursorScreenPoint()) => {
      const area = screen.getDisplayNearestPoint(point).workArea;
      return { x: point.x - offset.x - (moveWindow ? 0 : tabStripLeft), y: Math.max(area.y, point.y - offset.y), area };
    };
    const mouse = windowsMouse();
    const drag = { id, source: api, tab, offset, position, mouse: mouse?.primaryDown() ? mouse : null };
    tabWindowDrag = drag;
    if (moveWindow) {
      drag.floating = api;
      moveSingleTabWindow(drag);
      return;
    }
    const { x, y, area } = position();
    const { width, height } = window.getNormalBounds();
    const target = await services.open({ hidden: true, privateMode,
      bounds: { x, y, width: Math.min(width, area.width), height: Math.min(height, area.height) },
      ...(privateMode && { sharedPrivate: { browsing, settings } }) });
    if (tabWindowDrag !== drag || tabs.size < 2 || !transferTab(tab, target, true, false)) {
      if (target && !target.window.isDestroyed()) target.window.close();
      if (tabWindowDrag === drag) {
        tabWindowDrag = undefined;
        window.webContents.send('paper:tab-window-drag-ended');
      }
      return;
    }
    drag.source = target;
    drag.floating = target;
    if (drag.released) void finishTabWindowDrag(drag.id, drag.focus);
    else followTabWindow(drag);
  }

  function openDocument(bytes, title) {
    return openDocumentTab(services.documents.add(browsing, bytes, { pdfOnly: true }), title);
  }

  function openDocumentTab(documentURL, title, activate = true) {
    const tab = addTab(undefined, activate);
    tab.documentURL = documentURL;
    tab.documentTitle = title;
    load(tab, tab.documentURL, activate);
  }

  function openSource(url) {
    const tab = addTab();
    load(tab, url, true, true);
  }

  function isWebPage(tab) {
    return Boolean(!panel && tab?.committed && !tab.error && !tab.source && webURL(tab.url));
  }

  async function savePage(tab) {
    if (savingPage || !isWebPage(tab)) return;
    const page = contents(tab);
    const revision = tab.navigation;
    const url = tab.url;
    savingPage = true;
    try {
      const result = await dialog.showSaveDialog(window, {
        title: t('Save webpage'), defaultPath: 'Paper webpage.mhtml',
        filters: [{ name: t('Webpage archive'), extensions: ['mhtml', 'mht'] }],
      });
      if (result.canceled || !result.filePath || closing || page.isDestroyed()) return;
      if (tab.navigation !== revision || tab.url !== url || !tab.committed) {
        notice('The page changed before it could be saved.');
        return;
      }
      await page.savePage(result.filePath, 'MHTML');
      notice('Webpage saved');
    } finally {
      savingPage = false;
    }
  }

  async function pickPDF() {
    const result = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: t('PDF documents'), extensions: ['pdf'] }] });
    if (result.canceled || !result.filePaths[0] || closing) return;
    const file = result.filePaths[0];
    if ((await fs.stat(file)).size > PDF_LIMIT) throw new Error('Choose a PDF under 150 MB.');
    openDocument(await fs.readFile(file), path.basename(file));
  }

  async function exportPDF(preview) {
    const page = contents(activeTab());
    if (!page) return;
    const bytes = await page.printToPDF({ printBackground: true });
    if (closing) return;
    if (preview) return openDocument(bytes, 'Print preview');
    const result = await dialog.showSaveDialog(window, { defaultPath: 'Paper page.pdf', filters: [{ name: t('PDF documents'), extensions: ['pdf'] }] });
    if (!result.canceled && result.filePath) await fs.writeFile(result.filePath, bytes);
  }

  async function pictureInPicture() {
    const page = contents(activeTab());
    if (!page) return;
    const opened = await page.executeJavaScript(`(async () => {
      if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return true; }
      const video = [...document.querySelectorAll('video')].filter((item) => item.readyState > 0)
        .sort((a, b) => Number(a.paused) - Number(b.paused))[0];
      if (!video) return false;
      await video.requestPictureInPicture();
      return true;
    })()`, true).catch(() => false);
    if (!opened) notice('This page has no video available for picture-in-picture.');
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
    services.publishAll();
  }

  function protectionMenuState(tab) {
    const hostname = !panel && !tab?.source && webURL(tab?.url)?.hostname || '';
    const site = hostname ? siteKey(tab.url) : '';
    const enabled = !settings.siteExceptions.has(site);
    return {
      tabId: tab?.id, hostname, site, enabled, blocked: tab?.blocked || 0,
      canRestore: Boolean(hostname && settings.hiddenElements?.[hostname]?.length),
    };
  }

  function blockerMenu(position) {
    const tab = activeTab();
    const protection = protectionMenuState(tab);
    const right = Number.isFinite(position) ? Math.max(8, Math.round(position)) : 8;
    const currentSite = () => !closing && tab === activeTab() &&
      protectionMenuState(tab).hostname === protection.hostname;
    void dialogs.show({
      title: 'Paper protection', toolbarButton: 'protection', protection, right, buttons: ['', '', ''], cancelId: 2,
      onMenuAction: (response) => {
        if (response !== 0) return false;
        if (currentSite() && protection.site) toggleSite(tab);
        return true;
      },
    }).then(({ response }) => {
      if (!currentSite()) return;
      const current = protectionMenuState(tab);
      if (response === 1 && current.canRestore) {
        const hiddenElements = { ...settings.hiddenElements };
        delete hiddenElements[current.hostname];
        try {
          saveSettings(settingsPath, { ...settings, hiddenElements });
          settings.hiddenElements = hiddenElements;
          load(tab, tab.url, false);
        } catch { notice('Paper couldn’t restore hidden elements.'); }
      }
    });
  }

  function showMenu(items, position, toolbarButton = 'menu') {
    const actions = [];
    const pinActions = new Set();
    const describe = (entries) => entries.map(({ label, type, enabled, accelerator, checked, click, submenu, art, pin, formats }) => {
      const item = {
        label: art ? label : t(label), type, enabled: enabled !== false, checked,
        accelerator: isMac ? accelerator?.replace(/^(?:CmdOr)?Ctrl[+]/, '⌘').replace('Shift+', '⇧') :
          accelerator?.replace(/^CmdOrCtrl/, 'Ctrl').replace('Ctrl+', t('Ctrl') + '+').replace('Shift+', t('Shift') + '+'),
        children: submenu && describe(submenu),
        formats: formats && describe(formats),
        action: enabled !== false && click ? actions.push(click) - 1 : undefined,
      };
      if (pin) {
        item.pin = { checked: pin.checked, action: actions.push(() => {
          if (pin.click()) item.pin.checked = !item.pin.checked;
        }) - 1 };
        pinActions.add(item.pin.action);
        item.icon = art.icon;
        void art.pending?.then((icon) => {
          if (!icon) return;
          item.icon = icon;
          dialogs.refreshMenu(menu);
        });
      }
      return item;
    });
    const menu = describe(items);
    const right = Number.isFinite(position) ? Math.max(8, Math.round(position)) : 8;
    void dialogs.show({ title: 'Paper menu', toolbarButton, menu, right, point: toolbarButton ? undefined : position,
      buttons: Array(actions.length + 1).fill(''),
      cancelId: actions.length, onMenuAction: (response) => {
        if (closing || !pinActions.has(response)) return false;
        actions[response]();
        return true;
      } }).then(({ response }) => {
      if (!closing) actions[response]?.();
    });
  }

  function openExtension(id, mode, position, toolbarButton) {
    if (privateMode || closing || typeof id !== 'string') return;
    const extension = browsing.extensions.getExtension(id);
    const popup = mode === 'options' ? undefined : extensionPage(extension);
    const url = popup || extensionPage(extension, true);
    if (!url) return;
    clearSuggestions();
    void extensionPanels.open(id, url, !popup, position, toolbarButton).catch((error) => notice(error.message));
  }

  function extensionMenu(position) {
    if (privateMode) return;
    const installed = browsing.extensions.getAllExtensions().sort((first, second) => first.name.localeCompare(second.name));
    const items = installed.map((extension) => ({
      label: extension.name,
      enabled: Boolean(extensionPage(extension) || extensionPage(extension, true)),
      click: () => openExtension(extension.id, 'popup', position, 'extension-menu'),
      art: extensionArt(extension),
      pin: { checked: Boolean(settings.pinnedExtensions?.includes(extension.id)), click: () => toggleExtensionPin(extension.id) },
    }));
    if (items.length) items.push({ type: 'separator' });
    items.push({ label: 'Manage extensions', click: () => showPanel('extensions') });
    showMenu(items, position, 'extension-menu');
  }

  function toggleExtensionPin(id) {
    if (privateMode || typeof id !== 'string' || !browsing.extensions.getExtension(id)) return;
    const previous = settings.pinnedExtensions || [];
    const pinnedExtensions = previous.includes(id) ? previous.filter((key) => key !== id) : [...previous, id];
    try {
      saveSettings(settingsPath, { ...settings, pinnedExtensions });
      settings.pinnedExtensions = pinnedExtensions;
      services.publishAll();
      return true;
    } catch { notice('Paper couldn’t save this pin.'); }
  }

  async function paperMenu(position) {
    const passwordMenu = await passwords.menu(passwordPage());
    if (!window || window.isDestroyed()) return;
    const tab = activeTab();
    const address = settingsRoute(tab)?.url || (tab?.source ? 'view-source:' + tab.url : tab?.url);
    const favorite = !privateMode && isWebPage(tab) && library.bookmarks.find((entry) => entry.url === tab.url);
    showMenu([
      ...(!privateMode && services.updates.available ? [
        { type: 'update', label: 'Update Paper', enabled: !services.updates.prompting,
          click: () => void checkUpdate(true) },
        { type: 'separator' },
      ] : []),
      { label: 'New tab', accelerator: 'Ctrl+T', click: () => perform('new') },
      { label: 'New window', accelerator: 'Ctrl+N', click: () => services.open({ privateMode }) },
      { label: 'New private window', accelerator: 'Ctrl+Shift+N', click: () => services.open({ privateMode: true }) },
      { label: 'Reopen closed tab', accelerator: 'Ctrl+Shift+T', enabled: closedTabs.length > 0, click: () => perform('reopen') },
      { type: 'separator' },
      { label: 'Home', click: () => perform('home') },
      { label: 'Search history', enabled: !privateMode, accelerator: isMac ? '⌘Y' : 'Ctrl+H', click: () => showPanel('history') },
      { label: 'Downloads', enabled: !privateMode, accelerator: 'Ctrl+J', click: () => showPanel('downloads') },
      { label: 'Bookmarks', accelerator: 'Ctrl+Shift+O', enabled: !privateMode, click: () => showPanel('bookmarks') },
      { label: settings.toolbarBookmarks ? 'Hide bookmarks bar' : 'Show bookmarks bar', accelerator: 'Ctrl+Shift+B',
        enabled: !privateMode, click: () => perform('toggle-bookmarks-bar') },
      favorite
        ? { label: 'Remove bookmark', enabled: !panel, click: () => toggleBookmark(tab) }
        : { label: 'Bookmark this page', enabled: !privateMode && isWebPage(tab),
          click: () => bookmarkPage(tab) },
      { type: 'separator' },
      { label: 'Page', submenu: [
        { label: 'Find in page', accelerator: 'Ctrl+F', click: () => perform('find') },
        { label: 'Zoom in', enabled: Boolean(zoomKey(tab)), click: () => perform('zoom', 1) },
        { label: 'Zoom out', enabled: Boolean(zoomKey(tab)), click: () => perform('zoom', -1) },
        { label: 'Reset zoom', enabled: Boolean(zoomKey(tab)), click: () => perform('zoom', 0) },
        { label: 'Open PDF', accelerator: 'Ctrl+O', click: () => perform('open-pdf') },
        ...pageFileActions(tab),
        { label: 'Picture-in-picture', click: () => perform('pip') },
        { label: 'Fullscreen', accelerator: 'F11', click: () => perform('fullscreen') },
      ] },
      { label: 'Developer tools', enabled: !privateMode && !panel && Boolean(contents(tab)),
        accelerator: 'Ctrl+Shift+I', click: () => perform('devtools') },
      { label: 'Copy page address', enabled: Boolean(address), click: () => clipboard.writeText(address) },
      { type: 'separator' },
      { label: 'Settings', accelerator: 'Ctrl+,', click: () => showPanel('settings') },
      passwordMenu,
      { label: 'Extensions', enabled: !privateMode, click: () => showPanel('extensions') },
      { label: 'Report issue', click: () => addTab(issues) },
      { label: 'About Paper', click: () => {
        showPanel('about');
        // An existing Settings tab may still be displaying search results, even on /about.
        sendSettings('paper:focus-about');
      } },
      { type: 'separator' },
      { label: 'Exit', click: () => app.quit() },
    ], position);
  }

  function setSection(tab, section) {
    const page = settingsPage(section);
    const sections = tab.sections?.slice(0, tab.sectionIndex + 1) || [];
    if (sections.at(-1) !== section) sections.push(section);
    tab.sections = sections.slice(-30);
    tab.sectionIndex = tab.sections.length - 1;
    tab.title = page.title;
    tab.addressRevision++;
  }

  function showPanel(next, fromSettings = false) {
    const current = activeTab();
    if (!next) {
      if (!current?.sections) return;
      if (tabs.size > 1 && !current.reusedStartPage) closeTab(current.id);
      else {
        delete current.sections;
        delete current.sectionIndex;
        delete current.returnTo;
        delete current.reusedStartPage;
        current.title = 'New tab';
        current.addressRevision++;
        selectTab(current.id);
      }
      return;
    }
    const page = settingsPage(next);
    if (!page || (privateMode && !privateSections.has(page.section))) return;
    const existing = current?.sections ? current : [...tabs.values()].find((tab) => tab.sections);
    if (existing && !fromSettings) sendSettings('paper:clear-settings-search');
    if (existing && existing !== current) existing.returnTo = current?.id;
    const reuseBlank = !existing && current && !current.view && !current.url;
    const tab = existing || (reuseBlank ? current : addTab(undefined, false));
    if (reuseBlank) tab.reusedStartPage = true;
    if (!existing && !reuseBlank) tab.returnTo = current?.id;
    if (tab.sections?.[tab.sectionIndex] !== next) setSection(tab, next);
    selectTab(tab.id);
  }

  function navigateSettingsHistory(direction) {
    const tab = activeTab();
    const index = tab.sectionIndex + direction;
    if (index < 0) return showPanel('');
    if (index >= tab.sections.length) return;
    tab.sectionIndex = index;
    tab.title = settingsPage(tab.sections[index]).title;
    tab.addressRevision++;
    selectTab(tab.id);
  }

  function notice(message) {
    if (!closing) notices.show(t(message));
  }

  async function changeHome(action) {
    const home = services.customHome;
    if (privateMode || panel !== 'appearance' || home.busy || closing) return;
    home.busy = true;
    services.publishAll();
    try {
      if (action === 'reset-home') await home.reset();
      else {
        const result = await dialog.showOpenDialog(window, {
          title: t('Choose an HTML start page'), properties: ['openFile'],
          filters: [{ name: 'HTML', extensions: ['html', 'htm'] }],
        });
        if (closing || result.canceled || !result.filePaths[0]) return;
        await home.import(result.filePaths[0]);
      }
      for (const entry of services.allWindows()) entry.refreshStart();
    } catch {
      notice(action === 'reset-home' ? 'Paper couldn’t restore the start page.' :
        'Choose a UTF-8 HTML file up to 5 MB.');
    } finally {
      home.busy = false;
      services.publishAll();
    }
  }

  async function changeWallpaper(action) {
    const wallpaper = services.wallpaper;
    if (privateMode || panel !== 'appearance' || wallpaper.busy || closing) return;
    wallpaper.busy = true;
    services.publishAll();
    try {
      if (action === 'reset-wallpaper') {
        await wallpaper.reset();
      } else {
        const result = await dialog.showOpenDialog(window, {
          title: t('Choose a start page wallpaper'),
          properties: ['openFile'],
          filters: [{ name: t('Images'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
        });
        if (!result.canceled && result.filePaths[0] && !closing) await wallpaper.import(result.filePaths[0]);
      }
    } catch (error) {
      notice(error.message);
    } finally {
      wallpaper.busy = false;
      services.publishAll();
    }
  }

  function updateLibrary(operation) {
    try {
      const error = operation();
      if (error) return error;
      if (privateMode) publish(); else services.publishAll();
      layout();
      return '';
    } catch {
      return 'Paper couldn’t save your favorites or search history.';
    }
  }

  function bookmarkPage(tab) {
    if (privateMode) return;
    if (panel || tab !== activeTab() || !tab?.committed) return;
    const error = updateLibrary(() => library.saveBookmark({ url: tab.url, title: tab.title }, tab.favicon));
    notice(error || 'Bookmark added.');
  }

  function toggleBookmark(tab) {
    if (privateMode || !isWebPage(tab)) return;
    const bookmark = library.bookmarks.find(({ url }) => url === tab.url);
    if (!bookmark) return bookmarkPage(tab);
    const error = updateLibrary(() => library.removeBookmark(bookmark.id));
    notice(error || 'Bookmark removed.');
  }

  async function editBookmark(bookmark) {
    let fields = [
      { label: 'Name', value: bookmark.title, maxLength: 160 },
      { label: 'Website address', value: bookmark.url, maxLength: 16_384, required: true },
      { label: 'Folder', value: bookmark.folder, maxLength: 120 },
    ];
    let detail;
    while (!closing) {
      const { response, values } = await dialogs.show({ title: 'Bookmark properties', detail, fields,
        buttons: ['Cancel', 'Save'], cancelId: 0 });
      if (response !== 1 || !values) return;
      const [title, url, folder] = values;
      detail = updateLibrary(() => library.saveBookmark({ id: bookmark.id, title, url, folder }));
      if (!detail) return;
      if (!library.bookmarks.some(({ id }) => id === bookmark.id)) { notice(detail); return; }
      fields = fields.map((field, index) => ({ ...field, value: values[index] }));
    }
  }

  function bookmarkMenu(id) {
    if (privateMode || !settings.toolbarBookmarks) return;
    const bookmark = library.bookmarks.find((entry) => entry.id === id);
    if (!bookmark) return;
    nativeMenu([
      { label: 'Edit', click: () => void editBookmark(bookmark) },
      { label: 'Duplicate', click: () => {
        const error = updateLibrary(() => library.duplicateBookmark(id));
        if (error) notice(error);
      } },
      { label: 'Delete', click: () => {
        const error = updateLibrary(() => library.removeBookmark(id));
        if (error) notice(error);
      } },
    ]);
  }

  function visit(destination) {
    if (clearing) return;
    clearSuggestions();
    clearLoginAttempt(activeTab());
    panel = '';
    if (destination.query && !privateMode) {
      try {
        library.search(destination.query);
      } catch {
        notice('Paper couldn’t save this search to history.');
      }
    }
    load(activeTab(), destination.url);
  }

  function submitAddress(value) {
    if (typeof value === 'string' && /^paper:/i.test(value.trim())) {
      const route = parseSettingsURL(value.trim());
      if (!route) notice('Unknown Paper address. Try paper://settings/.');
      else if (privateMode && !privateSections.has(route.section)) notice('Open a regular window for this section of Settings.');
      else showPanel(route.key || route.section);
      return;
    }
    let destination;
    if (typeof value === 'string' && value.length <= 16_384) {
      const keyword = settings.searchEngine === 'custom' && settings.searchKeyword;
      const query = keyword && value.toLowerCase().startsWith(keyword + ' ') && value.slice(keyword.length).trim();
      destination = query && settings.customSearch ? { url: searchTarget(query, 'custom', settings.customSearch), query } :
        resolveAddress(value, settings.searchEngine, settings.customSearch);
    }
    if (destination) visit(destination);
    else {
      clearSuggestions();
      notice('Enter an HTTP or HTTPS web address, or a search query.');
    }
  }

  function openLibraryItem({ kind, id }, background = false) {
    if (kind === 'favorite') {
      const item = library.savedLink(id);
      if (!item || clearing) return;
      if (background) addTab(item.url, false);
      else visit({ url: item.url });
    } else if (kind === 'search') {
      const item = library.history.find((entry) => entry.id === id);
      if (item) visit({ url: searchTarget(item.query, settings.searchEngine, settings.customSearch), query: item.query });
    } else if (kind === 'site') {
      const url = library.resolveSite(id);
      if (url) visit({ url });
    } else if (kind === 'page' && !privateMode) {
      const page = library.pages.find(entry => entry.id === id);
      if (page) visit({ url: page.url });
    }
  }

  async function clearSearchHistory() {
    try {
      const { response } = await dialogs.show({
        title: 'Clear search history',
        message: 'Clear saved searches and visited-site suggestions?',
        detail: 'This also clears automatic favorites and their counts. Manual favorites and bookmarks stay saved.',
        buttons: ['Cancel', 'Clear history'],
        defaultId: 0,
        cancelId: 0,
      });
      if (response === 1) {
        for (const entry of services.allWindows()) if (entry.browsing === browsing) entry.forgetClosed();
        const error = updateLibrary(() => library.clearHistory());
        if (!privateMode) services.taskbar?.clear();
        if (error) notice(error);
      }
    } catch {
      notice('Paper couldn’t clear search history.');
    }
  }

  function changeSearchEngine(engine) {
    if (privateMode) return;
    if ((!isSearchEngine(engine) && engine !== 'custom') || engine === settings.searchEngine) return;
    try {
      saveSettings(settingsPath, { ...settings, searchEngine: engine });
      settings.searchEngine = engine;
      services.configureOptions('searchEngine');
    } catch {
      notice('Paper couldn’t save your search preference.');
    }
    services.publishAll();
  }

  function changeOption({ name, value } = {}) {
    if (privateMode || (!preferenceSections.has(panel) && name !== 'toolbarBookmarks')) return;
    const valid = validateSetting(name, value);
    if (valid === undefined) { notice('Enter a valid value for this setting.'); publish(); return; }
    const next = { ...settings, [name]: valid };
    try {
      saveSettings(settingsPath, next);
      Object.assign(settings, next);
      services.configureOptions?.(name);
      services.publishAll();
      layout();
    } catch { notice('Paper couldn’t save this setting.'); }
  }

  async function transfer(action) {
    if (privateMode || panel !== (action.endsWith('bookmarks') ? 'bookmarks' : 'passwords')) return;
    if (action === 'import-bookmarks') {
      const data = await chooseText(window, ['html', 'htm'], t('Browser data'));
      if (data) { library.importBookmarks(readBookmarks(data.text)); services.publishAll(); layout(); }
    } else if (action === 'export-bookmarks') {
      await saveText(window, 'Paper bookmarks.html', writeBookmarks(library.bookmarks));
    } else if (action === 'import-passwords') {
      const data = await chooseText(window, ['csv', 'json'], t('Browser data'));
      if (data) {
        notice(t('Imported {count} saved logins.', { count: await services.vault.import(readLogins(data.text, data.file)) }));
      }
    } else if (action === 'export-passwords') {
      const { response } = await dialogs.show({ title: 'Export passwords', message: 'Export a readable copy of your passwords?',
        detail: 'Anyone with access to the export can read the passwords. Keep it in a secure location.',
        buttons: ['Cancel', 'Export'], cancelId: 0 });
      if (response === 1 && !closing) {
        await saveText(window, 'Paper passwords.json', JSON.stringify({ version: 1, logins: await services.vault.export() }, null, 2));
      }
    }
  }

  function withoutPrivateAccess(id) {
    const approvals = { ...settings.privateExtensions };
    delete approvals[id];
    return approvals;
  }

  async function togglePrivateExtension(extension) {
    const { id } = extension;
    const host = services.privateExtensions;
    if (!host.has(id) && privateSupport(extension) !== 'content') return;
    storeInstalls.add(id);
    services.publishAll();
    try {
      let content;
      if (!host.has(id)) {
        const { response } = await dialogs.show({ title: 'Allow in private tabs', message: extension.name,
          literalMessage: true, detail: 'This extension can read, change or send data from matching private pages. Only allow extensions you trust.',
          buttons: ['Cancel', 'Allow'], cancelId: 0 });
        if (response !== 1 || closing || panel !== 'extensions') return;
        try { content = await readContent(extension); }
        catch { return notice('Paper could not load the private page scripts.'); }
        const current = browsing.extensions.getExtension(id);
        if (closing || panel !== 'extensions' || current?.path !== extension.path || current.version !== extension.version) return;
      }
      const privateExtensions = withoutPrivateAccess(id);
      if (content) privateExtensions[id] = content.digest;
      saveSettings(settingsPath, { ...settings, privateExtensions });
      settings.privateExtensions = privateExtensions;
      host.set(id, content);
      if (services.allWindows().some(entry => entry.privateMode)) notice('Reload open private pages to apply this change.');
    } finally {
      storeInstalls.delete(id);
      services.publishAll();
    }
  }

  async function manageExtension(action, id) {
    if (privateMode || panel !== 'extensions') return;
    if (action === 'add-extension') {
      const selected = await dialog.showOpenDialog(window, { properties: ['openDirectory'] });
      if (selected.canceled || !selected.filePaths[0] || closing) return;
      const directory = selected.filePaths[0];
      const { response } = await dialogs.show({ title: 'Load extension', literalMessage: true, message: path.basename(directory),
        detail: 'Extensions can read or change sites according to their permissions. Load only code you trust.',
        buttons: ['Cancel', 'Load extension'], cancelId: 0 });
      if (response !== 1 || closing) return;
      const extension = await browsing.extensions.loadExtension(directory, { allowFileAccess: false });
      settings.extensions = [...new Set([...(settings.extensions || []), extension.path])].slice(-50);
    } else {
      const extension = typeof id === 'string' && browsing.extensions.getExtension(id);
      if (!extension || storeInstalls.has(id)) return;
      if (action === 'update-extension') return updateExtension(extension);
      if (action === 'private-extension') return togglePrivateExtension(extension);
      const paths = (settings.extensions || []).filter((directory) => directory !== extension.path);
      const pinnedExtensions = (settings.pinnedExtensions || []).filter((key) => key !== id);
      const privateExtensions = withoutPrivateAccess(id);
      saveSettings(settingsPath, { ...settings, extensions: paths, pinnedExtensions, privateExtensions });
      settings.privateExtensions = privateExtensions;
      browsing.extensions.removeExtension(id);
      settings.extensions = paths;
      settings.pinnedExtensions = pinnedExtensions;
      services.publishAll();
      if (fromStore(extension)) await removeStoreDirectory(storeRoot, extension.path);
      return;
    }
    saveSettings(settingsPath, settings);
    services.publishAll();
  }

  function confirmPackage(staged, previous) {
    const list = (entries) => entries.length ? entries.slice(0, 12).map((entry) => entry.slice(0, 250))
      .concat(entries.length > 12 ? [t('and {count} more', { count: entries.length - 12 })] : []).join('\n') : t('None listed');
    const title = previous ? 'Update extension' : 'Install extension';
    const version = previous ? previous.version + ' → ' + staged.version : staged.version;
    const rows = [['Version', version], ['Requested access', list(staged.access)]];
    if (staged.optional.length) rows.push(['Optional access', list(staged.optional)]);
    return dialogs.show({ title, literalMessage: true, message: staged.name, rows,
      detail: 'Extensions can read or change pages covered by their permissions.',
      buttons: ['Cancel', title], cancelId: 0 });
  }

  async function updateExtension(extension) {
    const { id, path: previous } = extension;
    const { extensions } = browsing;
    const current = () => !closing && panel === 'extensions' && extensions.getExtension(id)?.path === previous;
    const load = directory => extensions.loadExtension(directory, { allowFileAccess: false });
    storeInstalls.add(id);
    services.publishAll();
    let staged;
    try {
      if (!fromStore(extension)) {
        const manifest = JSON.parse(await fs.readFile(path.join(previous, 'manifest.json'), 'utf8'));
        if (manifest.key !== extension.manifest.key) throw new Error('The extension ID changed. Load it as a new extension.');
        if (!current()) return;
        // Electron swaps a matching ID only after the new manifest validates.
        const local = await load(previous);
        if (local.id !== id) {
          extensions.removeExtension(local.id);
          throw new Error('The extension ID changed. Load it as a new extension.');
        }
        if (settings.privateExtensions?.[id]) {
          const privateExtensions = withoutPrivateAccess(id);
          saveSettings(settingsPath, { ...settings, privateExtensions });
          settings.privateExtensions = privateExtensions;
        }
        notice('Extension reloaded.');
        return;
      }
      staged = await services.stageStoreExtension(storeRoot, id, process.versions.chrome);
      if (!current()) return;
      if (!newerVersion(staged.version, extension.version)) return notice('This extension is up to date.');
      const { response } = await confirmPackage(staged, extension);
      if (response !== 1 || !current() || !settings.extensions?.includes(previous)) return;
      try {
        const updated = await load(staged.directory);
        if (updated.id !== id || updated.version !== staged.version || !settings.extensions.includes(previous)) {
          extensions.removeExtension(updated.id);
          throw new Error('The extension or active listing changed.');
        }
        const paths = settings.extensions.map(directory => directory === previous ? updated.path : directory);
        const privateExtensions = withoutPrivateAccess(id);
        saveSettings(settingsPath, { ...settings, extensions: paths, privateExtensions });
        settings.privateExtensions = privateExtensions;
        settings.extensions = paths;
      } catch (error) {
        if (extensions.getExtension(id)?.path !== previous) {
          const original = await load(previous);
          await services.privateExtensions.restore(original, settings.privateExtensions?.[id]);
        }
        throw error;
      }
      staged = undefined;
      notice('Extension updated.');
      await removeStoreDirectory(storeRoot, previous);
    } finally {
      storeInstalls.delete(id);
      services.publishAll();
      if (staged) await removeStoreDirectory(storeRoot, staged.directory);
    }
  }

  async function installStoreExtension(tab) {
    if (privateMode || panel || !tab?.committed || tab.error) return;
    const id = storeExtensionId(tab.url);
    if (!id || storeInstalls.has(id) || browsing.extensions.getExtension(id)) return;
    const stillOnListing = () => !closing && !panel && activeTab() === tab && tab.committed && storeExtensionId(tab.url) === id;
    let staged;
    let retained = false;
    storeInstalls.add(id);
    services.publishAll();
    notice('Verifying the Chrome Web Store download');
    try {
      staged = await services.stageStoreExtension(storeRoot, id, process.versions.chrome);
      if (!stillOnListing()) return;
      const { response } = await confirmPackage(staged);
      if (response !== 1 || !stillOnListing() || browsing.extensions.getExtension(id)) return;
      if (settings.extensions?.length >= 50) throw new Error('Remove an extension before installing another.');
      const extension = await browsing.extensions.loadExtension(staged.directory, { allowFileAccess: false });
      try {
        if (extension.id !== id || !stillOnListing()) throw new Error('The extension or active listing changed.');
        const paths = [...(settings.extensions || []), staged.directory];
        if (paths.length > 50) throw new Error('Remove an extension before installing another.');
        saveSettings(settingsPath, { ...settings, extensions: paths });
        settings.extensions = paths;
      } catch (error) {
        browsing.extensions.removeExtension(extension.id);
        throw error;
      }
      retained = true;
      notice('Extension installed.');
    } finally {
      storeInstalls.delete(id);
      services.publishAll();
      if (staged && !retained) await removeStoreDirectory(storeRoot, staged.directory);
    }
  }

  async function hideElement(tab) {
    const page = contents(tab);
    const url = webURL(tab?.url);
    if (!url || !page || !isWebPage(tab) || settings.siteExceptions.has(siteKey(url.href))) return;
    const navigation = tab.navigation;
    notice('Click an element to hide it. Press Esc to cancel.');
    page.focus();
    const rule = await page.executeJavaScript(`new Promise((resolve) => {
      const controller = new AbortController();
      const options = { capture: true, signal: controller.signal };
      const finish = (rule = '') => { clearTimeout(timer); controller.abort(); resolve(rule); };
      const timer = setTimeout(finish, 20000);
      document.addEventListener('keydown', (event) => { if (event.key === 'Escape') finish(); }, options);
      document.addEventListener('click', (event) => {
        if (!event.isTrusted) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const { id, classList } = event.target;
        const safe = /^[a-z_-][\\w-]{0,80}$/i;
        const className = [...(classList || [])].find((name) => safe.test(name));
        finish(safe.test(id || '') ? '#' + id : className ? '.' + className : '');
      }, options);
    })`).catch(() => '');
    if (!safeSelector.test(rule) || tab !== activeTab() || tab.navigation !== navigation) return;
    const { response } = await dialogs.show({ title: 'Hide element', message: t('Hide matching elements on {site}?', { site: url.hostname }),
      detail: rule, buttons: ['Cancel', 'Hide'], cancelId: 0 });
    if (response !== 1 || tab !== activeTab() || tab.navigation !== navigation) return;
    const hidden = settings.hiddenElements ||= {};
    hidden[url.hostname] = [...new Set([...(hidden[url.hostname] || []), rule])].slice(-100);
    saveSettings(settingsPath, settings);
    await page.insertCSS(rule + '{display:none!important}', { cssOrigin: 'user' });
  }

  async function protectionAction(action) {
    if (privateMode || panel !== 'privacy' || pendingFilter) return;
    pendingFilter = action;
    publish();
    try {
      if (action === 'filter-import') {
        const data = await chooseText(window, ['txt'], t('Browser data'));
        if (!data) return;
        await services.protection.import(data.text);
        notice('Imported ad filters. Reload existing tabs to apply cosmetic rules.');
      } else {
        await services.protection.refresh();
        notice('Ad, tracker, and phishing lists are up to date.');
      }
    } finally {
      pendingFilter = '';
      publish();
    }
  }

  async function checkUpdate(fromMenu = false) {
    const { updates } = services;
    if (privateMode || updates.prompting || updates.installing) return;
    if (!updates.supported) {
      await shell.openExternal(repository + '/releases')
        .catch(() => notice('Paper couldn’t open the releases page.'));
      return;
    }
    if (!updates.application.isPackaged) return;
    updates.prompting = true;
    services.publishAll();
    try {
      // The menu already has a verified version. Do not change the offer
      // underneath an open confirmation if an hourly check is in flight.
      const available = fromMenu && !updates.checking && updates.available ? updates.available : await updates.check();
      if (closing) return;
      if (!available) { notice('Paper is up to date.'); return; }
      const { response } = await dialogs.show({ title: 'Paper update', message: t('Paper {version} is available.', { version: available.version }),
        detail: settings.clearOnExit && settings.clearExitHistory
          ? 'Paper will restart and clear history. Tabs will close. Save your work first.'
          : 'Paper will restart and reopen regular tabs. Save your work first. Private windows and unsaved edits won’t return.',
        buttons: ['Later', 'Update Paper'], cancelId: 0 });
      if (response === 1) await updates.install(available.version, { beforeLaunch: services.prepareUpdateRestart });
    } catch (error) {
      if (!closing) notice(error.status === 404 ? 'There is no published public Paper update feed yet.' : error.message);
    } finally {
      updates.prompting = false;
      services.publishAll();
    }
  }

  function openSiteSettings(value) {
    if (typeof value !== 'string' || value.length > 2048) return;
    const address = value.trim();
    const origin = siteOrigin(/^[a-z][\w+.-]*:\/\//i.test(address) ? address : 'https://' + address);
    if (!origin) return notice('Enter an HTTP or HTTPS website address.');
    showPanel('site:' + origin);
  }

  function saveSitePermissions(origin, entry) {
    const permissions = { ...settings.permissions };
    if (Object.keys(entry).length) {
      if (!permissions[origin] && Object.keys(permissions).length >= 300) {
        notice('Reset an existing site before saving another.');
        return;
      }
      permissions[origin] = entry;
    } else delete permissions[origin];
    try {
      const updated = { ...settings };
      if (Object.keys(permissions).length) updated.permissions = permissions;
      else delete updated.permissions;
      saveSettings(settingsPath, updated);
      if (updated.permissions) settings.permissions = updated.permissions;
      else delete settings.permissions;
      services.publishAll();
    } catch { notice('Paper couldn’t save this site’s settings.'); }
  }

  function resetSitePermissions(origin) {
    if (origin && origin === siteOrigin(origin)) saveSitePermissions(origin, {});
  }

  function changeSitePermission(value) {
    const origin = settingsRoute()?.origin;
    if (!value || value.origin !== origin || !validPermission(origin, value.id, value.value)) return;
    const entry = { ...settings.permissions?.[origin] };
    if (value.value === 'default') delete entry[value.id];
    else entry[value.id] = value.value === 'allow';
    saveSitePermissions(origin, entry);
  }

  async function clearSite(origin, tab) {
    if (!origin || origin !== siteOrigin(origin)) return;
    const { response } = await dialogs.show({ title: 'Clear site data', message: origin,
      detail: 'Clear this site’s cookies and local data and reset its permissions?', buttons: ['Cancel', 'Clear site data'], cancelId: 0 });
    if (response !== 1 || closing) return;
    try {
      await browsing.clearData({ origins: [origin], originMatchingMode: 'origin-in-all-contexts' });
      resetSitePermissions(origin);
      if (tab && tabs.get(tab.id) === tab && siteOrigin(tab.url) === origin) load(tab, tab.url, false);
    } catch { notice('Paper couldn’t clear the data for this site.'); }
  }

  function clearLoginAttempt(tab) {
    clearTimeout(tab.loginAttempt?.expire);
    clearTimeout(tab.loginAttempt?.check);
    tab.loginAttempt = undefined;
  }

  function offerLogin(tab, origin, login) {
    const navigation = tab.navigation;
    const canSave = () => !closing && !privateMode && settings.offerPasswords !== false &&
      tab === activeTab() && !panel && tab.navigation === navigation && Boolean(passwordPage());
    return passwords.offer(origin, login, canSave, () => settings.autoSavePasswords === true);
  }

  function checkSubmittedLogin(tab) {
    const attempt = tab.loginAttempt;
    if (!attempt || attempt.check || tab.loading || tab.navigation === attempt.navigation) return;
    attempt.check = setTimeout(async () => {
      if (tab.loginAttempt !== attempt) return;
      clearLoginAttempt(tab);
      const landing = tab === activeTab() && passwordPage();
      if (!landing || (attempt.script && (!attempt.successfulRequest || landing.origin !== attempt.origin)) ||
          !(tab.responseStatus >= 200 && tab.responseStatus < 400)) return;
      if (await passwords.hasLoginForm(landing) === false && passwordPage()?.navigation === landing.navigation &&
          passwordPage()?.frame === landing.frame) await offerLogin(tab, attempt.origin, attempt.login);
    }, 400);
  }

  function clearSuggestions(field) {
    if (!field || field === 'password') passwordSuggestion = undefined;
    suggestions.clear(field);
  }

  function dismissSearchSuggestions() {
    if (showAddressInFullscreen) {
      showAddressInFullscreen = false;
      layout();
    }
    suggestions.clear('address');
    suggestions.clear('search');
    window.webContents.send('paper:blur-address');
  }

  function matchingSuggestions(field, term) {
    const options = { includeWebsites: field === 'address', includePages: true };
    return term === '' ? library.recentSuggestions(options) : library.suggest(term, options);
  }

  function dismissLibrarySuggestion(item, field, term) {
    const error = updateLibrary(() => library.dismissSuggestion(item));
    if (error) { notice(error); return null; }
    return matchingSuggestions(field, term);
  }

  function currentPasswordSuggestion(context) {
    const stored = passwordSuggestion?.context;
    return stored && context && stored.frame === context.frame && stored.url === context.url &&
      stored.navigation === context.navigation;
  }

  function layoutPasswordSuggestion() {
    const session = passwordSuggestion;
    if (!session || !currentPasswordSuggestion(passwordPage()) || !window.isFocused() || dialogs.isOpen) {
      clearSuggestions('password');
      return;
    }
    const { items, rect } = session;
    if (session.dismissing || !items?.length) return;
    if (rect) {
      const bounds = activeTab().view.getBounds();
      const zoom = contents(activeTab()).getZoomFactor();
      const x = rect.x * zoom;
      const top = rect.top * zoom;
      const bottom = rect.bottom * zoom;
      const width = rect.width * zoom;
      if (top >= 0 && bottom <= bounds.height && x + width > 0 && x < bounds.width) {
        const anchor = { x: bounds.x + Math.max(0, x), top: bounds.y + top, bottom: bounds.y + bottom,
          width: Math.max(200, width + Math.min(0, x)) };
        if (!suggestions.reposition('password', anchor)) suggestions.update({ field: 'password', term: '', anchor }, items);
        return;
      }
    }
    suggestions.clear('password');
  }

  async function passwordIntent(event, intent, url, value) {
    const context = passwordPage();
    const tab = activeTab();
    if (!tab || panel || privateMode || event.sender !== contents(tab)) return;
    if (intent === 'submitted') {
      const origin = passwordOrigin(url);
      const submitted = [context, tab.passwordDocument,
        Date.now() - (tab.passwordDocument?.seen || 0) < 1500 ? tab.previousPasswordDocument : null]
        .find((source) => source && source.frame === event.senderFrame && source.url === url);
      if (!submitted || !origin || !validLogin(value) || settings.offerPasswords === false) return;
      clearLoginAttempt(tab);
      tab.loginAttempt = { origin, login: value, navigation: submitted.navigation,
        expire: setTimeout(() => clearLoginAttempt(tab), 25_000) };
      checkSubmittedLogin(tab);
      return;
    }
    if (!context || event.sender !== contents(tab) || event.senderFrame !== context.frame || url !== context.url) return;
    if (intent === 'submission-prevented') {
      if (tab.loginAttempt?.navigation === context.navigation) tab.loginAttempt.script = true;
      return;
    }
    if (intent === 'submission-failed') {
      if (tab.loginAttempt?.navigation === context.navigation) clearLoginAttempt(tab);
      return;
    }
    if (intent === 'confirmed') {
      clearLoginAttempt(tab);
      return offerLogin(tab, context.origin, value);
    }
    if (intent === 'dismiss') {
      const session = passwordSuggestion;
      if (!currentPasswordSuggestion(context) || session.dismissing) return;
      session.dismissing = true;
      setTimeout(() => {
        if (session === passwordSuggestion && session.dismissing) clearSuggestions('password');
      }, 180);
      return;
    }
    if (!['suggest', 'suggest-anchor'].includes(intent) || dialogs.isOpen || !window.isFocused() ||
        (value !== null && (!value || !['x', 'top', 'bottom', 'width'].every((key) => Number.isFinite(value[key])) ||
          value.bottom <= value.top || value.width <= 0))) return;
    if (currentPasswordSuggestion(context) && !passwordSuggestion.dismissing) {
      passwordSuggestion.rect = value;
      layoutPasswordSuggestion();
      return;
    }
    if (intent !== 'suggest') return;
    const session = { context, rect: value };
    passwordSuggestion = session;
    session.items = await passwords.suggestions(context);
    if (session === passwordSuggestion) layoutPasswordSuggestion();
  }

  async function fillProfile() {
    const context = passwordPage();
    if (!context) return;
    const profile = await services.autofill.read();
    if (!Object.keys(profile).length) { notice('Set up an autofill profile in Settings first.'); return; }
    const { response } = await dialogs.show({ title: 'Fill saved details', message: context.origin,
      detail: 'This website can read any saved details that Paper puts in matching fields in the focused form.',
      buttons: ['Cancel', 'Fill this form'], cancelId: 0 });
    if (response === 1 && await passwords.fillProfile(context, profile) !== true) notice('Focus a supported field on this page to fill it.');
  }

  async function writeAutofillProfile(action, value) {
    if (privateMode || panel !== 'autofill' || !['read', 'save', 'clear'].includes(action)) return null;
    const current = activeTab();
    try {
      let profile;
      if (action === 'read') profile = await services.autofill.read();
      else if (action === 'save') {
        profile = await services.autofill.update(value);
        notice('Saved autofill details on this PC.');
      } else {
        await services.autofill.clear();
        for (const entry of services.allWindows()) entry.clearProfile();
        profile = {};
        notice('Removed saved autofill details.');
      }
      return panel === 'autofill' && activeTab() === current ? { profile } : null;
    } catch (error) {
      notice(error.message);
      return null;
    }
  }

  async function showConnectionInfo(tab, position) {
    const url = webURL(tab?.url);
    if (!url || tab.source || connectionDialogOpen) return;
    connectionDialogOpen = true;
    try {
      const navigation = tab.navigation;
      const isCurrent = () => !closing && !panel && tab === activeTab() &&
        navigation === tab.navigation && siteOrigin(tab.url) === url.origin;
      const connection = tab.error ? 'Couldn’t verify this connection' :
        url.protocol === 'http:' ? 'Connection is unencrypted' : tab.committed ? 'Connection is secure' : 'Connecting';
      let detail = '';
      let rows;
      if (url.protocol === 'http:') {
        detail = 'This page uses HTTP. The connection is unencrypted, so there is no certificate.';
      } else if (!tab.committed || tab.error) {
        detail = tab.error || 'Certificate information is available once the page connects.';
      } else {
        const certificate = await readPageCertificate(contents(tab), url.origin);
        if (!isCurrent()) return;
        if (certificate) rows = certificateRows(certificate);
        else detail = 'Chromium did not provide certificate details for this page.';
      }
      const overrides = Object.keys(settings.permissions?.[url.origin] || {}).length;
      const { response } = await dialogs.show({ title: 'Site information', toolbarButton: 'connection', literalMessage: true, message: url.host, detail, rows,
        siteInfo: { left: Number.isFinite(position) ? Math.round(position) : 8, connection, origin: url.origin,
          protection: settings.siteExceptions.has(siteKey(url.href)) ? 'Paused' : 'On', overrides },
        buttons: ['Close', 'Clear site data', 'Site settings'], cancelId: 0 });
      if (!isCurrent()) return;
      if (response === 1) await clearSite(url.origin, tab);
      if (response === 2) showPanel('site:' + url.origin);
    } catch {
      notice('Paper couldn’t show the connection details.');
    } finally {
      connectionDialogOpen = false;
    }
  }

  function resetSessionTabs() {
    if (closing) return;
    clearing = true;
    window.webContents.send('paper:clear-inputs');
    closedTabs.length = 0;
    dialogs.dispose();
    extensionPanels.close(false);
    addTab();
    closeBackgroundTabs();
  }

  async function clearBrowsingData() {
    const result = await dialogs.show({
      title: 'Clear browsing data',
      message: 'Clear Paper’s browsing data?',
      detail: privateMode ? 'All tabs in this private session will close. Its site data will be cleared.' :
        'All regular tabs will close, including unsaved changes. Paper will clear history, site data, cache and download history.',
      buttons: ['Cancel', 'Clear data'],
      defaultId: 0,
      cancelId: 0,
    });
    if (result.response !== 1 || clearing || !window) return;
    const affected = services.allWindows().filter(entry => entry.browsing === browsing);
    try {
      for (const entry of affected) entry.resetSessionTabs();
      services.saveSession();
      library.clearHistory();
      if (!privateMode) services.taskbar?.clear();
      if (!privateMode) downloads.clear();
      await browsing.clearData();
    } catch {
      notice('Paper couldn’t clear all browsing data.');
    } finally {
      for (const entry of affected) entry.finishClearing();
      services.publishAll();
    }
  }

  // Do not re-publish every tab or queue a session save for each progress tick.
  function publishDownloads() {
    if (closing || !window || window.isDestroyed()) return;
    const summary = downloads.summary();
    window.webContents.send('paper:transfer-progress', summary);
    if (panel === 'downloads' && !privateMode) sendSettings('paper:download-list', downloads.list());
    if (dialogs.current?.transfers) {
      if (!summary.visible) dialogs.dismissMenu();
      else dialogs.updateDownloads(downloads.list(true));
    }
  }

  function downloadMenu(position) {
    const transfers = downloads.list(true);
    if (!transfers.length) return;
    const right = Number.isFinite(position) ? Math.max(8, Math.round(position)) : 8;
    void dialogs.show({ title: 'Recent downloads', transfers, privateMode, right, toolbarButton: 'download-menu',
      buttons: ['Cancel', 'Open', 'Show in folder', 'All downloads', 'Keep download', 'Cancel download'], cancelId: 0,
    }).then(({ response, values }) => {
      if (closing) return;
      if (response === 3 && !privateMode) showPanel('downloads');
      const entry = downloads.list(true).find(row => row.id === values);
      if ((response === 4 || response === 5) && entry?.review) {
        downloadAction({ id: values, command: response === 4 ? 'keep' : 'cancel' });
      } else if ((response === 1 || response === 2) && entry?.saved) {
        downloadAction({ id: values, command: response === 1 ? 'open' : 'folder' });
      }
    });
  }

  function downloadAction(value) {
    const confirm = async (options) => (await dialogs.show({ ...options, cancelId: 0 })).response === 1;
    const choose = filename => dialog.showSaveDialog(window, { defaultPath: path.join(app.getPath('downloads'), filename) });
    void downloads.act(value?.id, value?.command, confirm, choose)
      .then(message => { if (message) notice(message); })
      .catch(() => notice('Could not complete the download action.'));
  }

  function perform(action, value) {
    if (!window || window.isDestroyed()) return;
    if (action === 'dismiss-toolbar-popup') {
      if (dialogs.current?.toolbarButton) dialogs.dismissMenu(true);
      else if (extensionPanels.current?.toolbarButton) extensionPanels.close();
      return;
    }
    if (action === 'tab-hover') {
      if (value === 'leave') tabCard.leave();
      else if (value === null) tabCard.hide();
      else if (window.isFocused() && !dialogs.isOpen && !extensionPanels.current && !tabWindowDrag && !browserFullscreen && !activeTab()?.fullscreen &&
          tabs.has(value?.id) && Number.isFinite(value.left)) tabCard.show(value.id, Math.round(value.left));
      return;
    }
    if (action === 'tab-strip-right') {
      if (Number.isFinite(value) && value > 0 && value <= window.getContentBounds().width + 1) tabStripRight = value;
      return;
    }
    if (action === 'bookmark-bar-height') {
      if (!privateMode && Number.isInteger(value) && value >= 0 && value <= 34 && value !== bookmarkBarHeight) {
        bookmarkBarHeight = value;
        layout();
      }
      return;
    }
    if (action === 'tab-window-drag-end') {
      if (!tabWindowDrag?.mouse || value?.escape === true) void finishTabWindowDrag(value?.id, value?.focus === true);
      return;
    }
    if (action === 'tab-drag-presented') {
      if (incomingTabFrame?.id === value) incomingTabFrame.done();
      return;
    }
    if (dialogs.isOpen) {
      dialogs.focus();
      return;
    }
    const tab = activeTab();
    const page = contents(tab);
    switch (action) {
      case 'new': addTab(); break;
      case 'duplicate': if (tab) duplicateTab(tab); break;
      case 'new-window': services.open({ privateMode }); break;
      case 'private-window': services.open({ privateMode: true }); break;
      case 'reopen': reopenTab(); break;
      case 'home': addTab(!privateMode && !customStart() && settings.homePage || undefined); break;
      case 'press-tab':
        // Moving focus to the page here blurs the strip and can cancel the held pointer.
        selectTab(value, false);
        window.webContents.focus();
        break;
      case 'reorder':
        reorderTabs(value);
        if (value?.id === activeId && window.isFocused()) focusSelectedTab();
        break;
      case 'shift-tab-left': shiftTab(-1); break;
      case 'shift-tab-right': shiftTab(1); break;
      case 'tab-window-drag': void beginTabWindowDrag(value); break;
      case 'tab-menu': tabMenu(value); break;
      case 'mute-tab': muteTab(value); break;
      case 'find':
        if (!panel && tab?.committed) {
          find ||= {};
          layout();
          publish();
          window.webContents.focus();
          window.webContents.send('paper:focus-find');
        }
        break;
      case 'find-text': searchPage(value?.text, value?.direction); break;
      case 'find-close': closeFind(); publish(); break;
      case 'zoom': if ([-1, 0, 1].includes(value)) setZoom(tab, value); break;
      case 'zoom-menu': zoomMenu(tab, value); break;
      case 'zoom-in': setZoom(tab, 1); break;
      case 'zoom-out': setZoom(tab, -1); break;
      case 'zoom-reset': setZoom(tab, 0); break;
      case 'open-pdf': void pickPDF().catch((error) => notice(error.message)); break;
      case 'print': if (page && !panel) page.print({}, (ok) => { if (!ok) notice('Printing was cancelled or unavailable.'); }); break;
      case 'print-preview': if (!panel) void exportPDF(true).catch(() => notice('Paper couldn’t preview this page.')); break;
      case 'save-pdf': if (!panel) void exportPDF(false).catch(() => notice('Paper couldn’t save the PDF.')); break;
      case 'save-page': void savePage(tab).catch(() => notice('Paper couldn’t save this webpage.')); break;
      case 'view-source': if (isWebPage(tab)) openSource(tab.url); break;
      case 'pip': if (!panel) void pictureInPicture(); break;
      case 'fullscreen':
        if (tab?.fullscreen) page.executeJavaScript('document.exitFullscreen()').catch(() => {});
        else { browserFullscreen = !window.isFullScreen(); window.setFullScreen(browserFullscreen); layout(); }
        break;
      case 'devtools':
        if (!privateMode && !panel && page) {
          if (page.isDevToolsOpened()) page.closeDevTools();
          else page.openDevTools({ mode: 'bottom' });
        }
        break;
      case 'downloads': if (!privateMode) showPanel('downloads'); break;
      case 'download-menu': downloadMenu(value); break;
      case 'download-action': if (!privateMode && panel === 'downloads') downloadAction(value); break;
      case 'books': if (!privateMode) showPanel('bookmarks'); break;
      case 'toggle-bookmark': toggleBookmark(tab); break;
      case 'toggle-bookmarks-bar': changeOption({ name: 'toolbarBookmarks', value: !settings.toolbarBookmarks }); break;
      case 'extensions': if (!privateMode) showPanel('extensions'); break;
      case 'extension-menu': extensionMenu(value); break;
      case 'pinned-extension':
        if (settings.pinnedExtensions?.includes(value?.id)) openExtension(value.id, 'popup', value.right, value.id);
        break;
      case 'pin-extension': if (panel === 'extensions') toggleExtensionPin(value); break;
      case 'open-extension': case 'extension-options':
        if (panel === 'extensions') openExtension(value, action === 'extension-options' ? 'options' : 'popup'); break;
      case 'open-web-store': if (!privateMode && panel === 'extensions') addTab(WEB_STORE + '/'); break;
      case 'extension-listing': {
        if (privateMode || panel !== 'extensions' || typeof value !== 'string') break;
        const extension = browsing.extensions.getExtension(value);
        if (extension && fromStore(extension)) addTab(WEB_STORE + '/detail/' + extension.id);
        break;
      }
      case 'close-panel': if (panel === value) showPanel(''); break;
      case 'settings-section': if (panel) showPanel(value, true); break;
      case 'choose-wallpaper': case 'reset-wallpaper': void changeWallpaper(action); break;
      case 'import-home': case 'reset-home': void changeHome(action); break;
      case 'setting': changeOption(value); break;
      case 'restart-graphics':
        if (!privateMode && panel === 'performance' && services.graphicsStatus().restart) {
          try { services.restartGraphics(); } catch { notice('Paper couldn’t restart. Please restart it manually.'); }
        }
        break;
      case 'filter-import': case 'filter-update': void protectionAction(action).catch((error) => notice(error.message)); break;
      case 'update-check': if (panel === 'about') void checkUpdate(); break;
      case 'open-website': if (panel === 'about') addTab(website); break;
      case 'open-repository': if (panel === 'about') addTab(repository); break;
      case 'open-license': if (panel === 'about') addTab(license); break;
      case 'open-privacy': if (panel === 'about') addTab(privacy); break;
      case 'report-issue': if (panel === 'about') addTab(issues); break;
      case 'hide-element': void hideElement(tab).catch(() => {}); break;
      case 'clear-site': void clearSite(siteOrigin(tab?.url), tab); break;
      case 'passkeys':
        if (process.platform === 'win32') void shell.openExternal('ms-settings:savedpasskeys')
          .catch(() => notice('Open Windows Settings → Accounts → Passkeys.'));
        break;
      case 'generate-password': if (passwordPage()) void passwords.generate(passwordPage()); break;
      case 'fill-profile': void fillProfile().catch(() => notice('Paper couldn’t fill this form.')); break;
      case 'autofill-settings': if (!privateMode) showPanel('autofill'); break;
      case 'import-bookmarks': case 'export-bookmarks': case 'import-passwords': case 'export-passwords':
        void transfer(action).catch((error) => notice(error.message)); break;
      case 'add-extension': case 'remove-extension': case 'update-extension': case 'private-extension':
        void manageExtension(action, value).catch((error) => notice(error.message)); break;
      case 'default-browser':
        if (process.platform === 'win32') void shell.openExternal('ms-settings:defaultapps?registeredAppUser=Paper').catch(() => {});
        break;
      case 'history-page': if (panel === 'history') openLibraryItem({ kind: 'page', id: value }); break;
      case 'close': closeTab(Number.isInteger(value) ? value : activeId); break;
      case 'select': selectTab(value); break;
      case 'back':
        if (panel) navigateSettingsHistory(-1);
        else if (page?.navigationHistory.canGoBack()) {
          clearLoginAttempt(tab);
          tab.addressRevision++;
          page.navigationHistory.goBack();
        }
        break;
      case 'forward':
        if (panel) navigateSettingsHistory(1);
        else if (page?.navigationHistory.canGoForward()) {
          clearLoginAttempt(tab);
          tab.addressRevision++;
          page.navigationHistory.goForward();
        }
        break;
      case 'reload': case 'reload-hard': {
        const hard = action === 'reload-hard';
        if (panel) {
          if (hard) settingsView.webContents.reloadIgnoringCache();
          else settingsView.webContents.reload();
        } else if (homeView) homeView.webContents.reload();
        else if (tab?.loading && !hard) {
          page?.stop();
          if (page) restoreDocument(tab, page);
        }
        else if (tab?.error) load(tab, tab.url, true, tab.source);
        else if (page) {
          clearLoginAttempt(tab);
          tab.addressRevision++;
          if (hard) page.reloadIgnoringCache();
          else page.reload();
        }
        break;
      }
      case 'retry': load(tab, tab?.url); break;
      case 'navigate': submitAddress(value); break;
      case 'focus': focusAddress(true); break;
      case 'settings': showPanel('settings'); break;
      case 'history': if (!privateMode) showPanel('history'); break;
      case 'close-settings': if (panel === 'settings') showPanel(''); break;
      case 'close-history': if (panel === 'history') showPanel(''); break;
      case 'search-engine': if (panel === 'settings') changeSearchEngine(value); break;
      case 'clear-data': if (panel === 'privacy' || (privateMode && panel === 'settings')) clearBrowsingData(); break;
      case 'clear-history': if (panel === 'history') clearSearchHistory(); break;
      case 'preload-favorite': {
        if (privateMode || clearing || !settings.preloadPages || !window.isFocused()) break;
        const item = library.savedLink(value);
        if (item) void services.preloader.warm(item.url);
        break;
      }
      case 'open-favorite': case 'open-favorite-in-tab':
        openLibraryItem({ kind: 'favorite', id: value }, action === 'open-favorite-in-tab');
        break;
      case 'bookmark-menu': bookmarkMenu(value); break;
      case 'reorder-bookmark': {
        if (privateMode || !settings.toolbarBookmarks) break;
        const error = updateLibrary(() => library.moveBookmark(value));
        if (error) notice(error);
        break;
      }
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
          const items = matchingSuggestions(value.field, value.term);
          clearSuggestions('password');
          suggestions.update(value, items);
        }
        break;
      case 'suggest-step': if (value) suggestions.step(value); break;
      case 'suggest-dismiss':
        if (!privateMode && value) suggestions.dismiss(value, dismissLibrarySuggestion);
        break;
      case 'suggest-accept':
        if (value && !suggestions.accept(value) && value.fallback) submitAddress(value.fallback);
        break;
      case 'suggest-close': clearSuggestions(value); break;
      case 'show-passwords': if (!privateMode) passwords.showSaved(); break;
      case 'add-password': if (!privateMode) passwords.add(); break;
      case 'edit-password': if (!privateMode) passwords.edit(value); break;
      case 'remove-password': if (!privateMode) passwords.remove(value); break;
      case 'connection': if (!panel) showConnectionInfo(tab, value); break;
      case 'site-settings': if (panel === 'sites') openSiteSettings(value); break;
      case 'site-permission': if (panel === 'site') changeSitePermission(value); break;
      case 'site-reset': if (panel === 'site') resetSitePermissions(settingsRoute()?.origin); break;
      case 'site-clear': if (panel === 'site') void clearSite(settingsRoute()?.origin); break;
      case 'protection': blockerMenu(value); break;
      case 'menu': paperMenu(value); break;
    }
  }

  function plainF12(input) {
    return input.type === 'keyDown' && input.key === 'F12' && !input.shift && !input.meta && !input.control && !input.alt;
  }

  function installShortcuts(page, tab) {
    const handler = (event, input) => {
      if (input.type !== 'keyDown') return;
      if (tabCard.current) tabCard.hide();
      if (dialogs.isOpen) {
        event.preventDefault();
        dialogs.focus();
        return;
      }
      if (plainF12(input) && !privateMode && !panel && contents(activeTab())) {
        event.preventDefault();
        if (!input.isAutoRepeat) perform('devtools');
        return;
      }
      const key = input.key.toLowerCase();
      const command = isMac && input.meta;
      const shortcut = (input.control || command) && !input.alt;
      const unmodifiedControl = shortcut && !input.shift;
      const numberedTab = unmodifiedControl && /^[1-9]$/.test(key);
      const neighborKey = input.alt && !input.control && !input.meta && !input.shift && ['arrowleft', 'arrowright'].includes(key);
      if (numberedTab || neighborKey ||
          (input.control && !input.alt && key === 'tab')) {
        event.preventDefault();
        const ids = [...tabs.keys()];
        const offset = input.shift || key === 'arrowleft' ? -1 : 1;
        const neighbor = (ids.indexOf(activeId) + offset + ids.length) % ids.length;
        const target = numberedTab ? (key === '9' ? ids.at(-1) : ids[Number(key) - 1]) : ids[neighbor];
        if (target && target !== activeId) selectTab(target);
        return;
      }
      let action;
      if (unmodifiedControl) action = { n: 'new-window', l: 'focus', t: 'new', w: 'close', r: 'reload', d: 'duplicate',
        [command ? 'y' : 'h']: 'history', ',': 'settings', f: 'find', j: 'downloads', p: 'print', o: 'open-pdf', s: 'save-page', u: 'view-source',
        '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out', '0': 'zoom-reset' }[key];
      else if (shortcut && input.shift) action = { n: 'private-window', t: 'reopen', i: 'devtools',
        b: 'toggle-bookmarks-bar', o: 'books', '+': 'zoom-in', r: 'reload-hard',
        pageup: 'shift-tab-left', pagedown: 'shift-tab-right' }[key];
      else if (key === 'f5') action = input.shift ? 'reload-hard' : 'reload';
      else if (key === 'f11') action = 'fullscreen';
      else if (key === 'escape' && find) action = 'find-close';

      if (action) {
        event.preventDefault();
        perform(action);
      } else if (tab) {
        // Only input delivered to the page can make it eligible for an unload warning.
        tab.interacted = true;
      }
    };
    page.on('before-input-event', handler);
    return () => page.off('before-input-event', handler);
  }

  function trusted(event) {
    return window && !window.isDestroyed() && event.sender === window.webContents &&
      event.senderFrame === window.webContents.mainFrame && event.senderFrame.url === uiURL;
  }

  function trustedSettings(event) {
    const page = settingsView?.webContents;
    return Boolean(panel && page && !page.isDestroyed() && event.sender === page &&
      event.senderFrame && event.senderFrame === page.mainFrame && parseSettingsURL(event.senderFrame.url));
  }

  passwords = new Passwords(services.vault, {
    getWindow: () => window, currentPage: passwordPage,
    settingsVisible: () => !privateMode && panel === 'passwords' && Boolean(window && !window.isDestroyed()),
    sendSaved: ({ logins, error }) => {
      const icons = library.historyIcons();
      sendSettings('paper:saved-passwords', {
        logins: logins.map((login) => ({ ...login, icon: icons[login.origin] })), error,
      });
    },
    showDialog: (options) => dialogs.show(options),
    notify: notice, t,
  });
  favicons = new Favicons(browsing, { ...tabSettings, session: iconSession });
  const theme = () => appearanceTheme(settings);
  const overlay = () => ({
    color: '#00000000',
    symbolColor: privateMode || settings.themeMode === 'dark' ? '#dce1fa' : '#2c355c',
    height: TAB_ROW_HEIGHT,
  });
  const windowIcon = () => {
    const palette = process.platform === 'win32' ? 'blue' : theme();
    return path.join(__dirname, 'ui', palette === 'blue' ? 'logo.png' : `logo-${palette}.png`);
  };
  window = new BrowserWindow({
    width: 1260,
    height: 800,
    ...bounds,
    ...(update && visibleBounds(update.bounds, screen.getAllDisplays(), screen.getPrimaryDisplay())),
    minWidth: 640,
    minHeight: 460,
    show: false,
    backgroundColor: settings.themeMode === 'dark' ? '#15182c' : '#e8eeff',
    title: privateMode ? t('Paper · Private browsing') : 'Paper',
    titleBarStyle: 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 12, y: 10 } } : { icon: windowIcon(), titleBarOverlay: overlay() }),
    autoHideMenuBar: true,
    webPreferences: { ...tabSettings, session: chromeSession, preload: path.join(__dirname, 'preload.cjs') },
  });
  if (!isMac) window.setMenu(null);
  suggestions = new Suggestions(window, { ...tabSettings, session: chromeSession }, (item) => {
    if (item.kind === 'password') {
      const context = passwordSuggestion?.context;
      clearSuggestions('password');
      if (context) passwords.fillSuggestion(context, item.id);
    } else openLibraryItem(item);
  }, theme, language);
  tabCard = new TabHoverCard(window, { ...tabSettings, session: chromeSession }, (id) => {
    const tab = tabs.get(id);
    if (!tab || closing || dialogs.isOpen || !window.isFocused()) return;
    const settingsPage = settingsRoute(tab);
    const shared = Boolean(settingsPage || !tab.url || tab.error);
    const page = settingsPage ? settingsView?.webContents : shared ? window.webContents : contents(tab);
    const title = !shared && !tab.source && !tab.documentURL && page && !page.isDestroyed() && page.getTitle();
    return { title: title || displayTitle(tab), language: language(),
      memoryLabel: t(shared ? 'Shared browser RAM' : 'Estimated tab RAM'), unavailable: t('Unavailable'),
      kib: tabMemory(page, guests, shared), shared, theme: theme(), top: TAB_ROW_HEIGHT };
  });
  const toolbarChanged = () => {
    if (!closing) window.webContents.send('paper:toolbar-popup', dialogs?.current?.toolbarButton || extensionPanels?.current?.toolbarButton || null);
  };
  dialogs = new Dialogs(window, { ...tabSettings, session: chromeSession }, TAB_ROW_HEIGHT, CHROME_HEIGHT, () => {
    tabCard.hide();
    clearSuggestions();
  }, theme, toolbarChanged, language);
  extensionPanels = new ExtensionPanels(window, tabSettings, chromeSession, browsing, services.extensionViews, CHROME_HEIGHT, toolbarChanged);
  notices = new Notices(window, { ...tabSettings, session: chromeSession }, theme, language);
  const updateLanguage = () => {
    if (closing || window.isDestroyed()) return;
    if (privateMode) window.setTitle(t('Paper · Private browsing'));
    sentBookmarksRevision = undefined;
    sentFavoritesRevision = undefined;
    tabCard.hide();
    clearSuggestions();
    dialogs.dismissMenu();
  };
  const updateTheme = () => {
    if (!window || window.isDestroyed()) return;
    if (!isMac) {
      window.setTitleBarOverlay(overlay());
      if (process.platform !== 'win32') window.setIcon(windowIcon());
    }
    settingsView?.setBackgroundColor(settings.themeMode === 'dark' ? '#191b20' : '#eef2f7');
  };
  window.webContents.on('will-frame-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.setZoomMode('manual');
  window.webContents.on('zoom-changed', (_event, direction) => zoomFromSurface(direction === 'in' ? 1 : -1));
  window.on('resize', layout);
  window.on('focus', () => { lastFocus = Date.now(); });
  // On Windows isMaximized() returns false while a maximized window is minimized.
  window.on('maximize', () => { maximized = true; });
  window.on('unmaximize', () => { maximized = false; });
  window.on('enter-full-screen', layout);
  window.on('leave-full-screen', () => { browserFullscreen = showAddressInFullscreen = false; layout(); });
  window.on('blur', () => { tabCard.hide(); clearSuggestions(); dialogs.dismissMenu(); extensionPanels.close(false); });
  window.on('close', () => {
    closing = true;
    incomingTabFrame?.done();
    const drag = tabWindowDrag;
    tabWindowDrag = undefined;
    if (drag) {
      clearInterval(drag.timer);
      if (drag.floating && drag.source !== drag.floating) {
        drag.source.setDraggedTabPosition(null);
        if (drag.floating !== api && !drag.floating.window.isDestroyed()) drag.floating.window.close();
      }
    }
    tabCard.dispose();
    dialogs.dispose();
    extensionPanels.close(false);
    notices.dispose();
    suggestions.dispose();
    passwords.dispose();
    favicons.dispose();
    closedTabs.length = 0;
    services.beforeClose(api);
    if (blockUpdate) clearTimeout(blockUpdate);
    if (attached) window.contentView.removeChildView(attached);
    attached = undefined;
    closeHomeView();
    if (settingsView && !settingsView.webContents.isDestroyed()) settingsView.webContents.close();
    for (const id of tabs.keys()) closeTab(id, { replace: false, redraw: false });
    activeId = undefined;
  });
  window.on('closed', () => {
    services.closed(api);
    window = undefined;
    if (privateMode && !services.allWindows().some((entry) => entry.browsing === browsing)) {
      downloads.dispose();
      downloads.clear();
      services.downloadSessions.delete(browsing);
      void browsing.clearData().catch(() => {});
    }
  });

  function canNavigate(tab, url) {
    return Boolean(webURL(url) || (tab?.documentURL && tab.documentURL === url));
  }

  const api = {
    updateKey, updateSnapshot, previousFocus: lastFocus,
    refreshStart() {
      if (privateMode || closing || panel || !activeTab() || activeTab().url) return;
      if (homeView && customStart()) homeView.webContents.loadURL(homeURL).catch(() => {
        if (!closing && homeView) notice('Paper couldn’t open this start page.');
      });
      else showActivePage();
    },
    refreshHistory() { if (!privateMode && panel === 'history') publish(); },
    refreshPasswords() { void passwords.showSaved(); },
    clearProfile() { sendSettings('paper:profile-cleared'); },
    forgetClosed() { closedTabs.length = 0; },
    resetSessionTabs, finishClearing() { clearing = false; },
    openInTab: url => addTab(url),
    window, privateMode, browsing, activeTab, toggleSite, settings, publish, updateTheme, updateLanguage, releaseInactiveTabs,
    zoomFromSurface,
    refreshZoom(key) {
      if (key === SETTINGS_PAGE_ZOOM && settingsView && !settingsView.webContents.isDestroyed()) {
        settingsView.webContents.setZoomFactor(settings.zoomLevels?.[key] || 1);
      }
      if (zoomKey(activeTab()) === key) publish();
    },
    zoomFromOverlay(event, steps) {
      if (dialogs.isZoomSender(event)) {
        zoomFromSurface(steps);
        return true;
      }
      const fromSuggestions = suggestions.isVisibleSender(event);
      if (!fromSuggestions && !trustedSettings(event)) return false;
      if (fromSuggestions) clearSuggestions();
      zoomFromSurface(steps);
      return true;
    },
    publishStartPageStats() {
      if (!panel && !activeTab()?.url && settings.showBlockedRequests !== false) publish();
    },
    publishDownloads,
    extensionUnloaded(id) { extensionIcons.delete(id); extensionPanels.unload(id); },
    snapshot: () => ({ tabs: [...tabs.values()].map((tab) =>
      settingsPage(tab.sections?.[tab.sectionIndex])?.url || (!tab.source && webURL(tab.url)?.href) || ''),
      activeIndex: [...tabs.keys()].indexOf(activeId) }),
    accept(tab, replaceBlank, focus = true, before = null, tabHandoff) {
      if (replaceBlank && tabs.size === 1 && !activeTab()?.url) tabs.delete(activeId);
      tab.id = nextId++;
      if (tab.view) createView(tab, tab.view);
      tabs.set(tab.id, tab);
      if (tabs.has(before)) reorderTabs({ id: tab.id, before }, false);
      selectTab(tab.id, focus, tabHandoff && { ...tabHandoff, id: tab.id });
    },
    tabDropPoint(point, continuing = false) {
      if (closing || dialogs.isOpen || window.isDestroyed() || !window.isVisible() || window.isMinimized() || window.isFullScreen()) return;
      const bounds = window.getContentBounds();
      const x = point.x - bounds.x;
      const right = Math.min(tabStripRight ?? bounds.width - (isMac ? 0 : 140), bounds.width);
      const y = point.y - bounds.y;
      if (continuing && x >= tabStripLeft - 32 && x < right + 32 && y >= -24 && y < TAB_ROW_HEIGHT + 22) {
        return Math.min(right, Math.max(tabStripLeft, x));
      }
      if (x >= tabStripLeft && x < right && y >= 0 && y < TAB_ROW_HEIGHT) return x;
    },
    setDraggedTabPosition(position) {
      if (!closing && !window.isDestroyed()) window.webContents.send('paper:dragged-tab-position', position);
    },
    transferDraggedTab(tab, destination, before, tabHandoff) {
      return transferTab(tab, destination, false, false, before, tabHandoff);
    },
    waitForTabFrame(id) {
      incomingTabFrame?.done();
      return new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer);
          incomingTabFrame = undefined;
          resolve();
        };
        // A covered destination can be throttled. Bound the wait for its next frame.
        const timer = setTimeout(done, 80);
        incomingTabFrame = { id, done };
      });
    },
    completeDraggedTab(tab, focus, before) {
      if (tabs.get(tab.id) !== tab || closing || window.isDestroyed()) return;
      if (focus) {
        if (before !== undefined) reorderTabs({ id: tab.id, before }, false);
        window.focus();
        selectTab(tab.id);
      } else publish();
    },
    moveTab,
    installFromStore(tab, url) {
      const id = storeExtensionId(url);
      if (tab === activeTab() && id && id === storeExtensionId(tab.url)) {
        void installStoreExtension(tab).catch((error) => notice(error.message));
      }
    },
    open: (url) => { if (activeTab()?.url || panel) addTab(url); else load(activeTab(), url); },
    trusted, trustedSettings, writeAutofillProfile,
    settingsAction(name, value) { if (settingsActions.has(name)) perform(name, value); },
    perform, passwordIntent,
    editFavorite(change, bookmark) {
      if (privateMode || dialogs.isOpen || (bookmark ? panel !== 'bookmarks' :
          panel || activeTab()?.url || customStart() || settings.showFavorites === false)) return 'Open Bookmarks or a normal new tab to edit favorites.';
      if (bookmark) return updateLibrary(() => change?.remove === true ? library.removeBookmark(change.id) : library.saveBookmark(change));
      return updateLibrary(() => change?.remove === true ? library.removeFavorite(change.id) : library.saveFavorite(change));
    },
    pickSuggestion(event, token, index) {
      if (suggestions.isSender(event)) suggestions.pick(token, index);
    },
    dismissSuggestion(event, token, index) {
      if (privateMode || !suggestions.isSender(event)) return;
      const field = suggestions.state?.field;
      if (suggestions.dismissAt(token, index, dismissLibrarySuggestion)) {
        if (field === 'address') focusAddress();
        else window.webContents.focus();
      }
    },
    respondToDialog: (event, token, response, values) => dialogs.receive(event, token, response, values),
    noticeAction: (event, action, value) => notices.receive(event, action, value),
  };
  services.register(api);
  installShortcuts(window.webContents);
  const urls = initialTabs.length ? initialTabs : [''];
  const selected = Math.max(0, Math.min(activeIndex, urls.length - 1));
  for (const [index, url] of urls.entries()) {
    const tab = addTab(webURL(url)?.href || parseSettingsURL(url)?.url, false, update || (options.restoring && index !== selected));
    if (options.restoring && webURL(url)) tab.restored = true;
  }
  activeId = [...tabs.keys()][selected];
  if (update) {
    [...tabs.values()].forEach((tab, i) => restoreUpdateTab(tab, update.states[i], i === selected));
    // Release the serialized copies, especially large base64 document strings.
    delete update.states;
  }
  panel = settingsRoute()?.section || '';
  showActivePage();
  if (!hidden && !update) window.once('ready-to-show', () => {
    window.show();
    if (panel) settingsView.webContents.focus();
    else if (!activeTab()?.url) focusAddress();
  });
  await window.loadFile(uiPath);
  if (update && !hidden) {
    window.showInactive();
    if (update.maximized) window.maximize();
    if (update.fullscreen) {
      browserFullscreen = true;
      window.setFullScreen(true);
      layout();
    }
    if (update.minimized) window.minimize();
  }
  if (!sentTabs) publish(undefined, true);
  return api;
}

module.exports = { createBrowserWindow, uiRoot, tabSettings };
