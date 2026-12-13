const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { repo, workflow, audience, issuer, json, pinned, select, electronInfo, validateUpgrade } = require('./policy.cjs');
const { releaseManifest } = require('../../src/release-files.cjs');
const endpoint = new URL(audience).pathname;
const api = 'https://api.github.com/repos/' + repo;
const decode = input => JSON.parse(Buffer.from(input, 'base64url').toString('utf8'));
const branch = 'refs/heads/main';
const sha = /^[0-9a-f]{40}$/;
const buildNames = ['windows-latest', 'ubuntu-22.04', 'macos-15', 'macos-15-intel'];
const seen = new Map();
let jwks, refresh = 0;

async function authenticate(jwt, now = Date.now() / 1000, keys) {
  const [header, body, signature, ...tail] = jwt.split('.');
  assert(signature && !tail.length);
  const { kid, alg } = decode(header);
  assert(alg === 'RS256' && typeof kid === 'string');
  if (!keys && now >= refresh) {
    jwks = (await json(issuer + '/.well-known/jwks')).keys;
    refresh = now + 300;
  }
  const jwk = (keys || jwks).find(item => item.kid === kid && item.kty === 'RSA');
  assert(jwk && crypto.verify('RSA-SHA256', Buffer.from(header + '.' + body),
    crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(signature, 'base64url')));
  const token = decode(body);
  for (const [field, value] of Object.entries({
    aud: audience, iss: issuer, repository: repo, repository_id: '1492688096', repository_owner_id: '367729089',
    repository_visibility: 'public', ref: branch, ref_type: 'branch', runner_environment: 'github-hosted',
    workflow_ref: repo + '/' + workflow + '@' + branch, workflow_sha: token.sha,
  })) assert.equal(token[field], value, field);
  assert(['schedule', 'workflow_dispatch'].includes(token.event_name));
  assert(sha.test(token.sha) && /^\d+$/.test(token.run_id) && token.run_attempt === '1');
  assert(token.jti && [token.nbf, token.iat, token.exp].every(Number.isSafeInteger));
  assert(token.nbf <= now + 15 && token.iat <= now + 15 && token.exp > now && token.exp - token.iat <= 600);
  for (const [id, expires] of seen) if (expires < now) seen.delete(id);
  assert(!seen.has(token.jti), 'replay');
  seen.set(token.jti, token.exp);
  return token;
}

function checkBuilds(token, run, jobs, tree, trusted) {
  assert(!tree.truncated && run.head_sha === token.sha && run.head_branch === 'main' && run.path === workflow &&
    run.event === token.event_name && run.run_attempt === 1 && run.status === 'in_progress', 'run');
  for (const file of pinned) {
    assert(trusted[file] && tree.tree.some(item => item.path === file && item.type === 'blob' && item.sha === trusted[file]), file);
  }
  for (const label of buildNames) {
    const matches = jobs.filter(job => job.name.endsWith(' / build (' + label + ')'));
    assert(matches.length === 1 && matches[0].conclusion === 'success' && matches[0].head_sha === token.sha, label);
  }
  const running = jobs.find(job => job.name === 'Authorize packages' && job.status === 'in_progress');
  assert(running && (!token.check_run_id || String(running.id) === String(token.check_run_id)), 'job');
}

async function authorize(token, candidate, trusted) {
  assert(sha.test(candidate));
  const rehearsal = candidate === token.sha;
  const runURL = api + '/actions/runs/' + token.run_id;
  const [run, result, tree, collected, main] = await Promise.all([
    json(runURL), json(runURL + '/attempts/1/jobs'), json(api + '/git/trees/' + token.sha + '?recursive=1'),
    json(runURL + '/artifacts'), json(api + '/git/ref/heads/main'),
  ]);
  assert.equal(main.object.sha, token.sha, 'stale source');
  checkBuilds(token, run, result.jobs, tree, trusted);
  const source = ref => 'https://raw.githubusercontent.com/' + repo + '/' + ref + '/';
  const base = await json(source(token.sha) + 'package.json');
  let version = base.version;
  if (!rehearsal) {
    const [ref, commit, pkg, lock, tags] = await Promise.all([
      json(api + '/git/ref/heads/automation/runtime-' + token.run_id), json(api + '/commits/' + candidate),
      json(source(candidate) + 'package.json'), json(source(candidate) + 'package-lock.json'),
      json('https://registry.npmjs.org/-/package/electron/dist-tags'),
    ]);
    assert(ref.object.sha === candidate && commit.parents.length === 1 && commit.parents[0].sha === token.sha);
    assert.deepEqual(commit.files.map(file => file.filename).sort(), ['docs/THIRD-PARTY.md', 'package-lock.json', 'package.json']);
    assert(commit.files.every(file => file.status === 'modified'));
    const current = base.devDependencies.electron;
    const next = pkg.devDependencies.electron;
    const choice = select(current, tags);
    assert(next === choice.target || (token.event_name === 'workflow_dispatch' && next === choice.review));
    validateUpgrade(base, pkg, lock, await electronInfo(next), token.event_name);
    version = pkg.version;
  }
  assert.equal(collected.total_count, 4, 'artifact count');
  const files = collected.artifacts.map(item => {
    assert(!item.expired && item.workflow_run?.head_sha === token.sha && /^sha256:[a-f0-9]{64}$/.test(item.digest));
    return { name: item.name, size: item.size_in_bytes, sha256: item.digest.slice(7) };
  });
  const bytes = Buffer.from(JSON.stringify(releaseManifest(version, files)) + '\n');
  // A rehearsal proof is never a valid Paper signature over any JSON manifest.
  return rehearsal ? Buffer.concat([Buffer.from('paper-rehearsal-v1\n'), bytes]) : bytes;
}

function serve() {
  const key = crypto.createPrivateKey(fs.readFileSync(path.join(process.env.CREDENTIALS_DIRECTORY, 'release-key')));
  assert(crypto.createPublicKey(key).equals(crypto.createPublicKey(fs.readFileSync(path.join(__dirname, '../../src/update-public.pem')))));
  const trusted = JSON.parse(fs.readFileSync(path.join(__dirname, 'pin.json')));
  assert.equal(process.env.LISTEN_PID, String(process.pid));
  assert.equal(process.env.LISTEN_FDS, '1');
  let active = 0;
  const server = http.createServer({ maxHeaderSize: 12288, requestTimeout: 10_000 }, async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    const reject = code => response.writeHead(code).end();
    if (request.method !== 'POST' || request.url !== endpoint) return reject(404);
    if (active >= 4) return reject(429);
    if (!request.headers.authorization?.startsWith('Bearer ') || request.headers['content-length'] !== '40') return reject(401);
    active++;
    let verified;
    try {
      let candidate = '';
      for await (const chunk of request) candidate += chunk.toString('ascii');
      if (!sha.test(candidate)) return reject(400);
      verified = await authenticate(request.headers.authorization.slice(7));
      const bytes = await authorize(verified, candidate, trusted);
      assert(verified.exp > Date.now() / 1000);
      console.log('Authorized run', verified.run_id, 'candidate', candidate, 'rehearsal', candidate === verified.sha);
      response.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(crypto.sign(null, bytes, key));
    } catch (error) {
      // Never echo requests, tokens, or exception values to the caller or journal.
      if (verified) console.error('Denied run', verified.run_id, error.name, error.stack?.split('\n').find(s => s.includes('signer.cjs:')));
      reject(403);
    } finally { active--; }
  });
  server.maxConnections = 12;
  server.listen({ fd: 3 });
}

if (require.main === module) serve();
module.exports = { authenticate, checkBuilds };
