const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, verify } = require('node:crypto');
const { spawn } = require('node:child_process');
const { app } = require('electron');
const { fetchAsset } = require('./network-asset.cjs');

const release = 'https://github.com/lhauri/paper/releases/latest/download/';
const allowed = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
const maxInstaller = 200 * 1024 * 1024;
const versionPattern = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;

function verifyManifest(bytes, signature, publicKey, installedVersion) {
  if (signature.length !== 64 || !verify(null, bytes, publicKey, signature)) throw new Error('The update signature is invalid.');
  const manifest = JSON.parse(bytes.toString('utf8'));
  if (!versionPattern.test(manifest?.version) || !versionPattern.test(installedVersion) || !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
      !Number.isInteger(manifest.size) || manifest.size < 1_000_000 || manifest.size > maxInstaller) throw new Error('Invalid update manifest.');
  const current = installedVersion.split('.').map(Number);
  const target = manifest.version.split('.').map(Number);
  const difference = target.map((value, index) => value - current[index]).find(Boolean);
  return difference > 0 ? manifest : null;
}

class Updates {
  constructor(directory) { this.directory = directory; }

  async check() {
    if (!app.isPackaged) return null;
    if (this.checking) return this.checking;
    this.checking = this.#check().finally(() => { this.checking = undefined; });
    return this.checking;
  }

  async #check() {
    const publicKey = await fs.readFile(path.join(__dirname, 'update-public.pem'));
    const bytes = await fetchAsset(release + 'paper-update.json', { allowed, limit: 4096 });
    const signature = await fetchAsset(release + 'paper-update.sig', { allowed, limit: 64 });
    const manifest = verifyManifest(bytes, signature, publicKey, app.getVersion());
    if (!manifest) return null;
    this.available = manifest;
    return { version: manifest.version };
  }

  async install(version) {
    const manifest = this.available;
    if (!manifest || manifest.version !== version || this.installing) return false;
    this.installing = true;
    try {
      const name = `Paper-Setup-${manifest.version}-x64.exe`;
      const bytes = await fetchAsset(release + name, { allowed, limit: manifest.size });
      if (bytes.length !== manifest.size || createHash('sha256').update(bytes).digest('hex') !== manifest.sha256) {
        throw new Error('The installer did not match the signed release.');
      }
      const folder = await fs.mkdtemp(path.join(this.directory, 'paper-update-'));
      const installer = path.join(folder, name);
      await fs.writeFile(installer, bytes, { flag: 'wx', mode: 0o600 });
      await new Promise((resolve, reject) => {
        const child = spawn(installer, ['/S', '--updated', '--force-run'], { detached: true, windowsHide: true, stdio: 'ignore' });
        child.once('spawn', () => { child.unref(); resolve(); });
        child.once('error', reject);
      });
      app.quit();
      return true;
    } finally { this.installing = false; }
  }
}

module.exports = { Updates, verifyManifest };
