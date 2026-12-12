const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { app, dialog, nativeTheme } = require('electron');
const { settingsChecks } = require('./settings-smoke.cjs');
const { checkNotice } = require('./notice-smoke.cjs');
const { Wallpaper } = require('../src/wallpaper.cjs');

const loadedFont = `document.fonts.ready.then(() =>
  [...document.fonts].some((face) => face.family === 'Inter' && face.status === 'loaded'))`;

async function runThemeChecks({ window, services, inspect, click, openSettings, menuItem, until, tabCount, preference, artifacts, settings, site }) {
  const capture = async (name) => {
    window.showInactive();
    try {
      await wait(150);
      const image = await Promise.race([window.webContents.capturePage(), wait(5000, null, { ref: false })]);
      assert.ok(image && !image.isEmpty(), 'captured ' + name);
      await fs.writeFile(path.join(artifacts, name), image.toPNG());
    } finally { window.hide(); }
  };
  const chooseMode = async (mode) => {
    await settings.inspect(`(() => {
      const select = document.querySelector('[data-setting="themeMode"]');
      select.value = ${JSON.stringify(mode)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await until(() => settings.inspect('getComputedStyle(document.documentElement).colorScheme === ' + JSON.stringify(mode)),
      mode + ' browser color scheme');
  };
  const chooseTheme = async (color, mode = 'light') => {
    await chooseMode(mode);
    const palette = color === 'default' ? mode : color + (mode === 'dark' ? '-dark' : '');
    await settings.click(`#appearance-options input[value="${color}"]`);
    await until(() => settings.inspect('document.documentElement.dataset.theme === ' + JSON.stringify(palette)), palette + ' palette');
    assert.equal(nativeTheme.themeSource, 'system');
    return palette;
  };
  const canvas = () => settings.inspect('getComputedStyle(document.body).backgroundColor');

  await openSettings('appearance');
  assert.equal(await settings.inspect(loadedFont), true, 'local Inter in the settings document');
  assert.deepEqual(await settings.inspect('[...document.querySelectorAll(".theme-picker input")].map((input) => input.value)'),
    ['default', 'pink', 'blue', 'red', 'green']);
  const colors = new Set();
  for (const mode of ['light', 'dark']) {
    for (const color of ['default', 'pink', 'blue', 'red', 'green']) {
      const theme = await chooseTheme(color, mode);
      colors.add(await canvas());
      const asset = theme === 'blue' ? 'logo.png' : 'logo-' + theme + '.png';
      const favicon = theme === 'blue' ? 'favicon.png' : 'favicon-' + theme + '.png';
      const selectedMark = 'getComputedStyle(document.querySelector(".paper-mark")).content';
      assert.ok((await settings.inspect(selectedMark)).includes(asset), 'Settings logo follows the ' + theme + ' theme');
      assert.ok((await inspect(selectedMark)).includes(asset), 'start logo follows the ' + theme + ' theme');
      assert.ok((await inspect('getComputedStyle(document.querySelector(".tab.active .paper-tab-icon")).backgroundImage'))
        .includes(favicon), 'Paper’s tabs use the plane-only favicon in ' + theme);
      assert.equal(await settings.inspect('document.querySelector(":checked + .theme-swatch")?.dataset.swatch'), theme);
    }
  }
  assert.equal(colors.size, 10);
  await chooseTheme('default', 'dark');
  const saved = JSON.parse(await fs.readFile(preference, 'utf8'));
  assert.equal(saved.theme, 'default');
  assert.equal(saved.themeMode, 'dark');
  const probe = await services.open({ hidden: true, tabs: [site] });
  try {
    await until(() => probe.activeTab()?.committed, 'website appearance fixture');
    const chooseWebsiteTheme = (value) => settings.inspect(`(() => {
      const select = document.querySelector('[data-setting="websiteTheme"]');
      select.value = ${JSON.stringify(value)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    for (const mode of ['dark', 'light', 'system']) {
      await chooseWebsiteTheme(mode);
      await until(() => nativeTheme.themeSource === mode, 'website color preference ' + mode);
      await until(() => probe.activeTab().view.webContents.executeJavaScript('matchMedia("(prefers-color-scheme: dark)").matches' +
        (nativeTheme.shouldUseDarkColors ? '' : ' === false')), 'website received the ' + mode + ' preference');
      assert.equal(await settings.inspect('document.documentElement.dataset.theme'), 'dark');
    }
  } finally { probe.window.close(); }

  const privateWindow = await services.open({ privateMode: true, hidden: true });
  try {
    const privatePage = privateWindow.window.webContents;
    await until(() => privatePage.executeJavaScript('document.documentElement.dataset.theme === "dark"'),
      'theme applied in a new private window');
    assert.equal(await privatePage.executeJavaScript('!document.querySelector("#private-badge").hidden'), true);
    assert.equal(await inspect('document.querySelector("#private-badge").hidden'), true);
    const surface = 'getComputedStyle(document.querySelector(".chrome")).backgroundColor';
    assert.notEqual(await privatePage.executeJavaScript(surface), await inspect(surface));
    await privatePage.executeJavaScript(`document.querySelector('#address').focus(); document.querySelector('#address').click()`);
    await wait(200);
    assert.equal(await privatePage.executeJavaScript('document.querySelector("#address").getAttribute("aria-expanded")'), 'false');
    assert.equal(privateWindow.window.contentView.children.some((view) =>
      view.webContents?.getURL().endsWith('/suggestions.html')), false, 'private address bar has no profile suggestions');
    const privateSettings = settingsChecks(privateWindow.window, until);
    privateWindow.perform('navigate', 'paper://settings/bookmarks');
    await checkNotice(privateWindow.window, until, 'regular window');
    assert.equal(privateSettings.page(), undefined);
    privateWindow.perform('navigate', 'paper://settings/');
    await until(() => privateSettings.visible('settings'), 'private General settings');
    assert.equal(await privateSettings.inspect('document.querySelector("[data-section=bookmarks]").hidden'), true);
    assert.equal(await privateSettings.inspect(`(() => {
      const input = document.querySelector('#settings-query');
      input.value = 'custom search';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return document.querySelectorAll('#settings-result-list button').length;
    })()`), 0, 'settings search respects private-window access');
  } finally { privateWindow.window.close(); }

  await settings.click('#close-settings');
  await menuItem('About Paper');
  await until(() => settings.visible('about'), 'About Paper settings');
  assert.equal(await settings.inspect('document.documentElement.dataset.theme'), 'dark');
  assert.equal(await settings.inspect(loadedFont), true, 'local Inter on About Paper');
  await settings.click('#close-settings');
  await until(() => !settings.page(), 'return from About Paper');

  await click('#new-tab');
  await until(() => tabCount(3) && inspect('!document.querySelector("#home").hidden'), 'themed start page');
  assert.equal(await inspect('document.querySelectorAll("#favorite-list .favorite-link").length'), 2);
  assert.equal(await inspect('document.querySelector(".wordmark img").decode().then(() => document.querySelector(".wordmark img").naturalWidth)'), 512);
  await inspect('document.querySelector("#search").value = ""');
  await capture('paper-start-dark.png');
  services.library.search('paper theme fixture');
  await inspect(`(() => {
    const search = document.querySelector('#search');
    search.focus();
    search.value = 'paper';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until(() => {
    const popup = window.contentView.children.find((view) => view.webContents?.getURL().endsWith('/suggestions.html'));
    return popup?.webContents.executeJavaScript('document.documentElement.dataset.theme === "dark" && (' + loadedFont + ')');
  }, 'suggestion list uses the selected theme');

  for (const [color, mode] of [['pink', 'light'], ['blue', 'light'], ['red', 'light'], ['green', 'light'], ['default', 'light'],
    ['pink', 'dark'], ['blue', 'dark'], ['red', 'dark'], ['green', 'dark']]) {
    await openSettings('appearance');
    const theme = await chooseTheme(color, mode);
    await settings.click('#close-settings');
    await until(() => inspect('!document.querySelector("#home").hidden'), theme + ' start page');
    await inspect('document.querySelector("#search").value = ""');
    await capture('paper-start-' + theme + '.png');
  }
  await openSettings('appearance');
  const source = path.join(app.getPath('userData'), 'wallpaper-fixture.webp');
  const malformed = path.join(app.getPath('userData'), 'wallpaper-invalid.png');
  await fs.copyFile(path.join(__dirname, '..', 'src', 'ui', 'folds.webp'), source);
  await fs.writeFile(malformed, '<html>invalid image</html>');
  const originalChooser = dialog.showOpenDialog;
  let selected = source;
  dialog.showOpenDialog = async () => ({ canceled: !selected, filePaths: selected ? [selected] : [] });
  try {
    await settings.click('#choose-wallpaper');
    await until(() => settings.inspect('document.querySelector("#wallpaper-preview").naturalWidth > 0'),
      'local wallpaper preview decoded in Settings');
    const url = await settings.inspect('document.querySelector("#wallpaper-preview").src');
    await fs.unlink(source);
    const reopened = new Wallpaper(path.join(app.getPath('userData'), 'wallpaper.webp'));
    await reopened.load();
    assert.ok(reopened.url, 'wallpaper survives loading the profile after the original disappears');
    assert.equal(reopened.response({ url: reopened.url, method: 'GET' }).headers.get('Content-Type'), 'image/webp');
    const guest = await services.open({ hidden: true, tabs: [site] });
    try {
      await until(() => guest.activeTab()?.committed, 'wallpaper access fixture loaded');
      assert.equal(await guest.browsing.protocol.isProtocolHandled('paper'), false);
    } finally { guest.window.close(); }
    selected = malformed;
    await settings.click('#choose-wallpaper');
    await checkNotice(window, until, 'Choose a PNG, JPEG, or WebP image.');
    assert.equal(await settings.inspect('document.querySelector("#wallpaper-preview").src'), url);
    await chooseTheme('blue', 'light');
    await chooseMode('dark');
    assert.equal(await settings.inspect('document.querySelector("input[name=theme]:checked").value'), 'blue');
    await settings.click('#close-settings');
    await until(() => inspect('!document.querySelector("#home").hidden'), 'start page with the custom wallpaper');
    assert.ok((await inspect('getComputedStyle(document.querySelector("#home")).backgroundImage')).includes(url));
    assert.equal(await inspect(`(() => {
      const image = new Image();
      image.src = ${JSON.stringify(url)};
      return image.decode().then(() => image.naturalWidth > 0);
    })()`), true, 'the browser chrome can load the saved image');
    await capture('paper-start-custom-wallpaper.png');
    await openSettings('appearance');
    await settings.click('#reset-wallpaper');
    await until(() => settings.inspect('document.querySelector("#reset-wallpaper").hidden'), 'default wallpaper restored');
    await assert.rejects(fs.access(path.join(app.getPath('userData'), 'wallpaper.webp')), { code: 'ENOENT' });
    await settings.click('#close-settings');
    assert.equal(await inspect('getComputedStyle(document.querySelector("#home")).backgroundImage'), 'none');
  } finally {
    dialog.showOpenDialog = originalChooser;
  }
  const size = window.getContentSize();
  window.setContentSize(640, 460);
  await until(() => inspect('innerWidth === 640'), 'small start page');
  assert.equal(await inspect('(() => { const r = document.querySelector("#search-form").getBoundingClientRect(); return r.x > 0 && r.right < innerWidth && r.bottom < innerHeight; })()'), true);
  window.setContentSize(...size);
  await click('.tab.active .tab-close');
  await until(() => tabCount(2), 'closed the theme test tab');
  console.log('Verified all ten palettes, independent mode and color, and local wallpaper import, persistence, and reset.');
}

module.exports = { runThemeChecks };
