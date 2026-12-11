const assert = require('node:assert/strict');
const { webContents } = require('electron');
const { shouldBlock } = require('../src/privacy.cjs');
const { settingsChecks } = require('./settings-smoke.cjs');

async function desktopChecks({ services, site, until, inspect }) {
  const font = "document.fonts.load('16px PaperSymbols').then(faces => faces.length)";
  assert.equal(await inspect(font), 1);
  assert.equal(await inspect('document.documentElement.dataset.platform'), process.platform);
  const windows = process.platform === 'win32' && process.arch === 'x64';
  assert.equal(services.updates.supported, windows);
  const initialPages = services.guests.size;
  const initialViews = webContents.getAllWebContents().length;
  const tabs = Array.from({ length: 100 }, (_, index) => site + '/restored-' + index);
  const browser = await services.open({ hidden: true, restoring: true, tabs, activeIndex: 9 });
  try {
    await until(() => browser.activeTab().committed, 'first restored webpage');
    assert.equal(services.guests.size, initialPages + 1);
    assert.deepEqual(browser.snapshot(), { tabs, activeIndex: 9 });
    assert.equal(await browser.activeTab().view.webContents.executeJavaScript(
      'typeof require === "undefined" && typeof window.paper === "undefined"'), true);
    const select = async (position) => {
      await browser.window.webContents.executeJavaScript(
        'document.querySelector(".tab:nth-child(' + position + ') .tab-select").click()');
      await until(() => browser.activeTab().url === tabs[position - 1] && browser.activeTab().committed,
        'loading restored tab ' + position);
    };
    // Closing an appended tab selects its left neighbor, so visit that neighbor first.
    await select(100);
    assert.equal(services.guests.size, initialPages + 2);
    await select(10);
    assert.equal(services.guests.size, initialPages + 2);
    for (let i = 0; i < 12; i++) {
      browser.open(site + '/next');
      await until(() => browser.activeTab().committed, 'temporary tab');
      const contents = browser.activeTab().view.webContents;
      browser.perform('close');
      await until(() => contents.isDestroyed(), 'closed tab releases its renderer');
    }
    assert.equal(services.guests.size, initialPages + 2);
    browser.perform('settings');
    const settings = settingsChecks(browser.window, until);
    await until(() => settings.visible('settings'), 'trusted Settings page');
    assert.equal(await settings.inspect(font), 1);
    assert.equal(await settings.inspect('Boolean(document.querySelector("[data-windows]"))'), windows);
    await settings.select('about');
    assert.equal(await settings.inspect(`document.querySelector('[data-action="update-check"]').textContent`),
      windows ? 'Check for update' : 'View releases');
    const settingsPage = browser.window.contentView.children.find(view =>
      view.webContents?.getURL().startsWith('paper://settings')).webContents;
    browser.perform('close');
    await until(() => settingsPage.isDestroyed(), 'last Settings tab releases its renderer');
  } finally {
    browser.window.close();
  }
  await until(() => services.guests.size === initialPages && webContents.getAllWebContents().length === initialViews,
    'all temporary views released');
  await services.protection.import('||paper-filter-test.example^');
  assert.equal(shouldBlock(services.engine(), { url: 'https://paper-filter-test.example/ad.js',
    resourceType: 'script', sourceUrl: site }), true);
  console.log('Desktop checks passed on ' + process.platform + ' ' + process.arch +
    ': 100 restored tabs, 1 initial guest, 12 close cycles, no extra views, Settings, icons and filter worker.');
}

module.exports = { desktopChecks };
