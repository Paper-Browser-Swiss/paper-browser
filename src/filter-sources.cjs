const ghosterySnapshot = '6f0610bf5eec1f31c4975ce0e707cdf47023e5b5';
const uAssets = 'https://raw.githubusercontent.com/ghostery/adblocker/' +
  ghosterySnapshot + '/packages/adblocker/assets/ublock-origin/';

const filterLists = [
  ['easylist.txt', 'https://easylist.to/easylist/easylist.txt'],
  ['easyprivacy.txt', 'https://easylist.to/easylist/easyprivacy.txt'],
  ...['filters', 'filters-2025', 'filters-2026', 'quick-fixes', 'privacy', 'unbreak'].map((name) =>
    ['ublock-' + name + '.txt', uAssets + name + '.txt']),
];

const filterResources = ['ublock-resources.json', uAssets + 'resources.json'];
const threatLists = [
  ['ublock-badware.txt', 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/bf0af3451e8221fb9717383d7bc2374a65d50554/filters/badware.txt'],
  ['phishing-domains.txt', 'https://raw.githubusercontent.com/phishdestroy/destroylist/main/rootlist/formats/primary_active/domains.txt'],
  ['LICENSE-phishing-filter', 'https://raw.githubusercontent.com/phishdestroy/destroylist/main/LICENSE'],
];
module.exports = { filterLists, filterResources, ghosterySnapshot, threatLists };
