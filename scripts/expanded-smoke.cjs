const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { app } = require('electron');
const { settingsChecks } = require('./settings-smoke.cjs');

async function expandedChecks({ services, window, activeTab, inspect, site, until, click, tabCount }) {
  const normal = services.allWindows()[0];
  const settings = settingsChecks(window, until);
  const perform = (action, value) => normal.perform(action, value);
  const page = () => activeTab().view.webContents;
  perform('navigate', site + '/next');
  await until(() => activeTab().url === site + '/next' && activeTab().committed && !activeTab().loading, 'local feature test page');

  perform('find');
  await until(() => inspect('!document.querySelector("#find-bar").hidden'), 'find field');
  perform('find-text', { text: 'Download' });
  await until(() => inspect('document.querySelector("#find-count").textContent === "1 / 1"'), 'find result count');
  perform('find-close');
  perform('zoom', 1);
  assert.ok(Math.abs(page().getZoomFactor() - 1.1) < 0.005);
  perform('zoom', 0);
  assert.equal(page().getZoomFactor(), 1);

  perform('downloads');
  await until(() => settings.inspect('document.querySelector("#download-list")?.textContent.includes("Show in folder")'), 'completed download manager entry');
  perform('close-panel', 'downloads');
  perform('history');
  await until(() => settings.inspect('document.querySelector("#visited-pages")?.textContent.includes("/next")'), 'full browsing history');
  perform('close-history');

  perform('print-preview');
  await until(() => activeTab().committed && activeTab().url.startsWith('paper-document:'), 'PDF print preview');
  await until(() => inspect('document.querySelector("#address").value === "Print preview"'), 'local PDF title');
  assert.equal(await page().executeJavaScript('document.contentType'), 'application/pdf');
  await click('.tab.active .tab-close');
  await until(() => tabCount(2), 'closed PDF print preview');

  const original = page();
  await page().executeJavaScript('window.paperMoveFixture = 31415');
  const secondary = await services.open({ hidden: true });
  await normal.moveTab(activeTab().id, secondary);
  await until(() => secondary.activeTab()?.view.webContents === original, 'live tab moved to second window');
  assert.equal(await original.executeJavaScript('window.paperMoveFixture'), 31415);
  await secondary.moveTab(secondary.activeTab().id, normal);
  await until(() => activeTab()?.view.webContents === original && tabCount(2), 'live tab moved back');
  secondary.window.close();

  const privateWindow = await services.open({ hidden: true, privateMode: true, tabs: [site + '/private-fixture'] });
  await until(() => privateWindow.activeTab()?.committed && !privateWindow.activeTab()?.loading, 'private page loaded');
  assert.notEqual(privateWindow.activeTab().view.webContents.session, page().session);
  assert.equal(privateWindow.activeTab().view.webContents.session.storagePath, null);
  assert.ok(!services.library.pages.some((entry) => entry.url.endsWith('/private-fixture')));
  privateWindow.window.close();

  services.protection.domains.add('phish.paper.test');
  const blockedURL = site.replace('www.', 'phish.') + '/test-phishing-warning';
  perform('navigate', blockedURL);
  await until(() => activeTab().url === blockedURL && /harmful-site/.test(activeTab().error), 'blocked local phishing test site');
  services.protection.domains.delete('phish.paper.test');
  perform('navigate', site + '/next');
  await until(() => activeTab().url === site + '/next' && activeTab().committed && !activeTab().loading, 'returned to the local test site');

  const reopened = activeTab().url;
  await click('.tab.active .tab-close');
  await until(() => tabCount(1), 'closed a tab for reopening');
  perform('reopen');
  await until(() => activeTab().url === reopened && activeTab().committed && tabCount(2), 'reopened closed tab');

  const extensionDirectory = await fs.mkdtemp(path.join(app.getPath('userData'), 'fixture-extension-'));
  await fs.writeFile(path.join(extensionDirectory, 'manifest.json'), JSON.stringify({ manifest_version: 3,
    name: 'Paper fixture extension', version: '1.0', content_scripts: [{ matches: ['http://*.paper.test/*'], js: ['fixture.js'] }] }));
  await fs.writeFile(path.join(extensionDirectory, 'fixture.js'), 'document.documentElement.dataset.paperExtension = "loaded";');
  const extensionAPI = page().session.extensions;
  const extension = await extensionAPI.loadExtension(extensionDirectory);
  try {
    perform('navigate', site + '/extension-fixture');
    await until(() => activeTab().committed && !activeTab().loading && activeTab().url.endsWith('/extension-fixture'), 'extension test navigation');
    await until(() => page().executeJavaScript('document.documentElement.dataset.paperExtension === "loaded"'), 'unpacked extension content script');
    perform('extensions');
    await until(() => settings.inspect('document.querySelector("#extension-list")?.textContent.includes("Paper fixture extension")'), 'extension manager listing');
    perform('close-panel', 'extensions');
  } finally {
    extensionAPI.removeExtension(extension.id);
  }
  console.log('Expanded checks verified find, zoom, downloads, browsing history, PDF preview, live moves, and private isolation.');
}

module.exports = { expandedChecks };
