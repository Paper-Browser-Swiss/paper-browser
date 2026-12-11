const path = require('node:path');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { isFavicon, iconType, MAX_ICON_BYTES, ICON_SIZE } = require('./favicon-data.cjs');
const { ImageDecoder } = require('./image-decoder.cjs');
const { webURL } = require('./urls.cjs');

const cacheLimit = 128;

function faviconCandidates(pageURL, declared) {
  const site = webURL(pageURL);
  if (!site) return [];
  const candidates = declared.slice(0, 12).flatMap((value) => {
    if (typeof value !== 'string') return [];
    if (value.startsWith('data:') && value.length <= MAX_ICON_BYTES * 3) return [value];
    if (value.length > 4096) return [];
    const url = webURL(URL.parse(value, site)?.href);
    return url?.origin === site.origin ? [url.href] : [];
  });
  return [...new Set([...candidates.slice(0, 4), new URL('/favicon.ico', site).href])];
}

function readInline(source) {
  const match = /^data:([^,]*),([\s\S]*)$/i.exec(source);
  if (!match || !match[1].toLowerCase().startsWith('image/')) return null;
  const bytes = /;base64$/i.test(match[1])
    ? Buffer.from(match[2], 'base64') : Buffer.from(decodeURIComponent(match[2]), 'utf8');
  return bytes.length <= MAX_ICON_BYTES ? { bytes, type: iconType(bytes, match[1]) } : null;
}

async function readImage(response) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_ICON_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_ICON_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks, size);
  return { bytes, type: iconType(bytes, response.headers.get('content-type')) };
}

class Favicons {
  constructor(browsing, webPreferences) {
    this.browsing = browsing;
    this.decoder = new ImageDecoder(webPreferences);
    this.cache = new Map();
    this.pending = new Map();
    this.origins = new Map();
  }

  get(origin) {
    return this.origins.get(origin);
  }

  #remember(map, key, value) {
    map.delete(key);
    map.set(key, value);
    if (map.size > cacheLimit) map.delete(map.keys().next().value);
  }

  async load(pageURL, declared) {
    if (this.closed) return null;
    for (const candidate of faviconCandidates(pageURL, declared)) {
      const key = candidate.startsWith('data:') ? createHash('sha256').update(candidate).digest('hex') : candidate;
      let icon = this.cache.get(key);
      if (!icon) {
        if (!this.pending.has(key)) {
          const work = this.#loadCandidate(candidate).catch(() => null).finally(() => this.pending.delete(key));
          this.pending.set(key, work);
        }
        icon = await this.pending.get(key);
      }
      if (this.closed) return null;
      if (!icon) continue;
      this.#remember(this.cache, key, icon);
      this.#remember(this.origins, new URL(pageURL).origin, icon);
      return icon;
    }
    return null;
  }

  async #loadCandidate(candidate) {
    const image = candidate.startsWith('data:') ? readInline(candidate) : await readImage(
      await this.browsing.fetch(candidate, {
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(2000),
      }),
    );
    return this.#decode(image);
  }

  async extensionIcon({ path: directory, manifest }) {
    const action = manifest?.action || manifest?.browser_action || manifest?.page_action;
    const candidates = new Set([action?.default_icon, manifest?.icons].flatMap((sizes) => {
      if (typeof sizes === 'string') return [sizes];
      return Object.entries(sizes || {}).filter(([size]) => /^[1-9]\d*$/.test(size))
        .sort(([left], [right]) => Math.abs(Number(left) - ICON_SIZE) - Math.abs(Number(right) - ICON_SIZE))
        .slice(0, 4).map(([, name]) => name);
    }));
    const root = await fs.realpath(directory);
    for (const name of candidates) {
      if (typeof name !== 'string' || !name.trim() || name.length > 4096) continue;
      const member = name.replace(/^\/(?!\/)/, '');
      if (path.isAbsolute(member) || path.win32.isAbsolute(member) || member.includes(':')) continue;
      const file = await fs.realpath(path.resolve(root, member)).catch(() => '');
      const relative = file && path.relative(root, file);
      if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) continue;
      const handle = await fs.open(file, 'r').catch(() => null);
      if (!handle) continue;
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || !stat.size || stat.size > MAX_ICON_BYTES) continue;
        const buffer = Buffer.alloc(stat.size);
        const { bytesRead } = await handle.read(buffer);
        const bytes = buffer.subarray(0, bytesRead);
        const icon = await this.#decode({ bytes, type: iconType(bytes, path.extname(file).toLowerCase() === '.svg' ? 'image/svg+xml' : undefined) });
        if (icon) return icon;
      } catch {
        // A missing or unreadable action image can still have a manifest fallback.
      } finally { await handle.close(); }
    }
    return null;
  }

  async #decode(image) {
    const icon = await this.decoder.normalize(image, 'normalizeFavicon', ICON_SIZE, 2400);
    return isFavicon(icon) ? icon : null;
  }

  dispose() {
    this.closed = true;
    this.decoder.dispose();
  }
}

module.exports = { Favicons, faviconCandidates };
