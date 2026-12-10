const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { X509Certificate } = require('node:crypto');
const fs = require('node:fs/promises');
const https = require('node:https');
const path = require('node:path');
const { app, dialog, Menu } = require('electron');

const hosts = ['login.paper.test', 'other.paper.test'];

async function testCertificate() {
  const directory = await fs.mkdtemp(path.join(app.getPath('userData'), 'tls-test-'));
  const key = path.join(directory, 'key.pem');
  const cert = path.join(directory, 'cert.pem');
  const openssl = process.env.ProgramFiles
    ? path.join(process.env.ProgramFiles, 'Git', 'usr', 'bin', 'openssl.exe') : 'openssl';
  try {
    const args = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2',
      '-subj', '/CN=login.paper.test', '-addext', 'subjectAltName=DNS:login.paper.test,DNS:other.paper.test',
      '-keyout', key, '-out', cert];
    try {
      execFileSync(openssl, args, { stdio: 'ignore', windowsHide: true, timeout: 8000 });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      execFileSync('openssl', args, { stdio: 'ignore', windowsHide: true, timeout: 8000 });
    }
    return { key: await fs.readFile(key), cert: await fs.readFile(cert) };
  } finally {
    await fs.rm(key, { force: true });
    await fs.rm(cert, { force: true });
    await fs.rmdir(directory);
  }
}

