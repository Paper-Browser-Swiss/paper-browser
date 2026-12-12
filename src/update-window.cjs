const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { appearanceTheme } = require('./settings.cjs');

const helperName = 'PaperUpdateWindow.exe';
const jobPrefix = 'paper-update-';

function waitUntilShown(child) {
  return new Promise((resolve, reject) => {
    let pending = '';
    const finish = (error) => {
      clearTimeout(timeout);
      child.off('exit', onExit);
      child.off('error', finish);
      child.stdout.off('data', onData);
      if (error) reject(error);
      else resolve();
    };
    const onExit = () => finish(new Error('The update window closed before it was ready.'));
    const onData = (chunk) => {
      pending += chunk;
      if (pending.includes('\n')) finish(pending.trim() === 'ready' ? undefined : new Error('Invalid update window response.'));
    };
    const timeout = setTimeout(() => finish(new Error('Paper couldn’t show the update window.')), 7000);
    child.once('exit', onExit);
    child.once('error', finish);
    child.stdout.setEncoding('utf8').on('data', onData);
  });
}

async function createUpdateWindow({ folder, version, sha256 }, settings, { parent = process.pid, executable = process.execPath } = {}) {
  const palette = appearanceTheme(settings);
  const logoFile = palette === 'blue' ? 'logo.png' : `logo-${palette}.png`;
  const helper = path.join(folder, helperName);
  const packaged = await fs.readFile(path.join(__dirname, '..', 'assets', helperName));
  await fs.writeFile(helper, packaged, { flag: 'wx', mode: 0o700 });
  const logo = await fs.readFile(path.join(__dirname, 'ui', logoFile));
  await fs.writeFile(path.join(folder, 'logo.png'), logo, { flag: 'wx', mode: 0o600 });
  const child = spawn(helper, ['apply', String(parent), executable, version, sha256, settings.themeMode || 'light', settings.language || 'en'], {
    detached: true, stdio: ['pipe', 'pipe', 'ignore'], cwd: folder,
  });
  child.stdin.on('error', () => {});
  try {
    await waitUntilShown(child);
  } catch (error) {
    child.stdin.destroy();
    child.stdout.destroy();
    child.kill();
    throw error;
  }

  const send = (message) => new Promise((resolve, reject) => {
    if (child.exitCode !== null || child.stdin.destroyed) return reject(new Error('The update window closed.'));
    child.stdin.write(message + '\n', (error) => error ? reject(error) : resolve());
  });
  const disconnect = () => {
    child.stdin.end();
    child.stdout.destroy();
    child.unref();
  };
  let lastPercent = 0;
  let lastReport = 0;
  return {
    download(received, total) {
      const percent = Math.floor(received * 100 / total);
      const now = Date.now();
      if (percent === lastPercent || (percent < 100 && now - lastReport < 50)) return;
      lastPercent = percent;
      lastReport = now;
      void send('bytes ' + percent).catch(() => {});
    },
    verifying: () => send('verify'),
    async install() {
      await send('install');
      disconnect();
    },
    async close() {
      await send('cancel').catch(() => {});
      disconnect();
    },
  };
}

async function cleanUpdateWindows(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(jobPrefix) ||
        !/^[a-z0-9]{6}$/i.test(entry.name.slice(jobPrefix.length))) continue;
    const folder = path.join(directory, entry.name);
    const marker = path.join(folder, 'finished');
    if (!await fs.stat(marker).catch(() => null)) continue;
    try {
      const files = await fs.readdir(folder);
      for (const file of files) {
        if ([helperName, 'logo.png'].includes(file) || /^Paper-Setup-\d+\.\d+\.\d+(?:-beta\.\d+)?-x64\.exe$/.test(file)) {
          await fs.unlink(path.join(folder, file));
        }
      }
      await fs.unlink(marker);
      await fs.rmdir(folder);
    } catch { /* The updater may still be closing. */ }
  }
}

module.exports = { createUpdateWindow, cleanUpdateWindows };
