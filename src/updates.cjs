const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, verify } = require('node:crypto');
const { spawn } = require('node:child_process');
const { app } = require('electron');
const { fetchAsset } = require('./network-asset.cjs');

const release = require('../package.json').repository.replace(/\.git$/, '') + '/releases/latest/download/';
const allowed = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
const maxInstaller = 200 * 1024 * 1024;
const versionPattern = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
const startupCheckTimeout = 3000;
const startupDownloadTimeout = 120_000;
const startupDownloadIdleTimeout = 8000;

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

function launchInstaller(installer) {
  return new Promise((resolve, reject) => {
    const child = spawn(installer, ['/S', '--updated', '--force-run'], { detached: true, windowsHide: true, stdio: 'ignore' });
    child.once('spawn', () => { child.unref(); resolve(); });
    child.once('error', reject);
  });
}

class Updates {
  constructor(directory, { application = app, fetch = fetchAsset, launch = launchInstaller,
    publicKeyPath = path.join(__dirname, 'update-public.pem') } = {}) {
    this.directory = directory;
    this.application = application;
    this.fetch = fetch;
    this.launch = launch;
    this.publicKeyPath = publicKeyPath;
  }

  async applyAtStartup({ enabled, restarted, beforeLaunch } = {}) {
    if (!enabled || restarted || !this.application.isPackaged) return false;
    try {
      const update = await this.check({ signal: AbortSignal.timeout(startupCheckTimeout) });
      return update ? await this.install(update.version, {
        signal: AbortSignal.timeout(startupDownloadTimeout), idleTimeout: startupDownloadIdleTimeout, beforeLaunch,
      }) : false;
    } catch {
      return false;
    }
  }

  async check({ signal = AbortSignal.timeout(15_000) } = {}) {
    if (!this.application.isPackaged) return null;
    if (this.checking) return this.checking;
    this.checking = this.#check(signal).finally(() => { this.checking = undefined; });
    return this.checking;
  }

  async #check(signal) {
    this.available = undefined;
    const publicKey = await fs.readFile(this.publicKeyPath);
    const [bytes, signature] = await Promise.all([
      this.fetch(release + 'paper-update.json', { allowed, limit: 4096, signal }),
      this.fetch(release + 'paper-update.sig', { allowed, limit: 64, signal }),
    ]);
    const manifest = verifyManifest(bytes, signature, publicKey, this.application.getVersion());
    if (!manifest) return null;
    this.available = manifest;
    return { version: manifest.version };
  }

  async install(version, { signal, idleTimeout, beforeLaunch } = {}) {
    const manifest = this.available;
    if (!manifest || manifest.version !== version || this.installing) return false;
    this.installing = true;
    let folder;
    let installer;
    try {
      const name = `Paper-Setup-${manifest.version}-x64.exe`;
      const bytes = await this.fetch(release + name, { allowed, limit: manifest.size, signal, idleTimeout });
      if (bytes.length !== manifest.size || createHash('sha256').update(bytes).digest('hex') !== manifest.sha256) {
        throw new Error('The installer did not match the signed release.');
      }
      folder = await fs.mkdtemp(path.join(this.directory, 'paper-update-'));
      installer = path.join(folder, name);
      await fs.writeFile(installer, bytes, { flag: 'wx', mode: 0o600 });
      signal?.throwIfAborted();
      beforeLaunch?.();
      await this.launch(installer);
      this.application.quit();
      return true;
    } catch (error) {
      if (installer) await fs.unlink(installer).catch(() => {});
      if (folder) await fs.rmdir(folder).catch(() => {});
      throw error;
    } finally { this.installing = false; }
  }
}

module.exports = { Updates, verifyManifest };
