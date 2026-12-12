const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: settle } = require('node:timers/promises');
const { app, Menu } = require('electron');
const { dialogChecks } = require('./dialog-smoke.cjs');
const { toolbarMenuChecks } = require('./toolbar-menu-smoke.cjs');
const { settingsChecks } = require('./settings-smoke.cjs');

async function runLibraryChecks({ window, activeTab, site, until, click, inspect, artifacts, services }) {
  // Start this fixture without automatic tiles earned by earlier navigation tests.
  services.library.clearAutomaticFavorites();
  services.publishAll();
  const panels = dialogChecks(window, until);
  const settings = settingsChecks(window, until);
  const menu = toolbarMenuChecks(window, until, click);
  const file = path.join(app.getPath('userData'), 'library.json');
  const readLibrary = () => fs.readFile(file, 'utf8').then(JSON.parse);
  const suggestionsView = () => window.contentView.children.find((view) =>
    view.webContents?.getURL().endsWith('/suggestions.html'));
  const type = (field, value, inline = false) => inspect(
    '(() => { const input = document.getElementById(' + JSON.stringify(field) + '); input.focus();' +
    ' input.value = ' + JSON.stringify(value) +
    '; input.setSelectionRange(input.value.length, input.value.length);' +
    ' input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: ' +
    JSON.stringify(inline ? 'insertText' : '') + ' })); })()',
  );
  const selection = (field) => inspect('(() => { const input = document.getElementById(' + JSON.stringify(field) +
    '); return [input.value, input.selectionStart, input.selectionEnd]; })()');
  const key = (field, value) => inspect('document.getElementById(' + JSON.stringify(field) + ')' +
    '.dispatchEvent(new KeyboardEvent("keydown", { key: ' + JSON.stringify(value) + ', bubbles: true }))');
  const submit = (field) => inspect('document.getElementById(' + JSON.stringify(field) + ').form.requestSubmit()');

  async function menuItem(label) {
    await menu.open();
    await menu.select(label);
  }

  async function checkMiddleOpen(execute, selector) {
    const browser = services.allWindows().find((entry) => entry.window === window);
    const before = browser.snapshot();
    const tab = activeTab();
    await execute('document.querySelector(' + JSON.stringify(selector) +
      ').dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true, cancelable: true }))');
    await until(() => browser.snapshot().tabs.length === before.tabs.length + 1, 'middle-click opens one bookmark tab');
    assert.deepEqual(browser.snapshot().tabs, [...before.tabs, site + '/next']);
    assert.equal(activeTab(), tab, 'the current tab stays selected');
    await click('.tab:last-child .tab-close');
    await until(() => browser.snapshot().tabs.length === before.tabs.length, 'close just the background tab');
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
  const videoNavigations = [];
  const mapNavigations = [];
  // This is the final feature check. Keep synthetic searches in the test process.
  const urls = ['https://duckduckgo.com/*', 'https://www.youtube.com/*', 'https://youtube.com/*', 'https://maps.google.com/*'];
  pageSession.webRequest.onBeforeRequest({ urls }, ({ url }, respond) => {
    const target = new URL(url);
    if (target.hostname === 'duckduckgo.com') submissions.push(target.searchParams.get('q'));
    else if (target.hostname === 'maps.google.com') mapNavigations.push(target.href);
    else videoNavigations.push(target.href);
    respond({ cancel: true });
  });

  await type('address', site + '/next');
  await submit('address');
  await until(() => activeTab().url === site + '/next' && activeTab().title === 'Paper second page' &&
    !activeTab().loading, 'local favorite fixture');
  await click('#bookmark');
  await until(async () => (await readLibrary().catch(() => ({ favorites: [] }))).favorites.length === 1,
    'saved current page');
  await until(() => inspect('document.querySelector("#bookmark").getAttribute("aria-pressed") === "true"'), 'marked bookmark star');
  const bookmarkHeight = (height) => until(() => activeTab().view.getBounds().y === 76 + height,
    'bookmark slide reaches ' + height).catch(async (error) => {
    const box = await inspect(`(() => {
      const slot = document.querySelector('#bookmark-slot');
      return [slot.className, slot.getBoundingClientRect().height, document.querySelector('#bookmark-bar').inert];
    })()`);
    throw new Error(error.message + ' with renderer ' + JSON.stringify(box) + ' and page y=' + activeTab().view.getBounds().y);
  });
  window.showInactive();
  try {
    await inspect(`window.bookmarkSlideHeights = [];
      new ResizeObserver(([entry]) => bookmarkSlideHeights.push(entry.contentRect.height)).observe(document.querySelector('#bookmark-slot'));`);
    await menuItem('Show bookmarks bar');
    await bookmarkHeight(34);
    await until(() => inspect('document.querySelector("#bookmark-bar img")?.naturalWidth === 32'), 'bookmarks bar favicon');
    await checkMiddleOpen(inspect, '#bookmark-bar img');
    assert.equal(await inspect(`matchMedia('(prefers-reduced-motion: reduce)').matches ||
      bookmarkSlideHeights.some((height) => height > 0 && height < 34)`), true, 'bookmark bar has intermediate animation frames');
    const buildMenu = Menu.buildFromTemplate;
    let menuEntries;
    Menu.buildFromTemplate = (entries) => ({ popup: () => { menuEntries = entries; } });
    async function bookmarkAction(index, label) {
      menuEntries = undefined;
      await inspect(`document.querySelectorAll('#bookmark-bar button')[${index}].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 }))`);
      await until(() => menuEntries?.length === 3, 'bookmark context menu opens');
      menuEntries.find((entry) => entry.label === label).click();
    }
    try {
      await bookmarkAction(0, 'Duplicate');
      await until(() => inspect('document.querySelectorAll("#bookmark-bar button").length === 2'), 'duplicate appears on the bar');
      let [original, copy] = (await readLibrary()).favorites;
      assert.notEqual(original.id, copy.id);
      assert.equal(original.icon, copy.icon);
      assert.equal(original.url, copy.url);
      window.focus();
      await until(() => window.isFocused(), 'focused bookmark editor test window');
      const editName = async (title) => {
        await bookmarkAction(1, 'Edit');
        await panels.waitForDialog('Bookmark properties');
        await panels.view().webContents.executeJavaScript(
          'document.querySelector("#sheet-fields input").value = ' + JSON.stringify(title));
      };
      const beforeDismiss = copy.title;
      await editName('Discarded by outside click');
      await panels.clickOutside(55, 18);
      assert.equal((await readLibrary()).favorites[1].title, beforeDismiss);
      await editName('Discarded by Escape');
      await panels.escape();
      assert.equal((await readLibrary()).favorites[1].title, beforeDismiss);
      await bookmarkAction(1, 'Edit');
      await panels.waitForDialog('Bookmark properties');
      const longTitle = 'Copied bookmark with a deliberately long title to check clipping';
      await panels.view().webContents.executeJavaScript('document.querySelector("#sheet-fields input").value = ' + JSON.stringify(longTitle));
      await panels.respond('Save');
      copy = (await readLibrary()).favorites[1];
      assert.equal(copy.title, longTitle);
      await until(() => inspect('document.querySelector("#bookmark-bar button:last-child .bookmark-label").textContent === ' +
        JSON.stringify(longTitle)), 'the bar shows the new title');
      const spacing = await inspect(`(() => {
        const [first, second] = document.querySelectorAll('.bookmark-item');
        const a = first.getBoundingClientRect();
        const b = second.getBoundingClientRect();
        const icon = first.firstElementChild.getBoundingClientRect();
        const label = second.lastElementChild;
        return { heights: [a.height, b.height], gap: b.left - a.right,
          inset: icon.left - a.left, iconGap: first.lastElementChild.getBoundingClientRect().left - icon.right,
          truncated: label.scrollWidth > label.clientWidth };
      })()`);
      assert.deepEqual(spacing, { heights: [26, 26], gap: 4, inset: 8, iconGap: 6, truncated: true });

      const chrome = window.webContents;
      chrome.focus();
      await inspect(`window.bookmarkDragInput = [];
        for (const type of ['pointerdown', 'pointermove', 'gotpointercapture', 'pointerup', 'lostpointercapture', 'pointercancel', 'blur']) {
          window.addEventListener(type, event => {
            if (bookmarkDragInput.length < 30) bookmarkDragInput.push([type, event.clientX, event.clientY, event.buttons, event.target?.id]);
          }, true);
        }`);
      const [start, end] = await inspect(`[...document.querySelectorAll('.bookmark-item')].map((button, index) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return { x: Math.round(x + width * (index ? .8 : .4)), y: Math.round(y + height / 2) };
      })`);
      const mouse = (type, point) => chrome.sendInputEvent({ type, ...point, button: 'left', clickCount: 1,
        ...(type === 'mouseMove' && { modifiers: ['leftButtonDown'] }) });
      const navigation = activeTab().navigation;
      mouse('mouseDown', start);
      mouse('mouseMove', end);
      await until(() => inspect('!document.querySelector("#bookmark-drop-marker").hidden'), 'bookmark drop marker while held');
      assert.deepEqual((await readLibrary()).favorites.map(({ id }) => id), [original.id, copy.id]);
      mouse('mouseUp', end);
      // The rendered order follows the atomic save. Reading the file during a Windows rename can lock it.
      await until(() => inspect('document.querySelector(".bookmark-item").dataset.bookmarkId === ' + JSON.stringify(copy.id)),
        'bookmark bar reflects the saved order')
        .catch(async (error) => {
          throw new Error(error.message + ' after ' + JSON.stringify(await inspect('bookmarkDragInput')));
        });
      assert.deepEqual((await readLibrary()).favorites.map(({ id }) => id), [copy.id, original.id]);
      assert.equal(activeTab().navigation, navigation, 'releasing a drag does not open the bookmark');

      chrome.focus();
      assert.equal(await inspect(`(() => {
        const item = document.querySelector('.bookmark-item:last-child');
        item.focus();
        return document.activeElement === item;
      })()`), true, 'the original bookmark has focus');
      for (const type of ['keyDown', 'keyUp']) chrome.sendInputEvent({ type, keyCode: 'Left', modifiers: ['shift'] });
      await until(() => inspect('document.querySelector(".bookmark-item:last-child").dataset.bookmarkId === ' + JSON.stringify(copy.id)),
        'keyboard move updates the bar');
      assert.deepEqual((await readLibrary()).favorites.map(({ id }) => id), [original.id, copy.id]);
      await bookmarkAction(1, 'Delete');
      await until(() => inspect('document.querySelectorAll("#bookmark-bar button").length === 1'), 'delete removes only the duplicate');
      assert.equal((await readLibrary()).favorites[0].id, original.id);
    } finally { Menu.buildFromTemplate = buildMenu; }
    await menuItem('Hide bookmarks bar');
    await bookmarkHeight(0);
    assert.equal(await inspect('document.querySelector("#bookmark-bar").inert'), true);
  } finally { window.hide(); }
  await menuItem('Bookmarks');
  await until(() => settings.inspect('document.querySelector("#bookmark-manager img")?.naturalWidth === 32'), 'bookmark manager favicon');
  await checkMiddleOpen(settings.inspect, '#bookmark-manager strong');
  await settings.click('#close-settings');
  const first = (await readLibrary()).favorites[0];
  assert.equal(first.url, activeTab().url);
  assert.deepEqual((await readLibrary()).history, []);

  await click('#new-tab');
  await until(() => inspect('!document.querySelector("#home").hidden'), 'start page');
  window.showInactive();
  try {
    window.focus();
    await until(() => window.isFocused(), 'focused start-page test window');
    const position = await inspect(`(() => {
      const bounds = document.querySelector('#search').getBoundingClientRect();
      return { x: Math.round(bounds.left + bounds.width / 2), y: Math.round(bounds.top + bounds.height / 2) };
    })()`);
    const pressSearch = () => {
      for (const type of ['mouseDown', 'mouseUp']) {
        window.webContents.sendInputEvent({ type, ...position, button: 'left', clickCount: 1 });
      }
    };
    const searchHasOutline = (visible) => inspect(`document.activeElement.id === 'search' &&
      (getComputedStyle(document.querySelector('#search-form')).outlineStyle !== 'none') === ${visible}`);
    pressSearch();
    await until(() => searchHasOutline(false), 'clicking the start-page search leaves its ring hidden');
    await inspect('document.querySelector("#menu").focus()');
    for (const type of ['keyDown', 'keyUp']) window.webContents.sendInputEvent({ type, keyCode: 'Tab' });
    await until(() => searchHasOutline(true), 'Tab into the start-page search shows its ring');
    pressSearch();
    await until(() => searchHasOutline(false), 'clicking the already-focused search clears its ring');
  } finally { window.hide(); }
  assert.equal(await inspect('document.querySelectorAll(".favorite-link").length'), 0);
  await click('#add-favorite');
  await inspect('document.querySelector("#favorite-url").value = ' + JSON.stringify(first.url) + ';' +
    'document.querySelector("#favorite-name").value = "Home copy";' +
    'document.querySelector("#favorite-form").requestSubmit()');
  await until(() => inspect('document.querySelectorAll(".favorite-link").length === 1'), 'favorite on start page');
  await until(() => inspect('document.querySelector(".favorite-initial img")?.naturalWidth === 32'),
    'saved favorite favicon on the start page');
  await checkMiddleOpen(inspect, '.favorite-link img');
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
  await settle(120);
  assert.equal(suggestionsView(), undefined, 'the start-page search excludes matching bookmarks');
  await type('address', 'paper start');
  const homePopup = await popupContaining('Paper start');
  if (preview) {
    await settle(22_000);
  }
  await key('address', 'ArrowDown');
  await until(() => homePopup.webContents.executeJavaScript('!!document.querySelector("button.active")'),
    'keyboard-selected favorite');
  await submit('address');
  await until(() => activeTab().url === site + '/' && activeTab().committed, 'favorite selected by keyboard');
  if (preview) window.hide();
  assert.deepEqual((await readLibrary()).history, []);

  await type('address', 'paper second');
  const addressPopup = await popupContaining('Paper second page');
  assert.equal(window.contentView.children.at(-1), addressPopup);
  assert.equal(activeTab().view.getBounds().y, 76);
  await addressPopup.webContents.executeJavaScript('document.querySelector("button").click()');
  await until(() => activeTab().url === first.url && activeTab().committed, 'favorite selected by click');

  await type('address', 'y', true);
  assert.equal(await activeTab().view.webContents.executeJavaScript('history.replaceState(null, "", "#address-update"); location.href'),
    first.url + '#address-update');
  await until(() => activeTab().url === first.url + '#address-update', 'background address update');
  assert.deepEqual(await selection('address'), ['y', 1, 1]);

  await type('address', 'blue folded paper');
  assert.deepEqual(submissions, []);
  await submit('address');
  await until(() => submissions.includes('blue folded paper'), 'explicit test search');
  assert.deepEqual((await readLibrary()).history.map(({ query }) => query), ['blue folded paper']);

  await menuItem('Search history');
  await until(() => settings.visible('history'), 'opened search history');
  assert.match(await settings.inspect('document.querySelector("#history-list").textContent'), /blue folded paper/);
  await settings.click('#close-settings');
  await click('#new-tab');
  await until(() => inspect('!document.querySelector("#home").hidden'), 'new start page for query recommendation');
  await inspect(`(() => {
    const field = document.querySelector('#search');
    field.value = '';
    field.focus();
    field.click();
  })()`);
  const recentSearchPopup = await popupContaining('blue folded paper');
  await until(() => inspect('document.querySelector("#search").getAttribute("aria-expanded") === "true"'),
    'recent searches expand on the focused start-page field');
  assert.deepEqual(await recentSearchPopup.webContents.executeJavaScript(
    '[...document.querySelectorAll("li .hint")].map(item => item.textContent)'), ['Search history']);
  await type('search', 'blue fold');
  const historyPopup = await popupContaining('Search history');
  assert.equal(submissions.length, 1);
  await historyPopup.webContents.executeJavaScript('document.querySelector("button").click()');
  await until(() => submissions.length === 2, 'repeated search from recommendation');
  assert.deepEqual((await readLibrary()).history.map(({ query }) => query), ['blue folded paper']);

  await type('address', 'youtube');
  await submit('address');
  await until(() => submissions.includes('youtube'), 'saved YouTube search');
  const fresh = await services.open();
  try {
    const chrome = fresh.window.webContents;
    await until(() => fresh.window.isVisible() && chrome.executeJavaScript('document.activeElement.id === "address"'),
      'focused address bar on startup');
    fresh.window.focus();
    await until(() => fresh.window.isFocused(), 'focused startup test window');
    const box = await chrome.executeJavaScript(`(() => {
      const {x, y, width, height} = document.querySelector('#address').getBoundingClientRect();
      return {x: Math.round(x + width / 2), y: Math.round(y + height / 2)};
    })()`);
    const press = (point) => {
      for (const type of ['mouseDown', 'mouseUp']) chrome.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 });
    };
    const popup = () => fresh.window.contentView.children.find((view) => view.webContents?.getURL().endsWith('/suggestions.html'));
    for (let pass = 0; pass < 2; pass++) {
      press({ x: 42, y: 155 });
      await until(() => chrome.executeJavaScript('document.activeElement.id !== "address"'), 'address relinquishes focus');
      const outside = popup();
      if (outside) await until(() => !popup(), 'previous suggestions are dismissed');
      press(box);
      await until(() => popup()?.webContents.executeJavaScript('document.querySelectorAll("li").length > 0'), 'recent suggestions on refocus');
      assert.equal(await chrome.executeJavaScript('document.hasFocus() && document.activeElement.id === "address"'), true,
        'recent suggestions leave keyboard focus at the address bar');
    }
    await chrome.executeJavaScript(`(() => {
      const input = document.querySelector('#address');
      input.value = 'y';
      input.setSelectionRange(1, 1);
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'y' }));
      input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }));
    })()`);
    await until(() => videoNavigations.length === 1 && videoNavigations[0] === 'https://www.youtube.com/',
      'Enter directly after typing a remembered YouTube prefix on startup');
    videoNavigations.length = 0;
  } finally { fresh.window.close(); }
  await click('#new-tab');
  await until(() => inspect('!document.querySelector("#home").hidden'), 'start page for a one-letter draft');
  for (const field of ['search', 'address']) {
    await type(field, 'y', true);
    const expected = field === 'address' ? 'youtube.com' : 'youtube';
    const popup = await popupContaining(expected);
    if (field === 'search') {
      assert.deepEqual(await popup.webContents.executeJavaScript(
        '[...document.querySelectorAll("li .label")].map(item => item.textContent)'), ['youtube']);
    }
    assert.deepEqual(await selection(field), [expected, 1, expected.length]);
    await inspect('document.querySelector("#menu").focus()');
    assert.equal((await selection(field))[0], 'y', 'keep the typed letter when focus leaves ' + field);
  }
  await inspect(`(() => {
    const address = document.querySelector('#address');
    address.value = '';
    address.focus();
    address.click();
  })()`);
  const recentPopup = await popupContaining('blue folded paper');
  await popupContaining('Paper second page');
  const addressBounds = await inspect(`(() => {
    const { x, width } = document.querySelector('.address').getBoundingClientRect();
    return { x: Math.round(x), width: Math.round(width) };
  })()`);
  assert.deepEqual({ x: recentPopup.getBounds().x, width: recentPopup.getBounds().width }, addressBounds,
    'the dropdown spans the full address bar');
  assert.deepEqual(await selection('address'), ['', 0, 0]);
  assert.equal(await recentPopup.webContents.executeJavaScript('!!document.querySelector("button.active")'), false);
  const earlierSearches = submissions.length;
  await submit('address');
  assert.equal(submissions.length, earlierSearches);
  await key('address', 'Escape');
  await until(() => !suggestionsView(), 'closed empty address suggestions');
  await click('#address');
  await popupContaining('youtube');
  await key('address', 'ArrowDown');
  await until(() => recentPopup.webContents.executeJavaScript('document.querySelector("button.active .label")?.textContent === "youtube"'),
    'selected the most recent search without entering an address');
  await submit('address');
  await until(() => submissions.length === earlierSearches + 1 && submissions.at(-1) === 'youtube',
    'replayed the selected search from an empty address bar');
  await click('.tab.active .tab-close');
  await until(() => inspect('document.querySelectorAll(".tab").length === 4'), 'closed one-letter draft tab');

  await type('address', 'y', true);
  await popupContaining('youtube.com');
  assert.deepEqual(await selection('address'), ['youtube.com', 1, 11]);
  assert.equal(await inspect('getComputedStyle(document.querySelector("#address"), "::selection").backgroundColor'),
    'rgb(7, 90, 200)');
  await inspect(`(() => {
    const input = document.querySelector('#address');
    input.setRangeText('e', input.selectionStart, input.selectionEnd, 'end');
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'e' }));
  })()`);
  assert.deepEqual(await selection('address'), ['ye', 2, 2]);
  await type('address', 'y', true);
  await popupContaining('youtube.com');
  await submit('address');
  await until(() => videoNavigations.includes('https://www.youtube.com/'), 'accepted inline site address');
  await type('address', 'y', true);
  await popupContaining('youtube.com');
  await inspect(`window.paper.action('suggest-close', 'address');
    document.querySelector('#address-form').requestSubmit();`);
  await until(() => videoNavigations.includes('https://youtube.com/'), 'submitted the displayed address as suggestions closed');

  await type('address', 'paper second');
  const dismissPopup = await popupContaining('Paper second page');
  await key('address', 'ArrowDown');
  await until(() => dismissPopup.webContents.executeJavaScript('!!document.querySelector("button.active")'),
    'highlighted the bookmark suggestion');
  for (const type of ['keyDown', 'keyUp']) window.webContents.sendInputEvent({ type, keyCode: 'Delete', modifiers: ['shift'] });
  await until(() => !suggestionsView(), 'Shift+Delete dismisses the highlighted suggestion');
  const savedLibrary = await readLibrary();
  assert.ok(savedLibrary.favorites.some(({ id }) => id === first.id), 'the dismissed suggestion retains its bookmark');
  assert.ok(savedLibrary.dismissedSuggestions.includes('favorite:' + first.id));
  await type('address', 'paper second');
  assert.equal(await inspect('document.querySelector("#address").getAttribute("aria-expanded")'), 'false');

  const wasVisible = window.isVisible();
  window.show();
  window.focus();
  window.webContents.focus();
  try {
    await until(() => window.isFocused(), 'focused browser for suggestion mouse input');
    await type('address', site + '/next');
    await submit('address');
    await until(() => activeTab().url === site + '/next' && activeTab().committed && !activeTab().loading &&
      window.contentView.children.includes(activeTab().view), 'visible webpage under suggestions');
    await type('address', '');
    const removable = await popupContaining('blue folded paper');
    const popupWidth = removable.getBounds().width;
    await until(() => removable.webContents.executeJavaScript('innerWidth === ' + popupWidth),
      'the suggestion renderer has the full dropdown width');
    if (preview) {
      const screenshot = await removable.webContents.capturePage();
      await fs.writeFile(path.join(artifacts, 'address-suggestions.png'), screenshot.toPNG());
    }
    const removePoint = await removable.webContents.executeJavaScript(`(() => {
      const button = document.querySelector('[aria-label="Remove suggestion for blue folded paper"]');
      const { x, y, width, height } = button.getBoundingClientRect();
      return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    })()`);
    const beforeRemove = submissions.length;
    for (const type of ['mouseDown', 'mouseUp']) {
      removable.webContents.sendInputEvent({ type, ...removePoint, button: 'left', clickCount: 1 });
    }
    await until(() => suggestionsView()?.webContents.executeJavaScript(`
      !document.querySelector('[aria-label="Remove suggestion for blue folded paper"]') &&
      Boolean(document.querySelector('.suggestion-choice'))
    `), 'clicking X dismisses only that suggestion');
    assert.equal(submissions.length, beforeRemove, 'dismissing a suggestion never navigates');
    assert.ok((await readLibrary()).history.some(({ query }) => query === 'blue folded paper'));
    await until(() => inspect('document.activeElement.id === "address"'), 'removing a suggestion keeps address focus');
    const guest = activeTab().view.webContents;
    let closedOnPress;
    guest.on('before-mouse-event', function checkDismiss(_event, mouse) {
      if (mouse.type !== 'mouseDown') return;
      closedOnPress = !suggestionsView();
      guest.off('before-mouse-event', checkDismiss);
    });
    guest.sendInputEvent({ type: 'mouseDown', x: 10, y: 65, button: 'left', clickCount: 1 });
    await until(() => closedOnPress !== undefined, 'the webpage receives the outside mouse press');
    guest.sendInputEvent({ type: 'mouseUp', x: 10, y: 65, button: 'left', clickCount: 1 });
    assert.equal(closedOnPress, true, 'the dropdown closes before dispatching the outside press to the webpage');
    const clickPage = () => {
      for (const type of ['mouseDown', 'mouseUp']) {
        guest.sendInputEvent({ type, x: 10, y: 65, button: 'left', clickCount: 1 });
      }
    };
    const url = site + '/next';
    for (const text of [url, 'a draft query']) {
      await type('address', text);
      await inspect('document.getElementById("address").select()');
      assert.deepEqual(await selection('address'), [text, 0, text.length]);
      clickPage();
      await until(() => inspect('document.activeElement.id !== "address"'), 'page click blurs selected address');
      assert.deepEqual(await selection('address'), [text, 0, 0]);
    }
    await type('address', 'y', true);
    await popupContaining('youtube.com');
    clickPage();
    await until(() => inspect('document.activeElement.id !== "address"'), 'page click dismisses inline completion');
    assert.equal((await selection('address'))[0], 'y');
    console.log('Address recommendations verified full width, individual removal, and dismissal on an outside mouse press.');
  } finally {
    if (!wasVisible) window.hide();
  }

  services.library.search('maps');
  services.library.visit('https://www.google.com/maps/place/Test/@47,8,10z?location=hidden');
  await type('address', 'maps', true);
  const mapsPopup = await popupContaining('maps.google.com');
  assert.deepEqual(await selection('address'), ['maps.google.com', 4, 15]);
  assert.equal(await mapsPopup.webContents.executeJavaScript('document.querySelector(".label").textContent'), 'maps.google.com');
  await key('address', 'Enter');
  await until(() => mapNavigations[0] === 'https://maps.google.com/', 'Enter opens Maps without location data');

  await menuItem('Search history');
  await until(() => settings.visible('history'), 'reopened search history');
  await settings.click('#clear-history');
  await panels.waitForDialog('Clear search history');
  await panels.respond('Cancel');
  assert.equal((await readLibrary()).history.length, 3);
  await settings.click('#clear-history');
  await panels.waitForDialog('Clear search history');
  await panels.respond('Clear history');
  await until(async () => (await readLibrary()).history.length === 0, 'history cleared');
  assert.deepEqual((await readLibrary()).visited, []);
  assert.equal((await readLibrary()).favorites.length, 1);
  assert.equal((await readLibrary()).homeFavorites.length, 2);
  await settings.click('#close-settings');

  await click('.tab.active .tab-close');
  await until(() => inspect('document.querySelectorAll(".tab").length === 3'), 'closed library test tab');
  await click('.tab.active .tab-close');
  await until(() => inspect('document.querySelectorAll(".tab").length === 2'), 'restored initial tabs');
  console.log('Library smoke checks passed for local history and favorites, start-page search, address suggestions, inline completion and clearing history.');
}

module.exports = { runLibraryChecks };
