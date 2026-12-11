const path = require('node:path');
const { parentPort, workerData } = require('node:worker_threads');
const { loadFilterSources } = require('./privacy.cjs');

const { lists, custom } = workerData;
const directory = path.join(__dirname, '..', 'vendor', 'filters');
const engine = loadFilterSources(directory, (text, name) => {
  const rules = lists[name] || text;
  return name === 'easylist.txt' ? rules + '\n' + custom : rules;
});
const bytes = engine.serialize();
parentPort.postMessage(bytes, [bytes.buffer]);
