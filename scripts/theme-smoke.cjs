const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { nativeTheme } = require('electron');
const { settingsChecks } = require('./settings-smoke.cjs');
const { checkNotice } = require('./notice-smoke.cjs');

const loadedFont = `document.fonts.ready.then(() =>
  [...document.fonts].some((face) => face.family === 'Inter' && face.status === 'loaded'))`;

async function runThemeChecks({ window, services, inspect, click, openSettings, menuItem, panels, until, tabCount, preference, artifacts, settings, site }) {
  const capture = async (name) => {
    window.showInactive();
    try {
      await wait(150);
      const image = await Promise.race([window.webContents.capturePage(), wait(5000, null, { ref: false })]);
      assert.ok(image && !image.isEmpty(), 'captured ' + name);
      await fs.writeFile(path.join(artifacts, name), image.toPNG());
    } finally { window.hide(); }
  };
  const chooseTheme = async (theme) => {
    await settings.click(`#appearance-options input[value="${theme}"]`);
    await until(() => settings.inspect('document.documentElement.dataset.theme === ' + JSON.stringify(theme)), theme + ' palette');
    assert.equal(nativeTheme.themeSource, 'system');
  };
  const canvas = () => settings.inspect('getComputedStyle(document.body).backgroundColor');

  await openSettings('appearance');
  assert.equal(await settings.inspect(loadedFont), true, 'local Inter in the settings document');
  assert.deepEqual(await settings.inspect('[...document.querySelectorAll(".theme-picker input")].map((input) => input.value)'),
    ['pink', 'blue', 'red', 'green', 'dark', 'light']);
  const colors = new Set();
  for (const theme of ['light', 'pink', 'blue', 'red', 'green', 'dark']) {
    await chooseTheme(theme);
    colors.add(await canvas());
    const asset = theme === 'blue' ? 'logo.png' : 'logo-' + theme + '.png';
    const favicon = theme === 'blue' ? 'favicon.png' : 'favicon-' + theme + '.png';
    const selectedMark = 'getComputedStyle(document.querySelector(".paper-mark")).content';
    assert.ok((await settings.inspect(selectedMark)).includes(asset), 'Settings logo follows the ' + theme + ' theme');
    assert.ok((await inspect(selectedMark)).includes(asset), 'start logo follows the ' + theme + ' theme');
    assert.ok((await inspect('getComputedStyle(document.querySelector(".tab.active .paper-tab-icon")).backgroundImage'))
      .includes(favicon), 'Paper’s tabs use the plane-only favicon in ' + theme);
  }
  assert.equal(colors.size, 6);
  const saved = JSON.parse(await fs.readFile(preference, 'utf8'));
  assert.equal(saved.theme, 'dark');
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
  await panels.waitForDialog('About Paper');
  assert.equal(await panels.view().webContents.executeJavaScript('document.documentElement.dataset.theme'), 'dark');
  assert.equal(await panels.view().webContents.executeJavaScript(loadedFont), true, 'local Inter in dialogs');
  await panels.respond('Done');

  await click('#new-tab');
  await until(() => tabCount(3) && inspect('!document.querySelector("#home").hidden'), 'themed start page');
  assert.equal(await inspect('document.querySelectorAll("#favorite-list .favorite-link").length'), 2);
  assert.equal(await inspect('document.querySelector(".wordmark img").decode().then(() => document.querySelector(".wordmark img").naturalWidth)'), 512);
  await inspect('document.querySelector("#search").value = ""');
  await capture('paper-start-dark.png');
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

  for (const theme of ['pink', 'blue', 'red', 'green', 'light']) {
    await openSettings('appearance');
    await chooseTheme(theme);
    await settings.click('#close-settings');
    await until(() => inspect('!document.querySelector("#home").hidden'), theme + ' start page');
    await inspect('document.querySelector("#search").value = ""');
    await capture('paper-start-' + theme + '.png');
  }
  const size = window.getContentSize();
  window.setContentSize(640, 460);
  await until(() => inspect('innerWidth === 640'), 'small start page');
  assert.equal(await inspect('(() => { const r = document.querySelector("#search-form").getBoundingClientRect(); return r.x > 0 && r.right < innerWidth && r.bottom < innerHeight; })()'), true);
  window.setContentSize(...size);
  await click('.tab.active .tab-close');
  await until(() => tabCount(2), 'closed the theme test tab');
  console.log('Theme checks passed for all six themes, saved settings, and themed popovers.');
}

module.exports = { runThemeChecks };
