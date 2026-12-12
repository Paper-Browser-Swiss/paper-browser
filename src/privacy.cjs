const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { FiltersEngine, Request } = require('@ghostery/adblocker');
const { getDomain } = require('tldts');
const { webURL } = require('./urls.cjs');
const { permissionValue } = require('./site-permissions.cjs');
const { popupOpener } = require('./page-windows.cjs');
const { filterLists, filterResources } = require('./filter-sources.cjs');

const videoSites = new Set(['youtube.com', 'youtube-nocookie.com']);

const requestTypes = {
  mainFrame: 'main_frame',
  subFrame: 'sub_frame',
  xhr: 'xmlhttprequest',
  webSocket: 'websocket',
  cspReport: 'csp_report',
};

function siteKey(url) {
  let host;
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) return '';
    host = parsed.hostname.replace(/\.$/, '');
  } catch {
    return '';
  }
  return getDomain(host, { allowPrivateDomains: true }) || host;
}

function loadFilterSources(directory, selectRules = (rules) => rules) {
  const lists = filterLists.map(([name]) =>
    selectRules(fs.readFileSync(path.join(directory, name), 'utf8'), name),
  );
  const engine = FiltersEngine.parse(lists.join('\n'), {
    loadCosmeticFilters: true,
    loadExtendedSelectors: false,
    loadCSPFilters: false,
    loadExceptionFilters: true,
  });
  const resources = fs.readFileSync(path.join(directory, filterResources[0]), 'utf8');
  engine.updateResources(resources, createHash('sha256').update(resources).digest('hex'));
  return engine;
}

function blockingDecision(engine, { url, resourceType, sourceUrl }, sourceDomain = siteKey(sourceUrl)) {
  if (resourceType === 'mainFrame') return;
  const domain = siteKey(url);
  if (!sourceDomain || !domain || (sourceDomain === domain && !videoSites.has(sourceDomain))) return;
  const request = Request.fromRawDetails({
    url,
    domain,
    sourceUrl,
    sourceDomain,
    type: requestTypes[resourceType] || resourceType,
  });
  return engine.match(request);
}

function shouldBlock(engine, request) {
  return Boolean(blockingDecision(engine, request)?.match);
}

function getPageFilters(engine, url, scriptlets = false) {
  const target = webURL(url);
  if (!target) return { styles: '', scripts: [] };
  return engine.getCosmeticsFilters({
    url: target.href,
    hostname: target.hostname,
    domain: siteKey(target.href),
    getBaseRules: !scriptlets,
    getRulesFromDOM: false,
    getRulesFromHostname: true,
    getInjectionRules: scriptlets,
    getExtendedRules: false,
  });
}

