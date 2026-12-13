const { translate } = require('./ui/language.js');
const { desktopCapturer } = require('electron');
const { webURL } = require('./urls.cjs');
const { sitePermissions, permissionValue } = require('./site-permissions.cjs');

function permissionNames(permission, details) {
  if (permission === 'media') {
    const types = details?.mediaTypes || [details?.mediaType];
    return [...new Set(types.map((type) => ({ audio: 'microphone', video: 'camera' })[type]).filter(Boolean))];
  }
  if (permission === 'geolocation' || permission === 'geolocation-approximate') return ['location'];
  if (permission === 'notifications') return ['notifications'];
  if (permission === 'clipboard-read') return ['clipboard'];
  return [];
}

class Permissions {
  constructor(save, changed) { this.save = save; this.changed = changed; }

  #origin(tab, href, mainFrame) {
    const page = webURL(tab?.url);
    const request = webURL(href);
    return mainFrame !== false && tab?.committed && !tab.error && page?.protocol === 'https:' &&
      request?.origin === page.origin ? page.origin : undefined;
  }

  check(tab, permission, href, details) {
    const origin = this.#origin(tab, href, details?.isMainFrame);
    // Chromium separates gesture-backed, sanitized copies from clipboard reads.
    if (permission === 'clipboard-sanitized-write') {
      const page = tab?.view?.webContents;
      return Boolean(origin && details?.isMainFrame === true && tab.isForeground() &&
        tab.owner()?.isFocused() && page && !page.isDestroyed() && page.isFocused());
    }
    if (permission === 'display-capture') return Boolean(origin && tab.isForeground() &&
      permissionValue(tab.settings, origin, 'screen') !== 'block');
    const kinds = permissionNames(permission, details);
    return Boolean(origin && kinds.length && kinds.every((kind) => tab.settings.permissions?.[origin]?.[kind] === true));
  }

  async request(tab, permission, details) {
    const href = details?.requestingUrl;
    const origin = this.#origin(tab, href, details?.isMainFrame);
    if (permission === 'display-capture' || permission === 'clipboard-sanitized-write') {
      return this.check(tab, permission, href, details);
    }
    const kinds = permissionNames(permission, details);
    if (!origin || !kinds.length || !tab.isForeground()) return false;
    if (permission === 'media') tab.mediaAccess = true;
    const previous = tab.settings.permissions?.[origin];
    if (kinds.some((kind) => previous?.[kind] === false)) return false;
    if (kinds.every((kind) => previous?.[kind] === true)) return true;
    const navigation = tab.navigation;
    const language = tab.settings.language;
    const labels = kinds.map((kind) => language === 'de' ? translate(language, sitePermissions[kind].label) :
      sitePermissions[kind].label.toLowerCase());
    const message = translate(language, 'Allow access to {permissions}?', {
      permissions: labels.join(' ' + translate(language, 'and') + ' '),
    });
    const { response } = await tab.showDialog({ title: 'Website permission', message,
      detail: origin, buttons: ['Cancel', 'Block', 'Allow once', 'Always allow'], cancelId: 0 });
    if (navigation !== tab.navigation || !tab.isForeground()) return false;
    if (kinds.some((kind) => tab.settings.permissions?.[origin]?.[kind] === false)) return false;
    if (response === 1 || response === 3) {
      const entry = { ...tab.settings.permissions?.[origin] };
      for (const kind of kinds) if (entry[kind] !== true || response === 3) entry[kind] = response === 3;
      const permissions = { ...tab.settings.permissions, [origin]: entry };
      if (!tab.privateMode) this.save({ ...tab.settings, permissions });
      tab.settings.permissions = permissions;
      this.changed?.();
    }
    return response >= 2;
  }

  async display(tab, { securityOrigin, userGesture, videoRequested, frame }) {
    const origin = this.#origin(tab, securityOrigin, true);
    if (origin) tab.mediaAccess = true;
    if (!origin || !videoRequested || !userGesture || !tab.isForeground() || frame !== tab.view?.webContents.mainFrame ||
        permissionValue(tab.settings, origin, 'screen') === 'block') return {};
    const navigation = tab.navigation;
    const sources = (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })).slice(0, 15);
    if (!sources.length || navigation !== tab.navigation || !tab.isForeground()) return {};
    const { response } = await tab.showDialog({ title: 'Share your screen', message: origin,
      detail: 'Choose the screen or window to share.', literalChoices: true, buttons: ['Cancel', ...sources.map(({ name }) => name.slice(0, 120))], cancelId: 0 });
    return navigation === tab.navigation && tab.isForeground() && permissionValue(tab.settings, origin, 'screen') !== 'block' &&
      sources[response - 1] ? { video: sources[response - 1] } : {};
  }
}

module.exports = { Permissions, permissionNames };
