const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { packages } = require('../src/release-files.cjs');
const { installDesktop } = require('../src/desktop-update.cjs');
const { version } = require('../package.json');

async function check() {
  const file = packages[process.platform + '-' + process.arch](version);
  const installer = path.resolve('dist', file);
  const folder = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'paper-package-test-'));
  const mac = process.platform === 'darwin';
  const destination = path.join(folder, mac ? 'Paper.app' : 'Paper.AppImage');
  const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  try {
    if (mac) fs.mkdirSync(destination);
    else fs.writeFileSync(destination, 'previous');
    const manifest = { version, size: fs.statSync(installer).size, sha256: hash(installer) };
    let queued;
    await installDesktop(destination, installer, manifest, { relaunch(options) { queued = options; } });
    assert.deepEqual(queued.args, ['--updated']);
    fs.accessSync(queued.execPath, fs.constants.X_OK);
    if (mac) {
      require('node:child_process').execFileSync('/usr/bin/lipo', [queued.execPath,
        '-verify_arch', process.arch === 'arm64' ? 'arm64' : 'x86_64']);
    } else assert.equal(hash(destination), manifest.sha256);
    console.log('Verified staged package ' + file);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
