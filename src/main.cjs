const { translate } = require('./ui/language.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, powerMonitor, protocol, safeStorage, session,
} = require('electron');
const { configureSession, siteKey, videoSites } = require('./privacy.cjs');
const { webURL } = require('./urls.cjs');
const { readSettings, saveSettings } = require('./settings.cjs');
const { PagePreloader } = require('./page-preload.cjs');
const { Taskbar, taskbarCommand } = require('./taskbar.cjs');
const { PasswordVault } = require('./password-vault.cjs');
const { Library } = require('./library.cjs');
const { createBrowserWindow, uiRoot } = require('./browser-window.cjs');
const { popupOpener } = require('./page-windows.cjs');
const { SessionState, writeJSON, readWindows } = require('./session-state.cjs');
const { UpdateSession } = require('./update-session.cjs');
const { Documents } = require('./documents.cjs');
const { Downloads } = require('./downloads.cjs');
const { Permissions } = require('./permissions.cjs');
const { Protection } = require('./protection.cjs');
const { BlockedRequests } = require('./blocked-requests.cjs');
const { Updates } = require('./updates.cjs');
const { systemClockFormat } = require('./system-clock.cjs');
const { createUpdateWindow, cleanUpdateWindows } = require('./update-window.cjs');
const { Autofill } = require('./autofill.cjs');
const { Wallpaper } = require('./wallpaper.cjs');
const { CustomHome } = require('./custom-home.cjs');
const { isExtensionPage } = require('./extension-panels.cjs');
const { stageStoreExtension } = require('./web-store.cjs');
const { PrivateExtensions } = require('./private-extensions.cjs');
const { parseSettingsURL, registerSettingsPages } = require('./settings-pages.cjs');
const smokeTest = !app.isPackaged && process.argv.includes('--paper-smoke-test');

app.setName('Paper');
const windowsShell = process.platform === 'win32' && app.isPackaged;
if (windowsShell) app.setAppUserModelId('com.lhauri.paper');
let launchTask = windowsShell && taskbarCommand(process.argv.slice(1));
const queuedTasks = [];
app.enableSandbox();
app.commandLine.appendSwitch('site-per-process');
protocol.registerSchemesAsPrivileged([
  { scheme: 'paper-document', privileges: { standard: true, secure: true, stream: true } },
  { scheme: 'paper', privileges: { standard: true, secure: true } },
]);
if (smokeTest) {
  process.on('uncaughtException', error => { console.error(error); app.exit(1); });
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'paper-smoke-')));
  app.commandLine.appendSwitch('no-proxy-server');
  const mappings = ['MAP *.paper.test 127.0.0.1', 'MAP 360tag.net 127.0.0.1', 'MAP ad.doubleclick.net 127.0.0.1'];
  if (process.env.PAPER_SMOKE_VIDEO_FIXTURE === '1') mappings.push('MAP m.youtube.com 127.0.0.1');
  app.commandLine.appendSwitch('host-resolver-rules', mappings.join(', '));
}

// Chromium must receive the saved graphics preference before app.ready.
const settingsPath = path.join(app.getPath('userData'), 'settings.json');
const installOptions = windowsShell && path.join(app.getPath('userData'), 'install-options.txt');
const settings = readSettings(settingsPath, installOptions);
const accelerationAtLaunch = settings.hardwareAcceleration !== false;
if (!accelerationAtLaunch) app.disableHardwareAcceleration();
let graphics = 'Checking graphics';
app.on('gpu-info-update', () => {
  const status = app.getGPUFeatureStatus().gpu_compositing;
  const next = !app.isHardwareAccelerationEnabled() ? 'Hardware acceleration is off' :
    status?.startsWith('enabled') ? 'Hardware acceleration is active' : 'Using software rendering';
  if (graphics === next) return;
  graphics = next;
  services?.publishAll();
});

