// One manual release, authorized by the locally signed four-package manifest.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { collect, verify } = require('./runtime.cjs');
const { repo } = require('../ops/runtime/policy.cjs');
const { version } = require('../package.json');
const tag = 'v' + version;
const call = (file, ...args) => execFileSync(file, args, { encoding: 'utf8' }).trim();
const gh = (...args) => call('gh', ...args);
const api = path => JSON.parse(gh('api', 'repos/' + repo + '/' + path));

function source() {
  assert.equal(process.env.GITHUB_REPOSITORY, repo);
  assert.equal(process.env.GITHUB_REF_NAME, tag);
  assert.equal(version, '0.4.121-beta.152');
  const sha = call('git', 'rev-parse', 'HEAD');
  assert.equal(call('git', 'rev-parse', 'refs/tags/' + tag + '^{commit}'), sha);
  assert.equal(api('branches/main').commit.sha, sha);
  const annotation = call('git', 'for-each-ref', '--format=%(contents)', 'refs/tags/' + tag);
  const [, run, signature] = /^Desktop run (\d+)\nSignature ([A-Za-z0-9+/]{86}==)$/.exec(annotation) || [];
  assert(run && signature, 'Expected a local signing approval on the tag');
  const build = api('actions/runs/' + run);
  assert.equal(build.head_sha, sha);
  assert.equal(build.head_branch, 'main');
  assert.equal(build.event, 'push');
  assert.equal(build.path, '.github/workflows/desktop.yml');
  assert.equal(build.conclusion, 'success');
  return { run, signature: Buffer.from(signature, 'base64') };
}

function publish() {
  const { run, signature } = source();
  const bytes = collect(version);
  verify(bytes, signature);
  fs.writeFileSync('packages/paper-update.json', bytes);
  fs.writeFileSync('packages/paper-update.sig', signature);
  const files = fs.readdirSync('packages');
  const hashes = new Map(files.map(file => [file, 'sha256:' +
    createHash('sha256').update(fs.readFileSync('packages/' + file)).digest('hex')]));
  const validate = release => {
    assert.equal(release.tag_name, tag);
    assert.equal(release.prerelease, true);
    assert.equal(release.assets.length, 6);
    for (const [name, digest] of hashes) {
      const item = release.assets.find(asset => asset.name === name);
      assert.equal(item?.state, 'uploaded');
      assert.equal(item.digest, digest);
    }
  };
  const notes = '**This is the final Electron release of Paper. Stop using it for browsing and switch to a supported browser.**\n\n' +
    'This edition is no longer maintained and will receive no further security updates. Each launch now displays a warning before any pages open. Choose Exit, or Open anyway to export your bookmarks and passwords. The warning is available in English and German.\n\n' +
    'Includes [Electron 45.8.2](https://releases.electronjs.org/release/v45.8.2) with Chromium 156.0.8078.159. ' +
    '[Tests and packages](https://github.com/' + repo + '/actions/runs/' + run + '). The signed update manifest covers all four packages. Windows installers lack Authenticode. Mac builds use ad hoc signatures.';
  const existing = api('releases?per_page=100').find(entry => entry.tag_name === tag);
  if (!existing) {
    gh('release', 'create', tag, '--verify-tag', '--draft', '--prerelease', '--title',
      'Paper ' + version + ' (final Electron release)', '--notes', notes, '--repo', repo);
  } else {
    assert(existing.draft && existing.prerelease && existing.body === notes);
  }
  const draft = api('releases?per_page=100').find(entry => entry.tag_name === tag);
  assert(draft?.draft && draft.prerelease);
  const missing = files.filter(file => !draft.assets.some(asset => asset.name === file));
  if (missing.length) gh('release', 'upload', tag, ...missing.map(file => 'packages/' + file), '--repo', repo);
  const path = 'releases/' + draft.id;
  validate(api(path));
  source();
  const published = JSON.parse(gh('api', 'repos/' + repo + '/' + path, '-X', 'PATCH', '-F', 'draft=false'));
  assert(!published.draft);
  validate(published);
  console.log(published.html_url);
}

if (process.argv[2] === 'source') {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, 'run=' + source().run + '\n');
} else if (process.argv[2] === 'publish') publish();
else throw new Error('Expected source or publish');
