const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, verify } = require('node:crypto');
const { spawn } = require('node:child_process');
const { app } = require('electron');
const { fetchAsset } = require('./network-asset.cjs');

const { packages } = require('./release-files.cjs');
const { desktopDestination, installDesktop } = require('./desktop-update.cjs');

const repository = require('../package.json').repository.replace(/\.git$/, '');
const releases = repository + '/releases/';
const listReleases = 'https://api.github.com/repos' + new URL(repository).pathname + '/releases?per_page=20';
const allowed = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
const apiHost = new Set(['api.github.com']);
const maxInstaller = 200 * 1024 * 1024;
const versionPattern = /^\d{1,5}\.\d{1,5}\.\d{1,5}(?:-beta\.[1-9]\d{0,4})?$/;
const startupCheckTimeout = 3000;
const startupDownloadTimeout = 120_000;
const startupDownloadIdleTimeout = 8000;
const checkInterval = 60 * 60_000;

function verifyManifest(bytes, signature, publicKey, installedVersion, target = 'win32-x64') {
  if (signature.length !== 64 || !verify(null, bytes, publicKey, signature)) throw new Error('The update signature is invalid.');
  const data = JSON.parse(bytes.toString('utf8'));
  const native = data?.packages?.[target];
  if (target !== 'win32-x64' && (!Object.hasOwn(packages, target) || native?.name !== packages[target](data?.version))) {
    throw new Error('No signed update for this platform.');
  }
  const manifest = target === 'win32-x64' ? data : { version: data.version, size: native.size, sha256: native.sha256 };
  if (!versionPattern.test(manifest?.version) || !versionPattern.test(installedVersion) || !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
      !Number.isInteger(manifest.size) || manifest.size < 1_000_000 || manifest.size > maxInstaller) throw new Error('Invalid update manifest.');
  return compareVersions(manifest.version, installedVersion) > 0 ? manifest : null;
}

function compareVersions(left, right) {
  const parts = (version) => {
    const [versionNumber, beta] = version.split('-beta.');
    return [...versionNumber.split('.').map(Number), beta ? Number(beta) : Infinity];
  };
  const target = parts(left);
  return parts(right).reduce((order, value, index) => order || Math.sign(target[index] - value) || 0, 0);
}

function launchInstaller(installer) {
  return new Promise((resolve, reject) => {
    const child = spawn(installer, ['/S', '--updated', '--force-run'], { detached: true, windowsHide: true, stdio: 'ignore' });
    child.once('spawn', () => { child.unref(); resolve(); });
    child.once('error', reject);
  });
}

class Updates {
  constructor(directory, { application = app, fetch = fetchAsset, launch = launchInstaller, openProgress,
    publicKeyPath = path.join(__dirname, 'update-public.pem'), platform = process.platform, arch = process.arch } = {}) {
    this.target = platform + '-' + arch;
    this.destination = desktopDestination(this.target, application);
    this.supported = this.target === 'win32-x64' || Boolean(this.destination);
    this.directory = directory;
    this.application = application;
    this.fetch = fetch;
    this.launch = launch;
    this.openProgress = openProgress;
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

  // One timer for the entire application. Only explicit confirmation or the
  // existing startup preference may start a download.
  monitor(enabled, changed) {
    if (!this.supported || !this.application.isPackaged || this.timer) return;
    this.timer = setInterval(async () => {
      if (!enabled() || this.prompting || this.installing || this.checking) return;
      const previous = this.available?.version;
      try { await this.check(); } catch { /* A background check must stay silent. */ }
      if (this.timer && this.available?.version !== previous) changed();
    }, checkInterval);
    this.timer.unref();
  }

  stopMonitoring() {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async check({ signal = AbortSignal.timeout(15_000) } = {}) {
    if (!this.supported || !this.application.isPackaged) return null;
    if (this.checking) return this.checking;
    this.checking = this.#check(signal).then(manifest => {
      this.available = manifest;
      return manifest && { version: manifest.version };
    }).catch(error => {
      this.available = undefined;
      throw error;
    }).finally(() => { this.checking = undefined; });
    return this.checking;
  }

