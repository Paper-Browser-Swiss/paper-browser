const fs = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { FiltersEngine, Request } = require('@ghostery/adblocker');
const { getDomain } = require('tldts');
const { isIP } = require('node:net');
const { fetchAsset } = require('./network-asset.cjs');
const { Worker } = require('node:worker_threads');
const { webURL } = require('./urls.cjs');
const { filterLists, threatLists } = require('./filter-sources.cjs');

const easySources = filterLists.slice(0, 2);
const phishingFeed = threatLists.find(([name]) => name === 'phishing-domains.txt')[1];
const safeSelector = /^[.#][a-z_-][\w-]{0,80}$/i;

function phishingDomains(text) {
  return new Set(text.split(/\r?\n/).map((line) => line.trim().toLowerCase()).filter((host) =>
    host.length < 254 && (isIP(host) || /^[a-z\d_-]+(?:\.[a-z\d_-]+)+$/.test(host) && getDomain(host))));
}

function compileThreatFilter(text) {
  return FiltersEngine.parse(text.split(/\r?\n/).filter((rule) => /^[^!#]+\$(?:[^,]*,)*document(?:,|$)/.test(rule)).join('\n'),
    { loadCosmeticFilters: false, loadCSPFilters: false });
}

class Protection {
  constructor(directory) {
    this.file = path.join(directory, 'protection.bin');
    this.lists = path.join(directory, 'filter-overrides.json');
    this.domainCache = path.join(directory, 'destroylist-active.txt');
    this.customFile = path.join(directory, 'custom-filters.txt');
    try {
      this.engine = FiltersEngine.deserialize(readFileSync(this.file));
    } catch {
      this.engine = FiltersEngine.deserialize(readFileSync(path.join(__dirname, 'filter-cache.bin')));
    }
    this.threats = FiltersEngine.deserialize(readFileSync(path.join(__dirname, 'threat-cache.bin')));
    try {
      const domains = phishingDomains(readFileSync(this.domainCache, 'utf8'));
      if (domains.size >= 1000) this.domains = domains;
    } catch { /* Use bundled data on first launch. */ }
    this.domains ??= new Set(JSON.parse(readFileSync(path.join(__dirname, 'phishing-cache.json'), 'utf8')));
  }

  dangerous(url) {
    const target = webURL(url);
    if (!target) return false;
    let hostname = target.hostname.replace(/\.$/, '');
    const site = getDomain(hostname, { allowPrivateDomains: true }) || hostname;
    while (hostname) {
      if (this.domains.has(hostname)) return true;
      if (hostname === site) break;
      hostname = hostname.slice(hostname.indexOf('.') + 1);
    }
    return this.threats.match(Request.fromRawDetails({ url: target.href, type: 'main_frame' })).match;
  }

  async #compile(lists, custom) {
    const bytes = await new Promise((resolve, reject) => {
      const worker = new Worker(path.join(__dirname, 'filter-worker.cjs'), { workerData: { lists, custom } });
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('The filter compiler stopped before returning its result.')));
    });
    const engine = FiltersEngine.deserialize(bytes);
    const temporary = this.file + '.tmp';
    await fs.writeFile(temporary, bytes);
    await fs.rename(temporary, this.file);
    this.engine = engine;
  }

  #run(task) {
    if (this.pending) return this.pending.then(() => this.#run(task));
    this.pending = task().finally(() => { this.pending = undefined; });
    return this.pending;
  }

  import(text) {
    return this.#run(async () => {
      if (text.length > 2_000_000) throw new Error('Choose a filter list under 2 MB.');
      const lists = await fs.readFile(this.lists, 'utf8').then(JSON.parse, () => ({}));
      await this.#compile(lists, text);
      await fs.writeFile(this.customFile, text, 'utf8');
    });
  }

  refresh() {
    return this.#run(async () => {
      const downloads = easySources.map(async ([name, url]) => {
        const bytes = await fetchAsset(url, { allowed: new Set(['easylist.to']), limit: 4_000_000 });
        const data = bytes.toString('utf8');
        if (data.length < 10_000 || !/^(!|\[Adblock Plus)/.test(data)) throw new Error('A filter source returned an invalid list.');
        return [name, data];
      });
      const [sources, phishing] = await Promise.all([
        Promise.all(downloads),
        fetchAsset(phishingFeed, { allowed: new Set(['raw.githubusercontent.com']), limit: 8_000_000 }),
      ]);
      const lists = Object.fromEntries(sources);
      const domains = activePhishingDomains(phishing.toString('utf8'));
      const custom = await fs.readFile(this.customFile, 'utf8').catch(() => '');
      await this.#compile(lists, custom);
      await fs.writeFile(this.lists, JSON.stringify(lists));
      await fs.writeFile(this.domainCache, phishing);
      this.domains = domains;
    });
  }
}

function activePhishingDomains(text) {
  const count = /^# Destroylist - Primary Active \| plain \| ([\d,]+) domains \|/.exec(text);
  const domains = phishingDomains(text);
  const expected = Number(count?.[1].replaceAll(',', ''));
  if (!expected || domains.size < 1000 || domains.size < expected * 0.98 || domains.size > expected ||
    ['example.org', 'github.com', 'google.com', 'youtube.com', 'microsoft.com'].some(host => domains.has(host))) {
    throw new Error('The phishing source returned an invalid list.');
  }
  return domains;
}

module.exports = { Protection, safeSelector, phishingDomains, activePhishingDomains, compileThreatFilter };
