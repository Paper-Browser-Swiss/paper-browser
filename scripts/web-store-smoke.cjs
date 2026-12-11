const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { app } = require('electron');
const { dialogChecks } = require('./dialog-smoke.cjs');
const { settingsChecks } = require('./settings-smoke.cjs');
const { extensionPage } = require('../src/extension-panels.cjs');

async function runWebStoreChecks({ services, until, id }) {
  const { window, activeTab, perform, installFromStore } = await services.open({ hidden: true });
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
    window.show();
    window.focus();
    perform('navigate', `https://chromewebstore.google.com/detail/${id}`);
    const listing = () => activeTab().view.webContents;
    await waitForPage(() => activeTab().committed && listing().executeJavaScript(
      'document.querySelector("#paper-add-extension")?.textContent === "Add to Paper"'), 'Add to Paper on a live store listing');
    await listing().executeJavaScript('document.querySelector("#paper-add-extension").click()');
    assert.equal(await listing().executeJavaScript('document.querySelector("#paper-add-extension").textContent'), 'Add to Paper');
    // The physical click is checked separately. Exercise the main process entry while
    // keeping this fixture independent of which Windows window holds desktop focus.
    installFromStore(activeTab(), listing().getURL());
    const approval = await panels.waitForDialog('Install extension');
    assert.ok(approval.message);
    assert.ok(approval.rows['Requested access']);
    assert.equal(approval.focused, 'Cancel');
    const extensions = activeTab().view.webContents.session.extensions;
    assert.ok(!extensions.getExtension(id));
    await panels.respond('Install extension');
    await until(() => Boolean(extensions.getExtension(id)), 'verified extension installed into the isolated profile');
    await until(() => listing().executeJavaScript('document.querySelector("#paper-add-extension")?.textContent === "Added to Paper"'),
      'the store reflects the installed extension').catch(async (error) => {
      const label = await listing().executeJavaScript('document.querySelector("#paper-add-extension")?.textContent');
      throw new Error(error.message + ' with the listing button reading ' + JSON.stringify(label));
    });
    const installed = extensions.getExtension(id);
    const settingsFile = path.join(app.getPath('userData'), 'settings.json');
    const savedPaths = async () => JSON.parse(await fs.readFile(settingsFile, 'utf8')).extensions || [];
    await until(async () => (await savedPaths()).includes(installed.path), 'retained store extension path');
    await window.webContents.executeJavaScript('document.getElementById("extension-menu").click()');
    await panels.waitForDialog('Paper menu');
    const menu = panels.view().webContents;
    const row = `[...document.querySelectorAll('.extension-menu-row')].find(
      entry => entry.querySelector('.extension-menu-main').dataset.label === ${JSON.stringify(installed.name)})`;
    const declaredIcon = installed.manifest?.action?.default_icon || installed.manifest?.icons;
    if (declaredIcon) await until(() => menu.executeJavaScript(row + '?.querySelector("img")?.naturalWidth === 32'),
      'store extension icon in the menu');
    await menu.executeJavaScript(row + '.querySelector(".extension-pin").click()');
    await until(() => window.webContents.executeJavaScript(
      `Boolean(document.querySelector('[data-extension-id="${id}"] .extension-icon'))`), 'store extension pinned with icon');
    const popup = extensionPage(installed);
    if (popup) {
      await menu.executeJavaScript(row + '.querySelector(".extension-menu-main").click()');
      await until(() => window.contentView.children.find((view) => view.webContents?.getURL() === popup)
        ?.webContents.executeJavaScript(`document.readyState === "complete" && chrome.runtime.id === ${JSON.stringify(id)}`),
      'signed store extension popup opened from the toolbar');
    } else await panels.respond('Manage extensions');
    perform('extensions');
    await until(() => settings.inspect('document.querySelector("#extension-list li") !== null'), 'store extension listed');
    await settings.inspect('[...document.querySelectorAll("#extension-list button")].find(button => button.textContent === "Remove").click()');
    await until(async () => !(await savedPaths()).includes(installed.path) && !extensions.getExtension(id), 'removed store extension');
    await until(async () => (await fs.stat(installed.path).catch(() => null)) === null, 'removed store package files');
    console.log('Chrome Web Store verified: live listing, signed package, confirmation, install, pinned icon, and removal.');
  } finally {
    window.close();
  }
}

module.exports = { runWebStoreChecks };
