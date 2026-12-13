const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { app, nativeImage } = require('electron');
const { settingsChecks } = require('./settings-smoke.cjs');
const { dialogChecks } = require('./dialog-smoke.cjs');
const { openToolbarButton } = require('./toolbar-menu-smoke.cjs');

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

  await openToolbarButton(window, until, click, '#download-menu');
  const recent = dialogChecks(window, until);
  await recent.waitForDialog('Recent downloads');
  await recent.clickOutside(14, 145);
  await openToolbarButton(window, until, click, '#download-menu');
  await recent.waitForDialog('Recent downloads');
  await recent.view().webContents.executeJavaScript('document.querySelector("#all-downloads").click()');
  await until(() => settings.inspect('document.querySelector("#download-list")?.textContent.includes("Show in folder")'), 'completed download manager entry');
  const downloadDialog = dialogChecks(window, until);
  const filterDownloads = value => settings.inspect(`(() => {
    const search = document.querySelector('#download-filter');
    search.value = ${JSON.stringify(value)};
    search.dispatchEvent(new Event('input'));
    return document.querySelectorAll('#download-list .transfer').length;
  })()`);
  assert.equal(await filterDownloads('no-such-fixture'), 0);
  assert.equal(await filterDownloads('DOWNLOAD-TEST'), 1);
  await settings.inspect('document.querySelector("#download-list [data-command=trash]").click()');
  await downloadDialog.waitForDialog('Delete file?');
  await downloadDialog.escape();
  assert.equal(await filterDownloads(''), 1);
  await settings.inspect('document.querySelector("#download-list [data-command=remove]").click()');
  await until(() => settings.inspect('!document.querySelector("#downloads-empty").hidden'), 'history removed');
  await until(() => inspect('document.querySelector("#download-menu").hidden'), 'no toolbar downloads left');
  perform('close-panel', 'downloads');
  perform('history');
  await until(() => settings.inspect('document.querySelector("#visited-pages")?.textContent.includes("/next")'), 'full browsing history');
  await until(() => settings.inspect('document.querySelector("#visited-pages img.bookmark-site-icon")?.naturalWidth === 32'),
    'history shows the favicon previously loaded on the website');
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
  const privatePage = privateWindow.activeTab().view.webContents;
  privateWindow.settings.permissions[site] = { popups: true };
  let privatePopup;
  privatePage.once('did-create-window', child => { privatePopup = child; });
  await privatePage.executeJavaScript('window.open("/next", "_blank", "popup"); undefined');
  await until(() => privatePopup?.isVisible(), 'private popup opened');
  assert.equal(privatePopup.webContents.session, privatePage.session);
  privateWindow.window.close();
  await until(() => privatePopup.isDestroyed(), 'popup closes with its private opener');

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
    name: 'Paper fixture extension', version: '1.0', action: { default_popup: 'popup.html', default_icon: { 32: '/action.png' } },
    options_ui: { page: 'options.html' }, background: { service_worker: 'worker.js', type: 'module' }, icons: { 32: 'icon.png' },
    content_scripts: [{ matches: ['http://*.paper.test/*'], js: ['fixture.js'] }] }));
  await fs.writeFile(path.join(extensionDirectory, 'fixture.js'), 'document.documentElement.dataset.paperExtension = "loaded";');
  await fs.writeFile(path.join(extensionDirectory, 'popup.html'), '<!doctype html><button id="run">Run</button><output></output><script src="popup.js"></script>');
  await fs.writeFile(path.join(extensionDirectory, 'popup.js'), 'document.querySelector("button").onclick = async () => {' +
    'document.querySelector("output").textContent = await chrome.runtime.sendMessage("paper fixture");};');
  await fs.writeFile(path.join(extensionDirectory, 'message.js'), 'export const response = "Extension responded";');
  await fs.writeFile(path.join(extensionDirectory, 'worker.js'), 'import { response } from "./message.js";' +
    'chrome.runtime.onMessage.addListener((message, _sender, reply) => { if (message === "paper fixture") reply(response); });');
  await fs.writeFile(path.join(extensionDirectory, 'options.html'), '<!doctype html><h1>Fixture options</h1>');
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'src', 'ui', 'logo.png')).resize({ width: 32, height: 32 });
  await fs.writeFile(path.join(extensionDirectory, 'icon.png'), icon.toPNG());
  const actionIcon = nativeImage.createFromPath(path.join(__dirname, '..', 'src', 'ui', 'logo-green.png')).resize({ width: 32, height: 32 });
  await fs.writeFile(path.join(extensionDirectory, 'action.png'), actionIcon.toPNG());
  const extensionAPI = page().session.extensions;
  const extension = await extensionAPI.loadExtension(extensionDirectory);
  const fallbackDirectory = await fs.mkdtemp(path.join(app.getPath('userData'), 'fallback-extension-'));
  await fs.writeFile(path.join(fallbackDirectory, 'manifest.json'),
    JSON.stringify({ manifest_version: 3, name: 'Blank fixture extension', version: '1.0' }));
  const fallback = await extensionAPI.loadExtension(fallbackDirectory);
  const origin = `chrome-extension://${extension.id}/`;
  const child = (url) => window.contentView.children.find((view) => view.webContents?.getURL() === url);
  const popup = () => child(origin + 'popup.html');
  const panels = dialogChecks(window, until);
  try {
    perform('navigate', site + '/extension-fixture');
    await until(() => activeTab().committed && !activeTab().loading && activeTab().url.endsWith('/extension-fixture'), 'extension test navigation');
    await until(() => page().executeJavaScript('document.documentElement.dataset.paperExtension === "loaded"'), 'unpacked extension content script');
    await until(() => inspect('!document.querySelector("#extension-menu").hidden'), 'extension toolbar button');
    await openToolbarButton(window, until, click, '#extension-menu');
    await panels.waitForDialog('Paper menu');
    await until(() => inspect('document.querySelector("#extension-menu").ariaExpanded === "true"'), 'the extension menu shows its open state');
    const menu = panels.view().webContents;
    assert.equal(await menu.executeJavaScript('document.activeElement.id'), 'sheet-actions', 'no extension selected on open');
    const menuRow = (name) => `[...document.querySelectorAll('.extension-menu-row')].find(
      row => row.querySelector('.extension-menu-main').dataset.label === ${JSON.stringify(name)})`;
    const realRow = menuRow(extension.name);
    const blankRow = menuRow(fallback.name);
    const greenIcon = (expression) => `(() => {
      const img = ${expression};
      if (img?.naturalWidth !== 32) return false;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, 32, 32).data;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i+3] > 230 && pixels[i+1] > pixels[i+2] && pixels[i+1] > pixels[i]) return true;
      }
      return false;
    })()`;
    await until(() => menu.executeJavaScript(greenIcon(realRow + '?.querySelector("img")')),
      'the extension menu prefers the declared action icon');
    assert.equal(await menu.executeJavaScript(blankRow + '?.querySelector(".extension-icon-fallback").textContent'), 'B');
    const pin = (row) => menu.executeJavaScript(row + '.querySelector(".extension-pin").click()');
    const checked = (row) => menu.executeJavaScript(row + '.querySelector(".extension-pin").getAttribute("aria-checked") === "true"');
    await pin(blankRow);
    await until(() => checked(blankRow), 'extension with no image can be pinned from the menu');
    assert.equal(await inspect('document.querySelector("#pinned-extensions .extension-icon-fallback").textContent'), 'B');
    await pin(blankRow);
    await until(async () => !(await checked(blankRow)), 'a second click unpins without closing the menu');
    await pin(realRow);
    await until(() => checked(realRow), 'pinning the extension updates its control in the open menu');
    await until(() => inspect(greenIcon('document.querySelector("#pinned-extensions img")')), 'pinned action uses its own icon');
    await panels.view().webContents.executeJavaScript(`document.querySelector('button[data-label="Paper fixture extension"]').click()`);
    await until(() => popup()?.webContents.executeJavaScript('document.querySelector("#run") !== null'), 'extension popup inside the existing window');
    await popup().webContents.executeJavaScript('document.querySelector("#run").click()');
    await until(() => popup()?.webContents.executeJavaScript('document.querySelector("output").textContent === "Extension responded"'),
      'extension popup talks to its background worker');
    const escape = { type: 'keyDown', keyCode: 'Escape' };
    window.show();
    window.focus();
    popup().webContents.focus();
    popup().webContents.sendInputEvent(escape);
    await until(() => !popup(), 'Escape closes the extension popup');
    window.hide();
    perform('extensions');
    await until(() => settings.inspect('document.querySelector("#extension-list")?.textContent.includes("Paper fixture extension")'), 'extension manager listing');
    await until(() => settings.inspect(greenIcon('document.querySelector("#extension-list img.extension-icon")')),
      'extension manager shows the resolved extension icon');
    const choose = (action) => settings.click(`[data-extension-action="${extension.id}-${action}"]`);
    const preferences = JSON.parse(await fs.readFile(services.settingsPath, 'utf8'));
    assert.deepEqual(preferences.pinnedExtensions, [extension.id]);
    await openToolbarButton(window, until, click, '#pinned-extensions button');
    await until(() => Boolean(popup()), 'pinned button opens the extension directly');
    await until(() => inspect('document.querySelector("#pinned-extensions button").ariaExpanded === "true"'),
      'the pinned extension shows its own open state');
    window.show();
    window.focus();
    popup().webContents.focus();
    popup().webContents.sendInputEvent(escape);
    await until(() => !popup(), 'Escape closes a pinned extension');
    await until(() => inspect('document.querySelector("#pinned-extensions button").ariaExpanded === "false"'), 'the pin clears its open state');
    window.hide();
    await settings.inspect('[...document.querySelectorAll("#extension-list button")].find(button => button.textContent === "Options").click()');
    const options = () => child(origin + 'options.html');
    await until(() => options()?.webContents.executeJavaScript('document.querySelector("h1")?.textContent === "Fixture options"'),
      'extension options in the existing window');
    const backdrop = () => window.contentView.children.find((view) => view.webContents?.getURL().endsWith('/extension-backdrop.html'));
    await until(() => Boolean(backdrop()), 'extension dismissal backdrop');
    window.show();
    window.focus();
    backdrop().webContents.sendInputEvent({ type: 'mouseDown', x: 10, y: 10, button: 'left', clickCount: 1 });
    await until(() => !options(), 'outside click closes extension options');
    window.hide();
    await choose('pin-extension');
    await until(() => inspect('document.querySelector("#pinned-extensions").hidden'), 'unpinned extension removed from toolbar');
    await choose('pin-extension');
    await until(() => inspect(greenIcon('document.querySelector("#pinned-extensions img")')), 'Settings can still pin the extension');
    await choose('pin-extension');
    await until(() => inspect('document.querySelector("#pinned-extensions").hidden'), 'extension unpinned in Settings');
    perform('close-panel', 'extensions');
  } finally {
    window.hide();
    extensionAPI.removeExtension(extension.id);
    extensionAPI.removeExtension(fallback.id);
  }
  console.log('Expanded checks verified find, zoom, downloads, history, PDF preview, live moves, private isolation, and extension controls.');
}

module.exports = { expandedChecks };
