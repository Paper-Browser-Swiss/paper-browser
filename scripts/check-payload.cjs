const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { inflateRawSync } = require('node:zlib');
const { execFileSync } = require('node:child_process');
const asar = require('@electron/asar');
const { NtExecutable, NtExecutableResource } = require('resedit');
const { version } = require('./windows-version.cjs');

const sha = data => createHash('sha256').update(data).digest('hex');

// Authenticode updates only the checksum, the certificate directory and
// the aligned certificate table for these unsigned, single-signature inputs.
// Windows verifies trust and time stamps separately in signpath.ps1.
function compareSigned(original, signed) {
  const pe = original.readUInt32LE(60);
  assert.equal(original.readUInt32LE(pe), 0x4550);
  const optional = pe + 24;
  const magic = original.readUInt16LE(optional);
  assert.ok([0x10b, 0x20b].includes(magic));
  const checksum = optional + 64;
  const cert = optional + (magic === 0x20b ? 112 : 96) + 32;
  assert.equal(original.readBigUInt64LE(cert), 0n, 'Input already has a certificate');
  const offset = signed.readUInt32LE(cert);
  const size = signed.readUInt32LE(cert + 4);
  assert.equal(offset, Math.ceil(original.length / 8) * 8, 'Unexpected certificate location');
  assert.ok(size > 8 && offset + size === signed.length, 'Invalid certificate bounds');
  assert.ok(signed.subarray(original.length, offset).every(byte => !byte), 'Unexpected padding');
  for (const [start, end] of [[0, checksum], [checksum + 4, cert], [cert + 8, original.length]]) {
    assert.ok(original.subarray(start, end).equals(signed.subarray(start, end)), 'Signing changed the executable payload');
  }
}

// Paper uses the standard non-solid zlib NSIS build with an embedded 7z.
// Check both NSIS-only files and the contents of the application archive.
function verifyNsis(installer, files) {
  const marker = Buffer.from('efbeadde4e756c6c736f6674496e7374', 'hex');
  const header = installer.indexOf(marker) - 4;
  assert.ok(header > 0, 'Missing NSIS header');
  const end = header + installer.readUInt32LE(header + 24) - 4;
  assert.ok(end < installer.length, 'Truncated NSIS');
  const missing = new Set(files);
  for (let pos = header + 28; pos + 4 <= end;) {
    const chunk = installer.readUInt32LE(pos);
    const length = chunk & 0x7fffffff;
    pos += 4;
    assert.ok(length && pos + length <= end, 'Invalid NSIS block');
    const raw = installer.subarray(pos, pos + length);
    pos += length;
    if (!(chunk & 0x80000000) && length > 16_000_000) continue;
    const data = chunk === length ? raw : inflateRawSync(raw, { maxOutputLength: 16_000_000 });
    for (const file of missing) if (data.equals(fs.readFileSync(file))) missing.delete(file);
  }
  assert.equal(missing.size, 0, 'Missing expected NSIS content ' + [...missing].join(', '));
}

async function verifyPackage() {
  const root = path.resolve(__dirname, '..');
  const dist = path.join(root, 'dist');
  const app = path.join(dist, 'win-unpacked');
  const installer = path.join(dist, 'Paper-Setup-' + version + '-x64.exe');
  const helper = path.join(root, 'assets', 'PaperUpdateWindow.exe');
  const archive = path.join(app, 'resources', 'app.asar');
  verifyNsis(fs.readFileSync(installer), [helper, path.join(root, 'assets', 'Paper-privacy.txt'),
    path.join(dist, 'windows-parts', 'Uninstall Paper.exe')]);
  const seven = await require('app-builder-lib/out/toolsets/7zip').getPath7za();
  for (const name of ['Paper.exe', 'resources/app.asar', 'resources/Paper-LICENSE.txt',
    'resources/Paper-THIRD-PARTY.md', 'resources/Paper-PRIVACY.md']) {
    const bytes = execFileSync(seven, ['x', '-so', installer, name.replaceAll('/', '\\')],
      { maxBuffer: 350 * 1024 ** 2, windowsHide: true });
    assert.equal(sha(bytes), sha(fs.readFileSync(path.join(app, name))), 'Wrong installed bytes for ' + name);
  }
  const packaged = JSON.parse(asar.extractFile(archive, 'package.json'));
  assert.equal(packaged.version, version);
  assert.equal(packaged.license, 'GPL-3.0-only');
  assert.ok(asar.extractFile(archive, 'assets/PaperUpdateWindow.exe').equals(fs.readFileSync(helper)));
  const exe = NtExecutable.from(fs.readFileSync(path.join(app, 'Paper.exe')), { ignoreCert: true });
  const integrity = NtExecutableResource.from(exe).entries.find(e => e.id === 'ELECTRONASAR' && e.type === 'INTEGRITY');
  assert.ok(JSON.parse(Buffer.from(integrity.bin)).some(entry => entry.alg === 'SHA256' &&
    entry.file === 'resources\\app.asar' && entry.value === sha(asar.getRawHeader(archive).headerString)));
  console.log('Verified the NSIS payload, app archive, both helper copies, uninstaller and notices for ' + version);
}

if (require.main === module) {
  if (process.argv[2] === 'compare') compareSigned(fs.readFileSync(process.argv[3]), fs.readFileSync(process.argv[4]));
  else verifyPackage().catch(error => { console.error(error); process.exitCode = 1; });
}
module.exports = { compareSigned, verifyNsis };
