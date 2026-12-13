const assert = require('node:assert/strict');
const { app, dialog, nativeImage, powerMonitor, webContents } = require('electron');
const { dialogChecks } = require('./dialog-smoke.cjs');
const path = require('node:path');
const fs = require('node:fs');
const { shouldBlock } = require('../src/privacy.cjs');
const { settingsChecks } = require('./settings-smoke.cjs');

function checkCompactIcon() {
  const ico = fs.readFileSync(path.join(__dirname, '../assets/icon.ico'));
  assert.equal(ico.readUInt32LE(0), 0x10000);
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
    const entry = 6 + index * 16;
    const size = ico[entry] || 256;
    assert.equal(ico[entry + 1] || 256, size);
    const offset = ico.readUInt32LE(entry + 12);
    const image = nativeImage.createFromBuffer(ico.subarray(offset, offset + ico.readUInt32LE(entry + 8)));
    assert.deepEqual(image.getSize(), { width: size, height: size });
    const pixels = image.toBitmap();
    assert.ok(pixels.includes(Buffer.from([0xf1, 0x78, 0x28, 0xff])), 'blue body at ' + size);
    assert.ok(pixels.includes(Buffer.from([0xff, 0xcc, 0x80, 0xff])), 'cyan wing at ' + size);
    assert.equal(pixels[3], 0, 'transparent corner at ' + size);
    return size;
  });
  assert.deepEqual(sizes, [16, 24, 32, 48, 64, 128, 256]);
}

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

async function checkReopenTab(services, site, until) {
  const tabs = ['first', 'middle', 'last'].map(name => site + '/' + name);
  const browser = await services.open({ hidden: true, tabs, activeIndex: 1 });
  const { window, activeTab, perform, snapshot } = browser;
  const ui = window.webContents;
  const reopen = async (target, expected, index) => {
    const modifiers = [process.platform === 'darwin' ? 'meta' : 'control', 'shift'];
    for (const type of ['keyDown', 'keyUp']) target.sendInputEvent({ type, keyCode: 'T', modifiers });
    await until(() => snapshot().tabs.length === expected.length, 'reopening a closed tab');
    assert.deepEqual(snapshot(), { tabs: expected, activeIndex: index });
    await until(() => ui.executeJavaScript('document.querySelector(".tab:nth-child(' + (index + 1) +
      ')")?.classList.contains("active")'), 'the restored tab is selected in the strip');
    await until(() => activeTab().committed && activeTab().view.webContents.isFocused(),
      'the restored webpage has keyboard focus');
  };
  try {
    window.show();
    window.focus();
    await until(() => window.isFocused() && activeTab().committed, 'three web tabs ready');
    perform('close');
    await reopen(activeTab().view.webContents, tabs, 1);

    // Close the first tab in the background, then close the selected middle tab.
    await ui.executeJavaScript('document.querySelector(".tab:first-child .tab-close").click()');
    await until(() => snapshot().tabs.length === 2, 'closed a background tab');
    assert.equal(activeTab().url, tabs[1]);
    perform('close');
    perform('focus');
    await reopen(ui, tabs.slice(1), 0);
    await reopen(activeTab().view.webContents, tabs, 0);

    perform('shift-tab-right');
    perform('close');
    const moved = [tabs[1], tabs[0], tabs[2]];
    await reopen(activeTab().view.webContents, moved, 1);

    perform('new');
    perform('shift-tab-left');
    perform('close');
    perform('reopen');
    assert.deepEqual(snapshot(), { tabs: [tabs[1], tabs[0], '', tabs[2]], activeIndex: 2 });
    await until(() => ui.isFocused() && ui.executeJavaScript('document.activeElement.id === "address"'),
      'restored new tab focuses the address bar');
    perform('settings');
    perform('close');
    perform('reopen');
    const settings = settingsChecks(window, until);
    await until(() => settings.visible('settings'), 'restored the Settings tab');
    assert.equal(snapshot().activeIndex, 2);
    assert.ok(settings.page().isFocused());
    perform('close');
    perform('view-source');
    await until(() => activeTab().view?.webContents.getURL().startsWith('view-source:'), 'source tab loaded');
    perform('close');
    perform('reopen');
    await until(() => activeTab().source && activeTab().view.webContents.getURL() === 'view-source:' + tabs[2],
      'reopening page source keeps it in source view');

    perform('close');
    perform('close');
    perform('new');
    await reopen(ui, [...moved, ''], 2);
  } finally {
    window.close();
  }
}

