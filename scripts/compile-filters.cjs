const fs = require('node:fs');
const path = require('node:path');
const { loadFilterSources } = require('../src/privacy.cjs');

const root = path.resolve(__dirname, '..');
const engine = loadFilterSources(path.join(root, 'vendor', 'filters'));
fs.writeFileSync(path.join(root, 'src', 'filter-cache.bin'), engine.serialize());
console.log(`Compiled ${engine.getFilters().networkFilters.length} network rules.`);
