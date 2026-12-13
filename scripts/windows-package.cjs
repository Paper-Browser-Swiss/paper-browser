const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { getRawHeader } = require('@electron/asar');
const { NtExecutable, NtExecutableResource, Resource } = require('resedit');
const { version, numericVersion } = require('./windows-version.cjs');

// electron-builder writes a numeric product string to the launcher and a
// semver string to NSIS. Normalize only Paper's launcher before signing.
function prepareLauncher(file) {
  const exe = NtExecutable.from(fs.readFileSync(file));
  const resources = NtExecutableResource.from(exe);
  const entry = resources.entries.find(item => item.type === 'INTEGRITY' && item.id === 'ELECTRONASAR');
  const archive = path.join(path.dirname(file), 'resources', 'app.asar');
  const digest = createHash('sha256').update(getRawHeader(archive).headerString).digest('hex');
  if (!entry || !JSON.parse(Buffer.from(entry.bin)).some(item =>
    item.file === 'resources\\app.asar' && item.alg === 'SHA256' && item.value === digest)) {
    throw new Error('Paper.exe is missing the matching Electron archive digest');
  }
  const [info] = Resource.VersionInfo.fromEntries(resources.entries);
  info.setFileVersion(numericVersion);
  info.setProductVersion(numericVersion);
  for (const language of info.getAllLanguagesForStringValues()) {
    info.setStringValues(language, { ProductVersion: version, FileVersion: version, OriginalFilename: 'Paper.exe' });
  }
  info.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  fs.writeFileSync(file, Buffer.from(exe.generate()));
}

// Authenticode is a separate, opt-in release stage. This build hook never
// signs third-party binaries or provides developer builds with a certificate.
exports.sign = async ({ path: file }) => {
  if (path.basename(file) === 'Paper.exe') prepareLauncher(file);
  if (file.endsWith('.__uninstaller.exe')) {
    const parts = path.join(path.dirname(file), 'windows-parts');
    fs.mkdirSync(parts, { recursive: true });
    const uninstaller = path.join(parts, 'Uninstall Paper.exe');
    // Only the second, prepackaged pass may reuse the verified first-pass binary.
    if (process.env.PAPER_REUSE_UNINSTALLER === '1') fs.copyFileSync(uninstaller, file);
    else fs.copyFileSync(file, uninstaller);
  }
};
