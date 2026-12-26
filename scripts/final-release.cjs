// One manual release, authorized by the locally signed four-package manifest.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { collect, verify } = require('./runtime.cjs');
const { repo } = require('../ops/runtime/policy.cjs');
const version = '0.4.122-beta.153';
const target = 'fc789dd7b0f03f3fb168374f26a6b7945cf14f0e';
const tag = 'v' + version;
const call = (file, ...args) => execFileSync(file, args, { encoding: 'utf8' }).trim();
const gh = (...args) => call('gh', ...args);
const api = path => JSON.parse(gh('api', 'repos/' + repo + '/' + path));

function source() {
  assert.equal(process.env.GITHUB_REPOSITORY, repo);
  assert.equal(process.env.GITHUB_REF_NAME, 'ops/final-electron-delivery');
  assert.equal(api('branches/main').commit.sha, target);
  const run = 51988493412;
  const build = api('actions/runs/' + run);
  assert.equal(build.head_sha, target);
  assert.equal(build.head_branch, 'main');
  assert.equal(build.path, '.github/workflows/desktop.yml');
  assert.equal(build.event, 'push');
  assert.equal(build.run_attempt, 1);
  // The earlier release job was retried separately. All four package jobs
  // must have passed here, and the earlier release must now be public.
  const prior = api('releases/tags/v0.4.121-beta.152');
  assert(!prior.draft && prior.assets.length === 5);
  assert.equal(api('actions/runs/51989118200').conclusion, 'success');
  const jobs = api('actions/runs/' + run + '/jobs').jobs;
  for (const os of ['ubuntu-22.04', 'windows-latest', 'macos-15-intel', 'macos-26']) {
    assert(jobs.some(job => job.name === 'build (' + os + ')' &&
      job.head_sha === target && job.conclusion === 'success'));
  }
  const ref = api('git/ref/tags/v' + version);
  const approval = api('git/tags/' + ref.object.sha);
  assert.equal(approval.object.sha, target);
  const signature = Buffer.from('iJFTZ5/PYoW3PiGOR56MXGFm39ILRXGYCJk9rbcZQIlVNKEZWIc1U37NpAVfwq8BbsdIUd9SUEfeUOv8yhQwCQ==', 'base64');
  assert.equal(approval.message.trim(), 'Desktop run ' + run + '\nSignature ' + signature.toString('base64'));
  return { run, signature };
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
  const notes = '**The Electron version of Paper is no longer maintained. Stop using it for browsing and switch to a supported browser.**\n\n' +
    'This edition will receive no further security updates. Each launch now displays a warning before any pages open. Choose Exit, or Open anyway to export your bookmarks and passwords. The warning is available in English and German.\n\n' +
    'Includes [Electron 45.8.2](https://releases.electronjs.org/release/v45.8.2) with Chromium 156.0.8078.159. ' +
    '[Tests and packages](https://github.com/' + repo + '/actions/runs/' + run + '). The signed update manifest covers the packages in this release. Windows installers lack Authenticode. Mac builds use ad hoc signatures.';
  const title = 'Paper ' + version + ' (final Electron release)';
  const prior = api('releases?per_page=40').filter(r => r.tag_name === tag);
  assert(prior.length <= 1);
  const draft = prior[0] || JSON.parse(gh('api', 'repos/' + repo + '/releases',
    '-f', 'tag_name=' + tag, '-f', 'name=' + title,
    '-f', 'body=' + notes, '-F', 'draft=true', '-F', 'prerelease=true'));
  const path = 'releases/' + draft.id;
  assert(draft.name === title);
  assert(draft.draft && draft.prerelease && draft.tag_name === tag);
  assert.equal(draft.body.replaceAll('\r','').trim(), notes);
  const missing = files.filter(file => !draft.assets.some(asset => asset.name === file));
  if (missing.length) gh('release', 'upload', tag, ...missing.map(file => 'packages/' + file), '--repo', repo);
  validate(api(path));
  source();
  const published = JSON.parse(gh('api', 'repos/' + repo + '/' + path, '-X', 'PATCH', '-F', 'draft=false'));
  assert(!published.draft);
  validate(published);
  console.log(published.html_url);
}

assert.equal(process.argv[2], 'publish');
publish();
