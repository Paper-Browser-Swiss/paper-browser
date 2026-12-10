const fs = require('node:fs');
const { DEFAULT_SEARCH_ENGINE, isSearchEngine } = require('./urls.cjs');

function readSettings(file) {
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    saved = {};
  }
  return {
    searchEngine: isSearchEngine(saved?.searchEngine) ? saved.searchEngine : DEFAULT_SEARCH_ENGINE,
    siteExceptions: new Set(Array.isArray(saved?.siteExceptions)
      ? saved.siteExceptions.filter((key) => typeof key === 'string')
      : []),
  };
}

function saveSettings(file, { searchEngine, siteExceptions }) {
  const temporary = file + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify({ searchEngine, siteExceptions: [...siteExceptions].sort() }, null, 2));
  fs.renameSync(temporary, file);
}

module.exports = { readSettings, saveSettings };
