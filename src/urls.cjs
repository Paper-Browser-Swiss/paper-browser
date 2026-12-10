const SEARCH = 'https://duckduckgo.com/';

function webURL(input) {
  const url = URL.parse(input);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    return null;
  }
  return url;
}

function addressTarget(input) {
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
  const search = new URL(SEARCH);
  search.searchParams.set('q', value);
  return search.href;
}

module.exports = { addressTarget, webURL };