function lockLocalSession(partition, { decodeImages, wallpaper } = {}) {
  const local = session.fromPartition(partition);
  local.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, ({ url, resourceType }, respond) =>
    respond({ cancel: !(url.startsWith(uiRoot) || (decodeImages && url.startsWith('data:')) ||
      wallpaper?.allows(url, resourceType)) }));
  local.setPermissionCheckHandler(() => false);
  local.setPermissionRequestHandler((_page, _permission, decide) => decide(false));
  if (wallpaper) local.protocol.handle('paper', (request) => wallpaper.response(request));
  return local;
}

let services;
let requestedLinks = process.argv.slice(1).map((arg) => webURL(arg)?.href).filter(Boolean);
let preserveStartupLinks;

function recoverStartupLinks(file) {
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(saved?.windows)) return { tabs: [], activeIndex: 0, windows: readWindows(saved.windows) };
    const links = Array.isArray(saved) ? saved : saved?.tabs;
    if (!Array.isArray(links)) return { tabs: [], activeIndex: 0 };
    const tabs = links.slice(0, 20).filter((url) => typeof url === 'string' && url.length <= 16_384)
      .map((url) => url === '' ? '' : webURL(url)?.href || parseSettingsURL(url)?.url)
      .filter((url) => url !== undefined);
    return { tabs, activeIndex: Number.isInteger(saved.activeIndex) ? saved.activeIndex : 0 };
  } catch { return { tabs: [], activeIndex: 0 }; }
  finally {
    try { fs.rmSync(file, { force: true }); } catch { /* Continue opening the browser. */ }
  }
}

function exitDataTypes(options) {
  const types = [];
  if (options.clearExitCookies !== false) {
    types.push('cookies', 'indexedDB', 'localStorage', 'serviceWorkers', 'fileSystems', 'webSQL', 'backgroundFetch');
  }
  if (options.clearExitCache !== false) types.push('cache');
  return types;
}

