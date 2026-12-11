const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { app } = require('electron');
const { dialogChecks } = require('./dialog-smoke.cjs');
const { settingsChecks } = require('./settings-smoke.cjs');

async function runWebStoreChecks({ services, until, id }) {
  const { window, activeTab, perform } = await services.open({ hidden: true });
  const inspect = (source) => window.webContents.executeJavaScript(source);
  const click = (selector) => inspect(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const panels = dialogChecks(window, until);
  const settings = settingsChecks(window, until);
  const waitForPage = (check, label) => until(check, label).catch((error) => {
    const { url, title, committed, loading, error: loadError } = activeTab();
    throw new Error(error.message + ' ' + JSON.stringify({ url, title, committed, loading, loadError }));
  });
  try {
    perform('extensions');
    await until(() => settings.visible('extensions'), 'Extensions panel');
    await settings.click('[data-action="open-web-store"]');
    await waitForPage(() => activeTab()?.committed && /https:\/\/(?:chromewebstore|consent)\.google\.com\//.test(activeTab().url),
      'Chrome Web Store or Google consent opened in a browser tab');
    if (new URL(activeTab().url).origin === 'https://consent.google.com') {
      const consent = activeTab().view.webContents;
      await until(() => consent.executeJavaScript(`(() => {
        const reject = [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Reject all');
        if (reject) reject.click();
        return Boolean(reject);
      })()`), 'declined optional Google cookies in the test profile');
      await waitForPage(() => activeTab().committed && activeTab().url.startsWith('https://chromewebstore.google.com/'),
        'Chrome Web Store opened after the consent page');
    }
    assert.equal(new URL(activeTab().url).origin, 'https://chromewebstore.google.com');
    perform('navigate', `https://chromewebstore.google.com/detail/${id}`);
    await waitForPage(() => inspect('!document.querySelector("#install-store-extension").hidden'), 'install action on a live store listing');
    await click('#install-store-extension');
    const approval = await panels.waitForDialog('Install extension');
    assert.ok(approval.message);
    assert.ok(approval.rows['Requested access']);
    assert.equal(approval.focused, 'Cancel');
    const extensions = activeTab().view.webContents.session.extensions;
    assert.ok(!extensions.getExtension(id));
    await panels.respond('Install extension');
    await until(() => Boolean(extensions.getExtension(id)), 'verified extension installed into the isolated profile');
    const installed = extensions.getExtension(id);
    const settingsFile = path.join(app.getPath('userData'), 'settings.json');
    const savedPaths = async () => JSON.parse(await fs.readFile(settingsFile, 'utf8')).extensions || [];
    await until(async () => (await savedPaths()).includes(installed.path), 'retained store extension path');
    perform('extensions');
    await until(() => settings.inspect('document.querySelectorAll("#extension-list button").length === 1'), 'store extension listed');
    await settings.click('#extension-list button');
    await until(async () => !(await savedPaths()).includes(installed.path) && !extensions.getExtension(id), 'removed store extension');
    await until(async () => (await fs.stat(installed.path).catch(() => null)) === null, 'removed store package files');
    console.log('Chrome Web Store verified: live listing, signed package, confirmation, install, and removal.');
  } finally {
    window.close();
  }
}

module.exports = { runWebStoreChecks };
