const assert = require('node:assert/strict');
const { webContents } = require('electron');
const { shouldBlock } = require('../src/privacy.cjs');
const { settingsChecks } = require('./settings-smoke.cjs');

async function checkTabClose(services, until) {
  const { window } = await services.open({ hidden: true, tabs: ['', '', ''], activeIndex: 1 });
  const ui = window.webContents;
  try {
    await until(() => ui.executeJavaScript('document.querySelectorAll(".tab").length === 3'), 'three tabs ready');
    const result = await ui.executeJavaScript(`new Promise(resolve => {
      const strip = document.getElementById('tabs');
      const [first, middle, last] = strip.children;
      const left = row => row.getBoundingClientRect().left;
      const start = [left(first), left(middle), left(last)];
      const observer = new MutationObserver(() => {
        observer.disconnect();
        resolve({ start, first: left(first), last: left(last), scroll: strip.scrollLeft,
          reduced: matchMedia('(prefers-reduced-motion: reduce)').matches });
      });
      observer.observe(strip, { childList: true });
      middle.querySelector('.tab-close').click();
    })`);
    assert.equal(result.scroll, 0, 'closing the middle tab keeps the strip anchored');
    assert.equal(result.first, result.start[0]);
    if (!result.reduced) assert.equal(result.last, result.start[2], 'the successor starts on the right');
    await until(() => ui.executeJavaScript(`Math.abs(document.querySelector('.tab.active').getBoundingClientRect().left -
      ${result.start[1]}) < 0.5`), 'the successor reaches the closed tab’s position');
  } finally {
    window.close();
  }
}

async function desktopChecks({ services, site, until, inspect }) {
  const font = "document.fonts.load('16px PaperSymbols').then(faces => faces.length)";
  assert.equal(await inspect(font), 1);
  assert.equal(await inspect('document.documentElement.dataset.platform'), process.platform);
  const windows = process.platform === 'win32' && process.arch === 'x64';
  assert.equal(services.updates.supported, windows);
  const initialPages = services.guests.size;
  const initialViews = webContents.getAllWebContents().length;
  await checkTabClose(services, until);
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
    services.library.importFavorites(Array.from({ length: 145 }, (_, i) => ({
      title: 'Bookmark ' + i, url: 'https://site' + i + '.example/',
    })));
    await settings.select('bookmarks');
    assert.equal(await settings.inspect('document.querySelectorAll("#bookmark-manager li").length'), 145);
    await settings.select('history');
    browser.publish();
    assert.equal(await settings.inspect('document.querySelectorAll("#visited-pages li").length > 0'), true);
    const historyPage = settings.page();
    const reloaded = new Promise(resolve => historyPage.once('did-finish-load', resolve));
    historyPage.reload();
    await reloaded;
    await until(() => settings.inspect('document.querySelectorAll("#visited-pages li").length > 0'), 'history after reload');
    await settings.select('about');
    assert.match(await settings.inspect('document.querySelector("#about header").textContent'), /open-source project/);
    assert.equal(await settings.inspect('document.querySelector("#paper-repository").href'), require('../package.json').homepage);
    assert.equal(await settings.inspect(`document.querySelector('[data-action="update-check"]').textContent`),
      windows ? 'Check for update' : 'View releases');
    const settingsPage = browser.window.contentView.children.find(view =>
      view.webContents?.getURL().startsWith('paper://settings')).webContents;
    browser.perform('close');
    await until(() => settingsPage.isDestroyed(), 'last Settings tab releases its renderer');
    browser.perform('new');
    const shell = browser.window.webContents;
    const count = () => shell.executeJavaScript('document.querySelectorAll(".favorite-link").length');
    await until(async () => await count() > 0, 'initial favorite tiles');
    assert.ok(await count() < 145);
    await until(async () => {
      await shell.executeJavaScript('document.getElementById("home").scrollTop = 100000');
      return await count() === 145;
    }, 'all favorites accessible by scrolling');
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
