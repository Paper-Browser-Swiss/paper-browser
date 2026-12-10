const { desktopCapturer } = require('electron');
const { webURL } = require('./urls.cjs');

function permissionNames(permission, details) {
  if (permission === 'media') {
    const types = details?.mediaTypes || [details?.mediaType];
    return [...new Set(types.map((type) => ({ audio: 'microphone', video: 'camera' })[type]).filter(Boolean))];
  }
  if (permission === 'geolocation' || permission === 'geolocation-approximate') return ['location'];
  if (permission === 'notifications') return ['notifications'];
  return [];
}

class Permissions {
  constructor(save) { this.save = save; }

  #origin(tab, href, mainFrame) {
    const page = webURL(tab?.url);
    const request = webURL(href);
    return mainFrame !== false && tab?.committed && !tab.error && page?.protocol === 'https:' &&
      request?.origin === page.origin ? page.origin : undefined;
  }

  check(tab, permission, href, details) {
    const origin = this.#origin(tab, href, details?.isMainFrame);
    const kinds = permissionNames(permission, details);
    return Boolean(origin && kinds.length && kinds.every((kind) => tab.settings.permissions?.[origin]?.[kind] === true));
  }

  async request(tab, permission, details) {
    const href = details?.requestingUrl;
    const origin = this.#origin(tab, href, details?.isMainFrame);
    const kinds = permissionNames(permission, details);
    if (!origin || !kinds.length || !tab.isForeground()) return false;
    const previous = tab.settings.permissions?.[origin];
    if (kinds.some((kind) => previous?.[kind] === false)) return false;
    if (kinds.every((kind) => previous?.[kind] === true)) return true;
    const navigation = tab.navigation;
    const { response } = await tab.showDialog({ title: 'Website permission', message: `Allow ${kinds.join(' and ')}?`,
      detail: origin, buttons: ['Block', 'Allow once', 'Always allow'], cancelId: 0 });
    if (navigation !== tab.navigation || !tab.isForeground()) return false;
    if (response === 2) {
      const permissions = tab.settings.permissions ||= {};
      permissions[origin] ||= {};
      for (const kind of kinds) permissions[origin][kind] = true;
      if (!tab.privateMode) this.save(tab.settings);
    }
    return response > 0;
  }

  async display(tab, { securityOrigin, userGesture, videoRequested, frame }) {
    const origin = this.#origin(tab, securityOrigin, true);
    if (!origin || !videoRequested || !userGesture || !tab.isForeground() || frame !== tab.view?.webContents.mainFrame) return {};
    const navigation = tab.navigation;
    const sources = (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })).slice(0, 15);
    if (!sources.length || navigation !== tab.navigation || !tab.isForeground()) return {};
    const { response } = await tab.showDialog({ title: 'Share your screen', message: origin,
      detail: 'Choose the screen or window to share.', buttons: ['Cancel', ...sources.map(({ name }) => name.slice(0, 120))], cancelId: 0 });
    return navigation === tab.navigation && tab.isForeground() && sources[response - 1] ? { video: sources[response - 1] } : {};
  }
}

module.exports = { Permissions, permissionNames };
