const DEFAULT_SEARCH_ENGINE = 'google';
const SEARCH_ENGINES = Object.freeze({
  google: { label: 'Google', url: 'https://www.google.com/search' },
  duckduckgo: { label: 'DuckDuckGo', url: 'https://duckduckgo.com/' },
  brave: { label: 'Brave Search', url: 'https://search.brave.com/search' },
  bing: { label: 'Bing', url: 'https://www.bing.com/search' },
});

function isSearchEngine(value) {
  return typeof value === 'string' && Object.hasOwn(SEARCH_ENGINES, value);
}

function webURL(input) {
  const url = URL.parse(input);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    return null;
  }
  return url;
}

function addressTarget(input, searchEngine = DEFAULT_SEARCH_ENGINE) {
  const value = input.trim();
  if (!value) return null;
  if (/^https?:/i.test(value)) return webURL(value)?.href || null;
  if (value.startsWith('//')) return webURL(`https:${value}`)?.href || null;

  const authority = value.split(/[/?#]/, 1)[0];
  const hostLike = /^(?:localhost|[^\s:@]+\.[^\s:@]+|\[[\da-f:.]+\])(?::\d{1,5})?$/i;
  if (!/\s/.test(authority) && hostLike.test(authority)) {
    return webURL(`https://${value}`)?.href || null;
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(value) && !value.includes(' ')) return null;
  const engine = isSearchEngine(searchEngine) ? searchEngine : DEFAULT_SEARCH_ENGINE;
  const search = new URL(SEARCH_ENGINES[engine].url);
  search.searchParams.set('q', value);
  return search.href;
}

module.exports = { addressTarget, webURL, DEFAULT_SEARCH_ENGINE, SEARCH_ENGINES, isSearchEngine };
