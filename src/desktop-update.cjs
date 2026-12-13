const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const run = require('node:util').promisify(require('node:child_process').execFile);

function desktopDestination(target, application, env = process.env, executable = process.execPath) {
  if (!application.isPackaged || target !== process.platform + '-' + process.arch) return;
  let dest;
  if (target === 'linux-x64' && env.APPIMAGE && env.APPDIR && path.isAbsolute(env.APPDIR) &&
      executable.startsWith(env.APPDIR + '/') && env.APPIMAGE.endsWith('.AppImage')) {
    dest = env.APPIMAGE;
  } else if (['darwin-x64', 'darwin-arm64'].includes(target)) {
    dest = path.resolve(executable, '../../..');
    if (![os.homedir() + '/Applications/Paper.app', '/Applications/Paper.app'].includes(dest) ||
        executable !== dest + '/Contents/MacOS/Paper') return;
  } else return;
  try {
    const stat = fs.lstatSync(dest);
    const parent = path.dirname(dest);
    if (fs.realpathSync(dest) !== dest || stat.uid !== process.getuid() || (stat.mode & 0o022) ||
        (fs.statSync(parent).mode & 0o002) || (target === 'linux-x64' ? !stat.isFile() : !stat.isDirectory())) return;
    fs.accessSync(parent, fs.constants.W_OK | fs.constants.X_OK);
    return dest;
  } catch { return; }
}

async function extractMac(image, folder, version) {
  const volume = path.join(folder, 'volume');
  const bundle = path.join(folder, 'Paper.app');
  const options = { timeout: 90_000 };
  await fsp.mkdir(volume);
  await run('/usr/bin/hdiutil', ['attach', '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', volume, image], options);
  try {
    await run('/usr/bin/ditto', [path.join(volume, 'Paper.app'), bundle], options);
  } finally {
    await run('/usr/bin/hdiutil', ['detach', volume], options);
  }
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], options);
  const plist = path.join(bundle, 'Contents/Info.plist');
  for (const [field, expected] of [['CFBundleIdentifier', 'com.lhauri.paper'], ['CFBundleShortVersionString', version]]) {
    const { stdout } = await run('/usr/bin/plutil', ['-extract', field, 'raw', '-o', '-', plist], options);
    if (stdout.trim() !== expected) throw new Error('Incorrect Mac update ' + field);
  }
  return bundle;
}

// Swap two entries on one filesystem. No window in which the app is missing.
// Fail closed on filesystems or libc versions without an atomic exchange.
function exchange(first, second) {
  const koffi = require('koffi');
  const mac = process.platform === 'darwin';
  const lib = koffi.load(mac ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6');
  try {
    const status = mac
      ? lib.func('int renamex_np(const char *, const char *, unsigned int)')(first, second, 2)
      : lib.func('int renameat2(int, const char *, int, const char *, unsigned int)')(-100, first, -100, second, 2);
    if (status !== 0) throw new Error('Could not exchange the installed application.');
  } finally { lib.unload(); }
}

async function installDesktop(destination, installer, manifest, application) {
  const mac = process.platform === 'darwin';
  const folder = await fsp.mkdtemp(path.join(path.dirname(destination), '.paper-update-'));
  const image = path.join(folder, path.basename(installer));
  let keepBackup = false;
  try {
    await fsp.copyFile(installer, image, fs.constants.COPYFILE_EXCL);
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(image)) hash.update(chunk);
    if (hash.digest('hex') !== manifest.sha256 || (await fsp.stat(image)).size !== manifest.size) {
      throw new Error('Staged update changed.');
    }
    const next = mac ? await extractMac(image, folder, manifest.version) : image;
    if (!mac) await fsp.chmod(next, 0o755);
    exchange(destination, next);
    try {
      application.relaunch({ execPath: mac ? path.join(destination, 'Contents/MacOS/Paper') : destination, args: ['--updated'] });
    } catch (error) {
      keepBackup = true;
      exchange(destination, next);
      keepBackup = false;
      throw error;
    }
  } finally {
    if (!keepBackup) await fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { desktopDestination, exchange, installDesktop };
