const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { authenticate, checkBuilds } = require('../ops/runtime/signer.cjs');
const { issuer, audience, repo, workflow, pinned, nextVersion, select, validateUpgrade } = require('../ops/runtime/policy.cjs');

test('runtime choices keep stable patch and minor updates flowing during major review', () => {
  const tags = { latest: '46.1.0', '45-x-y': '45.7.1' };
  assert.deepEqual(select('45.7.0', tags), { target: '45.7.1', review: '46.1.0' });
  assert.deepEqual(select('45.7.1', tags), { target: '', review: '46.1.0' });
  assert.equal(select('45.7.0', tags, '46.1.0').target, '46.1.0');
  assert.equal(select('45.5.0', { latest: '45.7.0' }).target, '45.7.0');
  assert.equal(select('45.8.0', { latest: '45.7.0' }).target, '');
  assert.throws(() => select('45.7.0', tags, '46.0.0'));
  assert.throws(() => select('45.7.0', { latest: '46.0.0-beta.3' }));
  assert.throws(() => select('45.7.0', { latest: '46.0.0', '45-x-y': '45.8.0;foo' }));
  assert.equal(nextVersion('0.4.110-beta.141'), '0.4.111-beta.142');
  assert.equal(nextVersion('1.0.1'), '1.0.2');
});

test('reject extra package edits, automatic majors and incorrect npm integrity', () => {
  const base = { devDependencies: { electron: '45.1.0' }, version: '1.0.1' };
  const pkg = { devDependencies: { electron: '46.1.0' }, version: '1.0.2' };
  const info = { electron: '46.1.0', integrity: 'abc', url: 'pkg' };
  const lock = { version: pkg.version, packages: { '': pkg,
    'node_modules/electron': { version: info.electron, resolved: info.url, integrity: 'abc' } } };
  validateUpgrade(base, pkg, lock, info, 'workflow_dispatch');
  assert.throws(() => validateUpgrade(base, pkg, lock, info, 'schedule'));
  assert.throws(() => validateUpgrade(base, { ...pkg, scripts: {} }, lock, info, 'workflow_dispatch'));
  assert.throws(() => validateUpgrade(base, pkg, lock, { ...info, integrity: 'bad' }, 'workflow_dispatch'));
});

const sha = 'a'.repeat(40);
const claims = {
  aud: audience, iss: issuer, repository: repo, repository_id: '1492688096', repository_owner_id: '367729089',
  repository_visibility: 'public', ref: 'refs/heads/main', ref_type: 'branch', runner_environment: 'github-hosted',
  workflow_ref: repo + '/' + workflow + '@refs/heads/main', workflow_sha: sha, sha, event_name: 'schedule',
  run_id: '10', run_attempt: '1', jti: 'example', nbf: 99, iat: 100, exp: 400,
};
test('signer enforces a single short-lived GitHub identity on reviewed main workflow runs', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const keys = [{ ...publicKey.export({ format: 'jwk' }), kid: 'k' }];
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const token = extra => {
    const body = encode({ alg: 'RS256', kid: 'k' }) + '.' + encode({ ...claims, ...extra });
    return body + '.' + crypto.sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url');
  };
  for (const extra of [{ aud: 'other' }, { exp: 101 }, { ref: 'refs/heads/test' }, { event_name: 'pull_request' },
    { workflow_ref: 'other' }, { repository_id: '9' }, { runner_environment: 'self-hosted' }, { run_attempt: '2' }]) {
    await assert.rejects(authenticate(token(extra), 102, keys));
  }
  await assert.rejects(authenticate(token({}) + 'aa', 102, keys));
  assert.deepEqual(await authenticate(token({}), 102, keys), claims);
  await assert.rejects(authenticate(token({}), 102, keys), /replay/);
});

test('signer checks all four build results and deployed workflow pins', () => {
  const trusted = Object.fromEntries(pinned.map(file => [file, sha]));
  const tree = { tree: pinned.map(path => ({ path, sha, type: 'blob' })) };
  const run = { head_sha: sha, head_branch: 'main', path: workflow, event: 'schedule', run_attempt: 1, status: 'in_progress' };
  const jobs = ['windows-latest', 'ubuntu-22.04', 'macos-15', 'macos-15-intel']
    .map(os => ({ name: 'Test / build (' + os + ')', conclusion: 'success', head_sha: sha }));
  jobs.push({ name: 'Authorize packages', status: 'in_progress' });
  checkBuilds(claims, run, jobs, tree, trusted);
  assert.throws(() => checkBuilds(claims, run, jobs, tree, {}));
  jobs[0].conclusion = 'failure';
  assert.throws(() => checkBuilds(claims, run, jobs, tree, trusted));
});
