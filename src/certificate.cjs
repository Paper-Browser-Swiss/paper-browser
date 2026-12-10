const observedPages = new WeakMap();

function observePageCertificate(page, currentURL) {
  const debug = page.debugger;
  const certificates = new Map();
  try {
    debug.attach();
    observedPages.set(page, certificates);
    debug.once('detach', () => observedPages.delete(page));
    debug.on('message', (_event, method, params) => {
      if (method !== 'Network.responseReceived' || params.type !== 'Document' || !params.response.securityDetails) return;
      const responseURL = URL.parse(params.response.url);
      if (!responseURL || responseURL.href.split('#')[0] !== currentURL().split('#')[0]) return;
      certificates.set(params.loaderId, {
        origin: responseURL.origin, frameId: params.frameId, details: params.response.securityDetails,
      });
      if (certificates.size > 16) certificates.delete(certificates.keys().next().value);
    });
    debug.sendCommand('Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0, maxPostDataSize: 0 })
      .catch(() => { if (debug.isAttached()) debug.detach(); });
  } catch {
    if (debug.isAttached()) debug.detach();
  }
}

async function readPageCertificate(page, origin) {
  const certificates = observedPages.get(page);
  if (!certificates) return null;
  try {
    const { frameTree } = await page.debugger.sendCommand('Page.getFrameTree');
    const { id, loaderId } = frameTree.frame;
    const entry = certificates.get(loaderId);
    return entry?.origin === origin && entry.frameId === id ? entry.details : null;
  } catch {
    return null;
  }
}

function certificateDetail({ subjectName, issuer, validFrom, validTo, protocol, cipher }) {
  const clean = (text) => String(text || 'Unavailable')
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').slice(0, 360);
  const date = (value) => {
    const parsed = new Date(value * 1000);
    return Number.isNaN(parsed.valueOf()) ? 'Unavailable' : parsed.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  };
  return [
    'Issued to  ' + clean(subjectName),
    'Issued by  ' + clean(issuer),
    'Valid from  ' + date(validFrom),
    'Valid until  ' + date(validTo),
    'Protocol  ' + clean(protocol),
    'Cipher  ' + clean(cipher),
  ].join('\n');
}

module.exports = { observePageCertificate, readPageCertificate, certificateDetail };
