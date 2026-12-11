const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { X509Certificate } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const fs = require('node:fs/promises');
const https = require('node:https');
const path = require('node:path');
const { app } = require('electron');
const { toolbarMenuChecks } = require('./toolbar-menu-smoke.cjs');
const { dialogChecks } = require('./dialog-smoke.cjs');
const { checkNotice } = require('./notice-smoke.cjs');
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
      if (request.method === 'POST' && ['/api-login', '/api-rejected'].includes(page.pathname)) {
        request.resume();
        response.writeHead(page.pathname === '/api-login' ? 200 : 401, { 'Content-Type': 'application/json' });
        response.end('{}');
        return;
      }
      if (request.method === 'POST' && page.pathname === '/submit') {
        request.resume();
        response.writeHead(303, { Location: '/signed-in' });
        response.end();
        return;
      }
      if (page.pathname === '/signed-in') {
        response.end('<!doctype html><title>Paper login fixture</title><p>Signed in</p>');
        return;
      }
      if (page.pathname === '/rejected') response.statusCode = 401;
      const external = 'https://other.paper.test:' + server.address().port + '/submit';
      const action = page.pathname === '/foreign' ? external :
        page.pathname === '/blob' ? 'blob:' + origin + '/fixture' : page.pathname === '/failure' ? '/rejected' : '/submit';
      const method = ['/get', '/spa'].includes(page.pathname) ? 'get' : 'post';
      const override = page.pathname === '/override' ? ' formaction="' + external + '"' : '';
      const hidden = page.pathname === '/hidden' ? ' style="opacity:0"' : '';
      const autocomplete = page.pathname === '/signup' ? 'new-password' : 'current-password';
      const scrollFixture = page.pathname === '/scroll';
      response.end('<!doctype html><title>Paper login fixture</title>' +
        (scrollFixture ? '<div id="login-scroll" style="height:300px;overflow:auto"><div style="padding:160px 12px 600px">' : '') +
        (page.pathname === '/frame' ? '<iframe src="/login"></iframe>' :
          '<form method="' + method + '" action="' + action + '">' +
          '<input id="user"' + (scrollFixture ? ' type="email"' : '') + ' name="user" autocomplete="username">' +
          (page.pathname === '/profile' ?
            '<textarea id="fixture-address" name="address" autocomplete="street-address"></textarea>' +
            '<input id="fixture-organization" autocomplete="organization">' +
            '<input id="fixture-birthday" type="date" autocomplete="bday">' +
            '<input id="fixture-birthyear" type="number" autocomplete="bday-year">' +
            '<select id="fixture-birthmonth" autocomplete="bday-month"><option value="">Choose month</option><option value="2">February</option></select>' +
            '<input id="fixture-birthday-part" autocomplete="bday-day">' +
            '<input id="fixture-hidden-birthday" type="date" autocomplete="bday" hidden>' : '') +
          '<input id="pass" type="password" name="pass" autocomplete="' + autocomplete + '"' + hidden + '>' +
          '<button' + override + '>Sign in</button><p role="alert" id="login-error"></p></form>') +
        (scrollFixture ? '</div></div>' : '') +
        (page.pathname === '/spa' ? '<script>document.querySelector("form").onsubmit=event => {' +
          'event.preventDefault(); event.target.remove(); history.replaceState(null,"","#success");};</script>' : '') +
        (['/async-login', '/async-rejected'].includes(page.pathname) ?
          '<script>document.querySelector("form").onsubmit=async event=>{event.preventDefault();' +
          'const response=await fetch("' + (page.pathname === '/async-login' ? '/api-login' : '/api-rejected') + '",{method:"POST"});' +
          'if(response.ok) location.replace("/signed-in"); else document.getElementById("login-error").textContent="Sign in failed";};</script>' : ''));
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
    assert.equal(shown.message, origin);
    const promptFields = () => panels.view().webContents.executeJavaScript(`[...document.querySelectorAll("#sheet-fields input")]
      .map(input => [input.value, input.type])`);
    assert.deepEqual(await promptFields(), [[username, 'text'], [password, 'password']]);
    await panels.view().webContents.executeJavaScript('document.querySelector(".password-visibility button").click()');
    assert.equal((await promptFields())[1][1], 'text');
    await panels.view().webContents.executeJavaScript('document.querySelector(".password-visibility button").click()');
    assert.equal((await promptFields())[1][1], 'password');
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

    await navigateTo(origin + '/scroll');
    const wasVisible = window.isVisible();
    window.show();
    window.focus();
    await until(() => window.isFocused(), 'password suggestion window focused');
    const suggestion = () => window.contentView.children.find((view) => view.webContents?.getURL().endsWith('/suggestions.html'));
    const mouseClick = (page, x, y) => {
      for (const type of ['mouseDown', 'mouseUp']) page.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
    };
    const guest = activeTab().view.webContents;
    guest.focus();
    await pageJS('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    const point = await pageJS(`(() => {
      const input = document.querySelector('#user').getBoundingClientRect();
      return [Math.round(input.x + 12), Math.round(input.y + input.height / 2)];
    })()`);
    mouseClick(guest, ...point);
    await until(() => suggestion()?.webContents.executeJavaScript('document.body.textContent.includes("fixture.account")'),
      'saved login is suggested beneath the email input');
    const originalY = suggestion().getBounds().y;
    await pageJS('document.querySelector("#login-scroll").scrollTop = 48');
    await until(() => suggestion()?.getBounds().y === originalY - 48, 'password suggestion follows a nested scroll');
    await pageJS('document.querySelector("#login-scroll").scrollTop = 220');
    await until(() => !suggestion(), 'password suggestion hides when its field is clipped');
    assert.equal(await pageJS('document.activeElement.id'), 'user');
    await pageJS('document.querySelector("#login-scroll").scrollTop = 0');
    await until(() => suggestion()?.getBounds().y === originalY, 'password suggestion returns with the focused email field');
    mouseClick(suggestion().webContents, 20, 18);
    await until(async () => (await fields())[1] === password, 'saved login can be picked after scrolling');
    assert.deepEqual(await fields(), [username, password]);
    if (!wasVisible) window.hide();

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
    assert.equal(await settings.inspect('document.querySelector("[data-setting=autoSavePasswords]").checked'), false);
    await until(() => settings.inspect('document.querySelectorAll("#password-list li").length === 1'), 'saved login listed');
    assert.ok(!(await settings.inspect('document.querySelector("#password-list").textContent')).includes(password));
    const filterLogins = (query) => settings.inspect(`(() => {
      const filter = document.querySelector('#password-filter');
      filter.value = ${JSON.stringify(query)};
      filter.dispatchEvent(new Event('input', { bubbles: true }));
      return document.querySelectorAll('#password-list li').length;
    })()`);
    assert.equal(await filterLogins('unlisted'), 0);
    assert.equal(await filterLogins('FIXTURE.ACCOUNT'), 1);
    const [record] = await services.vault.list(origin);
    await settings.click('[data-login-action$=edit-password]');
    assert.equal((await panels.waitForDialog('Saved login')).message, origin);
    assert.deepEqual(await promptFields(), [[username, 'text'], [password, 'password']]);
    assert.equal(await panels.view().webContents.executeJavaScript('document.activeElement.id'), 'sheet-title');
    await panels.view().webContents.executeJavaScript('document.querySelector(".password-visibility button").click()');
    assert.deepEqual((await promptFields())[1], [password, 'text']);
    const draft = (name, pass) => panels.view().webContents.executeJavaScript(`(() => {
      document.querySelector('#sheet-field-0').value = ${JSON.stringify(name)};
      document.querySelector('#sheet-field-1').value = ${JSON.stringify(pass)};
    })()`);
    await draft('cancelled@example.test', 'unsaved synthetic edit');
    await panels.escape();
    assert.equal((await services.vault.get(origin, record.id)).password, password);
    await settings.click('[data-login-action$=edit-password]');
    await panels.waitForDialog('Saved login');
    assert.deepEqual((await promptFields())[1], [password, 'password']);
    const otherUsername = 'other@example.test';
    await services.vault.save(origin, { username: otherUsername, password: 'other synthetic password' });
    await draft(otherUsername, 'edited after scrolling');
    const dialog = panels.view().webContents;
    await dialog.executeJavaScript('document.querySelector("#sheet-actions .primary").click()');
    await until(() => dialog.executeJavaScript('document.querySelector("#sheet-detail").textContent.includes("already uses that username")'),
      'duplicate username leaves the attempted edit open');
    assert.deepEqual(await promptFields(), [[otherUsername, 'text'], ['edited after scrolling', 'password']]);
    const renamed = 'renamed@example.test';
    await draft(renamed, 'edited after scrolling');
    await panels.respond('Save changes');
    await until(async () => (await services.vault.get(origin, record.id))?.username === renamed, 'saved login edited in place');
    assert.equal((await services.vault.get(origin, record.id)).password, 'edited after scrolling');
    const [other] = (await services.vault.list(origin)).filter(({ username }) => username === otherUsername);
    assert.equal((await services.vault.get(origin, other.id)).password, 'other synthetic password');
    await services.vault.remove(other.id);
    await until(() => settings.inspect('document.querySelector("#passwords-status").textContent.includes("match")'), 'filter reflects the rename');
    assert.equal(await filterLogins('renamed'), 1);
    await settings.click('[data-login-action$=remove-password]');
    await panels.waitForDialog('Remove saved login');
    await panels.respond('Remove');
    await until(() => settings.inspect('document.querySelectorAll("#password-list li").length === 0'), 'saved login removed');
    await settings.click('#close-settings');
    await navigateTo(origin + '/login');
    await checkNoAccounts();

    const submitLogin = (name, pass) => activeTab().view.webContents.executeJavaScript(`(() => {
      document.querySelector('#user').value = ${JSON.stringify(name)};
      document.querySelector('#pass').value = ${JSON.stringify(pass)};
      document.querySelector('form').requestSubmit();
    })()`, true);
    await navigateTo(origin + '/failure');
    await submitLogin('rejected-fixture', 'synthetic rejected password');
    await until(() => activeTab()?.committed && !activeTab().loading && activeTab().url.endsWith('/rejected'), 'failed sign-in response');
    await wait(600);
    assert.equal(panels.view(), undefined, 'failed sign-in does not ask to save');
    assert.equal((await services.vault.list(origin)).length, 0);

    await navigateTo(origin + '/login');
    await submitLogin('prompt.fixture', 'synthetic prompt password');
    await until(() => activeTab().url === origin + '/signed-in', 'POST redirected after sign-in');
    await panels.waitForDialog('Save login');
    assert.deepEqual(await promptFields(), [['prompt.fixture', 'text'], ['synthetic prompt password', 'password']]);
    await panels.view().webContents.executeJavaScript('document.querySelector("#sheet-field-0").value = "edited.fixture";' +
      'document.querySelector("#sheet-field-1").value = "edited synthetic password";');
    await panels.respond('Save');
    const savedLogin = async (username) => (await services.vault.list(origin)).find((entry) => entry.username === username);
    await until(() => savedLogin('edited.fixture'), 'edited login saved from the prompt');
    const edited = await services.vault.get(origin, (await savedLogin('edited.fixture')).id);
    assert.equal(edited.password, 'edited synthetic password');

    await openSettings('passwords');
    await settings.click('[data-action=add-password]');
    await panels.waitForDialog('Add password');
    await panels.view().webContents.executeJavaScript(`(() => {
      for (const [index, value] of ${JSON.stringify([origin, 'manual.fixture', 'synthetic manual password'])}.entries()) {
        document.querySelector('#sheet-field-' + index).value = value;
      }
    })()`);
    await panels.respond('Save password');
    await until(() => savedLogin('manual.fixture'), 'manually added password is in the encrypted vault');
    await settings.click('[data-setting=autoSavePasswords]');
    await until(() => services.settings.autoSavePasswords === true, 'automatic login saving enabled');
    await settings.click('#close-settings');
    await navigateTo(origin + '/spa');
    await submitLogin('automatic.fixture', 'synthetic automatic password');
    await until(() => savedLogin('automatic.fixture'), 'automatic save after the JavaScript login form disappears');
    assert.equal(panels.view(), undefined);
    await until(() => window.contentView.children.find((view) => view.webContents?.getURL().endsWith('/notice.html'))
      ?.webContents.executeJavaScript('document.querySelector("#notice-message").textContent === "Login saved."'),
    'automatic save notification contains only the confirmation');
    await checkNotice(window, until, 'Login saved.');

    await navigateTo(origin + '/async-rejected');
    await submitLogin('async-rejected.fixture', 'synthetic rejected async password');
    await until(() => pageJS('document.getElementById("login-error").textContent === "Sign in failed"'), 'failed request keeps the sign-in form');
    await navigateTo(origin + '/async-login');
    await submitLogin('async-redirect.fixture', 'synthetic async password');
    await until(() => activeTab().url === origin + '/signed-in', 'successful login fetch redirects with the form still present on the previous page');
    await until(() => savedLogin('async-redirect.fixture'), 'the fetch-and-redirect sign-in saves credentials');
    assert.equal(await savedLogin('async-rejected.fixture'), undefined);

    await activeTab().view.webContents.executeJavaScript('window.permissionFixture = Notification.requestPermission(); null', true);
    await panels.waitForDialog('Website permission');
    await panels.respond('Block');
    assert.equal(await pageJS('window.permissionFixture'), 'denied');
    assert.equal(services.settings.permissions[origin].notifications, false);
    await click('#connection');
    await panels.waitForDialog('Site information');
    await panels.respond('Site settings');
    await until(() => settings.visible('site'), 'HTTPS site permission settings');
    assert.equal(await settings.inspect('document.querySelector("[data-permission=notifications]").value'), 'block');
    assert.equal(await settings.inspect('!!document.querySelector("[data-permission=camera] option[value=allow]")'), true);
    await settings.inspect(`(() => {
      for (const [id, value] of [['notifications','allow'], ['camera','allow'], ['microphone','block']]) {
        const control = document.querySelector('[data-permission="' + id + '"]');
        control.value = value; control.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
    await until(() => services.settings.permissions[origin]?.notifications === true, 'notification override allows this origin');
    await settings.click('#close-settings');
    await until(() => pageJS('Notification.permission === "granted"'), 'Chromium applies the saved notification grant');
    assert.deepEqual(await pageJS(`Promise.all(['camera','microphone'].map(async name =>
      (await navigator.permissions.query({ name })).state))`), ['granted', 'denied']);

    const legacy = { 'street-address': '12 Paper Fixture Lane' };
    await services.autofill.save(legacy);
    await openSettings('autofill');
    await until(() => settings.inspect('document.querySelector("[name=street-address]").value === "12 Paper Fixture Lane"'),
      'existing encrypted profile populates settings');
    assert.match(await settings.inspect('document.querySelector("#autofill-privacy").textContent'), /off remote servers/);
    assert.deepEqual(await settings.inspect('[...document.querySelectorAll("#autofill-profile h2")].map((heading) => heading.textContent)'),
      ['Personal information', 'Contact details', 'Address', 'Payment card']);
    await settings.inspect(`const query = document.getElementById("settings-query");
      query.value = 'birthday'; query.dispatchEvent(new Event('input', { bubbles: true }));`);
    await settings.click('#settings-result-list button');
    assert.equal(await settings.inspect('document.activeElement.name'), 'bday');
    const profile = { ...legacy, bday: '1992-02-29', organization: 'Paper Fixture', 'address-line2': 'Suite 6' };
    const submitProfile = (values) => settings.inspect(`(() => {
      const form = document.querySelector('#autofill-profile');
      for (const [name, value] of Object.entries(${JSON.stringify(values)})) form.elements.namedItem(name).value = value;
      form.requestSubmit();
    })()`);
    await submitProfile({ bday: '2999-01-01' });
    await checkNotice(window, until, 'Enter a valid date of birth.');
    assert.equal(await settings.inspect('document.querySelector("[name=bday]").value'), '2999-01-01');
    assert.deepEqual(await services.autofill.read(), legacy);
    await submitProfile({ bday: profile.bday, organization: profile.organization, 'address-line2': profile['address-line2'] });
    await checkNotice(window, until, 'Saved autofill details on this PC.');
    await until(() => settings.inspect('document.querySelector("[name=bday]").value === "1992-02-29"'), 'submitted fields remain visible after save');
    assert.deepEqual(await services.autofill.read(), profile);
    const profileFile = await fs.readFile(path.join(app.getPath('userData'), 'autofill.bin'));
    for (const value of Object.values(profile)) assert.ok(!profileFile.includes(Buffer.from(value)));
    const settingsView = settings.page();
    await settings.click('#close-settings');
    await until(() => settingsView.isDestroyed(), 'closing the last Settings tab releases the displayed profile');
    await navigateTo(origin + '/profile');
    const filledFields = () => pageJS(`['#fixture-address', '#fixture-organization', '#fixture-birthday', '#fixture-birthyear', '#fixture-birthmonth',
      '#fixture-birthday-part', '#fixture-hidden-birthday'].map(selector => document.querySelector(selector).value)`);
    await pageJS('document.querySelector("#fixture-address").focus()');
    services.allWindows().find((entry) => entry.window === window).perform('fill-profile');
    await panels.waitForDialog('Fill saved details');
    assert.deepEqual(await filledFields(), Array(7).fill(''), 'form requires confirmation before receiving data');
    const beforeFill = submissions;
    await panels.respond('Fill this form');
    await until(async () => (await filledFields())[5] === '29', 'explicit birthday and address autofill');
    assert.deepEqual(await filledFields(), ['12 Paper Fixture Lane\nSuite 6', profile.organization, profile.bday, '1992', '2', '29', '']);
    assert.equal(submissions, beforeFill, 'filling leaves submission to the user');
    await openSettings('autofill');
    await until(() => settings.inspect('document.querySelector("[name=bday]").value === "1992-02-29"'), 'profile reopens with saved fields');
    await submitProfile({ organization: '' });
    await checkNotice(window, until, 'Saved autofill details on this PC.');
    const { organization, ...remaining } = profile;
    assert.deepEqual(await services.autofill.read(), remaining, 'clearing one input leaves the other fields intact');
    await settings.click('#clear-profile');
    await checkNotice(window, until, 'Removed saved autofill details.');
    assert.deepEqual(await services.autofill.read(), {});
    await settings.click('#close-settings');

    console.log('Verified suggestions during scrolling, encrypted login editing, POST and JavaScript sign-ins, automatic save notices, and editable Autofill.');
  } finally {
    browsing.setCertificateVerifyProc(null);
    for (const server of servers) {
      server.closeAllConnections();
      server.close();
    }
  }
}

module.exports = { runPasswordChecks, testCertificate };
