const fs = require('node:fs');
const path = require('node:path');
const { createHash, createPublicKey, sign } = require('node:crypto');
const { version } = require('../package.json');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const signingKeyPath = process.env.PAPER_UPDATE_SIGN_KEY;
if (!signingKeyPath) throw new Error('Set PAPER_UPDATE_SIGN_KEY to the path of the private release signing key.');
const key = fs.readFileSync(signingKeyPath);
const expected = fs.readFileSync(path.join(root, 'src', 'update-public.pem'), 'utf8').trim();
if (createPublicKey(key).export({ type: 'spki', format: 'pem' }).trim() !== expected) throw new Error('The signing key is for a different update feed.');
const { packages, releaseManifest } = require('../src/release-files.cjs');
const files = Object.values(packages).map(filename => {
  const name = filename(version);
  const bytes = fs.readFileSync(path.join(process.argv[2] || dist, name));
  return { name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
});
const manifest = Buffer.from(JSON.stringify(releaseManifest(version, files)) + '\n');
fs.writeFileSync(path.join(dist, 'paper-update.json'), manifest);
fs.writeFileSync(path.join(dist, 'paper-update.sig'), sign(null, manifest, key));
