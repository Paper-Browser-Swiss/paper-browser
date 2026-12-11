const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { X509Certificate } = require('node:crypto');
const fs = require('node:fs/promises');
const https = require('node:https');
const path = require('node:path');
const { app } = require('electron');
const { toolbarMenuChecks } = require('./toolbar-menu-smoke.cjs');
const { dialogChecks } = require('./dialog-smoke.cjs');
const { settingsChecks } = require('./settings-smoke.cjs');

const hosts = ['login.paper.test', 'other.paper.test'];

async function testCertificate(names = hosts) {
  const directory = await fs.mkdtemp(path.join(app.getPath('userData'), 'tls-test-'));
  const key = path.join(directory, 'key.pem');
  const cert = path.join(directory, 'cert.pem');
  const openssl = process.env.ProgramFiles
    ? path.join(process.env.ProgramFiles, 'Git', 'usr', 'bin', 'openssl.exe') : 'openssl';
  try {
    const args = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2',
      '-subj', '/CN=' + names[0], '-addext', 'subjectAltName=' + names.map((name) => 'DNS:' + name).join(','),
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

async function runPasswordChecks({ window, activeTab, until, click, navigate, inspect, openSettings, services }) {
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
          (page.pathname === '/profile' ? '<input id="fixture-address" name="address" autocomplete="street-address">' : '') +
          '<input id="pass" type="password" name="pass" autocomplete="' + autocomplete + '"' + hidden + '>' +
          '<button' + override + '>Sign in</button></form>'));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    return server.address().port;
  };

  const menu = toolbarMenuChecks(window, until, click);
  const passwordOptions = async () => {
    await menu.open();
    await menu.select('Passwords');
    return menu.labels();
  };
  const accountItems = (labels) => labels.filter((label) => label.startsWith('Fill '));
  const checkNoAccounts = async () => {
    assert.deepEqual(accountItems(await passwordOptions()), []);
    await menu.dismiss();
  };
  const navigateTo = async (url) => {
    await navigate(url);
    await until(() => activeTab()?.url === url && activeTab().committed && !activeTab().loading, 'fixture navigation');
  };
  const pageJS = (source) => activeTab().view.webContents.executeJavaScript(source);
  const username = 'fixture.account@example.test';
  const password = 'Paper fixture - \u00E9 and "quotes"';
  const fields = () => pageJS('[document.querySelector("#user").value, document.querySelector("#pass").value]');
  const panels = dialogChecks(window, until);
  const settings = settingsChecks(window, until);
  async function rejectedFill(url) {
    await navigateTo(url);
    const [account] = accountItems(await passwordOptions());
    await menu.select(account);
    assert.equal((await panels.waitForDialog('Paper passwords')).message, 'Paper couldn’t fill this login.');
    await panels.respond('Done');
  }

  try {
    await menu.open();
    assert.equal(await menu.enabled('Passwords'), false);
    await menu.dismiss();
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
    const save = async () => menu.select((await passwordOptions()).find((label) => label.startsWith('Save login')));

    await save();
    const shown = await panels.waitForDialog('Save login');
    assert.match(shown.detail, /login\.paper\.test/);
    assert.ok(!shown.detail.includes(password));
    assert.equal(shown.focused, 'Cancel');
    await panels.respond('Cancel');
    await assert.rejects(fs.access(vaultPath), { code: 'ENOENT' });

    await save();
    await panels.waitForDialog('Save login');
    await panels.respond('Save');
    let encrypted;
    await until(async () => {
      encrypted = await fs.readFile(vaultPath).catch(() => null);
      return encrypted?.length > 0;
    }, 'encrypted vault written');
    assert.ok(!encrypted.includes(Buffer.from(username)));
    assert.ok(!encrypted.includes(Buffer.from(password)));

    await navigateTo(origin + '/login?opened=again');
    assert.deepEqual(await fields(), ['', '']);
    const [saved] = accountItems(await passwordOptions());
    assert.ok(saved.includes(username));
    const [oldToken, oldAction] = await menu.execute(`[
      current.token, menuLevels.at(-1).entries.find(({ label }) => label.startsWith('Fill ')).action
    ]`);
    await menu.select(saved);
    await until(async () => (await fields())[1] === password, 'explicit autofill');
    assert.deepEqual(await fields(), [username, password]);
    assert.equal(submissions, 0);

    await navigateTo('https://' + hosts[1] + ':' + port + '/login');
    assert.deepEqual(accountItems(await passwordOptions()), []);
    await menu.execute('window.paperDialog.finish(' + oldToken + ', ' + oldAction + ')');
    await menu.dismiss();
    assert.deepEqual(await fields(), ['', '']);
    await navigateTo('https://' + hosts[0] + ':' + otherPort + '/login');
    await checkNoAccounts();

    for (const page of ['/foreign', '/blob', '/override', '/get', '/hidden', '/signup']) {
      await rejectedFill(origin + page);
      assert.deepEqual(await fields(), ['', '']);
    }
    await rejectedFill(origin + '/frame');
    assert.equal(await pageJS('document.querySelector("iframe").contentDocument.querySelector("#pass").value'), '');
    assert.equal(submissions, 0);

    await openSettings('passwords');
    await settings.click('#manage-passwords');
    await until(() => settings.inspect('document.querySelectorAll("#password-list li").length === 1'), 'saved login listed');
    assert.ok(!(await settings.inspect('document.querySelector("#password-list").textContent')).includes(password));
    await settings.click('#password-list button');
    await panels.waitForDialog('Remove saved login');
    await panels.respond('Remove');
    await until(() => settings.inspect('document.querySelectorAll("#password-list li").length === 0'), 'saved login removed');
    await settings.click('#close-settings');
    await navigateTo(origin + '/login');
    await checkNoAccounts();

    await pageJS('document.querySelector("#user").value = "prompt.fixture";' +
      'document.querySelector("#pass").value = "synthetic prompt password";' +
      'document.querySelector("form").addEventListener("submit", (event) => event.preventDefault());');
    await activeTab().view.webContents.executeJavaScript('document.querySelector("form").requestSubmit()', true);
    await panels.waitForDialog('Save login');
    await panels.respond('Cancel');

    await activeTab().view.webContents.executeJavaScript('window.permissionFixture = Notification.requestPermission(); null', true);
    await panels.waitForDialog('Website permission');
    await panels.respond('Block');
    assert.equal(await pageJS('window.permissionFixture'), 'denied');

    await navigateTo(origin + '/profile');
    const profile = { 'street-address': '12 Paper Fixture Lane' };
    await services.autofill.save(profile);
    const profileFile = await fs.readFile(path.join(app.getPath('userData'), 'autofill.bin'));
    assert.ok(!profileFile.includes(Buffer.from(profile['street-address'])));
    await pageJS('document.querySelector("#fixture-address").focus()');
    services.allWindows().find((entry) => entry.window === window).perform('fill-profile');
    await panels.waitForDialog('Fill saved details');
    await panels.respond('Fill this form');
    await until(async () => await pageJS('document.querySelector("#fixture-address").value') === profile['street-address'], 'explicit address autofill');
    await services.autofill.clear();

    console.log('Verified login encryption, manual and prompted save, explicit fill, permission denial, and encrypted address autofill.');
  } finally {
    browsing.setCertificateVerifyProc(null);
    for (const server of servers) {
      server.closeAllConnections();
      server.close();
    }
  }
}

module.exports = { runPasswordChecks, testCertificate };
