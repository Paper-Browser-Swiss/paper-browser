// One manual release, authorized by the locally signed four-package manifest.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { collect, verify } = require('./runtime.cjs');
const { repo } = require('../ops/runtime/policy.cjs');
const three = process.argv[2] === 'three';
const version = three ? '0.4.121-beta.152' : require('../package.json').version;
const first = 'dc5c2f61c0dd90eb46a60ef49fb71465334ac380';
const tag = 'v' + version;
const call = (file, ...args) => execFileSync(file, args, { encoding: 'utf8' }).trim();
const gh = (...args) => call('gh', ...args);
const api = path => JSON.parse(gh('api', 'repos/' + repo + '/' + path));

function source() {
  assert.equal(process.env.GITHUB_REPOSITORY, repo);
  assert.equal(process.env.GITHUB_REF_NAME, tag);
  assert.equal(version, '0.4.122-beta.153');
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

// The three completed jobs belong to the previous commit. The Apple
// silicon artifact must never enter this separate, signed package set.
function earlierRelease() {
  const build = api('actions/runs/51987096962');
  assert.equal(build.head_sha, first);
  assert.equal(api('git/ref/tags/' + tag).object.sha, first);
  assert.equal(build.head_branch, 'main');
  assert.equal(build.event, 'push');
  assert.equal(build.path, '.github/workflows/desktop.yml');
  const jobs = api('actions/runs/51987096962/jobs').jobs;
  for (const os of ['ubuntu-22.04', 'windows-latest', 'macos-15-intel']) {
    assert(jobs.some(job => job.name === 'build (' + os + ')' &&
      job.conclusion === 'success' && job.head_sha === first));
  }
  const bytes = fs.readFileSync('scripts/three-platform.json');
  const signature = Buffer.from('dsKxD0/2GmxT9qtToubqlKQFDZOE86+BCA41G5jP2Zq5g0oTvrkCtNRjlFCNBlQ6l+IjSAKEALR7Z2tCWmYkDA==', 'base64');
  verify(bytes, signature);
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.version, version);
  assert.equal(manifest.packages['darwin-arm64'], undefined);
  const names = Object.values(manifest.packages).map(p => p.name);
  assert.equal(names.length, 3);
  assert.deepEqual(fs.readdirSync('packages').sort(), names.sort());
  for (const file of Object.values(manifest.packages)) {
    const data = fs.readFileSync('packages/' + file.name);
    assert.equal(data.length, file.size);
    assert.equal(createHash('sha256').update(data).digest('hex'), file.sha256);
  }
  return { run: build.id, bytes, signature };
}

function publish() {
  const { run, signature, bytes } = three ? earlierRelease() : { ...source(), bytes: collect(version) };
  verify(bytes, signature);
  fs.writeFileSync('packages/paper-update.json', bytes);
  fs.writeFileSync('packages/paper-update.sig', signature);
  const files = fs.readdirSync('packages');
  const hashes = new Map(files.map(file => [file, 'sha256:' +
    createHash('sha256').update(fs.readFileSync('packages/' + file)).digest('hex')]));
  const validate = release => {
    assert.equal(release.tag_name, tag);
    assert.equal(release.prerelease, true);
    assert.equal(release.assets.length, three ? 5 : 6);
    for (const [name, digest] of hashes) {
      const item = release.assets.find(asset => asset.name === name);
      assert.equal(item?.state, 'uploaded');
      assert.equal(item.digest, digest);
    }
  };
  const notes = (three ? '**Windows, Linux and Intel Mac only. Apple silicon will follow in the next release.**\n\n' : '') + '**The Electron version of Paper is no longer maintained. Stop using it for browsing and switch to a supported browser.**\n\n' +
    'This edition will receive no further security updates. Each launch now displays a warning before any pages open. Choose Exit, or Open anyway to export your bookmarks and passwords. The warning is available in English and German.\n\n' +
    'Includes [Electron 45.8.2](https://releases.electronjs.org/release/v45.8.2) with Chromium 156.0.8078.159. ' +
    '[Tests and packages](https://github.com/' + repo + '/actions/runs/' + run + '). The signed update manifest covers the packages in this release. Windows installers lack Authenticode. Mac builds use ad hoc signatures.';
  const title = 'Paper ' + version + (three ? ' (Windows, Linux and Intel Mac)' : ' (final Electron release)');
  const target = three ? first : api('branches/main').commit.sha;
  const drafts = api('releases?per_page=40').filter(entry => entry.name === title || entry.tag_name === tag);
  console.log('Matching releases', drafts.map(d => [d.id, d.tag_name, d.draft, d.prerelease]));
  assert(drafts.length <= 1);
  let draft = drafts[0];
  if (!draft) {
    draft = JSON.parse(gh('api', 'repos/' + repo + '/releases', '-f', 'tag_name=' + tag,
      '-f', 'target_commitish=' + target, '-f', 'name=' + title, '-f', 'body=' + notes,
      '-F', 'draft=true', '-F', 'prerelease=true'));
  }
  const path = 'releases/' + draft.id;
  assert(draft.draft && draft.name === title);
  if (!draft.prerelease || draft.tag_name !== tag || draft.target_commitish !== target) {
    draft = JSON.parse(gh('api', 'repos/' + repo + '/' + path, '-X', 'PATCH',
      '-f', 'tag_name=' + tag, '-f', 'target_commitish=' + target, '-F', 'draft=true',
      '-F', 'prerelease=true', '-f', 'body=' + notes));
  }
  assert(draft.draft && draft.prerelease && draft.tag_name === tag);
  assert.equal(draft.body.replaceAll('\\r','').trim(), notes);
  const missing = files.filter(file => !draft.assets.some(asset => asset.name === file));
  if (missing.length) gh('release', 'upload', tag, ...missing.map(file => 'packages/' + file), '--repo', repo);
  validate(api(path));
  if (!three) source();
  const published = JSON.parse(gh('api', 'repos/' + repo + '/' + path, '-X', 'PATCH', '-F', 'draft=false'));
  assert(!published.draft);
  validate(published);
  console.log(published.html_url);
}

if (process.argv[2] === 'source') {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, 'run=' + source().run + '\n');
} else if (process.argv[2] === 'publish' || three) publish();
else throw new Error('Expected source or publish');
