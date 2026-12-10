const fs = require('node:fs');
const path = require('node:path');
const { FiltersEngine, Request } = require('@ghostery/adblocker');
const { getDomain } = require('tldts');
const { webURL } = require('./urls.cjs');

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

function loadFilterSources(directory) {
  const lists = ['easylist.txt', 'easyprivacy.txt'].map((name) =>
    fs.readFileSync(path.join(directory, name), 'utf8'),
  );
  return FiltersEngine.parse(lists.join('\n'), {
    loadCosmeticFilters: false,
    loadExtendedSelectors: false,
    loadGenericCosmeticsFilters: false,
    loadCSPFilters: false,
    loadExceptionFilters: true,
  });
}

function shouldBlock(engine, { url, resourceType, sourceUrl }) {
  if (resourceType === 'mainFrame') return false;
  const sourceDomain = siteKey(sourceUrl);
  const domain = siteKey(url);
  if (!sourceDomain || !domain || sourceDomain === domain) return false;
  const request = Request.fromRawDetails({
    url,
    domain,
    sourceUrl,
    sourceDomain,
    type: requestTypes[resourceType] || resourceType,
  });
  return engine.match(request).match;
}

function configureSession(browsing, engine, tabs, siteExceptions, onBlock) {
  browsing.setPermissionCheckHandler(() => false);
  browsing.setPermissionRequestHandler((_contents, _permission, decide) => decide(false));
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

    const cancel = !siteExceptions.has(siteKey(sourceUrl)) &&
      shouldBlock(engine, { url, resourceType, sourceUrl });
    respond({ cancel });
    if (cancel && tab) onBlock(tab);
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

module.exports = { configureSession, loadFilterSources, shouldBlock, siteKey };
