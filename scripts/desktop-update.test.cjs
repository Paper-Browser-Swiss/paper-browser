const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHash, generateKeyPairSync, sign } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { packages, releaseManifest } = require('../src/release-files.cjs');
const { verifyManifest } = require('../src/updates.cjs');
const { exchange, desktopDestination, installDesktop } = require('../src/desktop-update.cjs');

test('one signed manifest targets four packages and works with existing Windows clients', () => {
  const version = '0.4.110-beta.141';
  const files = Object.values(packages).map((fn, i) => ({ name: fn(version), sha256: String(i).repeat(64), size: 10_000_000 + i }));
  const data = releaseManifest(version, files);
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const read = (target, value = data) => {
    const bytes = Buffer.from(JSON.stringify(value));
    return verifyManifest(bytes, sign(null, bytes, privateKey), publicKey, '0.4.109-beta.140', target);
  };
  assert.equal(read().size, files[0].size);
  for (const [i, target] of Object.keys(packages).entries()) assert.equal(read(target).sha256, files[i].sha256);
  assert.throws(() => read('darwin-arm64', { ...data, packages: {} }), /platform/);
  assert.throws(() => read('linux-x64', { ...data, packages: { 'linux-x64': files[2] } }), /platform/);
  assert.throws(() => releaseManifest(version, files.slice(1)), /Missing/);
  assert.throws(() => releaseManifest(version, files.concat(files)), /duplicate/);
  files[1].size = 1;
  assert.throws(() => releaseManifest(version, files), /metadata/);
});

test('native exchange preserves the existing install on failure', { skip: process.platform === 'win32' }, async t => {
  const folder = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'paper-swap-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const destination = path.join(folder, 'Paper.AppImage');
  const installer = path.join(folder, 'new.AppImage');
  fs.writeFileSync(destination, 'existing');
  fs.writeFileSync(installer, 'updated');
  exchange(destination, installer);
  assert.equal(fs.readFileSync(destination, 'utf8'), 'updated');
  exchange(destination, installer);
  assert.throws(() => exchange(destination, installer + '.absent'));
  if (process.platform === 'linux') {
    const app = { isPackaged: true, relaunch() { throw new Error('restart failed'); } };
    const env = { APPIMAGE: destination, APPDIR: folder + '/mount' };
    assert.equal(desktopDestination('linux-x64', app, env, env.APPDIR + '/paper'), destination);
    assert.equal(desktopDestination('linux-x64', app, env, '/usr/bin/paper'), undefined);
    const digest = { sha256: createHash('sha256').update('updated').digest('hex'), size: 7 };
    await assert.rejects(installDesktop(destination, installer, {}, app), /changed/);
    await assert.rejects(installDesktop(destination, installer, digest, app), /restart failed/);
    assert.equal(fs.readFileSync(destination, 'utf8'), 'existing');
    await installDesktop(destination, installer, digest, { relaunch({ execPath }) { assert.equal(execPath, destination); } });
    assert.equal(fs.readFileSync(destination, 'utf8'), 'updated');
    fs.accessSync(destination, fs.constants.X_OK);
  }
});