async function checkDestinationSuggestions(services, site, until) {
  const maps = site.replace('www.', 'maps.');
  const browser = await services.open({ hidden: true, tabs: [site + '/search?q=maps'] });
  const { activeTab, window } = browser;
  const ui = window.webContents;
  const { library } = services;
  try {
    const privateBrowser = await services.open({ hidden: true, privateMode: true,
      tabs: [maps + '/lookup?location=hidden'] });
    try {
      await until(() => privateBrowser.activeTab().url === site + '/map-view' &&
        privateBrowser.activeTab().committed, 'private redirect');
      assert.equal(library.resolveSite(maps), null, 'private destinations stay private');
    } finally {
      privateBrowser.window.close();
    }
    const unrelated = site.replace('www.paper.test', '127.0.0.1');
    await activeTab().view.webContents.loadURL(unrelated + '/lookup?location=hidden');
    assert.equal(library.resolveSite(unrelated), null, 'skip cross-site redirect origins');
    library.search('maps');
    await activeTab().view.webContents.loadURL(site + '/search?q=maps');
    await activeTab().view.webContents.executeJavaScript('document.getElementById("result").click()', true);
    await until(() => activeTab().url === site + '/map-view' && activeTab().committed && !activeTab().loading,
      'redirected search result');
    assert.equal(library.resolveSite(maps), maps + '/');
    library.flush();
    assert.ok(JSON.parse(fs.readFileSync(library.file, 'utf8')).visited.some(entry => entry.origin === maps));
    assert.equal(library.resolveSite(site.replace('www.', 'redirect.')), null, 'skip intermediate hosts');
    assert.ok(!library.pages.some(entry => entry.url.includes('location=hidden')));
    browser.perform('new');
    await ui.executeJavaScript(`(() => {
      const input = document.getElementById('address');
      input.focus();
      input.value = 'maps';
      input.setSelectionRange(4, 4);
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    })()`);
    const host = new URL(maps).host;
    await until(async () => await ui.executeJavaScript('document.getElementById("address").value') === host,
      'inline completion for a redirected site');
    assert.deepEqual(await ui.executeJavaScript(`(() => {
      const input = document.getElementById('address');
      return [input.selectionStart, input.selectionEnd];
    })()`), [4, host.length]);
    await ui.executeJavaScript(`document.getElementById('address').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
    await until(() => activeTab().url === maps + '/' && activeTab().committed, 'Enter opens the completed origin');
  } finally {
    window.close();
  }
}

async function checkMemorySaver(services, site, until) {
  const browser = await services.open({ hidden: true, tabs: [site] });
  const first = browser.activeTab();
  const original = first.view.webContents;
  try {
    await until(() => first.committed && !first.loading, 'idle fixture');
    await original.loadURL(site + '/next');
    browser.open(site + '/draft');
    const draft = browser.activeTab();
    await until(() => draft.committed && !draft.loading, 'draft fixture');
    await draft.view.webContents.executeJavaScript(`const field = document.createElement('textarea');
      document.body.append(field); field.value = 'keep me'; field.dispatchEvent(new Event('input', { bubbles: true }))`);
    await until(() => draft.edited, 'editing protects a background tab');
    browser.perform('new');
    const later = Date.now() + 31 * 60_000;
    browser.releaseInactiveTabs(later);
    assert.equal(first.suspending, undefined, 'opt-in only');
    services.settings.memorySaver = true;
    browser.releaseInactiveTabs();
    assert.equal(first.suspending, undefined, 'freshly backgrounded tab stays live');
    browser.releaseInactiveTabs(later);
    await until(() => original.isDestroyed() && first.deferred, 'idle renderer is released');
    assert.ok(!draft.view.webContents.isDestroyed());
    await browser.window.webContents.executeJavaScript('document.querySelector(".tab-select").click()');
    await until(() => first.committed && !first.loading && first.view?.webContents.getURL() === site + '/next',
      'selecting a sleeping tab restores it');
    assert.equal(first.view.webContents.navigationHistory.canGoBack(), true);
    browser.releaseInactiveTabs(later);
    assert.equal(first.suspending, false, 'active tab stays live');
  } finally {
    delete services.settings.memorySaver;
    browser.window.close();
  }
}

async function checkImageMenu(services, site, until) {
  const browser = await services.open({ hidden: true, tabs: [site] });
  const panels = dialogChecks(browser.window, until);
  const saveDialog = dialog.showSaveDialog;
  const pathFor = name => path.join(app.getPath('userData'), name);
  dialog.showSaveDialog = async (_window, options) => ({ canceled: false, filePath: pathFor(options.defaultPath) });
  try {
    await until(() => browser.activeTab().committed && !browser.activeTab().loading, 'image page loaded');
    const page = browser.activeTab().view.webContents;
    const show = async (srcURL, extra = {}) => {
      page.emit('context-menu', {}, { mediaType: 'image', hasImageContents: true, srcURL, x: 600, y: 380, ...extra });
      await panels.waitForDialog('Paper menu');
      return panels.view().webContents;
    };
    const openImage = async (srcURL, extra) => {
      const menu = await show(srcURL, extra);
      assert.equal(await menu.executeJavaScript('document.querySelector("#sheet-actions button").dataset.label'),
        'Open image in new tab');
      await panels.respond('Open image in new tab');
      const ui = browser.window.webContents;
      await until(() => ui.executeJavaScript('document.querySelectorAll(".tab").length === 2'), 'image tab added');
      assert.equal(browser.activeTab().view.webContents, page, 'source page stays selected');
      browser.perform('select', await ui.executeJavaScript('Number(document.querySelectorAll(".tab")[1].dataset.tabId)'));
      await until(() => browser.activeTab().committed && !browser.activeTab().loading, 'image loaded');
      const target = browser.activeTab().view.webContents;
      if (srcURL.startsWith(site)) assert.equal(target.getURL(), srcURL);
      else {
        assert.match(target.getURL(), /^paper-document:\/\/viewer\/.+\.png$/);
        assert.deepEqual(await target.executeJavaScript('[document.contentType, document.images[0].naturalWidth, document.images[0].naturalHeight]'),
          ['image/png', 27, 12]);
      }
      browser.perform('close');
      await until(() => browser.activeTab().view.webContents === page, 'return to image source');
    };
    await openImage(site + '/site-icon.svg', { linkURL: site + '/different-target' });
    for (const format of ['jpg', 'png']) {
      const menu = await show(site + '/site-icon.svg');
      assert.deepEqual(await menu.executeJavaScript(`(() => {
        const row = document.querySelector('.image-formats');
        const label = row.querySelector('span');
        return [row.previousElementSibling.previousElementSibling.dataset.label,
          row.previousElementSibling.dataset.label, label.textContent, ...Array.from(row.querySelectorAll('button'), b => b.textContent),
          getComputedStyle(label).color === getComputedStyle(row.previousElementSibling).color];
      })()`), ['Save webpage', 'Save image as', 'Convert image as', 'PNG', 'JPG', true]);
      await panels.respond(format.toUpperCase());
      const file = pathFor('site-icon.' + format);
      await until(() => fs.existsSync(file) && fs.statSync(file).size > 0, 'converted ' + format);
      const data = fs.readFileSync(file);
      assert.equal(data.subarray(0, 2).toString('hex'), format === 'png' ? '8950' : 'ffd8');
      assert.deepEqual(nativeImage.createFromBuffer(data).getSize(), { width: 32, height: 32 });
      fs.unlinkSync(file);
    }
    const embedded = await page.executeJavaScript(`(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 27; canvas.height = 12;
      canvas.style.cssText = 'position:fixed;inset:0;z-index:9999';
      document.body.append(canvas);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp'));
      return [canvas.toDataURL('image/webp'), URL.createObjectURL(blob)];
    })()`);
    for (const url of embedded) {
      await openImage(url);
      await show(url);
      await panels.respond('PNG');
      const file = pathFor('image.png');
      await until(() => fs.existsSync(file) && fs.statSync(file).size > 0, 'converted embedded image');
      assert.deepEqual(nativeImage.createFromBuffer(fs.readFileSync(file)).getSize(), { width: 27, height: 12 });
      fs.unlinkSync(file);
    }
    await openImage('', { mediaType: 'canvas', x: 5, y: 5 });
    let original;
    page.downloadURL = url => { original = url; };
    for (const path of ['/photo.JPEG?size=2', '/photo.jpg', '/photo.png']) {
      const menu = await show(site + path);
      assert.equal(await menu.executeJavaScript('document.querySelector(".image-formats") === null'), true);
      await panels.respond('Save image as…');
      assert.equal(original, site + path);
    }
  } finally {
    dialog.showSaveDialog = saveDialog;
    browser.window.close();
  }
}

async function desktopChecks({ services, site, until, inspect }) {
  const font = "document.fonts.load('16px PaperSymbols').then(faces => faces.length)";
  assert.equal(await inspect(font), 1);
  assert.equal(await inspect('document.documentElement.dataset.platform'), process.platform);
  const windows = process.platform === 'win32' && process.arch === 'x64';
  if (windows) checkCompactIcon();
  assert.equal(services.updates.supported, windows);
  const initialPages = services.guests.size;
  const initialViews = webContents.getAllWebContents().length;
  await checkTabClose(services, until);
  await checkReopenTab(services, site, until);
  await checkDestinationSuggestions(services, site, until);
  await checkMemorySaver(services, site, until);
  await checkImageMenu(services, site, until);
  const tabs = Array.from({ length: 100 }, (_, index) => site + '/restored-' + index);
  const browser = await services.open({ hidden: true, restoring: true, tabs, activeIndex: 9 });
  try {
    await until(() => browser.activeTab().committed, 'first restored webpage');
    assert.equal(services.guests.size, initialPages + 1);
    assert.deepEqual(browser.snapshot(), { tabs, activeIndex: 9 });
    assert.equal(await browser.activeTab().view.webContents.executeJavaScript(
      'typeof require === "undefined" && typeof window.paper === "undefined"'), true);
    assert.equal(await browser.activeTab().view.webContents.executeJavaScript(`(() => {
      const header = document.createElement('button');
      header.style.cssText = 'position:fixed;top:0;left:0;height:40px;-webkit-app-region:drag!important';
      document.body.append(header);
      const region = getComputedStyle(header).getPropertyValue('-webkit-app-region');
      header.remove();
      return region;
    })()`), 'no-drag', 'webpage headers cannot capture clicks to move the browser');
    await until(() => browser.window.webContents.executeJavaScript(`(() => {
      const address = document.getElementById('address');
      return address.value.startsWith('http://') && address.hasAttribute('data-prefix') &&
        parseFloat(address.style.getPropertyValue('--prefix-width')) > 0;
    })()`), 'the address field marks its scheme without changing the URL');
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
    assert.ok(await settings.inspect(`Array.from(document.querySelectorAll('.settings-rail a, .settings-rail img'))
      .every(item => !item.draggable && getComputedStyle(item).userSelect === 'none')`),
      'sidebar links and logo cannot be selected or dragged');
    assert.equal(await settings.inspect(font), 1);
    assert.equal(await settings.inspect('Boolean(document.querySelector("[data-windows]"))'), windows);
    assert.equal(await settings.inspect('Boolean(document.querySelector("[data-updates]"))'), services.updates.supported);
    const setLanguage = async code => {
      await settings.inspect(`(() => {
        const picker = document.getElementById('language');
        picker.value = ${JSON.stringify(code)};
        picker.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await until(async () => await inspect('document.documentElement.lang') === code &&
        await settings.inspect('document.documentElement.lang') === code, 'apply language across windows');
      assert.equal(require('../src/settings.cjs').readSettings(services.settingsPath).language, code);
    };
    assert.deepEqual(await settings.inspect('Array.from(document.querySelectorAll("#language option"), o => o.value)'), ['en', 'de']);
    assert.equal(await settings.inspect('document.getElementById("language").value'), 'en');
    await setLanguage('de');
    assert.equal(await settings.inspect('document.getElementById("general-title").textContent'), 'Allgemein');
    assert.equal(await inspect('document.getElementById("reload").getAttribute("aria-label")'), 'Neu laden');
    await settings.inspect(`(() => {
      const query = document.getElementById('settings-query');
      query.value = 'Sprache';
      query.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    assert.equal(await settings.inspect('document.querySelector("#settings-result-list strong").textContent'), 'Sprache');
    await settings.click('#settings-result-list button');
    await until(() => settings.visible('settings'), 'language setting revealed');
    const loaded = new Promise(resolve => settings.page().once('did-finish-load', resolve));
    settings.page().reload();
    await loaded;
    await until(() => settings.inspect('document.documentElement.lang === "de" && document.getElementById("language").value === "de"'),
      'reload in German');
    await setLanguage('en');
    assert.equal(await settings.inspect('document.getElementById("general-title").textContent'), 'General');
    await settings.select('performance');
    const gpu = '[data-setting="hardwareAcceleration"]';
    const restartVisible = () => settings.inspect('!document.getElementById("graphics-restart").hidden');
    assert.equal(await settings.inspect(`document.querySelector('${gpu}').checked`), true);
    await until(() => settings.inspect('!document.getElementById("graphics-status").textContent.startsWith("Checking")'),
      'live graphics status');
    assert.equal(await restartVisible(), false);
    await settings.click(gpu);
    await until(restartVisible, 'restart available after graphics preference change');
    assert.equal(JSON.parse(fs.readFileSync(services.settingsPath)).hardwareAcceleration, false);
    await settings.click(gpu);
    await until(async () => !await restartVisible(), 'undoing the change removes the restart button');
    const battery = () => inspect('document.documentElement.hasAttribute("data-energy-saver")');
    powerMonitor.emit('on-battery');
    assert.equal(services.savingEnergy(), false);
    await settings.click('[data-setting="energySaver"]');
    await until(battery, 'Energy Saver on battery');
    assert.equal(await inspect('getComputedStyle(document.querySelector("#reload")).transitionDuration'), '0s');
    powerMonitor.emit('on-ac');
    await until(async () => !await battery(), 'plugging in restores normal movement');
    await settings.click('[data-setting="energySaver"]');
    await until(() => services.settings.energySaver === false, 'energy preference off');
    powerMonitor.emit('resume');
    const preloading = () => settings.inspect('document.querySelector(\'[data-setting="preloadPages"]\').checked');
    assert.equal(await preloading(), false);
    await settings.click('[data-setting="preloadPages"]');
    await until(() => services.preloader.allowed(), 'opt-in enables preloading');
    await settings.click('[data-setting="preloadPages"]');
    await until(() => !services.preloader.allowed(), 'preloading disabled again');
    services.library.importBookmarks(Array.from({ length: 145 }, (_, i) => ({
      title: 'Bookmark ' + i, url: 'https://site' + i + '.example/',
    })));
    await settings.select('privacy');
    await settings.click('[data-setting="originalVideoTitles"]');
    await until(() => services.settings.originalVideoTitles === false, 'opt out of title lookups');
    await settings.click('[data-setting="originalVideoTitles"]');
    await until(() => services.settings.originalVideoTitles === true, 'opt back into title lookups');
    await settings.select('bookmarks');
    assert.equal(await settings.inspect('document.querySelectorAll("#bookmark-manager li").length'), 145);
    for (let i = 0; i < 145; i++) {
      assert.equal(services.library.saveFavorite({ title: 'Tile ' + i, url: 'https://home' + i + '.example/' }), '');
    }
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
    const repository = 'https://github.com/Paper-Browser-Swiss/paper-browser';
    assert.equal(await settings.inspect('document.querySelector("#paper-website").href'), 'https://paper-browser.com/');
    assert.equal(await settings.inspect('document.querySelector("#paper-repository").href'), repository);
    assert.equal(await settings.inspect('document.querySelector("#paper-license").href'), repository + '/blob/main/LICENSE');
    assert.equal(await settings.inspect('document.querySelector("#paper-privacy").href'), repository + '/blob/main/PRIVACY.md');
    assert.equal(await settings.inspect('document.querySelector("#report-issue").href'), repository + '/issues');
    assert.equal(await settings.inspect(`document.querySelector('[data-action="update-check"]').textContent`),
      windows ? 'Check for update' : 'View releases');
    const settingsPage = browser.window.contentView.children.find(view =>
      view.webContents?.getURL().startsWith('paper://settings')).webContents;
    browser.perform('close');
    await until(() => settingsPage.isDestroyed(), 'last Settings tab releases its renderer');
    browser.perform('new');
    const shell = browser.window.webContents;
    // The earlier close/reopen stress test visits the fixture domain in more than ten tabs.
    const expectedTiles = services.library.favorites.length;
    assert.equal(services.library.favorites.filter(item => !item.automatic).length, 145);
    assert.equal(services.library.favorites.filter(item => item.automatic).length, 1);
    const count = () => shell.executeJavaScript('document.querySelectorAll(".favorite-link").length');
    await until(async () => await count() > 0, 'initial favorite tiles');
    assert.ok(await count() < 145);
    await until(async () => {
      await shell.executeJavaScript('document.getElementById("home").scrollTop = 100000');
      return await count() === expectedTiles;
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