async function start() {
  // Only the primary process calls start. Warn before any session handoff,
  // extension initialization, update request, or navigation can take place.
  if (!smokeTest && !await require('./end-of-support.cjs').confirmStartup(dialog, settings.language)) {
    app.quit();
    return;
  }

  if (installOptions && fs.existsSync(installOptions)) {
    if (!fs.existsSync(settingsPath)) saveSettings(settingsPath, settings);
    await fs.promises.unlink(installOptions).catch(() => {});
  }
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
    ]));
  }
  const directory = app.getPath('userData');
  const taskbar = windowsShell ? new Taskbar(app, safeStorage, path.join(directory, 'recently-closed.bin'), settings) : null;
  const temp = app.getPath('temp');
  const updates = new Updates(temp, { openProgress: (job) => createUpdateWindow(job, settings) });
  if (windowsShell && updates.supported && !smokeTest) void cleanUpdateWindows(temp);
  const pendingLinks = path.join(directory, 'update-startup-links.json');
  const updateSession = new UpdateSession(path.join(directory, 'update-session.bin'), safeStorage);
  const clearHistory = () => settings.clearOnExit && settings.clearExitHistory;
  const resumed = clearHistory() ? [] : await updateSession.read();
  // Consume the handoff even on a manual relaunch after an interrupted install.
  // A crashing page must not create a permanent restart loop.
  await updateSession.clear().catch(() => console.warn('Paper could not remove the update session.'));
  const recovery = recoverStartupLinks(pendingLinks);
  requestedLinks.unshift(...recovery.tabs);
  // Start network I/O before reading the local library and protection caches.
  const updating = updates.applyAtStartup({
    enabled: !smokeTest && !launchTask && !resumed.length && settings.autoUpdates !== false,
    restarted: process.argv.includes('--updated'),
    beforeLaunch() {
      preserveStartupLinks = () => {
        if (recovery.windows?.length) {
          const [first, ...others] = recovery.windows;
          writeJSON(pendingLinks, { windows: [{ ...first, tabs: [...first.tabs, ...requestedLinks] }, ...others] });
        } else if (requestedLinks.length) writeJSON(pendingLinks, {
          tabs: requestedLinks.filter((url) => url.length <= 16_384).slice(0, 20),
          activeIndex: recovery.activeIndex,
        });
      };
      preserveStartupLinks();
    },
  });
  const windows = new Map();
  const guests = new Map();
  const extensionViews = new Map();
  const state = new SessionState(path.join(directory, 'session.json'),
    () => settings.restoreSession !== false && !(settings.clearOnExit && settings.clearExitHistory));
  const documents = new Documents();
  const library = new Library(path.join(directory, 'library.json'));
  if (settings.autoFavorites === false) library.clearAutomaticFavorites();
  const vault = new PasswordVault(path.join(directory, 'passwords.bin'), safeStorage, () => {
    for (const entry of windows.values()) entry.refreshPasswords();
  });
  const autofill = new Autofill(new PasswordVault(path.join(directory, 'autofill.bin'), safeStorage));
  const permissions = new Permissions((value) => saveSettings(settingsPath, value), () => publishAll());
  const protection = new Protection(directory);
  const downloadSessions = new WeakMap();
  const downloadStaging = path.join(directory, 'download-review');
  Downloads.cleanStaging(downloadStaging);
  app.on('will-quit', () => downloadSessions.get(regular)?.dispose());
  const regular = session.fromPartition('persist:paper-web');
  const iconSession = lockLocalSession('paper-icons', { decodeImages: true });
  const settingsSession = session.fromPartition('paper-settings');
  const wallpaper = new Wallpaper(path.join(directory, 'wallpaper.webp'), {
    session: iconSession, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false,
  });
  const customHome = new CustomHome(path.join(directory, 'start-page.html'));
  await Promise.all([wallpaper.load(), customHome.load()]);
  if (await updating) return;
  if (preserveStartupLinks) {
    preserveStartupLinks = undefined;
    recoverStartupLinks(pendingLinks);
  }
  if (smokeTest && process.env.PAPER_CHECK) require('../scripts/regression-smoke.cjs').prepare({ state, requestedLinks, exitDataTypes });
  const restored = resumed.length ? resumed : recovery.windows?.length ? recovery.windows :
    settings.restoreSession !== false ? state.read() : [];
  const wheelZoomPreload = { type: 'frame', filePath: path.join(__dirname, 'page-zoom-preload.cjs') };
  const chromeSession = lockLocalSession('paper-chrome', { wallpaper });
  chromeSession.registerPreloadScript({ ...wheelZoomPreload,
    includeGlobs: ['index.html', 'suggestions.html', 'dialog.html'].map((file) => uiRoot + file) });
  settingsSession.registerPreloadScript({ ...wheelZoomPreload, matches: ['paper://settings/*'] });
  registerSettingsPages(settingsSession, wallpaper);
  let privateSerial = 0;
  let quitting = false;
  let exitCleaned = false;
  const regularWindows = () => [...windows.values()].filter((entry) => !entry.privateMode);
  const privateExtensions = new PrivateExtensions(() => new Set([...windows.values()]
    .filter(entry => entry.privateMode).map(entry => entry.browsing)));
  let memoryTimer;
  const snapshots = () => regularWindows().map((entry) => entry.snapshot());
  const publishAll = () => { for (const entry of windows.values()) entry.publish(); };
  let onBattery = powerMonitor.onBatteryPower;
  const savingEnergy = () => Boolean(settings.energySaver && onBattery);
  const preloader = new PagePreloader(regular, () => settings.preloadPages === true && !savingEnergy(),
    url => protection.dangerous(url));
  let pendingRefresh = false;
  function refreshFilters() {
    pendingRefresh = Boolean(settings.autoFilterUpdates && savingEnergy());
    if (settings.autoFilterUpdates && !pendingRefresh) void protection.refresh().catch(() => {});
  }
  function powerChanged(battery) {
    onBattery = battery;
    if (savingEnergy()) preloader.cancel();
    if (pendingRefresh && !savingEnergy()) refreshFilters();
    publishAll();
  }
  powerMonitor.on('on-battery', () => powerChanged(true));
  powerMonitor.on('on-ac', () => powerChanged(false));
  const favoriteTimer = setInterval(() => {
    if (library.expireFavorites()) publishAll();
  }, 60 * 60_000);
  favoriteTimer.unref();
  powerMonitor.on('resume', () => {
    library.expireFavorites();
    powerChanged(powerMonitor.onBatteryPower);
  });
  const blockedRequests = new BlockedRequests(path.join(directory, 'blocked-requests.json'), () => {
    for (const entry of regularWindows()) entry.publishStartPageStats();
  });

  function configure(browsing, privateMode) {
    browsing.registerPreloadScript(wheelZoomPreload);
    browsing.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'video-filter-preload.cjs'),
      matches: ['https://*.youtube.com/*', 'https://*.youtube-nocookie.com/*'] });
    documents.attach(browsing);
    const downloads = new Downloads(guests, () => {
      for (const entry of windows.values()) if (entry.browsing === browsing) entry.publishDownloads();
    }, url => protection.dangerous(url), privateMode ? undefined : path.join(directory, 'downloads.json'), undefined, downloadStaging);
    downloads.attach(browsing);
    downloadSessions.set(browsing, downloads);
    browsing.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'site-privacy-preload.cjs') });
    if (!privateMode) browsing.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'update-page-preload.cjs'),
      matches: ['http://*/*', 'https://*/*'] });
    if (!privateMode) browsing.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'store-preload.cjs'),
      matches: ['https://chromewebstore.google.com/*'] });
    configureSession(browsing, () => protection.engine, guests, settings, {
      permissions, threat: (url) => protection.dangerous(url),
      onBlockedRequest: privateMode ? undefined : () => blockedRequests.record(),
      allowsExtensionPage: (id, url) => !privateMode && isExtensionPage(extensionViews.get(id), url),
    });
  }

  function configureOptions(name) {
    if (name === 'autoFavorites' && !settings.autoFavorites) library.clearAutomaticFavorites();
    if (['restoreSession', 'clearOnExit', 'clearExitHistory'].includes(name)) state.write(snapshots());
    if (!settings.preloadPages || savingEnergy()) preloader.cancel();
    if (name === 'energySaver' && pendingRefresh && !savingEnergy()) refreshFilters();
    if (name === 'memorySaver') {
      clearInterval(memoryTimer);
      if (settings.memorySaver) {
        memoryTimer = setInterval(() => {
          for (const entry of regularWindows()) entry.releaseInactiveTabs();
        }, 60_000);
        memoryTimer.unref();
      }
    }
    if (['searchEngine', 'searchKeyword', 'customSearch', 'showClock', 'clockFormat'].includes(name)) {
      for (const entry of windows.values()) {
        if (entry.privateMode) entry.settings[name] = settings[name];
      }
    }
    if (name === 'language') {
      for (const entry of windows.values()) {
        if (entry.privateMode) entry.settings.language = settings.language;
        entry.updateLanguage();
      }
      taskbar?.refresh();
    }
    if (name === 'theme' || name === 'themeMode') for (const entry of windows.values()) {
      if (entry.privateMode) entry.settings[name] = settings[name];
      entry.updateTheme();
    }
    if (name === 'websiteTheme') nativeTheme.themeSource = settings.websiteTheme || 'system';
    if (name === 'secureDns') {
      const dns = settings.secureDns;
      const templates = { cloudflare: 'https://cloudflare-dns.com/dns-query', quad9: 'https://dns.quad9.net/dns-query' };
      app.configureHostResolver({ secureDnsMode: templates[dns] ? 'secure' : dns === 'off' ? 'off' : 'automatic',
        ...(templates[dns] && { enableBuiltInResolver: true, secureDnsServers: [templates[dns]] }) });
    }
  }

  services = {
    settings, settingsPath, settingsSession, guests, extensionViews, library, vault, documents, downloadSessions, protection,
    blockedRequests, updates, autofill, savingEnergy, preloader, taskbar, stageStoreExtension, privateExtensions,
    openTask(command) {
      const saved = command.startsWith('--paper-reopen=') ? services.taskbar?.take(command) : undefined;
      if (saved?.tabs.length === 1) {
        const regular = regularWindows().at(-1);
        if (regular) {
          if (regular.window.isMinimized()) regular.window.restore();
          regular.window.focus();
          regular.openInTab(saved.tabs[0]);
          return;
        }
      }
      return services.open(saved ? { ...saved, restoring: true } :
        { privateMode: command === '--paper-private-window', tabs: [''] });
    },
    engine: () => protection.engine,
    chromeSession,
    iconSession,
    wallpaper,
    customHome,
    systemClockFormat: systemClockFormat(),
    open: (options) => createBrowserWindow(services, options).catch((error) => {
      console.error(error);
      if (!smokeTest) dialog.showErrorBox(translate(settings.language, 'Paper couldn’t open a window'), error.message);
      else throw error;
    }),
    allWindows: () => [...windows.values()],
    sessionFor(privateMode) {
      if (!privateMode) return regular;
      const volatile = session.fromPartition('paper-private-' + ++privateSerial, { cache: false });
      configure(volatile, true);
      privateExtensions.configure(volatile);
      return volatile;
    },
    savePreferences(value) { saveSettings(settingsPath, value); },
    graphicsStatus: () => ({ status: graphics, restart: (settings.hardwareAcceleration !== false) !== accelerationAtLaunch }),
    restartGraphics() {
      if (quitting || !services.graphicsStatus().restart) return;
      writeJSON(pendingLinks, { windows: snapshots() });
      try {
        app.relaunch({ args: app.isPackaged ? [] : [app.getAppPath()] });
        app.quit();
      } catch (error) { recoverStartupLinks(pendingLinks); throw error; }
    },
    async prepareUpdateRestart() {
      if (clearHistory()) return;
      const entries = regularWindows();
      const keys = entries.map(entry => entry.updateKey());
      const budget = { remaining: 44 * 1024 * 1024 };
      const saved = await Promise.all(entries.map(entry => entry.updateSnapshot(budget)));
      if (clearHistory()) return;
      const rollback = await updateSession.save(saved);
      // Abort rather than restore stale tabs if the user changed windows during capture.
      const current = regularWindows();
      if (clearHistory() || current.length !== entries.length || entries.some((entry, i) =>
        current[i] !== entry || entry.updateKey() !== keys[i])) {
        await rollback?.();
        throw new Error('Your tabs changed. Please try the update again.');
      }
      return rollback;
    },
    publishAll,
    configureOptions,
    register: (entry) => windows.set(entry.window.webContents.id, entry),
    saveSession: () => state.write(snapshots()),
    changed: () => { if (!quitting) state.queue(snapshots); },
    beforeClose(entry) {
      if (quitting || entry.privateMode) return;
      services.taskbar?.remember(entry.snapshot());
      const remaining = regularWindows().filter((candidate) => candidate !== entry);
      state.write(remaining.length ? remaining.map((candidate) => candidate.snapshot()) : [entry.snapshot()]);
    },
    closed(entry) { for (const [id, candidate] of windows) if (candidate === entry) windows.delete(id); },
  };
  configure(regular, false);
  regular.extensions.on('extension-loaded', publishAll);
  regular.extensions.on('extension-unloaded', (_event, { id }) => {
    privateExtensions.set(id, null);
    for (const entry of regularWindows()) entry.extensionUnloaded(id);
    publishAll();
  });
  configureOptions('websiteTheme');
  configureOptions('memorySaver');
  if (settings.secureDns) configureOptions('secureDns');
  for (const directory of settings.extensions || []) {
    try {
      const extension = await regular.extensions.loadExtension(directory, { allowFileAccess: false });
      await privateExtensions.restore(extension, settings.privateExtensions?.[extension.id]);
    } catch (error) { console.warn('Paper could not load an extension:', error.message); }
  }

  const caller = (event) => {
    const entry = windows.get(event.sender.id);
    return entry?.trusted(event) ? entry : undefined;
  };
  ipcMain.on('paper:ready', (event) => caller(event)?.publish(undefined, true));
  ipcMain.on('paper:scroll-position', (event, x, y) => {
    const tab = guests.get(event.sender.id);
    if (tab && event.senderFrame === event.sender.mainFrame && event.sender.getURL() === tab.url &&
        Number.isFinite(x) && Number.isFinite(y)) tab.scroll = { x, y };
  });
  ipcMain.on('paper:document-edited', (event) => {
    const tab = guests.get(event.sender.id);
    if (tab) tab.edited = tab.interacted = true;
  });
  ipcMain.on('paper:action', (event, name, value) => caller(event)?.perform(name, value));
  const settingsCaller = (event) => [...windows.values()].find((entry) => entry.trustedSettings(event));
  ipcMain.on('paper:settings-ready', (event) => settingsCaller(event)?.publish(undefined, true));
  ipcMain.on('paper:settings-action', (event, name, value) => settingsCaller(event)?.settingsAction(name, value));
  ipcMain.on('paper:wheel-zoom', (event, steps) => {
    if (!Number.isInteger(steps) || steps === 0 || Math.abs(steps) > 25) return;
    const chrome = caller(event);
    if (chrome) {
      chrome.zoomFromSurface(steps);
      return;
    }
    const tab = guests.get(event.sender.id);
    if (tab) {
      if (event.senderFrame?.top === event.sender.mainFrame) tab.zoomFromWheel(steps);
      return;
    }
    for (const entry of windows.values()) if (entry.zoomFromOverlay(event, steps)) break;
  });
  ipcMain.on('paper:private-content', (event) => {
    event.returnValue = privateExtensions.forFrame(event, guests.get(event.sender.id));
  });
  ipcMain.on('paper:store-install', (event) => {
    const tab = guests.get(event.sender.id);
    if (!tab || event.senderFrame !== event.sender.mainFrame) return;
    const owner = tab.owner();
    if (owner && !owner.isDestroyed()) windows.get(owner.webContents.id)?.installFromStore(tab, event.senderFrame?.url);
  });
  ipcMain.on('paper:video-scriptlets', (event, url) => {
    const tab = guests.get(event.sender.id);
    const target = typeof url === 'string' && url.length <= 16_384 && webURL(url);
    const site = target && siteKey(target.href);
    const protectedVideo = Boolean(tab && !tab.source && event.senderFrame && event.senderFrame === event.sender.mainFrame &&
      target?.protocol === 'https:' && webURL(tab.url)?.origin === target.origin &&
      videoSites.has(site) && !tab.settings.siteExceptions.has(site));
    event.returnValue = protectedVideo && { titles: tab.settings.originalVideoTitles !== false };
  });
  ipcMain.on('paper:restrict-fingerprinting', (event) => {
    const tab = guests.get(event.sender.id) || popupOpener(event.sender);
    event.returnValue = Boolean(tab?.settings.fingerprintProtection && event.senderFrame);
  });
  ipcMain.on('paper:password-intent', (event, intent, url, value) => {
    const tab = guests.get(event.sender.id);
    if (!tab || tab.privateMode) return;
    const window = tab.owner();
    if (window && !window.isDestroyed()) windows.get(window.webContents.id)?.passwordIntent(event, intent, url, value).catch(() => {});
  });
  for (const [channel, method] of [['paper:suggestion-pick', 'pickSuggestion'], ['paper:suggestion-dismiss', 'dismissSuggestion'],
    ['paper:dialog-response', 'respondToDialog'],
    ['paper:notice-action', 'noticeAction']]) {
    ipcMain.on(channel, (event, ...args) => { for (const entry of windows.values()) entry[method](event, ...args); });
  }
  ipcMain.handle('paper:edit-favorite', (event, change) =>
    caller(event)?.editFavorite(change, false) ?? settingsCaller(event)?.editFavorite(change, true) ??
    'Open a regular new tab or Bookmarks to edit favorites.');
  ipcMain.handle('paper:write-autofill-profile', (event, action, value) =>
    settingsCaller(event)?.writeAutofillProfile(action, value) ?? false);
  app.on('before-quit', (event) => {
    updates.stopMonitoring();
    if (settings.clearOnExit && settings.clearExitHistory) taskbar?.clear();
    else taskbar?.refresh();
    quitting = true;
    preloader.cancel();
    clearInterval(memoryTimer);
    blockedRequests.flush();
    clearInterval(favoriteTimer);
    library.flush();
    if (regularWindows().length) state.write(snapshots());
    if (settings.clearOnExit && !exitCleaned) {
      event.preventDefault();
      exitCleaned = true;
      const dataTypes = exitDataTypes(settings);
      try { if (settings.clearExitHistory) library.clearHistory(); } catch { /* Shutdown still proceeds. */ }
      (dataTypes.length ? regular.clearData({ dataTypes }) : Promise.resolve())
        .catch((error) => console.warn('Paper could not clear site data:', error.message)).finally(() => app.quit());
    }
  });

  if (resumed.length && launchTask) {
    queuedTasks.unshift(launchTask);
    launchTask = undefined;
  }
  const first = launchTask ? await services.openTask(launchTask) : await services.open(restored.length ? { ...restored[0], restoring: true, hidden: smokeTest } : {
    hidden: smokeTest, tabs: requestedLinks.length ? requestedLinks : [settings.startupPage],
    activeIndex: recovery.activeIndex,
  });
  if (!launchTask) for (const entry of restored.slice(1)) await services.open({ ...entry, restoring: true, hidden: smokeTest });
  if (resumed.length && !smokeTest) {
    const foreground = regularWindows().filter(entry => !entry.window.isMinimized())
      .sort((a, b) => b.previousFocus - a.previousFocus)[0];
    foreground?.window.focus();
  }
  if (!launchTask && restored.length && requestedLinks.length) {
    for (const url of requestedLinks) first.openInTab(url);
    if (!smokeTest) first.window.focus();
  }
  requestedLinks = [];
  launchTask = undefined;
  for (const task of queuedTasks.splice(0)) await services.openTask(task);
  if (!smokeTest && app.isPackaged) {
    updates.monitor(() => settings.hourlyUpdates !== false && regularWindows().length > 0, publishAll);
    setTimeout(refreshFilters, 30_000).unref();
    setInterval(refreshFilters, 12 * 60 * 60 * 1000).unref();
  }
  if (smokeTest) {
    const { runSmokeTest } = require('../scripts/smoke.cjs');
    await runSmokeTest({ window: first.window, activeTab: first.activeTab, siteExceptions: settings.siteExceptions, toggleSite: first.toggleSite, services });
    app.quit();
  }
}

