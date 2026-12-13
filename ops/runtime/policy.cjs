const assert = require('node:assert/strict');
const repo = 'Paper-Browser-Swiss/paper-browser';
const workflow = '.github/workflows/runtime.yml';
const audience = 'https://paper-browser.com/_paper/runtime-sign';
const issuer = 'https://token.actions.githubusercontent.com';
const pinned = [workflow, '.github/workflows/desktop.yml', 'scripts/runtime.cjs', 'ops/runtime/policy.cjs',
  'src/release-files.cjs', 'src/update-public.pem'];
const stable = version => typeof version === 'string' && /^[1-9]\d{0,3}\.(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})$/.test(version);
const major = version => Number(version.split('.')[0]);

function nextVersion(version) {
  const match = /^(\d{1,5}\.\d{1,5})\.(\d{1,5})(?:-beta\.([1-9]\d{0,4}))?$/.exec(version);
  assert(match && +match[2] < 99999 && (!match[3] || +match[3] < 99999), 'Unexpected Paper version');
  return match[1] + '.' + (+match[2] + 1) + (match[3] ? '-beta.' + (+match[3] + 1) : '');
}

function newer(a, b) {
  assert(stable(a) && stable(b), 'Expected stable Electron versions');
  const right = b.split('.');
  return a.split('.').reduce((order, value, i) => order || Number(value) - Number(right[i]), 0) > 0;
}

async function json(url) {
  const response = await fetch(url, {
    redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { 'user-agent': 'Paper-Runtime' },
  });
  if (!response.ok) throw new Error('Upstream HTTP ' + response.status + ' from ' + new URL(url).host);
  return response.json();
}

function select(current, tags, approved = '') {
  const latest = tags.latest;
  assert(stable(current) && stable(latest), 'Unknown stable version');
  const review = major(latest) > major(current) ? latest : '';
  if (approved) {
    assert.equal(approved, review, 'Approval must match the exact current stable major upgrade');
    return { target: approved, review: '' };
  }
  const line = review ? tags[major(current) + '-x-y'] : latest;
  assert(stable(line) && major(line) === major(current), 'Missing stable version for installed major');
  return { target: newer(line, current) ? line : '', review };
}

async function electronInfo(version) {
  assert(stable(version));
  const [record, releases] = await Promise.all([
    json('https://registry.npmjs.org/electron/' + version),
    json('https://releases.electronjs.org/releases.json'),
  ]);
  const release = releases.find(item => item.version === version);
  assert.equal(record.name, 'electron');
  assert.equal(record.version, version);
  assert(!record.deprecated && /^sha512-[a-zA-Z0-9+/]{86}==$/.test(record.dist.integrity));
  assert.equal(record.dist.tarball, 'https://registry.npmjs.org/electron/-/electron-' + version + '.tgz');
  assert(release && /^\d+\.\d+\.\d+\.\d+$/.test(release.chrome), 'Missing Chromium release information');
  return { electron: version, chromium: release.chrome, integrity: record.dist.integrity, url: record.dist.tarball };
}

function validateUpgrade(base, candidate, lock, info, event) {
  const previous = base.devDependencies.electron;
  const version = candidate.devDependencies.electron;
  assert(newer(version, previous) && version === info.electron, 'No stable Electron upgrade');
  assert(major(previous) === major(version) || event === 'workflow_dispatch', 'Major requires dispatch');
  assert.deepEqual(candidate, { ...base, version: nextVersion(base.version),
    devDependencies: { ...base.devDependencies, electron: version } });
  assert.equal(lock.version, candidate.version);
  assert.equal(lock.packages[''].version, candidate.version);
  assert.equal(lock.packages[''].devDependencies.electron, version);
  const pkg = lock.packages['node_modules/electron'];
  assert.equal(pkg.version, version);
  assert.equal(pkg.resolved, info.url);
  assert.equal(pkg.integrity, info.integrity);
}

module.exports = { repo, workflow, audience, issuer, pinned, nextVersion, select, json, electronInfo, validateUpgrade };
