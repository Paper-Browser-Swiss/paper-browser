const { webURL } = require('./urls.cjs');
const { parse } = require('tldts');

// Speculation is limited to saved HTTPS pages. Never run the site's scripts or follow redirects.
function preloadTarget(value) {
  const url = webURL(value);
  if (url?.protocol !== 'https:' || url.port || url.search || !parse(url.hostname).isIcann ||
      /(?:^|[\/_.-])(?:(?:log|sign)[-_]?(?:out|off)|delete|unsubscribe|remove|confirm|reset)(?:$|[\/_.-])/i.test(url.pathname) ||
      /[%@;]/.test(url.pathname)) return;
  url.hash = '';
  return url.href;
}

class PagePreloader {
  constructor(session, allowed, dangerous) {
    this.session = session;
    this.allowed = allowed;
    this.dangerous = dangerous;
  }

  cancel() { this.pending?.abort(); }

  async warm(value) {
    if (!this.allowed() || this.pending || Date.now() < this.next) return;
    const url = preloadTarget(value);
    if (!url || this.dangerous(url)) return;
    const task = new AbortController();
    this.pending = task;
    this.next = Date.now() + 5000;
    const timeout = setTimeout(() => task.abort(), 4000);
    try {
      const response = await this.session.fetch(url, {
        signal: task.signal, credentials: 'omit', redirect: 'manual', bypassCustomProtocolHandlers: true,
        headers: { 'Sec-Purpose': 'prefetch', Accept: 'text/html' },
      });
      if (!response.ok || !/^text\/html\b/i.test(response.headers.get('content-type') || '') ||
          Number(response.headers.get('content-length')) > 1024 * 1024) {
        await response.body?.cancel();
        return;
      }
      let length = 0;
      for await (const chunk of response.body) {
        length += chunk.byteLength;
        if (length > 1024 * 1024 || !this.allowed()) { task.abort(); break; }
      }
    } catch { /* Speculation is optional. Normal navigation still handles failures. */ }
    finally {
      clearTimeout(timeout);
      this.pending = undefined;
    }
  }
}

module.exports = { PagePreloader, preloadTarget };
