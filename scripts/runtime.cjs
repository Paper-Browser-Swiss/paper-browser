const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { repo, audience, select, nextVersion, json, electronInfo, validateUpgrade } = require('../ops/runtime/policy.cjs');
const { packages, releaseManifest } = require('../src/release-files.cjs');
const base = require('../package.json');
const current = base.devDependencies.electron;
const env = process.env;
const command = (bin, ...args) => execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const git = (...args) => command('git', ...args);
const gh = (...args) => command('gh', ...args);
const ref = 'refs/heads/automation/runtime-' + env.GITHUB_RUN_ID;
const read = filename => JSON.parse(fs.readFileSync(filename));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function output(key, value) {
  assert(!/[\r\n]/.test(String(value)));
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, key + '=' + value + '\n');
  else if (key !== 'signature') console.log(key + '=' + value);
}

async function plan() {
  const mode = env.MODE || 'check';
  assert(['release', 'rehearse', 'check'].includes(mode));
  if (mode === 'release') assert(env.ENABLED === 'true' && env.SIGNPATH !== 'true', 'Runtime publication suspended');
  if (env.APPROVED) assert(mode === 'release' && env.GITHUB_EVENT_NAME === 'workflow_dispatch');
  const tags = await json('https://registry.npmjs.org/-/package/electron/dist-tags');
  const { target, review } = select(current, tags, env.APPROVED);
  const build = mode === 'rehearse' || (mode === 'release' && Boolean(target));
  const version = mode === 'rehearse' || !target ? current : target;
  const { chromium } = await electronInfo(version);
  const summary = 'Paper ' + base.version + ' uses Electron ' + current + '. Stable version: ' + tags.latest +
    '. Same-line or approved update: ' + (target || 'none') + '. ' + mode + ' with Electron ' + version + ' and Chromium ' + chromium + '.';
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, summary + '\n');
  output('target', version);
  output('review', review);
  output('chromium', chromium);
  output('build', build);
}

async function prepare() {
  assert.equal(git('rev-parse', 'HEAD'), env.GITHUB_SHA);
  if (env.MODE === 'rehearse') return output('sha', env.GITHUB_SHA);
  assert.equal(env.MODE, 'release');
  const info = await electronInfo(env.TARGET);
  const version = nextVersion(base.version);
  command('npm', 'install', '--package-lock-only', '--ignore-scripts', '--save-exact', '--save-dev', '--no-audit',
    '--no-fund', '--registry=https://registry.npmjs.org', 'electron@' + info.electron);
  command('npm', 'version', version, '--no-git-tag-version', '--ignore-scripts');
  validateUpgrade(base, read('package.json'), read('package-lock.json'), info, env.GITHUB_EVENT_NAME);
  const notice = 'docs/THIRD-PARTY.md';
  const text = fs.readFileSync(notice, 'utf8');
  const link = v => '[Electron ' + v + '](https://releases.electronjs.org/release/v' + v + ')';
  assert(text.includes(link(current)));
  fs.writeFileSync(notice, text.replace(link(current), link(info.electron)));
  git('add', '--', 'package.json', 'package-lock.json', notice);
  git('diff', '--cached', '--check');
  console.log(git('diff', '--cached', '--stat'));
  git('-c', 'user.name=Paper Browser', '-c', 'user.email=paper-browser@users.noreply.github.com',
    'commit', '-m', version + ' Update Electron to ' + info.electron + ' and Chromium to ' + info.chromium);
  git('push', 'origin', 'HEAD:' + ref);
  output('sha', git('rev-parse', 'HEAD'));
}

function versions() {
  const exe = require('electron');
  const actual = JSON.parse(execFileSync(exe, ['-p', 'JSON.stringify(process.versions)'], {
    encoding: 'utf8', env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
  }));
  assert.equal(actual.electron, current);
  assert.equal(actual.chrome, env.EXPECTED_CHROME);
  console.log('Verified Electron', actual.electron, 'Chromium', actual.chrome);
}

function collect(version) {
  const names = Object.values(packages).map(name => name(version));
  assert.deepEqual(fs.readdirSync('packages').sort(), names.sort());
  const files = names.map(name => {
    const bytes = fs.readFileSync(path.join('packages', name));
    return { name, size: bytes.length, sha256: hash(bytes) };
  });
  return Buffer.from(JSON.stringify(releaseManifest(version, files)) + '\n');
}

function verify(bytes, signature) {
  assert(signature.length === 64 && crypto.verify(null, bytes, fs.readFileSync('src/update-public.pem'), signature),
    'Invalid signature or package digest');
}