function configureSession(browsing, engine, tabs, settings, { threat, permissions, allowsExtensionPage, onBlockedRequest } = {}) {
  const permissionAllowed = (contents, permission) =>
    permission === 'fullscreen' && Boolean(tabs.get(contents?.id)?.isForeground());
  browsing.setPermissionCheckHandler((contents, permission, origin, details) => permissionAllowed(contents, permission) ||
    Boolean(permissions?.check(tabs.get(contents?.id), permission, origin, details)));
  browsing.setPermissionRequestHandler((contents, permission, decide, details) => {
    if (permission === 'fullscreen') return decide(permissionAllowed(contents, permission));
    if (!permissions) return decide(false);
    permissions.request(tabs.get(contents?.id), permission, details).then(decide, () => decide(false));
  });
  browsing.setDevicePermissionHandler(() => false);
  browsing.setDisplayMediaRequestHandler((request, decide) => {
    const tab = request.frame && [...tabs.values()].find((entry) => entry.view?.webContents.mainFrame === request.frame);
    if (!permissions) return decide({});
    permissions.display(tab, request).then(decide, () => decide({}));
  });
  browsing.setSpellCheckerEnabled(false);

  const urls = { urls: ['<all_urls>'] };
  const frameSchemes = new Set(['about:', 'blob:', 'data:']);
  const pdfViewer = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';
  browsing.webRequest.onBeforeRequest(urls, (details, respond) => {
    const { url, resourceType, webContentsId, frame, initiatorOrigin } = details;
    const tab = tabs.get(webContentsId);
    const preferences = tab?.settings || popupOpener(details.webContents)?.settings || settings;
    if (url.startsWith('devtools:')) {
      const bundled = url.startsWith('devtools://devtools/bundled/') && details.webContents?.getType() === 'remote';
      return respond({ cancel: !bundled });
    }
    if (allowsExtensionPage?.(webContentsId, url)) return respond({});
    if (resourceType === 'mainFrame') {
      if (tab && details.method !== 'GET') tab.hasSubmission = true;
      if (tab?.documentURL === url) return respond({});
      const target = webURL(url);
      if (!target) return respond({ cancel: true });
      if (threat?.(target.href)) {
        respond({ cancel: true });
        setImmediate(() => tab?.fail(target.href, 'Paper blocked a site on the harmful-site list.'));
        return;
      }
      if (preferences.httpsOnly && target.protocol === 'http:' && target.hostname !== 'localhost' &&
          !target.hostname.endsWith('.localhost') && !/^127\.|^\[::1\]$/.test(target.hostname)) {
        target.protocol = 'https:';
        return respond({ redirectURL: target.href });
      }
      return respond({});
    }

    const sourceUrl = tab?.url || frame?.top?.url || initiatorOrigin;
    if (tab && (url === tab.documentURL || url.startsWith(pdfViewer))) return respond({});
    if (resourceType === 'subFrame' && !webURL(url) && !frameSchemes.has(URL.parse(url)?.protocol)) {
      return respond({ cancel: true });
    }

    const sourceDomain = tab?.url && tab.siteDomain !== undefined ? tab.siteDomain : siteKey(sourceUrl);
    const decision = preferences.siteExceptions.has(sourceDomain) ? undefined :
      blockingDecision(engine(), { url, resourceType, sourceUrl }, sourceDomain);
    const redirectURL = decision?.redirect?.dataUrl;
    const action = redirectURL?.startsWith('data:') ? { redirectURL } : { cancel: Boolean(decision?.match) };
    respond(action);
    if (tab && (action.cancel || action.redirectURL)) {
      tab.blockedRequest();
      onBlockedRequest?.();
    }
  });

  function crossSite(details) {
    if (details.resourceType === 'mainFrame') return false;
    const tab = tabs.get(details.webContentsId);
    const page = tab?.url || details.frame?.top?.url;
    const preferences = tab?.settings || popupOpener(details.webContents)?.settings || settings;
    const override = permissionValue(preferences, tab?.siteOrigin ?? webURL(page)?.origin, 'cookies');
    if (override === 'allow' || (override === 'default' && !preferences.blockThirdPartyCookies)) return false;
    const source = tab?.siteDomain ?? siteKey(page);
    const target = siteKey(details.url);
    return Boolean(source && target && source !== target);
  }
  browsing.webRequest.onBeforeSendHeaders(urls, (details, respond) => {
    const { url, requestHeaders } = details;
    if (/^(?:https?|wss?):/i.test(url)) {
      const existing = Object.keys(requestHeaders).find((key) => key.toLowerCase() === 'sec-gpc');
      if (existing) delete requestHeaders[existing];
      requestHeaders['Sec-GPC'] = '1';
      if (crossSite(details)) {
        for (const name of Object.keys(requestHeaders)) if (name.toLowerCase() === 'cookie') delete requestHeaders[name];
      }
    }
    respond({ requestHeaders });
  });
  browsing.webRequest.onHeadersReceived(urls, (details, respond) => {
    const { responseHeaders } = details;
    if (!responseHeaders || !crossSite(details)) return respond({});
    for (const name of Object.keys(responseHeaders)) if (name.toLowerCase() === 'set-cookie') delete responseHeaders[name];
    respond({ responseHeaders });
  });
  browsing.webRequest.onCompleted(urls, ({ method, url, webContentsId, frame, resourceType, statusCode }) => {
    if (method !== 'POST' || resourceType !== 'xhr' || statusCode < 200 || statusCode >= 300) return;
    const tab = tabs.get(webContentsId);
    const attempt = tab?.loginAttempt;
    if (attempt && frame && frame === tab.view?.webContents.mainFrame && attempt.navigation === tab.navigation &&
        webURL(url)?.origin === attempt.origin) attempt.successfulRequest = true;
  });
}

module.exports = { configureSession, getPageFilters, loadFilterSources, shouldBlock, siteKey, videoSites };
