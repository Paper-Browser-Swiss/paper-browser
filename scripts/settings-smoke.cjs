const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { settingsPage, parseSettingsURL } = require('../src/settings-pages.cjs');
const { checkNotice } = require('./notice-smoke.cjs');

function settingsChecks(window, until) {
  const page = () => window.contentView.children.find((view) => parseSettingsURL(view.webContents?.getURL()))?.webContents;
  const inspect = (source) => page()?.executeJavaScript(source);
  const click = (selector) => inspect('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const visible = (section) => inspect(!section ? 'Boolean(document.querySelector(".settings-pane:not([hidden])"))' :
    'location.href === ' + JSON.stringify(settingsPage(section).url) +
    ' && !document.getElementById(' + JSON.stringify(section) + ').hidden');
  const select = async (section) => {
    await click('[data-section="' + section + '"]');
    await until(() => visible(section), 'settings section ' + section);
  };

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
    assert.equal(await inspect(customRow + '.hidden'), true);
    await input('#search-engine', 'custom');
    await until(async () => (await read()).searchEngine === 'custom' && await inspect('!' + customRow + '.hidden'),
      'select Custom before entering its URL');
    await input('#search-engine', 'duckduckgo');
    await until(() => inspect(customRow + '.hidden'), 'inactive custom settings are hidden');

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
  return { page, inspect, click, visible, select, checkSearch };
}

module.exports = { settingsChecks };
