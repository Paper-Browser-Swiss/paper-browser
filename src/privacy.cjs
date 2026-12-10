const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { FiltersEngine, Request } = require('@ghostery/adblocker');
const { getDomain } = require('tldts');
const { webURL } = require('./urls.cjs');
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
    selectRules(fs.readFileSync(path.join(directory, name), 'utf8')),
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

function blockingDecision(engine, { url, resourceType, sourceUrl }) {
  if (resourceType === 'mainFrame') return;
  const sourceDomain = siteKey(sourceUrl);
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

function configureSession(browsing, engine, tabs, siteExceptions, onBlock, canFullscreen = () => false) {
  const permissionAllowed = (contents, permission) =>
    permission === 'fullscreen' && canFullscreen(tabs.get(contents?.id));
  browsing.setPermissionCheckHandler(permissionAllowed);
  browsing.setPermissionRequestHandler((contents, permission, decide) => decide(permissionAllowed(contents, permission)));
  browsing.setDevicePermissionHandler(() => false);
  browsing.setDisplayMediaRequestHandler((_request, decide) => decide({}));
  browsing.setSpellCheckerEnabled(false);

  const urls = { urls: ['<all_urls>'] };
  const frameSchemes = new Set(['about:', 'blob:', 'data:']);
  browsing.webRequest.onBeforeRequest(urls, (details, respond) => {
    const { url, resourceType, webContentsId, frame, initiatorOrigin } = details;
    const tab = tabs.get(webContentsId);
    if (resourceType === 'mainFrame') return respond({ cancel: !webURL(url) });

    const sourceUrl = tab?.url || frame?.top?.url || initiatorOrigin;
    if (resourceType === 'subFrame' && !webURL(url) && !frameSchemes.has(URL.parse(url)?.protocol)) {
      return respond({ cancel: true });
    }

    const decision = siteExceptions.has(siteKey(sourceUrl)) ? undefined :
      blockingDecision(engine, { url, resourceType, sourceUrl });
    const redirectURL = decision?.redirect?.dataUrl;
    if (redirectURL?.startsWith('data:')) respond({ redirectURL });
    else respond({ cancel: Boolean(decision?.match) });
    if (tab && (decision?.match || redirectURL)) onBlock(tab);
  });

  browsing.webRequest.onBeforeSendHeaders(urls, ({ url, requestHeaders }, respond) => {
    if (['http:', 'https:', 'ws:', 'wss:'].includes(URL.parse(url)?.protocol)) {
      const existing = Object.keys(requestHeaders).find((key) => key.toLowerCase() === 'sec-gpc');
      if (existing) delete requestHeaders[existing];
      requestHeaders['Sec-GPC'] = '1';
    }
    respond({ requestHeaders });
  });
}

module.exports = { configureSession, getPageFilters, loadFilterSources, shouldBlock, siteKey, videoSites };
