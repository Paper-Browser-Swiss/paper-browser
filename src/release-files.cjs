// Keep the original Windows fields at the top level for already-installed browsers.
const packages = {
  'win32-x64': version => 'Paper-Setup-' + version + '-x64.exe',
  'linux-x64': version => 'Paper-' + version + '-linux-x86_64.AppImage',
  'darwin-arm64': version => 'Paper-' + version + '-macOS-arm64.dmg',
  'darwin-x64': version => 'Paper-' + version + '-macOS-x64.dmg',
};

function releaseManifest(version, files) {
  const records = {};
  for (const [target, filename] of Object.entries(packages)) {
    const name = filename(version);
    const matches = files.filter(file => file.name === name);
    if (matches.length !== 1) throw new Error('Missing or duplicate package ' + name);
    const { size, sha256 } = matches[0];
    if (!Number.isSafeInteger(size) || size < 1_000_000 || size > 200 * 1024 * 1024 ||
        typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw new Error('Invalid package metadata');
    records[target] = { name, size, sha256 };
  }
  const { size, sha256 } = records['win32-x64'];
  return { version, size, sha256, packages: records };
}

module.exports = { packages, releaseManifest };
