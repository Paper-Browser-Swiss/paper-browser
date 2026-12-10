const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: settle } = require('node:timers/promises');
const { app, Menu } = require('electron');
const { dialogChecks } = require('./dialog-smoke.cjs');

async function runLibraryChecks({ window, activeTab, site, until, click, inspect, artifacts }) {
  const panels = dialogChecks(window, until);
  const file = path.join(app.getPath('userData'), 'library.json');
  const readLibrary = () => fs.readFile(file, 'utf8').then(JSON.parse);
  const suggestionsView = () => window.contentView.children.find((view) =>
    view.webContents?.getURL().endsWith('/suggestions.html'));
  const type = (field, value) => inspect(
    '(() => { const input = document.getElementById(' + JSON.stringify(field) + '); input.focus();' +
    ' input.value = ' + JSON.stringify(value) +
    '; input.dispatchEvent(new Event("input", { bubbles: true })); })()',
  );
  const key = (field, value) => inspect('document.getElementById(' + JSON.stringify(field) + ')' +
    '.dispatchEvent(new KeyboardEvent("keydown", { key: ' + JSON.stringify(value) + ', bubbles: true }))');
  const submit = (field) => inspect('document.getElementById(' + JSON.stringify(field) + ').form.requestSubmit()');

  async function menuItem(label) {
    const original = Menu.prototype.popup;
    let chosen;
    Menu.prototype.popup = function () {
      chosen = this.items.find((item) => item.label === label);
    };
    try {
      await click('#menu');
      await until(() => chosen, label + ' menu item');
      chosen.click({}, window, window.webContents);
    } finally {
      Menu.prototype.popup = original;
    }
  }

  async function popupContaining(value) {
    await until(async () => {
      const popup = suggestionsView();
      return popup && (await popup.webContents.executeJavaScript('document.body.textContent')).includes(value);
    }, 'recommendation for ' + value);
    return suggestionsView();
  }

  const pageSession = activeTab().view.webContents.session;
  const submissions = [];
  // This is the final feature check. Keep synthetic searches in the test process.
  pageSession.webRequest.onBeforeRequest({ urls: ['https://duckduckgo.com/*'] }, ({ url }, respond) => {
    submissions.push(new URL(url).searchParams.get('q'));
    respond({ cancel: true });
  });

  await type('address', site + '/next');
  await submit('address');
  await until(() => activeTab().url === site + '/next' && activeTab().title === 'Paper second page' &&
    !activeTab().loading, 'local favorite fixture');
  await menuItem('Add to favorites');
  await until(async () => (await readLibrary().catch(() => ({ favorites: [] }))).favorites.length === 1,
    'saved current page');
  const first = (await readLibrary()).favorites[0];
  assert.equal(first.url, activeTab().url);
  assert.deepEqual((await readLibrary()).history, []);

  await click('#new-tab');
  await until(() => inspect('!document.querySelector("#home").hidden'), 'start page');
  await until(() => inspect('document.querySelectorAll(".favorite-link").length === 1'), 'favorite on start page');
  await until(() => inspect('document.querySelector(".favorite-initial img")?.naturalWidth === 32'),
    'saved favorite favicon on the start page');
  await click('#add-favorite');
  await inspect('document.querySelector("#favorite-url").value = ' + JSON.stringify(site + '/') + ';' +
    'document.querySelector("#favorite-name").value = "Paper start";' +
    'document.querySelector("#favorite-form").requestSubmit()');
  await until(() => inspect('document.querySelectorAll(".favorite-link").length === 2'), 'added start-page favorite');
  const preview = process.env.PAPER_SMOKE_LIBRARY_PREVIEW === '1';
  if (preview) {
    window.setTitle('Paper library preview');
    window.show();
    await settle(150);
    const home = await window.webContents.capturePage();
    await fs.writeFile(path.join(artifacts, 'paper-favorites.png'), home.toPNG());
  }

  await type('search', 'paper start');
  const homePopup = await popupContaining('Paper start');
  if (preview) {
    await settle(22_000);
  }
  await key('search', 'ArrowDown');
  await until(() => homePopup.webContents.executeJavaScript('!!document.querySelector("button.active")'),
    'keyboard-selected favorite');
  await submit('search');
  await until(() => activeTab().url === site + '/' && activeTab().committed, 'favorite selected by keyboard');
  if (preview) window.hide();
  assert.deepEqual((await readLibrary()).history, []);

  await type('address', 'paper second');
  const addressPopup = await popupContaining('Paper second page');
  assert.equal(window.contentView.children.at(-1), addressPopup);
  assert.equal(activeTab().view.getBounds().y, 76);
  await addressPopup.webContents.executeJavaScript('document.querySelector("button").click()');
  await until(() => activeTab().url === first.url && activeTab().committed, 'favorite selected by click');

  await type('address', 'blue folded paper');
  assert.deepEqual(submissions, []);
  await submit('address');
  await until(() => submissions.includes('blue folded paper'), 'explicit test search');
  assert.deepEqual((await readLibrary()).history.map(({ query }) => query), ['blue folded paper']);

  await menuItem('Search history');
  await until(() => inspect('!document.querySelector("#history").hidden'), 'opened search history');
  assert.match(await inspect('document.querySelector("#history-list").textContent'), /blue folded paper/);
  await click('#close-history');
  await click('#new-tab');
  await until(() => inspect('!document.querySelector("#home").hidden'), 'new start page for query recommendation');
  await type('search', 'blue fold');
  const historyPopup = await popupContaining('Search history');
  assert.equal(submissions.length, 1);
  await historyPopup.webContents.executeJavaScript('document.querySelector("button").click()');
  await until(() => submissions.length === 2, 'repeated search from recommendation');
  assert.deepEqual((await readLibrary()).history.map(({ query }) => query), ['blue folded paper']);

  await menuItem('Search history');
  await until(() => inspect('!document.querySelector("#history").hidden'), 'reopened search history');
  await click('#clear-history');
  await panels.waitForDialog('Clear search history');
  await panels.respond('Cancel');
  assert.equal((await readLibrary()).history.length, 1);
  await click('#clear-history');
  await panels.waitForDialog('Clear search history');
  await panels.respond('Clear history');
  await until(async () => (await readLibrary()).history.length === 0, 'history cleared');
  assert.equal((await readLibrary()).favorites.length, 2);

  await click('.tab.active .tab-close');
  await until(() => inspect('document.querySelectorAll(".tab").length === 3'), 'closed library test tab');
  await click('.tab.active .tab-close');
  await until(() => inspect('document.querySelectorAll(".tab").length === 2'), 'restored initial tabs');
  console.log('Library smoke checks passed: start-page favorites, search history, local suggestions, keyboard and mouse selection, and clearing history.');
}

module.exports = { runLibraryChecks };
