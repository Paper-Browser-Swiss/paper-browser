const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { nativeTheme } = require('electron');

async function runThemeChecks({ window, services, inspect, click, openSettings, menuItem, panels, until, tabCount, preference, artifacts }) {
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
    await click(`#appearance-options input[value="${theme}"]`);
    await until(() => inspect('document.documentElement.dataset.theme === ' + JSON.stringify(theme)), theme + ' palette');
  };
  const chooseMode = async (mode) => {
    await inspect(`(() => {
      const mode = document.querySelector('#appearance');
      mode.value = ${JSON.stringify(mode)};
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await until(() => nativeTheme.themeSource === mode, mode + ' color mode');
  };
  const canvas = () => inspect('getComputedStyle(document.querySelector("#settings")).backgroundColor');

  await openSettings();
  await chooseMode('light');
  const colors = new Set();
  for (const theme of ['paper', 'linen', 'dusk', 'forest']) {
    await chooseTheme(theme);
    colors.add(await canvas());
  }
  assert.equal(colors.size, 4);
  await capture('paper-appearance.png');
  await chooseMode('dark');
  await until(() => inspect('matchMedia("(prefers-color-scheme: dark)").matches'), 'dark mode in the renderer');
  assert.ok(!colors.has(await canvas()));
  const saved = JSON.parse(await fs.readFile(preference, 'utf8'));
  assert.equal(saved.theme, 'forest');
  assert.equal(saved.appearance, 'dark');

  const privateWindow = await services.open({ privateMode: true, hidden: true });
  try {
    await until(() => privateWindow.window.webContents.executeJavaScript('document.documentElement.dataset.theme === "forest"'),
      'theme applied in a new private window');
  } finally { privateWindow.window.close(); }

  await click('#close-settings');
  await menuItem('About Paper');
  await panels.waitForDialog('About Paper');
  assert.equal(await panels.view().webContents.executeJavaScript('document.documentElement.dataset.theme'), 'forest');
  await panels.respond('Done');

  await click('#new-tab');
  await until(() => tabCount(3) && inspect('!document.querySelector("#home").hidden'), 'themed start page');
  assert.equal(await inspect('document.querySelectorAll("#favorite-list .favorite-link").length'), 2);
  await capture('paper-start-forest-dark.png');
  await inspect(`(() => {
    const search = document.querySelector('#search');
    search.focus();
    search.value = 'paper';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until(() => {
    const popup = window.contentView.children.find((view) => view.webContents?.getURL().endsWith('/suggestions.html'));
    return popup?.webContents.executeJavaScript('document.documentElement.dataset.theme === "forest"');
  }, 'suggestion list uses the selected theme');

  await openSettings();
  await chooseMode('light');
  await chooseTheme('linen');
  await click('#close-settings');
  await until(() => inspect('!document.querySelector("#home").hidden'), 'light themed start page');
  await capture('paper-start-linen-light.png');
  const size = window.getContentSize();
  window.setContentSize(640, 460);
  await until(() => inspect('innerWidth === 640'), 'small start page');
  assert.equal(await inspect('(() => { const r = document.querySelector("#search-form").getBoundingClientRect(); return r.x > 0 && r.right < innerWidth && r.bottom < innerHeight; })()'), true);
  window.setContentSize(...size);
  await click('.tab.active .tab-close');
  await until(() => tabCount(2), 'closed the theme test tab');
  console.log('Theme checks passed for all four palettes, light and dark modes, saved settings, and themed popovers.');
}

module.exports = { runThemeChecks };