async function runPasswordChecks({ window, activeTab, until, click, navigate, inspect, openSettings }) {
  const browsing = activeTab().view.webContents.session;
  const vaultPath = path.join(app.getPath('userData'), 'passwords.bin');
  const fixture = await testCertificate();
  const fingerprint = new X509Certificate(fixture.cert).fingerprint256;
  const servers = [];
  let submissions = 0;
  let origin;
  const serve = async () => {
    const server = https.createServer(fixture, (request, response) => {
      if (request.method === 'POST') submissions++;
      response.setHeader('Content-Type', 'text/html');
      response.setHeader('Cache-Control', 'no-store');
      const page = new URL(request.url, origin);
      const external = 'https://other.paper.test:' + server.address().port + '/submit';
      const action = page.pathname === '/foreign' ? external :
        page.pathname === '/blob' ? 'blob:' + origin + '/fixture' : '/submit';
      const method = page.pathname === '/get' ? 'get' : 'post';
      const override = page.pathname === '/override' ? ' formaction="' + external + '"' : '';
      const hidden = page.pathname === '/hidden' ? ' style="opacity:0"' : '';
      const autocomplete = page.pathname === '/signup' ? 'new-password' : 'current-password';
      response.end('<!doctype html><title>Paper login fixture</title>' +
        (page.pathname === '/frame' ? '<iframe src="/login"></iframe>' :
          '<form method="' + method + '" action="' + action + '">' +
          '<input id="user" name="user" autocomplete="username">' +
          '<input id="pass" type="password" name="pass" autocomplete="' + autocomplete + '"' + hidden + '>' +
          '<button' + override + '>Sign in</button></form>'));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    return server.address().port;
  };

  const getMenu = async () => {
    const original = Menu.prototype.popup;
    let item;
    Menu.prototype.popup = function () {
      item = this.items.find(({ label }) => label === 'Passwords');
    };
    try {
      await click('#menu');
      await until(() => item, 'Passwords menu');
      return item;
    } finally {
      Menu.prototype.popup = original;
    }
  };
  const choose = (item) => item.click({}, window, window.webContents);
  const accountItems = (item) => item.submenu.items.filter(({ label }) => label.startsWith('Fill '));
  const navigateTo = async (url) => {
    await navigate(url);
    await until(() => activeTab()?.url === url && activeTab().committed && !activeTab().loading, 'fixture navigation');
  };
  const pageJS = (source) => activeTab().view.webContents.executeJavaScript(source);
  const username = 'fixture.account@example.test';
  const password = 'Paper fixture - \u00E9 and "quotes"';
  const fields = () => pageJS('[document.querySelector("#user").value, document.querySelector("#pass").value]');
  const originalDialog = dialog.showMessageBox;
  let shown;
  let response = 0;
  dialog.showMessageBox = async (_window, options) => {
    shown = options;
    return { response };
  };
  async function rejectedFill(url) {
    await navigateTo(url);
    shown = null;
    const [account] = accountItems(await getMenu());
    choose(account);
    await until(() => shown?.message === 'Paper couldn’t fill this login.', 'unsafe form refused');
  }

  try {
    assert.equal((await getMenu()).enabled, false);
    const port = await serve();
    const otherPort = await serve();
    origin = 'https://' + hosts[0] + ':' + port;
    browsing.setCertificateVerifyProc(({ hostname, certificate }, decide) => {
      const matches = hosts.includes(hostname) && new X509Certificate(certificate.data).fingerprint256 === fingerprint;
      decide(matches ? 0 : -3);
    });

    await navigateTo(origin + '/login');
    assert.deepEqual(await fields(), ['', '']);
    await pageJS('document.querySelector("#user").value = ' + JSON.stringify(username) + ';' +
      'document.querySelector("#pass").value = ' + JSON.stringify(password) + ';');
    const saveItem = () => getMenu().then((item) => item.submenu.items.find(({ label }) => label.startsWith('Save login')));

    choose(await saveItem());
    await until(() => shown?.title === 'Save login', 'explicit save confirmation');
    assert.match(shown.detail, /login\.paper\.test/);
    assert.ok(!shown.detail.includes(password));
    assert.equal(shown.defaultId, 0);
    await assert.rejects(fs.access(vaultPath), { code: 'ENOENT' });

    shown = null;
    response = 1;
    choose(await saveItem());
    let encrypted;
    await until(async () => {
      encrypted = await fs.readFile(vaultPath).catch(() => null);
      return encrypted?.length > 0;
    }, 'encrypted vault written');
    assert.ok(!encrypted.includes(Buffer.from(username)));
    assert.ok(!encrypted.includes(Buffer.from(password)));

    await navigateTo(origin + '/login?opened=again');
    assert.deepEqual(await fields(), ['', '']);
    const [saved] = accountItems(await getMenu());
    assert.ok(saved.label.includes(username));
    choose(saved);
    await until(async () => (await fields())[1] === password, 'explicit autofill');
    assert.deepEqual(await fields(), [username, password]);
    assert.equal(submissions, 0);

    await navigateTo('https://' + hosts[1] + ':' + port + '/login');
    assert.equal(accountItems(await getMenu()).length, 0);
    choose(saved);
    assert.deepEqual(await fields(), ['', '']);
    await navigateTo('https://' + hosts[0] + ':' + otherPort + '/login');
    assert.equal(accountItems(await getMenu()).length, 0);

    for (const page of ['/foreign', '/blob', '/override', '/get', '/hidden', '/signup']) {
      await rejectedFill(origin + page);
      assert.deepEqual(await fields(), ['', '']);
    }
    await rejectedFill(origin + '/frame');
    assert.equal(await pageJS('document.querySelector("iframe").contentDocument.querySelector("#pass").value'), '');
    assert.equal(submissions, 0);

    await openSettings();
    await click('#manage-passwords');
    await until(() => inspect('document.querySelectorAll("#password-list li").length === 1'), 'saved login listed');
    assert.ok(!(await inspect('document.querySelector("#password-list").textContent')).includes(password));
    await click('#password-list button');
    await until(() => inspect('document.querySelectorAll("#password-list li").length === 0'), 'saved login removed');
    await click('#close-settings');
    await navigateTo(origin + '/login');
    assert.equal(accountItems(await getMenu()).length, 0);

    console.log('Password smoke checks passed: Windows encryption, save confirmation, explicit fill, isolation, form checks and removal.');
  } finally {
    dialog.showMessageBox = originalDialog;
    browsing.setCertificateVerifyProc(null);
    for (const server of servers) {
      server.closeAllConnections();
      server.close();
    }
  }
}

module.exports = { runPasswordChecks };