  async #check(signal) {
    const installed = this.application.getVersion();
    let release = releases + 'latest/download/';
    let expectedVersion;
    if (installed.includes('-beta.')) {
      const result = JSON.parse(await this.fetch(listReleases, { allowed: apiHost, limit: 512 * 1024, signal }));
      if (!Array.isArray(result)) throw new Error('The update feed returned an invalid release list.');
      const versions = result.filter((entry) => entry && !entry.draft && typeof entry.tag_name === 'string' &&
        entry.tag_name.startsWith('v') && versionPattern.test(entry.tag_name.slice(1)) &&
        Array.isArray(entry.assets) && entry.assets.some((asset) => asset?.name === 'paper-update.json'))
        .map((entry) => entry.tag_name.slice(1))
        .filter((candidate) => compareVersions(candidate, installed) > 0)
        .sort((a, b) => compareVersions(b, a));
      [expectedVersion] = versions;
      if (!expectedVersion) return null;
      release = releases + 'download/v' + expectedVersion + '/';
    }
    const publicKey = await fs.readFile(this.publicKeyPath);
    const [bytes, signature] = await Promise.all([
      this.fetch(release + 'paper-update.json', { allowed, limit: 4096, signal }),
      this.fetch(release + 'paper-update.sig', { allowed, limit: 64, signal }),
    ]);
    const manifest = verifyManifest(bytes, signature, publicKey, installed, this.target);
    if (!manifest) return null;
    if (expectedVersion && manifest.version !== expectedVersion) throw new Error('The signed update does not match its release.');
    return { ...manifest, release };
  }

  async install(version, { signal, idleTimeout, beforeLaunch } = {}) {
    const manifest = this.available;
    if (!this.supported || !manifest || manifest.version !== version || this.installing) return false;
    this.installing = true;
    let folder;
    let installer;
    let partial;
    let progress;
    let rollback;
    try {
      const name = packages[this.target](manifest.version);
      folder = await fs.mkdtemp(path.join(this.directory, 'paper-update-'));
      if (this.openProgress && !this.destination) {
        progress = await this.openProgress({ folder, version, sha256: manifest.sha256 });
      }
      partial = path.join(folder, name + '.part');
      const hash = createHash('sha256');
      const file = await fs.open(partial, 'wx', 0o600);
      let received = 0;
      try {
        await this.fetch(manifest.release + name, { allowed, limit: manifest.size, signal, idleTimeout,
          async onChunk(chunk) {
            received += chunk.length;
            if (received > manifest.size) throw new Error('Download exceeded the signed size.');
            hash.update(chunk);
            await file.writeFile(chunk);
            progress?.download(received, manifest.size);
          },
        });
      } finally {
        await file.close();
      }
      await progress?.verifying();
      if (received !== manifest.size || hash.digest('hex') !== manifest.sha256) {
        throw new Error('The installer did not match the signed release.');
      }
      installer = path.join(folder, name);
      await fs.rename(partial, installer);
      partial = undefined;
      signal?.throwIfAborted();
      rollback = await beforeLaunch?.();
      signal?.throwIfAborted();
      if (this.destination) {
        await installDesktop(this.destination, installer, manifest, this.application);
        await fs.unlink(installer).catch(() => {});
        await fs.rmdir(folder).catch(() => {});
      } else if (progress) await progress.install();
      else await this.launch(installer);
      this.application.quit();
      return true;
    } catch (error) {
      if (typeof rollback === 'function') {
        try { await rollback(); } catch { console.warn('Paper could not remove the update session.'); }
      }
      await progress?.close();
      if (partial) await fs.unlink(partial).catch(() => {});
      if (installer) await fs.unlink(installer).catch(() => {});
      if (folder) await fs.rmdir(folder).catch(() => {});
      throw error;
    } finally { this.installing = false; }
  }
}

module.exports = { Updates, verifyManifest };
