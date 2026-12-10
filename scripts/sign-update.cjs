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
const installer = fs.readFileSync(path.join(dist, `Paper-Setup-${version}-x64.exe`));
const manifest = Buffer.from(JSON.stringify({ version, size: installer.length,
  sha256: createHash('sha256').update(installer).digest('hex') }) + '\n');
fs.writeFileSync(path.join(dist, 'paper-update.json'), manifest);
fs.writeFileSync(path.join(dist, 'paper-update.sig'), sign(null, manifest, key));
