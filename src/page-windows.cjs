const { screen } = require('electron');
const { webURL } = require('./urls.cjs');
const { permissionValue } = require('./site-permissions.cjs');

// Child windows share their opener's profile, but never gain the IPC privileges of a browser tab.
const popupOpeners = new WeakMap();
const popupOpener = page => popupOpeners.get(page);

function popupOptions(owner, features, preferences) {
  const bounds = owner.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  function dimension(name, fallback, min, max) {
    const requested = features.match(new RegExp('(?:^|,)\\s*' + name + '\\s*=\\s*(\\d+)', 'i'));
    return Math.min(max, Math.max(min, Number(requested?.[1]) || fallback));
  }
  const width = dimension('width', 520, 320, area.width);
  const height = dimension('height', 700, 280, area.height);
  const center = (start, size, offset, available, length) =>
    Math.max(offset, Math.min(offset + available - length, Math.round(start + (size - length) / 2)));
  return {
    width, height,
    x: center(bounds.x, bounds.width, area.x, area.width, width),
    y: center(bounds.y, bounds.height, area.y, area.height, height),
    frame: true, show: false, title: 'Paper', autoHideMenuBar: true, fullscreenable: false,
    webPreferences: preferences,
  };
}

function configurePopup(popup, tab) {
  const page = popup.webContents;
  popupOpeners.set(page, tab);
  tab.popupCount = (tab.popupCount || 0) + 1;
  page.once('destroyed', () => {
    popupOpeners.delete(page);
    tab.popupCount--;
  });
  if (process.platform !== 'darwin') popup.setMenu(null);
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  const restrict = (event) => {
    if (event.isMainFrame && !webURL(event.url) && event.url !== 'about:blank') event.preventDefault();
  };
  page.on('will-frame-navigate', restrict);
  page.on('will-redirect', restrict);
  // Keep the committed origin in native chrome, even when a site changes its own title.
  popup.on('page-title-updated', event => event.preventDefault());
  const updateTitle = () => {
    const origin = webURL(page.getURL())?.origin;
    popup.setTitle(origin ? origin + ' — Paper' : 'Paper');
  };
  page.on('did-navigate', updateTitle);
  page.on('did-navigate-in-page', updateTitle);
  page.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (process.platform === 'darwin' ? input.meta : input.control) &&
        input.key.toLowerCase() === 'w') {
      event.preventDefault();
      popup.close();
    }
  });
  updateTitle();
  popup.show();
}

function installPageWindows(page, tab, on, preferences, openTab) {
  // Electron's window-open details omit user activation. Consume one recent browser input per popup.
  let activation;
  function activate() {
    if (tab.isForeground() && tab.owner().isFocused()) {
      activation = { navigation: tab.navigation, time: performance.now() };
    }
  }
  on('before-mouse-event', (_event, input) => {
    if (input.type === 'mouseDown' && input.button === 'left') activate();
  });
  on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && !input.isAutoRepeat && !input.control && !input.meta && !input.alt &&
        (input.key === 'Enter' || input.key === ' ')) activate();
  });
  on('did-create-window', popup => configurePopup(popup, tab));
  page.setWindowOpenHandler(({ url, disposition, features, postBody }) => {
    const triggered = activation && activation.navigation === tab.navigation && performance.now() - activation.time < 2000;
    activation = undefined;
    if (disposition === 'new-window') {
      const permission = permissionValue(tab.settings, tab.siteOrigin, 'popups');
      if (tab.isForeground() && (webURL(url) || url === 'about:blank') &&
          (permission === 'allow' || (permission === 'default' && triggered && tab.owner().isFocused()))) {
        // Let Chromium keep the native WindowProxy, opener messaging and form submission.
        return { action: 'allow', overrideBrowserWindowOptions: popupOptions(tab.owner(), features, preferences) };
      }
    } else if (webURL(url) && ['foreground-tab', 'background-tab'].includes(disposition)) {
      const foreground = disposition === 'foreground-tab';
      if (postBody) {
        if (permissionValue(tab.settings, tab.siteOrigin, 'popups') === 'block') return { action: 'deny' };
        // Chromium owns the request, including multipart data and the opener relationship.
        return { action: 'allow', outlivesOpener: true, createWindow: options => openTab(url, foreground, options.webContents) };
      }
      openTab(url, foreground);
    }
    return { action: 'deny' };
  });
}

module.exports = { installPageWindows, popupOpener };