app.on('certificate-error', (event, _contents, _url, _error, decide) => {
  event.preventDefault();
  decide(false);
});
app.on('window-all-closed', () => { if (!smokeTest) app.quit(); });

if (smokeTest || app.requestSingleInstanceLock()) {
  function openLinks(args) {
    const task = windowsShell && taskbarCommand(args);
    if (task) {
      if (services) void services.openTask(task);
      else queuedTasks.push(task);
      return;
    }
    const urls = args.map((arg) => webURL(arg)?.href).filter(Boolean);
    if (!services) {
      requestedLinks.push(...urls);
      try { preserveStartupLinks?.(); } catch { /* A restart may already be in progress. */ }
      return;
    }
    const entry = services.allWindows().findLast((candidate) => !candidate.privateMode);
    if (!entry) { void services.open({ tabs: urls }); return; }
    if (entry.window.isMinimized()) entry.window.restore();
    entry.window.focus();
    for (const url of urls) entry.open(url);
  }
  app.on('second-instance', (_event, args) => openLinks(args.slice(1)));
  app.on('open-url', (event, url) => {
    event.preventDefault();
    if (webURL(url)) openLinks([url]);
  });
  app.whenReady().then(start).catch((error) => {
    console.error(error);
    if (!smokeTest) dialog.showErrorBox(translate(settings.language, 'Paper couldn’t start'), error.message);
    app.exit(1);
  });
} else app.quit();
