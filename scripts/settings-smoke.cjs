const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { settingsPage, parseSettingsURL } = require('../src/settings-pages.cjs');
const { checkNotice } = require('./notice-smoke.cjs');

function settingsChecks(window, until) {
  const page = () => window.contentView.children.find((view) => parseSettingsURL(view.webContents?.getURL()))?.webContents;
  const inspect = (source) => page()?.executeJavaScript(source);
  const click = (selector) => inspect('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const visible = (section) => inspect(!section ? 'Boolean(document.querySelector(".settings-pane:not([hidden])"))' :
    (section === 'site' ? 'location.pathname.startsWith("/site/")' :
      'location.href === ' + JSON.stringify(settingsPage(section).url)) +
    ' && !document.getElementById(' + JSON.stringify(section) + ').hidden');
  const select = async (section) => {
    await click('[data-section="' + section + '"]');
    await until(() => visible(section), 'settings section ' + section);
  };

  async function checkFocus() {
    const contents = page();
    const hasFocus = (selector) => inspect('document.activeElement.matches(' + JSON.stringify(selector) + ')');
    const outline = (selector) => inspect('getComputedStyle(document.querySelector(' + JSON.stringify(selector) + ')).outlineStyle');
    const getPoint = (selector) => inspect(`(() => {
        const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
        return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
      })()`);
    const clickControl = async (selector) => {
      const point = await getPoint(selector);
      for (const type of ['mouseDown', 'mouseUp']) contents.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 });
    };
    const hover = async (selector) => {
      contents.sendInputEvent({ type: 'mouseMove', ...await getPoint(selector) });
      await until(() => inspect('document.querySelector(' + JSON.stringify(selector) + ').matches(":hover")'), 'pointer over ' + selector);
    };
    const background = (selector) => inspect('getComputedStyle(document.querySelector(' + JSON.stringify(selector) + ')).backgroundColor');
    const tab = (modifiers = []) => {
      for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode: 'Tab', modifiers });
    };

    window.show();
    window.focus();
    try {
      await until(() => window.isFocused(), 'focused Settings test window');
      contents.focus();
      const general = '#settings-nav [data-section="settings"]';
      const appearance = '#settings-nav [data-section="appearance"]';
      const start = await getPoint(general);
      const end = await getPoint('#settings-nav [data-section="privacy"]');
      contents.sendInputEvent({ type: 'mouseDown', ...start, button: 'left', clickCount: 1 });
      contents.sendInputEvent({ type: 'mouseMove', ...end, modifiers: ['leftButtonDown'] });
      contents.sendInputEvent({ type: 'mouseUp', ...end, button: 'left', clickCount: 1 });
      assert.equal(await inspect('window.getSelection().toString()'), '');
      await clickControl(appearance);
      await until(() => visible('appearance'), 'sidebar pointer navigation');
      await inspect('document.querySelector(' + JSON.stringify(appearance) + ').focus()');
      tab(['shift']);
      await until(() => hasFocus(general), 'keyboard navigation between sidebar entries');
      assert.equal(await outline(general), 'solid');
      for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode: 'Enter' });
      await until(() => visible('settings'), 'Enter activates a sidebar link');
      await clickControl('#settings-query');
      await until(() => hasFocus('#settings-query'), 'pointer focus on the Settings search input');
      assert.equal(await outline('.settings-search'), 'none');
      assert.equal(await outline('#settings-query'), 'none');
      const selectRow = 'label[for="search-engine"]';
      const textRow = '.setting-line:has([data-setting="startupPage"])';
      const toggleRow = '.setting-line:has([data-setting="restoreSession"])';
      // A virtual display can start with its system pointer over the toggle.
      await hover('#settings-query');
      const selectRowColor = await background(selectRow);
      const selectColor = await background('#search-engine');
      const textRowColor = await background(textRow);
      const toggleRowColor = await background(toggleRow);
      await hover(selectRow + ' > span');
      assert.equal(await background(selectRow), selectRowColor);
      assert.equal(await background('#search-engine'), selectColor);
      await hover('#search-engine');
      await until(async () => (await background('#search-engine')) !== selectColor, 'the select highlights under the pointer');
      assert.equal(await background(selectRow), selectRowColor);
      await hover(selectRow + ' > span');
      await until(async () => (await background('#search-engine')) === selectColor, 'the select clears its tint over the label');
      await hover(textRow + ' > span');
      assert.equal(await background(textRow), textRowColor);
      await hover(textRow + ' > input');
      assert.equal(await background(textRow), textRowColor);
      assert.equal(await inspect('getComputedStyle(document.querySelector(\'[data-setting="startupPage"]\')).cursor'), 'text');
      await hover(toggleRow + ' > span');
      assert.notEqual(await background(toggleRow), toggleRowColor);
      tab();
      await until(() => hasFocus('#language'), 'Tab moves from search to the language select');
      assert.equal(await outline('#language'), 'solid');
      tab();
      await until(() => hasFocus('#search-engine'), 'Tab moves to the search engine select');
      assert.equal(await outline('#search-engine'), 'solid');
      tab(['shift']);
      await until(() => hasFocus('#language'), 'Shift+Tab returns to the language select');
      tab(['shift']);
      await until(() => hasFocus('#settings-query'), 'Shift+Tab returns to Settings search');
      assert.equal(await outline('.settings-search'), 'solid');
      await clickControl('.setting-line[for="search-engine"] > span');
      await until(() => hasFocus('#search-engine'), 'pointer focus on the search engine select through its label');
      assert.equal(await outline('#search-engine'), 'none');
      tab();
      await until(() => hasFocus('[data-setting="restoreSession"]'), 'Tab moves to the startup toggle');
      assert.equal(await outline('[data-setting="restoreSession"]'), 'solid');
    } finally {
      window.hide();
    }
    console.log('Settings hover and focus verified pointer feedback, mouse clicks, Tab, and Shift+Tab in Chromium.');
  }

  async function checkSearch(preference) {
    const read = () => fs.readFile(preference, 'utf8').then(JSON.parse);
    const input = (selector, value, event = 'change') => inspect(`(() => {
      const control = document.querySelector(${JSON.stringify(selector)});
      control.value = ${JSON.stringify(value)};
      control.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
    })()`);
    const custom = '[data-setting="customSearch"]';
    const customRow = `document.querySelector('${custom}').closest('.setting-line')`;
    const savedURL = 'https://search.example.test/?q={query}';
    const addressPrompt = (value) => window.webContents.executeJavaScript(
      'document.getElementById("address").placeholder === ' + JSON.stringify(value));
    assert.equal(await inspect(customRow + '.hidden'), true);
    await input('#search-engine', 'google');
    await until(() => addressPrompt('Search Google or type a URL'), 'the address bar names Google');
    await input('#search-engine', 'custom');
    await until(async () => (await read()).searchEngine === 'custom' && await inspect('!' + customRow + '.hidden'),
      'select Custom before entering its URL');
    await until(() => addressPrompt('Search or type a URL'), 'a custom engine uses the generic address prompt');
    await input('#search-engine', 'duckduckgo');
    await until(() => inspect(customRow + '.hidden'), 'inactive custom settings are hidden');
    await until(() => addressPrompt('Search DuckDuckGo or type a URL'), 'the address prompt updates for DuckDuckGo');

    await select('bookmarks');
    await input('#settings-query', 'custom search', 'input');
    assert.equal(await inspect('document.querySelectorAll("#settings-result-list button").length'), 2);
    assert.match(await inspect('document.getElementById("settings-result-list").textContent'), /Enable the custom search engine/);
    await click('#settings-result-list button');
    await until(() => visible('settings'), 'open a hidden match from another section');
    assert.equal(await inspect(customRow + '.hidden'), false);
    assert.match(await inspect(customRow + '.querySelector(".setting-dependency").textContent'), /Enable the custom search engine/);
    await input(custom, 'https://search.example.test/?q=missing-placeholder');
    await checkNotice(window, until, 'Enter a valid value');
    await input(custom, savedURL);
    await until(async () => (await read()).customSearch === savedURL, 'inactive custom URL was saved');
    await select('settings');
    assert.equal(await inspect(customRow + '.hidden'), true);
    await input('#search-engine', 'custom');
    await until(() => inspect('!' + customRow + '.hidden && document.querySelector(' + JSON.stringify(custom) +
      ').value === ' + JSON.stringify(savedURL)), 'switching back to Custom displays the saved URL');
    await input('#search-engine', 'duckduckgo');
    await until(async () => (await read()).searchEngine === 'duckduckgo' && await inspect(customRow + '.hidden'),
      'switch back to DuckDuckGo for the browser fixture');
    assert.equal((await read()).customSearch, savedURL);

    await select('privacy');
    assert.equal(await inspect('document.querySelector("[data-setting=clearExitCookies]").closest("label").hidden'), true);
    await input('#settings-query', 'cached files', 'input');
    assert.match(await inspect('document.getElementById("settings-result-list").textContent'), /when Paper quits/);
    await select('settings');
    console.log('Settings search verified hidden matches, prerequisites, and saved values across provider changes.');
    return savedURL;
  }
  return { page, inspect, click, visible, select, checkFocus, checkSearch };
}

module.exports = { settingsChecks };