async function authorize() {
  const rehearsal = env.MODE === 'rehearse';
  assert.equal(rehearsal, env.CANDIDATE === env.GITHUB_SHA);
  const manifest = collect(rehearsal ? base.version : nextVersion(base.version));
  const url = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  url.searchParams.set('audience', audience);
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + env.ACTIONS_ID_TOKEN_REQUEST_TOKEN }, redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  assert(response.ok, 'Unable to obtain GitHub identity');
  const { value } = await response.json();
  assert(value);
  console.log('::add-mask::' + value);
  const signed = await fetch(audience, {
    method: 'POST', body: env.CANDIDATE, headers: { Authorization: 'Bearer ' + value },
    redirect: 'error', signal: AbortSignal.timeout(65_000),
  });
  assert(signed.ok, 'Signer returned HTTP ' + signed.status);
  const signature = Buffer.from(await signed.arrayBuffer());
  verify(rehearsal ? Buffer.concat([Buffer.from('paper-rehearsal-v1\n'), manifest]) : manifest, signature);
  if (rehearsal) {
    assert.throws(() => verify(manifest, signature));
    console.log('Verified rehearsal signature and all four package digests. No publishable signature issued.');
  } else output('signature', signature.toString('base64'));
}

async function publish() {
  const candidate = env.CANDIDATE;
  assert(/^[a-f0-9]{40}$/.test(candidate) && candidate !== env.GITHUB_SHA);
  git('fetch', 'origin', ref);
  assert.equal(git('rev-parse', 'FETCH_HEAD'), candidate);
  assert.equal(git('show', '-s', '--format=%P', candidate), env.GITHUB_SHA);
  const pkg = JSON.parse(git('show', candidate + ':package.json'));
  const info = await electronInfo(pkg.devDependencies.electron);
  validateUpgrade(base, pkg, JSON.parse(git('show', candidate + ':package-lock.json')), info, env.GITHUB_EVENT_NAME);
  const version = pkg.version;
  const manifest = collect(version);
  const signature = Buffer.from(env.SIGNATURE, 'base64');
  verify(manifest, signature);
  fs.writeFileSync('packages/paper-update.json', manifest);
  fs.writeFileSync('packages/paper-update.sig', signature);
  const tag = 'v' + version;
  const files = fs.readdirSync('packages').map(name => 'packages/' + name);
  const notes = 'Updates Electron from ' + current + ' to [' + info.electron + '](https://releases.electronjs.org/release/v' +
    info.electron + ') with Chromium ' + info.chromium + '.\n\n[Builds and browser tests](https://github.com/' + repo +
    '/actions/runs/' + env.GITHUB_RUN_ID + '). The signed update manifest covers all four desktop packages. ' +
    'Windows installers currently lack Authenticode. Mac builds are ad hoc signed.';
  const checkHead = () => assert.equal(git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0], env.GITHUB_SHA);
  checkHead();
  const draft = JSON.parse(gh('api', 'repos/' + repo + '/releases', '-f', 'tag_name=' + tag, '-f', 'target_commitish=' + candidate,
    '-f', 'name=Paper ' + version, '-f', 'body=' + notes, '-F', 'draft=true', '-F', 'prerelease=' + version.includes('-beta.')));
  const api = 'repos/' + repo + '/releases/' + draft.id;
  let promoted = false;
  try {
    gh('release', 'upload', tag, ...files, '--repo', repo);
    const checkAssets = release => {
      assert.equal(release.assets.length, files.length);
      for (const file of files) {
        const asset = release.assets.find(item => item.name === path.basename(file));
        assert.equal(asset?.digest, 'sha256:' + hash(fs.readFileSync(file)), file);
      }
    };
    checkAssets(JSON.parse(gh('api', api)));
    checkHead();
    git('push', '--atomic', 'origin', candidate + ':refs/heads/main', candidate + ':refs/tags/' + tag);
    promoted = true;
    const release = JSON.parse(gh('api', api, '-X', 'PATCH', '-F', 'draft=false'));
    assert(!release.draft && release.tag_name === tag && release.prerelease === version.includes('-beta.'));
    checkAssets(release);
    console.log(release.html_url);
  } finally {
    // A promoted commit keeps its verified draft for operator recovery.
    if (!promoted) gh('api', api, '-X', 'DELETE');
  }
}

const tasks = { plan, prepare, versions, authorize, publish };
if (require.main === module) Promise.resolve().then(() => tasks[process.argv[2]]()).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { collect, verify };
