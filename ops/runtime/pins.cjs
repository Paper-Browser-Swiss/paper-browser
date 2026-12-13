const { execFileSync } = require('node:child_process');
const { pinned } = require('./policy.cjs');

const pins = Object.fromEntries(pinned.map(file => [file,
  execFileSync('git', ['rev-parse', '--verify', 'HEAD:' + file], { encoding: 'utf8' }).trim()]));
console.log(JSON.stringify(pins, null, 2));
