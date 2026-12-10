const fs = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { FiltersEngine, Request } = require('@ghostery/adblocker');
const { getDomain } = require('tldts');
const { isIP } = require('node:net');
const { fetchAsset } = require('./network-asset.cjs');
const { loadFilterSources } = require('./privacy.cjs');
const { webURL } = require('./urls.cjs');
const { filterLists, threatLists } = require('./filter-sources.cjs');

const assets = path.join(__dirname, '..', 'vendor', 'filters');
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
    this.domainCache = path.join(directory, 'phishing-domains.txt');
    this.customFile = path.join(directory, 'custom-filters.txt');
    this.engine = FiltersEngine.deserialize(readFileSync(path.join(__dirname, 'filter-cache.bin')));
    this.threats = compileThreatFilter(readFileSync(path.join(assets, 'ublock-badware.txt'), 'utf8'));
    this.domains = phishingDomains(readFileSync(path.join(assets, 'phishing-domains.txt'), 'utf8'));
    try {
      this.engine = FiltersEngine.deserialize(readFileSync(this.file));
      this.domains = phishingDomains(readFileSync(this.domainCache, 'utf8'));
    } catch { /* Use the shipped definitions until the first valid refresh. */ }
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

  #compile(lists, custom) {
    return loadFilterSources(assets, (text, name) => (lists[name] || text) + (name === 'easylist.txt' ? '\n' + custom : ''));
  }

  async #store(engine) {
    const temporary = this.file + '.tmp';
    await fs.writeFile(temporary, engine.serialize());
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
      const engine = this.#compile(lists, text);
      await this.#store(engine);
      await fs.writeFile(this.customFile, text, 'utf8');
    });
  }

  refresh() {
    return this.#run(async () => {
      const lists = {};
      for (const [name, url] of easySources) {
        const bytes = await fetchAsset(url, { allowed: new Set(['easylist.to']), limit: 4_000_000 });
        const data = bytes.toString('utf8');
        if (data.length < 10_000 || !/^(!|\[Adblock Plus)/.test(data)) throw new Error('A filter source returned an invalid list.');
        lists[name] = data;
      }
      const phishing = await fetchAsset(phishingFeed, { allowed: new Set(['malware-filter.gitlab.io']), limit: 4_000_000 });
      const domains = phishingDomains(phishing.toString('utf8'));
      if (domains.size < 1000) throw new Error('The phishing source returned an invalid list.');
      const custom = await fs.readFile(this.customFile, 'utf8').catch(() => '');
      await this.#store(this.#compile(lists, custom));
      await fs.writeFile(this.lists, JSON.stringify(lists));
      await fs.writeFile(this.domainCache, phishing);
      this.domains = domains;
    });
  }
}

module.exports = { Protection, safeSelector, phishingDomains, compileThreatFilter };
